import React, { useState, useMemo, useEffect } from 'react';
import type {
    NutrientNeeds,
    FormData,
    BasicFertilizerSelections,
    ComplexFertilizer,
    FertilizerCatalogItem,
} from '../types';
import { AMENDMENTS, SIMPLE_FERTILIZERS } from '../constants';
import { Language, t } from '../i18n';
import { isChlorideFertilizer, loadCatalogFromStorage } from '../data/fertilizerDatabases';
import {
    CATALOG_UPDATED_EVENT,
    findMatchingCatalogFertilizer,
} from '../utils/catalogStorage';
import { AddCatalogFertilizerModal } from './AddCatalogFertilizerModal';
import { RateSliderInput } from './RateSliderInput';
import {
    calculateAmendmentSuppliedNutrients,
    calculateBasicComplexAutoRate,
    getAutoAmendmentRateTons,
    getEffectiveAmendmentRateTons,
    type NutrientElementKey,
} from '../utils/fertigationCalculator';

interface BasicApplicationCalculatorProps {
    needs: NutrientNeeds[];
    formData: FormData;
    selections: BasicFertilizerSelections;
    onSelectionsChange: React.Dispatch<React.SetStateAction<BasicFertilizerSelections>>;
    amendment: string;
    onAmendmentChange: React.Dispatch<React.SetStateAction<string>>;
    onAmendmentRateChange?: (rate: string | undefined) => void;
    complexFertilizer: ComplexFertilizer;
    onComplexFertilizerChange: React.Dispatch<React.SetStateAction<ComplexFertilizer>>;
    onBasicInteraction?: (affectedElements: NutrientElementKey[]) => void;
    readOnly?: boolean;
    manualMode?: boolean;
    lang: Language;
}

type SimpleBasicElement = 'N' | 'P2O5' | 'K2O' | 'CaO' | 'MgO';

const ELEMENT_META: Record<SimpleBasicElement, { label: string; color: string }> = {
    N: { label: 'N', color: 'text-emerald-700 dark:text-emerald-400' },
    P2O5: { label: 'P₂O₅', color: 'text-amber-700 dark:text-amber-400' },
    K2O: { label: 'K₂O', color: 'text-purple-700 dark:text-purple-400' },
    CaO: { label: 'CaO', color: 'text-sky-700 dark:text-sky-400' },
    MgO: { label: 'MgO', color: 'text-teal-700 dark:text-teal-400' },
};

function getElementPctFromCatalog(item: FertilizerCatalogItem, element: string): number {
    if (element === 'N') return item.composition.n || 0;
    if (element === 'P2O5') return item.composition.p2o5 || 0;
    if (element === 'K2O') return item.composition.k2o || 0;
    if (element === 'CaO') return item.composition.cao || 0;
    if (element === 'MgO') return item.composition.mgo || 0;
    return 0;
}

function formatNum(val: number, decimals = 1): string {
    const r = Math.round(val * Math.pow(10, decimals)) / Math.pow(10, decimals);
    return Number.isInteger(r) ? String(r) : r.toFixed(decimals);
}

export const BasicApplicationCalculator: React.FC<BasicApplicationCalculatorProps> = ({
    needs,
    formData,
    selections,
    onSelectionsChange,
    amendment,
    onAmendmentChange,
    onAmendmentRateChange,
    complexFertilizer,
    onComplexFertilizerChange,
    onBasicInteraction,
    readOnly = false,
    manualMode = true,
    lang,
}) => {
    const loc: 'uk' | 'en' | 'es' = lang === 'uk' ? 'uk' : lang === 'es' ? 'es' : 'en';
    const [catalog, setCatalog] = useState<FertilizerCatalogItem[]>(() => loadCatalogFromStorage());
    const [addModalState, setAddModalState] = useState<{
        open: boolean;
        target: 'complex' | string;
        initialComposition?: Partial<FertilizerCatalogItem['composition']>;
        initialName?: string;
        mandatoryReason?: string;
    }>({ open: false, target: 'complex' });

    useEffect(() => {
        const reload = () => setCatalog(loadCatalogFromStorage());
        window.addEventListener(CATALOG_UPDATED_EVENT, reload);
        return () => window.removeEventListener(CATALOG_UPDATED_EVENT, reload);
    }, []);

    const fieldArea = useMemo(() => {
        const parsed = parseFloat(formData.fieldArea);
        return !isNaN(parsed) && parsed > 0 ? parsed : 1;
    }, [formData.fieldArea]);

    const phVal = parseFloat(formData.ph || '7.0');
    const needsAmendment = !isNaN(phVal) && phVal <= 6.8;
    const autoAmendmentRateTons = getAutoAmendmentRateTons(formData.ph);
    const hasManualAmendmentRate =
        formData.amendmentRate !== undefined && formData.amendmentRate.trim() !== '';
    const amendmentRateTons = getEffectiveAmendmentRateTons(formData);

    // Catalog filters
    const complexCatalogOptions = useMemo(
        () =>
            catalog.filter(
                (item) =>
                    item.applicationMethod !== 'fertigation' &&
                    item.category !== 'amendment' &&
                    (item.category === 'complex' ||
                        [
                            item.composition.n,
                            item.composition.p2o5,
                            item.composition.k2o,
                            item.composition.cao,
                            item.composition.mgo,
                        ].filter((v) => v > 0).length >= 2)
            ),
        [catalog]
    );

    const getCatalogOptionsForElement = (element: string): FertilizerCatalogItem[] => {
        const builtInPcts = new Set((SIMPLE_FERTILIZERS[element] || []).map((f) => String(f.value)));
        return catalog.filter((item) => {
            if (item.category === 'amendment') return false;
            const pct = getElementPctFromCatalog(item, element);
            if (pct <= 0) return false;
            if (item.isCustom) return true;
            return !builtInPcts.has(String(pct)) || item.category === 'complex';
        });
    };

    const matchedComplexCatalog = useMemo(() => {
        if (!complexFertilizer.enabled) return undefined;
        if (complexFertilizer.catalogId) {
            const byId = catalog.find((c) => c.id === complexFertilizer.catalogId);
            if (byId) return byId;
        }
        return findMatchingCatalogFertilizer(
            {
                n: parseFloat(complexFertilizer.n || '0') || 0,
                p2o5: parseFloat(complexFertilizer.p2o5 || '0') || 0,
                k2o: parseFloat(complexFertilizer.k2o || '0') || 0,
                cao: parseFloat(complexFertilizer.cao || '0') || 0,
                mgo: parseFloat(complexFertilizer.mg || '0') || 0,
            },
            catalog
        );
    }, [
        complexFertilizer.enabled,
        complexFertilizer.catalogId,
        complexFertilizer.n,
        complexFertilizer.p2o5,
        complexFertilizer.k2o,
        complexFertilizer.cao,
        complexFertilizer.mg,
        catalog,
    ]);

    const hasNonZeroComplexFormula =
        (parseFloat(complexFertilizer.n || '0') || 0) > 0 ||
        (parseFloat(complexFertilizer.p2o5 || '0') || 0) > 0 ||
        (parseFloat(complexFertilizer.k2o || '0') || 0) > 0 ||
        (parseFloat(complexFertilizer.cao || '0') || 0) > 0 ||
        (parseFloat(complexFertilizer.mg || '0') || 0) > 0;

    // Amendment contribution (accounting for first-year CaO/MgO utilization coefficients)
    const amendmentEffect = useMemo(() => {
        if (!amendment || !needsAmendment || amendmentRateTons <= 0) {
            return { CaO: 0, MgO: 0, totalCaO: 0, totalMgO: 0, caUtilizationPct: 0, mgUtilizationPct: 0 };
        }
        return calculateAmendmentSuppliedNutrients(amendment, amendmentRateTons);
    }, [amendment, needsAmendment, amendmentRateTons]);

    // Soil needs after amendment (used to auto-calculate complex basic fertilizer rate)
    const displayNeedsAfterAmendment = useMemo<NutrientNeeds[]>(() => {
        return needs.map((n) => {
            if (n.element === 'CaO') return { ...n, norm: Math.round(Math.max(0, n.norm - amendmentEffect.CaO)) };
            if (n.element === 'MgO') return { ...n, norm: Math.round(Math.max(0, n.norm - amendmentEffect.MgO)) };
            return n;
        });
    }, [needs, amendmentEffect]);

    const autoComplexRate = useMemo(
        () => calculateBasicComplexAutoRate(complexFertilizer, displayNeedsAfterAmendment),
        [complexFertilizer, displayNeedsAfterAmendment]
    );

    const hasBasicN = useMemo(() => needs.some((n) => n.element === 'N'), [needs]);

    // Detailed maximum needed quantity guidance for manual entry of complex basic fertilizer
    const complexRateGuidance = useMemo(() => {
        if (!complexFertilizer.enabled) return null;
        const pctMap: Record<SimpleBasicElement, number> = {
            N: parseFloat(complexFertilizer.n || '0') || 0,
            P2O5: parseFloat(complexFertilizer.p2o5 || '0') || 0,
            K2O: parseFloat(complexFertilizer.k2o || '0') || 0,
            CaO: parseFloat(complexFertilizer.cao || '0') || 0,
            MgO: parseFloat(complexFertilizer.mg || '0') || 0,
        };
        const entries: {
            element: SimpleBasicElement;
            label: string;
            pct: number;
            needKg: number;
            maxRateKgPerHa: number;
        }[] = [];

        const guidedElements: readonly SimpleBasicElement[] = hasBasicN
            ? ['N', 'P2O5', 'K2O', 'CaO', 'MgO']
            : ['P2O5', 'K2O', 'CaO', 'MgO'];

        guidedElements.forEach((el) => {
            const pct = pctMap[el];
            if (pct <= 0) return;
            const needKg = displayNeedsAfterAmendment.find((n) => n.element === el)?.norm ?? 0;
            entries.push({
                element: el,
                label: ELEMENT_META[el].label,
                pct,
                needKg,
                maxRateKgPerHa: needKg > 0 ? Math.round((needKg / pct) * 100) : 0,
            });
        });

        if (entries.length === 0) return null;

        const neededEntries = entries.filter((e) => e.needKg > 0);
        const zeroNeedEntries = entries.filter((e) => e.needKg <= 0);
        const limitingEntry =
            neededEntries.length > 0
                ? neededEntries.reduce((min, curr) =>
                      curr.maxRateKgPerHa < min.maxRateKgPerHa ? curr : min
                  )
                : null;
        const maxFullCoverEntry =
            neededEntries.length > 0
                ? neededEntries.reduce((max, curr) =>
                      curr.maxRateKgPerHa > max.maxRateKgPerHa ? curr : max
                  )
                : null;

        const currentRate = parseFloat(complexFertilizer.rate || '0') || 0;
        const exceededEntries =
            currentRate > 0
                ? entries
                      .map((e) => {
                          const supplied = currentRate * (e.pct / 100);
                          const excess = supplied - e.needKg;
                          return { ...e, supplied, excess };
                      })
                      .filter((e) => e.excess > 1.5)
                : [];

        return {
            entries,
            neededEntries,
            zeroNeedEntries,
            limitingEntry,
            maxFullCoverEntry,
            maxSafeRate: limitingEntry ? limitingEntry.maxRateKgPerHa : 0,
            exceededEntries,
        };
    }, [complexFertilizer, displayNeedsAfterAmendment, hasBasicN]);

    // Keep non-overridden complex fertilizer rate synced if amendment/needs change
    useEffect(() => {
        if (readOnly || !complexFertilizer.enabled || complexFertilizer.isManualRate !== false) return;
        const nextRateStr = autoComplexRate > 0 ? String(autoComplexRate) : '';
        if ((complexFertilizer.rate || '') !== nextRateStr) {
            onComplexFertilizerChange((prev) => {
                if (!prev.enabled || prev.isManualRate !== false) return prev;
                if ((prev.rate || '') === nextRateStr) return prev;
                return { ...prev, rate: nextRateStr };
            });
        }
    }, [
        readOnly,
        complexFertilizer.enabled,
        complexFertilizer.isManualRate,
        complexFertilizer.rate,
        autoComplexRate,
        onComplexFertilizerChange,
    ]);

    // Complex fertilizer contribution
    const complexRateNum = useMemo(() => {
        if (!complexFertilizer.enabled) return 0;
        const parsed = parseFloat(complexFertilizer.rate || '0');
        return !isNaN(parsed) && parsed > 0 ? parsed : 0;
    }, [complexFertilizer.enabled, complexFertilizer.rate]);

    const complexSupplied = useMemo(() => {
        if (!complexFertilizer.enabled || complexRateNum <= 0) {
            return { N: 0, P2O5: 0, K2O: 0, CaO: 0, MgO: 0 };
        }
        return {
            N: complexRateNum * ((parseFloat(complexFertilizer.n || '0') || 0) / 100),
            P2O5: complexRateNum * ((parseFloat(complexFertilizer.p2o5 || '0') || 0) / 100),
            K2O: complexRateNum * ((parseFloat(complexFertilizer.k2o || '0') || 0) / 100),
            CaO: complexRateNum * ((parseFloat(complexFertilizer.cao || '0') || 0) / 100),
            MgO: complexRateNum * ((parseFloat(complexFertilizer.mg || '0') || 0) / 100),
        };
    }, [complexFertilizer, complexRateNum]);

    // Soil needs before simple fertilizers (after amendment + complex)
    const soilNeedsMap = useMemo(() => {
        const base: Record<SimpleBasicElement, number> = {
            N: needs.find((n) => n.element === 'N')?.norm ?? 0,
            P2O5: needs.find((n) => n.element === 'P2O5')?.norm ?? 0,
            K2O: needs.find((n) => n.element === 'K2O')?.norm ?? 0,
            CaO: needs.find((n) => n.element === 'CaO')?.norm ?? 0,
            MgO: needs.find((n) => n.element === 'MgO')?.norm ?? 0,
        };
        return {
            base,
            afterComplex: {
                N: Math.max(0, Math.round(base.N - complexSupplied.N)),
                P2O5: Math.max(0, Math.round(base.P2O5 - complexSupplied.P2O5)),
                K2O: Math.max(0, Math.round(base.K2O - complexSupplied.K2O)),
                CaO: Math.max(0, Math.round(base.CaO - amendmentEffect.CaO - complexSupplied.CaO)),
                MgO: Math.max(0, Math.round(base.MgO - amendmentEffect.MgO - complexSupplied.MgO)),
            },
        };
    }, [needs, amendmentEffect, complexSupplied]);

    // Helper: extract side nutrient percentages for a selected simple fertilizer
    const getSimpleSidePcts = (
        element: SimpleBasicElement,
        selectedPctStr: string,
        catalogId?: string
    ): { N: number; P2O5: number; K2O: number; CaO: number; MgO: number } => {
        const res = { N: 0, P2O5: 0, K2O: 0, CaO: 0, MgO: 0 };
        if (catalogId) {
            const cat = catalog.find((c) => c.id === catalogId);
            if (cat) {
                if (element !== 'N' && cat.composition.n > 0) res.N = cat.composition.n;
                if (element !== 'P2O5' && cat.composition.p2o5 > 0) res.P2O5 = cat.composition.p2o5;
                if (element !== 'K2O' && cat.composition.k2o > 0) res.K2O = cat.composition.k2o;
                if (element !== 'CaO' && cat.composition.cao > 0) res.CaO = cat.composition.cao;
                if (element !== 'MgO' && cat.composition.mgo > 0) res.MgO = cat.composition.mgo;
            }
            return res;
        }
        if (element === 'P2O5' && selectedPctStr === '52') res.N = 12;
        else if (element === 'P2O5' && selectedPctStr === '19') res.CaO = 12;
        else if (element === 'P2O5' && selectedPctStr === '46') res.CaO = 10;
        else if (element === 'CaO' && (selectedPctStr === '26' || selectedPctStr === '26.3')) res.N = 15.5;
        return res;
    };

    const getComplexElements = (cf: ComplexFertilizer): NutrientElementKey[] => {
        const res: NutrientElementKey[] = [];
        if ((parseFloat(cf.n || '0') || 0) > 0) res.push('N');
        if ((parseFloat(cf.p2o5 || '0') || 0) > 0) res.push('P2O5');
        if ((parseFloat(cf.k2o || '0') || 0) > 0) res.push('K2O');
        if ((parseFloat(cf.cao || '0') || 0) > 0) res.push('CaO');
        if ((parseFloat(cf.mg || '0') || 0) > 0) res.push('MgO');
        return res;
    };

    const getSimpleAffectedElements = (
        element: SimpleBasicElement,
        sel?: BasicFertilizerSelections[string]
    ): NutrientElementKey[] => {
        const set = new Set<NutrientElementKey>([element]);
        if (sel && !sel.skipBasic && sel.selectedFertilizer) {
            const side = getSimpleSidePcts(element, sel.selectedFertilizer, sel.catalogId);
            if (side.N > 0) set.add('N');
            if (side.P2O5 > 0) set.add('P2O5');
            if (side.K2O > 0) set.add('K2O');
            if (side.CaO > 0) set.add('CaO');
            if (side.MgO > 0) set.add('MgO');
        }
        return Array.from(set);
    };

    /**
     * Releases manual-rate locks on other Basic simple rows whose primary nutrient overlaps
     * with `affected` (and transitively any side-nutrients of those unlocked rows), so they
     * automatically recalculate when a linked fertilizer changes.
     */
    const releaseInteractingSimpleLocks = (
        prev: BasicFertilizerSelections,
        affected: NutrientElementKey[],
        excludeElement?: SimpleBasicElement
    ): { next: BasicFertilizerSelections; expandedAffected: NutrientElementKey[]; changed: boolean } => {
        const visited = new Set<NutrientElementKey>(affected);
        const queue: NutrientElementKey[] = [...affected];
        let changed = false;
        const next: BasicFertilizerSelections = { ...prev };

        while (queue.length > 0) {
            const el = queue.shift()!;
            if (el === excludeElement) continue;
            const curr = next[el];
            if (curr && !curr.skipBasic && curr.selectedFertilizer) {
                if (curr.isManualRate !== false) {
                    next[el] = { ...curr, isManualRate: false };
                    changed = true;
                }
                const side = getSimpleSidePcts(el, curr.selectedFertilizer, curr.catalogId);
                (['N', 'P2O5', 'K2O', 'CaO', 'MgO'] as NutrientElementKey[]).forEach((sEl) => {
                    if (sEl !== el && side[sEl] > 0 && !visited.has(sEl)) {
                        visited.add(sEl);
                        queue.push(sEl);
                    }
                });
            }
        }

        return { next: changed ? next : prev, expandedAffected: Array.from(visited), changed };
    };

    // Simple fertilizer rows calculation:
    // Pass 1: deduct side nutrients from manually-fixed simple rows first (works in any element direction, e.g. K2O -> MgO, K2O -> P2O5, P2O5 -> N).
    // Pass 2: compute remaining auto-synced simple rows in topological order (P2O5, K2O, CaO, MgO, N).
    const simpleRows = useMemo(() => {
        const calcOrder: SimpleBasicElement[] = hasBasicN
            ? ['P2O5', 'K2O', 'CaO', 'MgO', 'N']
            : ['P2O5', 'K2O', 'CaO', 'MgO'];

        // Precompute fixed manual side-nutrient contributions per element
        const manualSideContribBySource = new Map<
            SimpleBasicElement,
            { N: number; P2O5: number; K2O: number; CaO: number; MgO: number }
        >();
        calcOrder.forEach((element) => {
            const sel = selections[element];
            if (!sel || sel.skipBasic || sel.isManualRate !== true) return;
            const selectedPctStr = sel.selectedFertilizer || '';
            const pct = parseFloat(selectedPctStr) || 0;
            const physRate = Math.max(0, sel.manualRate ?? 0);
            if (pct <= 0 || physRate <= 0) return;
            const sidePcts = getSimpleSidePcts(element, selectedPctStr, sel.catalogId);
            manualSideContribBySource.set(element, {
                N: element !== 'N' ? physRate * (sidePcts.N / 100) : 0,
                P2O5: element !== 'P2O5' ? physRate * (sidePcts.P2O5 / 100) : 0,
                K2O: element !== 'K2O' ? physRate * (sidePcts.K2O / 100) : 0,
                CaO: element !== 'CaO' ? physRate * (sidePcts.CaO / 100) : 0,
                MgO: element !== 'MgO' ? physRate * (sidePcts.MgO / 100) : 0,
            });
        });

        const autoSideAccum: Record<SimpleBasicElement, number> = {
            N: 0,
            P2O5: 0,
            K2O: 0,
            CaO: 0,
            MgO: 0,
        };

        const computedByEl = new Map<
            SimpleBasicElement,
            {
                element: SimpleBasicElement;
                baseSoilNeed: number;
                remainingSoilNeed: number;
                autoSimpleRate: number;
                sel: BasicFertilizerSelections[string] | undefined;
                selectValue: string;
                pct: number;
                physRate: number;
                activePrimary: number;
                secondaryN: number;
                sidePcts: { N: number; P2O5: number; K2O: number; CaO: number; MgO: number };
                totalAreaKg: number;
            }
        >();

        calcOrder.forEach((element) => {
            const sel = selections[element];
            const selectedPctStr = sel?.selectedFertilizer || '';
            const pct = parseFloat(selectedPctStr) || 0;

            let manualSideIntoEl = 0;
            manualSideContribBySource.forEach((contrib, srcEl) => {
                if (srcEl !== element) {
                    manualSideIntoEl += contrib[element];
                }
            });

            const remainingSoilNeed = Math.max(
                0,
                Math.round(soilNeedsMap.afterComplex[element] - manualSideIntoEl - autoSideAccum[element])
            );
            const autoSimpleRate =
                pct > 0 && remainingSoilNeed > 0 ? Math.round((remainingSoilNeed / pct) * 100) : 0;

            let physRate = 0;
            if (!sel?.skipBasic && pct > 0) {
                if (sel?.isManualRate === false) {
                    physRate = autoSimpleRate;
                } else if (manualMode) {
                    physRate = Math.max(0, sel?.manualRate ?? 0);
                } else if (sel && sel.manualRate !== undefined) {
                    physRate = Math.max(0, sel.manualRate ?? 0);
                } else if (remainingSoilNeed > 0) {
                    physRate = autoSimpleRate;
                }
            }

            const activePrimary = physRate > 0 && pct > 0 ? physRate * (pct / 100) : 0;
            const sidePcts =
                physRate > 0
                    ? getSimpleSidePcts(element, selectedPctStr, sel?.catalogId)
                    : { N: 0, P2O5: 0, K2O: 0, CaO: 0, MgO: 0 };
            const secondaryN = physRate * (sidePcts.N / 100);

            if (physRate > 0 && sel?.isManualRate !== true) {
                if (element !== 'N' && sidePcts.N > 0) autoSideAccum.N += physRate * (sidePcts.N / 100);
                if (element !== 'P2O5' && sidePcts.P2O5 > 0) autoSideAccum.P2O5 += physRate * (sidePcts.P2O5 / 100);
                if (element !== 'K2O' && sidePcts.K2O > 0) autoSideAccum.K2O += physRate * (sidePcts.K2O / 100);
                if (element !== 'CaO' && sidePcts.CaO > 0) autoSideAccum.CaO += physRate * (sidePcts.CaO / 100);
                if (element !== 'MgO' && sidePcts.MgO > 0) autoSideAccum.MgO += physRate * (sidePcts.MgO / 100);
            }

            const selectValue = sel?.catalogId
                ? `cat:${sel.catalogId}`
                : sel?.skipBasic
                  ? ''
                  : selectedPctStr;

            computedByEl.set(element, {
                element,
                baseSoilNeed: soilNeedsMap.base[element],
                remainingSoilNeed,
                autoSimpleRate,
                sel,
                selectValue,
                pct,
                physRate,
                activePrimary,
                secondaryN,
                sidePcts,
                totalAreaKg: physRate * fieldArea,
            });
        });

        const displayOrder: SimpleBasicElement[] = hasBasicN
            ? ['N', 'P2O5', 'K2O', 'CaO', 'MgO']
            : ['P2O5', 'K2O', 'CaO', 'MgO'];
        return displayOrder.map((el) => computedByEl.get(el)!);
    }, [selections, soilNeedsMap, manualMode, catalog, fieldArea, hasBasicN]);

    // Keep non-overridden simple fertilizer rates synced when amendment, complex rate, or earlier side-nutrients change
    useEffect(() => {
        if (readOnly) return;
        let hasUpdates = false;
        const updates: BasicFertilizerSelections = {};

        simpleRows.forEach((row) => {
            const sel = row.sel;
            if (!sel || sel.skipBasic || sel.isManualRate !== false) return;
            if (row.pct <= 0) return;
            const expectedRate = row.autoSimpleRate;
            if ((sel.manualRate ?? 0) !== expectedRate) {
                hasUpdates = true;
                updates[row.element] = { ...sel, manualRate: expectedRate };
            }
        });

        if (hasUpdates) {
            onSelectionsChange((prev) => {
                let changed = false;
                const next = { ...prev };
                Object.entries(updates).forEach(([el, val]) => {
                    const curr = prev[el];
                    if (curr && curr.isManualRate === false && (curr.manualRate ?? 0) !== val.manualRate) {
                        next[el] = { ...curr, manualRate: val.manualRate };
                        changed = true;
                    }
                });
                return changed ? next : prev;
            });
        }
    }, [readOnly, simpleRows, onSelectionsChange]);

    // Total active nutrients supplied by entire Basic stage
    const stageTotals = useMemo(() => {
        const totals = {
            N: complexSupplied.N,
            P2O5: complexSupplied.P2O5,
            K2O: complexSupplied.K2O,
            CaO: complexSupplied.CaO + amendmentEffect.CaO,
            MgO: complexSupplied.MgO + amendmentEffect.MgO,
            physicalKgPerHa: complexRateNum,
        };
        simpleRows.forEach((row) => {
            if (row.physRate <= 0) return;
            totals.physicalKgPerHa += row.physRate;
            totals[row.element] += row.activePrimary;
            totals.N += row.secondaryN;
            if (row.sidePcts.P2O5 > 0) totals.P2O5 += row.physRate * (row.sidePcts.P2O5 / 100);
            if (row.sidePcts.K2O > 0) totals.K2O += row.physRate * (row.sidePcts.K2O / 100);
            if (row.sidePcts.CaO > 0) totals.CaO += row.physRate * (row.sidePcts.CaO / 100);
            if (row.sidePcts.MgO > 0) totals.MgO += row.physRate * (row.sidePcts.MgO / 100);
        });
        return totals;
    }, [complexSupplied, amendmentEffect, complexRateNum, simpleRows]);

    // Handlers
    const triggerBasicCascade = (
        affected: NutrientElementKey[],
        excludeSimpleElement?: SimpleBasicElement
    ) => {
        if (affected.length === 0) return;
        const { expandedAffected, changed } = releaseInteractingSimpleLocks(
            selections,
            affected,
            excludeSimpleElement
        );
        if (changed) {
            onSelectionsChange((prev) => releaseInteractingSimpleLocks(prev, affected, excludeSimpleElement).next);
        }
        onBasicInteraction?.(expandedAffected);
    };

    const handleAmendmentSelectionChange = (nextAmendment: string) => {
        onAmendmentChange(nextAmendment);
        triggerBasicCascade(['CaO', 'MgO']);
    };

    const handleAmendmentRateUpdate = (nextRate: string | undefined) => {
        onAmendmentRateChange?.(nextRate);
        triggerBasicCascade(['CaO', 'MgO']);
    };

    const handleComplexFieldChange = (field: keyof ComplexFertilizer, value: string | boolean) => {
        const prevElements = getComplexElements(complexFertilizer);
        const nextDraft: ComplexFertilizer = { ...complexFertilizer, [field]: value };
        const nextElements = getComplexElements(nextDraft);
        const affected = Array.from(new Set<NutrientElementKey>([...prevElements, ...nextElements]));

        onComplexFertilizerChange((prev) => {
            const next: ComplexFertilizer = { ...prev, [field]: value };
            if (field === 'rate') {
                next.isManualRate = true;
                return next;
            }
            if (field === 'enabled') {
                if (value === true && (!prev.isManualRate || !prev.rate)) {
                    const calc = calculateBasicComplexAutoRate(next, displayNeedsAfterAmendment);
                    next.rate = calc > 0 ? String(calc) : '';
                    next.isManualRate = false;
                }
                return next;
            }
            if (field === 'n' || field === 'p2o5' || field === 'k2o' || field === 'cao' || field === 'mg') {
                const matched = findMatchingCatalogFertilizer(
                    {
                        n: parseFloat(next.n || '0') || 0,
                        p2o5: parseFloat(next.p2o5 || '0') || 0,
                        k2o: parseFloat(next.k2o || '0') || 0,
                        cao: parseFloat(next.cao || '0') || 0,
                        mgo: parseFloat(next.mg || '0') || 0,
                    },
                    catalog
                );
                next.catalogId = matched?.id;
                next.name = matched?.name;
                if (next.enabled && (prev.isManualRate === false || !prev.rate)) {
                    const calc = calculateBasicComplexAutoRate(next, displayNeedsAfterAmendment);
                    next.rate = calc > 0 ? String(calc) : '';
                    next.isManualRate = false;
                }
            }
            return next;
        });

        triggerBasicCascade(affected);
    };

    const handleResetComplexAutoRate = () => {
        const affected = getComplexElements(complexFertilizer);
        onComplexFertilizerChange((prev) => {
            const calc = calculateBasicComplexAutoRate(prev, displayNeedsAfterAmendment);
            return {
                ...prev,
                rate: calc > 0 ? String(calc) : '',
                isManualRate: false,
            };
        });
        triggerBasicCascade(affected);
    };

    const handleSelectComplexFromCatalog = (catalogId: string) => {
        if (catalogId === '__add_new__') {
            setAddModalState({
                open: true,
                target: 'complex',
                initialComposition: {
                    n: parseFloat(complexFertilizer.n || '0') || 0,
                    p2o5: parseFloat(complexFertilizer.p2o5 || '0') || 0,
                    k2o: parseFloat(complexFertilizer.k2o || '0') || 0,
                    cao: parseFloat(complexFertilizer.cao || '0') || 0,
                    mgo: parseFloat(complexFertilizer.mg || '0') || 0,
                },
            });
            return;
        }
        if (!catalogId) {
            onComplexFertilizerChange((prev) => ({
                ...prev,
                catalogId: undefined,
                name: undefined,
            }));
            return;
        }
        const item = catalog.find((c) => c.id === catalogId);
        if (!item) return;
        const prevElements = getComplexElements(complexFertilizer);
        const nextTemplate: ComplexFertilizer = {
            ...complexFertilizer,
            enabled: true,
            catalogId: item.id,
            name: item.name,
            n: String(item.composition.n || 0),
            p2o5: String(item.composition.p2o5 || 0),
            k2o: String(item.composition.k2o || 0),
            cao: String(item.composition.cao || 0),
            mg: String(item.composition.mgo || 0),
            isManualRate: false,
        };
        const affected = Array.from(
            new Set<NutrientElementKey>([...prevElements, ...getComplexElements(nextTemplate)])
        );
        onComplexFertilizerChange((prev) => {
            const next: ComplexFertilizer = {
                ...prev,
                enabled: true,
                catalogId: item.id,
                name: item.name,
                n: String(item.composition.n || 0),
                p2o5: String(item.composition.p2o5 || 0),
                k2o: String(item.composition.k2o || 0),
                cao: String(item.composition.cao || 0),
                mg: String(item.composition.mgo || 0),
                isManualRate: false,
            };
            const calc = calculateBasicComplexAutoRate(next, displayNeedsAfterAmendment);
            next.rate = calc > 0 ? String(calc) : '';
            return next;
        });
        triggerBasicCascade(affected);
    };

    const applyPreset = (
        preset: { id: string; n: string; p2o5: string; k2o: string; cao: string; mg: string }
    ) => {
        const cat = catalog.find((c) => c.id === preset.id);
        const prevElements = getComplexElements(complexFertilizer);
        const nextDraft: ComplexFertilizer = {
            ...complexFertilizer,
            enabled: true,
            n: preset.n,
            p2o5: preset.p2o5,
            k2o: preset.k2o,
            cao: preset.cao,
            mg: preset.mg,
            catalogId: cat?.id || preset.id,
            name: cat?.name,
            isManualRate: false,
        };
        const affected = Array.from(
            new Set<NutrientElementKey>([...prevElements, ...getComplexElements(nextDraft)])
        );
        onComplexFertilizerChange((prev) => {
            const next: ComplexFertilizer = {
                ...prev,
                enabled: true,
                n: preset.n,
                p2o5: preset.p2o5,
                k2o: preset.k2o,
                cao: preset.cao,
                mg: preset.mg,
                catalogId: cat?.id || preset.id,
                name: cat?.name,
                isManualRate: false,
            };
            const calc = calculateBasicComplexAutoRate(next, displayNeedsAfterAmendment);
            next.rate = calc > 0 ? String(calc) : '';
            return next;
        });
        triggerBasicCascade(affected);
    };

    const handleSimpleSelectChange = (element: SimpleBasicElement, value: string) => {
        if (value === '__add_new__') {
            setAddModalState({
                open: true,
                target: element,
                initialComposition: {
                    n: element === 'N' ? 34.4 : 0,
                    p2o5: element === 'P2O5' ? 19 : 0,
                    k2o: element === 'K2O' ? 50 : 0,
                    cao: element === 'CaO' ? 25 : 0,
                    mgo: element === 'MgO' ? 16 : 0,
                },
            });
            return;
        }
        const prevAffected = getSimpleAffectedElements(element, selections[element]);
        if (!value) {
            onSelectionsChange((prev) => {
                const next = { ...prev };
                delete next[element];
                return releaseInteractingSimpleLocks(next, prevAffected, element).next;
            });
            onBasicInteraction?.(releaseInteractingSimpleLocks(selections, prevAffected, element).expandedAffected);
            return;
        }
        const remNeed =
            simpleRows.find((r) => r.element === element)?.remainingSoilNeed ??
            soilNeedsMap.afterComplex[element];
        if (value.startsWith('cat:')) {
            const catId = value.slice(4);
            const catItem = catalog.find((c) => c.id === catId);
            if (!catItem) return;
            const pct = getElementPctFromCatalog(catItem, element);
            const autoRate = remNeed > 0 && pct > 0 ? Math.round((remNeed / pct) * 100) : 0;
            const newSel = {
                selectedFertilizer: String(pct),
                catalogId: catItem.id,
                fertilizerName: catItem.name,
                manualRate: autoRate,
                isManualRate: false,
                skipBasic: false,
            };
            const affected = Array.from(
                new Set<NutrientElementKey>([...prevAffected, ...getSimpleAffectedElements(element, newSel)])
            );
            onSelectionsChange((prev) => {
                const updated = { ...prev, [element]: newSel };
                return releaseInteractingSimpleLocks(updated, affected, element).next;
            });
            onBasicInteraction?.(releaseInteractingSimpleLocks(selections, affected, element).expandedAffected);
            return;
        }
        const simpleObj = (SIMPLE_FERTILIZERS[element] || []).find((f) => String(f.value) === value);
        const pct = parseFloat(value) || 0;
        const autoRate = remNeed > 0 && pct > 0 ? Math.round((remNeed / pct) * 100) : 0;
        const newSel = {
            selectedFertilizer: value,
            catalogId: undefined,
            fertilizerName: simpleObj?.label[lang],
            manualRate: autoRate,
            isManualRate: false,
            skipBasic: false,
        };
        const affected = Array.from(
            new Set<NutrientElementKey>([...prevAffected, ...getSimpleAffectedElements(element, newSel)])
        );
        onSelectionsChange((prev) => {
            const updated = { ...prev, [element]: newSel };
            return releaseInteractingSimpleLocks(updated, affected, element).next;
        });
        onBasicInteraction?.(releaseInteractingSimpleLocks(selections, affected, element).expandedAffected);
    };

    const handleSimpleRateChange = (element: SimpleBasicElement, raw: string) => {
        const trimmed = raw.trim();
        const parsed = trimmed === '' ? null : Math.max(0, parseFloat(trimmed));
        const affected = getSimpleAffectedElements(element, selections[element]);
        onSelectionsChange((prev) => {
            const updated: BasicFertilizerSelections = {
                ...prev,
                [element]: {
                    ...(prev[element] || { selectedFertilizer: '' }),
                    manualRate: parsed !== null && !isNaN(parsed) ? parsed : null,
                    isManualRate: true,
                    skipBasic: false,
                },
            };
            return releaseInteractingSimpleLocks(updated, affected, element).next;
        });
        onBasicInteraction?.(releaseInteractingSimpleLocks(selections, affected, element).expandedAffected);
    };

    const handleResetSimpleAutoRate = (element: SimpleBasicElement, autoRate: number) => {
        const affected = getSimpleAffectedElements(element, selections[element]);
        onSelectionsChange((prev) => {
            const curr = prev[element];
            if (!curr) return prev;
            const updated: BasicFertilizerSelections = {
                ...prev,
                [element]: {
                    ...curr,
                    manualRate: autoRate,
                    isManualRate: false,
                    skipBasic: false,
                },
            };
            return releaseInteractingSimpleLocks(updated, affected, element).next;
        });
        onBasicInteraction?.(releaseInteractingSimpleLocks(selections, affected, element).expandedAffected);
    };

    const handleClearBasic = () => {
        onSelectionsChange({});
        onAmendmentChange('');
        onAmendmentRateChange?.(undefined);
        onComplexFertilizerChange({
            n: '',
            p2o5: '',
            k2o: '',
            cao: '',
            mg: '',
            rate: '',
            enabled: false,
            isManualRate: false,
        });
        onBasicInteraction?.(['N', 'P2O5', 'K2O', 'CaO', 'MgO']);
    };

    const hasAnyBasicInput =
        Boolean(amendment) ||
        (complexFertilizer.enabled && complexRateNum > 0) ||
        simpleRows.some((r) => r.physRate > 0);

    return (
        <div className="space-y-6">
            {/* Section Title Bar */}
            <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                    <h3 className="text-lg font-bold text-slate-900 dark:text-slate-100">
                        {loc === 'uk'
                            ? 'Основне внесення добрив'
                            : loc === 'es'
                              ? 'Aplicación de fondo'
                              : 'Basic Soil Application'}
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        {loc === 'uk'
                            ? 'Оберіть комплексне та/або прості добрива — норма розрахується автоматично з можливістю зміни вручну (кг/га).'
                            : 'Select complex and/or simple fertilizers — rates auto-calculate with full manual override (kg/ha).'}
                    </p>
                </div>
                {!readOnly && hasAnyBasicInput && (
                    <button
                        type="button"
                        onClick={handleClearBasic}
                        className="px-3 py-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:text-rose-700 dark:hover:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/60 border border-slate-200 dark:border-slate-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
                    >
                        {loc === 'uk' ? 'Очистити етап' : 'Clear stage'}
                    </button>
                )}
            </div>

            {/* 1. Soil Amendment (only when pH <= 6.8) */}
            {needsAmendment && (
                <div className="rounded-xl border border-amber-200 dark:border-amber-800/70 bg-amber-50/50 dark:bg-amber-950/40 p-4">
                    <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                        <div className="space-y-1 min-w-0">
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm font-bold text-amber-900 dark:text-amber-200">
                                <span>
                                    {loc === 'uk'
                                        ? 'Меліорація ґрунту'
                                        : loc === 'es'
                                          ? 'Enmienda del suelo'
                                          : 'Soil Amendment'}
                                </span>
                                <span className="text-xs font-medium text-amber-700 dark:text-amber-400 tabular-nums">
                                    · pH {phVal.toFixed(1)} →{' '}
                                    {loc === 'uk' ? 'орієнтовна норма' : 'suggested rate'}{' '}
                                    {autoAmendmentRateTons} {loc === 'uk' ? 'т/га' : 't/ha'}
                                </span>
                            </div>
                            {amendment && amendmentRateTons > 0 && (amendmentEffect.CaO > 0 || amendmentEffect.MgO > 0) && (
                                <p className="text-xs text-amber-800 dark:text-amber-300 tabular-nums">
                                    {loc === 'uk' ? 'Доступно (з урахуванням Квик):' : 'Available (with util. coeff.):'}{' '}
                                    {amendmentEffect.CaO > 0 && (
                                        <strong>
                                            CaO {Math.round(amendmentEffect.CaO)} кг/га ({amendmentEffect.caUtilizationPct}%)
                                        </strong>
                                    )}
                                    {amendmentEffect.CaO > 0 && amendmentEffect.MgO > 0 && ' · '}
                                    {amendmentEffect.MgO > 0 && (
                                        <strong>
                                            MgO {Math.round(amendmentEffect.MgO)} кг/га ({amendmentEffect.mgUtilizationPct}%)
                                        </strong>
                                    )}
                                    {' · '}
                                    {loc === 'uk' ? 'Всього на поле:' : 'Field total:'}{' '}
                                    <strong>{formatNum(amendmentRateTons * fieldArea, 2)} т</strong>
                                </p>
                            )}
                        </div>

                        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 shrink-0">
                            <select
                                value={amendment}
                                onChange={(e) => handleAmendmentSelectionChange(e.target.value)}
                                disabled={readOnly}
                                className="w-full sm:w-56 px-3 py-2 text-sm bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-700/80 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-amber-500 disabled:bg-slate-100 dark:disabled:bg-slate-800/60"
                            >
                                <option value="">
                                    {loc === 'uk' ? '— Не вносити меліорант —' : '— No amendment —'}
                                </option>
                                {AMENDMENTS.map((a) => (
                                    <option key={a.value} value={a.value}>
                                        {a.label[lang]}
                                    </option>
                                ))}
                            </select>
                        </div>
                    </div>

                    {amendment && (
                        <div className="mt-3 pt-3 border-t border-amber-200/70 dark:border-amber-800/70">
                            <div className="flex items-center justify-between gap-2 mb-1.5">
                                <span className="text-xs font-bold text-amber-900 dark:text-amber-200">
                                    {loc === 'uk' ? 'Норма внесення меліоранту (т/га)' : 'Amendment rate (t/ha)'}
                                </span>
                            </div>
                            <RateSliderInput
                                variant="wide"
                                accent="amber"
                                min={0}
                                baseMax={10}
                                step={0.1}
                                inputStep={0.1}
                                autoValue={autoAmendmentRateTons}
                                unit={loc === 'uk' ? 'т/га' : 't/ha'}
                                disabled={readOnly || !onAmendmentRateChange}
                                highlightInput={hasManualAmendmentRate}
                                value={
                                    formData.amendmentRate !== undefined
                                        ? formData.amendmentRate
                                        : String(autoAmendmentRateTons)
                                }
                                numericValue={amendmentRateTons}
                                onChange={(raw) => {
                                    if (raw === '') {
                                        handleAmendmentRateUpdate('');
                                        return;
                                    }
                                    const parsed = parseFloat(raw);
                                    if (!isNaN(parsed) && parsed < 0) return;
                                    handleAmendmentRateUpdate(raw);
                                }}
                                onBlur={() => {
                                    if (formData.amendmentRate !== undefined && formData.amendmentRate.trim() === '') {
                                        handleAmendmentRateUpdate(undefined);
                                    }
                                }}
                                placeholder={String(autoAmendmentRateTons)}
                                ariaLabel={loc === 'uk' ? 'Норма меліоранту, т/га' : 'Amendment rate, t/ha'}
                                resetAction={
                                    !readOnly && hasManualAmendmentRate && onAmendmentRateChange ? (
                                        <button
                                            type="button"
                                            onClick={() => handleAmendmentRateUpdate(undefined)}
                                            title={
                                                loc === 'uk'
                                                    ? `Повернути автонорму (${autoAmendmentRateTons} т/га)`
                                                    : `Reset to auto rate (${autoAmendmentRateTons} t/ha)`
                                            }
                                            className="px-2.5 py-1.5 text-xs font-semibold text-amber-800 dark:text-amber-300 bg-white dark:bg-slate-900 hover:bg-amber-100 dark:hover:bg-amber-900/60 border border-amber-300 dark:border-amber-700/80 rounded-lg transition-colors whitespace-nowrap"
                                        >
                                            ↺ {loc === 'uk' ? 'Авто' : 'Auto'}
                                        </button>
                                    ) : undefined
                                }
                            />
                        </div>
                    )}
                </div>
            )}

            {/* 2. Complex Basic Fertilizer Block */}
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
                <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 bg-slate-50/70 dark:bg-slate-800/45 border-b border-slate-200 dark:border-slate-800">
                    <label className="inline-flex items-center gap-2.5 cursor-pointer select-none">
                        <input
                            type="checkbox"
                            checked={complexFertilizer.enabled}
                            onChange={(e) => handleComplexFieldChange('enabled', e.target.checked)}
                            disabled={readOnly}
                            className="h-4 w-4 rounded border-slate-300 dark:border-slate-700 text-emerald-600 dark:text-emerald-400 focus:ring-emerald-500"
                        />
                        <span className="text-sm font-bold text-slate-900 dark:text-slate-100">
                            {loc === 'uk'
                                ? 'Комплексне добриво (NPK)'
                                : loc === 'es'
                                  ? 'Fertilizante complejo (NPK)'
                                  : 'Complex Fertilizer (NPK)'}
                        </span>
                    </label>
                    {complexFertilizer.enabled && complexRateNum > 0 && (
                        <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 tabular-nums">
                            {formatNum(complexRateNum, 0)} кг/га · {formatNum(complexRateNum * fieldArea, 0)} кг на поле
                        </span>
                    )}
                </div>

                {complexFertilizer.enabled && (
                    <div className="p-4 space-y-4">
                        {/* Quick presets + DB selector */}
                        {!readOnly && (
                            <div className="flex flex-col lg:flex-row lg:items-center gap-2.5">
                                <div className="flex items-center gap-2 flex-1 min-w-0">
                                    <select
                                        value={matchedComplexCatalog?.id || ''}
                                        onChange={(e) => handleSelectComplexFromCatalog(e.target.value)}
                                        className="flex-1 min-w-0 px-3 py-2 text-sm bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                                    >
                                        <option value="">
                                            {loc === 'uk'
                                                ? '— Обрати з бази добрив або ввести NPK вручну —'
                                                : '— Select from database or enter NPK manually —'}
                                        </option>
                                        {complexCatalogOptions.map((item) => (
                                            <option key={item.id} value={item.id}>
                                                {item.name} ({item.composition.n}-{item.composition.p2o5}-{item.composition.k2o}
                                                {item.composition.cao ? ` +${item.composition.cao}Ca` : ''}
                                                {item.composition.mgo ? ` +${item.composition.mgo}Mg` : ''}) ·{' '}
                                                {isChlorideFertilizer(item)
                                                    ? loc === 'uk'
                                                        ? 'з Cl'
                                                        : 'Cl'
                                                    : loc === 'uk'
                                                      ? 'без Cl'
                                                      : 'Cl-free'}
                                            </option>
                                        ))}
                                        <option value="__add_new__">
                                            + {loc === 'uk' ? 'Додати нове добриво в базу...' : 'Add new fertilizer to DB...'}
                                        </option>
                                    </select>
                                    <button
                                        type="button"
                                        onClick={() =>
                                            setAddModalState({
                                                open: true,
                                                target: 'complex',
                                                initialComposition: {
                                                    n: parseFloat(complexFertilizer.n || '0') || 0,
                                                    p2o5: parseFloat(complexFertilizer.p2o5 || '0') || 0,
                                                    k2o: parseFloat(complexFertilizer.k2o || '0') || 0,
                                                    cao: parseFloat(complexFertilizer.cao || '0') || 0,
                                                    mgo: parseFloat(complexFertilizer.mg || '0') || 0,
                                                },
                                            })
                                        }
                                        className="px-3 py-2 text-xs font-semibold text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/40 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 border border-emerald-200 dark:border-emerald-800/70 rounded-lg transition-colors whitespace-nowrap shrink-0"
                                    >
                                        + {loc === 'uk' ? 'В базу' : 'Add'}
                                    </button>
                                </div>

                                <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                                    {[
                                        { id: 'nitroammophoska-16', label: '16-16-16', n: '16', p2o5: '16', k2o: '16', cao: '0', mg: '0' },
                                        { id: 'diammophoska-9', label: '9-25-25', n: '9', p2o5: '25', k2o: '25', cao: '0', mg: '0' },
                                        { id: 'yaramila-cropcare', label: '11-11-21', n: '11', p2o5: '11', k2o: '21', cao: '0', mg: '2.6' },
                                        { id: 'chicken-manure', label: loc === 'uk' ? 'Послід 2-2-1' : 'Manure 2-2-1', n: '2', p2o5: '2', k2o: '1', cao: '2', mg: '0.5' },
                                    ].map((p) => (
                                        <button
                                            key={p.id}
                                            type="button"
                                            onClick={() => applyPreset(p)}
                                            className="px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-md transition-colors whitespace-nowrap shrink-0 tabular-nums"
                                        >
                                            {p.label}
                                        </button>
                                    ))}
                                </div>
                            </div>
                        )}

                        {/* Composition Row */}
                        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 items-end">
                            {(
                                [
                                    ['n', 'N %'],
                                    ['p2o5', 'P₂O₅ %'],
                                    ['k2o', 'K₂O %'],
                                    ['cao', 'CaO %'],
                                    ['mg', 'MgO %'],
                                ] as const
                            ).map(([field, label]) => (
                                <div key={field}>
                                    <label className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-1">
                                        {label}
                                    </label>
                                    <input
                                        type="number"
                                        step="0.1"
                                        min="0"
                                        max="100"
                                        value={complexFertilizer[field] || ''}
                                        onChange={(e) => handleComplexFieldChange(field, e.target.value)}
                                        disabled={readOnly}
                                        placeholder="0"
                                        className="w-full px-2.5 py-2 text-sm bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 tabular-nums focus:outline-none focus:ring-2 focus:ring-emerald-500 disabled:bg-slate-50 dark:disabled:bg-slate-800/40"
                                    />
                                </div>
                            ))}
                        </div>

                        {/* Manual Rate Slider Row */}
                        <div className="p-3 rounded-lg bg-emerald-50/40 dark:bg-emerald-950/40 border border-emerald-200/80 dark:border-emerald-800/70 space-y-2">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                                <label className="text-xs font-bold text-emerald-800 dark:text-emerald-300">
                                    {loc === 'uk' ? 'Норма внесення (кг/га)' : 'Application rate (kg/ha)'}
                                </label>
                                {complexRateGuidance && (
                                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-600 dark:text-slate-300 tabular-nums">
                                        {complexRateGuidance.limitingEntry ? (
                                            <>
                                                <span>
                                                    {loc === 'uk'
                                                        ? 'Макс. необхідна норма (без перевищення):'
                                                        : loc === 'es'
                                                          ? 'Máx. sin exceso:'
                                                          : 'Max needed (no overdose):'}
                                                </span>
                                                <button
                                                    type="button"
                                                    disabled={readOnly}
                                                    onClick={() =>
                                                        handleComplexFieldChange(
                                                            'rate',
                                                            String(complexRateGuidance.maxSafeRate)
                                                        )
                                                    }
                                                    title={
                                                        loc === 'uk'
                                                            ? `Застосувати ${complexRateGuidance.maxSafeRate} кг/га (${formatNum(complexRateGuidance.maxSafeRate * fieldArea, 0)} кг на поле)`
                                                            : `Apply ${complexRateGuidance.maxSafeRate} kg/ha`
                                                    }
                                                    className="font-bold text-emerald-800 dark:text-emerald-300 bg-white dark:bg-slate-900 border border-emerald-300 dark:border-emerald-700/80 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 px-1.5 py-0.5 rounded transition-colors disabled:pointer-events-none"
                                                >
                                                    {complexRateGuidance.maxSafeRate} кг/га
                                                </button>
                                                <span className="text-slate-500 dark:text-slate-400">
                                                    ({loc === 'uk' ? 'лімітує' : 'limited by'}{' '}
                                                    {complexRateGuidance.limitingEntry.label}
                                                    {fieldArea !== 1
                                                        ? ` · ${formatNum(complexRateGuidance.maxSafeRate * fieldArea, 0)} кг на поле`
                                                        : ''}
                                                    )
                                                </span>
                                            </>
                                        ) : (
                                            <span className="text-slate-500 dark:text-slate-400">
                                                {loc === 'uk'
                                                    ? 'Макс. необхідна норма: 0 кг/га (потреба ґрунту по цих елементах закрита)'
                                                    : 'Max needed: 0 kg/ha (soil needs already covered)'}
                                            </span>
                                        )}
                                    </div>
                                )}
                            </div>
                            <RateSliderInput
                                variant="wide"
                                min={0}
                                baseMax={Math.max(1000, complexRateGuidance?.maxSafeRate ?? 0)}
                                step={5}
                                inputStep={1}
                                autoValue={autoComplexRate}
                                unit={loc === 'uk' ? 'кг/га' : 'kg/ha'}
                                disabled={readOnly}
                                highlightInput={true}
                                value={complexFertilizer.rate || ''}
                                numericValue={complexRateNum}
                                onChange={(raw) => handleComplexFieldChange('rate', raw)}
                                placeholder="0"
                                ariaLabel={loc === 'uk' ? 'Норма комплексного добрива, кг/га' : 'Complex fertilizer rate, kg/ha'}
                                resetAction={
                                    !readOnly &&
                                    complexFertilizer.isManualRate &&
                                    autoComplexRate > 0 &&
                                    Math.abs(complexRateNum - autoComplexRate) >= 1 ? (
                                        <button
                                            type="button"
                                            onClick={handleResetComplexAutoRate}
                                            className="px-2.5 py-1.5 text-xs font-semibold text-emerald-800 dark:text-emerald-300 bg-white dark:bg-slate-900 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 border border-emerald-300 dark:border-emerald-700/80 rounded-lg transition-colors whitespace-nowrap tabular-nums"
                                            title={loc === 'uk' ? 'Повернути автоматичну норму' : 'Reset to auto rate'}
                                        >
                                            ↺ {loc === 'uk' ? 'Авто' : 'Auto'} ({autoComplexRate})
                                        </button>
                                    ) : undefined
                                }
                            />

                            {/* Per-element max needed breakdown & overdose hint */}
                            {complexRateGuidance && complexRateGuidance.entries.length > 0 && (
                                <div className="space-y-1 pt-0.5 text-[11px] tabular-nums">
                                    {complexRateGuidance.neededEntries.length > 1 && (
                                        <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-slate-600 dark:text-slate-300">
                                            <span className="font-medium text-slate-500 dark:text-slate-400">
                                                {loc === 'uk' ? 'Потреба по елементах:' : 'Max by element:'}
                                            </span>
                                            {complexRateGuidance.neededEntries.map((e) => (
                                                <span key={e.element}>
                                                    <strong className="text-slate-700 dark:text-slate-200">{e.label}</strong>: до{' '}
                                                    <strong className="text-slate-900 dark:text-slate-100">{e.maxRateKgPerHa} кг/га</strong>
                                                </span>
                                            ))}
                                        </div>
                                    )}
                                    {complexRateGuidance.exceededEntries.length > 0 && (
                                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 px-2.5 py-1.5 rounded-md bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/70 text-amber-900 dark:text-amber-200 font-medium">
                                            <span>
                                                {loc === 'uk'
                                                    ? 'Увага — перевищення потреби ґрунту:'
                                                    : 'Exceeds soil need:'}
                                            </span>
                                            {complexRateGuidance.exceededEntries.map((e) => (
                                                <span key={e.element} className="font-bold">
                                                    {e.label} +{formatNum(e.excess)} кг д.р./га
                                                </span>
                                            ))}
                                        </div>
                                    )}
                                </div>
                            )}
                        </div>

                        {/* Missing catalog notice (non-blocking inline prompt) */}
                        {!readOnly && hasNonZeroComplexFormula && !matchedComplexCatalog && (
                            <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/70 text-xs text-amber-900 dark:text-amber-200">
                                <span>
                                    {loc === 'uk'
                                        ? 'Введеної формули немає в базі добрив — додайте її для обліку цін та складу.'
                                        : 'This formula is not in the catalog — add it for pricing and stock tracking.'}
                                </span>
                                <button
                                    type="button"
                                    onClick={() =>
                                        setAddModalState({
                                            open: true,
                                            target: 'complex',
                                            initialComposition: {
                                                n: parseFloat(complexFertilizer.n || '0') || 0,
                                                p2o5: parseFloat(complexFertilizer.p2o5 || '0') || 0,
                                                k2o: parseFloat(complexFertilizer.k2o || '0') || 0,
                                                cao: parseFloat(complexFertilizer.cao || '0') || 0,
                                                mgo: parseFloat(complexFertilizer.mg || '0') || 0,
                                            },
                                            mandatoryReason:
                                                loc === 'uk'
                                                    ? 'Додайте добриво в каталог для збереження в системі та аналізі.'
                                                    : 'Add this fertilizer to the catalog for full analysis.',
                                        })
                                    }
                                    className="px-2.5 py-1 text-xs font-semibold text-amber-900 dark:text-amber-200 bg-amber-100 dark:bg-amber-900/45 hover:bg-amber-200 dark:hover:bg-amber-800/60 rounded-md transition-colors whitespace-nowrap shrink-0"
                                >
                                    + {loc === 'uk' ? 'Додати в базу' : 'Add to DB'}
                                </button>
                            </div>
                        )}

                        {/* Supplied active readout */}
                        {complexRateNum > 0 && (
                            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-2 border-t border-slate-100 dark:border-slate-800/80 text-xs text-slate-600 dark:text-slate-300 tabular-nums">
                                <span className="font-semibold text-slate-700 dark:text-slate-200">
                                    {loc === 'uk' ? 'Вносить д.р. (кг/га):' : 'Active supplied (kg/ha):'}
                                </span>
                                <span>N: <strong className="text-slate-900 dark:text-slate-100">{formatNum(complexSupplied.N)}</strong></span>
                                <span>P₂O₅: <strong className="text-slate-900 dark:text-slate-100">{formatNum(complexSupplied.P2O5)}</strong></span>
                                <span>K₂O: <strong className="text-slate-900 dark:text-slate-100">{formatNum(complexSupplied.K2O)}</strong></span>
                                <span>CaO: <strong className="text-slate-900 dark:text-slate-100">{formatNum(complexSupplied.CaO)}</strong></span>
                                <span>MgO: <strong className="text-slate-900 dark:text-slate-100">{formatNum(complexSupplied.MgO)}</strong></span>
                            </div>
                        )}
                    </div>
                )}
            </div>

            {/* 3. Simple Basic Fertilizers Table */}
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
                <div className="px-4 py-3 bg-slate-50/70 dark:bg-slate-800/45 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
                    <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                        {loc === 'uk'
                            ? 'Прості добрива в основне внесення'
                            : loc === 'es'
                              ? 'Fertilizantes simples de fondo'
                              : 'Simple Basic Fertilizers'}
                    </h4>
                    <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                        {loc === 'uk' ? `Площа поля: ${fieldArea} га` : `Field area: ${fieldArea} ha`}
                    </span>
                </div>

                <div className="overflow-x-auto">
                    <table className="w-full text-sm text-left border-collapse">
                        <thead>
                            <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/40 dark:bg-slate-800/45 text-[11px] font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                                <th className="py-2.5 px-4">{loc === 'uk' ? 'Елемент' : 'Element'}</th>
                                <th className="py-2.5 px-3 text-right whitespace-nowrap">
                                    {loc === 'uk' ? 'Потреба ґрунту' : 'Soil Need'}
                                </th>
                                <th className="py-2.5 px-3">{loc === 'uk' ? 'Добриво' : 'Fertilizer'}</th>
                                <th className="py-2.5 px-3 text-right whitespace-nowrap">
                                    {loc === 'uk' ? 'Норма (кг/га)' : 'Rate (kg/ha)'}
                                </th>
                                <th className="py-2.5 px-3 text-right whitespace-nowrap">
                                    {loc === 'uk' ? 'Вноситься д.р.' : 'Active (kg/ha)'}
                                </th>
                                <th className="py-2.5 px-4 text-right whitespace-nowrap">
                                    {loc === 'uk' ? 'На поле (кг)' : 'Field Total (kg)'}
                                </th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 tabular-nums">
                            {simpleRows.map((row) => {
                                const builtInList = SIMPLE_FERTILIZERS[row.element] || [];
                                const catalogExtras = getCatalogOptionsForElement(row.element);
                                const hasNeed = row.remainingSoilNeed > 0;
                                const isSelected = Boolean(row.selectValue);

                                return (
                                    <tr
                                        key={row.element}
                                        className={
                                            row.physRate > 0
                                                ? 'bg-emerald-50/25 dark:bg-emerald-950/40'
                                                : hasNeed
                                                  ? 'bg-white dark:bg-slate-900'
                                                  : 'bg-slate-50/30 dark:bg-slate-800/45'
                                        }
                                    >
                                        <td className="py-3 px-4 font-bold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                                            <span className={ELEMENT_META[row.element].color}>
                                                {ELEMENT_META[row.element].label}
                                            </span>
                                            {row.element === 'N' && (
                                                <div className="text-[10px] font-normal text-slate-500 dark:text-slate-400">
                                                    {loc === 'uk'
                                                        ? '70% без поливу'
                                                        : loc === 'es'
                                                          ? '70% secano'
                                                          : '70% rainfed'}
                                                </div>
                                            )}
                                        </td>
                                        <td className="py-3 px-3 text-right whitespace-nowrap">
                                            {hasNeed ? (
                                                <span className="font-semibold text-slate-800 dark:text-slate-100">
                                                    {row.remainingSoilNeed}{' '}
                                                    <span className="text-xs font-normal text-slate-400">кг/га</span>
                                                </span>
                                            ) : (
                                                <span className="text-xs text-slate-400">
                                                    {row.baseSoilNeed > 0
                                                        ? loc === 'uk'
                                                            ? '0 (закрито)'
                                                            : '0 (covered)'
                                                        : '0'}
                                                </span>
                                            )}
                                        </td>
                                        <td className="py-3 px-3 min-w-[210px]">
                                            <select
                                                value={row.selectValue}
                                                onChange={(e) => handleSimpleSelectChange(row.element, e.target.value)}
                                                disabled={readOnly}
                                                className="w-full px-2.5 py-1.5 text-sm bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500 disabled:bg-slate-50 dark:disabled:bg-slate-800/40"
                                            >
                                                <option value="">
                                                    {loc === 'uk' ? '— Не обрано —' : '— Not selected —'}
                                                </option>
                                                {builtInList.map((f) => (
                                                    <option key={`${row.element}-${f.value}`} value={String(f.value)}>
                                                        {f.label[lang]} ({f.value}%)
                                                    </option>
                                                ))}
                                                {catalogExtras.length > 0 && (
                                                    <optgroup label={loc === 'uk' ? 'З бази добрив' : 'From Catalog'}>
                                                        {catalogExtras.map((catItem) => {
                                                            const pct = getElementPctFromCatalog(catItem, row.element);
                                                            return (
                                                                <option key={catItem.id} value={`cat:${catItem.id}`}>
                                                                    {catItem.name} ({pct}%)
                                                                </option>
                                                            );
                                                        })}
                                                    </optgroup>
                                                )}
                                                {!readOnly && (
                                                    <option value="__add_new__">
                                                        + {loc === 'uk' ? 'Додати добриво в базу...' : 'Add fertilizer to DB...'}
                                                    </option>
                                                )}
                                            </select>
                                        </td>
                                        <td className="py-3 px-3 text-right w-60">
                                            <RateSliderInput
                                                variant="compact"
                                                min={0}
                                                baseMax={Math.max(600, row.autoSimpleRate)}
                                                step={5}
                                                inputStep={1}
                                                autoValue={row.autoSimpleRate}
                                                disabled={readOnly || !isSelected}
                                                highlightInput={row.physRate > 0}
                                                value={
                                                    !isSelected
                                                        ? ''
                                                        : manualMode
                                                          ? row.sel?.manualRate ?? ''
                                                          : row.physRate || ''
                                                }
                                                numericValue={isSelected ? row.physRate : 0}
                                                onChange={(raw) => handleSimpleRateChange(row.element, raw)}
                                                placeholder={isSelected ? '0' : '—'}
                                                ariaLabel={`${ELEMENT_META[row.element].label} ${loc === 'uk' ? 'норма кг/га' : 'rate kg/ha'}`}
                                                resetAction={
                                                    !readOnly &&
                                                    isSelected &&
                                                    row.sel?.isManualRate &&
                                                    row.autoSimpleRate !== row.physRate ? (
                                                        <button
                                                            type="button"
                                                            onClick={() =>
                                                                handleResetSimpleAutoRate(row.element, row.autoSimpleRate)
                                                            }
                                                            className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 hover:text-emerald-900 dark:hover:text-emerald-200 hover:underline whitespace-nowrap tabular-nums"
                                                        >
                                                            ↺ {loc === 'uk' ? 'Авто' : 'Auto'} ({row.autoSimpleRate})
                                                        </button>
                                                    ) : undefined
                                                }
                                            />
                                            {isSelected && (
                                                <div className="mt-1 text-[11px] leading-tight text-right tabular-nums">
                                                    {row.autoSimpleRate > 0 ? (
                                                        row.physRate > row.autoSimpleRate ? (
                                                            <span className="text-amber-700 dark:text-amber-400 font-semibold">
                                                                {loc === 'uk' ? 'Макс. потреба:' : 'Max needed:'}{' '}
                                                                {row.autoSimpleRate} кг/га (+
                                                                {formatNum(row.physRate - row.autoSimpleRate, 0)})
                                                            </span>
                                                        ) : (
                                                            <span
                                                                className="text-slate-500 dark:text-slate-400"
                                                                title={`${formatNum(row.autoSimpleRate * fieldArea, 0)} ${loc === 'uk' ? 'кг на поле' : 'kg/field'}`}
                                                            >
                                                                {loc === 'uk' ? 'Макс. потреба:' : 'Max needed:'}{' '}
                                                                <strong className="text-slate-700 dark:text-slate-200">
                                                                    {row.autoSimpleRate} кг/га
                                                                </strong>
                                                                {fieldArea !== 1
                                                                    ? ` (${formatNum(row.autoSimpleRate * fieldArea, 0)} кг)`
                                                                    : ''}
                                                            </span>
                                                        )
                                                    ) : row.physRate > 0 ? (
                                                        <span className="text-amber-700 dark:text-amber-400 font-semibold">
                                                            {loc === 'uk'
                                                                ? 'Макс. потреба: 0 кг/га (потреба закрита)'
                                                                : 'Max needed: 0 kg/ha (covered)'}
                                                        </span>
                                                    ) : (
                                                        <span className="text-slate-400">
                                                            {loc === 'uk' ? 'Макс. потреба: 0 кг/га' : 'Max needed: 0 kg/ha'}
                                                        </span>
                                                    )}
                                                </div>
                                            )}
                                        </td>
                                        <td className="py-3 px-3 text-right whitespace-nowrap">
                                            {row.activePrimary > 0 ? (
                                                <div>
                                                    <span className="font-bold text-emerald-700 dark:text-emerald-400">
                                                        {formatNum(row.activePrimary)}
                                                    </span>
                                                    <span className="text-xs text-slate-400"> кг/га</span>
                                                    {row.secondaryN > 0 && (
                                                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                                                            +N {formatNum(row.secondaryN)}
                                                        </div>
                                                    )}
                                                </div>
                                            ) : (
                                                <span className="text-slate-300 dark:text-slate-600">—</span>
                                            )}
                                        </td>
                                        <td className="py-3 px-4 text-right whitespace-nowrap font-semibold text-slate-800 dark:text-slate-100">
                                            {row.totalAreaKg > 0 ? formatNum(row.totalAreaKg, 0) : <span className="text-slate-300 dark:text-slate-600 font-normal">—</span>}
                                        </td>
                                    </tr>
                                );
                            })}
                        </tbody>
                    </table>
                </div>

                {/* Stage Summary Footer */}
                <div className="px-4 py-3 bg-slate-50 dark:bg-slate-800/60 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs tabular-nums">
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-slate-600 dark:text-slate-300">
                        <span className="font-bold text-slate-800 dark:text-slate-100">
                            {loc === 'uk' ? 'Разом основне (д.р., кг/га):' : 'Basic total (a.i., kg/ha):'}
                        </span>
                        <span>N: <strong className="text-slate-900 dark:text-slate-100">{formatNum(stageTotals.N)}</strong></span>
                        <span>P₂O₅: <strong className="text-slate-900 dark:text-slate-100">{formatNum(stageTotals.P2O5)}</strong></span>
                        <span>K₂O: <strong className="text-slate-900 dark:text-slate-100">{formatNum(stageTotals.K2O)}</strong></span>
                        <span>CaO: <strong className="text-slate-900 dark:text-slate-100">{formatNum(stageTotals.CaO)}</strong></span>
                        <span>MgO: <strong className="text-slate-900 dark:text-slate-100">{formatNum(stageTotals.MgO)}</strong></span>
                    </div>
                    <div className="font-semibold text-slate-700 dark:text-slate-200">
                        {loc === 'uk' ? 'Фіз. вага:' : 'Physical:'}{' '}
                        <strong className="text-slate-900 dark:text-slate-100">{formatNum(stageTotals.physicalKgPerHa, 0)} кг/га</strong>
                    </div>
                </div>
            </div>

            <AddCatalogFertilizerModal
                isOpen={addModalState.open}
                onClose={() => setAddModalState((prev) => ({ ...prev, open: false }))}
                onSaved={(newItem) => {
                    const updated = loadCatalogFromStorage();
                    setCatalog(updated);
                    if (addModalState.target === 'complex') {
                        const prevElements = getComplexElements(complexFertilizer);
                        const nextDraft: ComplexFertilizer = {
                            ...complexFertilizer,
                            enabled: true,
                            catalogId: newItem.id,
                            name: newItem.name,
                            n: String(newItem.composition.n || 0),
                            p2o5: String(newItem.composition.p2o5 || 0),
                            k2o: String(newItem.composition.k2o || 0),
                            cao: String(newItem.composition.cao || 0),
                            mg: String(newItem.composition.mgo || 0),
                            isManualRate: false,
                        };
                        const affected = Array.from(
                            new Set<NutrientElementKey>([...prevElements, ...getComplexElements(nextDraft)])
                        );
                        onComplexFertilizerChange((prev) => {
                            const next: ComplexFertilizer = {
                                ...prev,
                                enabled: true,
                                catalogId: newItem.id,
                                name: newItem.name,
                                n: String(newItem.composition.n || 0),
                                p2o5: String(newItem.composition.p2o5 || 0),
                                k2o: String(newItem.composition.k2o || 0),
                                cao: String(newItem.composition.cao || 0),
                                mg: String(newItem.composition.mgo || 0),
                                isManualRate: false,
                            };
                            const calc = calculateBasicComplexAutoRate(next, displayNeedsAfterAmendment);
                            next.rate = calc > 0 ? String(calc) : '';
                            return next;
                        });
                        triggerBasicCascade(affected);
                    } else {
                        const targetEl = addModalState.target as SimpleBasicElement;
                        const pct = getElementPctFromCatalog(newItem, targetEl);
                        if (pct > 0) {
                            const remNeed = soilNeedsMap.afterComplex[targetEl] || 0;
                            const autoRate = remNeed > 0 ? Math.round((remNeed / pct) * 100) : 0;
                            const newSel = {
                                selectedFertilizer: String(pct),
                                catalogId: newItem.id,
                                fertilizerName: newItem.name,
                                manualRate: autoRate,
                                isManualRate: false,
                                skipBasic: false,
                            };
                            const affected = Array.from(
                                new Set<NutrientElementKey>([
                                    ...getSimpleAffectedElements(targetEl, selections[targetEl]),
                                    ...getSimpleAffectedElements(targetEl, newSel),
                                ])
                            );
                            onSelectionsChange((prev) => {
                                const nextMap = { ...prev, [targetEl]: newSel };
                                return releaseInteractingSimpleLocks(nextMap, affected, targetEl).next;
                            });
                            onBasicInteraction?.(
                                releaseInteractingSimpleLocks(selections, affected, targetEl).expandedAffected
                            );
                        }
                    }
                    setAddModalState((prev) => ({ ...prev, open: false }));
                }}
                role="basic"
                initialComposition={addModalState.initialComposition}
                initialName={addModalState.initialName}
                mandatoryReason={addModalState.mandatoryReason}
                lang={lang}
            />
        </div>
    );
};
