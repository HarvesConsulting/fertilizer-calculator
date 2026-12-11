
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
    FertigationManualRates,
    FormData,
    TopdressingItem,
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
    const phVal = parseFloat(formData.ph || '7.0');
    const needsAmendment = !isNaN(phVal) && phVal <= 6.8;

    let displayNeeds = basicNeeds.map(n => ({ ...n }));
    if (selectedAmendment && needsAmendment) {
        const amendRateTons = getEffectiveAmendmentRateTons(formData);
        const amendSupplied = calculateAmendmentSuppliedNutrients(selectedAmendment, amendRateTons);
        if (amendSupplied.CaO > 0 || amendSupplied.MgO > 0) {
            if (manualMode) {
                supplied.CaO += amendSupplied.CaO;
                supplied.MgO += amendSupplied.MgO;
            }
            displayNeeds = displayNeeds.map(need => {
                if (need.element === 'CaO') return { ...need, norm: Math.round(Math.max(0, need.norm - amendSupplied.CaO)) };
                if (need.element === 'MgO') return { ...need, norm: Math.round(Math.max(0, need.norm - amendSupplied.MgO)) };
                return need;
            });
        }
    }

    let finalNeeds = displayNeeds;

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
                if (need.element === 'P2O5') return { ...need, norm: Math.round(Math.max(0, need.norm - supP)) };
                if (need.element === 'K2O') return { ...need, norm: Math.round(Math.max(0, need.norm - supK)) };
                if (need.element === 'CaO') return { ...need, norm: Math.round(Math.max(0, need.norm - supCa)) };
                if (need.element === 'MgO') return { ...need, norm: Math.round(Math.max(0, need.norm - supMg)) };
                return need;
            });
        }
    }

    let resolvedCatalog: FertilizerCatalogItem[] | null = catalog || null;
    const simpleElements: ('P2O5' | 'K2O' | 'CaO' | 'MgO')[] = ['P2O5', 'K2O', 'CaO', 'MgO'];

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

            if (sel?.catalogId) {
                if (!resolvedCatalog) resolvedCatalog = loadCatalogFromStorage();
                const catItem = resolvedCatalog.find(c => c.id === sel.catalogId);
                if (catItem) {
                    if (catItem.composition.n > 0) supplied.N += fertRate * (catItem.composition.n / 100);
                    if (element !== 'P2O5' && catItem.composition.p2o5 > 0) supplied.P2O5 += fertRate * (catItem.composition.p2o5 / 100);
                    if (element !== 'K2O' && catItem.composition.k2o > 0) supplied.K2O += fertRate * (catItem.composition.k2o / 100);
                    if (element !== 'CaO' && catItem.composition.cao > 0) supplied.CaO += fertRate * (catItem.composition.cao / 100);
                    if (element !== 'MgO' && catItem.composition.mgo > 0) supplied.MgO += fertRate * (catItem.composition.mgo / 100);
                }
            } else if (element === 'P2O5' && selectedPct === '52') {
                supplied.N += fertRate * 0.12;
            } else if (element === 'CaO' && selectedPct === '26') {
                supplied.N += fertRate * 0.155;
            }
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

        if (sel?.catalogId) {
            if (!resolvedCatalog) resolvedCatalog = loadCatalogFromStorage();
            const catItem = resolvedCatalog.find(c => c.id === sel.catalogId);
            if (catItem) {
                if (catItem.composition.n > 0) supplied.N += fertRate * (catItem.composition.n / 100);
                if (element !== 'P2O5' && catItem.composition.p2o5 > 0) supplied.P2O5 += fertRate * (catItem.composition.p2o5 / 100);
                if (element !== 'K2O' && catItem.composition.k2o > 0) supplied.K2O += fertRate * (catItem.composition.k2o / 100);
                if (element !== 'CaO' && catItem.composition.cao > 0) supplied.CaO += fertRate * (catItem.composition.cao / 100);
                if (element !== 'MgO' && catItem.composition.mgo > 0) supplied.MgO += fertRate * (catItem.composition.mgo / 100);
            }
        } else if (element === 'P2O5' && selectedPct === '52') {
            supplied.N += fertRate * 0.12;
        } else if (element === 'CaO' && selectedPct === '26') {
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
        const amendRateTons = getEffectiveAmendmentRateTons(formData);
        const amendSupplied = calculateAmendmentSuppliedNutrients(selectedAmendment, amendRateTons);
        if (amendSupplied.CaO > 0 || amendSupplied.MgO > 0) {
            displayNeeds = displayNeeds.map(need => {
                if (need.element === 'CaO') return { ...need, norm: Math.round(Math.max(0, need.norm - amendSupplied.CaO)) };
                if (need.element === 'MgO') return { ...need, norm: Math.round(Math.max(0, need.norm - amendSupplied.MgO)) };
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
export const FERTILIZER_CONTENTS = {
    NITROGEN_IN_AMMONIUM_NITRATE: 34, // N
    NITROGEN_IN_UREA: 46,             // N
    P2O5_IN_PHOSPHORIC_ACID: 68,      // P2O5 (approximate for commercial grade)
    K2O_IN_POTASSIUM_SULFATE: 52,     // K2O
    K2O_IN_POTASSIUM_NITRATE: 46,     // K2O (13.5% N)
    N_IN_POTASSIUM_NITRATE: 13.5,     // N
    CAO_IN_CALCIUM_NITRATE: 26,       // CaO
    N_IN_CALCIUM_NITRATE: 15.5,       // N
    MGO_IN_MAGNESIUM_SULFATE: 16,     // MgO
    NITROGEN_IN_CALCIUM_NITRATE_PERCENT: 0.15,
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
    const isFertigationActive = hasN || hasK;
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

    // Effective P, Ca, Mg, K (respecting manual overrides)
    const effP = overrides.phosphorus
        ? Math.max(0, Number(currentRates?.phosphorus ?? 0) || 0)
        : isFertigationActive
          ? sugP
          : 0;
    const effCa = overrides.calcium
        ? Math.max(0, Number(currentRates?.calcium ?? 0) || 0)
        : isFertigationActive
          ? sugCa
          : 0;
    const effMg = overrides.magnesium
        ? Math.max(0, Number(currentRates?.magnesium ?? 0) || 0)
        : isFertigationActive
          ? sugMg
          : 0;
    const effK = overrides.potassium
        ? Math.max(0, Number(currentRates?.potassium ?? 0) || 0)
        : hasK
          ? sugK
          : 0;

    // 2. Nitrogen auto suggestion accounts for secondary N from effective Ca(NO3)2 & KNO3
    const nFromCa = effCa * (FERTILIZER_CONTENTS.N_IN_CALCIUM_NITRATE / 100);
    const nFromK = isKNO3 ? effK * (FERTILIZER_CONTENTS.N_IN_POTASSIUM_NITRATE / 100) : 0;
    const remNForNFert = Math.max(0, remainingNeeds.N - nFromCa - nFromK);
    const sugN = hasN && remNForNFert > 0
        ? round1((remNForNFert / nContent) * 100)
        : 0;

    const effN = overrides.nitrogen
        ? Math.max(0, Number(currentRates?.nitrogen ?? 0) || 0)
        : hasN
          ? sugN
          : 0;

    const nextRates: FertigationManualRates = {
        nitrogen: hasN || overrides.nitrogen ? effN : null,
        phosphorus: isFertigationActive || overrides.phosphorus ? effP : null,
        potassium: hasK || overrides.potassium ? effK : null,
        calcium: isFertigationActive || overrides.calcium ? effCa : null,
        magnesium: isFertigationActive || overrides.magnesium ? effMg : null,
        manualOverrides: Object.keys(overrides).length > 0 ? { ...overrides } : undefined,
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
    cultureKey: string;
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
    cultureParams,
    springFertilizer,
    nitrogenFertilizer,
    potassiumFertilizer = 'potassium-sulfate',
    manualRate,
    basicCarryover,
    manualFertigationRates,
    manualMode = false,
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

    if (!manualMode && ((springFertilizer.enabled && rateToUse > 0) || hasCarryover)) {
        const starterActive = springFertilizer.enabled && rateToUse > 0;
        const kSupplied = starterActive ? rateToUse * (parseFloat(springFertilizer.k || '0') / 100) : 0;
        const caSupplied = starterActive ? rateToUse * (parseFloat(springFertilizer.ca || '0') / 100) : 0;
        const mgSupplied = starterActive ? rateToUse * (parseFloat(springFertilizer.mg || '0') / 100) : 0;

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
    } else if (manualMode) {
        // In manual mode, starter subtracts directly from remaining needs for all 5 elements
        const starterSupplied = calculateStarterSuppliedNutrients(springFertilizer, rateToUse);
        adjustedNeeds = initialNeeds.map(need => {
            const sub =
                need.element === 'N' ? starterSupplied.N
                : need.element === 'P2O5' ? starterSupplied.P2O5
                : need.element === 'K2O' ? starterSupplied.K2O
                : need.element === 'CaO' ? starterSupplied.CaO
                : need.element === 'MgO' ? starterSupplied.MgO
                : 0;
            return { ...need, norm: Number(Math.max(0, need.norm - sub).toFixed(1)) };
        });
    }

    const schedule = getEffectiveSchedule(cultureKey);
    const useManualRates = manualMode || manualFertigationRates !== undefined;

    if (!schedule) {
        const totals = useManualRates
            ? {
                nitrogen: Math.max(0, Number(manualFertigationRates?.nitrogen ?? 0) || 0),
                phosphorus: Math.max(0, Number(manualFertigationRates?.phosphorus ?? 0) || 0),
                potassium: Math.max(0, Number(manualFertigationRates?.potassium ?? 0) || 0),
                calcium: Math.max(0, Number(manualFertigationRates?.calcium ?? 0) || 0),
                magnesium: Math.max(0, Number(manualFertigationRates?.magnesium ?? 0) || 0),
            }
            : { nitrogen: 0, phosphorus: 0, potassium: 0, calcium: 0, magnesium: 0 };
        const suppliedActive = calculateManualFertigationSupplied(
            totals,
            nitrogenFertilizer,
            potassiumFertilizer
        );
        return {
            weeklyPlan: [],
            totals,
            suppliedActive,
            adjustedNeeds,
            transferredToFertigation,
        };
    }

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

        const nitrogenFromCalciumNitrate = totalCalciumNitrate * 0.155;
        const nitrogenFromPotassiumNitrate = isPotassiumNitrate ? totalPotassiumFertilizer * 0.135 : 0;
        const remainingNitrogenNeed = adjustedTotalsActive.N - nitrogenFromCalciumNitrate - nitrogenFromPotassiumNitrate;

        if (remainingNitrogenNeed > 0) {
            const nitrogenContent = nitrogenFertilizer === 'ammonium-nitrate' 
                ? FERTILIZER_CONTENTS.NITROGEN_IN_AMMONIUM_NITRATE 
                : FERTILIZER_CONTENTS.NITROGEN_IN_UREA;
            totalNitrogenFertilizer = (remainingNitrogenNeed / nitrogenContent) * 100;
        }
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

    const suppliedActive = calculateManualFertigationSupplied(
        totals,
        nitrogenFertilizer,
        potassiumFertilizer
    );

    return { weeklyPlan, totals, suppliedActive, adjustedNeeds, transferredToFertigation };
};
