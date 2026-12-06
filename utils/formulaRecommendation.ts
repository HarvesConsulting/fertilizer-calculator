import type { FertilizerCatalogItem, FormData } from '../types';
import type { Language } from '../i18n';

export type IndicatorLevel = 'low' | 'medium' | 'optimal' | 'high';

export interface EvaluatedIndicator {
  key: string;
  symbol: string;
  label: string;
  value: number;
  unit: string;
  level: IndicatorLevel;
  optimalRange: string;
  statusLabel: string;
}

export interface MicroAdditiveRecommendation {
  symbol: string;
  label: string;
  targetPct: string;
  reason: string;
}

export interface RecommendedFormulaSpec {
  formula: string;
  composition: {
    n: number;
    p2o5: number;
    k2o: number;
    cao: number;
    mgo: number;
    s: number;
  };
  microAdditives: MicroAdditiveRecommendation[];
  reasons: string[];
  matchedCatalogItem?: FertilizerCatalogItem;
}

export interface FormulaRecommendationResult {
  hasOptionalInputs: boolean;
  hasBaseSaturation: boolean;
  hasMicronutrients: boolean;
  baseSaturation: {
    k?: EvaluatedIndicator;
    ca?: EvaluatedIndicator;
    mg?: EvaluatedIndicator;
    sumPct?: number;
    caMgRatio?: {
      value: number;
      level: IndicatorLevel;
      statusLabel: string;
      optimalRange: string;
    };
  };
  micronutrients: EvaluatedIndicator[];
  basicFormula: RecommendedFormulaSpec;
  starterFormula: RecommendedFormulaSpec;
}

const OPTIONAL_FORM_KEYS: (keyof FormData)[] = [
  'boron',
  'zinc',
  'manganese',
  'copper',
  'iron',
  'sulfur',
  'molybdenum',
  'baseSatK',
  'baseSatCa',
  'baseSatMg',
];

export function hasAnyOptionalSoilInputs(formData: Partial<FormData>): boolean {
  return OPTIONAL_FORM_KEYS.some((key) => {
    const raw = formData[key];
    return typeof raw === 'string' && raw.trim() !== '';
  });
}

function parseOptionalNumber(raw: string | undefined): number | null {
  if (raw === undefined || raw === null) return null;
  const trimmed = String(raw).trim().replace(',', '.');
  if (!trimmed) return null;
  const num = Number(trimmed);
  return Number.isFinite(num) && num >= 0 ? num : null;
}

/**
 * Estimates K, Ca, Mg base saturation (% of CEC) from exchangeable oxide contents (mg/kg) and CEC (meq/100g).
 * Conversion factors:
 * - K2O -> K: * 0.8301; K meq/100g = K(mg/kg) / 391
 * - CaO -> Ca: * 0.7147; Ca meq/100g = Ca(mg/kg) / 200.4
 * - MgO -> Mg: * 0.6030; Mg meq/100g = Mg(mg/kg) / 121.5
 */
export function estimateBaseSaturationFromSoil(
  formData: Partial<FormData>
): { baseSatK: string; baseSatCa: string; baseSatMg: string } | null {
  const cec = parseOptionalNumber(formData.cec);
  if (!cec || cec <= 0) return null;

  const k2o = parseOptionalNumber(formData.potassium) ?? 0;
  const cao = parseOptionalNumber(formData.calcium) ?? 0;
  const mgo = parseOptionalNumber(formData.magnesium) ?? 0;

  const kMeq = (k2o * 0.8301) / 391;
  const caMeq = (cao * 0.7147) / 200.4;
  const mgMeq = (mgo * 0.603) / 121.5;

  const round1 = (val: number) => Math.min(100, Math.max(0, Math.round(val * 10) / 10)).toFixed(1);

  return {
    baseSatK: round1((kMeq / cec) * 100),
    baseSatCa: round1((caMeq / cec) * 100),
    baseSatMg: round1((mgMeq / cec) * 100),
  };
}

function getLevelLabel(level: IndicatorLevel, lang: Language): string {
  const loc = lang === 'uk' ? 'uk' : lang === 'es' ? 'es' : 'en';
  const labels: Record<'uk' | 'en' | 'es', Record<IndicatorLevel, string>> = {
    uk: {
      low: 'Дефіцит',
      medium: 'Помірно низький',
      optimal: 'Оптимум',
      high: 'Підвищений',
    },
    en: {
      low: 'Deficient',
      medium: 'Moderate',
      optimal: 'Optimal',
      high: 'High',
    },
    es: {
      low: 'Déficit',
      medium: 'Moderado',
      optimal: 'Óptimo',
      high: 'Alto',
    },
  };
  return labels[loc][level];
}

function evaluateRange(
  val: number,
  lowMax: number,
  optMin: number,
  optMax: number
): IndicatorLevel {
  if (val < lowMax) return 'low';
  if (val < optMin) return 'medium';
  if (val <= optMax) return 'optimal';
  return 'high';
}

function evaluateMicronutrient(val: number, lowMax: number, optMin: number): IndicatorLevel {
  if (val < lowMax) return 'low';
  if (val < optMin) return 'medium';
  return 'optimal';
}

function formatFormulaText(
  comp: RecommendedFormulaSpec['composition'],
  micros: MicroAdditiveRecommendation[]
): string {
  const base = `NPK ${comp.n}-${comp.p2o5}-${comp.k2o}`;
  const secondary: string[] = [];
  if (comp.cao > 0) secondary.push(`${comp.cao} CaO`);
  if (comp.mgo > 0) secondary.push(`${comp.mgo} MgO`);
  if (comp.s > 0) secondary.push(`${comp.s} S`);
  const microPart = micros.length > 0 ? ` + ME (${micros.map((m) => m.symbol).join(', ')})` : '';
  return secondary.length > 0 ? `${base} + ${secondary.join(' + ')}${microPart}` : `${base}${microPart}`;
}

function findBestCatalogMatch(
  target: RecommendedFormulaSpec['composition'],
  catalog: FertilizerCatalogItem[],
  requireMicroHint: boolean
): FertilizerCatalogItem | undefined {
  const candidates = catalog.filter(
    (item) =>
      item.category === 'complex' &&
      item.id !== 'chicken-manure' &&
      (item.composition.n > 0 || item.composition.p2o5 > 0 || item.composition.k2o > 0)
  );
  if (candidates.length === 0) return undefined;

  let bestItem: FertilizerCatalogItem | undefined;
  let bestScore = Infinity;

  candidates.forEach((item) => {
    const c = item.composition;
    const diff =
      Math.abs(c.n - target.n) * 1.1 +
      Math.abs(c.p2o5 - target.p2o5) * 1.2 +
      Math.abs(c.k2o - target.k2o) * 1.2 +
      Math.abs(c.cao - target.cao) * 0.9 +
      Math.abs(c.mgo - target.mgo) * 1.3 +
      Math.abs(c.s - target.s) * 0.4;
    const microPenalty =
      requireMicroHint && !/мікро|me|b,\s*cu/i.test(`${item.solubility || ''} ${item.notes || ''}`)
        ? 4
        : 0;
    const total = diff + microPenalty;
    if (total < bestScore) {
      bestScore = total;
      bestItem = item;
    }
  });

  return bestScore <= 22 ? bestItem : undefined;
}

export function recommendBasicAndStarterFormulas(
  formData: Partial<FormData>,
  catalog: FertilizerCatalogItem[],
  lang: Language
): FormulaRecommendationResult {
  const loc = lang === 'uk' ? 'uk' : lang === 'es' ? 'es' : 'en';

  const phVal = parseOptionalNumber(formData.ph) ?? 7.0;
  const pSoil = parseOptionalNumber(formData.phosphorus) ?? 50;
  const kSoil = parseOptionalNumber(formData.potassium) ?? 100;

  const satK = parseOptionalNumber(formData.baseSatK);
  const satCa = parseOptionalNumber(formData.baseSatCa);
  const satMg = parseOptionalNumber(formData.baseSatMg);

  const sVal = parseOptionalNumber(formData.sulfur);
  const bVal = parseOptionalNumber(formData.boron);
  const znVal = parseOptionalNumber(formData.zinc);
  const mnVal = parseOptionalNumber(formData.manganese);
  const cuVal = parseOptionalNumber(formData.copper);
  const feVal = parseOptionalNumber(formData.iron);
  const moVal = parseOptionalNumber(formData.molybdenum);

  const kInd: EvaluatedIndicator | undefined =
    satK !== null
      ? (() => {
          const level = evaluateRange(satK, 2.5, 3.0, 5.0);
          return {
            key: 'baseSatK',
            symbol: 'K',
            label: loc === 'uk' ? 'Насиченість K' : loc === 'es' ? 'Saturación K' : 'K saturation',
            value: satK,
            unit: '%',
            level,
            optimalRange: '3.0–5.0%',
            statusLabel: getLevelLabel(level, lang),
          };
        })()
      : undefined;

  const caInd: EvaluatedIndicator | undefined =
    satCa !== null
      ? (() => {
          const level = evaluateRange(satCa, 58, 65, 75);
          return {
            key: 'baseSatCa',
            symbol: 'Ca',
            label: loc === 'uk' ? 'Насиченість Ca' : loc === 'es' ? 'Saturación Ca' : 'Ca saturation',
            value: satCa,
            unit: '%',
            level,
            optimalRange: '65–75%',
            statusLabel: getLevelLabel(level, lang),
          };
        })()
      : undefined;

  const mgInd: EvaluatedIndicator | undefined =
    satMg !== null
      ? (() => {
          const level = evaluateRange(satMg, 8, 10, 15);
          return {
            key: 'baseSatMg',
            symbol: 'Mg',
            label: loc === 'uk' ? 'Насиченість Mg' : loc === 'es' ? 'Saturación Mg' : 'Mg saturation',
            value: satMg,
            unit: '%',
            level,
            optimalRange: '10–15%',
            statusLabel: getLevelLabel(level, lang),
          };
        })()
      : undefined;

  const sumPct =
    satK !== null && satCa !== null && satMg !== null
      ? Number((satK + satCa + satMg).toFixed(1))
      : undefined;

  const caMgRatio =
    satCa !== null && satMg !== null && satMg > 0
      ? (() => {
          const ratio = Number((satCa / satMg).toFixed(1));
          const level: IndicatorLevel =
            ratio < 4.0 ? 'low' : ratio <= 8.0 ? 'optimal' : 'high';
          const statusLabel =
            ratio < 4.0
              ? loc === 'uk'
                ? 'Надлишок Mg / мало Ca'
                : loc === 'es'
                ? 'Exceso Mg / bajo Ca'
                : 'Low Ca : Mg'
              : ratio <= 8.0
              ? getLevelLabel('optimal', lang)
              : loc === 'uk'
              ? 'Надлишок Ca / антагонізм Mg'
              : loc === 'es'
              ? 'Exceso Ca / antagonismo Mg'
              : 'High Ca : Mg risk';
          return {
            value: ratio,
            level,
            statusLabel,
            optimalRange: '5.0–7.5 : 1',
          };
        })()
      : undefined;

  const micronutrients: EvaluatedIndicator[] = [];
  const pushMicro = (
    key: string,
    symbol: string,
    labelUk: string,
    labelEn: string,
    labelEs: string,
    val: number | null,
    lowMax: number,
    optMin: number,
    optimalRange: string
  ) => {
    if (val === null) return;
    const level = evaluateMicronutrient(val, lowMax, optMin);
    micronutrients.push({
      key,
      symbol,
      label: loc === 'uk' ? labelUk : loc === 'es' ? labelEs : labelEn,
      value: val,
      unit: 'mg/kg',
      level,
      optimalRange,
      statusLabel: getLevelLabel(level, lang),
    });
  };

  pushMicro('sulfur', 'S', 'Сірка (S)', 'Sulfur (S)', 'Azufre (S)', sVal, 6, 12, '> 12 mg/kg');
  pushMicro('boron', 'B', 'Бор (B)', 'Boron (B)', 'Boro (B)', bVal, 0.35, 0.7, '0.7–1.5 mg/kg');
  pushMicro('zinc', 'Zn', 'Цинк (Zn)', 'Zinc (Zn)', 'Zinc (Zn)', znVal, 1.0, 2.5, '2.5–5.0 mg/kg');
  pushMicro('manganese', 'Mn', 'Марганець (Mn)', 'Manganese (Mn)', 'Manganeso (Mn)', mnVal, 5.0, 15.0, '> 15 mg/kg');
  pushMicro('copper', 'Cu', 'Мідь (Cu)', 'Copper (Cu)', 'Cobre (Cu)', cuVal, 0.3, 1.0, '> 1.0 mg/kg');
  pushMicro('iron', 'Fe', 'Залізо (Fe)', 'Iron (Fe)', 'Hierro (Fe)', feVal, 5.0, 15.0, '> 15 mg/kg');
  pushMicro('molybdenum', 'Mo', 'Молібден (Mo)', 'Molybdenum (Mo)', 'Molibdeno (Mo)', moVal, 0.1, 0.25, '> 0.25 mg/kg');

  const isKLow = satK !== null ? satK < 3.0 : kSoil < 120;
  const isKVeryLow = satK !== null ? satK < 2.3 : kSoil < 70;
  const isKHigh = satK !== null ? satK > 5.5 : kSoil > 230;
  const isPLow = pSoil <= 25;
  const isPVeryLow = pSoil <= 15;

  const isCaLow = satCa !== null ? satCa < 65 : phVal <= 6.2;
  const isMgLow =
    satMg !== null ? satMg < 10 || (caMgRatio ? caMgRatio.value > 8.5 : false) : false;
  const isSLow = sVal !== null ? sVal < 12 : false;

  // --- Micronutrient recommendations for Basic & Starter ---
  const basicMicros: MicroAdditiveRecommendation[] = [];
  const starterMicros: MicroAdditiveRecommendation[] = [];

  if (bVal !== null && bVal < 0.7) {
    const isCrit = bVal < 0.35;
    basicMicros.push({
      symbol: 'B',
      label: loc === 'uk' ? 'Бор (B)' : loc === 'es' ? 'Boro (B)' : 'Boron (B)',
      targetPct: isCrit ? '0.25%' : '0.1%',
      reason:
        loc === 'uk'
          ? `Вміст B ${bVal} мг/кг (< 0.7) — потрібен бор для формування кореневої системи та завʼязі.`
          : `Soil B ${bVal} mg/kg (< 0.7) — add boron for root development and fruit set.`,
    });
    starterMicros.push({
      symbol: 'B',
      label: loc === 'uk' ? 'Бор (B)' : loc === 'es' ? 'Boro (B)' : 'Boron (B)',
      targetPct: isCrit ? '0.15%' : '0.05%',
      reason:
        loc === 'uk'
          ? `Дефіцит бору (${bVal} мг/кг) — підтримання росту точок росту на старті.`
          : `Low B (${bVal} mg/kg) — supports early meristem growth.`,
    });
  }

  if (znVal !== null && znVal < 2.5) {
    const isCrit = znVal < 1.0;
    basicMicros.push({
      symbol: 'Zn',
      label: loc === 'uk' ? 'Цинк (Zn)' : loc === 'es' ? 'Zinc (Zn)' : 'Zinc (Zn)',
      targetPct: isCrit ? '0.3%' : '0.15%',
      reason:
        loc === 'uk'
          ? `Вміст Zn ${znVal} мг/кг${phVal > 7.2 ? ' при лужному pH' : ''} — посилює стартове засвоєння фосфору.`
          : `Soil Zn ${znVal} mg/kg — improves early phosphorus uptake and auxin synthesis.`,
    });
    starterMicros.push({
      symbol: 'Zn',
      label: loc === 'uk' ? 'Цинк (Zn)' : loc === 'es' ? 'Zinc (Zn)' : 'Zinc (Zn)',
      targetPct: isCrit ? '0.4%' : '0.2%',
      reason:
        loc === 'uk'
          ? `Низький цинк (${znVal} мг/кг) — критичний елемент для холодного весняного ґрунту.`
          : `Low Zn (${znVal} mg/kg) — essential in cool spring soils.`,
    });
  }

  if (mnVal !== null && mnVal < 15) {
    const isCrit = mnVal < 5.0;
    if (isCrit) {
      basicMicros.push({
        symbol: 'Mn',
        label: loc === 'uk' ? 'Марганець (Mn)' : loc === 'es' ? 'Manganeso (Mn)' : 'Manganese (Mn)',
        targetPct: '0.2%',
        reason:
          loc === 'uk'
            ? `Дефіцит Mn (${mnVal} мг/кг) — активує ферменти фотосинтезу та засвоєння азоту.`
            : `Deficient Mn (${mnVal} mg/kg) — needed for chlorophyll and N assimilation.`,
      });
    }
    starterMicros.push({
      symbol: 'Mn',
      label: loc === 'uk' ? 'Марганець (Mn)' : loc === 'es' ? 'Manganeso (Mn)' : 'Manganese (Mn)',
      targetPct: isCrit ? '0.25%' : '0.1%',
      reason:
        loc === 'uk'
          ? `Рівень Mn ${mnVal} мг/кг${phVal > 7.2 ? ' (знижена рухомість при pH > 7.2)' : ''} — бажаний у складі старту.`
          : `Soil Mn ${mnVal} mg/kg — beneficial in starter blend.`,
    });
  }

  if (cuVal !== null && cuVal < 1.0) {
    const isCrit = cuVal < 0.3;
    if (isCrit) {
      basicMicros.push({
        symbol: 'Cu',
        label: loc === 'uk' ? 'Мідь (Cu)' : loc === 'es' ? 'Cobre (Cu)' : 'Copper (Cu)',
        targetPct: '0.1%',
        reason:
          loc === 'uk'
            ? `Низький вміст Cu (${cuVal} мг/кг) — підвищує стійкість до хвороб та регулює водний обмін.`
            : `Low Cu (${cuVal} mg/kg) — strengthens cell walls and disease resistance.`,
      });
    }
    starterMicros.push({
      symbol: 'Cu',
      label: loc === 'uk' ? 'Мідь (Cu)' : loc === 'es' ? 'Cobre (Cu)' : 'Copper (Cu)',
      targetPct: isCrit ? '0.1%' : '0.05%',
      reason:
        loc === 'uk'
          ? `Вміст Cu ${cuVal} мг/кг (< 1.0) — профілактика дефіциту міді на ранніх фазах.`
          : `Soil Cu ${cuVal} mg/kg — prevents early Cu deficiency.`,
    });
  }

  if (feVal !== null && feVal < 15 && (feVal < 5 || phVal >= 7.0)) {
    starterMicros.push({
      symbol: 'Fe',
      label: loc === 'uk' ? 'Залізо (Fe)' : loc === 'es' ? 'Hierro (Fe)' : 'Iron (Fe)',
      targetPct: feVal < 5 ? '0.2%' : '0.1%',
      reason:
        loc === 'uk'
          ? `Вміст Fe ${feVal} мг/кг${phVal >= 7.2 ? ' + високий pH блокує залізо' : ''} — профілактика хлорозу.`
          : `Low available Fe (${feVal} mg/kg) — prevents early iron chlorosis.`,
    });
  }

  if (moVal !== null && moVal < 0.25 && (moVal < 0.1 || phVal < 6.2)) {
    starterMicros.push({
      symbol: 'Mo',
      label: loc === 'uk' ? 'Молібден (Mo)' : loc === 'es' ? 'Molibdeno (Mo)' : 'Molybdenum (Mo)',
      targetPct: '0.02%',
      reason:
        loc === 'uk'
          ? `Низький Mo (${moVal} мг/кг)${phVal < 6.2 ? ' на кислому ґрунті' : ''} — необхідний для відновлення нітратів.`
          : `Low Mo (${moVal} mg/kg) — required for nitrate reductase activity.`,
    });
  }

  // --- 1. Determine Basic (Autumn) Complex Formula ---
  let bN = 9;
  let bP = 25;
  let bK = 25;
  const basicReasons: string[] = [];

  if (isKLow && isPLow) {
    if (isKVeryLow && !isPVeryLow) {
      bN = 8;
      bP = 20;
      bK = 30;
      basicReasons.push(
        loc === 'uk'
          ? 'Виражений дефіцит калію за насиченістю основами + помірний фосфор: формула з акцентом на K₂O та P₂O₅ (8-20-30).'
          : 'Low K base saturation with moderate P: high-K, high-P autumn formula (8-20-30).'
      );
    } else {
      bN = 9;
      bP = 25;
      bK = 25;
      basicReasons.push(
        loc === 'uk'
          ? 'Одночасна потреба в фосфорі та калії: оптимальна висококонцентрована формула 9-25-25 з низьким вмістом N.'
          : 'Dual P and K need: concentrated 9-25-25 autumn formula with low N.'
      );
    }
  } else if (isKLow && !isPLow) {
    bN = 5;
    bP = 10;
    bK = 30;
    basicReasons.push(
      loc === 'uk'
        ? 'Достатній фосфор (> 25 мг/кг) при низькій насиченості калієм: калійно-домінантне основне добриво (5-10-30).'
        : 'Adequate soil P with low K saturation: potassium-focused basic formula (5-10-30).'
    );
  } else if (isKHigh && isPLow) {
    bN = 12;
    bP = 52;
    bK = 0;
    basicReasons.push(
      loc === 'uk'
        ? 'Висока насиченість калієм (> 5.5%) і дефіцит фосфору: безкалійне фосфорне добриво (12-52-0) для уникнення надлишку K.'
        : 'High K saturation (> 5.5%) with low P: phosphorus-only NP 12-52-0 avoids K excess.'
    );
  } else if (!isKLow && isPLow) {
    bN = 10;
    bP = 26;
    bK = 10;
    basicReasons.push(
      loc === 'uk'
        ? 'Оптимальний рівень калію при дефіциті фосфору: формула з підвищеним фосфором (10-26-10).'
        : 'Optimal K saturation with low P: phosphorus-enriched 10-26-10.'
    );
  } else if (isKHigh && !isPLow) {
    bN = 16;
    bP = 16;
    bK = 8;
    basicReasons.push(
      loc === 'uk'
        ? 'Підвищена насиченість калієм: підтримувальна формула зі зниженою часткою K₂O (16-16-8).'
        : 'High K saturation: maintenance blend with reduced potassium (16-16-8).'
    );
  } else {
    bN = 16;
    bP = 16;
    bK = 16;
    basicReasons.push(
      loc === 'uk'
        ? 'Збалансована забезпеченість P₂O₅ та калієм: універсальне збалансоване основне добриво (16-16-16).'
        : 'Balanced P and K saturation: standard balanced NPK 16-16-16.'
    );
  }

  let bCaO = 0;
  let bMgO = 0;
  let bS = 2;

  if (isCaLow) {
    bCaO = satCa !== null && satCa < 58 ? 6 : 4;
    basicReasons.push(
      loc === 'uk'
        ? `Знижена насиченість кальцієм${satCa !== null ? ` (${satCa}% при нормі 65–75%)` : ''}: рекомендовано формулу з CaO (${bCaO}%)${phVal <= 6.8 ? ' та корекцію вапняковим меліорантом' : ' або гіпсом'}.`
        : `Low Ca saturation${satCa !== null ? ` (${satCa}% vs 65–75%)` : ''}: include ${bCaO}% CaO${phVal <= 6.8 ? ' plus lime amendment' : ' or gypsum'}.`
    );
  }

  if (isMgLow) {
    bMgO = satMg !== null && satMg < 8 ? 4 : 3;
    basicReasons.push(
      loc === 'uk'
        ? `Дефіцит або дисбаланс магнію${satMg !== null ? ` (${satMg}% при нормі 10–15%)` : ''}: обовʼязкове додавання ${bMgO}% MgO для балансу Ca:Mg.`
        : `Low Mg saturation${satMg !== null ? ` (${satMg}% vs 10–15%)` : ''}: add ${bMgO}% MgO to restore Ca:Mg balance.`
    );
  }

  if (isSLow) {
    bS = sVal !== null && sVal < 6 ? 10 : 6;
    basicReasons.push(
      loc === 'uk'
        ? `Низький рівень сірки (${sVal} мг/кг): сульфатна формула з ${bS}% S покращує засвоєння азоту.`
        : `Low soil sulfur (${sVal} mg/kg): sulfur-enriched (${bS}% S) formula enhances nitrogen efficiency.`
    );
  } else if (sVal === null && (isCaLow || isMgLow)) {
    bS = 6;
  }

  const basicComp = { n: bN, p2o5: bP, k2o: bK, cao: bCaO, mgo: bMgO, s: bS };

  // --- 2. Determine Starter (Spring) Complex Formula ---
  let sN = 12;
  let sP = 12;
  let sK = 17;
  let sCaO = 4.3;
  let sMgO = 2.0;
  let sS = 8.0;
  const starterReasons: string[] = [];

  if (isPLow && isKLow) {
    sN = 9;
    sP = 25;
    sK = 25;
    sCaO = isCaLow ? 3 : 0;
    sMgO = isMgLow ? 2.5 : 0;
    sS = isSLow ? 8 : 4;
    starterReasons.push(
      loc === 'uk'
        ? 'Низький фосфор і недостатня насиченість калієм: потужний PK-старт 9-25-25 для швидкого розвитку кореневої системи.'
        : 'Low P and K saturation: high-PK starter (9-25-25) drives rapid early root growth.'
    );
  } else if (isPLow && !isKLow) {
    sN = 12;
    sP = 24;
    sK = isKHigh ? 8 : 12;
    sCaO = isCaLow ? 3 : 0;
    sMgO = isMgLow ? 2.5 : 2;
    sS = isSLow ? 8 : 5;
    starterReasons.push(
      loc === 'uk'
        ? `Фосфор у ґрунті ≤ 25 мг/кг за достатнього K: фосфорно-акцентований старт ${sN}-${sP}-${sK} для подолання холодового дефіциту P навесні.`
        : `Low soil P with adequate K: phosphorus-boosted ${sN}-${sP}-${sK} overcomes cold-soil P lockup.`
    );
  } else if (isKLow || (isMgLow && !isCaLow)) {
    sN = 11;
    sP = 11;
    sK = 21;
    sCaO = isCaLow ? 3 : 0;
    sMgO = isMgLow ? 3 : 2.6;
    sS = isSLow ? 12 : 10;
    starterReasons.push(
      loc === 'uk'
        ? 'Безхлорний старт з акцентом на калій, магній та сірку (11-11-21) оптимальний при дефіциті K або Mg.'
        : 'Chloride-free high-K, Mg, S starter (11-11-21) fits low K or Mg saturation.'
    );
  } else if (isCaLow || isMgLow) {
    sN = 12;
    sP = 12;
    sK = 17;
    sCaO = 4.3;
    sMgO = isMgLow ? 3 : 2;
    sS = isSLow ? 10 : 8;
    starterReasons.push(
      loc === 'uk'
        ? 'Комплексна безхлорна стартова формула з кальцієм та магнієм (12-12-17 + CaO + MgO) вирівнює катіонний баланс у зоні кореня.'
        : 'Starter NPK 12-12-17 with CaO and MgO balances root-zone cations at planting.'
    );
  } else if (isKHigh) {
    sN = 14;
    sP = 14;
    sK = 10;
    sCaO = 2;
    sMgO = 2;
    sS = isSLow ? 10 : 6;
    starterReasons.push(
      loc === 'uk'
        ? 'Висока насиченість калієм: збалансований старт зі зниженою часткою K₂O (14-14-10) без перевантаження катіонного обміну.'
        : 'High K saturation: balanced starter with moderated K₂O (14-14-10).'
    );
  } else {
    sN = 12;
    sP = 12;
    sK = 17;
    sCaO = 4.3;
    sMgO = 2;
    sS = isSLow ? 10 : 8;
    starterReasons.push(
      loc === 'uk'
        ? 'Оптимальний баланс основ: універсальний овочевий безхлорний старт 12-12-17 + CaO + MgO + S + ME.'
        : 'Balanced base cations: universal chloride-free vegetable starter 12-12-17 + CaO + MgO + S + ME.'
    );
  }

  if (starterMicros.length > 0) {
    starterReasons.push(
      loc === 'uk'
        ? `Обовʼязкове збагачення мікроелементами (${starterMicros.map((m) => m.symbol).join(', ')}) за результатами аналізу ґрунту.`
        : `Enriched with trace elements (${starterMicros.map((m) => m.symbol).join(', ')}) based on soil test levels.`
    );
  }
  if (basicMicros.length > 0) {
    basicReasons.push(
      loc === 'uk'
        ? `Бажане включення мікроелементів (${basicMicros.map((m) => m.symbol).join(', ')}) до осінньої гранули або позакореневої корекції.`
        : `Include trace elements (${basicMicros.map((m) => m.symbol).join(', ')}) in basic blend or foliar program.`
    );
  }

  const starterComp = { n: sN, p2o5: sP, k2o: sK, cao: sCaO, mgo: sMgO, s: sS };

  const basicMatch = findBestCatalogMatch(basicComp, catalog, basicMicros.length > 0);
  const starterMatch = findBestCatalogMatch(starterComp, catalog, starterMicros.length > 0);

  return {
    hasOptionalInputs: hasAnyOptionalSoilInputs(formData),
    hasBaseSaturation: satK !== null || satCa !== null || satMg !== null,
    hasMicronutrients: micronutrients.length > 0,
    baseSaturation: {
      k: kInd,
      ca: caInd,
      mg: mgInd,
      sumPct,
      caMgRatio,
    },
    micronutrients,
    basicFormula: {
      formula: formatFormulaText(basicComp, basicMicros),
      composition: basicComp,
      microAdditives: basicMicros,
      reasons: basicReasons,
      matchedCatalogItem: basicMatch,
    },
    starterFormula: {
      formula: formatFormulaText(starterComp, starterMicros),
      composition: starterComp,
      microAdditives: starterMicros,
      reasons: starterReasons,
      matchedCatalogItem: starterMatch,
    },
  };
}
