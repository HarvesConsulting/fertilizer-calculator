import React, { useEffect, useMemo, useRef, useState } from 'react';
import type {
  CurrencyCode,
  FertilizerCatalogItem,
  FertilizerPriceItem,
  ParsedWebOffer,
  PriceParseRequest,
  PriceParseTarget,
  PriceSourceType,
} from '../../types';
import { Language } from '../../i18n';

declare const XLSX: any;

const MAX_WEB_SEARCH_ITEMS = 20;

interface PricesDatabaseTabProps {
  catalog: FertilizerCatalogItem[];
  prices: FertilizerPriceItem[];
  onAddPrice: (item: Omit<FertilizerPriceItem, 'id' | 'history' | 'updatedAt'> & { date: string }) => void;
  onUpsertPrice: (item: Omit<FertilizerPriceItem, 'id' | 'history' | 'updatedAt'> & { date: string }) => void;
  onLogPriceUpdate: (
    priceId: string,
    newPrice: number,
    date: string,
    supplier: string,
    meta?: {
      sourceType?: PriceSourceType;
      sourceUrl?: string;
      packagingInfo?: string;
      lastParsedAt?: string;
    }
  ) => void;
  onUpdatePrice?: (updated: FertilizerPriceItem) => void;
  onDeletePrice: (id: string) => void;
  onDeleteFertilizer?: (fertilizerId: string) => void;
  onImportPrices?: (items: FertilizerPriceItem[]) => void;
  lang: Language;
  parseRequest?: PriceParseRequest | null;
  analysisTargets?: PriceParseTarget[];
}

type InputPanelMode = 'none' | 'parse_web' | 'manual';
type WebParseSubMode = 'url' | 'search';
type PackagingUnitKey = 'ton' | 'bigbag_1000' | 'bag_50' | 'bag_25' | 'kg_1' | 'custom';

const CURRENCY_SYMBOLS: Record<CurrencyCode, string> = {
  UAH: '₴',
  USD: '$',
  EUR: '€',
};

const PACKAGING_UNITS: { key: PackagingUnitKey; labelUk: string; labelEn: string; weightKg: number | null }[] = [
  { key: 'ton', labelUk: 'За 1 тонну (1000 кг)', labelEn: 'Per 1 ton (1000 kg)', weightKg: 1000 },
  { key: 'bigbag_1000', labelUk: 'За біг-бег (1000 кг)', labelEn: 'Per big-bag (1000 kg)', weightKg: 1000 },
  { key: 'bag_50', labelUk: 'За мішок 50 кг', labelEn: 'Per 50 kg bag', weightKg: 50 },
  { key: 'bag_25', labelUk: 'За мішок 25 кг', labelEn: 'Per 25 kg bag', weightKg: 25 },
  { key: 'kg_1', labelUk: 'За 1 кг / 1 л', labelEn: 'Per 1 kg / 1 L', weightKg: 1 },
  { key: 'custom', labelUk: 'Інше фасування (кг)', labelEn: 'Custom weight (kg)', weightKg: null },
];

const POPULAR_SEARCH_IDS = [
  'ammonium-nitrate',
  'urea',
  'kas-32',
  'calcium-nitrate',
  'potassium-sulfate',
  'nitroammophoska-16',
];

function getSafeExternalUrl(raw?: string): string | null {
  if (!raw) return null;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

async function readApiJson(resp: Response): Promise<{ data: any; isJson: boolean }> {
  const rawText = await resp.text();
  if (!rawText.trim()) {
    return { data: null, isJson: false };
  }
  try {
    return { data: JSON.parse(rawText), isJson: true };
  } catch {
    return { data: null, isJson: false };
  }
}

function buildApiErrorMessage(resp: Response, data: any, isJson: boolean, loc: 'uk' | 'en' | 'es'): string {
  if (isJson && typeof data?.error === 'string' && data.error.trim()) {
    return data.error.trim();
  }
  if (resp.status === 404) {
    return loc === 'uk'
      ? 'Серверний API парсингу (/api/prices/*) недоступний на цьому деплої (404). Оновіть деплой з файлами api/ та vercel.json.'
      : 'Price parsing API (/api/prices/*) is unavailable on this deployment (404).';
  }
  if (resp.status === 504 || resp.status === 408) {
    return loc === 'uk'
      ? 'Перевищено час очікування відповіді від сайтів постачальників (504). Спробуйте обрати менше позицій за один раз (3–5 добрив).'
      : 'Request timed out (504). Try searching fewer fertilizers at once.';
  }
  return loc === 'uk'
    ? `Сервер парсингу повернув помилку (${resp.status}). Спробуйте ще раз або введіть ціну вручну.`
    : `Parser server returned an error (${resp.status}).`;
}

function sanitizeImportedPriceItems(rawList: unknown): FertilizerPriceItem[] {
  if (!Array.isArray(rawList)) return [];
  const validCurrencies = new Set<CurrencyCode>(['UAH', 'USD', 'EUR']);
  const today = new Date().toISOString().slice(0, 10);
  const result: FertilizerPriceItem[] = [];

  for (let i = 0; i < rawList.length && result.length < 500; i += 1) {
    const raw = rawList[i] as any;
    if (!raw || typeof raw !== 'object') continue;
    const fertilizerId = typeof raw.fertilizerId === 'string' ? raw.fertilizerId.trim().slice(0, 120) : '';
    const supplier = typeof raw.supplier === 'string' ? raw.supplier.trim().slice(0, 140) : '';
    const priceNum = Number(raw.currentPricePerTon);
    if (!fertilizerId || !supplier || !Number.isFinite(priceNum) || priceNum <= 0) continue;

    const currency: CurrencyCode = validCurrencies.has(raw.currency) ? raw.currency : 'UAH';
    const updatedAt =
      typeof raw.updatedAt === 'string' && /^\d{4}-\d{2}-\d{2}/.test(raw.updatedAt)
        ? raw.updatedAt.slice(0, 10)
        : today;
    const sourceType: PriceSourceType = raw.sourceType === 'web_parsed' ? 'web_parsed' : 'manual';
    const safeUrl = getSafeExternalUrl(typeof raw.sourceUrl === 'string' ? raw.sourceUrl : undefined) || undefined;

    const rawHistory = Array.isArray(raw.history) ? raw.history : [];
    const cleanHistory = rawHistory
      .filter((h: any) => h && Number.isFinite(Number(h.price)) && Number(h.price) > 0)
      .slice(-60)
      .map((h: any) => ({
        date:
          typeof h.date === 'string' && /^\d{4}-\d{2}-\d{2}/.test(h.date)
            ? h.date.slice(0, 10)
            : updatedAt,
        price: Math.round(Number(h.price)),
        supplier: typeof h.supplier === 'string' && h.supplier.trim() ? h.supplier.trim().slice(0, 140) : supplier,
        sourceType: (h.sourceType === 'web_parsed' ? 'web_parsed' : 'manual') as PriceSourceType,
        sourceUrl: getSafeExternalUrl(typeof h.sourceUrl === 'string' ? h.sourceUrl : undefined) || undefined,
        packagingInfo: typeof h.packagingInfo === 'string' ? h.packagingInfo.slice(0, 160) : undefined,
      }));

    result.push({
      id: `price-imp-${Date.now()}-${i}-${Math.random().toString(36).slice(2, 6)}`,
      fertilizerId,
      supplier,
      currency,
      currentPricePerTon: Math.round(priceNum),
      updatedAt,
      sourceType,
      sourceUrl: safeUrl,
      sourceTitle: typeof raw.sourceTitle === 'string' ? raw.sourceTitle.slice(0, 200) : undefined,
      packagingInfo: typeof raw.packagingInfo === 'string' ? raw.packagingInfo.slice(0, 160) : undefined,
      lastParsedAt: typeof raw.lastParsedAt === 'string' ? raw.lastParsedAt.slice(0, 40) : undefined,
      notes: typeof raw.notes === 'string' ? raw.notes.slice(0, 300) : undefined,
      history:
        cleanHistory.length > 0
          ? cleanHistory
          : [{ date: updatedAt, price: Math.round(priceNum), supplier, sourceType, sourceUrl: safeUrl }],
    });
  }

  return result;
}

function getDomainLabel(raw?: string): string {
  const safe = getSafeExternalUrl(raw);
  if (!safe) return '';
  try {
    return new URL(safe).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}

function getPriceDelta(item: FertilizerPriceItem): { diff: number; pct: number } | null {
  if (item.history.length < 2) return null;
  const sorted = [...item.history].sort((a, b) => a.date.localeCompare(b.date));
  const prev = sorted[sorted.length - 2].price;
  const curr = sorted[sorted.length - 1].price;
  if (!prev) return null;
  const diff = curr - prev;
  const pct = (diff / prev) * 100;
  return { diff, pct };
}

function getActiveNutrientCost(
  pricePerTon: number,
  fert: FertilizerCatalogItem | undefined
): { costPerKg: number; label: string } | null {
  if (!fert || pricePerTon <= 0) return null;
  const { n, p2o5, k2o, cao, mgo } = fert.composition;
  const sumNpk = n + p2o5 + k2o;
  const totalAi = sumNpk > 0 ? sumNpk : cao + mgo;
  if (totalAi <= 0) return null;
  const kgAiPerTon = totalAi * 10;
  const costPerKg = pricePerTon / kgAiPerTon;
  const primaryLabel =
    n > 0 && p2o5 === 0 && k2o === 0
      ? 'N'
      : p2o5 > 0 && n === 0 && k2o === 0
        ? 'P₂O₅'
        : k2o > 0 && n === 0 && p2o5 === 0
          ? 'K₂O'
          : sumNpk > 0
            ? 'NPK'
            : 'CaO+MgO';
  return { costPerKg, label: primaryLabel };
}

function computePricePerTon(
  rawAmountStr: string,
  unitKey: PackagingUnitKey,
  customWeightStr: string
): { perTon: number | null; unitWeightKg: number | null; packagingLabel: string } {
  const raw = parseFloat(rawAmountStr);
  if (Number.isNaN(raw) || raw <= 0) {
    return { perTon: null, unitWeightKg: null, packagingLabel: '' };
  }
  const unitDef = PACKAGING_UNITS.find((u) => u.key === unitKey);
  const weightKg = unitDef?.weightKg ?? parseFloat(customWeightStr);
  if (!weightKg || Number.isNaN(weightKg) || weightKg <= 0) {
    return { perTon: null, unitWeightKg: null, packagingLabel: '' };
  }
  const perTon = Math.round((raw / weightKg) * 1000);
  const packagingLabel =
    unitKey === 'ton'
      ? '1 т'
      : unitKey === 'bigbag_1000'
        ? 'біг-бег 1000 кг'
        : unitKey === 'kg_1'
          ? `${raw} за 1 кг`
          : `${raw} за ${weightKg} кг`;
  return { perTon, unitWeightKg: weightKg, packagingLabel };
}

interface ReviewOfferDraft extends ParsedWebOffer {
  draftId: string;
  selectedFertId: string;
  editedPricePerTon: string;
  saved?: boolean;
}

export const PricesDatabaseTab: React.FC<PricesDatabaseTabProps> = ({
  catalog,
  prices,
  onAddPrice,
  onUpsertPrice,
  onLogPriceUpdate,
  onUpdatePrice,
  onDeletePrice,
  onDeleteFertilizer,
  onImportPrices,
  lang,
  parseRequest = null,
  analysisTargets = [],
}) => {
  const loc = lang === 'uk' ? 'uk' : lang === 'es' ? 'es' : 'en';

  const [panelMode, setPanelMode] = useState<InputPanelMode>(() =>
    parseRequest ? 'parse_web' : 'none'
  );
  const [webSubMode, setWebSubMode] = useState<WebParseSubMode>(() =>
    parseRequest ? 'search' : 'url'
  );

  // Filtering & selection
  const [search, setSearch] = useState('');
  const [supplierFilter, setSupplierFilter] = useState('all');
  const [sourceFilter, setSourceFilter] = useState<'all' | PriceSourceType | 'missing'>('all');
  const [sortBy, setSortBy] = useState<'name' | 'price_asc' | 'price_desc' | 'delta_desc'>('name');
  const [selectedPriceId, setSelectedPriceId] = useState<string>(prices[0]?.id || '');
  const [selectedMissingFertId, setSelectedMissingFertId] = useState<string | null>(null);
  const [searchingFertId, setSearchingFertId] = useState<string | null>(null);

  // Manual Entry State
  const [manualFertId, setManualFertId] = useState(catalog[0]?.id || '');
  const [manualSupplier, setManualSupplier] = useState('');
  const [manualCurrency, setManualCurrency] = useState<CurrencyCode>('UAH');
  const [manualRawPrice, setManualRawPrice] = useState('');
  const [manualUnit, setManualUnit] = useState<PackagingUnitKey>('ton');
  const [manualCustomWeight, setManualCustomWeight] = useState('25');
  const [manualDate, setManualDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [manualNotes, setManualNotes] = useState('');

  // Web URL Parsing State
  const [parseUrlInput, setParseUrlInput] = useState('');
  const [isParsingUrl, setIsParsingUrl] = useState(false);

  // Web Search Parsing State
  const [selectedSearchIds, setSelectedSearchIds] = useState<string[]>(() =>
    POPULAR_SEARCH_IDS.filter((id) => catalog.some((c) => c.id === id))
  );
  const [searchRegion, setSearchRegion] = useState('Україна');
  const [isSearchingWeb, setIsSearchingWeb] = useState(false);
  const [activeSearchBanner, setActiveSearchBanner] = useState<string | null>(null);

  // Parsed offers review state
  const [parsedDrafts, setParsedDrafts] = useState<ReviewOfferDraft[]>([]);
  const [webSources, setWebSources] = useState<{ title: string; uri: string }[]>([]);
  const [parseFeedback, setParseFeedback] = useState<{ type: 'error' | 'info' | 'success'; text: string } | null>(null);
  const [refreshingRowId, setRefreshingRowId] = useState<string | null>(null);

  // Quick update panel (right column)
  const [updateMode, setUpdateMode] = useState<'manual' | 'url'>('manual');
  const [logPriceVal, setLogPriceVal] = useState('');
  const [logUnit, setLogUnit] = useState<PackagingUnitKey>('ton');
  const [logCustomWeight, setLogCustomWeight] = useState('25');
  const [logDateVal, setLogDateVal] = useState(() => new Date().toISOString().slice(0, 10));
  const [logSupplierVal, setLogSupplierVal] = useState('');
  const [logParseUrlVal, setLogParseUrlVal] = useState('');
  const [isUpdatingFromUrl, setIsUpdatingFromUrl] = useState(false);

  // Inline row editor state
  const [editingPriceId, setEditingPriceId] = useState<string | null>(null);
  const [editPriceVal, setEditPriceVal] = useState('');
  const [editUnit, setEditUnit] = useState<PackagingUnitKey>('ton');
  const [editCustomWeight, setEditCustomWeight] = useState('25');
  const [editCurrency, setEditCurrency] = useState<CurrencyCode>('UAH');
  const [editSupplier, setEditSupplier] = useState('');
  const [editDate, setEditDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [editNotes, setEditNotes] = useState('');

  // Inline delete confirmation state (e.g. "price:<id>", "missing:<fertId>", "panel:<id>")
  const [confirmDeleteKey, setConfirmDeleteKey] = useState<string | null>(null);

  const lastHandledNonceRef = useRef<number>(0);
  const searchSeqRef = useRef<number>(0);
  const importFileInputRef = useRef<HTMLInputElement | null>(null);
  const parserPanelRef = useRef<HTMLDivElement | null>(null);
  const manualPanelRef = useRef<HTMLFormElement | null>(null);

  const catalogMap = useMemo(() => {
    const map = new Map<string, FertilizerCatalogItem>();
    catalog.forEach((c) => map.set(c.id, c));
    return map;
  }, [catalog]);

  // Combined selectable search options: standard catalog + any custom-named fertilizers from active analysis/request/prices
  const searchSelectOptions = useMemo(() => {
    const list: { id: string; name: string; isCustomTarget?: boolean }[] = catalog.map((c) => ({
      id: c.id,
      name: c.name,
    }));
    const seenIds = new Set(list.map((i) => i.id));
    const addTarget = (target: PriceParseTarget) => {
      if (target.fertilizerId && seenIds.has(target.fertilizerId)) return;
      const customId = `custom:${target.name.trim()}`;
      if (seenIds.has(customId)) return;
      seenIds.add(customId);
      list.unshift({ id: customId, name: target.name.trim(), isCustomTarget: true });
    };
    analysisTargets.forEach(addTarget);
    parseRequest?.targets.forEach(addTarget);
    prices.forEach((p) => {
      if (!seenIds.has(p.fertilizerId)) {
        seenIds.add(p.fertilizerId);
        const cleanName = p.fertilizerId.startsWith('custom:')
          ? p.fertilizerId.slice(7)
          : p.fertilizerId;
        list.unshift({ id: p.fertilizerId, name: cleanName, isCustomTarget: true });
      }
    });
    return list;
  }, [catalog, analysisTargets, parseRequest, prices]);

  const searchOptionNameMap = useMemo(() => {
    const map = new Map<string, string>();
    searchSelectOptions.forEach((opt) => map.set(opt.id, opt.name));
    return map;
  }, [searchSelectOptions]);

  const getDisplayFertilizerName = (fertilizerId: string): string => {
    const fromCatalog = catalogMap.get(fertilizerId)?.name;
    if (fromCatalog) return fromCatalog;
    const fromOptions = searchOptionNameMap.get(fertilizerId);
    if (fromOptions) return fromOptions;
    return fertilizerId.startsWith('custom:') ? fertilizerId.slice(7) : fertilizerId;
  };

  const resolveTargetsToQueryEntries = (targets: PriceParseTarget[]) => {
    const seen = new Set<string>();
    const entries: { selectId: string; fertilizerId: string; name: string }[] = [];
    for (const target of targets) {
      const hasCatalogId = Boolean(target.fertilizerId && catalogMap.has(target.fertilizerId));
      const selectId = hasCatalogId ? target.fertilizerId! : `custom:${target.name.trim()}`;
      if (seen.has(selectId)) continue;
      seen.add(selectId);
      entries.push({
        selectId,
        fertilizerId: selectId,
        name: (hasCatalogId ? catalogMap.get(selectId)?.name : undefined) || target.name.trim(),
      });
      if (entries.length >= MAX_WEB_SEARCH_ITEMS) break;
    }
    return entries;
  };

  const suppliers = useMemo(() => {
    return Array.from(new Set(prices.map((p) => p.supplier).filter(Boolean)));
  }, [prices]);

  const pricedFertIds = useMemo(() => {
    const set = new Set<string>();
    prices.forEach((p) => set.add(p.fertilizerId));
    return set;
  }, [prices]);

  const summary = useMemo(() => {
    let rising = 0;
    let falling = 0;
    let webParsedCount = 0;
    let manualCount = 0;
    prices.forEach((p) => {
      if (p.sourceType === 'web_parsed') webParsedCount += 1;
      else manualCount += 1;
      const d = getPriceDelta(p);
      if (d) {
        if (d.diff > 0) rising += 1;
        else if (d.diff < 0) falling += 1;
      }
    });
    const catalogCoveredCount = catalog.filter((c) => pricedFertIds.has(c.id)).length;
    const catalogMissingCount = Math.max(0, catalog.length - catalogCoveredCount);
    return {
      total: prices.length,
      catalogTotal: catalog.length,
      catalogCoveredCount,
      catalogMissingCount,
      webParsedCount,
      manualCount,
      rising,
      falling,
    };
  }, [prices, catalog, pricedFertIds]);

  const filteredPrices = useMemo(() => {
    if (sourceFilter === 'missing') return [];
    const q = search.trim().toLowerCase();
    const list = prices.filter((item) => {
      const fertName = getDisplayFertilizerName(item.fertilizerId);
      if (supplierFilter !== 'all' && item.supplier !== supplierFilter) return false;
      if (sourceFilter !== 'all' && (item.sourceType || 'manual') !== sourceFilter) return false;
      if (!q) return true;
      return (
        fertName.toLowerCase().includes(q) ||
        item.supplier.toLowerCase().includes(q) ||
        (item.notes || '').toLowerCase().includes(q) ||
        (item.sourceUrl || '').toLowerCase().includes(q)
      );
    });

    return list.sort((a, b) => {
      if (sortBy === 'price_asc') return a.currentPricePerTon - b.currentPricePerTon;
      if (sortBy === 'price_desc') return b.currentPricePerTon - a.currentPricePerTon;
      if (sortBy === 'delta_desc') {
        const da = getPriceDelta(a)?.pct ?? -999;
        const db = getPriceDelta(b)?.pct ?? -999;
        return db - da;
      }
      const na = getDisplayFertilizerName(a.fertilizerId);
      const nb = getDisplayFertilizerName(b.fertilizerId);
      return na.localeCompare(nb, 'uk');
    });
  }, [prices, catalogMap, searchOptionNameMap, supplierFilter, sourceFilter, search, sortBy]);

  const tableRows = useMemo(() => {
    type PriceTableRow =
      | { kind: 'priced'; item: FertilizerPriceItem; sortName: string }
      | { kind: 'missing'; fert: FertilizerCatalogItem; sortName: string };

    const pricedRows: PriceTableRow[] = filteredPrices.map((item) => ({
      kind: 'priced',
      item,
      sortName: getDisplayFertilizerName(item.fertilizerId),
    }));

    const includeMissing =
      supplierFilter === 'all' && (sourceFilter === 'all' || sourceFilter === 'missing');
    const q = search.trim().toLowerCase();

    const missingRows: PriceTableRow[] = includeMissing
      ? catalog
          .filter((fert) => !pricedFertIds.has(fert.id))
          .filter((fert) => {
            if (!q) return true;
            return (
              fert.name.toLowerCase().includes(q) ||
              (fert.manufacturer || '').toLowerCase().includes(q) ||
              (fert.notes || '').toLowerCase().includes(q)
            );
          })
          .sort((a, b) => a.name.localeCompare(b.name, 'uk'))
          .map((fert) => ({
            kind: 'missing',
            fert,
            sortName: fert.name,
          }))
      : [];

    if (sortBy === 'name') {
      return [...pricedRows, ...missingRows].sort((a, b) =>
        a.sortName.localeCompare(b.sortName, 'uk')
      );
    }

    return [...pricedRows, ...missingRows];
  }, [filteredPrices, catalog, pricedFertIds, supplierFilter, sourceFilter, search, sortBy]);

  const selectedItem = useMemo(() => {
    if (selectedMissingFertId && !pricedFertIds.has(selectedMissingFertId)) {
      return null;
    }
    return prices.find((p) => p.id === selectedPriceId) || filteredPrices[0] || null;
  }, [prices, selectedPriceId, filteredPrices, selectedMissingFertId, pricedFertIds]);

  const selectedMissingFert = useMemo(() => {
    if (!selectedMissingFertId || pricedFertIds.has(selectedMissingFertId)) return null;
    return catalogMap.get(selectedMissingFertId) || null;
  }, [selectedMissingFertId, pricedFertIds, catalogMap]);

  const manualConversion = useMemo(
    () => computePricePerTon(manualRawPrice, manualUnit, manualCustomWeight),
    [manualRawPrice, manualUnit, manualCustomWeight]
  );

  const quickLogConversion = useMemo(
    () => computePricePerTon(logPriceVal, logUnit, logCustomWeight),
    [logPriceVal, logUnit, logCustomWeight]
  );

  const handleSelectRow = (item: FertilizerPriceItem) => {
    setSelectedMissingFertId(null);
    setSelectedPriceId(item.id);
    setLogPriceVal(item.currentPricePerTon.toString());
    setLogUnit('ton');
    setLogSupplierVal(item.supplier);
    setLogParseUrlVal(item.sourceUrl || '');
  };

  const handleFindPriceForCatalogItem = (fert: FertilizerCatalogItem) => {
    setSelectedMissingFertId(fert.id);
    setPanelMode('parse_web');
    setWebSubMode('search');
    setSelectedSearchIds([fert.id]);
    setSearchingFertId(fert.id);
    requestAnimationFrame(() => {
      parserPanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
    void runWebSearch([{ fertilizerId: fert.id, name: fert.name }], fert.name);
  };

  const handleManualEntryForCatalogItem = (fert: FertilizerCatalogItem) => {
    setSelectedMissingFertId(fert.id);
    setManualFertId(fert.id);
    setManualRawPrice('');
    setManualNotes('');
    setPanelMode('manual');
    requestAnimationFrame(() => {
      manualPanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  };

  // Manual entry submit
  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualFertId || !manualSupplier.trim() || !manualConversion.perTon) return;
    const packagingNote =
      manualUnit !== 'ton' && manualUnit !== 'bigbag_1000'
        ? `${manualRawPrice} ${CURRENCY_SYMBOLS[manualCurrency]} (${manualConversion.packagingLabel}) -> ${manualConversion.perTon.toLocaleString('uk-UA')} / т`
        : undefined;

    onUpsertPrice({
      fertilizerId: manualFertId,
      supplier: manualSupplier.trim(),
      currency: manualCurrency,
      currentPricePerTon: manualConversion.perTon,
      date: manualDate,
      sourceType: 'manual',
      packagingInfo: packagingNote,
      notes: manualNotes.trim() || undefined,
    });
    setManualRawPrice('');
    setManualNotes('');
    setPanelMode('none');
    setParseFeedback({
      type: 'success',
      text: loc === 'uk' ? 'Ціну, введену вручну, збережено в базу.' : 'Manual price saved.',
    });
  };

  // Parse prices from pasted URL
  const handleParseUrlSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!parseUrlInput.trim()) return;
    setIsParsingUrl(true);
    setParseFeedback(null);
    setParsedDrafts([]);
    setWebSources([]);

    try {
      const resp = await fetch('/api/prices/parse-url', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          url: parseUrlInput.trim(),
          catalog: catalog.map((c) => ({ id: c.id, name: c.name })),
        }),
      });
      const { data, isJson } = await readApiJson(resp);
      if (!resp.ok || !isJson) {
        setParseFeedback({ type: 'error', text: buildApiErrorMessage(resp, data, isJson, loc) });
        return;
      }

      const offers: ParsedWebOffer[] = Array.isArray(data?.offers) ? data.offers : [];
      if (offers.length === 0) {
        setParseFeedback({
          type: 'info',
          text:
            loc === 'uk'
              ? 'На цій сторінці не знайдено чіткої числової ціни добрива (можливо, «ціна за запитом» або динамічне завантаження). Спробуйте інше посилання або введіть ціну вручну.'
              : 'No explicit numeric fertilizer price found on this page.',
        });
        return;
      }

      setParsedDrafts(
        offers.map((o, idx) => ({
          ...o,
          draftId: `draft-url-${Date.now()}-${idx}`,
          selectedFertId: o.matchedFertilizerId || searchSelectOptions[0]?.id || catalog[0]?.id || '',
          editedPricePerTon: o.pricePerTon.toString(),
          saved: false,
        }))
      );
      if (data.finalUrl) {
        setWebSources([{ title: data.pageTitle || getDomainLabel(data.finalUrl), uri: data.finalUrl }]);
      }
      setParseFeedback({
        type: 'success',
        text:
          loc === 'uk'
            ? `Знайдено пропозицій: ${offers.length}. Перевірте зіставлення та збережіть потрібні в базу.`
            : `Found ${offers.length} offer(s). Review and save to the database.`,
      });
    } catch {
      setParseFeedback({
        type: 'error',
        text: loc === 'uk' ? 'Помилка зʼєднання з сервером парсингу.' : 'Network error connecting to parser.',
      });
    } finally {
      setIsParsingUrl(false);
    }
  };

  // Reusable web search runner (used by form submit, preset buttons, and Nutrition Analysis deep-links)
  const runWebSearch = async (
    queries: { fertilizerId: string; name: string }[],
    contextLabel?: string
  ) => {
    const trimmed = queries.slice(0, MAX_WEB_SEARCH_ITEMS);
    if (trimmed.length === 0) return;

    const seq = ++searchSeqRef.current;
    setIsSearchingWeb(true);
    setParseFeedback(null);
    setParsedDrafts([]);
    setWebSources([]);
    setActiveSearchBanner(
      contextLabel ||
        (trimmed.length === 1
          ? trimmed[0].name
          : loc === 'uk'
            ? `Вибрано позицій: ${trimmed.length}`
            : `Selected items: ${trimmed.length}`)
    );

    try {
      const resp = await fetch('/api/prices/search-web', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ queries: trimmed, region: searchRegion.trim() || 'Україна' }),
      });
      if (seq !== searchSeqRef.current) return;

      const { data, isJson } = await readApiJson(resp);
      if (seq !== searchSeqRef.current) return;

      if (!resp.ok || !isJson) {
        setParseFeedback({ type: 'error', text: buildApiErrorMessage(resp, data, isJson, loc) });
        return;
      }

      const offers: ParsedWebOffer[] = Array.isArray(data?.offers) ? data.offers : [];
      const sources: { title: string; uri: string }[] = Array.isArray(data?.sources) ? data.sources : [];
      setWebSources(sources);

      if (offers.length === 0) {
        const aiHintUk =
          data?.aiFallbackEnabled === false
            ? ' Якщо ви працюєте на Vercel, додайте змінну GEMINI_API_KEY у налаштуваннях проєкту Vercel (Environment Variables) для резервного AI-пошуку, або вставте пряме посилання на товар чи введіть ціну вручну.'
            : ' Спробуйте вставити пряме посилання на інтернет-магазин або введіть ціну вручну.';
        setParseFeedback({
          type: 'info',
          text:
            loc === 'uk'
              ? `Веб-пошук не повернув конкретних прайсових цифр для обраних позицій.${aiHintUk}`
              : 'No concrete price quotes found via web search.',
        });
        return;
      }

      setParsedDrafts(
        offers.map((o, idx) => {
          const lowerProd = o.productName.toLowerCase();
          const matchedByCatalogName = catalog.find((c) => {
            const base = c.name.split('(')[0].trim().toLowerCase();
            return base.length >= 4 && lowerProd.includes(base);
          })?.id;
          const matchedByQueryName = trimmed.find((q) => {
            const base = q.name.split('(')[0].trim().toLowerCase();
            return base.length >= 4 && lowerProd.includes(base);
          })?.fertilizerId;
          const hasExplicitMatch =
            o.matchedFertilizerId &&
            (catalogMap.has(o.matchedFertilizerId) ||
              searchOptionNameMap.has(o.matchedFertilizerId) ||
              trimmed.some((q) => q.fertilizerId === o.matchedFertilizerId));
          const validCatalogId = hasExplicitMatch
            ? o.matchedFertilizerId!
            : matchedByQueryName ||
              matchedByCatalogName ||
              (trimmed.length === 1 ? trimmed[0].fertilizerId : catalog[0]?.id || '');
          return {
            ...o,
            draftId: `draft-search-${Date.now()}-${idx}`,
            selectedFertId: validCatalogId,
            editedPricePerTon: o.pricePerTon.toString(),
            saved: false,
          };
        })
      );
      setParseFeedback({
        type: 'success',
        text:
          loc === 'uk'
            ? `Знайдено реальних веб-пропозицій: ${offers.length}. Збережіть потрібні позиції в базу.`
            : `Found ${offers.length} live web offer(s).`,
      });
    } catch {
      if (seq !== searchSeqRef.current) return;
      setParseFeedback({
        type: 'error',
        text: loc === 'uk' ? 'Помилка зʼєднання під час веб-пошуку.' : 'Network error during web search.',
      });
    } finally {
      if (seq === searchSeqRef.current) {
        setIsSearchingWeb(false);
        setSearchingFertId(null);
      }
    }
  };

  // Trigger targeted or batch parsing when navigated from Nutrition Analysis
  useEffect(() => {
    if (!parseRequest || parseRequest.targets.length === 0) return;
    if (lastHandledNonceRef.current === parseRequest.nonce) return;
    lastHandledNonceRef.current = parseRequest.nonce;

    const resolved = resolveTargetsToQueryEntries(parseRequest.targets);
    if (resolved.length === 0) return;

    setPanelMode('parse_web');
    setWebSubMode('search');
    setSelectedSearchIds(resolved.map((r) => r.selectId));

    const firstTargetId = resolved[0].fertilizerId;
    if (firstTargetId) {
      setManualFertId(firstTargetId);
    }

    const bannerText =
      parseRequest.label ||
      (resolved.length === 1
        ? resolved[0].name
        : loc === 'uk'
          ? `Усі добрива з аналізу (${resolved.length})`
          : `All analysis fertilizers (${resolved.length})`);

    if (parseRequest.autoStart) {
      void runWebSearch(
        resolved.map((r) => ({ fertilizerId: r.fertilizerId, name: r.name })),
        bannerText
      );
    }
  }, [parseRequest]);

  // Search live prices across web resources
  const handleSearchWebSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedSearchIds.length === 0) return;
    const queries = selectedSearchIds
      .map((id) => ({
        fertilizerId: id,
        name: searchOptionNameMap.get(id) || catalogMap.get(id)?.name || id,
      }))
      .slice(0, MAX_WEB_SEARCH_ITEMS);
    await runWebSearch(queries);
  };

  const handleSaveDraftOffer = (draftId: string) => {
    const draft = parsedDrafts.find((d) => d.draftId === draftId);
    if (!draft) return;
    const priceNum = parseFloat(draft.editedPricePerTon);
    if (!draft.selectedFertId || Number.isNaN(priceNum) || priceNum <= 0) return;

    const today = new Date().toISOString().slice(0, 10);
    const nowIso = new Date().toISOString();
    const pkgText =
      draft.unitWeightKg !== 1000
        ? `${draft.rawPrice} ${CURRENCY_SYMBOLS[draft.currency]} / ${draft.unitLabel} -> ${Math.round(priceNum).toLocaleString('uk-UA')} / т`
        : `${draft.rawPrice} ${CURRENCY_SYMBOLS[draft.currency]} / ${draft.unitLabel}`;

    onUpsertPrice({
      fertilizerId: draft.selectedFertId,
      supplier: draft.supplier,
      currency: draft.currency,
      currentPricePerTon: Math.round(priceNum),
      date: today,
      sourceType: 'web_parsed',
      sourceUrl: getSafeExternalUrl(draft.sourceUrl) || undefined,
      sourceTitle: draft.sourceTitle || draft.productName,
      packagingInfo: pkgText,
      lastParsedAt: nowIso,
      notes: draft.notes || draft.productName,
    });

    setParsedDrafts((prev) => prev.map((d) => (d.draftId === draftId ? { ...d, saved: true } : d)));
  };

  const handleSaveAllDraftOffers = () => {
    parsedDrafts.forEach((d) => {
      if (!d.saved && d.selectedFertId && parseFloat(d.editedPricePerTon) > 0) {
        handleSaveDraftOffer(d.draftId);
      }
    });
  };

  // Re-parse single row or right-panel selected item from URL
  const handleRefreshItemFromUrl = async (item: FertilizerPriceItem, targetUrl?: string) => {
    const urlToUse = (targetUrl || item.sourceUrl || '').trim();
    if (!urlToUse) return;
    setRefreshingRowId(item.id);
    setIsUpdatingFromUrl(true);
    setParseFeedback(null);

    try {
      const resp = await fetch('/api/prices/parse-url', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          url: urlToUse,
          catalog: catalog.map((c) => ({ id: c.id, name: c.name })),
        }),
      });
      const { data, isJson } = await readApiJson(resp);
      if (!resp.ok || !isJson) {
        setParseFeedback({ type: 'error', text: buildApiErrorMessage(resp, data, isJson, loc) });
        return;
      }

      const offers: ParsedWebOffer[] = Array.isArray(data?.offers) ? data.offers : [];
      const matching =
        offers.find((o) => o.matchedFertilizerId === item.fertilizerId) || offers[0];

      if (!matching) {
        setParseFeedback({
          type: 'info',
          text:
            loc === 'uk'
              ? 'Ціна на сторінці не знайдена — запис не змінено.'
              : 'No price found on that page.',
        });
        return;
      }

      const today = new Date().toISOString().slice(0, 10);
      const pkgText =
        matching.unitWeightKg !== 1000
          ? `${matching.rawPrice} ${CURRENCY_SYMBOLS[matching.currency]} / ${matching.unitLabel} -> ${matching.pricePerTon.toLocaleString('uk-UA')} / т`
          : `${matching.rawPrice} ${CURRENCY_SYMBOLS[matching.currency]} / ${matching.unitLabel}`;

      onLogPriceUpdate(item.id, matching.pricePerTon, today, matching.supplier || item.supplier, {
        sourceType: 'web_parsed',
        sourceUrl: getSafeExternalUrl(matching.sourceUrl) || urlToUse,
        packagingInfo: pkgText,
        lastParsedAt: new Date().toISOString(),
      });

      setParseFeedback({
        type: 'success',
        text: `Оновлено: ${getDisplayFertilizerName(item.fertilizerId)} — ${matching.pricePerTon.toLocaleString('uk-UA')} ${CURRENCY_SYMBOLS[matching.currency]}/т.`,
      });
    } catch {
      setParseFeedback({
        type: 'error',
        text: loc === 'uk' ? 'Помилка мережі при оновленні з URL.' : 'Network error updating from URL.',
      });
    } finally {
      setRefreshingRowId(null);
      setIsUpdatingFromUrl(false);
    }
  };

  // Inline price row editing
  const editConversion = useMemo(
    () => computePricePerTon(editPriceVal, editUnit, editCustomWeight),
    [editPriceVal, editUnit, editCustomWeight]
  );

  const startEditingPrice = (item: FertilizerPriceItem) => {
    setSelectedPriceId(item.id);
    setSelectedMissingFertId(null);
    setEditingPriceId(item.id);
    setEditPriceVal(String(item.currentPricePerTon));
    setEditUnit('ton');
    setEditCustomWeight('25');
    setEditCurrency(item.currency);
    setEditSupplier(item.supplier);
    setEditDate(item.updatedAt || new Date().toISOString().slice(0, 10));
    setEditNotes(item.notes || '');
  };

  const cancelEditingPrice = () => {
    setEditingPriceId(null);
  };

  const handleSaveInlineEdit = (e: React.FormEvent, item: FertilizerPriceItem) => {
    e.preventDefault();
    const perTon = editConversion.perTon;
    if (!perTon || perTon <= 0 || perTon > 100000000) {
      setParseFeedback({
        type: 'error',
        text: loc === 'uk' ? 'Вкажіть коректну ціну більше 0.' : 'Enter a valid price greater than 0.',
      });
      return;
    }

    const cleanSupplier = editSupplier.trim().slice(0, 160) || item.supplier;
    const cleanDate = editDate || new Date().toISOString().slice(0, 10);
    const cleanNotes = editNotes.trim().slice(0, 500) || undefined;
    const pkgText =
      editUnit !== 'ton' && editUnit !== 'bigbag_1000'
        ? `${editPriceVal} ${CURRENCY_SYMBOLS[editCurrency]} (${editConversion.packagingLabel}) -> ${perTon.toLocaleString('uk-UA')} / т`
        : editUnit === 'bigbag_1000'
          ? `біг-бег 1000 кг`
          : undefined;

    const newPoint = {
      date: cleanDate,
      price: perTon,
      supplier: cleanSupplier,
      sourceType: 'manual' as const,
      packagingInfo: pkgText,
    };

    const existingSameDateIdx = item.history.findIndex((pt) => pt.date === cleanDate);
    const mergedHistory =
      existingSameDateIdx !== -1
        ? item.history.map((pt, idx) => (idx === existingSameDateIdx ? newPoint : pt))
        : [...item.history, newPoint];
    const nextHistory = mergedHistory
      .sort((a, b) => a.date.localeCompare(b.date))
      .slice(-100);

    const updatedItem: FertilizerPriceItem = {
      ...item,
      supplier: cleanSupplier,
      currency: editCurrency,
      currentPricePerTon: perTon,
      updatedAt: cleanDate,
      sourceType: 'manual',
      packagingInfo: pkgText,
      notes: cleanNotes,
      history: nextHistory,
    };

    if (onUpdatePrice) {
      onUpdatePrice(updatedItem);
    } else {
      onLogPriceUpdate(item.id, perTon, cleanDate, cleanSupplier, {
        sourceType: 'manual',
        packagingInfo: pkgText,
      });
    }

    setEditingPriceId(null);
    setParseFeedback({
      type: 'success',
      text:
        loc === 'uk'
          ? `Ціну оновлено: ${getDisplayFertilizerName(item.fertilizerId)} — ${perTon.toLocaleString('uk-UA')} ${CURRENCY_SYMBOLS[editCurrency]}/т.`
          : `Price updated: ${getDisplayFertilizerName(item.fertilizerId)} — ${perTon.toLocaleString('uk-UA')} ${CURRENCY_SYMBOLS[editCurrency]}/t.`,
    });
  };

  const handleConfirmDeletePriceOnly = (item: FertilizerPriceItem) => {
    const label = getDisplayFertilizerName(item.fertilizerId);
    if (editingPriceId === item.id) setEditingPriceId(null);
    onDeletePrice(item.id);
    setConfirmDeleteKey(null);
    setParseFeedback({
      type: 'info',
      text:
        loc === 'uk'
          ? `Ціну для «${label}» видалено.`
          : `Price removed for "${label}".`,
    });
  };

  const handleConfirmDeleteFertilizer = (fertilizerId: string) => {
    const label = getDisplayFertilizerName(fertilizerId);
    if (selectedMissingFertId === fertilizerId) setSelectedMissingFertId(null);
    if (selectedItem?.fertilizerId === fertilizerId) setSelectedPriceId('');
    if (editingPriceId && selectedItem?.fertilizerId === fertilizerId) setEditingPriceId(null);

    if (onDeleteFertilizer && catalogMap.has(fertilizerId)) {
      onDeleteFertilizer(fertilizerId);
    } else {
      // Fallback: remove all matching price records for custom entries
      prices
        .filter((p) => p.fertilizerId === fertilizerId)
        .forEach((p) => onDeletePrice(p.id));
    }
    setConfirmDeleteKey(null);
    setParseFeedback({
      type: 'info',
      text:
        loc === 'uk'
          ? `Добриво «${label}» видалено з бази даних.`
          : `Fertilizer "${label}" removed from database.`,
    });
  };

  // Manual update submit for selected item
  const handleLogManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedItem || !quickLogConversion.perTon) return;
    const pkgText =
      logUnit !== 'ton' && logUnit !== 'bigbag_1000'
        ? `${logPriceVal} ${CURRENCY_SYMBOLS[selectedItem.currency]} (${quickLogConversion.packagingLabel}) -> ${quickLogConversion.perTon.toLocaleString('uk-UA')} / т`
        : undefined;

    onLogPriceUpdate(
      selectedItem.id,
      quickLogConversion.perTon,
      logDateVal,
      logSupplierVal.trim() || selectedItem.supplier,
      {
        sourceType: 'manual',
        packagingInfo: pkgText,
      }
    );
    setParseFeedback({
      type: 'success',
      text:
        loc === 'uk'
          ? `Ціну оновлено: ${getDisplayFertilizerName(selectedItem.fertilizerId)} — ${quickLogConversion.perTon.toLocaleString('uk-UA')} ${CURRENCY_SYMBOLS[selectedItem.currency]}/т.`
          : `Price updated: ${getDisplayFertilizerName(selectedItem.fertilizerId)} — ${quickLogConversion.perTon.toLocaleString('uk-UA')} ${CURRENCY_SYMBOLS[selectedItem.currency]}/t.`,
    });
    setLogPriceVal('');
  };

  const toggleSearchId = (id: string) => {
    setSelectedSearchIds((prev) => {
      if (prev.includes(id)) return prev.filter((x) => x !== id);
      if (prev.length >= MAX_WEB_SEARCH_ITEMS) return prev;
      return [...prev, id];
    });
  };

  const handleExportXlsx = () => {
    if (typeof XLSX === 'undefined') return;
    const rows = filteredPrices.map((item) => {
      const fert = catalogMap.get(item.fertilizerId);
      const delta = getPriceDelta(item);
      const aiCost = getActiveNutrientCost(item.currentPricePerTon, fert);
      return {
        'Добриво': getDisplayFertilizerName(item.fertilizerId),
        'Постачальник': item.supplier,
        'Ціна за 1 т': item.currentPricePerTon,
        'Валюта': item.currency,
        'Вартість 1 кг д.р.': aiCost ? Number(aiCost.costPerKg.toFixed(2)) : '',
        'Елемент д.р.': aiCost ? aiCost.label : '',
        'Зміна (%)': delta ? Number(delta.pct.toFixed(1)) : 0,
        'Джерело': item.sourceType === 'web_parsed' ? 'Веб-парсинг' : 'Введено вручну',
        'Посилання (URL)': item.sourceUrl || '',
        'Фасування / деталі': item.packagingInfo || '',
        'Оновлено': item.updatedAt,
        'Примітка': item.notes || '',
      };
    });
    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Ціни та моніторинг');
    XLSX.writeFile(wb, 'baza_tsin_monitoryng.xlsx');
  };

  const handleExportJson = () => {
    const payload = {
      version: 1,
      exportedAt: new Date().toISOString(),
      prices,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `agro-prices-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleImportJsonFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !onImportPrices) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const rawArray = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.prices) ? parsed.prices : [];
      const sanitized = sanitizeImportedPriceItems(rawArray);
      if (sanitized.length === 0) {
        setParseFeedback({
          type: 'error',
          text:
            loc === 'uk'
              ? 'У вибраному JSON-файлі не знайдено коректних записів цін.'
              : 'No valid price records found in the selected JSON file.',
        });
        return;
      }
      onImportPrices(sanitized);
      setParseFeedback({
        type: 'success',
        text:
          loc === 'uk'
            ? `Імпортовано записів цін: ${sanitized.length}.`
            : `Imported ${sanitized.length} price record(s).`,
      });
    } catch {
      setParseFeedback({
        type: 'error',
        text:
          loc === 'uk'
            ? 'Не вдалося прочитати JSON-файл. Перевірте формат файлу.'
            : 'Failed to read JSON file.',
      });
    }
  };

  const chartData = useMemo(() => {
    if (!selectedItem) return null;
    const sorted = [...selectedItem.history].sort((a, b) => a.date.localeCompare(b.date));
    if (sorted.length === 0) return null;
    const vals = sorted.map((p) => p.price);
    const min = Math.min(...vals);
    const max = Math.max(...vals);
    const pad = max === min ? Math.max(100, min * 0.05) : (max - min) * 0.15;
    const yMin = Math.max(0, min - pad);
    const yMax = max + pad;

    const width = 420;
    const height = 148;
    const paddingX = 44;
    const paddingY = 24;

    const points = sorted.map((pt, idx) => {
      const x =
        sorted.length === 1
          ? width / 2
          : paddingX + (idx / (sorted.length - 1)) * (width - paddingX * 2);
      const y =
        height -
        paddingY -
        ((pt.price - yMin) / (yMax - yMin || 1)) * (height - paddingY * 2);
      return { x, y, ...pt };
    });

    return { points, width, height, min, max };
  }, [selectedItem]);

  return (
    <div className="space-y-5 min-w-0">
      {/* Header + clean action toolbar */}
      <div className="space-y-3">
        <div>
          <h3 className="text-lg font-bold text-slate-900 dark:text-slate-100">
            {loc === 'uk' ? 'База реальних цін та моніторинг' : 'Real Price Database & Monitoring'}
          </h3>
          <p className="text-sm text-slate-600 dark:text-slate-300 mt-0.5 max-w-3xl">
            {loc === 'uk'
              ? 'Отримуйте актуальні ціни парсингом веб-ресурсів (за посиланням або пошуком) чи вводьте вручну з перерахунком на тонну.'
              : 'Collect real fertilizer prices via web resource parsing or manual entry.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setPanelMode((prev) => (prev === 'parse_web' ? 'none' : 'parse_web'))}
              className={`inline-flex items-center gap-1.5 px-4 py-2 text-sm font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                panelMode === 'parse_web'
                  ? 'bg-emerald-700 text-white'
                  : 'bg-emerald-600 hover:bg-emerald-700 text-white'
              }`}
            >
              <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M21 12a9 9 0 01-9 9m9-9a9 9 0 00-9-9m9 9H3m9 9a9 9 0 01-9-9m9 9c1.657 0 3-4.03 3-9s-1.343-9-3-9m0 18c-1.657 0-3-4.03-3-9s1.343-9 3-9" />
              </svg>
              <span>{loc === 'uk' ? 'Парсинг з веб-ресурсів' : 'Parse Web Resources'}</span>
            </button>
            <button
              type="button"
              onClick={() => setPanelMode((prev) => (prev === 'manual' ? 'none' : 'manual'))}
              className={`inline-flex items-center gap-1.5 px-4 py-2 text-sm font-semibold rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
                panelMode === 'manual'
                  ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 border-emerald-600'
                  : 'bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800/70 text-slate-800 dark:text-slate-100 border-slate-300 dark:border-slate-700'
              }`}
            >
              <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" />
              </svg>
              <span>{loc === 'uk' ? 'Ввести ціну вручну' : 'Enter Manually'}</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleExportXlsx}
              disabled={filteredPrices.length === 0}
              className="px-3.5 py-2 text-xs font-semibold text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/40 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 disabled:opacity-50 border border-emerald-200 dark:border-emerald-800/70 rounded-lg transition-colors whitespace-nowrap"
            >
              {loc === 'uk' ? 'Експорт XLSX' : 'Export XLSX'}
            </button>
            <button
              type="button"
              onClick={handleExportJson}
              disabled={prices.length === 0}
              className="px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800/70 disabled:opacity-50 border border-slate-300 dark:border-slate-700 rounded-lg transition-colors whitespace-nowrap"
              title={loc === 'uk' ? 'Зберегти резервну копію бази цін у JSON' : 'Export prices backup as JSON'}
            >
              {loc === 'uk' ? 'Експорт JSON' : 'Export JSON'}
            </button>
            {onImportPrices && (
              <>
                <input
                  ref={importFileInputRef}
                  type="file"
                  accept="application/json,.json"
                  onChange={handleImportJsonFile}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => importFileInputRef.current?.click()}
                  className="px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800/70 border border-slate-300 dark:border-slate-700 rounded-lg transition-colors whitespace-nowrap"
                  title={loc === 'uk' ? 'Завантажити базу цін із JSON-файлу' : 'Import prices from JSON backup'}
                >
                  {loc === 'uk' ? 'Імпорт JSON' : 'Import JSON'}
                </button>
              </>
            )}
          </div>
        </div>
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 tabular-nums">
        <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/45">
          <div className="text-xs text-slate-500 dark:text-slate-400">{loc === 'uk' ? 'Ціни / Добрив у базі' : 'Priced / Catalog'}</div>
          <div className="text-2xl font-bold text-slate-900 dark:text-slate-100 mt-1">
            {summary.catalogCoveredCount}
            <span className="text-base font-medium text-slate-400"> / {summary.catalogTotal}</span>
          </div>
          {summary.catalogMissingCount > 0 && (
            <div className="text-[11px] text-amber-700 dark:text-amber-400 mt-0.5">
              {loc === 'uk' ? `Без ціни: ${summary.catalogMissingCount}` : `Missing: ${summary.catalogMissingCount}`}
            </div>
          )}
        </div>
        <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/45">
          <div className="text-xs text-slate-500 dark:text-slate-400">{loc === 'uk' ? 'З веб-ресурсів' : 'Web Parsed'}</div>
          <div className="text-2xl font-bold text-emerald-700 dark:text-emerald-400 mt-1">{summary.webParsedCount}</div>
        </div>
        <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/45">
          <div className="text-xs text-slate-500 dark:text-slate-400">{loc === 'uk' ? 'Введено вручну' : 'Manual Entries'}</div>
          <div className="text-2xl font-bold text-slate-900 dark:text-slate-100 mt-1">{summary.manualCount}</div>
        </div>
        <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/45">
          <div className="text-xs text-slate-500 dark:text-slate-400">{loc === 'uk' ? 'Зростання / Зниження' : 'Up / Down'}</div>
          <div className="text-2xl font-bold text-slate-900 dark:text-slate-100 mt-1">
            <span className="text-rose-600 dark:text-rose-400">{summary.rising}</span>
            <span className="text-slate-400 mx-1.5">/</span>
            <span className="text-emerald-600 dark:text-emerald-400">{summary.falling}</span>
          </div>
        </div>
      </div>

      {/* Feedback Banner */}
      {parseFeedback && (
        <div
          className={`p-3.5 rounded-xl border text-sm flex items-start justify-between gap-3 ${
            parseFeedback.type === 'error'
              ? 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800/70 text-rose-800 dark:text-rose-300'
              : parseFeedback.type === 'success'
                ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800/70 text-emerald-800 dark:text-emerald-300'
                : 'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800/70 text-amber-900 dark:text-amber-200'
          }`}
        >
          <span>{parseFeedback.text}</span>
          <button
            type="button"
            onClick={() => setParseFeedback(null)}
            className="text-xs font-semibold opacity-70 hover:opacity-100 shrink-0"
          >
            ✕
          </button>
        </div>
      )}

      {/* OPTION 1: Web Resource Parsing Panel */}
      {panelMode === 'parse_web' && (
        <div ref={parserPanelRef} className="border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50/35 dark:bg-emerald-950/40 rounded-xl p-4 md:p-5 space-y-4 scroll-mt-24">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-emerald-100 dark:border-emerald-800/70 pb-3">
            <div>
              <h4 className="font-bold text-slate-900 dark:text-slate-100">
                {loc === 'uk' ? 'Парсинг цін з веб-ресурсів' : 'Parse Web Resources'}
              </h4>
              <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">
                {loc === 'uk'
                  ? 'Вкажіть пряме посилання на сторінку постачальника або запустіть пошук актуальних пропозицій по ринку.'
                  : 'Provide a supplier page URL or search live market offers.'}
              </p>
            </div>
            <div className="flex items-center gap-1 p-1 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg w-fit">
              <button
                type="button"
                onClick={() => setWebSubMode('url')}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                  webSubMode === 'url'
                    ? 'bg-emerald-600 text-white'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {loc === 'uk' ? 'За посиланням (URL)' : 'By URL'}
              </button>
              <button
                type="button"
                onClick={() => setWebSubMode('search')}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                  webSubMode === 'search'
                    ? 'bg-emerald-600 text-white'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {loc === 'uk' ? 'Пошук в інтернеті' : 'Web Search'}
              </button>
            </div>
          </div>

          {webSubMode === 'url' ? (
            <form onSubmit={handleParseUrlSubmit} className="space-y-3">
              <div className="flex flex-col sm:flex-row gap-2.5">
                <input
                  type="text"
                  required
                  value={parseUrlInput}
                  onChange={(e) => setParseUrlInput(e.target.value)}
                  placeholder="https://bigl.ua/ua/p2657510960-ammiachnaya-selitra-nitrat або URL прайсу"
                  className="flex-1 px-3.5 py-2.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-sm focus:outline-none focus:border-emerald-600"
                />
                <button
                  type="submit"
                  disabled={isParsingUrl}
                  className="px-5 py-2.5 text-sm font-semibold text-white bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap"
                >
                  {isParsingUrl
                    ? loc === 'uk'
                      ? 'Парсинг сторінки...'
                      : 'Parsing...'
                    : loc === 'uk'
                      ? 'Отримати ціну з URL'
                      : 'Parse URL'}
                </button>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {loc === 'uk'
                  ? 'Підтримуються картки товарів та пошук (bigl.ua, epicentrk.ua, інтернет-магазини з JSON-LD/OpenGraph і табличні прайси з автоматичним перерахунком у ₴/т).'
                  : 'Supports both individual product pages and multi-row supplier price lists.'}
              </p>
            </form>
          ) : (
            <form onSubmit={handleSearchWebSubmit} className="space-y-3">
              {activeSearchBanner && (
                <div className="px-3 py-2 rounded-lg bg-white dark:bg-slate-900 border border-emerald-200 dark:border-emerald-800/70 text-xs text-emerald-900 dark:text-emerald-200 flex items-center justify-between gap-2">
                  <span>
                    <strong className="font-semibold">
                      {loc === 'uk' ? 'Цільовий парсинг за назвою:' : 'Targeted parsing:'}
                    </strong>{' '}
                    {activeSearchBanner}
                  </span>
                  <button
                    type="button"
                    onClick={() => setActiveSearchBanner(null)}
                    className="text-emerald-600 dark:text-emerald-400 hover:text-emerald-900 dark:hover:text-emerald-200 font-semibold"
                  >
                    ✕
                  </button>
                </div>
              )}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                  {loc === 'uk'
                    ? `Оберіть добрива для пошуку цін (${selectedSearchIds.length}/${MAX_WEB_SEARCH_ITEMS}):`
                    : `Select fertilizers to search (${selectedSearchIds.length}/${MAX_WEB_SEARCH_ITEMS}):`}
                </span>
                <div className="flex flex-wrap items-center gap-2.5">
                  {analysisTargets.length > 0 && (
                    <button
                      type="button"
                      disabled={isSearchingWeb}
                      onClick={() => {
                        const entries = resolveTargetsToQueryEntries(analysisTargets);
                        setSelectedSearchIds(entries.map((entry) => entry.selectId));
                        void runWebSearch(
                          entries.map((entry) => ({
                            fertilizerId: entry.fertilizerId,
                            name: entry.name,
                          })),
                          loc === 'uk'
                            ? `Усі добрива з аналізу (${entries.length})`
                            : `All analysis fertilizers (${entries.length})`
                        );
                      }}
                      className="px-2.5 py-1 rounded-md text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 transition-colors whitespace-nowrap"
                    >
                      {loc === 'uk'
                        ? `Спарсити всі з аналізу (${Math.min(analysisTargets.length, MAX_WEB_SEARCH_ITEMS)})`
                        : `Parse All from Analysis (${Math.min(analysisTargets.length, MAX_WEB_SEARCH_ITEMS)})`}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() =>
                      setSelectedSearchIds(
                        POPULAR_SEARCH_IDS.filter((id) => catalog.some((c) => c.id === id))
                      )
                    }
                    className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:text-emerald-900 dark:hover:text-emerald-200"
                  >
                    {loc === 'uk' ? 'Популярні (6)' : 'Popular (6)'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedSearchIds([])}
                    className="text-xs font-semibold text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-100"
                  >
                    {loc === 'uk' ? 'Очистити' : 'Clear'}
                  </button>
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-1.5 max-h-48 overflow-y-auto p-2.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg">
                {searchSelectOptions.map((c) => {
                  const checked = selectedSearchIds.includes(c.id);
                  const disabled = !checked && selectedSearchIds.length >= MAX_WEB_SEARCH_ITEMS;
                  return (
                    <label
                      key={c.id}
                      className={`flex items-center gap-2 px-2 py-1.5 rounded text-xs cursor-pointer ${
                        checked
                          ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-900 dark:text-emerald-200 font-semibold'
                          : disabled
                            ? 'opacity-40 cursor-not-allowed text-slate-400'
                            : 'hover:bg-slate-50 dark:hover:bg-slate-800/70 text-slate-700 dark:text-slate-200'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        disabled={disabled}
                        onChange={() => toggleSearchId(c.id)}
                        className="rounded border-slate-300 dark:border-slate-700 text-emerald-600 dark:text-emerald-400"
                      />
                      <span className="truncate">{c.name}</span>
                    </label>
                  );
                })}
              </div>
              <div className="flex flex-col sm:flex-row gap-2.5">
                <input
                  type="text"
                  value={searchRegion}
                  onChange={(e) => setSearchRegion(e.target.value)}
                  placeholder="Україна"
                  className="sm:w-56 px-3.5 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-sm"
                />
                <button
                  type="submit"
                  disabled={isSearchingWeb || selectedSearchIds.length === 0}
                  className="px-5 py-2 text-sm font-semibold text-white bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap"
                >
                  {isSearchingWeb
                    ? loc === 'uk'
                      ? 'Пошук на веб-ресурсах...'
                      : 'Searching web...'
                    : loc === 'uk'
                      ? 'Знайти актуальні ціни в інтернеті'
                      : 'Find Live Market Prices'}
                </button>
              </div>
            </form>
          )}

          {/* Review Extracted Real Offers */}
          {parsedDrafts.length > 0 && (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden space-y-3 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h5 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  {loc === 'uk' ? 'Знайдені цінові пропозиції (перевірка перед збереженням)' : 'Extracted Offers'}
                </h5>
                <button
                  type="button"
                  onClick={handleSaveAllDraftOffers}
                  className="px-3.5 py-1.5 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg transition-colors"
                >
                  {loc === 'uk' ? 'Зберегти всі в базу' : 'Save All'}
                </button>
              </div>

              <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-lg">
                <table className="min-w-full text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-800">
                    <tr>
                      <th className="py-2.5 px-3 text-left font-semibold">{loc === 'uk' ? 'Товар на сайті / Зіставлення з каталогом' : 'Product / Match'}</th>
                      <th className="py-2.5 px-3 text-left font-semibold">{loc === 'uk' ? 'Постачальник і джерело' : 'Supplier & Source'}</th>
                      <th className="py-2.5 px-3 text-right font-semibold">{loc === 'uk' ? 'Ціна на сайті' : 'Quoted'}</th>
                      <th className="py-2.5 px-3 text-right font-semibold">{loc === 'uk' ? 'Ціна за 1 т' : 'Price / t'}</th>
                      <th className="py-2.5 px-3 text-right font-semibold">{loc === 'uk' ? 'Дія' : 'Action'}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800 tabular-nums">
                    {parsedDrafts.map((draft) => {
                      const safeHref = getSafeExternalUrl(draft.sourceUrl);
                      const sym = CURRENCY_SYMBOLS[draft.currency];
                      return (
                        <tr key={draft.draftId} className={draft.saved ? 'bg-emerald-50/50 dark:bg-emerald-950/40' : ''}>
                          <td className="py-2.5 px-3 space-y-1">
                            <div className="font-semibold text-slate-900 dark:text-slate-100">{draft.productName}</div>
                            <select
                              value={draft.selectedFertId}
                              onChange={(e) =>
                                setParsedDrafts((prev) =>
                                  prev.map((d) =>
                                    d.draftId === draft.draftId ? { ...d, selectedFertId: e.target.value } : d
                                  )
                                )
                              }
                              className="w-full max-w-xs px-2 py-1 bg-slate-50 dark:bg-slate-800/60 border border-slate-300 dark:border-slate-700 rounded text-xs"
                            >
                              {searchSelectOptions.map((c) => (
                                <option key={c.id} value={c.id}>
                                  {c.name}
                                </option>
                              ))}
                            </select>
                          </td>
                          <td className="py-2.5 px-3">
                            <div className="font-medium text-slate-800 dark:text-slate-100">{draft.supplier}</div>
                            {safeHref && (
                              <a
                                href={safeHref}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 text-[11px] text-emerald-700 dark:text-emerald-400 hover:underline mt-0.5"
                              >
                                <span>{getDomainLabel(safeHref)}</span>
                                <span>↗</span>
                              </a>
                            )}
                          </td>
                          <td className="py-2.5 px-3 text-right text-slate-600 dark:text-slate-300 whitespace-nowrap">
                            {draft.rawPrice.toLocaleString('uk-UA')} {sym} / {draft.unitLabel}
                          </td>
                          <td className="py-2.5 px-3 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1">
                              <input
                                type="number"
                                min="1"
                                step="1"
                                value={draft.editedPricePerTon}
                                onChange={(e) =>
                                  setParsedDrafts((prev) =>
                                    prev.map((d) =>
                                      d.draftId === draft.draftId ? { ...d, editedPricePerTon: e.target.value } : d
                                    )
                                  )
                                }
                                className="w-24 px-2 py-1 text-right font-bold bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded"
                              />
                              <span className="text-slate-500 dark:text-slate-400">{sym}/т</span>
                            </div>
                          </td>
                          <td className="py-2.5 px-3 text-right whitespace-nowrap">
                            {draft.saved ? (
                              <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">✓ Збережено</span>
                            ) : (
                              <button
                                type="button"
                                onClick={() => handleSaveDraftOffer(draft.draftId)}
                                className="px-3 py-1.5 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded"
                              >
                                {loc === 'uk' ? 'Зберегти' : 'Save'}
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {webSources.length > 0 && (
                <div className="text-xs text-slate-600 dark:text-slate-300 pt-1">
                  <span className="font-semibold text-slate-700 dark:text-slate-200 mr-2">
                    {loc === 'uk' ? 'Використані веб-джерела:' : 'Web sources:'}
                  </span>
                  <span className="inline-flex flex-wrap gap-x-3 gap-y-1">
                    {webSources.map((s, idx) => {
                      const safe = getSafeExternalUrl(s.uri);
                      if (!safe) return null;
                      return (
                        <a
                          key={idx}
                          href={safe}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-emerald-700 dark:text-emerald-400 hover:underline"
                        >
                          {s.title || getDomainLabel(safe)} ↗
                        </a>
                      );
                    })}
                  </span>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* OPTION 2: Manual Price Entry Panel */}
      {panelMode === 'manual' && (
        <form ref={manualPanelRef} onSubmit={handleManualSubmit} className="p-4 md:p-5 border border-slate-300 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/45 rounded-xl space-y-4 scroll-mt-24">
          <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
            <div>
              <h4 className="font-bold text-slate-900 dark:text-slate-100">
                {loc === 'uk' ? 'Введення ціни вручну' : 'Manual Price Entry'}
              </h4>
              <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">
                {loc === 'uk'
                  ? 'Вкажіть ціну з комерційної пропозиції постачальника за тонну, мішок або 1 кг.'
                  : 'Enter a supplier quote manually per ton, bag, or kg.'}
              </p>
            </div>
            <button type="button" onClick={() => setPanelMode('none')} className="text-xs text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-100">
              {loc === 'uk' ? 'Закрити' : 'Close'}
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-200 lg:col-span-2">
              <span className="block mb-1">{loc === 'uk' ? 'Добриво з бази *' : 'Fertilizer *'}</span>
              <select
                value={manualFertId}
                onChange={(e) => setManualFertId(e.target.value)}
                className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-sm"
              >
                {searchSelectOptions.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">
              <span className="block mb-1">{loc === 'uk' ? 'Постачальник *' : 'Supplier *'}</span>
              <input
                type="text"
                required
                value={manualSupplier}
                onChange={(e) => setManualSupplier(e.target.value)}
                placeholder="АгроХімСервіс / дистрибʼютор"
                className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-sm"
              />
            </label>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">
              <span className="block mb-1">{loc === 'uk' ? 'Дата прайсу *' : 'Date *'}</span>
              <input
                type="date"
                required
                value={manualDate}
                onChange={(e) => setManualDate(e.target.value)}
                className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-sm"
              />
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 items-end">
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">
              <span className="block mb-1">{loc === 'uk' ? 'Ціна *' : 'Amount *'}</span>
              <div className="flex gap-1.5">
                <input
                  type="number"
                  min="0.01"
                  step="any"
                  required
                  value={manualRawPrice}
                  onChange={(e) => setManualRawPrice(e.target.value)}
                  placeholder="21500"
                  className="flex-1 px-3 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-sm tabular-nums"
                />
                <select
                  value={manualCurrency}
                  onChange={(e) => setManualCurrency(e.target.value as CurrencyCode)}
                  className="px-2.5 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-sm"
                >
                  <option value="UAH">UAH (₴)</option>
                  <option value="USD">USD ($)</option>
                  <option value="EUR">EUR (€)</option>
                </select>
              </div>
            </label>

            <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">
              <span className="block mb-1">{loc === 'uk' ? 'Одиниця / фасування' : 'Unit / Package'}</span>
              <select
                value={manualUnit}
                onChange={(e) => setManualUnit(e.target.value as PackagingUnitKey)}
                className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-sm"
              >
                {PACKAGING_UNITS.map((u) => (
                  <option key={u.key} value={u.key}>
                    {loc === 'uk' ? u.labelUk : u.labelEn}
                  </option>
                ))}
              </select>
            </label>

            {manualUnit === 'custom' && (
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">
                <span className="block mb-1">{loc === 'uk' ? 'Вага упаковки (кг) *' : 'Package weight (kg) *'}</span>
                <input
                  type="number"
                  min="0.1"
                  step="any"
                  required
                  value={manualCustomWeight}
                  onChange={(e) => setManualCustomWeight(e.target.value)}
                  className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-sm tabular-nums"
                />
              </label>
            )}

            <div className="p-2.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg text-xs tabular-nums">
              <span className="text-slate-500 dark:text-slate-400 block">{loc === 'uk' ? 'Перерахунок на 1 тонну:' : 'Converted per ton:'}</span>
              <span className="font-bold text-emerald-700 dark:text-emerald-400 text-sm">
                {manualConversion.perTon
                  ? `${manualConversion.perTon.toLocaleString('uk-UA')} ${CURRENCY_SYMBOLS[manualCurrency]} / т`
                  : '—'}
              </span>
            </div>
          </div>

          <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">
            <span className="block mb-1">{loc === 'uk' ? 'Умови поставки / Примітка' : 'Delivery terms / Notes'}</span>
            <input
              type="text"
              value={manualNotes}
              onChange={(e) => setManualNotes(e.target.value)}
              placeholder="FCA склад / доставка, біг-бег або мішок"
              className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-sm"
            />
          </label>

          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setPanelMode('none')} className="px-4 py-2 text-sm bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800/70">
              {loc === 'uk' ? 'Скасувати' : 'Cancel'}
            </button>
            <button type="submit" className="px-5 py-2 text-sm font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg transition-colors">
              {loc === 'uk' ? 'Зберегти ціну' : 'Save Price'}
            </button>
          </div>
        </form>
      )}

      {/* Filters */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-2.5">
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder={loc === 'uk' ? 'Пошук добрива, постачальника або домену...' : 'Search fertilizer, supplier, or URL...'}
          className="lg:col-span-5 w-full min-w-0 px-3.5 py-2 text-sm bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800 rounded-lg focus:outline-none focus:border-emerald-600"
        />
        <select
          value={sourceFilter}
          onChange={(e) => setSourceFilter(e.target.value as 'all' | PriceSourceType | 'missing')}
          className="lg:col-span-2 w-full min-w-0 px-3 py-2 text-sm bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800 rounded-lg focus:outline-none focus:border-emerald-600"
        >
          <option value="all">{loc === 'uk' ? 'Усі добрива бази' : 'All fertilizers'}</option>
          <option value="missing">{loc === 'uk' ? 'Ще без ціни' : 'Missing price'}</option>
          <option value="web_parsed">{loc === 'uk' ? 'Веб-парсинг' : 'Web Parsed'}</option>
          <option value="manual">{loc === 'uk' ? 'Вручну' : 'Manual'}</option>
        </select>
        <select
          value={supplierFilter}
          onChange={(e) => setSupplierFilter(e.target.value)}
          className="lg:col-span-2 w-full min-w-0 px-3 py-2 text-sm bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800 rounded-lg focus:outline-none focus:border-emerald-600"
        >
          <option value="all">{loc === 'uk' ? 'Усі постачальники' : 'All suppliers'}</option>
          {suppliers.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
        <select
          value={sortBy}
          onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
          className="lg:col-span-3 w-full min-w-0 px-3 py-2 text-sm bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800 rounded-lg focus:outline-none focus:border-emerald-600"
        >
          <option value="name">{loc === 'uk' ? 'За назвою' : 'By Name'}</option>
          <option value="price_asc">{loc === 'uk' ? 'Ціна: від нижчої' : 'Price: Low to High'}</option>
          <option value="price_desc">{loc === 'uk' ? 'Ціна: від вищої' : 'Price: High to Low'}</option>
          <option value="delta_desc">{loc === 'uk' ? 'Найбільше зростання %' : 'Biggest Increase %'}</option>
        </select>
      </div>

      {/* Main split: Non-overlapping responsive grid with sticky monitoring sidebar on desktop */}
      <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_370px] 2xl:grid-cols-[minmax(0,1fr)_410px] gap-6 items-start">
        <div className="min-w-0 w-full overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900">
          <table className="w-full text-sm border-collapse">
            <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-800">
              <tr>
                <th className="py-3 px-4 text-left font-semibold">{loc === 'uk' ? 'Добриво / Джерело' : 'Fertilizer / Source'}</th>
                <th className="py-3 px-3 text-right font-semibold whitespace-nowrap">{loc === 'uk' ? 'Ціна / т' : 'Price / t'}</th>
                <th className="py-3 px-3 text-right font-semibold whitespace-nowrap hidden md:table-cell">{loc === 'uk' ? '1 кг д.р.' : '1 kg a.i.'}</th>
                <th className="py-3 px-3 text-right font-semibold whitespace-nowrap hidden sm:table-cell">{loc === 'uk' ? 'Динаміка' : 'Trend'}</th>
                <th className="py-3 px-3 text-right font-semibold whitespace-nowrap">{loc === 'uk' ? 'Дії' : 'Actions'}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800 tabular-nums">
              {tableRows.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-10 text-center text-slate-500 dark:text-slate-400">
                    {loc === 'uk' ? 'За фільтром позицій не знайдено.' : 'No matching items found.'}
                  </td>
                </tr>
              ) : (
                tableRows.map((row) => {
                  if (row.kind === 'missing') {
                    const fert = row.fert;
                    const isSearchingThis = isSearchingWeb && searchingFertId === fert.id;
                    const isSelectedMissing = selectedMissingFert?.id === fert.id;
                    const missingDeleteKey = `missing:${fert.id}`;
                    const isConfirmingMissingDelete = confirmDeleteKey === missingDeleteKey;
                    const formulaParts = [
                      fert.composition.n > 0 ? `N ${fert.composition.n}%` : null,
                      fert.composition.p2o5 > 0 ? `P ${fert.composition.p2o5}%` : null,
                      fert.composition.k2o > 0 ? `K ${fert.composition.k2o}%` : null,
                      fert.composition.cao > 0 ? `CaO ${fert.composition.cao}%` : null,
                      fert.composition.mgo > 0 ? `MgO ${fert.composition.mgo}%` : null,
                      fert.composition.s > 0 ? `S ${fert.composition.s}%` : null,
                    ].filter(Boolean);

                    return (
                      <tr
                        key={`missing-${fert.id}`}
                        onClick={() => setSelectedMissingFertId(fert.id)}
                        className={`cursor-pointer transition-colors ${
                          isSelectedMissing ? 'bg-amber-50/70 dark:bg-amber-950/40' : 'bg-slate-50/40 dark:bg-slate-800/45 hover:bg-slate-50 dark:hover:bg-slate-800/70'
                        }`}
                      >
                        <td className="py-3 px-4 min-w-[180px]">
                          <div className="font-semibold text-slate-800 dark:text-slate-100 break-words">{fert.name}</div>
                          <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                            <span className="text-amber-700 dark:text-amber-400 font-medium">
                              {loc === 'uk' ? 'Ціна ще не задана' : 'Price not set'}
                            </span>
                            {formulaParts.length > 0 && (
                              <span>· {formulaParts.join(' · ')}</span>
                            )}
                          </div>
                        </td>
                        <td colSpan={4} className="py-3 px-3 text-right" onClick={(e) => e.stopPropagation()}>
                          {isConfirmingMissingDelete ? (
                            <div className="inline-flex flex-wrap items-center justify-end gap-2 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/70 px-3 py-1.5 rounded-lg text-xs">
                              <span className="font-semibold text-rose-900 dark:text-rose-200">
                                {loc === 'uk' ? 'Видалити добриво з бази?' : 'Delete fertilizer?'}
                              </span>
                              <button
                                type="button"
                                onClick={() => handleConfirmDeleteFertilizer(fert.id)}
                                className="px-2.5 py-1 font-semibold text-white bg-rose-600 hover:bg-rose-700 rounded transition-colors whitespace-nowrap"
                              >
                                {loc === 'uk' ? 'Так, видалити' : 'Yes, delete'}
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteKey(null)}
                                className="px-2 py-1 font-semibold text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800/70 rounded transition-colors whitespace-nowrap"
                              >
                                {loc === 'uk' ? 'Ні' : 'Cancel'}
                              </button>
                            </div>
                          ) : (
                            <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                              <button
                                type="button"
                                disabled={isSearchingWeb}
                                onClick={() => handleFindPriceForCatalogItem(fert)}
                                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap"
                              >
                                {isSearchingThis ? (
                                  <>
                                    <span className="w-3 h-3 border-2 border-white/40 border-t-white dark:border-t-slate-900 rounded-full animate-spin" />
                                    <span>{loc === 'uk' ? 'Пошук...' : 'Searching...'}</span>
                                  </>
                                ) : (
                                  <span>{loc === 'uk' ? 'Знайти ціну' : 'Find Price'}</span>
                                )}
                              </button>
                              <button
                                type="button"
                                onClick={() => handleManualEntryForCatalogItem(fert)}
                                className="px-2.5 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg transition-colors whitespace-nowrap"
                              >
                                {loc === 'uk' ? 'Вручну' : 'Manual'}
                              </button>
                              {onDeleteFertilizer && (
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteKey(missingDeleteKey)}
                                  className="px-2.5 py-1.5 text-xs font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/60 rounded-lg transition-colors whitespace-nowrap"
                                >
                                  {loc === 'uk' ? 'Видалити' : 'Delete'}
                                </button>
                              )}
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  }

                  const item = row.item;
                  const fert = catalogMap.get(item.fertilizerId);
                  const delta = getPriceDelta(item);
                  const aiCost = getActiveNutrientCost(item.currentPricePerTon, fert);
                  const symbol = CURRENCY_SYMBOLS[item.currency];
                  const isSelected = selectedItem?.id === item.id;
                  const safeSourceUrl = getSafeExternalUrl(item.sourceUrl);
                  const isWeb = item.sourceType === 'web_parsed';
                  const isEditingThis = editingPriceId === item.id;
                  const priceDeleteKey = `price:${item.id}`;
                  const isConfirmingPriceDelete = confirmDeleteKey === priceDeleteKey;
                  const isCatalogFertilizer = Boolean(fert && onDeleteFertilizer);
                  return (
                    <React.Fragment key={item.id}>
                      <tr
                        onClick={() => handleSelectRow(item)}
                        className={`cursor-pointer transition-colors ${
                          isEditingThis
                            ? 'bg-emerald-50/90 dark:bg-emerald-950/40'
                            : isSelected
                              ? 'bg-emerald-50/70 dark:bg-emerald-950/40'
                              : 'hover:bg-slate-50 dark:hover:bg-slate-800/70'
                        }`}
                      >
                        <td className="py-3 px-4 min-w-[180px]">
                          <div className="font-semibold text-slate-900 dark:text-slate-100 break-words">{getDisplayFertilizerName(item.fertilizerId)}</div>
                          <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                            <span className="truncate max-w-[200px]">{item.supplier}</span>
                            <span>· {item.updatedAt}</span>
                            {isWeb ? (
                              safeSourceUrl ? (
                                <a
                                  href={safeSourceUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  onClick={(e) => e.stopPropagation()}
                                  className="text-emerald-700 dark:text-emerald-400 hover:underline font-medium"
                                >
                                  Веб: {getDomainLabel(safeSourceUrl)} ↗
                                </a>
                              ) : (
                                <span className="text-emerald-700 dark:text-emerald-400 font-medium">Веб-парсинг</span>
                              )
                            ) : (
                              <span className="text-slate-600 dark:text-slate-300 font-medium">Вручну</span>
                            )}
                          </div>
                        </td>
                        <td className="py-3 px-3 text-right font-bold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                          <div>{item.currentPricePerTon.toLocaleString('uk-UA')} {symbol}</div>
                          {item.packagingInfo && (
                            <div className="text-[11px] font-normal text-slate-500 dark:text-slate-400 truncate max-w-[150px] ml-auto">{item.packagingInfo}</div>
                          )}
                        </td>
                        <td className="py-3 px-3 text-right whitespace-nowrap hidden md:table-cell">
                          {aiCost ? (
                            <div>
                              <div className="font-semibold text-emerald-700 dark:text-emerald-400">
                                {aiCost.costPerKg.toFixed(1)} {symbol}
                              </div>
                              <div className="text-[11px] text-slate-500 dark:text-slate-400">за 1 кг {aiCost.label}</div>
                            </div>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>
                        <td className="py-3 px-3 text-right whitespace-nowrap hidden sm:table-cell">
                          {delta ? (
                            <span
                              className={`text-xs font-semibold ${
                                delta.diff > 0
                                  ? 'text-rose-700 dark:text-rose-400'
                                  : delta.diff < 0
                                    ? 'text-emerald-700 dark:text-emerald-400'
                                    : 'text-slate-500 dark:text-slate-400'
                              }`}
                            >
                              {delta.diff > 0 ? '▲ +' : delta.diff < 0 ? '▼ ' : ''}
                              {delta.pct.toFixed(1)}%
                            </span>
                          ) : (
                            <span className="text-xs text-slate-400">—</span>
                          )}
                        </td>
                        <td className="py-3 px-3 text-right whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                setConfirmDeleteKey(null);
                                if (isEditingThis) cancelEditingPrice();
                                else startEditingPrice(item);
                              }}
                              className={`px-2 py-1 text-xs font-semibold rounded transition-colors ${
                                isEditingThis
                                  ? 'bg-emerald-600 text-white'
                                  : 'text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/60'
                              }`}
                            >
                              {isEditingThis
                                ? loc === 'uk'
                                  ? 'Закрити'
                                  : 'Close'
                                : loc === 'uk'
                                  ? 'Змінити'
                                  : 'Edit'}
                            </button>
                            {safeSourceUrl && (
                              <button
                                type="button"
                                disabled={refreshingRowId === item.id}
                                onClick={() => handleRefreshItemFromUrl(item)}
                                title={loc === 'uk' ? 'Оновити ціну парсингом з URL' : 'Refresh from URL'}
                                className="px-1.5 py-1 text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/60 rounded disabled:opacity-50"
                              >
                                {refreshingRowId === item.id ? '...' : '↻'}
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                if (isEditingThis) cancelEditingPrice();
                                setConfirmDeleteKey((prev) => (prev === priceDeleteKey ? null : priceDeleteKey));
                              }}
                              className={`px-2 py-1 text-xs font-semibold rounded transition-colors ${
                                isConfirmingPriceDelete
                                  ? 'bg-rose-600 text-white'
                                  : 'text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/60'
                              }`}
                            >
                              {loc === 'uk' ? 'Видалити' : 'Delete'}
                            </button>
                          </div>
                        </td>
                      </tr>
                      {isConfirmingPriceDelete && (
                        <tr className="bg-rose-50/70 dark:bg-rose-950/40" onClick={(e) => e.stopPropagation()}>
                          <td colSpan={5} className="px-4 py-2.5 border-t border-rose-200/80 dark:border-rose-800/70">
                            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                              <span className="font-semibold text-rose-900 dark:text-rose-200">
                                {loc === 'uk'
                                  ? `Що видалити для «${getDisplayFertilizerName(item.fertilizerId)}»?`
                                  : `Delete "${getDisplayFertilizerName(item.fertilizerId)}"?`}
                              </span>
                              <div className="flex flex-wrap items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() => handleConfirmDeletePriceOnly(item)}
                                  className="px-3 py-1.5 font-semibold text-rose-700 dark:text-rose-400 bg-white dark:bg-slate-900 hover:bg-rose-100 dark:hover:bg-rose-900/60 border border-rose-300 dark:border-rose-700/80 rounded-md transition-colors whitespace-nowrap"
                                >
                                  {loc === 'uk' ? 'Лише ціну' : 'Price only'}
                                </button>
                                {isCatalogFertilizer && (
                                  <button
                                    type="button"
                                    onClick={() => handleConfirmDeleteFertilizer(item.fertilizerId)}
                                    className="px-3 py-1.5 font-semibold text-white bg-rose-600 hover:bg-rose-700 rounded-md transition-colors whitespace-nowrap"
                                  >
                                    {loc === 'uk' ? 'Видалити добриво повністю' : 'Delete fertilizer completely'}
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteKey(null)}
                                  className="px-2.5 py-1.5 font-semibold text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800/70 border border-slate-300 dark:border-slate-700 rounded-md transition-colors whitespace-nowrap"
                                >
                                  {loc === 'uk' ? 'Скасувати' : 'Cancel'}
                                </button>
                              </div>
                            </div>
                          </td>
                        </tr>
                      )}
                      {isEditingThis && (
                        <tr className="bg-emerald-50/50 dark:bg-emerald-950/40" onClick={(e) => e.stopPropagation()}>
                          <td colSpan={5} className="p-3.5 md:p-4 border-t border-emerald-200/80 dark:border-emerald-800/70">
                            <form
                              onSubmit={(e) => handleSaveInlineEdit(e, item)}
                              onKeyDown={(e) => {
                                if (e.key === 'Escape') {
                                  e.preventDefault();
                                  cancelEditingPrice();
                                }
                              }}
                              className="space-y-3"
                            >
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="text-xs font-bold text-emerald-900 dark:text-emerald-200">
                                  {loc === 'uk' ? 'Редагування ціни:' : 'Edit price:'}{' '}
                                  <span className="text-slate-900 dark:text-slate-100">{getDisplayFertilizerName(item.fertilizerId)}</span>
                                </div>
                                {editConversion.perTon && editUnit !== 'ton' && (
                                  <div className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 tabular-nums">
                                    {loc === 'uk' ? 'Перерахунок за 1 т:' : 'Per 1 t:'}{' '}
                                    {editConversion.perTon.toLocaleString('uk-UA')} {CURRENCY_SYMBOLS[editCurrency]}
                                  </div>
                                )}
                              </div>

                              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5">
                                <label className="block text-[11px] font-medium text-slate-700 dark:text-slate-200 lg:col-span-2">
                                  <span className="block mb-1">{loc === 'uk' ? 'Нова ціна *' : 'New Price *'}</span>
                                  <div className="flex gap-1.5">
                                    <input
                                      type="number"
                                      min="0.01"
                                      max="100000000"
                                      step="any"
                                      required
                                      autoFocus
                                      value={editPriceVal}
                                      onChange={(e) => setEditPriceVal(e.target.value)}
                                      className="flex-1 min-w-0 px-2.5 py-1.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-md text-sm font-semibold tabular-nums focus:outline-none focus:border-emerald-600"
                                    />
                                    <select
                                      value={editCurrency}
                                      onChange={(e) => setEditCurrency(e.target.value as CurrencyCode)}
                                      className="px-2 py-1.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-md text-xs font-semibold focus:outline-none focus:border-emerald-600"
                                    >
                                      <option value="UAH">UAH (₴)</option>
                                      <option value="USD">USD ($)</option>
                                      <option value="EUR">EUR (€)</option>
                                    </select>
                                  </div>
                                </label>

                                <label className="block text-[11px] font-medium text-slate-700 dark:text-slate-200 lg:col-span-2">
                                  <span className="block mb-1">{loc === 'uk' ? 'Одиниця виміру' : 'Unit'}</span>
                                  <select
                                    value={editUnit}
                                    onChange={(e) => setEditUnit(e.target.value as PackagingUnitKey)}
                                    className="w-full min-w-0 px-2.5 py-1.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-md text-xs focus:outline-none focus:border-emerald-600"
                                  >
                                    {PACKAGING_UNITS.map((u) => (
                                      <option key={u.key} value={u.key}>
                                        {loc === 'uk' ? u.labelUk : u.labelEn}
                                      </option>
                                    ))}
                                  </select>
                                </label>

                                <label className="block text-[11px] font-medium text-slate-700 dark:text-slate-200">
                                  <span className="block mb-1">{loc === 'uk' ? 'Дата' : 'Date'}</span>
                                  <input
                                    type="date"
                                    required
                                    value={editDate}
                                    onChange={(e) => setEditDate(e.target.value)}
                                    className="w-full min-w-0 px-2 py-1.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-md text-xs focus:outline-none focus:border-emerald-600"
                                  />
                                </label>

                                <label className="block text-[11px] font-medium text-slate-700 dark:text-slate-200">
                                  <span className="block mb-1">{loc === 'uk' ? 'Постачальник' : 'Supplier'}</span>
                                  <input
                                    type="text"
                                    value={editSupplier}
                                    onChange={(e) => setEditSupplier(e.target.value)}
                                    className="w-full min-w-0 px-2.5 py-1.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-md text-xs focus:outline-none focus:border-emerald-600"
                                  />
                                </label>
                              </div>

                              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 items-end">
                                {editUnit === 'custom' && (
                                  <label className="block text-[11px] font-medium text-slate-700 dark:text-slate-200">
                                    <span className="block mb-1">{loc === 'uk' ? 'Вага упаковки, кг' : 'Pack weight, kg'}</span>
                                    <input
                                      type="number"
                                      min="0.1"
                                      step="any"
                                      required
                                      value={editCustomWeight}
                                      onChange={(e) => setEditCustomWeight(e.target.value)}
                                      className="w-full min-w-0 px-2.5 py-1.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-md text-xs tabular-nums focus:outline-none focus:border-emerald-600"
                                    />
                                  </label>
                                )}

                                <label
                                  className={`block text-[11px] font-medium text-slate-700 dark:text-slate-200 ${
                                    editUnit === 'custom' ? 'sm:col-span-1' : 'sm:col-span-2'
                                  }`}
                                >
                                  <span className="block mb-1">{loc === 'uk' ? 'Примітка' : 'Notes'}</span>
                                  <input
                                    type="text"
                                    value={editNotes}
                                    onChange={(e) => setEditNotes(e.target.value)}
                                    placeholder={loc === 'uk' ? 'Наприклад: самовивіз, ПДВ, біг-бег...' : 'Optional notes...'}
                                    className="w-full min-w-0 px-2.5 py-1.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-md text-xs focus:outline-none focus:border-emerald-600"
                                  />
                                </label>

                                <div className="flex items-center justify-end gap-2">
                                  <button
                                    type="button"
                                    onClick={cancelEditingPrice}
                                    className="px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-md hover:bg-slate-50 dark:hover:bg-slate-800/70"
                                  >
                                    {loc === 'uk' ? 'Скасувати' : 'Cancel'}
                                  </button>
                                  <button
                                    type="submit"
                                    className="px-4 py-1.5 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-md transition-colors"
                                  >
                                    {loc === 'uk' ? 'Зберегти ціну' : 'Save Price'}
                                  </button>
                                </div>
                              </div>
                            </form>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Right: Sticky Monitoring, Trend Chart & Two Update Modes */}
        <aside className="min-w-0 w-full xl:sticky xl:top-20 xl:max-h-[calc(100vh-6rem)] xl:overflow-y-auto border border-slate-200 dark:border-slate-800 rounded-xl p-4 md:p-5 bg-slate-50/80 dark:bg-slate-800/45 space-y-4">
          {selectedItem ? (
            <>
              <div className="min-w-0">
                <div className="text-xs text-slate-500 dark:text-slate-400 flex flex-wrap items-center justify-between gap-2">
                  <span>{loc === 'uk' ? 'Моніторинг ціни' : 'Price Monitoring'}</span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => startEditingPrice(selectedItem)}
                      className="px-2 py-0.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/40 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 border border-emerald-200 dark:border-emerald-800/70 rounded transition-colors whitespace-nowrap"
                    >
                      {loc === 'uk' ? 'Змінити' : 'Edit'}
                    </button>
                    {onDeleteFertilizer && catalogMap.has(selectedItem.fertilizerId) && (
                      <button
                        type="button"
                        onClick={() =>
                          setConfirmDeleteKey((prev) =>
                            prev === `panel:${selectedItem.fertilizerId}` ? null : `panel:${selectedItem.fertilizerId}`
                          )
                        }
                        className="px-2 py-0.5 text-[11px] font-semibold text-rose-600 dark:text-rose-400 bg-white dark:bg-slate-900 hover:bg-rose-50 dark:hover:bg-rose-950/60 border border-rose-200 dark:border-rose-800/70 rounded transition-colors whitespace-nowrap"
                      >
                        {loc === 'uk' ? 'Видалити' : 'Delete'}
                      </button>
                    )}
                  </div>
                </div>
                <h4 className="text-base font-bold text-slate-900 dark:text-slate-100 mt-1 break-words">
                  {getDisplayFertilizerName(selectedItem.fertilizerId)}
                </h4>
                <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5 break-words">
                  {selectedItem.supplier}
                  {' · '}
                  {selectedItem.sourceType === 'web_parsed'
                    ? loc === 'uk'
                      ? 'веб-парсинг'
                      : 'web parsed'
                    : loc === 'uk'
                      ? 'вручну'
                      : 'manual'}
                  {selectedItem.notes ? ` · ${selectedItem.notes}` : ''}
                </p>
                {confirmDeleteKey === `panel:${selectedItem.fertilizerId}` && (
                  <div className="mt-2.5 p-2.5 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/70 rounded-lg text-xs space-y-2">
                    <div className="font-semibold text-rose-900 dark:text-rose-200">
                      {loc === 'uk'
                        ? 'Видалити це добриво та його ціни з бази?'
                        : 'Delete this fertilizer and its prices?'}
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleConfirmDeleteFertilizer(selectedItem.fertilizerId)}
                        className="px-2.5 py-1 font-semibold text-white bg-rose-600 hover:bg-rose-700 rounded transition-colors"
                      >
                        {loc === 'uk' ? 'Видалити добриво' : 'Delete fertilizer'}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleConfirmDeletePriceOnly(selectedItem)}
                        className="px-2.5 py-1 font-semibold text-rose-700 dark:text-rose-400 bg-white dark:bg-slate-900 border border-rose-300 dark:border-rose-700/80 hover:bg-rose-100 dark:hover:bg-rose-900/60 rounded transition-colors"
                      >
                        {loc === 'uk' ? 'Лише ціну' : 'Price only'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteKey(null)}
                        className="px-2 py-1 font-semibold text-slate-600 dark:text-slate-300 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800/70 rounded transition-colors"
                      >
                        {loc === 'uk' ? 'Ні' : 'Cancel'}
                      </button>
                    </div>
                  </div>
                )}
                {getSafeExternalUrl(selectedItem.sourceUrl) && (
                  <a
                    href={getSafeExternalUrl(selectedItem.sourceUrl)!}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-xs text-emerald-700 dark:text-emerald-400 hover:underline mt-1 break-all"
                  >
                    <span>{selectedItem.sourceUrl}</span>
                    <span>↗</span>
                  </a>
                )}
              </div>

              {/* SVG Trend Chart */}
              {chartData && (
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-3 space-y-2 overflow-hidden">
                  <div className="flex justify-between text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                    <span>
                      Min: {chartData.min.toLocaleString('uk-UA')} {CURRENCY_SYMBOLS[selectedItem.currency]}
                    </span>
                    <span>
                      Max: {chartData.max.toLocaleString('uk-UA')} {CURRENCY_SYMBOLS[selectedItem.currency]}
                    </span>
                  </div>
                  <svg viewBox={`0 0 ${chartData.width} ${chartData.height}`} className="w-full h-36 overflow-hidden">
                    <polyline
                      fill="none"
                      stroke="#059669"
                      strokeWidth="2.5"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      points={chartData.points.map((p) => `${p.x},${p.y}`).join(' ')}
                    />
                    {chartData.points.map((pt, idx) => (
                      <g key={idx}>
                        <circle cx={pt.x} cy={pt.y} r="4.5" className="fill-white dark:fill-slate-900" stroke="#059669" strokeWidth="2.5" />
                        <text
                          x={pt.x}
                          y={pt.y - 10}
                          textAnchor="middle"
                          className="fill-slate-700 dark:fill-slate-200 text-[10px] font-semibold"
                        >
                          {pt.price.toLocaleString('uk-UA')}
                        </text>
                        <text
                          x={pt.x}
                          y={chartData.height - 4}
                          textAnchor="middle"
                          className="fill-slate-400 dark:fill-slate-400 text-[9px]"
                        >
                          {pt.date.slice(5)}
                        </text>
                      </g>
                    ))}
                  </svg>
                </div>
              )}

              {/* Update Price: Manual OR Parse URL */}
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-3.5 space-y-3 min-w-0">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-bold text-slate-800 dark:text-slate-100">
                    {loc === 'uk' ? 'Оновити ціну' : 'Update Price'}
                  </span>
                  <div className="flex items-center gap-1 p-0.5 bg-slate-100 dark:bg-slate-800 rounded-md shrink-0">
                    <button
                      type="button"
                      onClick={() => setUpdateMode('manual')}
                      className={`px-2 py-1 text-[11px] font-semibold rounded whitespace-nowrap ${
                        updateMode === 'manual' ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm' : 'text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {loc === 'uk' ? 'Вручну' : 'Manual'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setUpdateMode('url')}
                      className={`px-2 py-1 text-[11px] font-semibold rounded whitespace-nowrap ${
                        updateMode === 'url' ? 'bg-white dark:bg-slate-900 text-emerald-700 dark:text-emerald-400 shadow-sm' : 'text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {loc === 'uk' ? 'Парсинг URL' : 'Parse URL'}
                    </button>
                  </div>
                </div>

                {updateMode === 'manual' ? (
                  <form onSubmit={handleLogManualSubmit} className="space-y-2.5">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <input
                        type="number"
                        min="0.01"
                        step="any"
                        required
                        value={logPriceVal}
                        onChange={(e) => setLogPriceVal(e.target.value)}
                        placeholder={selectedItem.currentPricePerTon.toString()}
                        className="w-full min-w-0 px-2.5 py-1.5 border border-slate-300 dark:border-slate-700 rounded-md text-sm tabular-nums"
                      />
                      <select
                        value={logUnit}
                        onChange={(e) => setLogUnit(e.target.value as PackagingUnitKey)}
                        className="w-full min-w-0 px-2 py-1.5 border border-slate-300 dark:border-slate-700 rounded-md text-xs bg-white dark:bg-slate-900"
                      >
                        {PACKAGING_UNITS.map((u) => (
                          <option key={u.key} value={u.key}>
                            {loc === 'uk' ? u.labelUk : u.labelEn}
                          </option>
                        ))}
                      </select>
                    </div>
                    {logUnit === 'custom' && (
                      <input
                        type="number"
                        min="0.1"
                        step="any"
                        required
                        value={logCustomWeight}
                        onChange={(e) => setLogCustomWeight(e.target.value)}
                        placeholder="Вага упаковки, кг"
                        className="w-full min-w-0 px-2.5 py-1.5 border border-slate-300 dark:border-slate-700 rounded-md text-xs tabular-nums"
                      />
                    )}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <input
                        type="date"
                        required
                        value={logDateVal}
                        onChange={(e) => setLogDateVal(e.target.value)}
                        className="w-full min-w-0 px-2.5 py-1.5 border border-slate-300 dark:border-slate-700 rounded-md text-xs"
                      />
                      <input
                        type="text"
                        value={logSupplierVal}
                        onChange={(e) => setLogSupplierVal(e.target.value)}
                        placeholder={selectedItem.supplier}
                        className="w-full min-w-0 px-2.5 py-1.5 border border-slate-300 dark:border-slate-700 rounded-md text-xs"
                      />
                    </div>
                    {quickLogConversion.perTon && logUnit !== 'ton' && (
                      <div className="text-xs text-emerald-700 dark:text-emerald-400 font-semibold tabular-nums">
                        {loc === 'uk' ? 'За 1 т:' : 'Per ton:'}{' '}
                        {quickLogConversion.perTon.toLocaleString('uk-UA')} {CURRENCY_SYMBOLS[selectedItem.currency]}
                      </div>
                    )}
                    <button
                      type="submit"
                      className="w-full py-2 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-md transition-colors"
                    >
                      {loc === 'uk' ? 'Зберегти ручне оновлення' : 'Save Manual Update'}
                    </button>
                  </form>
                ) : (
                  <div className="space-y-2.5">
                    <input
                      type="url"
                      value={logParseUrlVal}
                      onChange={(e) => setLogParseUrlVal(e.target.value)}
                      placeholder="https://..."
                      className="w-full min-w-0 px-2.5 py-1.5 border border-slate-300 dark:border-slate-700 rounded-md text-xs"
                    />
                    <button
                      type="button"
                      disabled={isUpdatingFromUrl || !logParseUrlVal.trim()}
                      onClick={() => handleRefreshItemFromUrl(selectedItem, logParseUrlVal)}
                      className="w-full py-2 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 rounded-md transition-colors"
                    >
                      {isUpdatingFromUrl
                        ? loc === 'uk'
                          ? 'Отримання ціни з сайту...'
                          : 'Parsing URL...'
                        : loc === 'uk'
                          ? 'Спарсити актуальну ціну з URL'
                          : 'Fetch Latest Price from URL'}
                    </button>
                  </div>
                )}
              </div>

              {/* History Table */}
              <div className="border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900 overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-800">
                    <tr>
                      <th className="py-2 px-3 text-left font-semibold whitespace-nowrap">{loc === 'uk' ? 'Дата' : 'Date'}</th>
                      <th className="py-2 px-3 text-left font-semibold">{loc === 'uk' ? 'Постачальник' : 'Supplier'}</th>
                      <th className="py-2 px-3 text-right font-semibold whitespace-nowrap">{loc === 'uk' ? 'Ціна / т' : 'Price / t'}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800 tabular-nums">
                    {[...selectedItem.history]
                      .sort((a, b) => b.date.localeCompare(a.date))
                      .map((pt, i) => (
                        <tr key={i}>
                          <td className="py-2 px-3 text-slate-600 dark:text-slate-300 whitespace-nowrap">{pt.date}</td>
                          <td className="py-2 px-3 text-slate-700 dark:text-slate-200 break-words">
                            <div>{pt.supplier || selectedItem.supplier}</div>
                            <div className="text-[10px] text-slate-400">
                              {pt.sourceType === 'web_parsed' ? 'Веб-парсинг' : 'Вручну'}
                              {pt.packagingInfo ? ` · ${pt.packagingInfo}` : ''}
                            </div>
                          </td>
                          <td className="py-2 px-3 text-right font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                            {pt.price.toLocaleString('uk-UA')} {CURRENCY_SYMBOLS[selectedItem.currency]}
                          </td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            </>
          ) : selectedMissingFert ? (
            <div className="py-2 space-y-4">
              <div>
                <span className="text-xs font-semibold text-amber-700 dark:text-amber-400">
                  {loc === 'uk' ? 'Ціна ще не задана' : 'Price not set yet'}
                </span>
                <h4 className="text-base font-bold text-slate-900 dark:text-slate-100 mt-0.5 break-words">
                  {selectedMissingFert.name}
                </h4>
                <p className="text-xs text-slate-600 dark:text-slate-300 mt-1">
                  {loc === 'uk'
                    ? 'Запустіть веб-парсинг для пошуку актуальних ринкових пропозицій або введіть ціну вручну.'
                    : 'Run web parsing to find current market offers or enter a price manually.'}
                </p>
              </div>
              <div className="flex flex-col sm:flex-row gap-2">
                <button
                  type="button"
                  disabled={isSearchingWeb}
                  onClick={() => handleFindPriceForCatalogItem(selectedMissingFert)}
                  className="flex-1 px-4 py-2 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 rounded-lg transition-colors"
                >
                  {isSearchingWeb && searchingFertId === selectedMissingFert.id
                    ? loc === 'uk'
                      ? 'Пошук ціни...'
                      : 'Searching...'
                    : loc === 'uk'
                      ? 'Знайти ціну'
                      : 'Find Price'}
                </button>
                <button
                  type="button"
                  onClick={() => handleManualEntryForCatalogItem(selectedMissingFert)}
                  className="flex-1 px-4 py-2 text-xs font-semibold text-slate-800 dark:text-slate-100 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg transition-colors"
                >
                  {loc === 'uk' ? 'Ввести ціну вручну' : 'Enter Manually'}
                </button>
              </div>
              {onDeleteFertilizer && (
                <div className="pt-3 border-t border-slate-200 dark:border-slate-800">
                  {confirmDeleteKey === `panel-missing:${selectedMissingFert.id}` ? (
                    <div className="p-2.5 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/70 rounded-lg text-xs space-y-2">
                      <div className="font-semibold text-rose-900 dark:text-rose-200">
                        {loc === 'uk' ? 'Видалити це добриво з бази?' : 'Delete this fertilizer from database?'}
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => handleConfirmDeleteFertilizer(selectedMissingFert.id)}
                          className="px-3 py-1 font-semibold text-white bg-rose-600 hover:bg-rose-700 rounded transition-colors"
                        >
                          {loc === 'uk' ? 'Так, видалити' : 'Yes, delete'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteKey(null)}
                          className="px-2.5 py-1 font-semibold text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800/70 rounded transition-colors"
                        >
                          {loc === 'uk' ? 'Ні' : 'Cancel'}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteKey(`panel-missing:${selectedMissingFert.id}`)}
                      className="w-full py-2 text-xs font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/60 border border-rose-200 dark:border-rose-800/70 rounded-lg transition-colors"
                    >
                      {loc === 'uk' ? 'Видалити добриво з бази' : 'Delete fertilizer from database'}
                    </button>
                  )}
                </div>
              )}
            </div>
          ) : (
            <p className="text-sm text-slate-500 dark:text-slate-400 text-center py-8">
              {loc === 'uk' ? 'Оберіть позицію в таблиці ліворуч для перегляду динаміки цін.' : 'Select an item to view price history.'}
            </p>
          )}
        </aside>
      </div>
    </div>
  );
};
