import type { FormData, IrrigationMoistureType, SoilTypeId } from '../types';
import { DEFAULT_NITROGEN_MINERALIZATION } from './cropReferenceStorage';

export const SOM_NITROGEN_RELEASE_RATE = 22; // kg N/ha per 1% SOM per warm season
export const DEFAULT_N_MINERALIZATION_CAP = 100; // kg N/ha cap (90-110 range)

export interface SoilTypeDefinition {
    id: SoilTypeId;
    label: {
        uk: string;
        en: string;
        es: string;
    };
    shortLabel: {
        uk: string;
        en: string;
        es: string;
    };
    description: {
        uk: string;
        en: string;
        es: string;
    };
    typicalOrganicMatterPct: string;
    /** Soil mineralization & retention coefficient K_soil */
    kSoil: number;
    /** Recommended range description for display */
    kSoilRangeLabel: string;
    /** First-year crop utilization coefficient for K2O applied in basic fertilization (0.70 light → 0.50 clay) */
    basicPotassiumUtilization: number;
}

export const DEFAULT_BASIC_POTASSIUM_UTILIZATION = 0.60;

export const SOIL_TYPE_DEFINITIONS: SoilTypeDefinition[] = [
    {
        id: 'sod_podzolic_drained_peat',
        label: {
            uk: 'Дерново-підзолистий (осушені болота / торфово-піщаний)',
            en: 'Sod-podzolic (drained peatlands / sandy-peat)',
            es: 'Sod-podzólico (turberas drenadas / turba arenosa)',
        },
        shortLabel: {
            uk: 'Дерново-підзолистий (ос. болота)',
            en: 'Sod-podzolic (drained peat)',
            es: 'Sod-podzólico (drenado)',
        },
        description: {
            uk: 'Осушені торфово-піщані ґрунти: висока інтенсивність мінералізації (K_soil = 0.85, діапазон 0.80–0.90), із верхньою межею N_cap = 100 кг/га.',
            en: 'Drained peat-sandy soils: high mineralization rate (K_soil = 0.85, range 0.80–0.90) with N_cap = 100 kg/ha ceiling.',
            es: 'Suelos turba-arenosos drenados: alta mineralización (K_soil = 0.85, rango 0.80–0.90) con techo N_cap = 100 kg/ha.',
        },
        typicalOrganicMatterPct: '4–12%',
        kSoil: 0.85,
        kSoilRangeLabel: '0.80–0.90',
        basicPotassiumUtilization: 0.70,
    },
    {
        id: 'chernozem_typical',
        label: {
            uk: 'Чорнозем типовий (середньосуглинковий)',
            en: 'Typical chernozem (medium loam)',
            es: 'Chernozem típico (franco medio)',
        },
        shortLabel: {
            uk: 'Чорнозем типовий',
            en: 'Chernozem',
            es: 'Chernozem',
        },
        description: {
            uk: 'Середньосуглинковий чорнозем зі збалансованим водно-повітряним режимом (K_soil = 0.75, діапазон 0.65–0.75).',
            en: 'Medium-loam chernozem with balanced aeration and moisture retention (K_soil = 0.75, range 0.65–0.75).',
            es: 'Chernozem franco medio con equilibrio aire-agua (K_soil = 0.75, rango 0.65–0.75).',
        },
        typicalOrganicMatterPct: '3.5–5.5%',
        kSoil: 0.75,
        kSoilRangeLabel: '0.65–0.75',
        basicPotassiumUtilization: 0.60,
    },
    {
        id: 'meadow_chernozem',
        label: {
            uk: 'Лучно-чорноземний',
            en: 'Meadow-chernozem',
            es: 'Pradera-chernozem',
        },
        shortLabel: {
            uk: 'Лучно-чорноземний',
            en: 'Meadow-chernozem',
            es: 'Pradera-chernozem',
        },
        description: {
            uk: 'Родючий лучно-чорноземний суглинок із добрим зволоженням (K_soil = 0.75, діапазон 0.65–0.75).',
            en: 'Fertile meadow-chernozem loam with steady moisture (K_soil = 0.75, range 0.65–0.75).',
            es: 'Suelo pradera-chernozem fértil (K_soil = 0.75, rango 0.65–0.75).',
        },
        typicalOrganicMatterPct: '3.5–5.0%',
        kSoil: 0.75,
        kSoilRangeLabel: '0.65–0.75',
        basicPotassiumUtilization: 0.55,
    },
    {
        id: 'dark_gray_podzolized',
        label: {
            uk: 'Темно-сірий опідзолений (суглинковий)',
            en: 'Dark gray podzolized (loam)',
            es: 'Gris oscuro podzolizado (franco)',
        },
        shortLabel: {
            uk: 'Темно-сірий опідзолений',
            en: 'Dark gray podzolized',
            es: 'Gris oscuro podz.',
        },
        description: {
            uk: 'Суглинковий ґрунт із помірною швидкістю мінералізації органіки (K_soil = 0.70, діапазон 0.65–0.75).',
            en: 'Loam soil with moderate organic matter mineralization rate (K_soil = 0.70, range 0.65–0.75).',
            es: 'Suelo franco con mineralización moderada (K_soil = 0.70, rango 0.65–0.75).',
        },
        typicalOrganicMatterPct: '2.5–3.8%',
        kSoil: 0.70,
        kSoilRangeLabel: '0.65–0.75',
        basicPotassiumUtilization: 0.60,
    },
    {
        id: 'gray_forest',
        label: {
            uk: 'Сірий лісовий',
            en: 'Gray forest soil',
            es: 'Suelo gris forestal',
        },
        shortLabel: {
            uk: 'Сірий лісовий',
            en: 'Gray forest',
            es: 'Gris forestal',
        },
        description: {
            uk: 'Легко- або середньосуглинковий лісовий ґрунт із помірним вивільненням азоту (K_soil = 0.65, діапазон 0.65–0.75).',
            en: 'Light-to-medium loam forest soil with moderate N release (K_soil = 0.65, range 0.65–0.75).',
            es: 'Suelo forestal franco con liberación moderada de N (K_soil = 0.65, rango 0.65–0.75).',
        },
        typicalOrganicMatterPct: '1.8–2.8%',
        kSoil: 0.65,
        kSoilRangeLabel: '0.65–0.75',
        basicPotassiumUtilization: 0.65,
    },
    {
        id: 'sod_podzolic_sandy',
        label: {
            uk: 'Дерново-підзолистий (супіщаний / піщаний)',
            en: 'Sod-podzolic (sandy loam / sand)',
            es: 'Sod-podzólico (franco arenoso / arena)',
        },
        shortLabel: {
            uk: 'Дерново-підзолистий (супіщ.)',
            en: 'Sod-podzolic (sandy)',
            es: 'Sod-podzólico (aren.)',
        },
        description: {
            uk: 'Легкий супіщаний/піщаний ґрунт із підвищеним ризиком вимивання нітратів (K_soil = 0.65, діапазон 0.65–0.75).',
            en: 'Light sandy soil with higher nitrate leaching risk (K_soil = 0.65, range 0.65–0.75).',
            es: 'Suelo arenoso con mayor riesgo de lixiviación de nitratos (K_soil = 0.65, rango 0.65–0.75).',
        },
        typicalOrganicMatterPct: '1.0–2.2%',
        kSoil: 0.65,
        kSoilRangeLabel: '0.65–0.75',
        basicPotassiumUtilization: 0.70,
    },
    {
        id: 'chestnut',
        label: {
            uk: 'Каштановий / важкий суглинок (глинистий)',
            en: 'Chestnut / heavy clay loam',
            es: 'Castaño / arcilloso pesado',
        },
        shortLabel: {
            uk: 'Каштановий / важкий',
            en: 'Chestnut / heavy',
            es: 'Castaño / pesado',
        },
        description: {
            uk: 'Важчий гранулометричний склад із нижчою аерацією та вищим ризиком денітрифікації (K_soil = 0.55, діапазон 0.50–0.60).',
            en: 'Heavier clay-loam texture with lower aeration and higher denitrification risk (K_soil = 0.55, range 0.50–0.60).',
            es: 'Textura arcillosa pesada con menor aireación (K_soil = 0.55, rango 0.50–0.60).',
        },
        typicalOrganicMatterPct: '1.8–3.0%',
        kSoil: 0.55,
        kSoilRangeLabel: '0.50–0.60',
        basicPotassiumUtilization: 0.50,
    },
];

export interface IrrigationMoistureDefinition {
    id: IrrigationMoistureType;
    label: {
        uk: string;
        en: string;
        es: string;
    };
    shortLabel: {
        uk: string;
        en: string;
        es: string;
    };
    kIrr: number;
    rangeLabel: string;
}

export const IRRIGATION_MOISTURE_DEFINITIONS: IrrigationMoistureDefinition[] = [
    {
        id: 'drip',
        label: {
            uk: 'Крапельний полив',
            en: 'Drip irrigation',
            es: 'Riego por goteo',
        },
        shortLabel: {
            uk: 'Крапельний',
            en: 'Drip',
            es: 'Goteo',
        },
        kIrr: 0.55,
        rangeLabel: '0.50–0.65',
    },
    {
        id: 'sprinkler',
        label: {
            uk: 'Дощування',
            en: 'Sprinkler irrigation',
            es: 'Riego por aspersión',
        },
        shortLabel: {
            uk: 'Дощування',
            en: 'Sprinkler',
            es: 'Aspersión',
        },
        kIrr: 0.85,
        rangeLabel: '0.80–0.90',
    },
    {
        id: 'subsurface',
        label: {
            uk: 'Стабільне підґрунтове зволоження',
            en: 'Stable subsurface moisture',
            es: 'Humedad subsuperficial estable',
        },
        shortLabel: {
            uk: 'Підґрунтове',
            en: 'Subsurface',
            es: 'Subsuperficial',
        },
        kIrr: 0.98,
        rangeLabel: '0.95–1.00',
    },
    {
        id: 'rainfed',
        label: {
            uk: 'Богара (без поливу)',
            en: 'Rainfed (no irrigation)',
            es: 'Secano (sin riego)',
        },
        shortLabel: {
            uk: 'Богара',
            en: 'Rainfed',
            es: 'Secano',
        },
        kIrr: 0.42,
        rangeLabel: '0.35–0.50',
    },
];

export const VALID_SOIL_TYPE_IDS = new Set<SoilTypeId>(SOIL_TYPE_DEFINITIONS.map((s) => s.id));
export const VALID_IRRIGATION_MOISTURE_IDS = new Set<IrrigationMoistureType>(
    IRRIGATION_MOISTURE_DEFINITIONS.map((i) => i.id)
);

export function getSoilTypeDefinition(soilType?: string): SoilTypeDefinition | undefined {
    if (!soilType) return undefined;
    return SOIL_TYPE_DEFINITIONS.find((s) => s.id === soilType);
}

/**
 * Returns the first-year utilization coefficient for K2O applied in basic fertilization,
 * based on soil texture: highest on light sandy/peat-sandy soils (0.70), lowest on heavy clay soils (0.50).
 */
export function getBasicPotassiumUtilization(soilType?: string): number {
    const soilDef = getSoilTypeDefinition(soilType);
    return soilDef ? soilDef.basicPotassiumUtilization : DEFAULT_BASIC_POTASSIUM_UTILIZATION;
}

export function isValidSoilTypeId(val: unknown): val is SoilTypeId {
    return typeof val === 'string' && VALID_SOIL_TYPE_IDS.has(val as SoilTypeId);
}

export function isValidIrrigationMoistureType(val: unknown): val is IrrigationMoistureType {
    return typeof val === 'string' && VALID_IRRIGATION_MOISTURE_IDS.has(val as IrrigationMoistureType);
}

export function getIrrigationMoistureDefinition(
    irrigationType?: string,
    irrigationMode?: FormData['irrigationMode']
): IrrigationMoistureDefinition {
    if (irrigationMode === 'non-irrigated') {
        return IRRIGATION_MOISTURE_DEFINITIONS.find((d) => d.id === 'rainfed')!;
    }
    if (isValidIrrigationMoistureType(irrigationType)) {
        return IRRIGATION_MOISTURE_DEFINITIONS.find((d) => d.id === irrigationType)!;
    }
    return IRRIGATION_MOISTURE_DEFINITIONS[0]; // default: drip (K_irr = 0.55)
}

/**
 * Computes soil pH coefficient K_pH for nitrification and microbial mineralization:
 * - pH 6.0–7.2 (and up to 7.5): 1.00
 * - pH > 7.5: 0.95
 * - pH 5.5–5.9: 0.88 (range 0.85–0.92)
 * - pH 5.0–5.4: 0.75 (range 0.70–0.80)
 * - pH < 5.0: 0.58 (range 0.50–0.65)
 */
export function resolvePhMineralizationFactor(phRaw: string | number | undefined): {
    ph: number | null;
    kPh: number;
    bandLabel: string;
} {
    const ph = parseLocaleNumber(phRaw);
    if (ph === null || ph <= 0) {
        return { ph: null, kPh: 1.0, bandLabel: '6.0–7.2' };
    }
    if (ph >= 6.0 && ph <= 7.5) {
        return { ph, kPh: 1.0, bandLabel: '6.0–7.2' };
    }
    if (ph > 7.5) {
        return { ph, kPh: 0.95, bandLabel: '> 7.5' };
    }
    if (ph >= 5.5) {
        return { ph, kPh: 0.88, bandLabel: '5.5–5.9' };
    }
    if (ph >= 5.0) {
        return { ph, kPh: 0.75, bandLabel: '5.0–5.4' };
    }
    return { ph, kPh: 0.58, bandLabel: '< 5.0' };
}

export const DEFAULT_VEGETATION_DAYS_BY_CULTURE: Record<string, number> = {
    'Томат': 110,
    'Цибуля ріпчаста': 120,
    'Цибуля': 120,
    'Картопля': 95,
    'Капуста білокачанна': 115,
    'Капуста': 115,
    'Капуста цвітна': 85,
    'Броколі': 80,
    'Морква': 110,
    'Морква без зрошення': 115,
    'Буряк столовий': 105,
    'Перець солодкий': 125,
    'Перець': 125,
    'Баклажан': 120,
    'Огірок': 85,
    'Кавун': 90,
    'Диня': 85,
    'Кабачок': 65,
    'Гарбуз': 115,
    'Часник': 110,
    'Кукурудза цукрова': 85,
    'Суниця садова': 90,
    'Ожина': 110,
    'Малина': 110,
};

export function getDefaultVegetationDays(cultureKey?: string): number {
    if (!cultureKey) return 100;
    if (DEFAULT_VEGETATION_DAYS_BY_CULTURE[cultureKey]) {
        return DEFAULT_VEGETATION_DAYS_BY_CULTURE[cultureKey];
    }
    const lower = cultureKey.toLowerCase();
    for (const [k, days] of Object.entries(DEFAULT_VEGETATION_DAYS_BY_CULTURE)) {
        if (lower.includes(k.toLowerCase()) || k.toLowerCase().includes(lower)) {
            return days;
        }
    }
    return 100;
}

function parseLocaleNumber(raw: string | number | undefined): number | null {
    if (raw === undefined || raw === null) return null;
    if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null;
    const normalized = String(raw).trim().replace(',', '.');
    if (!normalized) return null;
    const parsed = Number(normalized);
    return Number.isFinite(parsed) ? parsed : null;
}

export interface NitrogenMineralizationResult {
    /** Adjusted seasonal mineralized N credit to apply in balance (kg N/ha) */
    nitrogenKgPerHa: number;
    /** Whether practical SOM formula was applied or fallback baseline was used (when SOM is missing) */
    mode: 'practical_som' | 'missing_som';
    soilType: SoilTypeId | null;
    soilTypeDef: SoilTypeDefinition | null;
    irrigationDef: IrrigationMoistureDefinition;
    /** Soil organic matter in % */
    somPct: number | null;
    /** Raw linear estimate: SOM_pct * 22 (kg N/ha) */
    nMinRaw: number | null;
    /** Capped estimate: min(SOM_pct * 22, N_cap) (kg N/ha) */
    nMinCapped: number | null;
    /** Whether the cap N_cap was triggered */
    wasCapped: boolean;
    /** Upper cap N_cap (kg N/ha) */
    nCap: number;
    /** Soil type coefficient K_soil */
    kSoil: number;
    /** Irrigation / moisture localization coefficient K_irr */
    kIrr: number;
    /** Soil acidity coefficient K_pH */
    kPh: number;
    /** Parsed soil pH */
    ph: number | null;
    /** pH range label */
    phBandLabel: string;
    /** Baseline mineralization fallback (kg N/ha) */
    baselineKgPerHa: number;
}

/**
 * Practical Soil Organic Matter Nitrogen Mineralization Model ("~22 kg/ha per 1% SOM" rule with cap & adaptation):
 *
 *   N_min_raw = SOM_pct * 22
 *   N_min_adj = min(SOM_pct * 22, N_cap) * K_soil * K_irr * K_pH
 *
 * Applies uniformly across all soil types using soil-specific K_soil, moisture/irrigation K_irr, and soil pH K_pH.
 */
export function calculateSoilNitrogenMineralization(
    formData: Partial<FormData>,
    defaultCultureMineralization: number = DEFAULT_NITROGEN_MINERALIZATION
): NitrogenMineralizationResult {
    const baselineKgPerHa = Number.isFinite(defaultCultureMineralization)
        ? defaultCultureMineralization
        : DEFAULT_NITROGEN_MINERALIZATION;

    const soilDef = getSoilTypeDefinition(formData.soilType) ?? null;
    const irrigationDef = getIrrigationMoistureDefinition(
        formData.irrigationType,
        formData.irrigationMode
    );
    const { ph, kPh, bandLabel: phBandLabel } = resolvePhMineralizationFactor(formData.ph);
    const kSoil = soilDef ? soilDef.kSoil : 0.70;
    const kIrr = irrigationDef.kIrr;
    const nCap = DEFAULT_N_MINERALIZATION_CAP;

    const somPctRaw = parseLocaleNumber(formData.organicMatter);
    const somPct = somPctRaw !== null && somPctRaw >= 0 ? somPctRaw : null;

    if (somPct === null) {
        return {
            nitrogenKgPerHa: baselineKgPerHa,
            mode: 'missing_som',
            soilType: soilDef?.id ?? null,
            soilTypeDef: soilDef,
            irrigationDef,
            somPct: null,
            nMinRaw: null,
            nMinCapped: null,
            wasCapped: false,
            nCap,
            kSoil,
            kIrr,
            kPh,
            ph,
            phBandLabel,
            baselineKgPerHa,
        };
    }

    const nMinRaw = Math.round(somPct * SOM_NITROGEN_RELEASE_RATE * 100) / 100;
    const wasCapped = nMinRaw > nCap;
    const nMinCapped = Math.min(nMinRaw, nCap);
    const nitrogenKgPerHa = Math.max(
        0,
        Math.round(nMinCapped * kSoil * kIrr * kPh * 100) / 100
    );

    return {
        nitrogenKgPerHa,
        mode: 'practical_som',
        soilType: soilDef?.id ?? null,
        soilTypeDef: soilDef,
        irrigationDef,
        somPct,
        nMinRaw,
        nMinCapped,
        wasCapped,
        nCap,
        kSoil,
        kIrr,
        kPh,
        ph,
        phBandLabel,
        baselineKgPerHa,
    };
}
