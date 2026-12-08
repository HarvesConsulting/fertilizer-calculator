import type { IncomingMessage, ServerResponse } from 'node:http';
import {
  isGeminiConfigured,
  parsePricesFromUrl,
  PriceParserError,
  searchFertilizerPricesOnWeb,
} from './priceParser.ts';

export type NodeHttpRequest = IncomingMessage & {
  body?: unknown;
};

export type NodeHttpResponse = ServerResponse & {
  status?: (code: number) => NodeHttpResponse;
  json?: (payload: unknown) => void;
};

const MAX_BODY_BYTES = 128 * 1024;

export function sendJson(res: NodeHttpResponse, statusCode: number, payload: unknown): void {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.statusCode = statusCode;
  res.end(JSON.stringify(payload));
}

async function readJsonBody(req: NodeHttpRequest): Promise<Record<string, unknown>> {
  if (req.body !== undefined && req.body !== null) {
    if (typeof req.body === 'object' && !Buffer.isBuffer(req.body)) {
      return req.body as Record<string, unknown>;
    }
    if (typeof req.body === 'string') {
      if (!req.body.trim()) return {};
      const parsed = JSON.parse(req.body);
      return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
    }
    if (Buffer.isBuffer(req.body)) {
      const text = req.body.toString('utf8');
      if (!text.trim()) return {};
      const parsed = JSON.parse(text);
      return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
    }
  }

  return await new Promise<Record<string, unknown>>((resolve, reject) => {
    const chunks: Buffer[] = [];
    let totalBytes = 0;

    req.on('data', (chunk: Buffer | string) => {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      totalBytes += buf.length;
      if (totalBytes > MAX_BODY_BYTES) {
        reject(new PriceParserError('Запит занадто великий.', 413));
        req.destroy();
        return;
      }
      chunks.push(buf);
    });

    req.on('end', () => {
      if (chunks.length === 0) {
        resolve({});
        return;
      }
      try {
        const text = Buffer.concat(chunks).toString('utf8').trim();
        if (!text) {
          resolve({});
          return;
        }
        const parsed = JSON.parse(text);
        resolve(parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {});
      } catch {
        reject(new PriceParserError('Некоректний JSON у тілі запиту.', 400));
      }
    });

    req.on('error', () => {
      reject(new PriceParserError('Помилка читання тіла запиту.', 400));
    });
  });
}

export async function handleParseUrlRequest(
  req: NodeHttpRequest,
  res: NodeHttpResponse
): Promise<void> {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    sendJson(res, 405, { error: 'Метод не підтримується. Використовуйте POST.' });
    return;
  }

  try {
    const body = await readJsonBody(req);
    const url = typeof body.url === 'string' ? body.url.trim() : '';
    const catalog = Array.isArray(body.catalog)
      ? body.catalog
          .filter((c: any) => c && typeof c.id === 'string' && typeof c.name === 'string')
          .slice(0, 100)
          .map((c: any) => ({
            id: c.id.slice(0, 80),
            name: c.name.slice(0, 120),
          }))
      : [];

    if (!url || url.length > 2048) {
      sendJson(res, 400, { error: 'Вкажіть коректне посилання (URL) на сторінку постачальника.' });
      return;
    }

    const result = await parsePricesFromUrl(url, catalog);
    sendJson(res, 200, {
      ...result,
      aiFallbackEnabled: isGeminiConfigured(),
    });
  } catch (err) {
    if (err instanceof PriceParserError) {
      sendJson(res, err.statusCode, { error: err.message });
      return;
    }
    console.error('Error in /api/prices/parse-url:', err);
    sendJson(res, 500, { error: 'Внутрішня помилка під час парсингу сторінки.' });
  }
}

export async function handleSearchWebRequest(
  req: NodeHttpRequest,
  res: NodeHttpResponse
): Promise<void> {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    sendJson(res, 405, { error: 'Метод не підтримується. Використовуйте POST.' });
    return;
  }

  try {
    const body = await readJsonBody(req);
    const rawQueries = Array.isArray(body.queries) ? body.queries : [];
    const queries = rawQueries
      .filter((q: any) => q && typeof q.fertilizerId === 'string' && typeof q.name === 'string')
      .slice(0, 20)
      .map((q: any) => ({
        fertilizerId: q.fertilizerId.slice(0, 80),
        name: q.name.slice(0, 120),
      }));

    const region =
      typeof body.region === 'string' && body.region.trim()
        ? body.region.trim().slice(0, 80)
        : 'Україна';

    if (queries.length === 0) {
      sendJson(res, 400, { error: 'Оберіть хоча б одне добриво для веб-пошуку цін.' });
      return;
    }

    const result = await searchFertilizerPricesOnWeb(queries, region);
    sendJson(res, 200, result);
  } catch (err) {
    if (err instanceof PriceParserError) {
      sendJson(res, err.statusCode, { error: err.message });
      return;
    }
    console.error('Error in /api/prices/search-web:', err);
    sendJson(res, 500, { error: 'Внутрішня помилка під час веб-пошуку цін.' });
  }
}

export function handlePriceApiStatusRequest(
  req: NodeHttpRequest,
  res: NodeHttpResponse,
  runtime: 'vercel' | 'express'
): void {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    sendJson(res, 405, { error: 'Метод не підтримується. Використовуйте GET.' });
    return;
  }

  sendJson(res, 200, {
    ok: true,
    runtime,
    aiFallbackEnabled: isGeminiConfigured(),
  });
}
