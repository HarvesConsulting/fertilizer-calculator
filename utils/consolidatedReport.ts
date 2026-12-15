import type {
  CurrencyCode,
  FertilizerCatalogItem,
  FertilizerCategory,
  FertilizerPriceItem,
  FertilizerStockItem,
  SavedReport,
} from '../types';
import {
  DB_STORAGE_KEYS,
  INITIAL_PRICE_ITEMS,
  loadCatalogFromStorage,
  loadFromDbStorage,
  saveToDbStorage,
} from '../data/fertilizerDatabases';
import { DEFAULT_FARM_ID, loadFarmStock } from './farmProfiles';
import {
  extractSystemBreakdown,
  savedReportToAnalysisSystem,
} from '../components/NutritionAnalysisView';
import { getCultureDisplayName } from './cropReferenceStorage';
import { Language, t } from '../i18n';
import { auth } from '../firebase';
import { pushPriceItemToCloud } from './cloudSync';
import {
  buildMonthlyDeliverySchedule,
  DELIVERY_LEAD_TIME_DAYS,
  getDeliveryDateFromApplication,
  type DeliveryApplicationEvent,
  type DeliveryScheduleResult,
} from './deliverySchedule';

declare const XLSX: any;

export interface PriceOverrideEntry {
  pricePerTon: number | null;
  currency: CurrencyCode;
}

export interface ConsolidatedObjectRow {
  reportId: string;
  fieldName: string;
  cultureKey: string;
  cultureName: string;
  plannedYield: string;
  sowingDate: string;
  sowingDateLabel: string;
  areaHa: number;
  calculationType: SavedReport['calculationType'];
  demandCostByCurrency: Partial<Record<CurrencyCode, number>>;
}

export type ConsolidatedCategoryKey = FertilizerCategory | 'other';

export interface ConsolidatedProcurementItem {
  groupKey: string;
  fertilizerId: string | null;
  name: string;
  compositionLabel: string;
  manufacturer: string;
  categoryKey: ConsolidatedCategoryKey;
  categoryLabel: string;
  totalNeedKg: number;
  stockKg: number;
  toBuyKg: number;
  pricePerTon: number | null;
  currency: CurrencyCode;
  supplier: string;
  packagingInfo: string;
  demandCost: number | null;
  toBuyCost: number | null;
  stagesUsed: string[];
  hasManualOverride: boolean;
  deliveryDeadlineLabel: string;
  deliveryMonthsLabel: string;
}

export interface ConsolidatedProcurementGroup {
  categoryKey: ConsolidatedCategoryKey;
  categoryLabel: string;
  items: ConsolidatedProcurementItem[];
}

export interface ConsolidatedMonthlyRow {
  groupKey: string;
  name: string;
  monthKg: Record<string, number>;
  rowTotalKg: number;
}

export interface DetailedProgramFertilizerRow {
  name: string;
  compositionLabel: string;
  manufacturer: string;
  rateKgPerHa: number;
  totalKg: number;
  cost: number | null;
  currency: CurrencyCode;
}

export interface DetailedProgramStageGroup {
  stageNo: string;
  dateLabel: string;
  fertilizers: DetailedProgramFertilizerRow[];
}

export interface DetailedFieldProgram {
  reportId: string;
  title: string;
  cultureName: string;
  fieldName: string;
  areaHa: number;
  plannedYield: string;
  sowingDateLabel: string;
  stages: DetailedProgramStageGroup[];
  totalCostByCurrency: Partial<Record<CurrencyCode, number>>;
}

export interface ConsolidatedReportDocument {
  generatedAtLabel: string;
  farmName?: string;
  objects: ConsolidatedObjectRow[];
  totalAreaHa: number;
  procurementGroups: ConsolidatedProcurementGroup[];
  allProcurementItems: ConsolidatedProcurementItem[];
  monthlyColumns: { key: string; label: string }[];
  monthlyRows: ConsolidatedMonthlyRow[];
  deliverySchedule: DeliveryScheduleResult;
  detailedPrograms: DetailedFieldProgram[];
  totals: {
    totalNeedKg: number;
    totalStockUsedKg: number;
    totalToBuyKg: number;
    toBuyCostByCurrency: Partial<Record<CurrencyCode, number>>;
    demandCostByCurrency: Partial<Record<CurrencyCode, number>>;
    pricedCount: number;
    unpricedCount: number;
  };
}

export const CURRENCY_SYMBOLS: Record<CurrencyCode, string> = {
  UAH: '₴',
  USD: '$',
  EUR: '€',
};

const CATEGORY_ORDER: ConsolidatedCategoryKey[] = [
  'complex',
  'nitrogen',
  'phosphorus',
  'potassium',
  'calcium_magnesium',
  'water_soluble',
  'amendment',
  'other',
];

const UK_SHORT_MONTHS = [
  'Січ.',
  'Лют.',
  'Бер.',
  'Квіт.',
  'Трав.',
  'Черв.',
  'Лип.',
  'Серп.',
  'Вер.',
  'Жовт.',
  'Лист.',
  'Груд.',
];

const EN_SHORT_MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

const ES_SHORT_MONTHS = [
  'Ene',
  'Feb',
  'Mar',
  'Abr',
  'May',
  'Jun',
  'Jul',
  'Ago',
  'Sep',
  'Oct',
  'Nov',
  'Dic',
];

function normalizeFertKey(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, ' ');
}

function getCategoryLabel(cat: ConsolidatedCategoryKey, loc: 'uk' | 'en' | 'es'): string {
  const map: Record<ConsolidatedCategoryKey, { uk: string; en: string; es: string }> = {
    complex: {
      uk: 'КОМПЛЕКСНІ ТА СТАРТОВІ ДОБРИВА',
      en: 'COMPLEX & STARTER FERTILIZERS',
      es: 'FERTILIZANTES COMPLEJOS Y DE ARRANQUE',
    },
    nitrogen: {
      uk: 'АЗОТНІ ДОБРИВА',
      en: 'NITROGEN FERTILIZERS',
      es: 'FERTILIZANTES NITROGENADOS',
    },
    phosphorus: {
      uk: 'ФОСФОРНІ ДОБРИВА',
      en: 'PHOSPHORUS FERTILIZERS',
      es: 'FERTILIZANTES FOSFORADOS',
    },
    potassium: {
      uk: 'КАЛІЙНІ ДОБРИВА',
      en: 'POTASSIUM FERTILIZERS',
      es: 'FERTILIZANTES POTÁSICOS',
    },
    calcium_magnesium: {
      uk: 'КАЛЬЦІЄВІ ТА МАГНІЄВІ ДОБРИВА',
      en: 'CALCIUM & MAGNESIUM FERTILIZERS',
      es: 'FERTILIZANTES DE CALCIO Y MAGNESIO',
    },
    water_soluble: {
      uk: 'ВОДОРОЗЧИННІ ДОБРИВА',
      en: 'WATER-SOLUBLE FERTILIZERS',
      es: 'FERTILIZANTES HIDROSOLUBLES',
    },
    amendment: {
      uk: 'МЕЛІОРАНТИ ҐРУНТУ',
      en: 'SOIL AMENDMENTS',
      es: 'ENMIENDAS DEL SUELO',
    },
    other: {
      uk: 'ІНШІ ДОБРИВА',
      en: 'OTHER FERTILIZERS',
      es: 'OTROS FERTILIZANTES',
    },
  };
  return map[cat][loc];
}

function inferCategoryFromEntry(
  fertId: string | null,
  stage: 'basic' | 'amendment' | 'starter' | 'fertigation',
  catalogItem: FertilizerCatalogItem | undefined
): ConsolidatedCategoryKey {
  if (catalogItem) return catalogItem.category;
  if (stage === 'amendment') return 'amendment';
  if (stage === 'starter') return 'complex';
  if (fertId === 'ammonium-nitrate' || fertId === 'urea' || fertId === 'kas-32') return 'nitrogen';
  if (fertId === 'phosphoric-acid' || fertId === 'superphosphate' || fertId === 'double-superphosphate' || fertId === 'ammophos') return 'phosphorus';
  if (fertId === 'potassium-sulfate' || fertId === 'potassium-chloride' || fertId === 'potassium-nitrate') return 'potassium';
  if (fertId === 'calcium-nitrate' || fertId === 'magnesium-sulfate' || fertId === 'gypsum') return 'calcium_magnesium';
  return 'other';
}

function formatCatalogComposition(item: FertilizerCatalogItem | undefined): string {
  if (!item) return '';
  const { n, p2o5, k2o, cao, mgo, s } = item.composition;
  const parts: string[] = [];
  if (n > 0) parts.push(`N ${n}%`);
  if (p2o5 > 0) parts.push(`P₂O₅ ${p2o5}%`);
  if (k2o > 0) parts.push(`K₂O ${k2o}%`);
  if (cao > 0) parts.push(`CaO ${cao}%`);
  if (mgo > 0) parts.push(`MgO ${mgo}%`);
  if (s > 0) parts.push(`S ${s}%`);
  return parts.join(' · ');
}

function parseAnchorDate(sowingDate?: string, fallbackTimestamp?: string): Date {
  if (sowingDate) {
    const parsed = new Date(`${sowingDate}T00:00:00`);
    if (!Number.isNaN(parsed.getTime())) return parsed;
  }
  if (fallbackTimestamp) {
    const parsed = new Date(fallbackTimestamp);
    if (!Number.isNaN(parsed.getTime())) {
      return new Date(parsed.getFullYear(), parsed.getMonth(), parsed.getDate());
    }
  }
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate());
}

function addDays(base: Date, days: number): Date {
  const next = new Date(base.getFullYear(), base.getMonth(), base.getDate());
  next.setDate(next.getDate() + days);
  return next;
}

function toMonthKey(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

function formatMonthLabel(monthKey: string, loc: 'uk' | 'en' | 'es'): string {
  const [yStr, mStr] = monthKey.split('-');
  const y = Number(yStr);
  const mIdx = Math.max(0, Math.min(11, Number(mStr) - 1));
  const shortYear = String(y).slice(-2);
  if (loc === 'uk') return `${UK_SHORT_MONTHS[mIdx]} ${shortYear} р.`;
  if (loc === 'es') return `${ES_SHORT_MONTHS[mIdx]} '${shortYear}`;
  return `${EN_SHORT_MONTHS[mIdx]} '${shortYear}`;
}

export function formatDateDdMmYyyy(d: Date): string {
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const yyyy = d.getFullYear();
  return `${dd}.${mm}.${yyyy}`;
}

export function formatKgValue(val: number, loc: 'uk' | 'en' | 'es'): string {
  const locale = loc === 'uk' ? 'uk-UA' : loc === 'es' ? 'es-ES' : 'en-US';
  const rounded = Math.round(val * 10) / 10;
  return `${rounded.toLocaleString(locale, {
    minimumFractionDigits: rounded % 1 === 0 ? 0 : 1,
    maximumFractionDigits: 1,
  })} ${loc === 'uk' ? 'кг' : 'kg'}`;
}

export function formatMoneyValue(
  val: number,
  currency: CurrencyCode,
  loc: 'uk' | 'en' | 'es'
): string {
  const locale = loc === 'uk' ? 'uk-UA' : loc === 'es' ? 'es-ES' : 'en-US';
  const sym = CURRENCY_SYMBOLS[currency] || currency;
  const formatted = val.toLocaleString(locale, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return currency === 'UAH' ? `${formatted} ${sym}` : `${sym}${formatted}`;
}

export function formatCurrencyMapSummary(
  map: Partial<Record<CurrencyCode, number>>,
  loc: 'uk' | 'en' | 'es'
): string {
  const entries = (Object.entries(map) as [CurrencyCode, number][]).filter(
    ([, amount]) => amount > 0.001
  );
  if (entries.length === 0) return '—';
  return entries
    .map(([curr, amount]) => `~ ${formatMoneyValue(amount, curr, loc)}`)
    .join(' + ');
}

export function buildConsolidatedReport(
  reports: SavedReport[],
  lang: Language,
  options?: {
    deductStock?: boolean;
    priceOverrides?: Record<string, PriceOverrideEntry>;
    farmId?: string;
    farmName?: string;
  }
): ConsolidatedReportDocument {
  const loc: 'uk' | 'en' | 'es' = lang === 'uk' ? 'uk' : lang === 'es' ? 'es' : 'en';
  const deductStock = options?.deductStock ?? true;
  const priceOverrides = options?.priceOverrides || {};
  const farmId = options?.farmId || DEFAULT_FARM_ID;

  const catalog = loadCatalogFromStorage();
  const stockItems: FertilizerStockItem[] = loadFarmStock(farmId);
  const priceItems = loadFromDbStorage<FertilizerPriceItem[]>(
    DB_STORAGE_KEYS.PRICES,
    INITIAL_PRICE_ITEMS
  );

  const catalogById = new Map<string, FertilizerCatalogItem>();
  const catalogNameById = new Map<string, string>();
  catalog.forEach((c) => {
    catalogById.set(c.id, c);
    catalogNameById.set(c.id, c.name);
  });

  // Build stock index
  const stockByFertId = new Map<string, number>();
  const stockByNormName = new Map<string, number>();
  stockItems.forEach((s) => {
    stockByFertId.set(s.fertilizerId, (stockByFertId.get(s.fertilizerId) || 0) + s.quantityKg);
    const fertName =
      catalogById.get(s.fertilizerId)?.name ||
      (s.fertilizerId.startsWith('custom:') ? s.fertilizerId.slice(7) : '');
    if (fertName) {
      const k = normalizeFertKey(fertName);
      stockByNormName.set(k, (stockByNormName.get(k) || 0) + s.quantityKg);
    }
  });

  // Build price index (prefer UAH & lowest real price per ton)
  const pickBetterPrice = (
    existing: FertilizerPriceItem | undefined,
    next: FertilizerPriceItem
  ) => {
    if (!existing) return next;
    if (existing.currency !== 'UAH' && next.currency === 'UAH') return next;
    if (
      existing.currency === next.currency &&
      next.currentPricePerTon < existing.currentPricePerTon
    ) {
      return next;
    }
    return existing;
  };
  const priceByFertId = new Map<string, FertilizerPriceItem>();
  const priceByNormName = new Map<string, FertilizerPriceItem>();
  priceItems.forEach((p) => {
    priceByFertId.set(p.fertilizerId, pickBetterPrice(priceByFertId.get(p.fertilizerId), p));
    const fertName =
      catalogById.get(p.fertilizerId)?.name ||
      (p.fertilizerId.startsWith('custom:') ? p.fertilizerId.slice(7) : '');
    if (fertName) {
      const k = normalizeFertKey(fertName);
      priceByNormName.set(k, pickBetterPrice(priceByNormName.get(k), p));
    }
  });

  const resolveItemPrice = (
    groupKey: string,
    fertilizerId: string | null,
    displayName: string
  ): {
    pricePerTon: number | null;
    currency: CurrencyCode;
    supplier: string;
    packagingInfo: string;
    hasManualOverride: boolean;
  } => {
    const custom = priceOverrides[groupKey];
    if (custom && custom.pricePerTon !== null && custom.pricePerTon > 0) {
      return {
        pricePerTon: custom.pricePerTon,
        currency: custom.currency,
        supplier: loc === 'uk' ? 'Вказано вручну' : loc === 'es' ? 'Manual' : 'Manual entry',
        packagingInfo: '',
        hasManualOverride: true,
      };
    }

    const customKey = `custom:${displayName.trim()}`;
    const normName = normalizeFertKey(displayName);
    const dbPrice =
      (fertilizerId ? priceByFertId.get(fertilizerId) : undefined) ??
      priceByFertId.get(customKey) ??
      priceByNormName.get(normName) ??
      null;

    if (dbPrice && dbPrice.currentPricePerTon > 0) {
      return {
        pricePerTon: dbPrice.currentPricePerTon,
        currency: dbPrice.currency,
        supplier: dbPrice.supplier || '',
        packagingInfo: dbPrice.packagingInfo || '',
        hasManualOverride: false,
      };
    }
    return {
      pricePerTon: null,
      currency: custom?.currency || 'UAH',
      supplier: '',
      packagingInfo: '',
      hasManualOverride: false,
    };
  };

  const resolveStockKg = (fertilizerId: string | null, displayName: string): number => {
    const customKey = `custom:${displayName.trim()}`;
    const normName = normalizeFertKey(displayName);
    return (
      (fertilizerId ? stockByFertId.get(fertilizerId) : undefined) ??
      stockByFertId.get(customKey) ??
      stockByNormName.get(normName) ??
      0
    );
  };

  interface Accumulator {
    groupKey: string;
    fertilizerId: string | null;
    name: string;
    compositionLabel: string;
    manufacturer: string;
    categoryKey: ConsolidatedCategoryKey;
    totalNeedKg: number;
    stagesSet: Set<string>;
  }

  const accMap = new Map<string, Accumulator>();
  const monthlyDemandByFert = new Map<string, Record<string, number>>();
  const allMonthKeys = new Set<string>();
  const deliveryEvents: DeliveryApplicationEvent[] = [];
  const objects: ConsolidatedObjectRow[] = [];
  const detailedPrograms: DetailedFieldProgram[] = [];

  const addMonthlyDemand = (groupKey: string, applicationDateObj: Date, kg: number) => {
    if (kg <= 0.001) return;
    // Delivery deadline is 30 days before field application
    const deliveryDateObj = getDeliveryDateFromApplication(
      applicationDateObj,
      DELIVERY_LEAD_TIME_DAYS
    );
    const mk = toMonthKey(deliveryDateObj);
    allMonthKeys.add(mk);
    const row = monthlyDemandByFert.get(groupKey) || {};
    row[mk] = (row[mk] || 0) + kg;
    monthlyDemandByFert.set(groupKey, row);
  };

  reports.forEach((rep, idx) => {
    const sys = savedReportToAnalysisSystem(rep, lang);
    const breakdown = extractSystemBreakdown(sys, catalogNameById, lang, loc);
    const areaHa = Math.max(0.01, parseFloat(rep.formData.fieldArea || '1') || 1);
    const cultureName = getCultureDisplayName(rep.formData.culture, lang);
    const fieldName =
      rep.formData.fieldName?.trim() ||
      (loc === 'uk' ? `Поле ${idx + 1}` : loc === 'es' ? `Campo ${idx + 1}` : `Field ${idx + 1}`);
    const anchorDate = parseAnchorDate(rep.formData.sowingDate, rep.timestamp);
    const sowingDateLabel = rep.formData.sowingDate
      ? formatDateDdMmYyyy(anchorDate)
      : '—';

    const fieldDemandCostByCurrency: Partial<Record<CurrencyCode, number>> = {};

    const registerEntry = (
      fertilizerId: string | null,
      fallbackName: string,
      stage: 'basic' | 'amendment' | 'starter' | 'fertigation',
      stageLabel: string,
      rateKgPerHa: number,
      note?: string
    ): {
      groupKey: string;
      displayName: string;
      compositionLabel: string;
      manufacturer: string;
      totalKg: number;
    } => {
      const catItem = fertilizerId ? catalogById.get(fertilizerId) : undefined;
      const displayName = catItem?.name || fallbackName;
      const groupKey = fertilizerId || `name:${normalizeFertKey(displayName)}`;
      const totalKg = Math.round(rateKgPerHa * areaHa * 10) / 10;
      const compositionLabel = formatCatalogComposition(catItem) || note || '';
      const manufacturer = catItem?.manufacturer || '';
      const categoryKey = inferCategoryFromEntry(fertilizerId, stage, catItem);

      const existing = accMap.get(groupKey);
      if (!existing) {
        accMap.set(groupKey, {
          groupKey,
          fertilizerId,
          name: displayName,
          compositionLabel,
          manufacturer,
          categoryKey,
          totalNeedKg: totalKg,
          stagesSet: new Set([stageLabel]),
        });
      } else {
        existing.totalNeedKg += totalKg;
        existing.stagesSet.add(stageLabel);
      }

      const resolvedPrice = resolveItemPrice(groupKey, fertilizerId, displayName);
      if (resolvedPrice.pricePerTon !== null) {
        const lineCost = (totalKg / 1000) * resolvedPrice.pricePerTon;
        fieldDemandCostByCurrency[resolvedPrice.currency] =
          (fieldDemandCostByCurrency[resolvedPrice.currency] || 0) + lineCost;
      }

      return { groupKey, displayName, compositionLabel, manufacturer, totalKg };
    };

    const stages: DetailedProgramStageGroup[] = [];

    const makeStageRow = (
      stageNo: string,
      dateObj: Date,
      entriesList: typeof breakdown.entries
    ) => {
      const fertilizers: DetailedProgramFertilizerRow[] = entriesList.map((e) => {
        const reg = registerEntry(
          e.fertilizerId,
          e.fallbackName,
          e.stage,
          e.stageLabel,
          e.rateKgPerHa,
          e.note
        );
        addMonthlyDemand(reg.groupKey, dateObj, reg.totalKg);
        const priceInfo = resolveItemPrice(reg.groupKey, e.fertilizerId, reg.displayName);
        const catItem = e.fertilizerId ? catalogById.get(e.fertilizerId) : undefined;
        deliveryEvents.push({
          groupKey: reg.groupKey,
          name: reg.displayName,
          categoryKey: inferCategoryFromEntry(e.fertilizerId, e.stage, catItem),
          applicationDate: dateObj,
          quantityKg: reg.totalKg,
          pricePerTon: priceInfo.pricePerTon,
          currency: priceInfo.currency,
          stockKg: resolveStockKg(e.fertilizerId, reg.displayName),
        });
        return {
          name: reg.displayName,
          compositionLabel: reg.compositionLabel,
          manufacturer: reg.manufacturer,
          rateKgPerHa: Math.round(e.rateKgPerHa * 10) / 10,
          totalKg: reg.totalKg,
          cost:
            priceInfo.pricePerTon !== null
              ? (reg.totalKg / 1000) * priceInfo.pricePerTon
              : null,
          currency: priceInfo.currency,
        };
      });
      if (fertilizers.length > 0) {
        stages.push({
          stageNo,
          dateLabel: formatDateDdMmYyyy(dateObj),
          fertilizers,
        });
      }
    };

    // 1. Amendment (-14 days)
    const amendEntries = breakdown.entries.filter((e) => e.stage === 'amendment');
    if (amendEntries.length > 0) {
      makeStageRow(
        loc === 'uk' ? 'Меліорація' : loc === 'es' ? 'Enmienda' : 'Amendment',
        addDays(anchorDate, -14),
        amendEntries
      );
    }

    // 2. Basic (-7 days)
    const basicEntries = breakdown.entries.filter((e) => e.stage === 'basic');
    if (basicEntries.length > 0) {
      makeStageRow(
        loc === 'uk' ? 'Основне внесення' : loc === 'es' ? 'Aplicación fondo' : 'Basic',
        addDays(anchorDate, -7),
        basicEntries
      );
    }

    // 3. Starter (day 0)
    const starterEntries = breakdown.entries.filter((e) => e.stage === 'starter');
    if (starterEntries.length > 0) {
      makeStageRow(
        loc === 'uk' ? 'Стартове внесення' : loc === 'es' ? 'Arranque' : 'Starter',
        anchorDate,
        starterEntries
      );
    }

    // 4. Fertigation weekly OR non-irrigated topdressing
    if (breakdown.weeklyFertigation.length > 0) {
      // Register season totals in accumulator WITHOUT double counting monthly demand
      const fertSeasonEntries = breakdown.entries.filter((e) => e.stage === 'fertigation');
      fertSeasonEntries.forEach((e) => {
        registerEntry(
          e.fertilizerId,
          e.fallbackName,
          e.stage,
          e.stageLabel,
          e.rateKgPerHa,
          e.note
        );
      });

      breakdown.weeklyFertigation.forEach((wf) => {
        const weekDate = addDays(anchorDate, (wf.week - 1) * 7);
        const fertilizers: DetailedProgramFertilizerRow[] = wf.fertilizers.map((f) => {
          const catItem = catalogById.get(f.fertilizerId);
          const displayName = catItem?.name || f.fallbackName;
          const groupKey = f.fertilizerId || `name:${normalizeFertKey(displayName)}`;
          const totalKg = Math.round(f.rateKgPerHa * areaHa * 10) / 10;
          addMonthlyDemand(groupKey, weekDate, totalKg);
          const priceInfo = resolveItemPrice(groupKey, f.fertilizerId, displayName);
          deliveryEvents.push({
            groupKey,
            name: displayName,
            categoryKey: inferCategoryFromEntry(f.fertilizerId, 'fertigation', catItem),
            applicationDate: weekDate,
            quantityKg: totalKg,
            pricePerTon: priceInfo.pricePerTon,
            currency: priceInfo.currency,
            stockKg: resolveStockKg(f.fertilizerId, displayName),
          });
          return {
            name: displayName,
            compositionLabel: formatCatalogComposition(catItem) || f.activeInfo,
            manufacturer: catItem?.manufacturer || '',
            rateKgPerHa: Math.round(f.rateKgPerHa * 10) / 10,
            totalKg,
            cost:
              priceInfo.pricePerTon !== null
                ? (totalKg / 1000) * priceInfo.pricePerTon
                : null,
            currency: priceInfo.currency,
          };
        });
        if (fertilizers.length > 0) {
          stages.push({
            stageNo:
              loc === 'uk'
                ? `Тиждень ${wf.week}`
                : loc === 'es'
                  ? `Semana ${wf.week}`
                  : `Week ${wf.week}`,
            dateLabel: formatDateDdMmYyyy(weekDate),
            fertilizers,
          });
        }
      });
    } else {
      const topdressEntries = breakdown.entries.filter((e) => e.stage === 'fertigation');
      if (topdressEntries.length > 0) {
        makeStageRow(
          loc === 'uk'
            ? 'Азотне підживлення'
            : loc === 'es'
              ? 'Cobertera N'
              : 'N Topdressing',
          addDays(anchorDate, 21),
          topdressEntries
        );
      }
    }

    objects.push({
      reportId: rep.id,
      fieldName,
      cultureKey: rep.formData.culture,
      cultureName,
      plannedYield: rep.formData.plannedYield,
      sowingDate: rep.formData.sowingDate,
      sowingDateLabel,
      areaHa,
      calculationType: rep.calculationType,
      demandCostByCurrency: fieldDemandCostByCurrency,
    });

    detailedPrograms.push({
      reportId: rep.id,
      title: `${cultureName} — ${fieldName} (${areaHa} ${loc === 'uk' ? 'га' : 'ha'})`,
      cultureName,
      fieldName,
      areaHa,
      plannedYield: rep.formData.plannedYield,
      sowingDateLabel,
      stages,
      totalCostByCurrency: fieldDemandCostByCurrency,
    });
  });

  const deliverySchedule = buildMonthlyDeliverySchedule(deliveryEvents, loc, {
    deductStock,
    leadDays: DELIVERY_LEAD_TIME_DAYS,
  });

  // Finalize procurement items with stock, price, cost, and delivery deadlines
  const allProcurementItems: ConsolidatedProcurementItem[] = Array.from(accMap.values())
    .map((acc) => {
      const totalNeedKg = Math.round(acc.totalNeedKg * 10) / 10;
      const stockKg = Math.round(resolveStockKg(acc.fertilizerId, acc.name) * 10) / 10;
      const toBuyKg = deductStock
        ? Math.round(Math.max(0, totalNeedKg - stockKg) * 10) / 10
        : totalNeedKg;
      const priceInfo = resolveItemPrice(acc.groupKey, acc.fertilizerId, acc.name);
      const demandCost =
        priceInfo.pricePerTon !== null
          ? (totalNeedKg / 1000) * priceInfo.pricePerTon
          : null;
      const toBuyCost =
        priceInfo.pricePerTon !== null
          ? (toBuyKg / 1000) * priceInfo.pricePerTon
          : null;
      const delivInfo = deliverySchedule.summaryByFertilizer.get(acc.groupKey);

      return {
        groupKey: acc.groupKey,
        fertilizerId: acc.fertilizerId,
        name: acc.name,
        compositionLabel: acc.compositionLabel,
        manufacturer: acc.manufacturer,
        categoryKey: acc.categoryKey,
        categoryLabel: getCategoryLabel(acc.categoryKey, loc),
        totalNeedKg,
        stockKg,
        toBuyKg,
        pricePerTon: priceInfo.pricePerTon,
        currency: priceInfo.currency,
        supplier: priceInfo.supplier,
        packagingInfo: priceInfo.packagingInfo,
        demandCost,
        toBuyCost,
        stagesUsed: Array.from(acc.stagesSet),
        hasManualOverride: priceInfo.hasManualOverride,
        deliveryDeadlineLabel: delivInfo?.earliestDeliveryLabel || '—',
        deliveryMonthsLabel: delivInfo?.deliveryMonthsLabel || '—',
      };
    })
    .sort((a, b) => {
      const catDiff =
        CATEGORY_ORDER.indexOf(a.categoryKey) - CATEGORY_ORDER.indexOf(b.categoryKey);
      if (catDiff !== 0) return catDiff;
      return a.name.localeCompare(b.name);
    });

  // Group by category
  const procurementGroups: ConsolidatedProcurementGroup[] = CATEGORY_ORDER.map((cat) => {
    const items = allProcurementItems.filter((item) => item.categoryKey === cat);
    return {
      categoryKey: cat,
      categoryLabel: getCategoryLabel(cat, loc),
      items,
    };
  }).filter((g) => g.items.length > 0);

  // Build monthly procurement columns & FIFO stock-deducted rows
  const sortedMonthKeys = Array.from(allMonthKeys).sort();
  const monthlyColumns = sortedMonthKeys.map((key) => ({
    key,
    label: formatMonthLabel(key, loc),
  }));

  const monthlyRows: ConsolidatedMonthlyRow[] = [...allProcurementItems]
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((item) => {
      const rawMonths = monthlyDemandByFert.get(item.groupKey) || {};
      let remainingStock = deductStock ? item.stockKg : 0;
      const monthKg: Record<string, number> = {};
      let rowTotalKg = 0;

      sortedMonthKeys.forEach((mk) => {
        const demand = rawMonths[mk] || 0;
        if (demand <= 0) {
          monthKg[mk] = 0;
          return;
        }
        const covered = Math.min(demand, remainingStock);
        remainingStock = Math.max(0, remainingStock - covered);
        const netToBuy = Math.round(Math.max(0, demand - covered) * 10) / 10;
        monthKg[mk] = netToBuy;
        rowTotalKg += netToBuy;
      });

      return {
        groupKey: item.groupKey,
        name: item.name,
        monthKg,
        rowTotalKg: Math.round(rowTotalKg * 10) / 10,
      };
    })
    .filter((row) => row.rowTotalKg > 0.05);

  // Totals
  const toBuyCostByCurrency: Partial<Record<CurrencyCode, number>> = {};
  const demandCostByCurrency: Partial<Record<CurrencyCode, number>> = {};
  let totalNeedKg = 0;
  let totalStockUsedKg = 0;
  let totalToBuyKg = 0;
  let pricedCount = 0;
  let unpricedCount = 0;

  allProcurementItems.forEach((item) => {
    totalNeedKg += item.totalNeedKg;
    totalToBuyKg += item.toBuyKg;
    totalStockUsedKg += Math.max(0, item.totalNeedKg - item.toBuyKg);
    if (item.pricePerTon !== null) {
      pricedCount += 1;
      if (item.toBuyCost !== null) {
        toBuyCostByCurrency[item.currency] =
          (toBuyCostByCurrency[item.currency] || 0) + item.toBuyCost;
      }
      if (item.demandCost !== null) {
        demandCostByCurrency[item.currency] =
          (demandCostByCurrency[item.currency] || 0) + item.demandCost;
      }
    } else {
      unpricedCount += 1;
    }
  });

  const totalAreaHa =
    Math.round(objects.reduce((sum, o) => sum + o.areaHa, 0) * 100) / 100;

  return {
    generatedAtLabel: formatDateDdMmYyyy(new Date()),
    farmName: options?.farmName,
    objects,
    totalAreaHa,
    procurementGroups,
    allProcurementItems,
    monthlyColumns,
    monthlyRows,
    deliverySchedule,
    detailedPrograms,
    totals: {
      totalNeedKg: Math.round(totalNeedKg * 10) / 10,
      totalStockUsedKg: Math.round(totalStockUsedKg * 10) / 10,
      totalToBuyKg: Math.round(totalToBuyKg * 10) / 10,
      toBuyCostByCurrency,
      demandCostByCurrency,
      pricedCount,
      unpricedCount,
    },
  };
}

export function savePriceOverridesToDatabase(
  overrides: Record<string, PriceOverrideEntry>,
  items: ConsolidatedProcurementItem[],
  loc: 'uk' | 'en' | 'es'
): number {
  const existing = loadFromDbStorage<FertilizerPriceItem[]>(
    DB_STORAGE_KEYS.PRICES,
    INITIAL_PRICE_ITEMS
  );
  const next = [...existing];
  const todayStr = new Date().toISOString().slice(0, 10);
  const nowIso = new Date().toISOString();
  let updatedCount = 0;

  const changedRecords: FertilizerPriceItem[] = [];

  items.forEach((item) => {
    const ov = overrides[item.groupKey];
    if (!ov || ov.pricePerTon === null || ov.pricePerTon <= 0) return;

    const fertId = item.fertilizerId || `custom:${item.name.trim()}`;
    const matchIdx = next.findIndex(
      (p) => p.fertilizerId === fertId && p.currency === ov.currency
    );

    if (matchIdx >= 0) {
      const current = next[matchIdx];
      if (current.currentPricePerTon !== ov.pricePerTon) {
        const updatedRecord: FertilizerPriceItem = {
          ...current,
          currentPricePerTon: ov.pricePerTon,
          updatedAt: nowIso,
          sourceType: 'manual',
          history: [
            ...current.history,
            {
              date: todayStr,
              price: ov.pricePerTon,
              supplier: current.supplier,
              sourceType: 'manual',
            },
          ],
        };
        next[matchIdx] = updatedRecord;
        changedRecords.push(updatedRecord);
        updatedCount += 1;
      }
    } else {
      const supplierLabel =
        loc === 'uk'
          ? 'Вказано у зведеному звіті'
          : loc === 'es'
            ? 'Informe consolidado'
            : 'Consolidated report';
      const newRecord: FertilizerPriceItem = {
        id: `price-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        fertilizerId: fertId,
        supplier: supplierLabel,
        currency: ov.currency,
        currentPricePerTon: ov.pricePerTon,
        updatedAt: nowIso,
        sourceType: 'manual',
        history: [
          {
            date: todayStr,
            price: ov.pricePerTon,
            supplier: supplierLabel,
            sourceType: 'manual',
          },
        ],
      };
      next.push(newRecord);
      changedRecords.push(newRecord);
      updatedCount += 1;
    }
  });

  if (updatedCount > 0) {
    saveToDbStorage(DB_STORAGE_KEYS.PRICES, next);
    const uid = auth?.currentUser?.uid;
    if (uid) {
      changedRecords.forEach((rec) => {
        void pushPriceItemToCloud(uid, rec).catch((err) =>
          console.error('Cloud price override sync failed:', err)
        );
      });
    }
  }
  return updatedCount;
}

export function exportConsolidatedXlsx(
  doc: ConsolidatedReportDocument,
  lang: Language
): void {
  if (typeof XLSX === 'undefined') return;
  const loc: 'uk' | 'en' | 'es' = lang === 'uk' ? 'uk' : lang === 'es' ? 'es' : 'en';

  const wb = XLSX.utils.book_new();

  // Sheet 1: Monthly Delivery Schedule (-30 days before application)
  const colMonth = loc === 'uk' ? 'Місяць поставки' : loc === 'es' ? 'Mes de entrega' : 'Delivery Month';
  const colDeadline =
    loc === 'uk'
      ? 'Строк поставки (-30 дн.)'
      : loc === 'es'
        ? 'Plazo entrega (-30 d.)'
        : 'Delivery Deadline (-30d)';
  const colType = loc === 'uk' ? 'Вид добрива' : loc === 'es' ? 'Tipo de fertilizante' : 'Fertilizer Type';
  const colName = t('fertilizerNameHeader', lang);
  const colQtyKg = loc === 'uk' ? 'Кількість (потреба), кг' : 'Quantity (kg)';
  const colQtyT = loc === 'uk' ? 'Кількість, т' : 'Quantity (t)';
  const colToBuyKg = loc === 'uk' ? 'До закупівлі, кг' : 'To Buy (kg)';
  const colPrice = t('consolidatedPricePerTonCol', lang);
  const colCurr = loc === 'uk' ? 'Валюта' : 'Currency';
  const colEstCost = loc === 'uk' ? 'Орієнтовна вартість (потреба)' : 'Estimated Cost (Total)';
  const colToBuyCost = loc === 'uk' ? 'Орієнтовна вартість (до закупівлі)' : 'Estimated Cost (To Buy)';
  const colAppDate = loc === 'uk' ? 'Планова дата внесення' : 'Planned Application Date';

  const deliveryRows: Record<string, string | number>[] = [];
  doc.deliverySchedule.months.forEach((mGroup) => {
    mGroup.items.forEach((item) => {
      deliveryRows.push({
        [colMonth]: mGroup.monthLabel,
        [colDeadline]: item.deliveryDeadlineLabel,
        [colType]: item.categoryLabel,
        [colName]: item.name,
        [colQtyKg]: item.quantityKg,
        [colQtyT]: item.quantityTons,
        [colToBuyKg]: item.toBuyKg,
        [colPrice]: item.pricePerTon !== null ? item.pricePerTon : '',
        [colCurr]: item.currency,
        [colEstCost]: item.estimatedCost !== null ? Math.round(item.estimatedCost * 100) / 100 : '',
        [colToBuyCost]:
          item.toBuyEstimatedCost !== null ? Math.round(item.toBuyEstimatedCost * 100) / 100 : '',
        [colAppDate]: item.applicationPeriodLabel,
      });
    });
    deliveryRows.push({
      [colMonth]:
        loc === 'uk'
          ? `Разом за ${mGroup.monthLabel}`
          : loc === 'es'
            ? `Subtotal ${mGroup.monthLabel}`
            : `Subtotal ${mGroup.monthLabel}`,
      [colDeadline]: '',
      [colType]: '',
      [colName]: '',
      [colQtyKg]: mGroup.totalKg,
      [colQtyT]: mGroup.totalTons,
      [colToBuyKg]: mGroup.toBuyKg,
      [colPrice]: '',
      [colCurr]: '',
      [colEstCost]: formatCurrencyMapSummary(mGroup.costByCurrency, loc),
      [colToBuyCost]: formatCurrencyMapSummary(mGroup.toBuyCostByCurrency, loc),
      [colAppDate]: '',
    });
  });
  if (doc.deliverySchedule.months.length > 0) {
    deliveryRows.push({
      [colMonth]: loc === 'uk' ? 'УСЬОГО ЗА СЕЗОН' : loc === 'es' ? 'TOTAL TEMPORADA' : 'SEASON TOTAL',
      [colDeadline]: '',
      [colType]: '',
      [colName]: '',
      [colQtyKg]: doc.deliverySchedule.grandTotalKg,
      [colQtyT]: Math.round((doc.deliverySchedule.grandTotalKg / 1000) * 1000) / 1000,
      [colToBuyKg]: doc.deliverySchedule.grandTotalToBuyKg,
      [colPrice]: '',
      [colCurr]: '',
      [colEstCost]: formatCurrencyMapSummary(doc.deliverySchedule.grandCostByCurrency, loc),
      [colToBuyCost]: formatCurrencyMapSummary(doc.deliverySchedule.grandToBuyCostByCurrency, loc),
      [colAppDate]: '',
    });
  }
  const wsDelivery = XLSX.utils.json_to_sheet(deliveryRows);
  wsDelivery['!cols'] = [
    { wch: 22 },
    { wch: 24 },
    { wch: 24 },
    { wch: 32 },
    { wch: 18 },
    { wch: 13 },
    { wch: 16 },
    { wch: 15 },
    { wch: 10 },
    { wch: 22 },
    { wch: 24 },
    { wch: 24 },
  ];
  XLSX.utils.book_append_sheet(
    wb,
    wsDelivery,
    loc === 'uk' ? 'Графік поставок (-30 дн.)' : 'Delivery Schedule (-30d)'
  );

  // Sheet 2: Consolidated Procurement & Prices (with delivery deadlines)
  const procRows = doc.allProcurementItems.map((item) => ({
    [loc === 'uk' ? 'Вид добрива' : 'Category']: item.categoryLabel,
    [t('fertilizerNameHeader', lang)]: item.name,
    [loc === 'uk' ? 'Склад / Виробник' : 'Composition / Manufacturer']:
      [item.compositionLabel, item.manufacturer].filter(Boolean).join(' • '),
    [colDeadline]: `${item.deliveryDeadlineLabel} (${item.deliveryMonthsLabel})`,
    [`${t('consolidatedTotalNeedCol', lang)} (kg)`]: item.totalNeedKg,
    [`${t('consolidatedInStockCol', lang)} (kg)`]: item.stockKg,
    [`${t('consolidatedToBuyCol', lang)} (kg)`]: item.toBuyKg,
    [t('consolidatedPricePerTonCol', lang)]:
      item.pricePerTon !== null ? item.pricePerTon : '',
    [loc === 'uk' ? 'Валюта' : 'Currency']: item.currency,
    [t('consolidatedSumCol', lang)]:
      item.toBuyCost !== null ? Math.round(item.toBuyCost * 100) / 100 : '',
    [loc === 'uk' ? 'Орієнтовна вартість потреби' : 'Estimated Demand Cost']:
      item.demandCost !== null ? Math.round(item.demandCost * 100) / 100 : '',
  }));
  procRows.push({
    [loc === 'uk' ? 'Вид добрива' : 'Category']: t('consolidatedTotalRow', lang),
    [t('fertilizerNameHeader', lang)]: '',
    [loc === 'uk' ? 'Склад / Виробник' : 'Composition / Manufacturer']: '',
    [colDeadline]: '',
    [`${t('consolidatedTotalNeedCol', lang)} (kg)`]: doc.totals.totalNeedKg,
    [`${t('consolidatedInStockCol', lang)} (kg)`]: doc.totals.totalStockUsedKg,
    [`${t('consolidatedToBuyCol', lang)} (kg)`]: doc.totals.totalToBuyKg,
    [t('consolidatedPricePerTonCol', lang)]: '' as any,
    [loc === 'uk' ? 'Валюта' : 'Currency']: '',
    [t('consolidatedSumCol', lang)]: formatCurrencyMapSummary(
      doc.totals.toBuyCostByCurrency,
      loc
    ) as any,
    [loc === 'uk' ? 'Орієнтовна вартість потреби' : 'Estimated Demand Cost']:
      formatCurrencyMapSummary(doc.totals.demandCostByCurrency, loc) as any,
  });
  const wsProc = XLSX.utils.json_to_sheet(procRows);
  wsProc['!cols'] = [
    { wch: 28 },
    { wch: 34 },
    { wch: 30 },
    { wch: 28 },
    { wch: 18 },
    { wch: 16 },
    { wch: 18 },
    { wch: 16 },
    { wch: 10 },
    { wch: 18 },
    { wch: 22 },
  ];
  XLSX.utils.book_append_sheet(
    wb,
    wsProc,
    loc === 'uk' ? 'Потреба та вартість' : 'Procurement & Cost'
  );

  // Sheet 3: Monthly Delivery Matrix (-30 days)
  const monthRows = doc.monthlyRows.map((row) => {
    const obj: Record<string, string | number> = {
      [t('fertilizerNameHeader', lang)]: row.name,
    };
    doc.monthlyColumns.forEach((mc) => {
      const v = row.monthKg[mc.key] || 0;
      obj[mc.label] = v > 0 ? v : '';
    });
    obj[`${t('consolidatedTotalRow', lang)} (kg)`] = row.rowTotalKg;
    return obj;
  });
  const wsMonths = XLSX.utils.json_to_sheet(monthRows);
  wsMonths['!cols'] = [
    { wch: 34 },
    ...doc.monthlyColumns.map(() => ({ wch: 14 })),
    { wch: 14 },
  ];
  XLSX.utils.book_append_sheet(
    wb,
    wsMonths,
    loc === 'uk' ? 'Поставки по місяцях' : 'Monthly Deliveries'
  );

  // Sheet 4: Objects & Areas
  const objRows = doc.objects.map((o, idx) => ({
    '№': idx + 1,
    [t('cultureLabel', lang)]: o.cultureName,
    [t('fieldNameLabel', lang)]: o.fieldName,
    [t('plannedYieldLabel', lang)]: `${o.plannedYield} t/ha`,
    [t('sowingDateLabel', lang)]: o.sowingDateLabel,
    [t('fieldAreaLabel', lang)]: o.areaHa,
    [t('consolidatedCostCol', lang)]: formatCurrencyMapSummary(o.demandCostByCurrency, loc),
  }));
  objRows.push({
    '№': '' as any,
    [t('cultureLabel', lang)]: t('consolidatedTotalRow', lang),
    [t('fieldNameLabel', lang)]: '',
    [t('plannedYieldLabel', lang)]: '',
    [t('sowingDateLabel', lang)]: '',
    [t('fieldAreaLabel', lang)]: doc.totalAreaHa,
    [t('consolidatedCostCol', lang)]: formatCurrencyMapSummary(
      doc.totals.demandCostByCurrency,
      loc
    ),
  });
  const wsObjects = XLSX.utils.json_to_sheet(objRows);
  wsObjects['!cols'] = [
    { wch: 6 },
    { wch: 24 },
    { wch: 24 },
    { wch: 18 },
    { wch: 15 },
    { wch: 12 },
    { wch: 24 },
  ];
  XLSX.utils.book_append_sheet(
    wb,
    wsObjects,
    loc === 'uk' ? 'Обʼєкти та площі' : 'Objects & Areas'
  );

  // Sheet 5: Detailed Programs
  const detailRows: Record<string, string | number>[] = [];
  doc.detailedPrograms.forEach((prog) => {
    prog.stages.forEach((st) => {
      st.fertilizers.forEach((f) => {
        detailRows.push({
          [loc === 'uk' ? 'Обʼєкт' : 'Field']: prog.title,
          [t('consolidatedStageCol', lang)]: st.stageNo,
          [t('consolidatedDateCol', lang)]: st.dateLabel,
          [t('consolidatedFertilizersCol', lang)]: f.name,
          [loc === 'uk' ? 'Склад / Виробник' : 'Details']:
            [f.compositionLabel, f.manufacturer].filter(Boolean).join(' • '),
          [`${t('consolidatedRateCol', lang)} (kg/ha)`]: f.rateKgPerHa,
          [`${t('consolidatedFieldQtyCol', lang)} (kg)`]: f.totalKg,
          [t('consolidatedCostCol', lang)]:
            f.cost !== null ? formatMoneyValue(f.cost, f.currency, loc) : '—',
        });
      });
    });
  });
  const wsDetails = XLSX.utils.json_to_sheet(detailRows);
  wsDetails['!cols'] = [
    { wch: 32 },
    { wch: 20 },
    { wch: 14 },
    { wch: 32 },
    { wch: 28 },
    { wch: 14 },
    { wch: 16 },
    { wch: 18 },
  ];
  XLSX.utils.book_append_sheet(
    wb,
    wsDetails,
    loc === 'uk' ? 'Детальні програми' : 'Detailed Programs'
  );

  const fileDate = new Date().toISOString().slice(0, 10);
  XLSX.writeFile(wb, `HarvestConsulting_Zvedenyi_Zvit_${fileDate}.xlsx`);
}
