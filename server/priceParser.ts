import dns from 'node:dns/promises';
import net from 'node:net';
import * as cheerio from 'cheerio';
import { GoogleGenAI, Type } from '@google/genai';
import type { CurrencyCode, ParsedWebOffer } from '../types';

export interface CatalogPromptEntry {
  id: string;
  name: string;
}

export interface SearchPriceQuery {
  fertilizerId: string;
  name: string;
}

export class PriceParserError extends Error {
  statusCode: number;

  constructor(message: string, statusCode = 400) {
    super(message);
    this.name = 'PriceParserError';
    this.statusCode = statusCode;
  }
}

const PRIMARY_GEMINI_MODEL = 'gemini-4-hydrogen';
const FALLBACK_GEMINI_MODEL = 'gemini-2.5-flash';

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'PLACEHOLDER_API_KEY') {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

export function isGeminiConfigured(): boolean {
  return getGeminiClient() !== null;
}

function isModelNotFoundError(err: unknown): boolean {
  const msg = (err instanceof Error ? err.message : String(err)).toLowerCase();
  return (
    msg.includes('404') ||
    msg.includes('not_found') ||
    msg.includes('not found') ||
    msg.includes('is not supported')
  );
}

async function generateGeminiContentWithFallback(
  ai: GoogleGenAI,
  contents: string,
  config: Record<string, unknown>
) {
  const configuredModel = process.env.GEMINI_MODEL?.trim() || PRIMARY_GEMINI_MODEL;
  try {
    return await ai.models.generateContent({
      model: configuredModel,
      contents,
      config,
    });
  } catch (err) {
    if (configuredModel !== FALLBACK_GEMINI_MODEL && isModelNotFoundError(err)) {
      return await ai.models.generateContent({
        model: FALLBACK_GEMINI_MODEL,
        contents,
        config,
      });
    }
    throw err;
  }
}

function isBlockedIpv4(ip: string): boolean {
  const parts = ip.split('.').map((n) => Number.parseInt(n, 10));
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts;
  if (a === 0) return true; // 0.0.0.0/8
  if (a === 10) return true; // 10.0.0.0/8
  if (a === 127) return true; // 127.0.0.0/8 loopback
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local & cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
  if (a === 192 && b === 168) return true; // 192.168.0.0/16
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
  if (a >= 224) return true; // multicast & reserved
  return false;
}

function isBlockedIp(ip: string): boolean {
  const normalized = ip.trim().toLowerCase();
  if (net.isIPv4(normalized)) {
    return isBlockedIpv4(normalized);
  }
  if (net.isIPv6(normalized)) {
    if (normalized === '::' || normalized === '::1') return true;
    if (normalized.startsWith('fc') || normalized.startsWith('fd')) return true;
    if (
      normalized.startsWith('fe8') ||
      normalized.startsWith('fe9') ||
      normalized.startsWith('fea') ||
      normalized.startsWith('feb')
    ) {
      return true;
    }
    if (normalized.startsWith('ff')) return true;
    if (normalized.startsWith('::ffff:')) {
      const v4 = normalized.slice('::ffff:'.length);
      if (net.isIPv4(v4)) return isBlockedIpv4(v4);
    }
    return false;
  }
  return true;
}

export async function assertSafePublicUrl(rawUrl: string): Promise<URL> {
  let candidate = rawUrl.trim();
  if (candidate && !/^https?:\/\//i.test(candidate) && candidate.includes('.') && !/\s/.test(candidate)) {
    candidate = `https://${candidate}`;
  }

  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    throw new PriceParserError('Некоректний формат URL. Введіть повне посилання з https:// або http://', 400);
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new PriceParserError('Дозволені лише посилання http:// або https://', 400);
  }

  if (parsed.username || parsed.password) {
    throw new PriceParserError('URL не повинен містити облікові дані.', 400);
  }

  const hostname = parsed.hostname.toLowerCase();
  if (
    !hostname ||
    hostname === 'localhost' ||
    hostname.endsWith('.localhost') ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal') ||
    hostname === 'metadata.google.internal'
  ) {
    throw new PriceParserError('Заборонено звернення до локальних або внутрішніх адрес.', 400);
  }

  if (net.isIP(hostname)) {
    if (isBlockedIp(hostname)) {
      throw new PriceParserError('Заборонено звернення до приватних або локальних IP-адрес.', 400);
    }
    return parsed;
  }

  let resolved: { address: string; family: number }[];
  try {
    resolved = await dns.lookup(hostname, { all: true });
  } catch {
    throw new PriceParserError(`Не вдалося знайти домен "${hostname}". Перевірте правильність адреси.`, 400);
  }

  if (!resolved.length || resolved.some((r) => isBlockedIp(r.address))) {
    throw new PriceParserError('Домен вказує на недоступну або приватну мережеву адресу.', 400);
  }

  return parsed;
}

function decodeHtmlBuffer(buffer: Buffer, contentType: string | null): string {
  const ct = (contentType || '').toLowerCase();
  if (ct.includes('windows-1251') || ct.includes('cp1251')) {
    return new TextDecoder('windows-1251').decode(buffer);
  }
  const utf8Preview = buffer.subarray(0, 2048).toString('latin1').toLowerCase();
  if (utf8Preview.includes('charset=windows-1251') || utf8Preview.includes('charset="windows-1251"')) {
    return new TextDecoder('windows-1251').decode(buffer);
  }
  return new TextDecoder('utf-8', { fatal: false }).decode(buffer);
}

interface FetchPageResult {
  finalUrl: string;
  html: string;
  status: number;
  errorKind?: 'timeout' | 'network' | 'http';
}

async function safeFetchWebPage(inputUrl: string, timeoutMs = 8000): Promise<FetchPageResult> {
  let currentUrl = await assertSafePublicUrl(inputUrl);
  const maxRedirects = 4;
  const maxBytes = 2 * 1024 * 1024;

  for (let i = 0; i <= maxRedirects; i += 1) {
    let response: Response;
    try {
      response = await fetch(currentUrl.toString(), {
        method: 'GET',
        redirect: 'manual',
        signal: AbortSignal.timeout(timeoutMs),
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
          Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          'Accept-Language': 'uk-UA,uk;q=0.9,en-US;q=0.8,en;q=0.7',
        },
      });
    } catch (err: any) {
      const isTimeout = err?.name === 'TimeoutError' || err?.name === 'AbortError' || String(err).includes('timeout');
      return {
        finalUrl: currentUrl.toString(),
        html: '',
        status: 0,
        errorKind: isTimeout ? 'timeout' : 'network',
      };
    }

    if (response.status >= 300 && response.status < 400) {
      const loc = response.headers.get('location');
      if (!loc) {
        return { finalUrl: currentUrl.toString(), html: '', status: response.status, errorKind: 'http' };
      }
      const nextRaw = new URL(loc, currentUrl).toString();
      currentUrl = await assertSafePublicUrl(nextRaw);
      continue;
    }

    if (!response.ok) {
      return { finalUrl: currentUrl.toString(), html: '', status: response.status, errorKind: 'http' };
    }

    const contentType = response.headers.get('content-type') || '';
    if (
      contentType &&
      !contentType.includes('text/html') &&
      !contentType.includes('application/xhtml') &&
      !contentType.includes('text/plain') &&
      !contentType.includes('application/json')
    ) {
      throw new PriceParserError(`Непідтримуваний тип вмісту (${contentType}). Вкажіть посилання на веб-сторінку.`, 400);
    }

    const reader = response.body?.getReader();
    if (!reader) {
      return { finalUrl: currentUrl.toString(), html: '', status: response.status };
    }

    const chunks: Uint8Array[] = [];
    let total = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          total += value.byteLength;
          if (total > maxBytes) {
            await reader.cancel();
            break;
          }
          chunks.push(value);
        }
      }
    } catch {
      // Return partial buffer if stream closed early
    }

    const buffer = Buffer.concat(chunks.map((c) => Buffer.from(c)));
    const html = decodeHtmlBuffer(buffer, contentType);
    return { finalUrl: currentUrl.toString(), html, status: response.status };
  }

  throw new PriceParserError('Занадто багато перенаправлень за цим посиланням.', 502);
}

function normalizeCurrency(raw?: string | null): CurrencyCode {
  const s = (raw || '').toUpperCase();
  if (s.includes('USD') || s.includes('$') || s.includes('ДОЛ')) return 'USD';
  if (s.includes('EUR') || s.includes('€') || s.includes('ЄВР')) return 'EUR';
  return 'UAH';
}

function parseNumericPrice(val: unknown): number | null {
  if (typeof val === 'number' && Number.isFinite(val) && val > 0) return val;
  if (typeof val !== 'string') return null;
  const cleaned = val.replace(/\s+/g, '').replace(',', '.').replace(/[^\d.]/g, '');
  const num = Number.parseFloat(cleaned);
  return Number.isFinite(num) && num > 0 ? num : null;
}

// Unicode-safe weight/unit parser (no \b around Cyrillic!)
function extractWeightInfo(text: string): { weightKg: number; unitLabel: string } | null {
  const s = text.toLowerCase();

  // Explicit tonnage or big-bag
  if (/(?:^|[^\p{L}\d])(?:1\s*т(?:онн[аиу]?)?|\/\s*т|за\s*т|1000\s*кг|біг-?бег|биг-?бег|big-?bag)(?=[^\p{L}]|$)/iu.test(s)) {
    return { weightKg: 1000, unitLabel: '1 т / біг-бег' };
  }

  // kg / кг
  const kgMatches = [...s.matchAll(/(\d+(?:[.,]\d+)?)\s*(?:кг|kg|кg|хг|kh)(?=[^\p{L}]|$)/giu)];
  if (kgMatches.length > 0) {
    const candidates = kgMatches
      .map((m) => Number.parseFloat(m[1].replace(',', '.')))
      .filter((n) => Number.isFinite(n) && n > 0 && n <= 2000);
    if (candidates.length > 0) {
      const weightKg = Math.max(...candidates);
      return {
        weightKg,
        unitLabel: weightKg >= 1000 ? '1 т' : `${weightKg} кг`,
      };
    }
  }

  // Liters (КАС-32, ортофосфорна к-та, рідкі добрива)
  const literMatches = [...s.matchAll(/(\d+(?:[.,]\d+)?)\s*(?:л|l|літр\p{L}*)(?=[^\p{L}]|$)/giu)];
  if (literMatches.length > 0) {
    const candidates = literMatches
      .map((m) => Number.parseFloat(m[1].replace(',', '.')))
      .filter((n) => Number.isFinite(n) && n > 0 && n <= 1500);
    if (candidates.length > 0) {
      const w = Math.max(...candidates);
      return { weightKg: w, unitLabel: `${w} л` };
    }
  }

  // Grams
  const gramMatches = [...s.matchAll(/(\d+(?:[.,]\d+)?)\s*(?:г|гр|g)(?=[^\p{L}]|$)/giu)];
  if (gramMatches.length > 0) {
    const candidates = gramMatches
      .map((m) => Number.parseFloat(m[1].replace(',', '.')))
      .filter((n) => Number.isFinite(n) && n >= 25 && n < 1000);
    if (candidates.length > 0) {
      const g = Math.max(...candidates);
      return { weightKg: g / 1000, unitLabel: `${g} г` };
    }
  }

  return null;
}

function guessCatalogId(name: string, catalog: CatalogPromptEntry[]): string | null {
  const q = name.toLowerCase();
  const keywordPairs: [string, string[]][] = [
    ['ammonium-nitrate', ['аміачна селітра', 'аммиачная селитра', 'селітра аміачна', 'нітрат амонію', 'вапняково-аміачна', 'вапняно-аміачна']],
    ['urea', ['карбамід', 'карбамид', 'сечовина', 'мочевина']],
    ['kas-32', ['кас-32', 'кас 32', 'кас32', 'карбамідно-аміачн']],
    ['ammonium-sulfate', ['сульфат амонію', 'сульфат аммония']],
    ['calcium-nitrate', ['нітрат кальцію', 'кальцієва селітра', 'селітра кальцієва', 'кальциевая селитра', 'calcinit', 'ducanit']],
    ['magnesium-nitrate', ['нітрат магнію', 'магнієва селітра', 'магниевая селитра']],
    ['phosphoric-acid', ['ортофосфорна кислота', 'ортофосфорная кислота', 'фосфорна кислота']],
    ['superphosphate', ['суперфосфат простий', 'суперфосфат']],
    ['double-superphosphate', ['подвійний суперфосфат', 'двойной суперфосфат']],
    ['ammophos', ['амофос', 'аммофос', '12:52', '12-52', '11:52']],
    ['map-soluble', ['моноамонійфосфат', 'моноаммонийфосфат', '12-61', '12:61']],
    ['mkp-soluble', ['монокалійфосфат', 'монокалийфосфат', 'монофосфат калію', '0-52-34', '0:52:34']],
    ['potassium-chloride', ['калій хлористий', 'хлористий калій', 'калий хлористый']],
    ['potassium-sulfate', ['сульфат калію', 'сульфат калия', 'калій сірчанокислий', 'сірчанокислий калій', 'solupotasse']],
    ['potassium-nitrate', ['калійна селітра', 'калійная селітра', 'нітрат калію', 'multi-k']],
    ['magnesium-sulfate', ['сульфат магнію', 'сульфат магния', 'kieserit']],
    ['nitroammophoska-16', ['нітроамофоска', 'нитроаммофоска', '16-16-16', '16:16:16', '15:15:15']],
    ['diammophoska-9', ['діамофоска', 'диамофоска', '9-25-25', '10-26-26']],
    ['yaramila-cropcare', ['yaramila', 'cropcare', 'яраміла', 'яра міла']],
    ['rosafert-12', ['rosafert', 'розаферт']],
    ['npk-20-20-20', ['20-20-20', '20:20:20']],
    ['lime', ['вапно', 'известь', 'вапняк', 'дефекат']],
    ['dolomite', ['доломіт', 'доломит']],
  ];

  for (const [id, keys] of keywordPairs) {
    if (catalog.some((c) => c.id === id) && keys.some((k) => q.includes(k))) {
      return id;
    }
  }

  for (const item of catalog) {
    const words = item.name
      .toLowerCase()
      .split(/[\s(),/]+/)
      .filter((w) => w.length >= 4);
    if (words.some((w) => q.includes(w))) {
      return item.id;
    }
  }
  return null;
}

interface JsonLdExtractedOffer {
  price: number;
  currency: CurrencyCode;
  name?: string;
  supplier?: string;
  inStock?: boolean | null;
}

function walkJsonLdNodes(node: any, out: JsonLdExtractedOffer[], productSnippets: string[]): void {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) {
    for (const item of node) walkJsonLdNodes(item, out, productSnippets);
    return;
  }

  if (Array.isArray(node['@graph'])) {
    walkJsonLdNodes(node['@graph'], out, productSnippets);
  }

  const nodeType = String(node['@type'] || '');
  if (nodeType.includes('Product') && node.offers) {
    productSnippets.push(JSON.stringify(node).slice(0, 2500));
    const offers = Array.isArray(node.offers) ? node.offers : [node.offers];
    for (const offer of offers) {
      const nested = Array.isArray(offer?.offers) ? offer.offers : [offer];
      for (const o of nested) {
        const p = parseNumericPrice(o?.price ?? o?.lowPrice ?? o?.highPrice);
        if (p) {
          out.push({
            price: p,
            currency: normalizeCurrency(o?.priceCurrency),
            name: typeof node?.name === 'string' ? node.name : undefined,
            supplier: typeof o?.seller?.name === 'string' ? o.seller.name : undefined,
            inStock:
              typeof o?.availability === 'string'
                ? o.availability.includes('InStock')
                  ? true
                  : o.availability.includes('OutOfStock')
                    ? false
                    : null
                : null,
          });
        }
      }
    }
  }

  if (nodeType.includes('ItemList') && Array.isArray(node.itemListElement)) {
    for (const el of node.itemListElement.slice(0, 20)) {
      walkJsonLdNodes(el?.item || el, out, productSnippets);
    }
  }
}

interface ScrapedCardOffer {
  productName: string;
  rawPrice: number;
  currency: CurrencyCode;
  supplier: string;
  sourceUrl: string;
  weightInfo: { weightKg: number; unitLabel: string } | null;
}

function extractStoreCards($: cheerio.CheerioAPI, pageUrl: string, siteName: string): ScrapedCardOffer[] {
  const host = new URL(pageUrl).hostname.toLowerCase();
  const origin = new URL(pageUrl).origin;
  const results: ScrapedCardOffer[] = [];
  const seenUrls = new Set<string>();

  // 1. Bigl.ua product cards
  if (host.includes('bigl.ua')) {
    $('a[href*="/p"]').each((_, a) => {
      const rawHref = $(a).attr('href') || '';
      if (!/\/p\d+/.test(rawHref)) return;
      const cleanUrl = rawHref.split('?')[0];
      const absUrl = cleanUrl.startsWith('http') ? cleanUrl : `${origin}${cleanUrl}`;
      if (seenUrls.has(absUrl)) return;

      const card = $(a).parent().parent();
      const cardText = card.text().replace(/\s+/g, ' ').trim();
      if (!cardText || cardText.length > 320 || !cardText.includes('₴')) return;

      const priceMatch = cardText.match(/(\d[\d\s]{0,8}(?:[.,]\d{1,2})?)\s*₴/);
      if (!priceMatch || priceMatch.index === undefined) return;
      const rawPrice = parseNumericPrice(priceMatch[1]);
      if (!rawPrice) return;

      const titlePart = cardText
        .slice(0, priceMatch.index)
        .replace(/^(?:Топ|Хіт|Акція)\s+/i, '')
        .trim();
      if (!titlePart || titlePart.length < 4) return;

      const afterBuy = cardText.split('Купити')[1] || '';
      const supplier = afterBuy.replace(/\d+(?:[.,]\d+)?\s*$/, '').trim() || 'Bigl.ua';
      const weightInfo = extractWeightInfo(titlePart) || extractWeightInfo(cardText.slice(priceMatch.index, priceMatch.index + 30));

      seenUrls.add(absUrl);
      results.push({
        productName: titlePart,
        rawPrice,
        currency: 'UAH',
        supplier,
        sourceUrl: absUrl,
        weightInfo,
      });
    });
    return results;
  }

  // 2. Epicentrk.ua search / catalog cards
  if (host.includes('epicentrk.ua')) {
    $('a[href*="/shop/"]').each((_, a) => {
      const rawHref = $(a).attr('href') || '';
      if (!rawHref.includes('/shop/')) return;
      const cleanHref = rawHref.split('?')[0];
      const absUrl = cleanHref.startsWith('http') ? cleanHref : `${origin}${cleanHref}`;
      if (seenUrls.has(absUrl)) return;

      const card = $(a).closest('article, div');
      const cardText = card.text().replace(/\s+/g, ' ').trim();
      if (!cardText || cardText.length < 18 || cardText.length > 320 || !/(₴|грн)/.test(cardText)) return;

      // Capture the actual selling price right before ₴/шт. or ₴/кг or ₴ (not old strikethrough price)
      const priceMatches = [...cardText.matchAll(/(\d[\d\s]{0,8}(?:[.,]\d{1,2})?)\s*(?:₴|грн)(?:\/(?:шт|кг|уп|л))?/gi)];
      if (priceMatches.length === 0) return;
      // Ignore Visa -10% promo banner text at the start and discount delta like "-116.40 ₴"
      const validPriceMatches = priceMatches.filter((m) => {
        const before = cardText.slice(Math.max(0, (m.index || 0) - 4), m.index || 0);
        return !before.includes('-');
      });
      const chosenMatch = validPriceMatches[validPriceMatches.length - 1] || priceMatches[priceMatches.length - 1];
      const rawPrice = parseNumericPrice(chosenMatch[1]);
      if (!rawPrice) return;

      const linkTitle = $(a).text().replace(/\s+/g, ' ').trim();
      const firstPriceIdx = cardText.search(/\d[\d\s]{0,8}(?:[.,]\d{1,2})?\s*(?:₴|грн)/);
      const rawPrefix = (linkTitle.length > 6 ? linkTitle : cardText.slice(0, firstPriceIdx > 0 ? firstPriceIdx : 120))
        .replace(/^-10%[^А-Яа-яІіЇїЄєҐґA-Za-z]+/i, '')
        .replace(/^Безкоштовна доставка в поштомати Епіцентр\s*/i, '')
        .replace(/^.*А-Банк\s*/i, '')
        .replace(/оцінити.*$/i, '')
        .trim();

      if (!rawPrefix || rawPrefix.length < 5) return;
      const isPerKgPrice = /₴\/кг/i.test(chosenMatch[0]);
      const weightInfo = isPerKgPrice
        ? { weightKg: 1, unitLabel: '1 кг' }
        : extractWeightInfo(rawPrefix) || extractWeightInfo(cardText);

      seenUrls.add(absUrl);
      results.push({
        productName: rawPrefix,
        rawPrice,
        currency: 'UAH',
        supplier: 'Епіцентр К',
        sourceUrl: absUrl,
        weightInfo,
      });
    });
    return results;
  }

  // 3. Generic WooCommerce / OpenCart / e-commerce cards
  $('.product-layout, .product-thumb, li.product, .product-card, .product-item, article[class*="product"]').each((_, el) => {
    const block = $(el);
    const titleEl = block.find('h2 a, h3 a, h4 a, .woocommerce-loop-product__title, .name a, .caption a, .product-title').first();
    const productName = titleEl.text().replace(/\s+/g, ' ').trim();
    const href = titleEl.attr('href') || block.find('a').first().attr('href') || pageUrl;
    const absUrl = href.startsWith('http') ? href : `${origin}${href.startsWith('/') ? '' : '/'}${href}`;
    const priceText = block.find('.price, [class*="price"]').first().text().replace(/\s+/g, ' ').trim();
    const priceMatch = priceText.match(/(\d[\d\s]{0,8}(?:[.,]\d{1,2})?)\s*(?:₴|грн|UAH|USD|\$|EUR|€)/i);
    if (!productName || !priceMatch) return;
    const rawPrice = parseNumericPrice(priceMatch[1]);
    if (!rawPrice) return;
    if (seenUrls.has(absUrl)) return;
    seenUrls.add(absUrl);
    results.push({
      productName,
      rawPrice,
      currency: normalizeCurrency(priceText),
      supplier: siteName,
      sourceUrl: absUrl,
      weightInfo: extractWeightInfo(productName) || extractWeightInfo(priceText),
    });
  });

  return results;
}

interface ExtractedHtmlContext {
  title: string;
  h1: string;
  siteName: string;
  jsonLdSnippets: string[];
  metaPrices: JsonLdExtractedOffer[];
  cards: ScrapedCardOffer[];
  cleanText: string;
}

function extractHtmlContext(html: string, pageUrl: string): ExtractedHtmlContext {
  const $ = cheerio.load(html);
  const title = $('title').first().text().trim() || $('h1').first().text().trim() || new URL(pageUrl).hostname;
  const h1 = $('h1').first().text().replace(/\s+/g, ' ').trim();
  const siteName =
    $('meta[property="og:site_name"]').attr('content')?.trim() ||
    new URL(pageUrl).hostname.replace(/^www\./, '');

  const jsonLdSnippets: string[] = [];
  const metaPrices: JsonLdExtractedOffer[] = [];

  $('script[type="application/ld+json"]').each((_, el) => {
    const raw = $(el).text().trim();
    if (!raw) return;
    try {
      const parsed = JSON.parse(raw);
      walkJsonLdNodes(parsed, metaPrices, jsonLdSnippets);
    } catch {
      // Ignore malformed JSON-LD blocks
    }
  });

  const metaPriceRaw =
    $('meta[property="product:price:amount"]').attr('content') ||
    $('meta[property="og:price:amount"]').attr('content') ||
    $('[itemprop="price"]').attr('content') ||
    $('[itemprop="price"]').first().text();

  const metaCurrencyRaw =
    $('meta[property="product:price:currency"]').attr('content') ||
    $('meta[property="og:price:currency"]').attr('content') ||
    $('[itemprop="priceCurrency"]').attr('content');

  const metaParsed = parseNumericPrice(metaPriceRaw);
  if (metaParsed) {
    metaPrices.push({
      price: metaParsed,
      currency: normalizeCurrency(metaCurrencyRaw),
      name: h1 || title,
      supplier: siteName,
    });
  }

  // Extract structured store cards before removing navigation wrappers
  const $clone = cheerio.load(html);
  $clone('script, style, noscript, svg, iframe, header, nav, footer, aside').remove();
  const cards = extractStoreCards($clone, pageUrl, siteName);

  // Format table rows cleanly so price-lists stay structured
  const tableLines: string[] = [];
  $clone('table tr').each((_, tr) => {
    const cells: string[] = [];
    $clone(tr)
      .find('th, td')
      .each((__, td) => {
        const txt = $clone(td).text().replace(/\s+/g, ' ').trim();
        if (txt) cells.push(txt);
      });
    if (cells.length >= 2) {
      tableLines.push(cells.join(' | '));
    }
  });

  const mainContainer = $clone('main, #content, [role="main"]').first();
  const bodyText = (mainContainer.length ? mainContainer : $clone('body'))
    .text()
    .replace(/[ \t]+/g, ' ')
    .replace(/\n\s*\n+/g, '\n')
    .trim();

  const cardLines = cards
    .slice(0, 25)
    .map(
      (c) =>
        `${c.productName} | ${c.rawPrice} ${c.currency} | ${c.weightInfo?.unitLabel || '?'} | ${c.supplier}`
    );

  const combinedText = [
    `TITLE: ${title}`,
    h1 ? `H1: ${h1}` : '',
    cardLines.length > 0 ? `PRODUCT CARDS:\n${cardLines.join('\n')}` : '',
    tableLines.length > 0 ? `TABLES:\n${tableLines.slice(0, 120).join('\n')}` : '',
    `PAGE TEXT:\n${bodyText}`,
  ]
    .filter(Boolean)
    .join('\n\n')
    .slice(0, 22000);

  return {
    title,
    h1,
    siteName,
    jsonLdSnippets,
    metaPrices,
    cards,
    cleanText: combinedText,
  };
}

function buildOfferFromRaw(
  productName: string,
  rawPrice: number,
  currency: CurrencyCode,
  supplier: string,
  sourceUrl: string,
  sourceTitle: string,
  weightInfo: { weightKg: number; unitLabel: string } | null,
  catalog: CatalogPromptEntry[],
  inStock?: boolean | null
): ParsedWebOffer | null {
  if (!Number.isFinite(rawPrice) || rawPrice <= 0) return null;
  // Infer unit weight if missing: >= 12,000 UAH for mineral fertilizers with no small weight is typically 1 ton
  const resolvedWeight = weightInfo || (rawPrice >= 8000 && currency === 'UAH'
    ? { weightKg: 1000, unitLabel: '1 т (орієнтовно)' }
    : { weightKg: 1000, unitLabel: '1 т' });

  const pricePerTon = Math.round((rawPrice / resolvedWeight.weightKg) * 1000);
  if (!Number.isFinite(pricePerTon) || pricePerTon <= 0) return null;

  return {
    productName: productName.trim(),
    matchedFertilizerId: guessCatalogId(productName, catalog),
    pricePerTon,
    rawPrice,
    unitLabel: resolvedWeight.unitLabel,
    unitWeightKg: resolvedWeight.weightKg,
    currency,
    supplier: supplier.trim() || new URL(sourceUrl).hostname.replace(/^www\./, ''),
    sourceUrl,
    sourceTitle,
    inStock: inStock ?? null,
    notes:
      resolvedWeight.weightKg !== 1000
        ? `Перераховано з ${rawPrice.toLocaleString('uk-UA')} за ${resolvedWeight.unitLabel}`
        : undefined,
  };
}

function extractDeterministicOffers(
  ctx: ExtractedHtmlContext,
  pageUrl: string,
  catalog: CatalogPromptEntry[]
): ParsedWebOffer[] {
  const offers: ParsedWebOffer[] = [];

  // 1. Store cards (search results / multi-product catalog page)
  if (ctx.cards.length > 0) {
    for (const c of ctx.cards.slice(0, 20)) {
      const offer = buildOfferFromRaw(
        c.productName,
        c.rawPrice,
        c.currency,
        c.supplier,
        c.sourceUrl,
        ctx.title,
        c.weightInfo,
        catalog
      );
      if (offer) offers.push(offer);
    }
    if (offers.length > 0) return offers;
  }

  // 2. JSON-LD & OpenGraph / Microdata product offers
  if (ctx.metaPrices.length > 0) {
    for (const mp of ctx.metaPrices) {
      const prodName = mp.name || ctx.h1 || ctx.title;
      const w = extractWeightInfo(prodName) || extractWeightInfo(ctx.title) || extractWeightInfo(ctx.cleanText.slice(0, 1200));
      const offer = buildOfferFromRaw(
        prodName,
        mp.price,
        mp.currency,
        mp.supplier || ctx.siteName,
        pageUrl,
        ctx.title,
        w,
        catalog,
        mp.inStock
      );
      if (offer) offers.push(offer);
    }
    if (offers.length > 0) return offers;
  }

  // 3. Single product page visible price pattern fallback (e.g. Epicentr single page without JSON-LD)
  const productTitle = ctx.h1 || ctx.title;
  const textSample = ctx.cleanText.slice(0, 3500);
  const visiblePriceMatches = [
    ...textSample.matchAll(/(\d[\d\s]{0,8}(?:[.,]\d{1,2})?)\s*(₴|грн|UAH|USD|\$|EUR|€)(?:\s*\/\s*(шт|кг|т|тонн[аиу]?|уп|л))?/gi),
  ].filter((m) => {
    const before = textSample.slice(Math.max(0, (m.index || 0) - 4), m.index || 0);
    return !before.includes('-');
  });

  if (visiblePriceMatches.length > 0) {
    // Prefer match with explicit unit (/шт, /кг, /т) or first reasonable price
    const preferred =
      visiblePriceMatches.find((m) => Boolean(m[3])) || visiblePriceMatches[0];
    const rawPrice = parseNumericPrice(preferred[1]);
    if (rawPrice) {
      const explicitUnit = preferred[3]?.toLowerCase();
      let w = extractWeightInfo(productTitle) || extractWeightInfo(ctx.title);
      if (explicitUnit === 'кг') {
        w = { weightKg: 1, unitLabel: '1 кг' };
      } else if (explicitUnit && explicitUnit.startsWith('т')) {
        w = { weightKg: 1000, unitLabel: '1 т' };
      } else if (!w) {
        w = extractWeightInfo(textSample);
      }
      const offer = buildOfferFromRaw(
        productTitle,
        rawPrice,
        normalizeCurrency(preferred[2]),
        ctx.siteName,
        pageUrl,
        ctx.title,
        w,
        catalog
      );
      if (offer) offers.push(offer);
    }
  }

  return offers;
}

function sanitizeOffer(raw: any, fallbackUrl: string, fallbackTitle: string): ParsedWebOffer | null {
  const rawPrice = Number(raw?.rawPrice ?? raw?.pricePerTon);
  const unitWeightKg = Number(raw?.unitWeightKg) > 0 ? Number(raw.unitWeightKg) : 1000;
  if (!Number.isFinite(rawPrice) || rawPrice <= 0) return null;

  const computedPerTon =
    Number(raw?.pricePerTon) > 0
      ? Math.round(Number(raw.pricePerTon))
      : Math.round((rawPrice / unitWeightKg) * 1000);

  if (!Number.isFinite(computedPerTon) || computedPerTon <= 0) return null;

  let safeUrl = fallbackUrl;
  if (typeof raw?.sourceUrl === 'string' && raw.sourceUrl.trim()) {
    try {
      const u = new URL(raw.sourceUrl.trim());
      if (u.protocol === 'http:' || u.protocol === 'https:') {
        safeUrl = u.toString();
      }
    } catch {
      // keep fallbackUrl
    }
  }

  let fallbackSupplier = 'Постачальник';
  if (safeUrl) {
    try {
      fallbackSupplier = new URL(safeUrl).hostname.replace(/^www\./, '') || fallbackSupplier;
    } catch {
      // ignore invalid fallbackUrl
    }
  }

  return {
    productName: String(raw?.productName || 'Добриво').trim(),
    matchedFertilizerId:
      typeof raw?.matchedFertilizerId === 'string' && raw.matchedFertilizerId
        ? raw.matchedFertilizerId
        : null,
    pricePerTon: computedPerTon,
    rawPrice,
    unitLabel: String(raw?.unitLabel || (unitWeightKg === 1000 ? '1 т' : `${unitWeightKg} кг`)).trim(),
    unitWeightKg,
    currency: normalizeCurrency(raw?.currency),
    supplier: String(raw?.supplier || fallbackSupplier).trim(),
    sourceUrl: safeUrl,
    sourceTitle: String(raw?.sourceTitle || fallbackTitle).trim(),
    inStock: typeof raw?.inStock === 'boolean' ? raw.inStock : null,
    notes: typeof raw?.notes === 'string' && raw.notes.trim() ? raw.notes.trim() : undefined,
  };
}

function mapGeminiError(err: unknown): PriceParserError {
  const msg = err instanceof Error ? err.message : String(err);
  if (msg.includes('403') || msg.includes('PERMISSION_DENIED') || msg.includes('API_KEY_INVALID') || msg.includes('400')) {
    return new PriceParserError(
      'Не вдалося авторизувати запит AI-парсингу. Перевірте налаштування змінної GEMINI_API_KEY на сервері.',
      502
    );
  }
  if (msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED')) {
    return new PriceParserError(
      'Перевищено ліміт запитів до AI-сервісу. Спробуйте трохи пізніше або використайте ручне введення.',
      429
    );
  }
  return new PriceParserError('Помилка під час AI-обробки сторінки. Спробуйте інше посилання або ручне введення.', 502);
}

const OFFER_ARRAY_SCHEMA = {
  type: Type.ARRAY,
  items: {
    type: Type.OBJECT,
    properties: {
      productName: { type: Type.STRING, description: 'Exact fertilizer name found on the web resource.' },
      matchedFertilizerId: {
        type: Type.STRING,
        description: 'Matching ID from the provided catalog list, or empty string if no match.',
      },
      rawPrice: { type: Type.NUMBER, description: 'Exact numeric price quoted on the page/source.' },
      unitWeightKg: {
        type: Type.NUMBER,
        description:
          'Weight in kg for rawPrice (1000 for 1 ton or 1000kg big-bag, 50 for 50kg bag, 25 for 25kg bag, 1 for 1kg, 0.5 for 500g).',
      },
      unitLabel: {
        type: Type.STRING,
        description: 'Human-readable packaging unit from the source, e.g. "1 т", "мішок 25 кг", "біг-бег 1000 кг".',
      },
      pricePerTon: { type: Type.NUMBER, description: 'Normalized price per 1000 kg (1 ton).' },
      currency: { type: Type.STRING, description: 'UAH, USD, or EUR' },
      supplier: { type: Type.STRING, description: 'Seller, shop, or portal name.' },
      sourceUrl: { type: Type.STRING, description: 'Exact http/https URL of the source.' },
      inStock: { type: Type.BOOLEAN, description: 'Whether the product is indicated as in stock.' },
      notes: { type: Type.STRING, description: 'Short delivery, packaging, or price note in Ukrainian.' },
    },
    required: ['productName', 'rawPrice', 'unitWeightKg', 'unitLabel', 'pricePerTon', 'currency', 'supplier'],
  },
};

export async function parsePricesFromUrl(
  rawUrl: string,
  catalog: CatalogPromptEntry[]
): Promise<{ offers: ParsedWebOffer[]; pageTitle: string; finalUrl: string; method: string }> {
  const safeUrl = await assertSafePublicUrl(rawUrl);
  const fetched = await safeFetchWebPage(safeUrl.toString(), 8000);
  const ai = getGeminiClient();

  // If site blocked direct fetch (403/429/timeout) and Gemini is available, try urlContext
  if ((fetched.status === 0 || fetched.status >= 400 || !fetched.html) && ai) {
    try {
      const catalogText = catalog.map((c) => `${c.id}: ${c.name}`).join('\n');
      const res = await generateGeminiContentWithFallback(
        ai,
        `Прочитай веб-сторінку ${safeUrl.toString()} і витягни ТІЛЬКИ реальні ціни на добрива, які реально вказані на цій сторінці.
Не вигадуй цін! Якщо ціни немає або сторінка недоступна — поверни порожній масив.
Каталог добрив для зіставлення ID:
${catalogText}`,
        {
          tools: [{ urlContext: {} }],
          responseMimeType: 'application/json',
          responseSchema: OFFER_ARRAY_SCHEMA,
        }
      );
      const rawOffers = JSON.parse((res.text ?? '[]').trim());
      const offers = (Array.isArray(rawOffers) ? rawOffers : [])
        .map((o) => sanitizeOffer(o, safeUrl.toString(), safeUrl.hostname))
        .filter((o): o is ParsedWebOffer => Boolean(o));

      if (offers.length > 0) {
        return {
          offers,
          pageTitle: safeUrl.hostname,
          finalUrl: safeUrl.toString(),
          method: 'url_context',
        };
      }
    } catch {
      // Fall through to informative message below
    }
  }

  if (fetched.status === 0 || fetched.status >= 400 || !fetched.html) {
    const host = safeUrl.hostname.replace(/^www\./, '');
    if (fetched.errorKind === 'timeout') {
      throw new PriceParserError(
        `Сайт "${host}" не відповів вчасно або блокує автоматичні запити. Спробуйте посилання з bigl.ua, epicentrk.ua, прайс-листа постачальника або скористайтесь вкладкою «Пошук в інтернеті».`,
        504
      );
    }
    throw new PriceParserError(
      fetched.status > 0
        ? `Сайт "${host}" повернув код відповіді ${fetched.status} і не надав сторінку. Спробуйте посилання з bigl.ua, epicentrk.ua або введіть ціну вручну.`
        : `Не вдалося підключитися до "${host}". Перевірте посилання або введіть ціну вручну.`,
      502
    );
  }

  const ctx = extractHtmlContext(fetched.html, fetched.finalUrl);
  const deterministicOffers = extractDeterministicOffers(ctx, fetched.finalUrl, catalog);

  // Use Gemini to parse complex tables/pages or verify when deterministic extraction didn't capture multiple/tabular rows
  if (ai && (deterministicOffers.length === 0 || ctx.cleanText.includes('TABLES:'))) {
    try {
      const catalogText = catalog.map((c) => `${c.id}: ${c.name}`).join('\n');
      const prompt = `Ти парсер реальних цін на мінеральні добрива.
Проаналізуй витягнутий вміст веб-сторінки (${fetched.finalUrl}) і знайди всі реальні пропозиції добрив з цінами.

ПРАВИЛА:
1. Витягуй ТІЛЬКИ ті ціни, які дійсно присутні у тексті, картках, таблицях або JSON-LD сторінки. Ніколи не вигадуй та не оцінюй ціну приблизно.
2. Визнач фасування для кожної ціни:
   - якщо ціна за 1 т або 1000 кг (біг-бег) -> unitWeightKg = 1000, pricePerTon = rawPrice
   - якщо ціна за мішок 25 кг -> unitWeightKg = 25, pricePerTon = rawPrice * 40
   - якщо ціна за мішок 50 кг -> unitWeightKg = 50, pricePerTon = rawPrice * 20
   - якщо ціна за 1 кг або 1 л -> unitWeightKg = 1, pricePerTon = rawPrice * 1000
3. Зістав знайдене добриво з каталогом (вкажи matchedFertilizerId з переліку нижче або "" якщо немає відповідності).
4. Якщо ціни на сторінці немає (наприклад, "ціна за запитом") — поверни порожній масив [].

Каталог добрив:
${catalogText}

Постачальник за замовчуванням: ${ctx.siteName}
Знайдені мета-ціни: ${JSON.stringify(ctx.metaPrices)}
JSON-LD: ${ctx.jsonLdSnippets.join('\n').slice(0, 4000)}

Вміст сторінки:
${ctx.cleanText}`;

      const res = await generateGeminiContentWithFallback(ai, prompt, {
        responseMimeType: 'application/json',
        responseSchema: OFFER_ARRAY_SCHEMA,
      });

      const parsedJson = JSON.parse((res.text ?? '[]').trim());
      const aiOffers = (Array.isArray(parsedJson) ? parsedJson : [])
        .map((o) => sanitizeOffer({ ...o, sourceUrl: fetched.finalUrl }, fetched.finalUrl, ctx.title))
        .filter((o): o is ParsedWebOffer => Boolean(o));

      if (aiOffers.length > 0) {
        return {
          offers: aiOffers,
          pageTitle: ctx.title,
          finalUrl: fetched.finalUrl,
          method: 'html_gemini',
        };
      }
    } catch (err) {
      if (deterministicOffers.length === 0) {
        throw mapGeminiError(err);
      }
    }
  }

  return {
    offers: deterministicOffers,
    pageTitle: ctx.title,
    finalUrl: fetched.finalUrl,
    method: 'html_structured',
  };
}

const SEARCH_SYNONYMS: Record<string, { searchTerms: string[]; requiredAny: string[]; rejectWords?: string[] }> = {
  'ammonium-nitrate': {
    searchTerms: ['аміачна селітра 50 кг', 'аміачна селітра'],
    requiredAny: ['селітр', 'селитр', 'нітрат амоні'],
    rejectWords: ['кальцієв', 'калієв', 'калійн', 'магнієв'],
  },
  urea: {
    searchTerms: ['карбамід добриво', 'карбамід 50 кг'],
    requiredAny: ['карбамід', 'карбамид', 'сечовин', 'мочевин'],
  },
  'kas-32': {
    searchTerms: ['кас-32 добриво', 'кас 32'],
    requiredAny: ['кас-32', 'кас 32', 'кас32', 'карбамідно'],
  },
  'ammonium-sulfate': {
    searchTerms: ['сульфат амонію добриво'],
    requiredAny: ['сульфат амоні', 'сульфат аммони'],
  },
  'calcium-nitrate': {
    searchTerms: ['кальцієва селітра', 'нітрат кальцію'],
    requiredAny: ['кальцієв', 'кальциев', 'нітрат кальці', 'calcinit', 'ducanit'],
  },
  'magnesium-nitrate': {
    searchTerms: ['нітрат магнію', 'магнієва селітра'],
    requiredAny: ['магнієв', 'магниев', 'нітрат магні'],
  },
  'phosphoric-acid': {
    searchTerms: ['ортофосфорна кислота', 'фосфорна кислота'],
    requiredAny: ['ортофосфорн', 'фосфорн'],
  },
  superphosphate: {
    searchTerms: ['суперфосфат добриво'],
    requiredAny: ['суперфосфат'],
    rejectWords: ['подвійн', 'двойн', 'монокалі', 'монофосфат'],
  },
  'double-superphosphate': {
    searchTerms: ['подвійний суперфосфат'],
    requiredAny: ['подвійний суперфосфат', 'двойной суперфосфат'],
  },
  ammophos: {
    searchTerms: ['амофос добриво', 'амофос 12 52'],
    requiredAny: ['амофос', 'аммофос', '12:52', '12-52', '11:52'],
    rejectWords: ['нітроамофос', 'діамофос'],
  },
  'map-soluble': {
    searchTerms: ['моноамонійфосфат 12 61'],
    requiredAny: ['моноамоній', 'моноаммони', '12-61', '12:61'],
  },
  'mkp-soluble': {
    searchTerms: ['монокалійфосфат', 'монофосфат калію'],
    requiredAny: ['монокалій', 'монокалий', 'монофосфат калі'],
  },
  'potassium-chloride': {
    searchTerms: ['калій хлористий добриво'],
    requiredAny: ['хлорист', 'калій хлор'],
  },
  'potassium-sulfate': {
    searchTerms: ['сульфат калію добриво', 'сульфат калію 25 кг'],
    requiredAny: ['сульфат калі', 'сульфат кали', 'сірчанокисл'],
  },
  'potassium-nitrate': {
    searchTerms: ['калійна селітра', 'нітрат калію'],
    requiredAny: ['калійн', 'калієв', 'калийная', 'нітрат калі', 'multi-k'],
  },
  'magnesium-sulfate': {
    searchTerms: ['сульфат магнію добриво'],
    requiredAny: ['сульфат магні', 'сульфат магни'],
  },
  'nitroammophoska-16': {
    searchTerms: ['нітроамофоска 16 16 16', 'нітроамофоска 50 кг'],
    requiredAny: ['нітроамофос', 'нитроаммофос', '16-16-16', '16:16:16', '15:15:15'],
  },
  'diammophoska-9': {
    searchTerms: ['діамофоска 9 25 25', 'діамофоска добриво'],
    requiredAny: ['діамофос', 'диамофос', '9-25-25', '10-26-26'],
  },
  'yaramila-cropcare': {
    searchTerms: ['yaramila cropcare 25 кг', 'yaramila'],
    requiredAny: ['yaramila', 'cropcare', 'яраміла', 'яра міла'],
  },
  'rosafert-12': {
    searchTerms: ['rosafert 12 12 17', 'розаферт'],
    requiredAny: ['rosafert', 'розаферт'],
  },
  'npk-20-20-20': {
    searchTerms: ['добриво npk 20 20 20'],
    requiredAny: ['20-20-20', '20:20:20', '20/20/20'],
  },
  lime: {
    searchTerms: ['вапно гашене 25 кг', 'вапнякове борошно'],
    requiredAny: ['вапно', 'известь', 'вапняк', 'дефекат'],
  },
  dolomite: {
    searchTerms: ['доломітове борошно'],
    requiredAny: ['доломіт', 'доломит'],
  },
};

function buildSearchConfig(
  q: SearchPriceQuery,
  catalog: CatalogPromptEntry[]
): {
  searchTerms: string[];
  requiredAny: string[];
  rejectWords: string[];
} {
  const presetById = SEARCH_SYNONYMS[q.fertilizerId];
  if (presetById) {
    return {
      searchTerms: presetById.searchTerms,
      requiredAny: presetById.requiredAny,
      rejectWords: presetById.rejectWords || [],
    };
  }

  const synonymCatalog: CatalogPromptEntry[] = [
    ...catalog,
    ...Object.keys(SEARCH_SYNONYMS).map((id) => ({ id, name: id })),
  ];
  const guessedId = guessCatalogId(q.name, synonymCatalog);
  if (guessedId && SEARCH_SYNONYMS[guessedId]) {
    const preset = SEARCH_SYNONYMS[guessedId];
    return {
      searchTerms: preset.searchTerms,
      requiredAny: preset.requiredAny,
      rejectWords: preset.rejectWords || [],
    };
  }

  const npkMatch = q.name.match(/(\d{1,2})\s*[-:/]\s*(\d{1,2})\s*[-:/]\s*(\d{1,2})/);
  if (npkMatch) {
    const [, a, b, c] = npkMatch;
    return {
      searchTerms: [`добриво npk ${a} ${b} ${c}`, `${a}-${b}-${c} добриво`],
      requiredAny: [`${a}-${b}-${c}`, `${a}:${b}:${c}`, `${a}/${b}/${c}`, `${a} ${b} ${c}`],
      rejectWords: [],
    };
  }

  const cleanName = q.name.replace(/\([^)]*\)/g, '').replace(/\s+/g, ' ').trim();
  const words = cleanName
    .toLowerCase()
    .split(/\s+/)
    .filter((w) => w.length >= 4)
    .map((w) => w.slice(0, Math.max(4, w.length - 1)));
  return {
    searchTerms: [cleanName || q.name],
    requiredAny: words.length > 0 ? words : [cleanName.toLowerCase() || q.name.toLowerCase()],
    rejectWords: [],
  };
}

function isRelevantCard(
  productName: string,
  requiredAny: string[],
  rejectWords: string[]
): boolean {
  const lower = productName.toLowerCase();
  // Reject non-fertilizer noise
  if (/(обприскувач|книг|підручник|секатор|шланг|горщик|насіння\s+томат)/i.test(lower)) {
    return false;
  }
  if (rejectWords.some((rw) => lower.includes(rw))) {
    return false;
  }
  return requiredAny.some((kw) => lower.includes(kw));
}

function scoreAgroOffer(offer: ParsedWebOffer): number {
  let score = 0;
  // Prefer agricultural bulk bags / big-bags / tonnage over tiny garden packs
  if (offer.unitWeightKg >= 500) score += 100;
  else if (offer.unitWeightKg >= 20) score += 85;
  else if (offer.unitWeightKg >= 5) score += 55;
  else if (offer.unitWeightKg >= 1) score += 30;
  else score -= 40; // <1kg garden sachet

  // Sanity price per ton range for fertilizers in UAH (2,000 - 350,000 UAH/t)
  if (offer.currency === 'UAH') {
    if (offer.pricePerTon >= 2500 && offer.pricePerTon <= 280000) score += 20;
    else score -= 80;
  }
  return score;
}

function hasMultipleWeightsListed(title: string): boolean {
  const s = title.toLowerCase();
  // Matches e.g. "10 кг, 25 кг, 50 кг" or "1, 5, 10, 20, 25 50 кг"
  if (/\d+\s*(?:,|\/|-)\s*\d+(?:\s*(?:,|\/|-|\s)\s*\d+)*\s*(?:кг|kg|л|l)/iu.test(s)) {
    // Allow NPK ratios like 16-16-16 or 12:52 before kg only if there aren't comma-separated weights
    if (/\d+\s*,\s*\d+[\d\s,]*(?:кг|kg)/iu.test(s)) return true;
  }
  const distinctKg = new Set(
    [...s.matchAll(/(\d+(?:[.,]\d+)?)\s*(?:кг|kg)(?=[^\p{L}]|$)/giu)].map((m) => m[1])
  );
  return distinctKg.size >= 2;
}

async function searchSingleQueryAcrossMarketplaces(
  query: SearchPriceQuery,
  catalog: CatalogPromptEntry[]
): Promise<{ offers: ParsedWebOffer[]; sources: { title: string; uri: string }[] }> {
  const cfg = buildSearchConfig(query, catalog);
  const sources: { title: string; uri: string }[] = [];
  const collected: ParsedWebOffer[] = [];
  const resolvedId = guessCatalogId(query.name, catalog) || query.fertilizerId;
  const isLowerPricedBulk =
    ['lime', 'dolomite', 'superphosphate'].includes(resolvedId) ||
    /(вапн|доломіт|суперфосфат|гіпс)/i.test(query.name);
  const minRealisticPerTon = isLowerPricedBulk ? 1500 : 12000;

  const endpoints: { url: string; siteTitle: string; fallbackSupplier: string }[] = [];
  const primaryTerm = cfg.searchTerms[0];
  endpoints.push({
    url: `https://bigl.ua/ua/search?search_term=${encodeURIComponent(primaryTerm)}`,
    siteTitle: `Bigl.ua — ${primaryTerm}`,
    fallbackSupplier: 'Bigl.ua',
  });
  if (cfg.searchTerms[1]) {
    endpoints.push({
      url: `https://bigl.ua/ua/search?search_term=${encodeURIComponent(cfg.searchTerms[1])}`,
      siteTitle: `Bigl.ua — ${cfg.searchTerms[1]}`,
      fallbackSupplier: 'Bigl.ua',
    });
  }
  endpoints.push({
    url: `https://epicentrk.ua/ua/search/?q=${encodeURIComponent(primaryTerm)}`,
    siteTitle: `Епіцентр — ${primaryTerm}`,
    fallbackSupplier: 'Епіцентр К',
  });

  const fetchedPages = await Promise.all(
    endpoints.map(async (ep) => {
      const page = await safeFetchWebPage(ep.url, 5500);
      return { ep, page };
    })
  );

  for (const { ep, page } of fetchedPages) {
    if (page.status >= 400 || page.status === 0 || !page.html) continue;

    const $ = cheerio.load(page.html);
    $('script, style, noscript, svg, iframe, header, nav, footer, aside').remove();
    const cards = extractStoreCards($, page.finalUrl, ep.fallbackSupplier);

    if (cards.length > 0) {
      sources.push({ title: ep.siteTitle, uri: page.finalUrl });
    }

    for (const c of cards) {
      if (!c.weightInfo) continue;
      if (hasMultipleWeightsListed(c.productName)) continue; // Avoid "від X кг" multi-option price ambiguity
      if (!isRelevantCard(c.productName, cfg.requiredAny, cfg.rejectWords)) continue;
      if (c.weightInfo.weightKg < 0.4 && !['mkp-soluble', 'map-soluble'].includes(query.fertilizerId)) {
        continue;
      }

      const offer = buildOfferFromRaw(
        c.productName,
        c.rawPrice,
        c.currency,
        c.supplier,
        c.sourceUrl,
        ep.siteTitle,
        c.weightInfo,
        catalog
      );
      if (!offer) continue;
      offer.matchedFertilizerId = query.fertilizerId;
      if (offer.pricePerTon < minRealisticPerTon || offer.pricePerTon > 600000) continue;
      collected.push(offer);
    }
  }

  // Deduplicate by supplier + normalized name and pick best agricultural packaging options
  const unique: ParsedWebOffer[] = [];
  const seenKeys = new Set<string>();
  collected.sort((a, b) => scoreAgroOffer(b) - scoreAgroOffer(a) || a.pricePerTon - b.pricePerTon);

  for (const off of collected) {
    const k = `${off.supplier.toLowerCase()}::${off.productName.toLowerCase().slice(0, 35)}`;
    if (seenKeys.has(k)) continue;
    seenKeys.add(k);
    unique.push(off);
    if (unique.length >= 2) break;
  }

  return { offers: unique, sources };
}

function extractJsonArrayFromText(rawText: string): unknown[] {
  const trimmed = rawText.trim();
  if (!trimmed) return [];
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : trimmed;
  try {
    const parsed = JSON.parse(candidate);
    if (Array.isArray(parsed)) return parsed;
    if (parsed && typeof parsed === 'object' && Array.isArray((parsed as { offers?: unknown[] }).offers)) {
      return (parsed as { offers: unknown[] }).offers;
    }
  } catch {
    const start = candidate.indexOf('[');
    const end = candidate.lastIndexOf(']');
    if (start !== -1 && end > start) {
      try {
        const sliced = JSON.parse(candidate.slice(start, end + 1));
        if (Array.isArray(sliced)) return sliced;
      } catch {
        return [];
      }
    }
  }
  return [];
}

async function searchFertilizerPricesWithGemini(
  queries: SearchPriceQuery[],
  region: string,
  catalogEntries: CatalogPromptEntry[]
): Promise<{ offers: ParsedWebOffer[]; sources: { title: string; uri: string }[] }> {
  const ai = getGeminiClient();
  if (!ai || queries.length === 0) {
    return { offers: [], sources: [] };
  }

  const offers: ParsedWebOffer[] = [];
  const sources: { title: string; uri: string }[] = [];
  const seenSourceUris = new Set<string>();

  // Chunk into batches of 5 fertilizers per grounded search call for accuracy & speed
  const chunkSize = 5;
  for (let i = 0; i < queries.length; i += chunkSize) {
    const chunk = queries.slice(i, i + chunkSize);
    const itemsList = chunk.map((q) => `- id: "${q.fertilizerId}", назва: "${q.name}"`).join('\n');

    const prompt = `Знайди через пошук Google актуальні реальні ціни в інтернет-магазинах та у дистриб'юторів (регіон: ${region}) на такі мінеральні добрива:
${itemsList}

КРИТИЧНІ ПРАВИЛА:
1. Повертай ТІЛЬКИ реальні числові ціни, знайдені у результатах пошуку. Ніколи не вигадуй ціни!
2. Якщо для якогось добрива не знайдено конкретної числової ціни — просто пропусти його.
3. Перевагу надавай агро-фасуванню (біг-бег 1000 кг, 1 тонна, мішок 50 кг або 25 кг).
4. Для кожної пропозиції розрахуй pricePerTon = Math.round((rawPrice / unitWeightKg) * 1000).
5. Поверни ЛИШЕ чистий JSON-масив об'єктів (без зайвого тексту) такого формату:
[
  {
    "matchedFertilizerId": "id зі списку вище",
    "productName": "Назва товару з сайту",
    "rawPrice": 21500,
    "unitWeightKg": 1000,
    "unitLabel": "1 т",
    "pricePerTon": 21500,
    "currency": "UAH",
    "supplier": "Назва постачальника або сайту",
    "sourceUrl": "https://...",
    "notes": "коротко про фасування або умови"
  }
]`;

    try {
      const res = await generateGeminiContentWithFallback(ai, prompt, {
        tools: [{ googleSearch: {} }],
      });

      const groundingChunks =
        (res as any)?.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
      const chunkSources: { title: string; uri: string }[] = [];
      for (const ch of groundingChunks) {
        const uri = ch?.web?.uri;
        if (typeof uri === 'string' && /^https?:\/\//i.test(uri)) {
          const title = String(ch?.web?.title || '').trim() || new URL(uri).hostname.replace(/^www\./, '');
          chunkSources.push({ title, uri });
          if (!seenSourceUris.has(uri)) {
            seenSourceUris.add(uri);
            sources.push({ title, uri });
          }
        }
      }

      const fallbackSourceUrl = chunkSources[0]?.uri || '';
      const fallbackSourceTitle = chunkSources[0]?.title || 'Google Search';
      const parsedItems = extractJsonArrayFromText(res.text ?? '');

      for (const raw of parsedItems) {
        const sanitized = sanitizeOffer(raw, fallbackSourceUrl, fallbackSourceTitle);
        if (!sanitized) continue;
        if (sanitized.currency === 'UAH' && (sanitized.pricePerTon < 1500 || sanitized.pricePerTon > 600000)) {
          continue;
        }
        const matchedQuery =
          chunk.find((q) => q.fertilizerId === sanitized.matchedFertilizerId) ||
          chunk.find((q) => {
            const guessed = guessCatalogId(sanitized.productName, catalogEntries);
            return guessed === q.fertilizerId;
          });
        if (matchedQuery) {
          sanitized.matchedFertilizerId = matchedQuery.fertilizerId;
        }
        offers.push(sanitized);
      }
    } catch {
      // Keep any offers collected from other chunks or direct scraping
    }
  }

  return { offers, sources };
}

export async function searchFertilizerPricesOnWeb(
  queries: SearchPriceQuery[],
  region = 'Україна'
): Promise<{
  offers: ParsedWebOffer[];
  sources: { title: string; uri: string }[];
  aiFallbackEnabled: boolean;
}> {
  const catalogEntries: CatalogPromptEntry[] = queries.map((q) => ({
    id: q.fertilizerId,
    name: q.name,
  }));

  const allOffers: ParsedWebOffer[] = [];
  const allSources: { title: string; uri: string }[] = [];
  const seenSourceUris = new Set<string>();
  const matchedQueryIds = new Set<string>();

  // 1. Direct marketplace scraping in batches of 3 queries concurrently
  const batchSize = 3;
  for (let i = 0; i < queries.length; i += batchSize) {
    const batch = queries.slice(i, i + batchSize);
    const results = await Promise.all(
      batch.map((q) => searchSingleQueryAcrossMarketplaces(q, catalogEntries))
    );
    for (const res of results) {
      for (const offer of res.offers) {
        allOffers.push(offer);
        if (offer.matchedFertilizerId) {
          matchedQueryIds.add(offer.matchedFertilizerId);
        }
      }
      for (const src of res.sources) {
        if (!seenSourceUris.has(src.uri)) {
          seenSourceUris.add(src.uri);
          allSources.push(src);
        }
      }
    }
  }

  // 2. Gemini Google Search grounding fallback for any queries blocked/unmatched on datacenter IPs (e.g. Vercel)
  const aiConfigured = isGeminiConfigured();
  const missingQueries = queries.filter((q) => !matchedQueryIds.has(q.fertilizerId));
  if (aiConfigured && missingQueries.length > 0) {
    const aiResult = await searchFertilizerPricesWithGemini(missingQueries, region, catalogEntries);
    for (const offer of aiResult.offers) {
      allOffers.push(offer);
    }
    for (const src of aiResult.sources) {
      if (!seenSourceUris.has(src.uri)) {
        seenSourceUris.add(src.uri);
        allSources.push(src);
      }
    }
  }

  return {
    offers: allOffers,
    sources: allSources,
    aiFallbackEnabled: aiConfigured,
  };
}
