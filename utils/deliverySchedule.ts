import type { CurrencyCode, FertilizerCategory } from '../types';

/**
 * Standard procurement lead time before fertilizer field application (days).
 */
export const DELIVERY_LEAD_TIME_DAYS = 30;

export const FULL_MONTH_NAMES: Record<'uk' | 'en' | 'es', string[]> = {
  uk: [
    'Січень',
    'Лютий',
    'Березень',
    'Квітень',
    'Травень',
    'Червень',
    'Липень',
    'Серпень',
    'Вересень',
    'Жовтень',
    'Листопад',
    'Грудень',
  ],
  en: [
    'January',
    'February',
    'March',
    'April',
    'May',
    'June',
    'July',
    'August',
    'September',
    'October',
    'November',
    'December',
  ],
  es: [
    'Enero',
    'Febrero',
    'Marzo',
    'Abril',
    'Mayo',
    'Junio',
    'Julio',
    'Agosto',
    'Septiembre',
    'Octubre',
    'Noviembre',
    'Diciembre',
  ],
};

export const SHORT_MONTH_NAMES: Record<'uk' | 'en' | 'es', string[]> = {
  uk: ['Січ.', 'Лют.', 'Бер.', 'Квіт.', 'Трав.', 'Черв.', 'Лип.', 'Серп.', 'Вер.', 'Жовт.', 'Лист.', 'Груд.'],
  en: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
  es: ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'],
};

export function addCalendarDays(base: Date, days: number): Date {
  const next = new Date(base.getFullYear(), base.getMonth(), base.getDate());
  next.setDate(next.getDate() + days);
  return next;
}

export function getDeliveryDateFromApplication(
  applicationDate: Date,
  leadDays: number = DELIVERY_LEAD_TIME_DAYS
): Date {
  return addCalendarDays(applicationDate, -leadDays);
}

export function toDeliveryMonthKey(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

export function formatFullDeliveryMonth(monthKey: string, loc: 'uk' | 'en' | 'es'): string {
  const [yStr, mStr] = monthKey.split('-');
  const y = Number(yStr);
  const mIdx = Math.max(0, Math.min(11, Number(mStr) - 1));
  return `${FULL_MONTH_NAMES[loc][mIdx]} ${y}`;
}

export function formatShortDeliveryMonth(monthKey: string, loc: 'uk' | 'en' | 'es'): string {
  const [yStr, mStr] = monthKey.split('-');
  const y = Number(yStr);
  const mIdx = Math.max(0, Math.min(11, Number(mStr) - 1));
  const shortYear = String(y).slice(-2);
  if (loc === 'uk') return `${SHORT_MONTH_NAMES.uk[mIdx]} ${shortYear} р.`;
  if (loc === 'es') return `${SHORT_MONTH_NAMES.es[mIdx]} '${shortYear}`;
  return `${SHORT_MONTH_NAMES.en[mIdx]} '${shortYear}`;
}

export function formatDdMmYyyy(d: Date): string {
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const yyyy = d.getFullYear();
  return `${dd}.${mm}.${yyyy}`;
}

export function parseApplicationAnchorDate(sowingDate?: string, fallbackTimestamp?: string): Date {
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

export type DeliveryCategoryKey = FertilizerCategory | 'other';

export function getFertilizerTypeLabel(
  cat: DeliveryCategoryKey,
  loc: 'uk' | 'en' | 'es'
): string {
  const map: Record<DeliveryCategoryKey, { uk: string; en: string; es: string }> = {
    complex: {
      uk: 'Комплексні та стартові',
      en: 'Complex & starter',
      es: 'Complejos y arranque',
    },
    nitrogen: {
      uk: 'Азотні',
      en: 'Nitrogen',
      es: 'Nitrogenados',
    },
    phosphorus: {
      uk: 'Фосфорні',
      en: 'Phosphorus',
      es: 'Fosforados',
    },
    potassium: {
      uk: 'Калійні',
      en: 'Potassium',
      es: 'Potásicos',
    },
    calcium_magnesium: {
      uk: 'Кальцієві та магнієві',
      en: 'Calcium & magnesium',
      es: 'Calcio y magnesio',
    },
    water_soluble: {
      uk: 'Водорозчинні',
      en: 'Water-soluble',
      es: 'Hidrosolubles',
    },
    amendment: {
      uk: 'Меліоранти ґрунту',
      en: 'Soil amendments',
      es: 'Enmiendas del suelo',
    },
    other: {
      uk: 'Інші добрива',
      en: 'Other fertilizers',
      es: 'Otros fertilizantes',
    },
  };
  return map[cat]?.[loc] || map.other[loc];
}

export interface DeliveryApplicationEvent {
  groupKey: string;
  name: string;
  categoryKey: DeliveryCategoryKey;
  applicationDate: Date;
  quantityKg: number;
  pricePerTon: number | null;
  currency: CurrencyCode;
  stockKg?: number;
}

export interface MonthlyDeliveryItem {
  groupKey: string;
  name: string;
  categoryKey: DeliveryCategoryKey;
  categoryLabel: string;
  monthKey: string;
  monthLabel: string;
  quantityKg: number;
  quantityTons: number;
  toBuyKg: number;
  toBuyTons: number;
  pricePerTon: number | null;
  currency: CurrencyCode;
  estimatedCost: number | null;
  toBuyEstimatedCost: number | null;
  earliestDeliveryDate: Date;
  latestDeliveryDate: Date;
  deliveryDeadlineLabel: string;
  earliestApplicationDate: Date;
  latestApplicationDate: Date;
  applicationPeriodLabel: string;
}

export interface MonthlyDeliveryGroup {
  monthKey: string;
  monthLabel: string;
  shortMonthLabel: string;
  items: MonthlyDeliveryItem[];
  totalKg: number;
  totalTons: number;
  toBuyKg: number;
  toBuyTons: number;
  costByCurrency: Partial<Record<CurrencyCode, number>>;
  toBuyCostByCurrency: Partial<Record<CurrencyCode, number>>;
}

export interface DeliveryScheduleResult {
  months: MonthlyDeliveryGroup[];
  summaryByFertilizer: Map<
    string,
    {
      earliestDeliveryDate: Date;
      earliestDeliveryLabel: string;
      deliveryMonthsLabel: string;
    }
  >;
  grandTotalKg: number;
  grandTotalToBuyKg: number;
  grandCostByCurrency: Partial<Record<CurrencyCode, number>>;
  grandToBuyCostByCurrency: Partial<Record<CurrencyCode, number>>;
}

const CATEGORY_SORT_ORDER: DeliveryCategoryKey[] = [
  'amendment',
  'complex',
  'phosphorus',
  'potassium',
  'nitrogen',
  'calcium_magnesium',
  'water_soluble',
  'other',
];

/**
 * Groups all fertilizer application events into delivery months, where each delivery
 * deadline is calculated as (applicationDate - 30 days). Optionally applies FIFO stock
 * deduction chronologically across delivery months.
 */
export function buildMonthlyDeliverySchedule(
  events: DeliveryApplicationEvent[],
  loc: 'uk' | 'en' | 'es',
  options?: {
    deductStock?: boolean;
    leadDays?: number;
  }
): DeliveryScheduleResult {
  const leadDays = options?.leadDays ?? DELIVERY_LEAD_TIME_DAYS;
  const deductStock = options?.deductStock ?? false;

  interface BucketAcc {
    groupKey: string;
    name: string;
    categoryKey: DeliveryCategoryKey;
    monthKey: string;
    quantityKg: number;
    pricePerTon: number | null;
    currency: CurrencyCode;
    stockKg: number;
    earliestDeliveryDate: Date;
    latestDeliveryDate: Date;
    earliestApplicationDate: Date;
    latestApplicationDate: Date;
  }

  // Group events by (deliveryMonthKey -> groupKey)
  const monthMap = new Map<string, Map<string, BucketAcc>>();
  const fertDatesMap = new Map<
    string,
    { earliestDelivery: Date; monthKeys: Set<string> }
  >();

  events.forEach((ev) => {
    if (!ev.quantityKg || ev.quantityKg <= 0.001) return;
    const deliveryDate = getDeliveryDateFromApplication(ev.applicationDate, leadDays);
    const monthKey = toDeliveryMonthKey(deliveryDate);

    let fertMap = monthMap.get(monthKey);
    if (!fertMap) {
      fertMap = new Map<string, BucketAcc>();
      monthMap.set(monthKey, fertMap);
    }

    const existing = fertMap.get(ev.groupKey);
    if (!existing) {
      fertMap.set(ev.groupKey, {
        groupKey: ev.groupKey,
        name: ev.name,
        categoryKey: ev.categoryKey,
        monthKey,
        quantityKg: ev.quantityKg,
        pricePerTon: ev.pricePerTon,
        currency: ev.currency,
        stockKg: Math.max(0, ev.stockKg ?? 0),
        earliestDeliveryDate: deliveryDate,
        latestDeliveryDate: deliveryDate,
        earliestApplicationDate: ev.applicationDate,
        latestApplicationDate: ev.applicationDate,
      });
    } else {
      existing.quantityKg += ev.quantityKg;
      if (existing.pricePerTon === null && ev.pricePerTon !== null) {
        existing.pricePerTon = ev.pricePerTon;
        existing.currency = ev.currency;
      }
      if (deliveryDate.getTime() < existing.earliestDeliveryDate.getTime()) {
        existing.earliestDeliveryDate = deliveryDate;
      }
      if (deliveryDate.getTime() > existing.latestDeliveryDate.getTime()) {
        existing.latestDeliveryDate = deliveryDate;
      }
      if (ev.applicationDate.getTime() < existing.earliestApplicationDate.getTime()) {
        existing.earliestApplicationDate = ev.applicationDate;
      }
      if (ev.applicationDate.getTime() > existing.latestApplicationDate.getTime()) {
        existing.latestApplicationDate = ev.applicationDate;
      }
    }

    const fSummary = fertDatesMap.get(ev.groupKey);
    if (!fSummary) {
      fertDatesMap.set(ev.groupKey, {
        earliestDelivery: deliveryDate,
        monthKeys: new Set([monthKey]),
      });
    } else {
      if (deliveryDate.getTime() < fSummary.earliestDelivery.getTime()) {
        fSummary.earliestDelivery = deliveryDate;
      }
      fSummary.monthKeys.add(monthKey);
    }
  });

  const sortedMonthKeys = Array.from(monthMap.keys()).sort();

  // Track remaining stock per fertilizer across months in chronological order (FIFO)
  const remainingStockByFert = new Map<string, number>();
  events.forEach((ev) => {
    if (!remainingStockByFert.has(ev.groupKey)) {
      remainingStockByFert.set(ev.groupKey, Math.max(0, ev.stockKg ?? 0));
    }
  });

  const grandCostByCurrency: Partial<Record<CurrencyCode, number>> = {};
  const grandToBuyCostByCurrency: Partial<Record<CurrencyCode, number>> = {};
  let grandTotalKg = 0;
  let grandTotalToBuyKg = 0;

  const months: MonthlyDeliveryGroup[] = sortedMonthKeys.map((monthKey) => {
    const monthLabel = formatFullDeliveryMonth(monthKey, loc);
    const shortMonthLabel = formatShortDeliveryMonth(monthKey, loc);
    const fertMap = monthMap.get(monthKey)!;

    const sortedAccs = Array.from(fertMap.values()).sort((a, b) => {
      const dateDiff = a.earliestDeliveryDate.getTime() - b.earliestDeliveryDate.getTime();
      if (dateDiff !== 0) return dateDiff;
      const catDiff =
        CATEGORY_SORT_ORDER.indexOf(a.categoryKey) - CATEGORY_SORT_ORDER.indexOf(b.categoryKey);
      if (catDiff !== 0) return catDiff;
      return a.name.localeCompare(b.name, 'uk');
    });

    const costByCurrency: Partial<Record<CurrencyCode, number>> = {};
    const toBuyCostByCurrency: Partial<Record<CurrencyCode, number>> = {};
    let monthTotalKg = 0;
    let monthToBuyKg = 0;

    const items: MonthlyDeliveryItem[] = sortedAccs.map((acc) => {
      const quantityKg = Math.round(acc.quantityKg * 10) / 10;
      const quantityTons = Math.round((quantityKg / 1000) * 1000) / 1000;

      let toBuyKg = quantityKg;
      if (deductStock) {
        const avail = remainingStockByFert.get(acc.groupKey) ?? 0;
        const used = Math.min(quantityKg, avail);
        remainingStockByFert.set(acc.groupKey, Math.max(0, avail - used));
        toBuyKg = Math.round(Math.max(0, quantityKg - used) * 10) / 10;
      }
      const toBuyTons = Math.round((toBuyKg / 1000) * 1000) / 1000;

      const estimatedCost =
        acc.pricePerTon !== null
          ? Math.round((quantityKg / 1000) * acc.pricePerTon * 100) / 100
          : null;
      const toBuyEstimatedCost =
        acc.pricePerTon !== null
          ? Math.round((toBuyKg / 1000) * acc.pricePerTon * 100) / 100
          : null;

      monthTotalKg += quantityKg;
      monthToBuyKg += toBuyKg;

      if (estimatedCost !== null) {
        costByCurrency[acc.currency] = (costByCurrency[acc.currency] || 0) + estimatedCost;
        grandCostByCurrency[acc.currency] =
          (grandCostByCurrency[acc.currency] || 0) + estimatedCost;
      }
      if (toBuyEstimatedCost !== null) {
        toBuyCostByCurrency[acc.currency] =
          (toBuyCostByCurrency[acc.currency] || 0) + toBuyEstimatedCost;
        grandToBuyCostByCurrency[acc.currency] =
          (grandToBuyCostByCurrency[acc.currency] || 0) + toBuyEstimatedCost;
      }

      const dStart = formatDdMmYyyy(acc.earliestDeliveryDate);
      const dEnd = formatDdMmYyyy(acc.latestDeliveryDate);
      const deliveryDeadlineLabel =
        dStart === dEnd
          ? loc === 'uk'
            ? `до ${dStart}`
            : loc === 'es'
              ? `hasta ${dStart}`
              : `by ${dStart}`
          : loc === 'uk'
            ? `до ${dStart} (${dStart}–${dEnd})`
            : loc === 'es'
              ? `hasta ${dStart} (${dStart}–${dEnd})`
              : `by ${dStart} (${dStart}–${dEnd})`;

      const aStart = formatDdMmYyyy(acc.earliestApplicationDate);
      const aEnd = formatDdMmYyyy(acc.latestApplicationDate);
      const applicationPeriodLabel = aStart === aEnd ? aStart : `${aStart} – ${aEnd}`;

      return {
        groupKey: acc.groupKey,
        name: acc.name,
        categoryKey: acc.categoryKey,
        categoryLabel: getFertilizerTypeLabel(acc.categoryKey, loc),
        monthKey,
        monthLabel,
        quantityKg,
        quantityTons,
        toBuyKg,
        toBuyTons,
        pricePerTon: acc.pricePerTon,
        currency: acc.currency,
        estimatedCost,
        toBuyEstimatedCost,
        earliestDeliveryDate: acc.earliestDeliveryDate,
        latestDeliveryDate: acc.latestDeliveryDate,
        deliveryDeadlineLabel,
        earliestApplicationDate: acc.earliestApplicationDate,
        latestApplicationDate: acc.latestApplicationDate,
        applicationPeriodLabel,
      };
    });

    grandTotalKg += monthTotalKg;
    grandTotalToBuyKg += monthToBuyKg;

    return {
      monthKey,
      monthLabel,
      shortMonthLabel,
      items,
      totalKg: Math.round(monthTotalKg * 10) / 10,
      totalTons: Math.round((monthTotalKg / 1000) * 1000) / 1000,
      toBuyKg: Math.round(monthToBuyKg * 10) / 10,
      toBuyTons: Math.round((monthToBuyKg / 1000) * 1000) / 1000,
      costByCurrency,
      toBuyCostByCurrency,
    };
  });

  const summaryByFertilizer = new Map<
    string,
    {
      earliestDeliveryDate: Date;
      earliestDeliveryLabel: string;
      deliveryMonthsLabel: string;
    }
  >();

  fertDatesMap.forEach((val, key) => {
    const sortedMks = Array.from(val.monthKeys).sort();
    const earliestStr = formatDdMmYyyy(val.earliestDelivery);
    summaryByFertilizer.set(key, {
      earliestDeliveryDate: val.earliestDelivery,
      earliestDeliveryLabel:
        loc === 'uk'
          ? `до ${earliestStr}`
          : loc === 'es'
            ? `hasta ${earliestStr}`
            : `by ${earliestStr}`,
      deliveryMonthsLabel: sortedMks
        .map((mk) => formatShortDeliveryMonth(mk, loc))
        .join(', '),
    });
  });

  return {
    months,
    summaryByFertilizer,
    grandTotalKg: Math.round(grandTotalKg * 10) / 10,
    grandTotalToBuyKg: Math.round(grandTotalToBuyKg * 10) / 10,
    grandCostByCurrency,
    grandToBuyCostByCurrency,
  };
}
