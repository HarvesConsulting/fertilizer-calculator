
import { getEffectiveSchedule } from './cropReferenceStorage';
import { AMENDMENT_EFFECTS } from '../constants';
import { loadCatalogFromStorage } from '../data/fertilizerDatabases';
import type {
    NutrientNeeds,
    CultureParams,
    SpringFertilizer,
    ComplexFertilizer,
    BasicFertilizerSelections,
    FertilizerCatalogItem,
    FormData,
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
    P2O5: '19',
    K2O: '60',
    CaO: '35',
    MgO: '16',
};

/**
 * Calculates the automatic application rate (kg/ha) of a basic complex fertilizer.
 * Primary rule: cover the soil K2O deficit (if K2O deficit > 0 and fertilizer contains K2O).
 * Fallback (when K2O deficit is 0 or fertilizer has 0% K2O): cover P2O5 first, then CaO/MgO.
 */
export const calculateBasicComplexAutoRate = (
    complexFertilizer: ComplexFertilizer | undefined,
    displayNeeds: NutrientNeeds[]
): number => {
    if (!complexFertilizer?.enabled) return 0;

    const kNeed = displayNeeds.find(n => n.element === 'K2O')?.norm ?? 0;
    const kPct = parseFloat(complexFertilizer.k2o || '0') || 0;
    if (kNeed > 0 && kPct > 0) {
        return Math.round((kNeed / kPct) * 100);
    }

    const pNeed = displayNeeds.find(n => n.element === 'P2O5')?.norm ?? 0;
    const pPct = parseFloat(complexFertilizer.p2o5 || '0') || 0;
    if (pNeed > 0 && pPct > 0) {
        return Math.round((pNeed / pPct) * 100);
    }

    const fallbackMap: Record<string, number> = {
        CaO: parseFloat(complexFertilizer.cao || '0') || 0,
        MgO: parseFloat(complexFertilizer.mg || '0') || 0,
    };
    let maxFallbackRate = 0;
    displayNeeds.forEach(need => {
        const pct = fallbackMap[need.element];
        if (need.norm > 0 && pct > 0) {
            const req = (need.norm / pct) * 100;
            if (req > maxFallbackRate) maxFallbackRate = req;
        }
    });
    return maxFallbackRate > 0 ? Math.round(maxFallbackRate) : 0;
};

export const calculateBasicSuppliedNutrients = ({
    basicNeeds,
    formData,
    selectedAmendment = '',
    complexFertilizer,
    basicFertilizers = {},
    catalog,
}: {
    basicNeeds: NutrientNeeds[];
    formData: Partial<FormData>;
    selectedAmendment?: string;
    complexFertilizer?: ComplexFertilizer;
    basicFertilizers?: BasicFertilizerSelections;
    catalog?: FertilizerCatalogItem[];
}): SuppliedNutrients => {
    const supplied: SuppliedNutrients = { N: 0, P2O5: 0, K2O: 0, CaO: 0, MgO: 0 };
    const phVal = parseFloat(formData.ph || '7.0');
    const needsAmendment = !isNaN(phVal) && phVal <= 6.8;

    let displayNeeds = basicNeeds.map(n => ({ ...n }));
    if (selectedAmendment && needsAmendment) {
        const effect = AMENDMENT_EFFECTS[selectedAmendment as keyof typeof AMENDMENT_EFFECTS];
        if (effect) {
            const amendRateTons = Math.round((7 - phVal) * 5);
            const caFromAmend = effect.calcium * amendRateTons;
            const mgFromAmend = effect.magnesium * amendRateTons;
            displayNeeds = displayNeeds.map(need => {
                if (need.element === 'CaO') return { ...need, norm: Math.round(Math.max(0, need.norm - caFromAmend)) };
                if (need.element === 'MgO') return { ...need, norm: Math.round(Math.max(0, need.norm - mgFromAmend)) };
                return need;
            });
        }
    }

    let finalNeeds = displayNeeds;

    if (complexFertilizer?.enabled) {
        const parsedManual = parseFloat(complexFertilizer.rate || '0');
        let rate = !isNaN(parsedManual) && parsedManual > 0 ? parsedManual : 0;
        if (!complexFertilizer.isManualRate && rate <= 0) {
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
                if (need.element === 'P2O5') return { ...need, norm: Math.round(Math.max(0, need.norm - supP)) };
                if (need.element === 'K2O') return { ...need, norm: Math.round(Math.max(0, need.norm - supK)) };
                if (need.element === 'CaO') return { ...need, norm: Math.round(Math.max(0, need.norm - supCa)) };
                if (need.element === 'MgO') return { ...need, norm: Math.round(Math.max(0, need.norm - supMg)) };
                return need;
            });
        }
    }

    let resolvedCatalog: FertilizerCatalogItem[] | null = catalog || null;

    finalNeeds.forEach(need => {
        if (need.element === 'Меліорант' || need.norm <= 0) return;
        const hasExplicitSelection = Object.prototype.hasOwnProperty.call(basicFertilizers, need.element);
        const sel = hasExplicitSelection ? basicFertilizers[need.element] : undefined;
        if (sel?.skipBasic) return;
        const selectedPct = hasExplicitSelection
            ? (sel?.selectedFertilizer || '')
            : (DEFAULT_SIMPLE_BASIC_FERTILIZERS[need.element] || '');
        const pctNum = parseFloat(selectedPct);
        if (!pctNum || pctNum <= 0) return;

        const hasManualRate = sel && sel.manualRate !== undefined;
        const fertRate = hasManualRate
            ? Math.max(0, sel.manualRate ?? 0)
            : Math.round((need.norm / pctNum) * 100);
        if (fertRate <= 0) return;

        const targetSupplied = hasManualRate ? fertRate * (pctNum / 100) : need.norm;

        if (need.element === 'P2O5') supplied.P2O5 += targetSupplied;
        if (need.element === 'K2O') supplied.K2O += targetSupplied;
        if (need.element === 'CaO') supplied.CaO += targetSupplied;
        if (need.element === 'MgO') supplied.MgO += targetSupplied;

        if (sel?.catalogId) {
            if (!resolvedCatalog) resolvedCatalog = loadCatalogFromStorage();
            const catItem = resolvedCatalog.find(c => c.id === sel.catalogId);
            if (catItem) {
                if (catItem.composition.n > 0) supplied.N += fertRate * (catItem.composition.n / 100);
                if (need.element !== 'P2O5' && catItem.composition.p2o5 > 0) supplied.P2O5 += fertRate * (catItem.composition.p2o5 / 100);
                if (need.element !== 'K2O' && catItem.composition.k2o > 0) supplied.K2O += fertRate * (catItem.composition.k2o / 100);
                if (need.element !== 'CaO' && catItem.composition.cao > 0) supplied.CaO += fertRate * (catItem.composition.cao / 100);
                if (need.element !== 'MgO' && catItem.composition.mgo > 0) supplied.MgO += fertRate * (catItem.composition.mgo / 100);
            }
        } else if (need.element === 'P2O5' && selectedPct === '52') {
            supplied.N += fertRate * 0.12;
        } else if (need.element === 'CaO' && selectedPct === '26') {
            supplied.N += fertRate * 0.155;
        }
    });

    return supplied;
};

/**
 * Calculates how much required K2O, CaO, and MgO from basic soil application
 * was NOT applied in basic fertilization (skipped or partially applied),
 * so that the uncovered deficit is transferred to the starter fertilizer
 * (and any remainder not covered by starter is transferred to fertigation).
 */
export const calculateBasicCarryoverToStarter = ({
    basicNeeds,
    formData,
    selectedAmendment = '',
    complexFertilizer,
    basicFertilizers = {},
}: {
    basicNeeds: NutrientNeeds[];
    formData: Partial<FormData>;
    selectedAmendment?: string;
    complexFertilizer?: ComplexFertilizer;
    basicFertilizers?: BasicFertilizerSelections;
}): BasicCarryoverToStarter => {
    const carryover: BasicCarryoverToStarter = { K2O: 0, CaO: 0, MgO: 0 };
    const phVal = parseFloat(formData.ph || '7.0');
    const needsAmendment = !isNaN(phVal) && phVal <= 6.8;

    let displayNeeds = basicNeeds.map(n => ({ ...n }));
    if (selectedAmendment && needsAmendment) {
        const effect = AMENDMENT_EFFECTS[selectedAmendment as keyof typeof AMENDMENT_EFFECTS];
        if (effect) {
            const amendRateTons = Math.round((7 - phVal) * 5);
            const caFromAmend = effect.calcium * amendRateTons;
            const mgFromAmend = effect.magnesium * amendRateTons;
            displayNeeds = displayNeeds.map(need => {
                if (need.element === 'CaO') return { ...need, norm: Math.round(Math.max(0, need.norm - caFromAmend)) };
                if (need.element === 'MgO') return { ...need, norm: Math.round(Math.max(0, need.norm - mgFromAmend)) };
                return need;
            });
        }
    }

    let finalNeeds = displayNeeds;

    if (complexFertilizer?.enabled) {
        const parsedManual = parseFloat(complexFertilizer.rate || '0');
        let rate = !isNaN(parsedManual) && parsedManual > 0 ? parsedManual : 0;
        if (!complexFertilizer.isManualRate && rate <= 0) {
            rate = calculateBasicComplexAutoRate(complexFertilizer, displayNeeds);
        }

        if (rate > 0) {
            const supP = rate * ((parseFloat(complexFertilizer.p2o5 || '0') || 0) / 100);
            const supK = rate * ((parseFloat(complexFertilizer.k2o || '0') || 0) / 100);
            const supCa = rate * ((parseFloat(complexFertilizer.cao || '0') || 0) / 100);
            const supMg = rate * ((parseFloat(complexFertilizer.mg || '0') || 0) / 100);

            finalNeeds = displayNeeds.map(need => {
                if (need.element === 'P2O5') return { ...need, norm: Math.round(Math.max(0, need.norm - supP)) };
                if (need.element === 'K2O') return { ...need, norm: Math.round(Math.max(0, need.norm - supK)) };
                if (need.element === 'CaO') return { ...need, norm: Math.round(Math.max(0, need.norm - supCa)) };
                if (need.element === 'MgO') return { ...need, norm: Math.round(Math.max(0, need.norm - supMg)) };
                return need;
            });
        }
    }

    (['K2O', 'CaO', 'MgO'] as const).forEach(element => {
        const need = finalNeeds.find(n => n.element === element);
        if (!need || need.norm <= 0) return;

        const hasExplicitSelection = Object.prototype.hasOwnProperty.call(basicFertilizers, element);
        if (!hasExplicitSelection) {
            // Backwards compatibility: default simple fertilizer is assumed applied
            return;
        }

        const sel = basicFertilizers[element];
        const selectedPct = sel?.selectedFertilizer || '';
        const pctNum = parseFloat(selectedPct);

        if (sel?.skipBasic || !pctNum || pctNum <= 0) {
            carryover[element] = Number(need.norm.toFixed(1));
            return;
        }

        if (sel && sel.manualRate !== undefined) {
            const fertRate = Math.max(0, sel.manualRate ?? 0);
            const supplied = fertRate * (pctNum / 100);
            const deficit = Math.max(0, need.norm - supplied);
            carryover[element] = deficit >= 0.5 ? Number(deficit.toFixed(1)) : 0;
        }
    });

    return carryover;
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

// Fertilizer content percentages for fertigation
const FERTILIZER_CONTENTS = {
    NITROGEN_IN_AMMONIUM_NITRATE: 34, // N
    NITROGEN_IN_UREA: 46,             // N
    P2O5_IN_PHOSPHORIC_ACID: 68,      // P2O5 (approximate for commercial grade)
    K2O_IN_POTASSIUM_SULFATE: 52,     // K2O
    K2O_IN_POTASSIUM_NITRATE: 46,     // K2O (13.5% N)
    CAO_IN_CALCIUM_NITRATE: 26,       // CaO
    MGO_IN_MAGNESIUM_SULFATE: 16,     // MgO
    NITROGEN_IN_CALCIUM_NITRATE_PERCENT: 0.15 // 15.5% N typically, using 0.15 for calculation ratio relative to CaO weight if needed, but here logic is different
};

export const NON_IRRIGATED_CARROT_KEY = 'Морква (без поливу)';
export const NON_IRRIGATED_NITROGEN_ACTIVE_RATE = 50;

export function isNonIrrigatedTopdressingCrop(cultureKey: string): boolean {
    return cultureKey === NON_IRRIGATED_CARROT_KEY;
}

export function calculateNonIrrigatedNitrogenPlan(nitrogenFertilizer: string) {
    const isUrea = nitrogenFertilizer === 'urea';
    const contentPct = isUrea
        ? FERTILIZER_CONTENTS.NITROGEN_IN_UREA
        : FERTILIZER_CONTENTS.NITROGEN_IN_AMMONIUM_NITRATE;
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

// Nitrogen content in Calcium Nitrate relative to total weight is approx 15.5%
// But in our logic we calculate N supplied based on Calcium Nitrate amount determined by CaO need.
// Calcium Nitrate (15.5-0-0 + 26.5 CaO).
// Ratio N/CaO = 15.5 / 26.5 ≈ 0.58. 
// The previous code used `totalCalciumNitrate * 0.15`. Let's verify.
// If we have 100kg Calcium Nitrate -> 26kg CaO and 15.5kg N.
// Code was: `const nitrogenFromCalciumNitrate = totalCalciumNitrate * 0.15;` 
// This assumes 15% Nitrogen in Calcium Nitrate.

interface FertigationPlanInputs {
    initialNeeds: NutrientNeeds[];
    cultureKey: string;
    cultureParams: CultureParams;
    springFertilizer: SpringFertilizer;
    nitrogenFertilizer: string;
    potassiumFertilizer?: string;
    manualRate: number | null;
    basicCarryover?: BasicCarryoverToStarter;
}

export const calculateFertigationPlan = ({
    initialNeeds,
    cultureKey,
    cultureParams,
    springFertilizer,
    nitrogenFertilizer,
    potassiumFertilizer = 'potassium-sulfate',
    manualRate,
    basicCarryover,
}: FertigationPlanInputs) => {

    const { calciumFactor, magnesiumFactor } = cultureParams;
    const initialKNeed = initialNeeds.find(n => n.element === 'K2O')?.norm ?? 0;
    const initialCaNeed = initialNeeds.find(n => n.element === 'CaO')?.norm ?? (initialKNeed * calciumFactor);
    const initialMgNeed = initialNeeds.find(n => n.element === 'MgO')?.norm ?? (initialKNeed * magnesiumFactor);
    
    let adjustedNeeds: NutrientNeeds[] = [...initialNeeds];
    const rateToUse = typeof manualRate === 'number' ? manualRate : 0;
    const carryoverK = Math.max(0, basicCarryover?.K2O || 0);
    const carryoverCa = Math.max(0, basicCarryover?.CaO || 0);
    const carryoverMg = Math.max(0, basicCarryover?.MgO || 0);
    const hasCarryover = carryoverK > 0 || carryoverCa > 0 || carryoverMg > 0;
    const transferredToFertigation: BasicCarryoverToStarter = { K2O: 0, CaO: 0, MgO: 0 };

    if ((springFertilizer.enabled && rateToUse > 0) || hasCarryover) {
        const starterActive = springFertilizer.enabled && rateToUse > 0;
        const kSupplied = starterActive ? rateToUse * (parseFloat(springFertilizer.k || '0') / 100) : 0;
        const caSupplied = starterActive ? rateToUse * (parseFloat(springFertilizer.ca || '0') / 100) : 0;
        const mgSupplied = starterActive ? rateToUse * (parseFloat(springFertilizer.mg || '0') / 100) : 0;

        // Starter nutrients first cover any basic deficit carried over from basic application.
        // Surplus reduces fertigation; any remaining uncovered deficit (especially CaO & MgO, or K2O)
        // is transferred directly into the fertigation program.
        const kSurplusForFert = Math.max(0, kSupplied - carryoverK);
        const kUnmetToFert = Math.max(0, carryoverK - kSupplied);
        const caSurplusForFert = Math.max(0, caSupplied - carryoverCa);
        const caUnmetToFert = Math.max(0, carryoverCa - caSupplied);
        const mgSurplusForFert = Math.max(0, mgSupplied - carryoverMg);
        const mgUnmetToFert = Math.max(0, carryoverMg - mgSupplied);

        transferredToFertigation.K2O = Number(kUnmetToFert.toFixed(1));
        transferredToFertigation.CaO = Number(caUnmetToFert.toFixed(1));
        transferredToFertigation.MgO = Number(mgUnmetToFert.toFixed(1));

        const reducedBaseK = Math.max(0, initialKNeed - kSurplusForFert);
        const kReduced = Math.max(0, initialKNeed - reducedBaseK);
        const adjustedKNorm = reducedBaseK + kUnmetToFert;

        const finalCaNorm = Math.max(0, initialCaNeed - kReduced * calciumFactor - caSurplusForFert) + caUnmetToFert;
        const finalMgNorm = Math.max(0, initialMgNeed - kReduced * magnesiumFactor - mgSurplusForFert) + mgUnmetToFert;

        adjustedNeeds = initialNeeds.map(need => {
            if (need.element === 'K2O') return { ...need, norm: Number(adjustedKNorm.toFixed(1)) };
            if (need.element === 'CaO') return { ...need, norm: Number(Math.max(0, finalCaNorm).toFixed(1)) };
            if (need.element === 'MgO') return { ...need, norm: Number(Math.max(0, finalMgNorm).toFixed(1)) };
            return need;
        });
    }

    const schedule = getEffectiveSchedule(cultureKey);
    if (!schedule) {
         return {
             weeklyPlan: [],
             totals: { nitrogen: 0, phosphorus: 0, potassium: 0, calcium: 0, magnesium: 0 },
             adjustedNeeds,
             transferredToFertigation,
         };
    }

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

    const totalPotassiumFertilizer = adjustedTotalsActive.K > 0 
        ? (adjustedTotalsActive.K / potassiumK2oContent) * 100 
        : 0;
        
    const totalCalciumNitrate = adjustedTotalsActive.Ca > 0 
        ? (adjustedTotalsActive.Ca / FERTILIZER_CONTENTS.CAO_IN_CALCIUM_NITRATE) * 100 
        : 0;
        
    const totalMagnesiumSulfate = adjustedTotalsActive.Mg > 0 
        ? (adjustedTotalsActive.Mg / FERTILIZER_CONTENTS.MGO_IN_MAGNESIUM_SULFATE) * 100 
        : 0;
        
    const totalPhosphoricAcid = adjustedTotalsActive.P > 0 
        ? (adjustedTotalsActive.P / FERTILIZER_CONTENTS.P2O5_IN_PHOSPHORIC_ACID) * 100 
        : 0;

    // Calculate Nitrogen supplied by Calcium Nitrate (typically ~15.5% N) and Potassium Nitrate (13.5% N)
    const nitrogenFromCalciumNitrate = totalCalciumNitrate * 0.155;
    const nitrogenFromPotassiumNitrate = isPotassiumNitrate ? totalPotassiumFertilizer * 0.135 : 0;
    
    const remainingNitrogenNeed = adjustedTotalsActive.N - nitrogenFromCalciumNitrate - nitrogenFromPotassiumNitrate;

    let totalNitrogenFertilizer = 0;
    if (remainingNitrogenNeed > 0) {
        const nitrogenContent = nitrogenFertilizer === 'ammonium-nitrate' 
            ? FERTILIZER_CONTENTS.NITROGEN_IN_AMMONIUM_NITRATE 
            : FERTILIZER_CONTENTS.NITROGEN_IN_UREA;
        totalNitrogenFertilizer = (remainingNitrogenNeed / nitrogenContent) * 100;
    }
    
    const weeklyPlan = schedule.distribution.map((dist, index) => {
        if (index >= schedule.weeks.length) return null;
        const weekData = {
            week: schedule.weeks[index],
            nitrogen: totalNitrogenFertilizer * dist.N,
            phosphorus: totalPhosphoricAcid * dist.P,
            potassium: totalPotassiumFertilizer * dist.K,
            calcium: totalCalciumNitrate * dist.Ca,
            magnesium: totalMagnesiumSulfate * dist.Mg,
        };
        const hasValues = Object.values(weekData).slice(1).some(v => v > 0.01);
        return hasValues ? weekData : null;
    }).filter(Boolean);

    const totals = {
        nitrogen: totalNitrogenFertilizer,
        phosphorus: totalPhosphoricAcid,
        potassium: totalPotassiumFertilizer,
        calcium: totalCalciumNitrate,
        magnesium: totalMagnesiumSulfate,
    };

    return { weeklyPlan, totals, adjustedNeeds, transferredToFertigation };
};
