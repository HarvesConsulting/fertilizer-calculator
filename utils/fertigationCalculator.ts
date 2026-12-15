
import { getEffectiveSchedule, inferDefaultGrowthStage } from './cropReferenceStorage';
import { AMENDMENT_EFFECTS } from '../constants';
import { loadCatalogFromStorage } from '../data/fertilizerDatabases';
import { getBasicPotassiumUtilization } from './soilMineralization';
import type {
    NutrientNeeds,
    CultureParams,
    SpringFertilizer,
    ComplexFertilizer,
    BasicFertilizerSelections,
    FertilizerCatalogItem,
    FertigationManualRates,
    FormData,
    TopdressingItem,
    WeeklyFertigationRow,
} from '../types';

export interface SuppliedNutrients {
    N: number;
    P2O5: number;
    K2O: number;
    CaO: number;
    MgO: number;
}

export interface BasicCarryoverToStarter {
    K2O: number;
    CaO: number;
    MgO: number;
}

export interface StarterRateCalculationResult {
    rate: number | null;
    targetK2O: number;
    fertigationTargetK2O: number;
    carryoverK2O: number;
    carryoverCaO: number;
    carryoverMgO: number;
    missingKInStarter: boolean;
}

const DEFAULT_SIMPLE_BASIC_FERTILIZERS: Record<string, string> = {
    N: '34.4',
    P2O5: '19',
    K2O: '60',
    CaO: '35',
    MgO: '16',
};

/**
 * In 'full' mode (Basic + Fertigation), basic soil correction raises the soil reserve
 * for P2O5, K2O, CaO, and MgO. To eliminate double-counting the same soil deficit in
 * fertigation, deduct the additional crop-available portion from fertigation needs:
 *  - For K2O: uses soil-type-dependent basic potassium fertilizer utilization (0.70 light → 0.50 clay).
 *  - For P2O5, CaO, MgO: uses soil utilization coefficient (`soilUtil[el]`).
 *
 * When `actualBasicSupplied` is provided, credit is capped at the actually supplied basic
 * amount (`Math.min(basicNorm, actualBasicSupplied[el])`), so skipping basic application
 * leaves fertigation at the true un-enriched crop need. When omitted (fixed target demand),
 * planned `basicNorm` is used.
 */
export const getAdjustedFertigationNeedsForFullMode = (
    fertigationNeeds: NutrientNeeds[],
    basicNeeds: NutrientNeeds[],
    soilUtil: { P2O5?: number; K2O: number; CaO: number; MgO: number },
    actualBasicSupplied?: Partial<SuppliedNutrients>,
    soilType?: string
): NutrientNeeds[] => {
    const basicK2OUtil = getBasicPotassiumUtilization(soilType);
    return fertigationNeeds.map((f) => {
        if (f.element !== 'P2O5' && f.element !== 'K2O' && f.element !== 'CaO' && f.element !== 'MgO') {
            return f;
        }
        const basicNorm = basicNeeds.find((b) => b.element === f.element)?.norm ?? 0;
        if (basicNorm <= 0) return f;
        const effectiveBasic =
            actualBasicSupplied !== undefined
                ? Math.min(basicNorm, Math.max(0, actualBasicSupplied[f.element] ?? 0))
                : basicNorm;
        if (effectiveBasic <= 0) return f;
        const util = f.element === 'K2O' ? basicK2OUtil : (soilUtil[f.element] ?? 0);
        const credit = effectiveBasic * util;
        return {
            ...f,
            norm: Math.round(Math.max(0, f.norm - credit)),
        };
    });
};

/**
 * Computes basic nutrient surplus above basic soil-correction needs.
 * All basic N counts as surplus since basic N need is 0.
 * Slow-release CaO/MgO from pH-correcting amendments (lime, dolomite, defecate)
 * offsets basic soil-correction needs (preventing unnecessary gypsum/MgSO4),
 * but excess amendment CaO/MgO above basic soil need does NOT create a soluble
 * surplus that cancels drip Ca(NO3)2 or MgSO4 fertigation.
 */
export const calculateBasicSurplus = (
    basicNeeds: NutrientNeeds[],
    basicSupplied: SuppliedNutrients,
    amendmentSupplied?: { CaO?: number; MgO?: number }
): SuppliedNutrients => {
    const getBasicNeed = (el: string) => basicNeeds.find((b) => b.element === el)?.norm ?? 0;
    const amendCa = Math.max(0, amendmentSupplied?.CaO ?? 0);
    const amendMg = Math.max(0, amendmentSupplied?.MgO ?? 0);
    const nonAmendCa = Math.max(0, basicSupplied.CaO - amendCa);
    const nonAmendMg = Math.max(0, basicSupplied.MgO - amendMg);
    const remBasicCa = Math.max(0, getBasicNeed('CaO') - amendCa);
    const remBasicMg = Math.max(0, getBasicNeed('MgO') - amendMg);

    return {
        N: Math.max(0, basicSupplied.N - getBasicNeed('N')),
        P2O5: Math.max(0, basicSupplied.P2O5 - getBasicNeed('P2O5')),
        K2O: Math.max(0, basicSupplied.K2O - getBasicNeed('K2O')),
        CaO: Math.max(0, nonAmendCa - remBasicCa),
        MgO: Math.max(0, nonAmendMg - remBasicMg),
    };
};

/**
 * Calculates the automatic application rate (kg/ha) of a basic complex fertilizer.
 * Primary rule: match the limiting needed macronutrient (minimum rate among N, P2O5 and K2O
 * where both basic need > 0 and fertilizer content > 0) so no primary nutrient is overdosed.
 * Fallback (when none of N/P2O5/K2O apply): cover CaO/MgO.
 */
export const calculateBasicComplexAutoRate = (
    complexFertilizer: ComplexFertilizer | undefined,
    displayNeeds: NutrientNeeds[]
): number => {
    if (!complexFertilizer?.enabled) return 0;

    const nNeed = displayNeeds.find(n => n.element === 'N')?.norm ?? 0;
    const nPct = parseFloat(complexFertilizer.n || '0') || 0;
    const pNeed = displayNeeds.find(n => n.element === 'P2O5')?.norm ?? 0;
    const pPct = parseFloat(complexFertilizer.p2o5 || '0') || 0;
    const kNeed = displayNeeds.find(n => n.element === 'K2O')?.norm ?? 0;
    const kPct = parseFloat(complexFertilizer.k2o || '0') || 0;

    const primaryRates: number[] = [];
    if (nNeed > 0 && nPct > 0) primaryRates.push((nNeed / nPct) * 100);
    if (pNeed > 0 && pPct > 0) primaryRates.push((pNeed / pPct) * 100);
    if (kNeed > 0 && kPct > 0) primaryRates.push((kNeed / kPct) * 100);

    if (primaryRates.length > 0) {
        return Math.round(Math.min(...primaryRates));
    }

    const fallbackMap: Record<string, number> = {
        CaO: parseFloat(complexFertilizer.cao || '0') || 0,
        MgO: parseFloat(complexFertilizer.mg || '0') || 0,
    };
    const fallbackRates: number[] = [];
    displayNeeds.forEach(need => {
        const pct = fallbackMap[need.element];
        if (need.norm > 0 && pct > 0) {
            fallbackRates.push((need.norm / pct) * 100);
        }
    });
    return fallbackRates.length > 0 ? Math.round(Math.min(...fallbackRates)) : 0;
};

export const getAutoAmendmentRateTons = (phInput?: string): number => {
    const phVal = parseFloat(phInput || '7.0');
    if (isNaN(phVal) || phVal > 6.8) return 0;
    return Math.max(0, Math.round((7 - phVal) * 5));
};

export const getEffectiveAmendmentRateTons = (formData: Partial<FormData>): number => {
    const phVal = parseFloat(formData.ph || '7.0');
    if (isNaN(phVal) || phVal > 6.8) return 0;
    if (formData.amendmentRate !== undefined && formData.amendmentRate.trim() !== '') {
        const parsed = parseFloat(formData.amendmentRate.replace(',', '.'));
        if (Number.isFinite(parsed) && parsed >= 0) {
            return Math.round(parsed * 100) / 100;
        }
    }
    return getAutoAmendmentRateTons(formData.ph);
};

export interface AmendmentSuppliedNutrients {
    CaO: number;
    MgO: number;
    totalCaO: number;
    totalMgO: number;
    caUtilizationPct: number;
    mgUtilizationPct: number;
}

export const calculateAmendmentSuppliedNutrients = (
    amendment: string | undefined,
    rateTonsPerHa: number
): AmendmentSuppliedNutrients => {
    if (!amendment || rateTonsPerHa <= 0) {
        return { CaO: 0, MgO: 0, totalCaO: 0, totalMgO: 0, caUtilizationPct: 0, mgUtilizationPct: 0 };
    }
    const effect = AMENDMENT_EFFECTS[amendment];
    if (!effect) {
        return { CaO: 0, MgO: 0, totalCaO: 0, totalMgO: 0, caUtilizationPct: 0, mgUtilizationPct: 0 };
    }
    const totalCaO = effect.calcium * rateTonsPerHa;
    const totalMgO = effect.magnesium * rateTonsPerHa;
    return {
        CaO: totalCaO * effect.calciumUtilization,
        MgO: totalMgO * effect.magnesiumUtilization,
        totalCaO,
        totalMgO,
        caUtilizationPct: Math.round(effect.calciumUtilization * 100),
        mgUtilizationPct: Math.round(effect.magnesiumUtilization * 100),
    };
};

export const getEffectiveAmendmentSuppliedForForm = (
    formData: Partial<FormData>,
    selectedAmendment?: string
): AmendmentSuppliedNutrients => {
    const effectiveKey = (selectedAmendment || formData.amendment || '').trim();
    const phVal = parseFloat(formData.ph || '7.0');
    if (!effectiveKey || isNaN(phVal) || phVal > 6.8) {
        return { CaO: 0, MgO: 0, totalCaO: 0, totalMgO: 0, caUtilizationPct: 0, mgUtilizationPct: 0 };
    }
    const rateTons = getEffectiveAmendmentRateTons(formData);
    return calculateAmendmentSuppliedNutrients(effectiveKey, rateTons);
};

export const calculateBasicSuppliedNutrients = ({
    basicNeeds,
    formData,
    selectedAmendment = '',
    complexFertilizer,
    basicFertilizers = {},
    catalog,
    manualMode = false,
}: {
    basicNeeds: NutrientNeeds[];
    formData: Partial<FormData>;
    selectedAmendment?: string;
    complexFertilizer?: ComplexFertilizer;
    basicFertilizers?: BasicFertilizerSelections;
    catalog?: FertilizerCatalogItem[];
    manualMode?: boolean;
}): SuppliedNutrients => {
    const supplied: SuppliedNutrients = { N: 0, P2O5: 0, K2O: 0, CaO: 0, MgO: 0 };
    const amendSupplied = getEffectiveAmendmentSuppliedForForm(formData, selectedAmendment);

    let displayNeeds = basicNeeds.map(n => ({ ...n }));
    if (amendSupplied.CaO > 0 || amendSupplied.MgO > 0) {
        supplied.CaO += amendSupplied.CaO;
        supplied.MgO += amendSupplied.MgO;
        displayNeeds = displayNeeds.map(need => {
            if (need.element === 'CaO') return { ...need, norm: Math.round(Math.max(0, need.norm - amendSupplied.CaO)) };
            if (need.element === 'MgO') return { ...need, norm: Math.round(Math.max(0, need.norm - amendSupplied.MgO)) };
            return need;
        });
    }

    let finalNeeds = displayNeeds.map(n => ({ ...n }));

    if (complexFertilizer?.enabled) {
        const parsedManual = parseFloat(complexFertilizer.rate || '0');
        let rate = !isNaN(parsedManual) && parsedManual > 0 ? parsedManual : 0;
        if (!manualMode && !complexFertilizer.isManualRate && rate <= 0) {
            rate = calculateBasicComplexAutoRate(complexFertilizer, displayNeeds);
        }

        if (rate > 0) {
            const supN = rate * ((parseFloat(complexFertilizer.n || '0') || 0) / 100);
            const supP = rate * ((parseFloat(complexFertilizer.p2o5 || '0') || 0) / 100);
            const supK = rate * ((parseFloat(complexFertilizer.k2o || '0') || 0) / 100);
            const supCa = rate * ((parseFloat(complexFertilizer.cao || '0') || 0) / 100);
            const supMg = rate * ((parseFloat(complexFertilizer.mg || '0') || 0) / 100);

            supplied.N += supN;
            supplied.P2O5 += supP;
            supplied.K2O += supK;
            supplied.CaO += supCa;
            supplied.MgO += supMg;

            finalNeeds = displayNeeds.map(need => {
                if (need.element === 'N') return { ...need, norm: Math.round(Math.max(0, need.norm - supN)) };
                if (need.element === 'P2O5') return { ...need, norm: Math.round(Math.max(0, need.norm - supP)) };
                if (need.element === 'K2O') return { ...need, norm: Math.round(Math.max(0, need.norm - supK)) };
                if (need.element === 'CaO') return { ...need, norm: Math.round(Math.max(0, need.norm - supCa)) };
                if (need.element === 'MgO') return { ...need, norm: Math.round(Math.max(0, need.norm - supMg)) };
                return need;
            });
        }
    }

    let resolvedCatalog: FertilizerCatalogItem[] | null = catalog || null;
    // Process N last so side N from P2O5 (ammophos) or CaO (calcium nitrate) reduces remaining basic N first
    const simpleElements: ('P2O5' | 'K2O' | 'CaO' | 'MgO' | 'N')[] = ['P2O5', 'K2O', 'CaO', 'MgO', 'N'];

    const applySideNutrients = (
        element: 'P2O5' | 'K2O' | 'CaO' | 'MgO' | 'N',
        selectedPct: string,
        fertRate: number,
        catalogId?: string
    ) => {
        const added = { N: 0, P2O5: 0, K2O: 0, CaO: 0, MgO: 0 };
        if (catalogId) {
            if (!resolvedCatalog) resolvedCatalog = loadCatalogFromStorage();
            const catItem = resolvedCatalog.find(c => c.id === catalogId);
            if (catItem) {
                if (element !== 'N' && catItem.composition.n > 0) added.N = fertRate * (catItem.composition.n / 100);
                if (element !== 'P2O5' && catItem.composition.p2o5 > 0) added.P2O5 = fertRate * (catItem.composition.p2o5 / 100);
                if (element !== 'K2O' && catItem.composition.k2o > 0) added.K2O = fertRate * (catItem.composition.k2o / 100);
                if (element !== 'CaO' && catItem.composition.cao > 0) added.CaO = fertRate * (catItem.composition.cao / 100);
                if (element !== 'MgO' && catItem.composition.mgo > 0) added.MgO = fertRate * (catItem.composition.mgo / 100);
            }
        } else if (element === 'P2O5' && selectedPct === '52') {
            added.N = fertRate * 0.12;
        } else if (element === 'P2O5' && selectedPct === '19') {
            added.CaO = fertRate * 0.12;
        } else if (element === 'P2O5' && selectedPct === '46') {
            added.CaO = fertRate * 0.10;
        } else if (element === 'CaO' && (selectedPct === '26' || selectedPct === '26.3')) {
            added.N = fertRate * 0.155;
        }

        supplied.N += added.N;
        supplied.P2O5 += added.P2O5;
        supplied.K2O += added.K2O;
        supplied.CaO += added.CaO;
        supplied.MgO += added.MgO;

        if (!manualMode && (added.N > 0 || added.P2O5 > 0 || added.K2O > 0 || added.CaO > 0 || added.MgO > 0)) {
            finalNeeds = finalNeeds.map(need => {
                if (need.element === 'N' && added.N > 0) return { ...need, norm: Math.round(Math.max(0, need.norm - added.N)) };
                if (need.element === 'P2O5' && added.P2O5 > 0) return { ...need, norm: Math.round(Math.max(0, need.norm - added.P2O5)) };
                if (need.element === 'K2O' && added.K2O > 0) return { ...need, norm: Math.round(Math.max(0, need.norm - added.K2O)) };
                if (need.element === 'CaO' && added.CaO > 0) return { ...need, norm: Math.round(Math.max(0, need.norm - added.CaO)) };
                if (need.element === 'MgO' && added.MgO > 0) return { ...need, norm: Math.round(Math.max(0, need.norm - added.MgO)) };
                return need;
            });
        }
    };

    simpleElements.forEach(element => {
        const need = finalNeeds.find(n => n.element === element);
        const needNorm = need?.norm ?? 0;
        const hasExplicitSelection = Object.prototype.hasOwnProperty.call(basicFertilizers, element);
        const sel = hasExplicitSelection ? basicFertilizers[element] : undefined;
        if (sel?.skipBasic) return;

        if (manualMode) {
            const selectedPct = sel?.selectedFertilizer || '';
            const pctNum = parseFloat(selectedPct);
            const fertRate = Math.max(0, sel?.manualRate ?? 0);
            if (!pctNum || pctNum <= 0 || fertRate <= 0) return;

            const targetSupplied = fertRate * (pctNum / 100);
            supplied[element] += targetSupplied;
            applySideNutrients(element, selectedPct, fertRate, sel?.catalogId);
            return;
        }

        if (needNorm <= 0) return;
        const selectedPct = hasExplicitSelection
            ? (sel?.selectedFertilizer || '')
            : (DEFAULT_SIMPLE_BASIC_FERTILIZERS[element] || '');
        const pctNum = parseFloat(selectedPct);
        if (!pctNum || pctNum <= 0) return;

        const hasManualRate = sel && sel.manualRate !== undefined;
        const fertRate = hasManualRate
            ? Math.max(0, sel.manualRate ?? 0)
            : Math.round((needNorm / pctNum) * 100);
        if (fertRate <= 0) return;

        const targetSupplied = hasManualRate ? fertRate * (pctNum / 100) : needNorm;
        supplied[element] += targetSupplied;
        applySideNutrients(element, selectedPct, fertRate, sel?.catalogId);
    });

    return supplied;
};

/**
 * Soil CEC correction deficits from basic application are intentionally NOT transferred
 * into starter or drip fertigation auto-rates (preventing unrealistic 1000+ kg/ha starter
 * or calcium nitrate rates when basic soil correction is partial or skipped).
 */
export const calculateBasicCarryoverToStarter = (_params: {
    basicNeeds: NutrientNeeds[];
    formData: Partial<FormData>;
    selectedAmendment?: string;
    complexFertilizer?: ComplexFertilizer;
    basicFertilizers?: BasicFertilizerSelections;
}): BasicCarryoverToStarter => {
    return { K2O: 0, CaO: 0, MgO: 0 };
};

/**
 * Calculates starter fertilizer application rate strictly by K2O
 * (fertigation K2O compensation % + any basic K2O deficit carried over).
 * CaO and MgO deficits do NOT inflate starter rate; whatever starter cannot cover
 * is carried over into fertigation.
 */
export const calculateStarterFertilizerAutoRate = ({
    springFertilizer,
    remainingFertigationK2O = 0,
    fallbackBaseFertigationK2O = 0,
    isNonIrrigated = false,
    basicCarryover,
    includeFertigationCompensation = true,
}: {
    springFertilizer: SpringFertilizer;
    remainingFertigationK2O?: number;
    fallbackBaseFertigationK2O?: number;
    isNonIrrigated?: boolean;
    basicCarryover?: BasicCarryoverToStarter;
    includeFertigationCompensation?: boolean;
}): StarterRateCalculationResult => {
    const carryoverK2O = Math.max(0, basicCarryover?.K2O || 0);
    const carryoverCaO = Math.max(0, basicCarryover?.CaO || 0);
    const carryoverMgO = Math.max(0, basicCarryover?.MgO || 0);

    const baseFertK = includeFertigationCompensation
        ? (remainingFertigationK2O > 0
            ? remainingFertigationK2O
            : (isNonIrrigated ? Math.max(0, fallbackBaseFertigationK2O) : 0))
        : 0;
    const kComp = includeFertigationCompensation ? (springFertilizer.kCompensation ?? 50) : 0;
    const fertigationTargetK2O = baseFertK * (kComp / 100);
    const targetK2O = fertigationTargetK2O + carryoverK2O;

    const kPct = parseFloat(springFertilizer.k || '0') || 0;

    const rate =
        springFertilizer.enabled && kPct > 0 && targetK2O > 0
            ? Math.round((targetK2O / kPct) * 100)
            : null;

    return {
        rate,
        targetK2O: Number(targetK2O.toFixed(1)),
        fertigationTargetK2O: Number(fertigationTargetK2O.toFixed(1)),
        carryoverK2O: Number(carryoverK2O.toFixed(1)),
        carryoverCaO: Number(carryoverCaO.toFixed(1)),
        carryoverMgO: Number(carryoverMgO.toFixed(1)),
        missingKInStarter: Boolean(springFertilizer.enabled && carryoverK2O > 0 && kPct <= 0),
    };
};

export const subtractBasicSuppliedFromFertigationNeeds = (
    fertigationNeeds: NutrientNeeds[],
    supplied: SuppliedNutrients
): NutrientNeeds[] => {
    return fertigationNeeds.map(need => {
        const sub =
            need.element === 'N'
                ? supplied.N
                : need.element === 'P2O5'
                    ? supplied.P2O5
                    : need.element === 'K2O'
                        ? supplied.K2O
                        : need.element === 'CaO'
                            ? supplied.CaO
                            : need.element === 'MgO'
                                ? supplied.MgO
                                : 0;
        const remaining = Math.max(0, need.norm - sub);
        return {
            ...need,
            norm: Number(remaining.toFixed(1)),
        };
    });
};

// Fertilizer content percentages for fertigation (aligned with fertilizer catalog)
export const FERTILIZER_CONTENTS = {
    NITROGEN_IN_AMMONIUM_NITRATE: 34.4, // N
    NITROGEN_IN_UREA: 46.2,             // N
    P2O5_IN_PHOSPHORIC_ACID: 61.6,      // P2O5 (85% technical H3PO4 by mass)
    K2O_IN_POTASSIUM_SULFATE: 52,       // K2O
    K2O_IN_POTASSIUM_NITRATE: 46,       // K2O (13.5% N)
    N_IN_POTASSIUM_NITRATE: 13.5,       // N
    CAO_IN_CALCIUM_NITRATE: 26.3,       // CaO
    N_IN_CALCIUM_NITRATE: 15.5,         // N
    MGO_IN_MAGNESIUM_SULFATE: 16,       // MgO
    NITROGEN_IN_CALCIUM_NITRATE_PERCENT: 0.155,
};

export const calculateStarterSuppliedNutrients = (
    springFertilizer: SpringFertilizer | undefined,
    rateKgPerHa: number | null | undefined
): SuppliedNutrients => {
    const rate = springFertilizer?.enabled && typeof rateKgPerHa === 'number' && rateKgPerHa > 0 ? rateKgPerHa : 0;
    if (rate <= 0 || !springFertilizer) {
        return { N: 0, P2O5: 0, K2O: 0, CaO: 0, MgO: 0 };
    }
    return {
        N: rate * ((parseFloat(springFertilizer.n || '0') || 0) / 100),
        P2O5: rate * ((parseFloat(springFertilizer.p || '0') || 0) / 100),
        K2O: rate * ((parseFloat(springFertilizer.k || '0') || 0) / 100),
        CaO: rate * ((parseFloat(springFertilizer.ca || '0') || 0) / 100),
        MgO: rate * ((parseFloat(springFertilizer.mg || '0') || 0) / 100),
    };
};

export const calculateManualFertigationSupplied = (
    rates: FertigationManualRates | undefined,
    nitrogenFertilizer: string,
    potassiumFertilizer: string = 'potassium-sulfate'
): SuppliedNutrients => {
    const nPhys = Math.max(0, Number(rates?.nitrogen ?? 0) || 0);
    const pPhys = Math.max(0, Number(rates?.phosphorus ?? 0) || 0);
    const kPhys = Math.max(0, Number(rates?.potassium ?? 0) || 0);
    const caPhys = Math.max(0, Number(rates?.calcium ?? 0) || 0);
    const mgPhys = Math.max(0, Number(rates?.magnesium ?? 0) || 0);

    const isUrea = nitrogenFertilizer === 'urea';
    const isKNO3 = potassiumFertilizer === 'potassium-nitrate';

    const nContent = isUrea
        ? FERTILIZER_CONTENTS.NITROGEN_IN_UREA
        : FERTILIZER_CONTENTS.NITROGEN_IN_AMMONIUM_NITRATE;
    const kContent = isKNO3
        ? FERTILIZER_CONTENTS.K2O_IN_POTASSIUM_NITRATE
        : FERTILIZER_CONTENTS.K2O_IN_POTASSIUM_SULFATE;

    const nDirect = nPhys * (nContent / 100);
    const nFromCa = caPhys * (FERTILIZER_CONTENTS.N_IN_CALCIUM_NITRATE / 100);
    const nFromK = isKNO3 ? kPhys * (FERTILIZER_CONTENTS.N_IN_POTASSIUM_NITRATE / 100) : 0;

    return {
        N: nDirect + nFromCa + nFromK,
        P2O5: pPhys * (FERTILIZER_CONTENTS.P2O5_IN_PHOSPHORIC_ACID / 100),
        K2O: kPhys * (kContent / 100),
        CaO: caPhys * (FERTILIZER_CONTENTS.CAO_IN_CALCIUM_NITRATE / 100),
        MgO: mgPhys * (FERTILIZER_CONTENTS.MGO_IN_MAGNESIUM_SULFATE / 100),
    };
};

export type WeeklyFertigationKey = 'nitrogen' | 'phosphorus' | 'potassium' | 'calcium' | 'magnesium';

const roundTo1 = (v: number): number => (v > 0.05 ? Math.round(v * 10) / 10 : 0);

export const sumWeeklyPlanTotals = (rows: WeeklyFertigationRow[]) => {
    const totals = {
        nitrogen: 0,
        phosphorus: 0,
        potassium: 0,
        calcium: 0,
        magnesium: 0,
    };
    rows.forEach((row) => {
        totals.nitrogen += Math.max(0, Number(row.nitrogen) || 0);
        totals.phosphorus += Math.max(0, Number(row.phosphorus) || 0);
        totals.potassium += Math.max(0, Number(row.potassium) || 0);
        totals.calcium += Math.max(0, Number(row.calcium) || 0);
        totals.magnesium += Math.max(0, Number(row.magnesium) || 0);
    });
    return {
        nitrogen: roundTo1(totals.nitrogen),
        phosphorus: roundTo1(totals.phosphorus),
        potassium: roundTo1(totals.potassium),
        calcium: roundTo1(totals.calcium),
        magnesium: roundTo1(totals.magnesium),
    };
};

/**
 * Proportionally scales a single fertilizer column inside a custom weekly plan so that
 * the sum of all weeks matches `newTotal` (to 0.1 kg/ha precision) while preserving
 * the user's relative week-by-week distribution.
 */
export const scaleCustomWeeklyColumn = (
    rows: WeeklyFertigationRow[],
    key: WeeklyFertigationKey,
    newTotal: number
): WeeklyFertigationRow[] => {
    if (rows.length === 0) return rows;
    const cleanTarget = Math.max(0, roundTo1(newTotal));
    if (cleanTarget <= 0) {
        return rows.map((row) => ({ ...row, [key]: 0 }));
    }

    const oldSum = rows.reduce((acc, row) => acc + Math.max(0, Number(row[key]) || 0), 0);
    let scaled: number[];
    if (oldSum > 0.01) {
        scaled = rows.map((row) => roundTo1((Math.max(0, Number(row[key]) || 0) / oldSum) * cleanTarget));
    } else {
        const even = roundTo1(cleanTarget / rows.length);
        scaled = rows.map(() => even);
    }

    // Absorb ±0.1 rounding drift on the largest non-zero week so column sum equals cleanTarget exactly
    const scaledSum = roundTo1(scaled.reduce((a, b) => a + b, 0));
    const diff = Math.round((cleanTarget - scaledSum) * 10) / 10;
    if (Math.abs(diff) > 0.001) {
        let bestIdx = 0;
        let bestVal = -1;
        scaled.forEach((v, idx) => {
            if (v > bestVal) {
                bestVal = v;
                bestIdx = idx;
            }
        });
        scaled[bestIdx] = Math.max(0, Math.round((scaled[bestIdx] + diff) * 10) / 10);
    }

    return rows.map((row, idx) => ({
        ...row,
        [key]: scaled[idx],
    }));
};

/**
 * Step-by-step fertigation auto-rate calculator.
 * Nothing is pre-filled until the user selects a Nitrogen and/or Potassium fertilizer.
 * Once selected, auto-calculates seasonal physical rates (kg/ha) from remaining active needs,
 * honoring any per-element manual overrides entered by the user.
 */
export const calculateAutoFertigationRates = ({
    remainingNeeds,
    nitrogenFertilizer,
    potassiumFertilizer,
    currentRates,
}: {
    remainingNeeds: SuppliedNutrients;
    nitrogenFertilizer: string;
    potassiumFertilizer: string;
    currentRates?: FertigationManualRates;
}): {
    suggested: {
        nitrogen: number;
        phosphorus: number;
        potassium: number;
        calcium: number;
        magnesium: number;
    };
    nextRates: FertigationManualRates;
} => {
    const hasN = Boolean(nitrogenFertilizer);
    const hasK = Boolean(potassiumFertilizer);
    const hasNonZeroFixedNeed =
        remainingNeeds.P2O5 > 0.5 || remainingNeeds.CaO > 0.5 || remainingNeeds.MgO > 0.5;
    // Activate fixed fertigation lines (P, Ca, Mg) when user picks N or K, OR when N & K are already covered (0)
    const isFertigationActive =
        hasN ||
        hasK ||
        (hasNonZeroFixedNeed && remainingNeeds.N <= 0.5 && remainingNeeds.K2O <= 0.5);
    const overrides = currentRates?.manualOverrides || {};

    const round1 = (v: number) => (v > 0.05 ? Math.round(v * 10) / 10 : 0);

    const isUrea = nitrogenFertilizer === 'urea';
    const isKNO3 = potassiumFertilizer === 'potassium-nitrate';

    const nContent = isUrea
        ? FERTILIZER_CONTENTS.NITROGEN_IN_UREA
        : FERTILIZER_CONTENTS.NITROGEN_IN_AMMONIUM_NITRATE;
    const kContent = isKNO3
        ? FERTILIZER_CONTENTS.K2O_IN_POTASSIUM_NITRATE
        : FERTILIZER_CONTENTS.K2O_IN_POTASSIUM_SULFATE;

    // 1. Auto suggestions for P, Ca, Mg, K
    const sugP = remainingNeeds.P2O5 > 0
        ? round1((remainingNeeds.P2O5 / FERTILIZER_CONTENTS.P2O5_IN_PHOSPHORIC_ACID) * 100)
        : 0;
    const sugCa = remainingNeeds.CaO > 0
        ? round1((remainingNeeds.CaO / FERTILIZER_CONTENTS.CAO_IN_CALCIUM_NITRATE) * 100)
        : 0;
    const sugMg = remainingNeeds.MgO > 0
        ? round1((remainingNeeds.MgO / FERTILIZER_CONTENTS.MGO_IN_MAGNESIUM_SULFATE) * 100)
        : 0;
    const sugK = hasK && remainingNeeds.K2O > 0
        ? round1((remainingNeeds.K2O / kContent) * 100)
        : 0;

    // Effective numeric values for secondary-N calculations (empty manual overrides count as 0 numerically)
    const resolveManualOrAuto = (
        isOverridden: boolean | undefined,
        currentVal: number | null | undefined,
        active: boolean,
        suggestedVal: number
    ): { numeric: number; stored: number | null } => {
        if (isOverridden) {
            if (currentVal === null || currentVal === undefined) {
                return { numeric: 0, stored: null };
            }
            const clean = Math.max(0, Number(currentVal) || 0);
            return { numeric: clean, stored: clean };
        }
        if (active) {
            return { numeric: suggestedVal, stored: suggestedVal };
        }
        return { numeric: 0, stored: null };
    };

    const pRes = resolveManualOrAuto(overrides.phosphorus, currentRates?.phosphorus, isFertigationActive, sugP);
    const caRes = resolveManualOrAuto(overrides.calcium, currentRates?.calcium, isFertigationActive, sugCa);
    const mgRes = resolveManualOrAuto(overrides.magnesium, currentRates?.magnesium, isFertigationActive, sugMg);
    const kRes = resolveManualOrAuto(overrides.potassium, currentRates?.potassium, hasK, sugK);

    // 2. Nitrogen auto suggestion accounts for secondary N from effective Ca(NO3)2 & KNO3
    const nFromCa = caRes.numeric * (FERTILIZER_CONTENTS.N_IN_CALCIUM_NITRATE / 100);
    const nFromK = isKNO3 ? kRes.numeric * (FERTILIZER_CONTENTS.N_IN_POTASSIUM_NITRATE / 100) : 0;
    const remNForNFert = Math.max(0, remainingNeeds.N - nFromCa - nFromK);
    const sugN = hasN && remNForNFert > 0
        ? round1((remNForNFert / nContent) * 100)
        : 0;

    const nRes = resolveManualOrAuto(overrides.nitrogen, currentRates?.nitrogen, hasN, sugN);

    let nextCustomWeekly = currentRates?.customWeeklyPlan
        ? currentRates.customWeeklyPlan.map((row) => ({ ...row }))
        : undefined;

    if (nextCustomWeekly && nextCustomWeekly.length > 0) {
        const currentSums = sumWeeklyPlanTotals(nextCustomWeekly);
        const resolvedPairs: [WeeklyFertigationKey, number][] = [
            ['nitrogen', nRes.numeric],
            ['phosphorus', pRes.numeric],
            ['potassium', kRes.numeric],
            ['calcium', caRes.numeric],
            ['magnesium', mgRes.numeric],
        ];
        resolvedPairs.forEach(([key, targetVal]) => {
            if (Math.abs(currentSums[key] - targetVal) > 0.05) {
                nextCustomWeekly = scaleCustomWeeklyColumn(nextCustomWeekly!, key, targetVal);
            }
        });
    }

    const nextRates: FertigationManualRates = {
        nitrogen: nRes.stored,
        phosphorus: pRes.stored,
        potassium: kRes.stored,
        calcium: caRes.stored,
        magnesium: mgRes.stored,
        manualOverrides: Object.keys(overrides).length > 0 ? { ...overrides } : undefined,
        ...(nextCustomWeekly ? { customWeeklyPlan: nextCustomWeekly } : {}),
        ...(currentRates?.topdressingItems !== undefined ? { topdressingItems: currentRates.topdressingItems } : {}),
    };

    return {
        suggested: {
            nitrogen: sugN,
            phosphorus: sugP,
            potassium: sugK,
            calcium: sugCa,
            magnesium: sugMg,
        },
        nextRates,
    };
};

export const NON_IRRIGATED_CARROT_KEY = 'Морква (без поливу)';
export const NON_IRRIGATED_NITROGEN_ACTIVE_RATE = 50;

export function isNonIrrigatedTopdressingCrop(cultureKey: string): boolean {
    return cultureKey === NON_IRRIGATED_CARROT_KEY;
}

export function isManualTopdressingMode(formData?: Partial<FormData>): boolean {
    if (!formData) return false;
    return formData.irrigationMode === 'non-irrigated' || isNonIrrigatedTopdressingCrop(formData.culture || '');
}

export function calculateTopdressingSupplied(
    items: TopdressingItem[] | undefined
): SuppliedNutrients {
    const supplied: SuppliedNutrients = { N: 0, P2O5: 0, K2O: 0, CaO: 0, MgO: 0 };
    if (!Array.isArray(items) || items.length === 0) return supplied;
    items.forEach((item) => {
        const rate = Math.max(0, Number(item.rateKgPerHa ?? 0) || 0);
        if (rate <= 0) return;
        const c = item.composition || { n: 0, p2o5: 0, k2o: 0, cao: 0, mgo: 0 };
        supplied.N += rate * ((Number(c.n) || 0) / 100);
        supplied.P2O5 += rate * ((Number(c.p2o5) || 0) / 100);
        supplied.K2O += rate * ((Number(c.k2o) || 0) / 100);
        supplied.CaO += rate * ((Number(c.cao) || 0) / 100);
        supplied.MgO += rate * ((Number(c.mgo) || 0) / 100);
    });
    return supplied;
}

export function getEffectiveTopdressingPhysicalKg(
    items: TopdressingItem[] | undefined
): number {
    if (!Array.isArray(items) || items.length === 0) return 0;
    return items.reduce((sum, item) => sum + Math.max(0, Number(item.rateKgPerHa ?? 0) || 0), 0);
}

export type NutrientElementKey = 'N' | 'P2O5' | 'K2O' | 'CaO' | 'MgO';
export type FertigationRateKey = 'nitrogen' | 'phosphorus' | 'potassium' | 'calcium' | 'magnesium';

export const ELEMENT_TO_FERT_KEY: Record<NutrientElementKey, FertigationRateKey> = {
    N: 'nitrogen',
    P2O5: 'phosphorus',
    K2O: 'potassium',
    CaO: 'calcium',
    MgO: 'magnesium',
};

/**
 * Given a list of nutrient elements whose supply changed in an earlier stage or fertilizer,
 * returns all fertigation rate keys that interact with them (including secondary-N coupling
 * from Ca(NO3)2 and KNO3 into nitrogen).
 */
export function expandAffectedFertigationKeys(
    elements: NutrientElementKey[],
    potassiumFertilizer?: string
): FertigationRateKey[] {
    const keys = new Set<FertigationRateKey>();
    elements.forEach((el) => {
        const mapped = ELEMENT_TO_FERT_KEY[el];
        if (mapped) keys.add(mapped);
    });
    if (keys.has('calcium')) {
        keys.add('nitrogen');
    }
    if (keys.has('potassium') && potassiumFertilizer === 'potassium-nitrate') {
        keys.add('nitrogen');
    }
    return Array.from(keys);
}

export function getTopdressingElements(
    composition: TopdressingItem['composition'] | undefined
): NutrientElementKey[] {
    if (!composition) return [];
    const result: NutrientElementKey[] = [];
    if ((Number(composition.n) || 0) > 0) result.push('N');
    if ((Number(composition.p2o5) || 0) > 0) result.push('P2O5');
    if ((Number(composition.k2o) || 0) > 0) result.push('K2O');
    if ((Number(composition.cao) || 0) > 0) result.push('CaO');
    if ((Number(composition.mgo) || 0) > 0) result.push('MgO');
    return result;
}

export function getPrimaryTopdressingElement(
    composition: TopdressingItem['composition'] | undefined
): { element: NutrientElementKey; pct: number } | null {
    if (!composition) return null;
    const allEntries: { element: NutrientElementKey; pct: number }[] = [
        { element: 'N', pct: Number(composition.n) || 0 },
        { element: 'P2O5', pct: Number(composition.p2o5) || 0 },
        { element: 'K2O', pct: Number(composition.k2o) || 0 },
        { element: 'CaO', pct: Number(composition.cao) || 0 },
        { element: 'MgO', pct: Number(composition.mgo) || 0 },
    ];
    const entries = allEntries.filter((e) => e.pct > 0);
    if (entries.length === 0) return null;
    entries.sort((a, b) => b.pct - a.pct);
    return entries[0];
}

/**
 * Automatically recalculates non-edited / interacting topdressing items (non-irrigated mode)
 * so changes in Basic, Starter, or another topdressing fertilizer (e.g. Ca(NO3)2 supplying side N)
 * keep the remaining nutrient balance synchronized.
 */
export function reconcileTopdressingItems(
    items: TopdressingItem[],
    remainingNeeds: SuppliedNutrients,
    options?: {
        editedItemId?: string;
        affectedElements?: NutrientElementKey[];
    }
): TopdressingItem[] {
    if (!Array.isArray(items) || items.length === 0) return items;
    const editedId = options?.editedItemId;
    const affectedSet = options?.affectedElements ? new Set(options.affectedElements) : null;

    // Determine which items should be recalculated
    const autoIndices = new Set<number>();
    items.forEach((item, idx) => {
        if (editedId && item.id === editedId) return;
        const primary = getPrimaryTopdressingElement(item.composition);
        if (!primary) return;
        const isAuto = item.isManualRate === false;
        const isAffected = affectedSet ? affectedSet.has(primary.element) : false;
        if (isAuto || isAffected) {
            autoIndices.add(idx);
        }
    });

    if (autoIndices.size === 0) return items;

    // Sum nutrients supplied by fixed (non-auto) items first
    const fixedSupplied: SuppliedNutrients = { N: 0, P2O5: 0, K2O: 0, CaO: 0, MgO: 0 };
    items.forEach((item, idx) => {
        if (autoIndices.has(idx)) return;
        const rate = Math.max(0, Number(item.rateKgPerHa ?? 0) || 0);
        if (rate <= 0) return;
        const c = item.composition;
        fixedSupplied.N += rate * ((Number(c.n) || 0) / 100);
        fixedSupplied.P2O5 += rate * ((Number(c.p2o5) || 0) / 100);
        fixedSupplied.K2O += rate * ((Number(c.k2o) || 0) / 100);
        fixedSupplied.CaO += rate * ((Number(c.cao) || 0) / 100);
        fixedSupplied.MgO += rate * ((Number(c.mgo) || 0) / 100);
    });

    const runningRem: SuppliedNutrients = {
        N: Math.max(0, remainingNeeds.N - fixedSupplied.N),
        P2O5: Math.max(0, remainingNeeds.P2O5 - fixedSupplied.P2O5),
        K2O: Math.max(0, remainingNeeds.K2O - fixedSupplied.K2O),
        CaO: Math.max(0, remainingNeeds.CaO - fixedSupplied.CaO),
        MgO: Math.max(0, remainingNeeds.MgO - fixedSupplied.MgO),
    };

    // Process multi-nutrient / non-N items before pure N items so side N is accounted for first
    const orderedAutoIndices = Array.from(autoIndices).sort((a, b) => {
        const pa = getPrimaryTopdressingElement(items[a].composition)?.element === 'N' ? 1 : 0;
        const pb = getPrimaryTopdressingElement(items[b].composition)?.element === 'N' ? 1 : 0;
        return pa - pb || a - b;
    });

    const nextItems = items.map((item) => ({ ...item }));
    orderedAutoIndices.forEach((idx) => {
        const item = nextItems[idx];
        const primary = getPrimaryTopdressingElement(item.composition);
        if (!primary || primary.pct <= 0) return;
        const targetActive = runningRem[primary.element];
        const nextRate = targetActive > 0.05 ? Math.round((targetActive / primary.pct) * 100) : 0;
        nextItems[idx] = {
            ...item,
            rateKgPerHa: nextRate,
            isManualRate: false,
        };
        if (nextRate > 0) {
            const c = item.composition;
            runningRem.N = Math.max(0, runningRem.N - nextRate * ((Number(c.n) || 0) / 100));
            runningRem.P2O5 = Math.max(0, runningRem.P2O5 - nextRate * ((Number(c.p2o5) || 0) / 100));
            runningRem.K2O = Math.max(0, runningRem.K2O - nextRate * ((Number(c.k2o) || 0) / 100));
            runningRem.CaO = Math.max(0, runningRem.CaO - nextRate * ((Number(c.cao) || 0) / 100));
            runningRem.MgO = Math.max(0, runningRem.MgO - nextRate * ((Number(c.mgo) || 0) / 100));
        }
    });

    return nextItems;
}

export function calculateNonIrrigatedNitrogenPlan(
    nitrogenFertilizer: string,
    manualPhysicalRate?: number | null
) {
    const isUrea = nitrogenFertilizer === 'urea';
    const contentPct = isUrea
        ? FERTILIZER_CONTENTS.NITROGEN_IN_UREA
        : FERTILIZER_CONTENTS.NITROGEN_IN_AMMONIUM_NITRATE;

    if (manualPhysicalRate !== undefined) {
        const phys = Math.max(0, Number(manualPhysicalRate ?? 0) || 0);
        const active = Number((phys * (contentPct / 100)).toFixed(1));
        return {
            activeNitrogenKgPerHa: active,
            contentPct,
            physicalRateKgPerHa: Number(phys.toFixed(1)),
            fertilizerId: isUrea ? 'urea' : 'ammonium-nitrate',
        };
    }

    const physicalRateKgPerHa = Number(
        ((NON_IRRIGATED_NITROGEN_ACTIVE_RATE / contentPct) * 100).toFixed(1)
    );
    return {
        activeNitrogenKgPerHa: NON_IRRIGATED_NITROGEN_ACTIVE_RATE,
        contentPct,
        physicalRateKgPerHa,
        fertilizerId: isUrea ? 'urea' : 'ammonium-nitrate',
    };
}

interface FertigationPlanInputs {
    initialNeeds: NutrientNeeds[];
    cultureKey?: string;
    cultureParams: CultureParams;
    springFertilizer: SpringFertilizer;
    nitrogenFertilizer: string;
    potassiumFertilizer?: string;
    manualRate: number | null;
    basicCarryover?: BasicCarryoverToStarter;
    manualFertigationRates?: FertigationManualRates;
    manualMode?: boolean;
}

export const calculateFertigationPlan = ({
    initialNeeds,
    cultureKey,
    cultureParams: _cultureParams,
    springFertilizer,
    nitrogenFertilizer,
    potassiumFertilizer = 'potassium-sulfate',
    manualRate,
    basicCarryover: _basicCarryover,
    manualFertigationRates,
    manualMode = false,
}: FertigationPlanInputs) => {
    const rateToUse = typeof manualRate === 'number' ? manualRate : 0;
    const transferredToFertigation: BasicCarryoverToStarter = { K2O: 0, CaO: 0, MgO: 0 };

    // Starter fertilizer always subtracts its actual supplied N, P2O5, K2O, CaO, MgO directly
    const starterSupplied = calculateStarterSuppliedNutrients(springFertilizer, rateToUse);
    const adjustedNeeds: NutrientNeeds[] = initialNeeds.map(need => {
        const sub =
            need.element === 'N' ? starterSupplied.N
            : need.element === 'P2O5' ? starterSupplied.P2O5
            : need.element === 'K2O' ? starterSupplied.K2O
            : need.element === 'CaO' ? starterSupplied.CaO
            : need.element === 'MgO' ? starterSupplied.MgO
            : 0;
        return { ...need, norm: Number(Math.max(0, need.norm - sub).toFixed(1)) };
    });

    const schedule = cultureKey ? getEffectiveSchedule(cultureKey) : undefined;
    const useManualRates = manualMode || manualFertigationRates !== undefined;

    let totalNitrogenFertilizer = 0;
    let totalPhosphoricAcid = 0;
    let totalPotassiumFertilizer = 0;
    let totalCalciumNitrate = 0;
    let totalMagnesiumSulfate = 0;

    if (useManualRates) {
        totalNitrogenFertilizer = Math.max(0, Number(manualFertigationRates?.nitrogen ?? 0) || 0);
        totalPhosphoricAcid = Math.max(0, Number(manualFertigationRates?.phosphorus ?? 0) || 0);
        totalPotassiumFertilizer = Math.max(0, Number(manualFertigationRates?.potassium ?? 0) || 0);
        totalCalciumNitrate = Math.max(0, Number(manualFertigationRates?.calcium ?? 0) || 0);
        totalMagnesiumSulfate = Math.max(0, Number(manualFertigationRates?.magnesium ?? 0) || 0);
    } else {
        const adjustedTotalsActive = adjustedNeeds.reduce((acc, curr) => {
            if (curr.element === 'N') acc.N = curr.norm;
            if (curr.element === 'P2O5') acc.P = curr.norm;
            if (curr.element === 'K2O') acc.K = curr.norm;
            if (curr.element === 'CaO') acc.Ca = curr.norm;
            if (curr.element === 'MgO') acc.Mg = curr.norm;
            return acc;
        }, { N: 0, P: 0, K: 0, Ca: 0, Mg: 0 });

        const isPotassiumNitrate = potassiumFertilizer === 'potassium-nitrate';
        const potassiumK2oContent = isPotassiumNitrate
            ? FERTILIZER_CONTENTS.K2O_IN_POTASSIUM_NITRATE
            : FERTILIZER_CONTENTS.K2O_IN_POTASSIUM_SULFATE;

        totalPotassiumFertilizer = adjustedTotalsActive.K > 0 
            ? (adjustedTotalsActive.K / potassiumK2oContent) * 100 
            : 0;
            
        totalCalciumNitrate = adjustedTotalsActive.Ca > 0 
            ? (adjustedTotalsActive.Ca / FERTILIZER_CONTENTS.CAO_IN_CALCIUM_NITRATE) * 100 
            : 0;
            
        totalMagnesiumSulfate = adjustedTotalsActive.Mg > 0 
            ? (adjustedTotalsActive.Mg / FERTILIZER_CONTENTS.MGO_IN_MAGNESIUM_SULFATE) * 100 
            : 0;
            
        totalPhosphoricAcid = adjustedTotalsActive.P > 0 
            ? (adjustedTotalsActive.P / FERTILIZER_CONTENTS.P2O5_IN_PHOSPHORIC_ACID) * 100 
            : 0;

        const nitrogenFromCalciumNitrate = totalCalciumNitrate * (FERTILIZER_CONTENTS.N_IN_CALCIUM_NITRATE / 100);
        const nitrogenFromPotassiumNitrate = isPotassiumNitrate
            ? totalPotassiumFertilizer * (FERTILIZER_CONTENTS.N_IN_POTASSIUM_NITRATE / 100)
            : 0;
        const remainingNitrogenNeed = adjustedTotalsActive.N - nitrogenFromCalciumNitrate - nitrogenFromPotassiumNitrate;

        if (remainingNitrogenNeed > 0) {
            const nitrogenContent = nitrogenFertilizer === 'urea'
                ? FERTILIZER_CONTENTS.NITROGEN_IN_UREA
                : FERTILIZER_CONTENTS.NITROGEN_IN_AMMONIUM_NITRATE;
            totalNitrogenFertilizer = (remainingNitrogenNeed / nitrogenContent) * 100;
        }
    }

    const customRows = manualFertigationRates?.customWeeklyPlan;
    const hasCustomWeekly = Array.isArray(customRows) && customRows.length > 0;

    let weeklyPlan: WeeklyFertigationRow[];
    let totals: {
        nitrogen: number;
        phosphorus: number;
        potassium: number;
        calcium: number;
        magnesium: number;
    };

    if (hasCustomWeekly) {
        weeklyPlan = [...customRows]
            .map((row, idx) => {
                const weekNum = Math.max(1, Math.round(Number(row.week) || 1));
                const schedIdx = schedule ? schedule.weeks.indexOf(weekNum) : -1;
                const phase =
                    row.phase ??
                    (schedIdx >= 0 ? schedule?.distribution[schedIdx]?.phase : undefined) ??
                    inferDefaultGrowthStage(idx, customRows.length);
                return {
                    week: weekNum,
                    phase,
                    nitrogen: Math.max(0, Number(row.nitrogen) || 0),
                    phosphorus: Math.max(0, Number(row.phosphorus) || 0),
                    potassium: Math.max(0, Number(row.potassium) || 0),
                    calcium: Math.max(0, Number(row.calcium) || 0),
                    magnesium: Math.max(0, Number(row.magnesium) || 0),
                };
            })
            .sort((a, b) => a.week - b.week);
        totals = sumWeeklyPlanTotals(weeklyPlan);
    } else {
        weeklyPlan = schedule
            ? schedule.distribution
                  .map((dist, index) => {
                      if (index >= schedule.weeks.length) return null;
                      const weekData: WeeklyFertigationRow = {
                          week: schedule.weeks[index],
                          phase: dist.phase ?? inferDefaultGrowthStage(index, schedule.distribution.length),
                          nitrogen: totalNitrogenFertilizer * dist.N,
                          phosphorus: totalPhosphoricAcid * dist.P,
                          potassium: totalPotassiumFertilizer * dist.K,
                          calcium: totalCalciumNitrate * dist.Ca,
                          magnesium: totalMagnesiumSulfate * dist.Mg,
                      };
                      const hasValues =
                          weekData.nitrogen > 0.01 ||
                          weekData.phosphorus > 0.01 ||
                          weekData.potassium > 0.01 ||
                          weekData.calcium > 0.01 ||
                          weekData.magnesium > 0.01;
                      return hasValues ? weekData : null;
                  })
                  .filter((w): w is WeeklyFertigationRow => w !== null)
            : [];

        totals = {
            nitrogen: totalNitrogenFertilizer,
            phosphorus: totalPhosphoricAcid,
            potassium: totalPotassiumFertilizer,
            calcium: totalCalciumNitrate,
            magnesium: totalMagnesiumSulfate,
        };
    }

    const suppliedActive = calculateManualFertigationSupplied(
        totals,
        nitrogenFertilizer,
        potassiumFertilizer
    );

    return { weeklyPlan, totals, suppliedActive, adjustedNeeds, transferredToFertigation };
};
