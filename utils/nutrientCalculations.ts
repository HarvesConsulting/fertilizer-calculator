
import type { FormData, CalculationResults, NutrientNeeds } from '../types';
import {
    getEffectiveCultureParams,
    getEffectiveSoilUtilization,
    type FertigationRatioSettings,
} from './fertigationSettings';
import { DEFAULT_NITROGEN_MINERALIZATION } from './cropReferenceStorage';
import { calculateSoilNitrogenMineralization } from './soilMineralization';

const safeNum = (val: number | undefined): number => (typeof val === 'number' && Number.isFinite(val) ? val : 0);

/**
 * In non-irrigated cultivation mode, 70% of seasonal crop nitrogen demand is allocated
 * to Basic Application (основне внесення) and 30% remains for Topdressing (підживлення).
 */
export const NON_IRRIGATED_BASIC_N_SHARE = 0.7;

export const calculateNutrientNeeds = (
    formData: FormData,
    ratioSettings?: FertigationRatioSettings
): CalculationResults | null => {
    const numericData = Object.entries(formData)
        .filter(([key]) => ![
            'culture', 'hybridName', 'amendment', 'amendmentRate', 'irrigationMode', 'irrigationType',
            'fieldName', 'sowingDate', 'autoCalcMode', 'soilType', 'weatherLocation', 'weatherYearsSpan',
        ].includes(key))
        .reduce((acc, [key, value]) => ({ ...acc, [key]: parseFloat(value as string) }), {} as Record<string, number>);

    const params = getEffectiveCultureParams(formData.culture, ratioSettings);
    if (!params) return null;

    // --- 1. Basic Application Logic (Основне внесення) ---

    const pSoil = safeNum(numericData.phosphorus);
    const kSoil = safeNum(numericData.potassium);
    const caSoil = safeNum(numericData.calcium);
    const mgSoil = safeNum(numericData.magnesium);
    const cec = safeNum(numericData.cec);
    const nSoil = safeNum(numericData.nitrogenAnalysis);
    const plannedYield = safeNum(numericData.plannedYield);

    // Phosphorus: Step-based logic dependent on soil content
    let phosphorusRate = 0;
    if (pSoil > 30) phosphorusRate = 0;
    else if (pSoil > 20) phosphorusRate = 100;
    else if (pSoil > 10) phosphorusRate = 150;
    else if (pSoil >= 5) phosphorusRate = 200;
    else phosphorusRate = 250;

    // Potassium, Calcium, Magnesium: Formula based on CEC (ЄКО)
    // Converted from mg/kg to kg/ha (× 3 for 0-30 cm layer) with 1/2 (50%) annual soil correction per season
    const SOIL_MG_KG_TO_KG_HA = 3;
    const BASIC_ANNUAL_CORRECTION_SHARE = 0.5;
    const potassiumNeed = Math.max(0, (110 + 2.5 * cec) - kSoil) * SOIL_MG_KG_TO_KG_HA * BASIC_ANNUAL_CORRECTION_SHARE;
    const calciumRate = Math.max(0, (130 * cec) - caSoil) * SOIL_MG_KG_TO_KG_HA * BASIC_ANNUAL_CORRECTION_SHARE;
    const magnesiumRate = Math.max(0, (8 * cec) - mgSoil) * SOIL_MG_KG_TO_KG_HA * BASIC_ANNUAL_CORRECTION_SHARE;

    // --- 2. Fertigation / Crop Balance Logic (Балансовий метод для всіх 5 елементів) ---
    // Потреба = (коефіцієнт виносу × плановий врожай) − (запаси в ґрунті [мг/кг × 3] × коефіцієнт засвоєння)
    // Для азоту додатково віднімається мінералізація азоту з органічної речовини ґрунту:
    // N_min_adj = min(SOM_pct * 22, N_cap) * K_soil * K_irr * K_pH (або базова норма культури, якщо SOM не вказано).
    const util = getEffectiveSoilUtilization(ratioSettings);
    const baseMineralization = params.nitrogenMineralization ?? DEFAULT_NITROGEN_MINERALIZATION;
    const nitrogenMineralization = calculateSoilNitrogenMineralization(
        formData,
        baseMineralization
    ).nitrogenKgPerHa;

    const totalNitrogenRounded = Math.round(
        Math.max(
            0,
            (params.nitrogenFactor * plannedYield) -
                (nSoil * 3 * util.N) -
                nitrogenMineralization
        )
    );

    const includeNitrogenInBasic =
        formData.irrigationMode === 'non-irrigated' &&
        formData.culture !== 'Морква (без поливу)';

    const basicNitrogenNorm = includeNitrogenInBasic
        ? Math.round(totalNitrogenRounded * NON_IRRIGATED_BASIC_N_SHARE)
        : 0;
    const fertigationNitrogenNorm = includeNitrogenInBasic
        ? Math.max(0, totalNitrogenRounded - basicNitrogenNorm)
        : totalNitrogenRounded;

    const basicNeeds: NutrientNeeds[] = [
        ...(includeNitrogenInBasic ? [{ element: 'N', norm: basicNitrogenNorm }] : []),
        { element: 'P2O5', norm: phosphorusRate },
        { element: 'K2O', norm: potassiumNeed },
        { element: 'CaO', norm: calciumRate },
        { element: 'MgO', norm: magnesiumRate },
        { element: 'Меліорант', norm: 0 },
    ];

    const phosphorusFertRate =
        (params.phosphorusFactor * plannedYield) -
        (pSoil * 3 * util.P2O5);

    const potassiumFertRate =
        (params.potassiumFactor * plannedYield) -
        (kSoil * 3 * util.K2O);

    const calciumFertRate =
        (params.calciumRemovalFactor * plannedYield) -
        (caSoil * 3 * util.CaO);

    const magnesiumFertRate =
        (params.magnesiumRemovalFactor * plannedYield) -
        (mgSoil * 3 * util.MgO);

    const fertigationNeeds: NutrientNeeds[] = [
        { element: 'N', norm: fertigationNitrogenNorm },
        { element: 'P2O5', norm: Math.max(0, phosphorusFertRate) },
        { element: 'K2O', norm: Math.max(0, potassiumFertRate) },
        { element: 'CaO', norm: Math.max(0, calciumFertRate) },
        { element: 'MgO', norm: Math.max(0, magnesiumFertRate) },
    ];

    return {
        culture: formData.culture,
        basic: basicNeeds.map(n => ({ ...n, norm: Math.round(n.norm) })),
        fertigation: fertigationNeeds.map(n => ({ ...n, norm: Math.round(n.norm) })),
    };
};
