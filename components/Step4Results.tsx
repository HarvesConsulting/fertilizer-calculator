import React, { useMemo, useState, useEffect } from 'react';
import type {
    CalculationResults,
    FormData,
    CultureParams,
    SpringFertilizer,
    BasicFertilizerSelections,
    ComplexFertilizer,
    FertigationManualRates,
} from '../types';
import { BasicApplicationCalculator } from './BasicApplicationCalculator';
import { FertigationProgram } from './FertigationProgram';
import { Language, t } from '../i18n';
import {
    calculateAutoFertigationRates,
    calculateBasicSuppliedNutrients,
    calculateBasicSurplus,
    calculateManualFertigationSupplied,
    calculateNonIrrigatedNitrogenPlan,
    calculateStarterFertilizerAutoRate,
    calculateStarterSuppliedNutrients,
    calculateTopdressingSupplied,
    getAdjustedFertigationNeedsForFullMode,
    getEffectiveTopdressingPhysicalKg,
    isManualTopdressingMode,
    isNonIrrigatedTopdressingCrop,
    type SuppliedNutrients,
} from '../utils/fertigationCalculator';
import {
    getEffectiveSoilUtilization,
    type FertigationRatioSettings,
} from '../utils/fertigationSettings';
import { getCultureDisplayName } from '../utils/cropReferenceStorage';
import { FormulaAdvisorSection } from './FormulaAdvisorSection';
import { assessCoverageStatus } from './ConsolidatedComparisonTable';

interface Step4ResultsProps {
    onBack: () => void;
    results: CalculationResults;
    type: 'basic' | 'fertigation' | 'full';
    formData: FormData;
    onFormDataChange: (data: Partial<FormData>) => void;
    cultureParams: CultureParams;
    onSaveToHistory: () => void;
    isSavedToHistory: boolean;
    isEditingSavedReport?: boolean;
    autoSaveStatus?: 'idle' | 'saving' | 'saved';
    lastSavedTime?: string | null;
    springFertilizer: SpringFertilizer;
    setSpringFertilizer: React.Dispatch<React.SetStateAction<SpringFertilizer>>;
    nitrogenFertilizer: string;
    setNitrogenFertilizer: React.Dispatch<React.SetStateAction<string>>;
    potassiumFertilizer: string;
    setPotassiumFertilizer: React.Dispatch<React.SetStateAction<string>>;
    basicFertilizers: BasicFertilizerSelections;
    setBasicFertilizers: React.Dispatch<React.SetStateAction<BasicFertilizerSelections>>;
    selectedAmendment: string;
    setSelectedAmendment: React.Dispatch<React.SetStateAction<string>>;
    complexFertilizer: ComplexFertilizer;
    setComplexFertilizer: React.Dispatch<React.SetStateAction<ComplexFertilizer>>;
    springFertilizerRate: number | null;
    setSpringFertilizerRate: (rate: number | null) => void;
    fertigationRates: FertigationManualRates;
    setFertigationRates: React.Dispatch<React.SetStateAction<FertigationManualRates>>;
    isGroupMode: boolean;
    lang: Language;
    onOpenAnalysis?: () => void;
    onOpenSettings?: () => void;
    onRecord?: () => void;
    onOpenSaveModal?: () => void;
    onContinue?: () => void;
    recordedIndices?: Set<number>;
    activeAnalysisIndex?: number;
    ratioSettings?: FertigationRatioSettings;
}

const ELEMENTS = ['N', 'P2O5', 'K2O', 'CaO', 'MgO'] as const;
const ELEMENT_LABELS: Record<(typeof ELEMENTS)[number], string> = {
    N: 'N',
    P2O5: 'P₂O₅',
    K2O: 'K₂O',
    CaO: 'CaO',
    MgO: 'MgO',
};

function fmt(val: number): string {
    const r = Math.round(val * 10) / 10;
    return Number.isInteger(r) ? String(r) : r.toFixed(1);
}

export const Step4Results: React.FC<Step4ResultsProps> = ({
    onBack,
    results,
    type,
    formData,
    onFormDataChange,
    cultureParams,
    onSaveToHistory,
    isSavedToHistory,
    isEditingSavedReport = false,
    autoSaveStatus = 'idle',
    lastSavedTime = null,
    springFertilizer,
    setSpringFertilizer,
    nitrogenFertilizer,
    setNitrogenFertilizer,
    potassiumFertilizer,
    setPotassiumFertilizer,
    basicFertilizers,
    setBasicFertilizers,
    selectedAmendment,
    setSelectedAmendment,
    complexFertilizer,
    setComplexFertilizer,
    springFertilizerRate,
    setSpringFertilizerRate,
    fertigationRates,
    setFertigationRates,
    isGroupMode,
    lang,
    onOpenAnalysis,
    onOpenSettings,
    onRecord,
    onOpenSaveModal,
    onContinue,
    recordedIndices,
    activeAnalysisIndex = 0,
    ratioSettings,
}) => {
    const loc: 'uk' | 'en' | 'es' = lang === 'uk' ? 'uk' : lang === 'es' ? 'es' : 'en';
    const showBasic = type === 'basic' || type === 'full';
    const showFertigation = type === 'fertigation' || type === 'full';
    const isLegacyRainfedCarrot = isNonIrrigatedTopdressingCrop(results.culture);
    const isNonIrrigated = isManualTopdressingMode(formData);

    const [showAdvisor, setShowAdvisor] = useState(false);

    const scrollToStage = (stageId: string) => {
        const el = document.getElementById(stageId);
        if (el) {
            el.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
    };

    const cultureName = getCultureDisplayName(results.culture, lang);
    const fieldArea = useMemo(() => {
        const p = parseFloat(formData.fieldArea);
        return !isNaN(p) && p > 0 ? p : 1;
    }, [formData.fieldArea]);

    // 1. Supplied by Basic stage (strictly manual)
    const basicSupplied = useMemo<SuppliedNutrients>(() => {
        if (!showBasic) return { N: 0, P2O5: 0, K2O: 0, CaO: 0, MgO: 0 };
        return calculateBasicSuppliedNutrients({
            basicNeeds: results.basic,
            formData,
            selectedAmendment,
            complexFertilizer,
            basicFertilizers,
            manualMode: true,
        });
    }, [showBasic, results.basic, formData, selectedAmendment, complexFertilizer, basicFertilizers]);

    // 2. Planned fertigation needs for fixed target demand (assumes planned basic correction is applied)
    const plannedAdjustedFertigationNeeds = useMemo(() => {
        if (!showFertigation) return results.fertigation;
        if (!showBasic || isLegacyRainfedCarrot) return results.fertigation;
        const soilUtil = getEffectiveSoilUtilization(ratioSettings);
        return getAdjustedFertigationNeedsForFullMode(results.fertigation, results.basic, soilUtil);
    }, [results.fertigation, results.basic, showBasic, showFertigation, isLegacyRainfedCarrot, ratioSettings]);

    // Dynamic fertigation needs: only credit soil enrichment from basic fertilizers actually applied
    const dynamicAdjustedFertigationNeeds = useMemo(() => {
        if (!showFertigation) return results.fertigation;
        if (!showBasic || isLegacyRainfedCarrot) return results.fertigation;
        const soilUtil = getEffectiveSoilUtilization(ratioSettings);
        return getAdjustedFertigationNeedsForFullMode(
            results.fertigation,
            results.basic,
            soilUtil,
            basicSupplied
        );
    }, [
        results.fertigation,
        results.basic,
        showBasic,
        showFertigation,
        isLegacyRainfedCarrot,
        ratioSettings,
        basicSupplied,
    ]);

    // 3. Total calculated demand (fixed target from soil + crop/yield)
    const totalDemand = useMemo<SuppliedNutrients>(() => {
        const getBasic = (el: string) =>
            showBasic ? (results.basic.find((b) => b.element === el)?.norm ?? 0) : 0;
        const getFert = (el: string) => {
            if (!showFertigation) return 0;
            if (isLegacyRainfedCarrot) return el === 'N' ? 50 : 0;
            return plannedAdjustedFertigationNeeds.find((f) => f.element === el)?.norm ?? 0;
        };
        return {
            N: Math.round((getBasic('N') + getFert('N')) * 10) / 10,
            P2O5: Math.round((getBasic('P2O5') + getFert('P2O5')) * 10) / 10,
            K2O: Math.round((getBasic('K2O') + getFert('K2O')) * 10) / 10,
            CaO: Math.round((getBasic('CaO') + getFert('CaO')) * 10) / 10,
            MgO: Math.round((getBasic('MgO') + getFert('MgO')) * 10) / 10,
        };
    }, [results.basic, plannedAdjustedFertigationNeeds, showBasic, showFertigation, isLegacyRainfedCarrot]);

    // 4. Supplied by Starter stage (strictly manual)
    const starterSupplied = useMemo<SuppliedNutrients>(
        () => calculateStarterSuppliedNutrients(springFertilizer, springFertilizerRate),
        [springFertilizer, springFertilizerRate]
    );

    // 5. Supplied by Fertigation / Topdressing stage
    const fertSupplied = useMemo<SuppliedNutrients>(() => {
        if (!showFertigation) return { N: 0, P2O5: 0, K2O: 0, CaO: 0, MgO: 0 };
        if (isNonIrrigated) {
            if (fertigationRates.topdressingItems !== undefined) {
                return calculateTopdressingSupplied(fertigationRates.topdressingItems);
            }
            if (isLegacyRainfedCarrot && nitrogenFertilizer) {
                const np = calculateNonIrrigatedNitrogenPlan(
                    nitrogenFertilizer,
                    fertigationRates.nitrogen ?? 0
                );
                return { N: np.activeNitrogenKgPerHa, P2O5: 0, K2O: 0, CaO: 0, MgO: 0 };
            }
            return { N: 0, P2O5: 0, K2O: 0, CaO: 0, MgO: 0 };
        }
        return calculateManualFertigationSupplied(
            fertigationRates,
            nitrogenFertilizer,
            potassiumFertilizer
        );
    }, [showFertigation, isNonIrrigated, isLegacyRainfedCarrot, fertigationRates, nitrogenFertilizer, potassiumFertilizer]);

    // Do NOT transfer uncovered basic CEC soil-correction deficits into starter or fertigation auto-rates
    const basicCarryover = useMemo(() => ({ K2O: 0, CaO: 0, MgO: 0 }), []);

    // Basic surplus above basic soil-correction need (all basic N is surplus since basic N need is 0)
    const basicSurplus = useMemo<SuppliedNutrients>(() => {
        if (!showBasic) return { N: 0, P2O5: 0, K2O: 0, CaO: 0, MgO: 0 };
        return calculateBasicSurplus(results.basic, basicSupplied);
    }, [showBasic, results.basic, basicSupplied]);

    // Crop-feeding demand for starter + fertigation/topdressing (reflects actual basic soil enrichment)
    const fertigationStageDemand = useMemo<SuppliedNutrients>(() => {
        if (!showFertigation) return { N: 0, P2O5: 0, K2O: 0, CaO: 0, MgO: 0 };
        const getFert = (el: string) => {
            if (isLegacyRainfedCarrot) return el === 'N' ? 50 : 0;
            return dynamicAdjustedFertigationNeeds.find((f) => f.element === el)?.norm ?? 0;
        };
        return {
            N: getFert('N'),
            P2O5: getFert('P2O5'),
            K2O: getFert('K2O'),
            CaO: getFert('CaO'),
            MgO: getFert('MgO'),
        };
    }, [showFertigation, isLegacyRainfedCarrot, dynamicAdjustedFertigationNeeds]);

    // Remaining fertigation K2O before starter (subtracting any basic K2O surplus)
    const remainingFertigationK2O = useMemo(() => {
        if (!showFertigation) return 0;
        return Number(Math.max(0, fertigationStageDemand.K2O - basicSurplus.K2O).toFixed(1));
    }, [showFertigation, fertigationStageDemand.K2O, basicSurplus.K2O]);

    // Remaining crop-feeding needs between stages (never inflated by skipped basic CEC soil deficits)
    const remainingBeforeStarter = useMemo<SuppliedNutrients>(
        () => ({
            N: Math.max(0, Math.round((fertigationStageDemand.N - basicSurplus.N) * 10) / 10),
            P2O5: Math.max(0, Math.round((fertigationStageDemand.P2O5 - basicSurplus.P2O5) * 10) / 10),
            K2O: Math.max(0, Math.round((fertigationStageDemand.K2O - basicSurplus.K2O) * 10) / 10),
            CaO: Math.max(0, Math.round((fertigationStageDemand.CaO - basicSurplus.CaO) * 10) / 10),
            MgO: Math.max(0, Math.round((fertigationStageDemand.MgO - basicSurplus.MgO) * 10) / 10),
        }),
        [fertigationStageDemand, basicSurplus]
    );

    const remainingBeforeFertigation = useMemo<SuppliedNutrients>(
        () => ({
            N: Math.max(0, Math.round((remainingBeforeStarter.N - starterSupplied.N) * 10) / 10),
            P2O5: Math.max(0, Math.round((remainingBeforeStarter.P2O5 - starterSupplied.P2O5) * 10) / 10),
            K2O: Math.max(0, Math.round((remainingBeforeStarter.K2O - starterSupplied.K2O) * 10) / 10),
            CaO: Math.max(0, Math.round((remainingBeforeStarter.CaO - starterSupplied.CaO) * 10) / 10),
            MgO: Math.max(0, Math.round((remainingBeforeStarter.MgO - starterSupplied.MgO) * 10) / 10),
        }),
        [remainingBeforeStarter, starterSupplied]
    );

    // Keep non-overridden starter rate synced across all stage tabs (including while editing Basic)
    useEffect(() => {
        if (!springFertilizer.enabled || springFertilizer.isManualRate !== false) return;
        const fallbackBaseFertK2O =
            plannedAdjustedFertigationNeeds.find((n) => n.element === 'K2O')?.norm ?? 0;
        const autoRate = calculateStarterFertilizerAutoRate({
            springFertilizer,
            remainingFertigationK2O,
            fallbackBaseFertigationK2O: fallbackBaseFertK2O,
            isNonIrrigated: isLegacyRainfedCarrot,
            basicCarryover,
            includeFertigationCompensation: showFertigation,
        }).rate;
        if (springFertilizerRate !== autoRate) {
            setSpringFertilizerRate(autoRate);
        }
    }, [
        springFertilizer,
        springFertilizerRate,
        remainingFertigationK2O,
        plannedAdjustedFertigationNeeds,
        isLegacyRainfedCarrot,
        basicCarryover,
        showFertigation,
        setSpringFertilizerRate,
    ]);

    // Keep non-overridden irrigated fertigation rates synced across all stage tabs (even when FertigationProgram is unmounted)
    useEffect(() => {
        if (!showFertigation || isNonIrrigated) return;
        const next = calculateAutoFertigationRates({
            remainingNeeds: remainingBeforeFertigation,
            nitrogenFertilizer,
            potassiumFertilizer,
            currentRates: fertigationRates,
        }).nextRates;
        const keys = ['nitrogen', 'phosphorus', 'potassium', 'calcium', 'magnesium'] as const;
        const isDifferent = keys.some((k) => {
            const currVal = fertigationRates[k] ?? null;
            const nextVal = next[k] ?? null;
            if (currVal === null && nextVal === null) return false;
            if (currVal === null || nextVal === null) return true;
            return Math.abs(currVal - nextVal) > 0.05;
        });
        if (isDifferent) {
            setFertigationRates((prev) =>
                calculateAutoFertigationRates({
                    remainingNeeds: remainingBeforeFertigation,
                    nitrogenFertilizer,
                    potassiumFertilizer,
                    currentRates: prev,
                }).nextRates
            );
        }
    }, [
        showFertigation,
        isNonIrrigated,
        remainingBeforeFertigation,
        nitrogenFertilizer,
        potassiumFertilizer,
        fertigationRates,
        setFertigationRates,
    ]);

    // Physical totals per stage for clean tab subtitles
    const basicPhysicalKg = useMemo(() => {
        let sum = 0;
        if (complexFertilizer.enabled) {
            const r = parseFloat(complexFertilizer.rate || '0');
            if (!isNaN(r) && r > 0) sum += r;
        }
        Object.values(basicFertilizers).forEach((sel) => {
            if (!sel?.skipBasic && sel?.selectedFertilizer && (sel.manualRate ?? 0) > 0) {
                sum += sel.manualRate ?? 0;
            }
        });
        return Math.round(sum);
    }, [complexFertilizer, basicFertilizers]);

    const starterPhysicalKg =
        springFertilizer.enabled && springFertilizerRate && springFertilizerRate > 0
            ? Math.round(springFertilizerRate)
            : 0;

    const fertPhysicalKg = useMemo(() => {
        if (!showFertigation) return 0;
        if (isNonIrrigated) {
            if (fertigationRates.topdressingItems !== undefined) {
                return Math.round(getEffectiveTopdressingPhysicalKg(fertigationRates.topdressingItems));
            }
            if (isLegacyRainfedCarrot) {
                return Math.round(Math.max(0, Number(fertigationRates.nitrogen ?? 0) || 0));
            }
            return 0;
        }
        return Math.round(
            (Number(fertigationRates.nitrogen ?? 0) || 0) +
                (Number(fertigationRates.phosphorus ?? 0) || 0) +
                (Number(fertigationRates.potassium ?? 0) || 0) +
                (Number(fertigationRates.calcium ?? 0) || 0) +
                (Number(fertigationRates.magnesium ?? 0) || 0)
        );
    }, [showFertigation, isNonIrrigated, isLegacyRainfedCarrot, fertigationRates]);

    const stageJumpItems = useMemo(() => {
        const items: { id: string; stepNum: string; label: string; metric: string }[] = [];
        let num = 1;
        if (showBasic) {
            items.push({
                id: 'stage-basic',
                stepNum: `${num++}.`,
                label: loc === 'uk' ? 'Основне внесення' : loc === 'es' ? 'Fondo' : 'Basic',
                metric: basicPhysicalKg > 0 ? `${basicPhysicalKg} кг/га` : '0 кг/га',
            });
        }
        items.push({
            id: 'stage-starter',
            stepNum: `${num++}.`,
            label: loc === 'uk' ? 'Стартове внесення' : loc === 'es' ? 'Arranque' : 'Starter',
            metric: starterPhysicalKg > 0 ? `${starterPhysicalKg} кг/га` : loc === 'uk' ? 'не обрано' : 'none',
        });
        if (showFertigation) {
            items.push({
                id: 'stage-fertigation',
                stepNum: `${num++}.`,
                label: isNonIrrigated
                    ? loc === 'uk'
                        ? 'Підживлення'
                        : loc === 'es'
                          ? 'Cobertera'
                          : 'Topdressing'
                    : loc === 'uk'
                      ? 'Фертигація'
                      : loc === 'es'
                        ? 'Fertirrigación'
                        : 'Fertigation',
                metric: fertPhysicalKg > 0 ? `${fertPhysicalKg} кг/га` : '0 кг/га',
            });
        }
        return items;
    }, [showBasic, showFertigation, isNonIrrigated, basicPhysicalKg, starterPhysicalKg, fertPhysicalKg, loc]);

    const isRecorded = recordedIndices?.has(activeAnalysisIndex) ?? false;

    const effectiveFertNeedsArray = useMemo(
        () => [
            { element: 'N', norm: remainingBeforeStarter.N },
            { element: 'P2O5', norm: remainingBeforeStarter.P2O5 },
            { element: 'K2O', norm: remainingBeforeStarter.K2O },
            { element: 'CaO', norm: remainingBeforeStarter.CaO },
            { element: 'MgO', norm: remainingBeforeStarter.MgO },
        ],
        [remainingBeforeStarter]
    );

    const modeLabel =
        type === 'basic'
            ? loc === 'uk'
                ? 'Основне внесення'
                : 'Basic only'
            : type === 'fertigation'
              ? isNonIrrigated
                  ? loc === 'uk'
                      ? 'Підживлення'
                      : loc === 'es'
                        ? 'Cobertera'
                        : 'Topdressing only'
                  : loc === 'uk'
                    ? 'Фертигація'
                    : 'Fertigation only'
              : loc === 'uk'
                ? 'Комплексна система'
                : 'Full system';

    const irrigationLabel = isNonIrrigated
        ? loc === 'uk'
            ? 'Без поливу'
            : loc === 'es'
              ? 'Sin riego'
              : 'Non-irrigated'
        : loc === 'uk'
          ? 'Зрошення'
          : loc === 'es'
            ? 'Con riego'
            : 'Irrigated';

    const hasAnySelection =
        basicPhysicalKg > 0 ||
        starterPhysicalKg > 0 ||
        fertPhysicalKg > 0 ||
        Boolean(selectedAmendment) ||
        Boolean(formData.amendmentRate) ||
        complexFertilizer.enabled ||
        springFertilizer.enabled ||
        Boolean(nitrogenFertilizer) ||
        Boolean(potassiumFertilizer) ||
        Object.keys(basicFertilizers).length > 0 ||
        (fertigationRates.topdressingItems?.length ?? 0) > 0 ||
        (fertigationRates.customWeeklyPlan?.length ?? 0) > 0;

    const handleClearAll = () => {
        setBasicFertilizers({});
        setSelectedAmendment('');
        if (formData.amendmentRate !== undefined) {
            onFormDataChange({ amendmentRate: undefined });
        }
        setComplexFertilizer({
            n: '',
            p2o5: '',
            k2o: '',
            cao: '',
            mg: '',
            rate: '',
            enabled: false,
        });
        setSpringFertilizer({
            n: '',
            p: '',
            k: '',
            ca: '',
            mg: '',
            enabled: false,
            kCompensation: 50,
            isManualRate: false,
        });
        setSpringFertilizerRate(null);
        setNitrogenFertilizer('');
        setPotassiumFertilizer('');
        if (isNonIrrigated) {
            setFertigationRates({ topdressingItems: [] });
        } else {
            const rawN = results.fertigation.find((f) => f.element === 'N')?.norm ?? 0;
            const rawK = results.fertigation.find((f) => f.element === 'K2O')?.norm ?? 0;
            if (rawN <= 0.5 && rawK <= 0.5) {
                setFertigationRates({
                    phosphorus: null,
                    calcium: null,
                    magnesium: null,
                    manualOverrides: {
                        phosphorus: true,
                        calcium: true,
                        magnesium: true,
                    },
                });
            } else {
                setFertigationRates({});
            }
        }
        requestAnimationFrame(() => {
            scrollToStage(showBasic ? 'stage-basic' : 'stage-starter');
        });
    };

    return (
        <div className="space-y-5">
            {/* 1. Compact Header & Primary Action Row */}
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-4 border-b border-slate-200">
                <div className="min-w-0">
                    <h2 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight truncate">
                        {formData.fieldName?.trim()
                            ? `${formData.fieldName.trim()} — ${cultureName}`
                            : cultureName}
                    </h2>
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500 mt-1 tabular-nums">
                        {formData.hybridName?.trim() && (
                            <>
                                <span className="font-medium text-slate-700">{formData.hybridName.trim()}</span>
                                <span aria-hidden="true">·</span>
                            </>
                        )}
                        <span>{fieldArea} {loc === 'uk' ? 'га' : 'ha'}</span>
                        <span aria-hidden="true">·</span>
                        <span>{formData.plannedYield} {loc === 'uk' ? 'т/га' : 't/ha'}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-medium text-slate-700">{modeLabel}</span>
                        <span aria-hidden="true">·</span>
                        <span className={`font-semibold ${isNonIrrigated ? 'text-amber-700' : 'text-sky-700'}`}>
                            {irrigationLabel}
                        </span>
                    </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {showFertigation && !isNonIrrigated && (
                        <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5">
                            <span className="font-medium whitespace-nowrap">
                                {loc === 'uk' ? 'Посів:' : 'Sowing:'}
                            </span>
                            <input
                                type="date"
                                value={formData.sowingDate || ''}
                                onChange={(e) => onFormDataChange({ sowingDate: e.target.value })}
                                className="bg-transparent text-xs font-semibold text-slate-900 focus:outline-none tabular-nums"
                            />
                        </label>
                    )}

                    <button
                        type="button"
                        onClick={onBack}
                        className="px-3 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
                    >
                        ← {t('backButton', lang)}
                    </button>

                    <button
                        type="button"
                        onClick={handleClearAll}
                        disabled={!hasAnySelection}
                        className="px-3 py-2 text-xs font-semibold text-rose-700 bg-white border border-rose-200 hover:bg-rose-50 disabled:opacity-40 disabled:cursor-not-allowed rounded-lg transition-colors whitespace-nowrap shrink-0"
                    >
                        {loc === 'uk' ? 'Очистити все' : loc === 'es' ? 'Limpiar todo' : 'Clear all'}
                    </button>

                    {!isGroupMode ? (
                        <>
                            <button
                                type="button"
                                onClick={onSaveToHistory}
                                className={`px-4 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 tabular-nums ${
                                    isSavedToHistory
                                        ? 'bg-sky-100 text-sky-800 border border-sky-300 hover:bg-sky-200'
                                        : 'bg-emerald-600 text-white hover:bg-emerald-700'
                                }`}
                            >
                                {isSavedToHistory
                                    ? isEditingSavedReport
                                        ? `${loc === 'uk' ? '✓ Зміни збережено' : loc === 'es' ? '✓ Cambios guardados' : '✓ Changes saved'}${lastSavedTime ? ` · ${lastSavedTime}` : ''}`
                                        : `${loc === 'uk' ? '✓ Збережено' : loc === 'es' ? '✓ Guardado' : '✓ Saved'}${lastSavedTime ? ` · ${lastSavedTime}` : ''}`
                                    : isEditingSavedReport
                                      ? t('saveChanges', lang)
                                      : t('saveToHistory', lang)}
                            </button>
                            {onOpenAnalysis && (
                                <button
                                    type="button"
                                    onClick={onOpenAnalysis}
                                    className="px-3.5 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0"
                                >
                                    {t('navAnalysis', lang)}
                                </button>
                            )}
                        </>
                    ) : (
                        <>
                            {onRecord && (
                                <button
                                    type="button"
                                    onClick={onRecord}
                                    className={`px-3.5 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                                        isRecorded
                                            ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                                            : 'bg-white text-slate-700 border border-slate-300 hover:bg-slate-50'
                                    }`}
                                >
                                    {isRecorded ? `✓ ${t('recordedButton', lang)}` : t('recordButton', lang)}
                                </button>
                            )}
                            {onContinue && (
                                <button
                                    type="button"
                                    onClick={onContinue}
                                    className="px-3.5 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0"
                                >
                                    + {t('continueButton', lang)}
                                </button>
                            )}
                            {onOpenSaveModal && (
                                <button
                                    type="button"
                                    onClick={onOpenSaveModal}
                                    className="px-4 py-2 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg transition-colors whitespace-nowrap shrink-0"
                                >
                                    {loc === 'uk' ? 'Експорт XLSX' : 'Export XLSX'}
                                </button>
                            )}
                        </>
                    )}
                </div>
            </div>

            {/* 2. Live 5-Element Balance Matrix (Compact, Flat, Always Visible Above Workbench) */}
            <div className="rounded-xl border border-slate-200 bg-slate-50/60 overflow-hidden">
                <div className="px-4 py-2.5 border-b border-slate-200 bg-white flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-bold text-slate-800">
                        {loc === 'uk'
                            ? 'Баланс живлення по етапах (кг/га д.р.)'
                            : 'Nutrient Balance by Stage (kg/ha a.i.)'}
                    </span>
                    <button
                        type="button"
                        onClick={() => setShowAdvisor((prev) => !prev)}
                        className="text-xs font-semibold text-emerald-700 hover:text-emerald-800 transition-colors whitespace-nowrap shrink-0"
                    >
                        {showAdvisor
                            ? loc === 'uk'
                                ? 'Сховати поради NPK ▲'
                                : 'Hide NPK advisor ▲'
                            : loc === 'uk'
                              ? 'Поради щодо формул NPK ▼'
                              : 'NPK formula advisor ▼'}
                    </button>
                </div>

                <div className="overflow-x-auto">
                    <table className="w-full text-xs text-right border-collapse tabular-nums">
                        <thead>
                            <tr className="border-b border-slate-200 text-[11px] font-semibold text-slate-500">
                                <th className="py-2 px-4 text-left">{loc === 'uk' ? 'Показник' : 'Metric'}</th>
                                {ELEMENTS.map((el) => (
                                    <th key={el} className="py-2 px-3 font-bold text-slate-700">
                                        {ELEMENT_LABELS[el]}
                                    </th>
                                ))}
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 bg-white">
                            <tr>
                                <td className="py-2 px-4 text-left font-semibold text-slate-700 whitespace-nowrap">
                                    {loc === 'uk' ? 'Розрахована потреба' : 'Target Demand'}
                                </td>
                                {ELEMENTS.map((el) => (
                                    <td key={el} className="py-2 px-3 font-bold text-slate-900">
                                        {fmt(totalDemand[el])}
                                    </td>
                                ))}
                            </tr>
                            {showBasic && (
                                <tr className="text-slate-600">
                                    <td className="py-1.5 px-4 text-left whitespace-nowrap">
                                        {loc === 'uk' ? '1. Основне' : '1. Basic'}
                                    </td>
                                    {ELEMENTS.map((el) => (
                                        <td key={el} className="py-1.5 px-3">
                                            {basicSupplied[el] > 0.05 ? fmt(basicSupplied[el]) : '—'}
                                        </td>
                                    ))}
                                </tr>
                            )}
                            <tr className="text-slate-600">
                                <td className="py-1.5 px-4 text-left whitespace-nowrap">
                                    {showBasic
                                        ? loc === 'uk'
                                            ? '2. Стартове'
                                            : '2. Starter'
                                        : loc === 'uk'
                                          ? '1. Стартове'
                                          : '1. Starter'}
                                </td>
                                {ELEMENTS.map((el) => (
                                    <td key={el} className="py-1.5 px-3">
                                        {starterSupplied[el] > 0.05 ? fmt(starterSupplied[el]) : '—'}
                                    </td>
                                ))}
                            </tr>
                            {showFertigation && (
                                <tr className="text-slate-600">
                                    <td className="py-1.5 px-4 text-left whitespace-nowrap">
                                        {showBasic ? '3. ' : '2. '}
                                        {isNonIrrigated
                                            ? loc === 'uk'
                                                ? 'Підживлення'
                                                : loc === 'es'
                                                  ? 'Cobertera'
                                                  : 'Topdressing'
                                            : loc === 'uk'
                                              ? 'Фертигація'
                                              : loc === 'es'
                                                ? 'Fertirrigación'
                                                : 'Fertigation'}
                                    </td>
                                    {ELEMENTS.map((el) => (
                                        <td key={el} className="py-1.5 px-3">
                                            {fertSupplied[el] > 0.05 ? fmt(fertSupplied[el]) : '—'}
                                        </td>
                                    ))}
                                </tr>
                            )}
                            <tr className="border-t border-slate-200 font-bold">
                                <td className="py-2 px-4 text-left text-slate-900 whitespace-nowrap">
                                    {loc === 'uk' ? 'Покриття (Баланс)' : 'Coverage (Balance)'}
                                </td>
                                {ELEMENTS.map((el) => {
                                    const supplied =
                                        basicSupplied[el] + starterSupplied[el] + fertSupplied[el];
                                    const assessment = assessCoverageStatus(totalDemand[el], supplied, loc);
                                    const diff = Math.round((supplied - totalDemand[el]) * 10) / 10;
                                    const diffStr =
                                        Math.abs(diff) < 0.1
                                            ? '0'
                                            : diff > 0
                                              ? `+${fmt(diff)}`
                                              : fmt(diff);
                                    return (
                                        <td key={el} className={`py-2 px-3 ${assessment.cellClass}`}>
                                            <span>{fmt(supplied)}</span>
                                            <span className={`block text-[10px] font-semibold ${assessment.subtextClass}`}>
                                                {totalDemand[el] <= 0 && supplied <= 0
                                                    ? '✓'
                                                    : `${diffStr} кг`}
                                            </span>
                                        </td>
                                    );
                                })}
                            </tr>
                        </tbody>
                    </table>
                </div>
            </div>

            {/* Optional Collapsible Formula Advisor */}
            {showAdvisor && (
                <FormulaAdvisorSection
                    data={formData}
                    lang={lang}
                    readOnly={false}
                />
            )}

            {/* 3. Quick-Jump Stage Overview Strip */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 p-1.5 bg-slate-100 rounded-xl">
                {stageJumpItems.map((item) => (
                    <button
                        key={item.id}
                        type="button"
                        onClick={() => scrollToStage(item.id)}
                        className="px-3 py-2.5 rounded-lg text-left bg-white text-slate-900 shadow-xs ring-1 ring-slate-200 hover:ring-emerald-300 hover:bg-emerald-50/30 transition-colors"
                    >
                        <div className="text-xs font-bold text-emerald-700 truncate">
                            {item.stepNum} {item.label}
                        </div>
                        <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums truncate">
                            {item.metric}
                        </div>
                    </button>
                ))}
                <div className="px-3 py-2.5 rounded-lg text-left bg-slate-200/60 text-slate-800">
                    <div className="text-xs font-bold text-slate-700 truncate">
                        {loc === 'uk' ? 'Разом фіз. ваги' : loc === 'es' ? 'Total físico' : 'Total physical'}
                    </div>
                    <div className="text-[11px] font-semibold text-slate-900 mt-0.5 tabular-nums truncate">
                        {basicPhysicalKg + starterPhysicalKg + fertPhysicalKg} кг/га
                    </div>
                </div>
            </div>

            {/* 4. All Stages on One Page */}
            <div className="space-y-6">
                {showBasic && (
                    <section
                        id="stage-basic"
                        className="scroll-mt-24 rounded-2xl border border-slate-200 bg-white p-5 sm:p-6"
                    >
                        <div className="flex items-center justify-between gap-2 pb-3 mb-4 border-b border-slate-100">
                            <span className="text-xs font-bold uppercase tracking-wider text-emerald-700">
                                {loc === 'uk' ? 'Етап 1 · Основне внесення' : loc === 'es' ? 'Etapa 1 · Abonado de fondo' : 'Stage 1 · Basic Application'}
                            </span>
                            <span className="text-xs font-semibold text-slate-600 tabular-nums">
                                {basicPhysicalKg} кг/га
                            </span>
                        </div>
                        <BasicApplicationCalculator
                            needs={results.basic}
                            formData={formData}
                            selections={basicFertilizers}
                            onSelectionsChange={setBasicFertilizers}
                            amendment={selectedAmendment}
                            onAmendmentChange={setSelectedAmendment}
                            onAmendmentRateChange={(rate) => onFormDataChange({ amendmentRate: rate })}
                            complexFertilizer={complexFertilizer}
                            onComplexFertilizerChange={setComplexFertilizer}
                            manualMode={true}
                            lang={lang}
                        />
                    </section>
                )}

                <section
                    id="stage-starter"
                    className="scroll-mt-24 rounded-2xl border border-slate-200 bg-white p-5 sm:p-6"
                >
                    <div className="flex items-center justify-between gap-2 pb-3 mb-4 border-b border-slate-100">
                        <span className="text-xs font-bold uppercase tracking-wider text-emerald-700">
                            {showBasic
                                ? loc === 'uk'
                                    ? 'Етап 2 · Стартове внесення'
                                    : loc === 'es'
                                      ? 'Etapa 2 · Fertilizante de arranque'
                                      : 'Stage 2 · Starter Application'
                                : loc === 'uk'
                                  ? 'Етап 1 · Стартове внесення'
                                  : 'Stage 1 · Starter Application'}
                        </span>
                        <span className="text-xs font-semibold text-slate-600 tabular-nums">
                            {starterPhysicalKg > 0
                                ? `${starterPhysicalKg} кг/га`
                                : loc === 'uk'
                                  ? 'не обрано'
                                  : 'none'}
                        </span>
                    </div>
                    <FertigationProgram
                        initialNeeds={effectiveFertNeedsArray}
                        baseFertigationNeeds={plannedAdjustedFertigationNeeds}
                        basicSupplied={basicSupplied}
                        basicCarryover={basicCarryover}
                        remainingBeforeStarter={remainingBeforeStarter}
                        remainingBeforeFertigation={remainingBeforeFertigation}
                        remainingFertigationK2O={remainingFertigationK2O}
                        starterOnly={!showFertigation}
                        section="starter"
                        culture={results.culture}
                        cultureParams={cultureParams}
                        formData={formData}
                        springFertilizer={springFertilizer}
                        setSpringFertilizer={setSpringFertilizer}
                        nitrogenFertilizer={nitrogenFertilizer}
                        setNitrogenFertilizer={setNitrogenFertilizer}
                        potassiumFertilizer={potassiumFertilizer}
                        setPotassiumFertilizer={setPotassiumFertilizer}
                        springFertilizerRate={springFertilizerRate}
                        setSpringFertilizerRate={setSpringFertilizerRate}
                        fertigationRates={fertigationRates}
                        setFertigationRates={setFertigationRates}
                        manualMode={true}
                        lang={lang}
                        onOpenSettings={onOpenSettings}
                    />
                </section>

                {showFertigation && (
                    <section
                        id="stage-fertigation"
                        className="scroll-mt-24 rounded-2xl border border-slate-200 bg-white p-5 sm:p-6"
                    >
                        <div className="flex items-center justify-between gap-2 pb-3 mb-4 border-b border-slate-100">
                            <span className="text-xs font-bold uppercase tracking-wider text-emerald-700">
                                {showBasic ? (loc === 'uk' ? 'Етап 3 · ' : loc === 'es' ? 'Etapa 3 · ' : 'Stage 3 · ') : (loc === 'uk' ? 'Етап 2 · ' : 'Stage 2 · ')}
                                {isNonIrrigated
                                    ? loc === 'uk'
                                        ? 'Підживлення (без поливу)'
                                        : loc === 'es'
                                          ? 'Abonado de cobertera'
                                          : 'Topdressing (Non-irrigated)'
                                    : loc === 'uk'
                                      ? 'Фертигація'
                                      : loc === 'es'
                                        ? 'Fertirrigación'
                                        : 'Fertigation'}
                            </span>
                            <span className="text-xs font-semibold text-slate-600 tabular-nums">
                                {fertPhysicalKg} кг/га
                            </span>
                        </div>
                        <FertigationProgram
                            initialNeeds={effectiveFertNeedsArray}
                            baseFertigationNeeds={plannedAdjustedFertigationNeeds}
                            basicSupplied={basicSupplied}
                            basicCarryover={basicCarryover}
                            remainingBeforeStarter={remainingBeforeStarter}
                            remainingBeforeFertigation={remainingBeforeFertigation}
                            remainingFertigationK2O={remainingFertigationK2O}
                            starterOnly={false}
                            section="fertigation"
                            culture={results.culture}
                            cultureParams={cultureParams}
                            formData={formData}
                            springFertilizer={springFertilizer}
                            setSpringFertilizer={setSpringFertilizer}
                            nitrogenFertilizer={nitrogenFertilizer}
                            setNitrogenFertilizer={setNitrogenFertilizer}
                            potassiumFertilizer={potassiumFertilizer}
                            setPotassiumFertilizer={setPotassiumFertilizer}
                            springFertilizerRate={springFertilizerRate}
                            setSpringFertilizerRate={setSpringFertilizerRate}
                            fertigationRates={fertigationRates}
                            setFertigationRates={setFertigationRates}
                            manualMode={true}
                            lang={lang}
                            onOpenSettings={onOpenSettings}
                        />
                    </section>
                )}
            </div>

            {/* 5. Bottom Action Footer */}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-slate-200">
                <div className="flex items-center gap-2">
                    <button
                        type="button"
                        onClick={onBack}
                        className="px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap"
                    >
                        ← {t('backButton', lang)}
                    </button>
                    <button
                        type="button"
                        onClick={handleClearAll}
                        disabled={!hasAnySelection}
                        className="px-3.5 py-2 text-xs font-semibold text-rose-700 bg-white border border-rose-200 hover:bg-rose-50 disabled:opacity-40 disabled:cursor-not-allowed rounded-lg transition-colors whitespace-nowrap"
                    >
                        {loc === 'uk' ? 'Очистити все' : loc === 'es' ? 'Limpiar todo' : 'Clear all'}
                    </button>
                </div>

                <div className="flex items-center gap-2">
                    {!isGroupMode ? (
                        <button
                            type="button"
                            onClick={onSaveToHistory}
                            className={`px-4 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
                                isSavedToHistory
                                    ? 'bg-sky-100 text-sky-800 border border-sky-300 hover:bg-sky-200'
                                    : 'text-white bg-emerald-600 hover:bg-emerald-700'
                            }`}
                        >
                            {isSavedToHistory
                                ? loc === 'uk'
                                    ? '✓ Збережено'
                                    : loc === 'es'
                                      ? '✓ Guardado'
                                      : '✓ Saved'
                                : isEditingSavedReport
                                  ? t('saveChanges', lang)
                                  : t('saveToHistory', lang)}
                        </button>
                    ) : (
                        onOpenSaveModal && (
                            <button
                                type="button"
                                onClick={onOpenSaveModal}
                                className="px-4 py-2 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg transition-colors whitespace-nowrap"
                            >
                                {loc === 'uk' ? 'Експорт XLSX' : 'Export XLSX'}
                            </button>
                        )
                    )}
                </div>
            </div>
        </div>
    );
};
