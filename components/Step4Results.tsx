import React, { useMemo, useState, useEffect, useRef, useCallback } from 'react';
import type {
    AutoCalculationMode,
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
    calculateBasicSuppliedNutrients,
    calculateBasicSurplus,
    calculateManualFertigationSupplied,
    calculateNonIrrigatedNitrogenPlan,
    calculateStarterSuppliedNutrients,
    calculateTopdressingSupplied,
    getAdjustedFertigationNeedsForFullMode,
    getEffectiveAmendmentSuppliedForForm,
    getEffectiveTopdressingPhysicalKg,
    isManualTopdressingMode,
    isNonIrrigatedTopdressingCrop,
    type SuppliedNutrients,
} from '../utils/fertigationCalculator';
import {
    computeBalanceScorePct,
    computeStockCoverageForLines,
    estimateSystemCost,
    optimizeNutritionSystem,
} from '../utils/autoSystemOptimizer';
import { DEFAULT_FARM_ID } from '../utils/farmProfiles';
import { CLOUD_SYNC_EVENT } from '../utils/cloudSync';
import {
    getEffectiveSoilUtilization,
    type FertigationRatioSettings,
} from '../utils/fertigationSettings';
import { DEFAULT_NITROGEN_MINERALIZATION, getCultureDisplayName } from '../utils/cropReferenceStorage';
import { calculateSoilNitrogenMineralization } from '../utils/soilMineralization';
import { FormulaAdvisorSection } from './FormulaAdvisorSection';
import { assessCoverageStatus, type CoverageStatus } from './ConsolidatedComparisonTable';
import { CalculationAuditView } from './CalculationAuditView';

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
    farmId?: string;
    isAdmin?: boolean;
}

interface Step3UndoSnapshot {
    selectedAmendment: string;
    amendmentRate: string | undefined;
    complexFertilizer: ComplexFertilizer;
    basicFertilizers: BasicFertilizerSelections;
    springFertilizer: SpringFertilizer;
    springFertilizerRate: number | null;
    nitrogenFertilizer: string;
    potassiumFertilizer: string;
    fertigationRates: FertigationManualRates;
    autoCalcMode: AutoCalculationMode | undefined;
    sowingDate: string | undefined;
    prioritizeStock: boolean;
}

const MAX_UNDO_STEPS = 40;
const COALESCE_WINDOW_MS = 750;

function cloneStep3Snapshot(snap: Step3UndoSnapshot): Step3UndoSnapshot {
    return {
        selectedAmendment: snap.selectedAmendment,
        amendmentRate: snap.amendmentRate,
        complexFertilizer: { ...snap.complexFertilizer },
        basicFertilizers: Object.fromEntries(
            Object.entries(snap.basicFertilizers).map(([k, v]) => [k, { ...v }])
        ),
        springFertilizer: { ...snap.springFertilizer },
        springFertilizerRate: snap.springFertilizerRate,
        nitrogenFertilizer: snap.nitrogenFertilizer,
        potassiumFertilizer: snap.potassiumFertilizer,
        fertigationRates: {
            ...snap.fertigationRates,
            manualOverrides: snap.fertigationRates.manualOverrides
                ? { ...snap.fertigationRates.manualOverrides }
                : undefined,
            customWeeklyPlan: snap.fertigationRates.customWeeklyPlan
                ? snap.fertigationRates.customWeeklyPlan.map((r) => ({ ...r }))
                : undefined,
            topdressingItems: snap.fertigationRates.topdressingItems
                ? snap.fertigationRates.topdressingItems.map((item) => ({
                      ...item,
                      composition: { ...item.composition },
                  }))
                : undefined,
        },
        autoCalcMode: snap.autoCalcMode,
        sowingDate: snap.sowingDate,
        prioritizeStock: snap.prioritizeStock,
    };
}

/**
 * Returns a field key if only a single continuous-edit property (e.g. a slider or numeric input)
 * changed between two snapshots, allowing rapid slider drags / multi-digit typing to coalesce
 * into a single logical undo step. Returns null for discrete or multi-field actions.
 */
function getCoalesceEditKey(prev: Step3UndoSnapshot, next: Step3UndoSnapshot): string | null {
    const changedTop: string[] = [];
    if (prev.selectedAmendment !== next.selectedAmendment) changedTop.push('selectedAmendment');
    if (prev.amendmentRate !== next.amendmentRate) changedTop.push('amendmentRate');
    if (JSON.stringify(prev.complexFertilizer) !== JSON.stringify(next.complexFertilizer)) changedTop.push('complex');
    if (JSON.stringify(prev.basicFertilizers) !== JSON.stringify(next.basicFertilizers)) changedTop.push('basic');
    if (JSON.stringify(prev.springFertilizer) !== JSON.stringify(next.springFertilizer)) changedTop.push('starter');
    if (prev.springFertilizerRate !== next.springFertilizerRate) changedTop.push('starterRate');
    if (prev.nitrogenFertilizer !== next.nitrogenFertilizer) changedTop.push('nFert');
    if (prev.potassiumFertilizer !== next.potassiumFertilizer) changedTop.push('kFert');
    if (JSON.stringify(prev.fertigationRates) !== JSON.stringify(next.fertigationRates)) changedTop.push('fert');
    if (prev.autoCalcMode !== next.autoCalcMode) changedTop.push('autoCalcMode');
    if (prev.sowingDate !== next.sowingDate) changedTop.push('sowingDate');
    if (prev.prioritizeStock !== next.prioritizeStock) changedTop.push('prioritizeStock');

    if (
        changedTop.length === 1 &&
        (changedTop[0] === 'amendmentRate' || changedTop[0] === 'starterRate')
    ) {
        return changedTop[0];
    }
    if (
        changedTop.length === 2 &&
        changedTop.includes('starterRate') &&
        changedTop.includes('starter') &&
        prev.springFertilizer.enabled === next.springFertilizer.enabled &&
        prev.springFertilizer.catalogId === next.springFertilizer.catalogId &&
        prev.springFertilizer.n === next.springFertilizer.n &&
        prev.springFertilizer.p === next.springFertilizer.p &&
        prev.springFertilizer.k === next.springFertilizer.k &&
        prev.springFertilizer.ca === next.springFertilizer.ca &&
        prev.springFertilizer.mg === next.springFertilizer.mg
    ) {
        return 'starterRate';
    }
    if (changedTop.length !== 1) return null;

    const only = changedTop[0];
    if (only === 'complex') {
        if (prev.complexFertilizer.enabled !== next.complexFertilizer.enabled) return null;
        if (prev.complexFertilizer.catalogId !== next.complexFertilizer.catalogId) return null;
        const fields = ['rate', 'n', 'p2o5', 'k2o', 'cao', 'mg'] as const;
        const diff = fields.filter((f) => prev.complexFertilizer[f] !== next.complexFertilizer[f]);
        return diff.length === 1 ? `complex:${diff[0]}` : null;
    }
    if (only === 'starter') {
        if (prev.springFertilizer.enabled !== next.springFertilizer.enabled) return null;
        if (prev.springFertilizer.catalogId !== next.springFertilizer.catalogId) return null;
        const fields = ['n', 'p', 'k', 'ca', 'mg', 'kCompensation'] as const;
        const diff = fields.filter((f) => prev.springFertilizer[f] !== next.springFertilizer[f]);
        return diff.length === 1 ? `starter:${diff[0]}` : null;
    }
    if (only === 'basic') {
        const keys = Array.from(
            new Set([...Object.keys(prev.basicFertilizers), ...Object.keys(next.basicFertilizers)])
        );
        const diffKeys = keys.filter(
            (k) => JSON.stringify(prev.basicFertilizers[k]) !== JSON.stringify(next.basicFertilizers[k])
        );
        if (diffKeys.length !== 1) return null;
        const el = diffKeys[0];
        const a = prev.basicFertilizers[el];
        const b = next.basicFertilizers[el];
        if (!a || !b) return null;
        if (a.selectedFertilizer === b.selectedFertilizer && a.catalogId === b.catalogId && a.manualRate !== b.manualRate) {
            return `basic:${el}:rate`;
        }
        return null;
    }
    if (only === 'fert') {
        const prevTd = prev.fertigationRates.topdressingItems;
        const nextTd = next.fertigationRates.topdressingItems;
        if (Array.isArray(prevTd) && Array.isArray(nextTd) && prevTd.length === nextTd.length) {
            const diffIdx = prevTd
                .map((item, idx) => (JSON.stringify(item) !== JSON.stringify(nextTd[idx]) ? idx : -1))
                .filter((i) => i !== -1);
            if (diffIdx.length === 1) {
                const i = diffIdx[0];
                if (prevTd[i].id === nextTd[i].id && prevTd[i].catalogId === nextTd[i].catalogId) {
                    return `topdressing:${prevTd[i].id}:rate`;
                }
            }
        }
        const fertKeys = ['nitrogen', 'phosphorus', 'potassium', 'calcium', 'magnesium'] as const;
        const diffFert = fertKeys.filter(
            (k) => prev.fertigationRates[k] !== next.fertigationRates[k]
        );
        if (diffFert.length === 1) {
            return `fert:${diffFert[0]}`;
        }
        return null;
    }
    return null;
}

const ELEMENTS = ['N', 'P2O5', 'K2O', 'CaO', 'MgO'] as const;
const ELEMENT_LABELS: Record<(typeof ELEMENTS)[number], string> = {
    N: 'N',
    P2O5: 'P₂O₅',
    K2O: 'K₂O',
    CaO: 'CaO',
    MgO: 'MgO',
};

const ELEMENT_NAMES: Record<(typeof ELEMENTS)[number], { uk: string; en: string; es: string }> = {
    N: { uk: 'Азот', en: 'Nitrogen', es: 'Nitrógeno' },
    P2O5: { uk: 'Фосфор', en: 'Phosphorus', es: 'Fósforo' },
    K2O: { uk: 'Калій', en: 'Potassium', es: 'Potasio' },
    CaO: { uk: 'Кальцій', en: 'Calcium', es: 'Calcio' },
    MgO: { uk: 'Магній', en: 'Magnesium', es: 'Magnesio' },
};

function fmt(val: number): string {
    const r = Math.round(val * 10) / 10;
    return Number.isInteger(r) ? String(r) : r.toFixed(1);
}

function fmtMoney(val: number, loc: 'uk' | 'en' | 'es'): string {
    return Math.round(val).toLocaleString(loc === 'uk' ? 'uk-UA' : loc === 'es' ? 'es-ES' : 'en-US');
}

function getGaugeBarClass(status: CoverageStatus): string {
    if (status === 'significant_deficit') return 'bg-rose-500';
    if (status === 'minor_deficit') return 'bg-amber-500';
    if (status === 'surplus') return 'bg-sky-500';
    return 'bg-emerald-500';
}

function getDeltaBadgeClass(status: CoverageStatus): string {
    if (status === 'significant_deficit') return 'text-rose-700 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800/70';
    if (status === 'minor_deficit') return 'text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800/70';
    if (status === 'surplus') return 'text-sky-700 dark:text-sky-400 bg-sky-50 dark:bg-sky-950/40 border-sky-200 dark:border-sky-800/70';
    return 'text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800/70';
}

function summarizeNonZeroNutrients(nutrients: SuppliedNutrients): string[] {
    const parts: string[] = [];
    ELEMENTS.forEach((el) => {
        const v = Math.round(nutrients[el] * 10) / 10;
        if (v > 0.5) {
            parts.push(`${ELEMENT_LABELS[el]} ${fmt(v)}`);
        }
    });
    return parts;
}

interface StageNutrientStripProps {
    mode: 'basic' | 'starter' | 'fertigation';
    title: string;
    subtitle: string;
    target: SuppliedNutrients;
    supplied: SuppliedNutrients;
    nextStageRemaining?: SuppliedNutrients;
    loc: 'uk' | 'en' | 'es';
    phNote?: string;
}

const StageNutrientStrip: React.FC<StageNutrientStripProps> = ({
    mode,
    title,
    subtitle,
    target,
    supplied,
    nextStageRemaining,
    loc,
    phNote,
}) => {
    const anyActive = ELEMENTS.some((el) => target[el] > 0.5 || supplied[el] > 0.5);

    return (
        <div className="px-5 py-3.5 bg-slate-50/50 dark:bg-slate-800/45 border-b border-slate-200/80 dark:border-slate-800">
            <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2 min-w-0">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                        {title}
                    </span>
                    {phNote && (
                        <span className="inline-flex items-center px-2 py-0.5 rounded-md border border-teal-200 dark:border-teal-800/70 bg-teal-50 dark:bg-teal-950/40 text-[11px] font-semibold text-teal-800 dark:text-teal-300">
                            {phNote}
                        </span>
                    )}
                </div>
                <span className="text-[11px] text-slate-500 dark:text-slate-400">{subtitle}</span>
            </div>

            {!anyActive ? (
                <div className="mt-2.5 text-xs text-emerald-700 dark:text-emerald-400 font-medium bg-emerald-50/70 dark:bg-emerald-950/40 border border-emerald-200/70 dark:border-emerald-800/70 rounded-xl px-3.5 py-2">
                    {loc === 'uk'
                        ? '✓ Потреба в елементах на цьому етапі відсутня (0 кг/га д.р.)'
                        : loc === 'es'
                          ? '✓ No se requieren nutrientes en esta etapa (0 kg/ha)'
                          : '✓ No nutrient requirement for this stage (0 kg/ha a.i.)'}
                </div>
            ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5 mt-2.5 tabular-nums">
                    {ELEMENTS.map((el) => {
                        const need = Math.round(target[el] * 10) / 10;
                        const got = Math.round(supplied[el] * 10) / 10;
                        const hasNeed = need > 0.5;
                        const hasSupplied = got > 0.5;

                        if (!hasNeed && !hasSupplied) {
                            return (
                                <div
                                    key={el}
                                    className="rounded-xl border border-slate-100 dark:border-slate-800/80 bg-white/60 dark:bg-slate-900/60 px-3 py-2.5 flex flex-col justify-between text-slate-400"
                                >
                                    <div className="flex items-baseline justify-between gap-1">
                                        <span className="text-xs font-bold text-slate-400">
                                            {ELEMENT_LABELS[el]}
                                        </span>
                                        <span className="text-[10px] truncate">
                                            {ELEMENT_NAMES[el][loc]}
                                        </span>
                                    </div>
                                    <div className="mt-2 flex items-baseline justify-between gap-1">
                                        <span className="text-xs font-semibold text-slate-400">0 кг</span>
                                        <span className="text-[10px]">
                                            {loc === 'uk' ? 'не потрібно' : 'not needed'}
                                        </span>
                                    </div>
                                </div>
                            );
                        }

                        if (mode === 'starter') {
                            const sharePct = hasNeed ? Math.min(100, Math.round((got / need) * 100)) : 100;
                            const nextRem = Math.round(
                                (nextStageRemaining?.[el] ?? Math.max(0, need - got)) * 10
                            ) / 10;
                            return (
                                <div
                                    key={el}
                                    className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2.5 flex flex-col justify-between gap-1.5"
                                >
                                    <div className="flex items-baseline justify-between gap-1">
                                        <div className="flex items-baseline gap-1 min-w-0">
                                            <span className="text-xs font-extrabold text-slate-900 dark:text-slate-100">
                                                {ELEMENT_LABELS[el]}
                                            </span>
                                            <span className="text-[10px] text-slate-400 truncate">
                                                {ELEMENT_NAMES[el][loc]}
                                            </span>
                                        </div>
                                        {hasSupplied && hasNeed && (
                                            <span className="text-[10px] font-bold text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/70 px-1.5 py-0.2 rounded">
                                                {sharePct}%
                                            </span>
                                        )}
                                    </div>

                                    <div className="flex items-baseline justify-between gap-1 text-[11px]">
                                        <span className="text-slate-500 dark:text-slate-400">
                                            {loc === 'uk' ? 'Потрібно:' : 'Need:'}
                                        </span>
                                        <span className="text-sm font-extrabold text-slate-900 dark:text-slate-100">
                                            {fmt(need)}{' '}
                                            <span className="text-[10px] font-semibold text-slate-500 dark:text-slate-400">кг</span>
                                        </span>
                                    </div>

                                    <div className="h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                                        <div
                                            className="h-full rounded-full bg-amber-500 transition-all duration-300"
                                            style={{ width: `${hasSupplied ? Math.max(6, sharePct) : 0}%` }}
                                        />
                                    </div>

                                    <div className="flex items-center justify-between gap-1 text-[10px] text-slate-500 dark:text-slate-400">
                                        <span>
                                            {loc === 'uk' ? 'Старт:' : 'Starter:'}{' '}
                                            <strong className="text-amber-700 dark:text-amber-400">{fmt(got)}</strong>
                                        </span>
                                        <span>
                                            {loc === 'uk' ? 'Далі:' : 'Next:'}{' '}
                                            <strong className="text-slate-700 dark:text-slate-200">{fmt(nextRem)}</strong>
                                        </span>
                                    </div>
                                </div>
                            );
                        }

                        // Special case: Basic stage supplied useful N credited to crop need
                        if (mode === 'basic' && !hasNeed && hasSupplied && el === 'N') {
                            return (
                                <div
                                    key={el}
                                    className="rounded-xl border border-sky-200/80 dark:border-sky-800/70 bg-white dark:bg-slate-900 px-3 py-2.5 flex flex-col justify-between gap-1.5"
                                >
                                    <div className="flex items-baseline justify-between gap-1">
                                        <div className="flex items-baseline gap-1 min-w-0">
                                            <span className="text-xs font-extrabold text-slate-900 dark:text-slate-100">
                                                {ELEMENT_LABELS[el]}
                                            </span>
                                            <span className="text-[10px] text-slate-400 truncate">
                                                {ELEMENT_NAMES[el][loc]}
                                            </span>
                                        </div>
                                        <span className="text-[10px] font-semibold text-sky-700 dark:text-sky-400 bg-sky-50 dark:bg-sky-950/40 border border-sky-200 dark:border-sky-800/70 px-1.5 rounded">
                                            +{fmt(got)}
                                        </span>
                                    </div>
                                    <div className="flex items-baseline justify-between gap-1 text-[11px]">
                                        <span className="text-slate-500 dark:text-slate-400">
                                            {loc === 'uk' ? 'Потрібно:' : 'Need:'}
                                        </span>
                                        <span className="text-sm font-bold text-slate-500 dark:text-slate-400">0 кг</span>
                                    </div>
                                    <div className="h-1.5 w-full rounded-full bg-sky-100 dark:bg-sky-900/45 overflow-hidden">
                                        <div className="h-full rounded-full bg-sky-500 w-full" />
                                    </div>
                                    <div className="text-[10px] text-sky-700 dark:text-sky-400 font-medium truncate">
                                        {loc === 'uk' ? 'Внесено в залік культурі' : 'Credited to crop N'}
                                    </div>
                                </div>
                            );
                        }

                        // Standard Basic & Fertigation stages: target vs supplied with coverage status
                        const assessment = assessCoverageStatus(need, got, loc);
                        const pct = hasNeed ? Math.round((got / need) * 100) : 100;
                        const barWidth = Math.min(100, Math.max(hasSupplied ? 6 : 0, pct));
                        const diff = Math.round((got - need) * 10) / 10;
                        const deltaText =
                            Math.abs(diff) < 0.5
                                ? '✓'
                                : diff > 0
                                  ? `+${fmt(diff)}`
                                  : `${fmt(diff)}`;

                        return (
                            <div
                                key={el}
                                className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2.5 flex flex-col justify-between gap-1.5"
                            >
                                <div className="flex items-baseline justify-between gap-1">
                                    <div className="flex items-baseline gap-1 min-w-0">
                                        <span className="text-xs font-extrabold text-slate-900 dark:text-slate-100">
                                            {ELEMENT_LABELS[el]}
                                        </span>
                                        <span className="text-[10px] text-slate-400 truncate">
                                            {ELEMENT_NAMES[el][loc]}
                                        </span>
                                    </div>
                                    <span
                                        className={`text-[10px] font-bold px-1.5 rounded border whitespace-nowrap ${getDeltaBadgeClass(assessment.status)}`}
                                    >
                                        {deltaText}
                                    </span>
                                </div>

                                <div className="flex items-baseline justify-between gap-1 text-[11px]">
                                    <span className="text-slate-500 dark:text-slate-400">
                                        {loc === 'uk' ? 'Потрібно:' : 'Need:'}
                                    </span>
                                    <span className="text-sm font-extrabold text-slate-900 dark:text-slate-100">
                                        {fmt(need)}{' '}
                                        <span className="text-[10px] font-semibold text-slate-500 dark:text-slate-400">кг</span>
                                    </span>
                                </div>

                                <div className="h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                                    <div
                                        className={`h-full rounded-full transition-all duration-300 ${getGaugeBarClass(assessment.status)}`}
                                        style={{ width: `${barWidth}%` }}
                                    />
                                </div>

                                <div className="flex items-center justify-between gap-1 text-[10px] text-slate-500 dark:text-slate-400">
                                    <span>
                                        {loc === 'uk' ? 'Внесено:' : 'Applied:'}{' '}
                                        <strong className="text-slate-800 dark:text-slate-100">{fmt(got)} кг</strong>
                                    </span>
                                    <span className="font-semibold text-slate-500 dark:text-slate-400">{pct}%</span>
                                </div>
                            </div>
                        );
                    })}
                </div>
            )}
        </div>
    );
};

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
    farmId = DEFAULT_FARM_ID,
    isAdmin = false,
}) => {
    const loc: 'uk' | 'en' | 'es' = lang === 'uk' ? 'uk' : lang === 'es' ? 'es' : 'en';
    const showBasic = type === 'basic' || type === 'full';
    const showFertigation = type === 'fertigation' || type === 'full';
    const isLegacyRainfedCarrot = isNonIrrigatedTopdressingCrop(results.culture);
    const isNonIrrigated = isManualTopdressingMode(formData);

    const [activeTab, setActiveTab] = useState<'builder' | 'audit'>('builder');
    const [showDetailedMatrix, setShowDetailedMatrix] = useState(false);
    const [showAdvisor, setShowAdvisor] = useState(false);
    const [showSelectedList, setShowSelectedList] = useState(true);
    const [collapsedStages, setCollapsedStages] = useState<Record<string, boolean>>({});
    const [autoAppliedFlash, setAutoAppliedFlash] = useState(false);
    const [prioritizeStock, setPrioritizeStock] = useState(false);
    const [stockRevision, setStockRevision] = useState(0);

    // Undo history stack for Step 3 actions
    const currentSnapshot = useMemo<Step3UndoSnapshot>(
        () => ({
            selectedAmendment,
            amendmentRate: formData.amendmentRate,
            complexFertilizer,
            basicFertilizers,
            springFertilizer,
            springFertilizerRate,
            nitrogenFertilizer,
            potassiumFertilizer,
            fertigationRates,
            autoCalcMode: formData.autoCalcMode,
            sowingDate: formData.sowingDate,
            prioritizeStock,
        }),
        [
            selectedAmendment,
            formData.amendmentRate,
            complexFertilizer,
            basicFertilizers,
            springFertilizer,
            springFertilizerRate,
            nitrogenFertilizer,
            potassiumFertilizer,
            fertigationRates,
            formData.autoCalcMode,
            formData.sowingDate,
            prioritizeStock,
        ]
    );
    const currentSnapshotJson = useMemo(() => JSON.stringify(currentSnapshot), [currentSnapshot]);

    const [undoStack, setUndoStack] = useState<Step3UndoSnapshot[]>([]);
    const undoStackRef = useRef<Step3UndoSnapshot[]>([]);
    undoStackRef.current = undoStack;
    const lastCommittedSnapRef = useRef<Step3UndoSnapshot>(cloneStep3Snapshot(currentSnapshot));
    const lastCommittedJsonRef = useRef<string>(currentSnapshotJson);
    const lastPushMetaRef = useRef<{ time: number; key: string | null }>({ time: 0, key: null });
    const isUndoingRef = useRef(false);
    const prevAnalysisIndexRef = useRef(activeAnalysisIndex);

    useEffect(() => {
        if (prevAnalysisIndexRef.current !== activeAnalysisIndex) {
            prevAnalysisIndexRef.current = activeAnalysisIndex;
            setUndoStack([]);
            undoStackRef.current = [];
            lastCommittedSnapRef.current = cloneStep3Snapshot(currentSnapshot);
            lastCommittedJsonRef.current = currentSnapshotJson;
            lastPushMetaRef.current = { time: 0, key: null };
            isUndoingRef.current = false;
            return;
        }

        if (currentSnapshotJson === lastCommittedJsonRef.current) {
            isUndoingRef.current = false;
            return;
        }

        if (isUndoingRef.current) {
            isUndoingRef.current = false;
            lastCommittedSnapRef.current = cloneStep3Snapshot(currentSnapshot);
            lastCommittedJsonRef.current = currentSnapshotJson;
            return;
        }

        const prevSnap = lastCommittedSnapRef.current;
        const now = Date.now();
        const coalesceKey = getCoalesceEditKey(prevSnap, currentSnapshot);
        const shouldCoalesce =
            coalesceKey !== null &&
            lastPushMetaRef.current.key === coalesceKey &&
            now - lastPushMetaRef.current.time < COALESCE_WINDOW_MS &&
            undoStackRef.current.length > 0;

        if (shouldCoalesce) {
            lastPushMetaRef.current = { time: now, key: coalesceKey };
        } else {
            const snapshotToPush = cloneStep3Snapshot(prevSnap);
            setUndoStack((prev) => {
                const next = [...prev, snapshotToPush];
                return next.length > MAX_UNDO_STEPS ? next.slice(next.length - MAX_UNDO_STEPS) : next;
            });
            lastPushMetaRef.current = { time: now, key: coalesceKey };
        }

        lastCommittedSnapRef.current = cloneStep3Snapshot(currentSnapshot);
        lastCommittedJsonRef.current = currentSnapshotJson;
    }, [activeAnalysisIndex, currentSnapshot, currentSnapshotJson]);

    const handleUndo = useCallback(() => {
        const stack = undoStackRef.current;
        if (stack.length === 0) return;
        const target = cloneStep3Snapshot(stack[stack.length - 1]);
        const nextStack = stack.slice(0, -1);

        isUndoingRef.current = true;
        undoStackRef.current = nextStack;
        lastCommittedSnapRef.current = target;
        lastCommittedJsonRef.current = JSON.stringify(target);
        lastPushMetaRef.current = { time: 0, key: null };

        setUndoStack(nextStack);
        setSelectedAmendment(target.selectedAmendment);
        setComplexFertilizer(target.complexFertilizer);
        setBasicFertilizers(target.basicFertilizers);
        setSpringFertilizer(target.springFertilizer);
        setSpringFertilizerRate(target.springFertilizerRate);
        setNitrogenFertilizer(target.nitrogenFertilizer);
        setPotassiumFertilizer(target.potassiumFertilizer);
        setFertigationRates(target.fertigationRates);
        setPrioritizeStock(target.prioritizeStock);

        const formPatch: Partial<FormData> = {};
        if (target.amendmentRate !== formData.amendmentRate) {
            formPatch.amendmentRate = target.amendmentRate;
        }
        if (target.autoCalcMode !== formData.autoCalcMode) {
            formPatch.autoCalcMode = target.autoCalcMode;
        }
        if (target.sowingDate !== formData.sowingDate) {
            formPatch.sowingDate = target.sowingDate;
        }
        if (Object.keys(formPatch).length > 0) {
            onFormDataChange(formPatch);
        }
    }, [
        formData.amendmentRate,
        formData.autoCalcMode,
        formData.sowingDate,
        onFormDataChange,
        setBasicFertilizers,
        setComplexFertilizer,
        setFertigationRates,
        setNitrogenFertilizer,
        setPotassiumFertilizer,
        setSelectedAmendment,
        setSpringFertilizer,
        setSpringFertilizerRate,
    ]);

    const canUndo = undoStack.length > 0;

    useEffect(() => {
        const onKeyDown = (e: KeyboardEvent) => {
            if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'z') {
                const target = e.target as HTMLElement | null;
                const tag = target?.tagName;
                const isTextInput =
                    tag === 'TEXTAREA' ||
                    (tag === 'INPUT' &&
                        !['range', 'checkbox', 'radio', 'button', 'submit'].includes(
                            (target as HTMLInputElement).type
                        )) ||
                    target?.isContentEditable;
                if (isTextInput) return;
                if (undoStackRef.current.length > 0) {
                    e.preventDefault();
                    handleUndo();
                }
            }
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [handleUndo]);

    useEffect(() => {
        if (!isAdmin && activeTab === 'audit') {
            setActiveTab('builder');
        }
    }, [isAdmin, activeTab]);

    useEffect(() => {
        const bump = () => setStockRevision((r) => r + 1);
        window.addEventListener(CLOUD_SYNC_EVENT, bump);
        window.addEventListener('storage', bump);
        return () => {
            window.removeEventListener(CLOUD_SYNC_EVENT, bump);
            window.removeEventListener('storage', bump);
        };
    }, []);

    const toggleStageCollapse = (stageKey: string) => {
        setCollapsedStages((prev) => ({ ...prev, [stageKey]: !prev[stageKey] }));
    };

    const scrollToStage = (stageId: string, stageKey?: string) => {
        if (stageKey && collapsedStages[stageKey]) {
            setCollapsedStages((prev) => ({ ...prev, [stageKey]: false }));
        }
        requestAnimationFrame(() => {
            const el = document.getElementById(stageId);
            if (el) {
                el.scrollIntoView({ behavior: 'smooth', block: 'start' });
            }
        });
    };

    const cultureName = getCultureDisplayName(results.culture, lang);
    const fieldArea = useMemo(() => {
        const p = parseFloat(formData.fieldArea);
        return !isNaN(p) && p > 0 ? p : 1;
    }, [formData.fieldArea]);

    // 1. Basic stage demand & supplied
    const basicDemand = useMemo<SuppliedNutrients>(() => {
        if (!showBasic) return { N: 0, P2O5: 0, K2O: 0, CaO: 0, MgO: 0 };
        const getBasic = (el: string) => results.basic.find((b) => b.element === el)?.norm ?? 0;
        return {
            N: Math.round(getBasic('N') * 10) / 10,
            P2O5: Math.round(getBasic('P2O5') * 10) / 10,
            K2O: Math.round(getBasic('K2O') * 10) / 10,
            CaO: Math.round(getBasic('CaO') * 10) / 10,
            MgO: Math.round(getBasic('MgO') * 10) / 10,
        };
    }, [showBasic, results.basic]);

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

    // 2. Planned fertigation needs for fixed target demand
    const plannedAdjustedFertigationNeeds = useMemo(() => {
        if (!showFertigation) return results.fertigation;
        if (!showBasic || isLegacyRainfedCarrot) return results.fertigation;
        const soilUtil = getEffectiveSoilUtilization(ratioSettings);
        return getAdjustedFertigationNeedsForFullMode(
            results.fertigation,
            results.basic,
            soilUtil,
            undefined,
            formData.soilType
        );
    }, [results.fertigation, results.basic, showBasic, showFertigation, isLegacyRainfedCarrot, ratioSettings, formData.soilType]);

    // Dynamic fertigation needs: credit soil enrichment from basic fertilizers actually applied
    const dynamicAdjustedFertigationNeeds = useMemo(() => {
        if (!showFertigation) return results.fertigation;
        if (!showBasic || isLegacyRainfedCarrot) return results.fertigation;
        const soilUtil = getEffectiveSoilUtilization(ratioSettings);
        return getAdjustedFertigationNeedsForFullMode(
            results.fertigation,
            results.basic,
            soilUtil,
            basicSupplied,
            formData.soilType
        );
    }, [
        results.fertigation,
        results.basic,
        showBasic,
        showFertigation,
        isLegacyRainfedCarrot,
        ratioSettings,
        basicSupplied,
        formData.soilType,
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

    // 4. Supplied by Starter stage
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

    const totalSupplied = useMemo<SuppliedNutrients>(
        () => ({
            N: basicSupplied.N + starterSupplied.N + fertSupplied.N,
            P2O5: basicSupplied.P2O5 + starterSupplied.P2O5 + fertSupplied.P2O5,
            K2O: basicSupplied.K2O + starterSupplied.K2O + fertSupplied.K2O,
            CaO: basicSupplied.CaO + starterSupplied.CaO + fertSupplied.CaO,
            MgO: basicSupplied.MgO + starterSupplied.MgO + fertSupplied.MgO,
        }),
        [basicSupplied, starterSupplied, fertSupplied]
    );

    const amendSupplied = useMemo(
        () =>
            showBasic
                ? getEffectiveAmendmentSuppliedForForm(formData, selectedAmendment)
                : { CaO: 0, MgO: 0, totalCaO: 0, totalMgO: 0, caUtilizationPct: 0, mgUtilizationPct: 0 },
        [showBasic, formData, selectedAmendment]
    );

    const amendmentExcess = useMemo(
        () => ({
            CaO: Math.max(0, amendSupplied.CaO - basicDemand.CaO),
            MgO: Math.max(0, amendSupplied.MgO - basicDemand.MgO),
        }),
        [amendSupplied, basicDemand]
    );

    // Balance score & live cost estimate (the 2 dominant principles)
    const balanceScorePct = useMemo(
        () => computeBalanceScorePct(totalDemand, totalSupplied, amendmentExcess),
        [totalDemand, totalSupplied, amendmentExcess]
    );

    const liveCost = useMemo(
        () =>
            estimateSystemCost({
                formData,
                fieldArea,
                showBasic,
                showFertigation,
                selectedAmendment,
                complexFertilizer,
                basicFertilizers,
                springFertilizer,
                springFertilizerRate,
                nitrogenFertilizer,
                potassiumFertilizer,
                fertigationRates,
            }),
        [
            formData,
            fieldArea,
            showBasic,
            showFertigation,
            selectedAmendment,
            complexFertilizer,
            basicFertilizers,
            springFertilizer,
            springFertilizerRate,
            nitrogenFertilizer,
            potassiumFertilizer,
            fertigationRates,
        ]
    );

    const stockCoverage = useMemo(
        () => computeStockCoverageForLines(liveCost.lines, fieldArea, farmId),
        [liveCost.lines, fieldArea, farmId, stockRevision]
    );

    const basicCarryover = useMemo(() => ({ K2O: 0, CaO: 0, MgO: 0 }), []);

    const basicSurplus = useMemo<SuppliedNutrients>(() => {
        if (!showBasic) return { N: 0, P2O5: 0, K2O: 0, CaO: 0, MgO: 0 };
        return calculateBasicSurplus(results.basic, basicSupplied, amendSupplied);
    }, [showBasic, results.basic, basicSupplied, amendSupplied]);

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

    const remainingFertigationK2O = remainingBeforeStarter.K2O;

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

    // Physical totals per stage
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
            if (isLegacyRainfedCarrot && nitrogenFertilizer) {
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
    }, [showFertigation, isNonIrrigated, isLegacyRainfedCarrot, fertigationRates, nitrogenFertilizer]);

    const isRecorded = recordedIndices?.has(activeAnalysisIndex);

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

    const autoCalcMode: AutoCalculationMode = formData.autoCalcMode || 'optimum';

    const runAutoOptimize = (useStockFirst: boolean, modeOverride?: AutoCalculationMode) => {
        const effectiveMode = modeOverride ?? autoCalcMode;
        const optimized = optimizeNutritionSystem({
            formData: { ...formData, amendmentRate: undefined, autoCalcMode: effectiveMode },
            results,
            calculationType: type,
            ratioSettings,
            prioritizeStock: useStockFirst,
            farmId,
            autoCalcMode: effectiveMode,
        });
        if (formData.amendmentRate !== undefined) {
            onFormDataChange({ amendmentRate: undefined });
        }
        setSelectedAmendment(optimized.selectedAmendment);
        setComplexFertilizer(optimized.complexFertilizer);
        setBasicFertilizers(optimized.basicFertilizers);
        setSpringFertilizer(optimized.springFertilizer);
        setSpringFertilizerRate(optimized.springFertilizerRate);
        setNitrogenFertilizer(optimized.nitrogenFertilizer);
        setPotassiumFertilizer(optimized.potassiumFertilizer);
        setFertigationRates(optimized.fertigationRates);
        setAutoAppliedFlash(true);
        window.setTimeout(() => setAutoAppliedFlash(false), 1800);
    };

    const handleAutoOptimize = () => runAutoOptimize(prioritizeStock);

    const handleSelectAutoCalcMode = (nextMode: AutoCalculationMode) => {
        if (nextMode === autoCalcMode) return;
        onFormDataChange({ autoCalcMode: nextMode });
        runAutoOptimize(prioritizeStock, nextMode);
    };

    const handleToggleStockPriority = () => {
        const next = !prioritizeStock;
        setPrioritizeStock(next);
        runAutoOptimize(next);
    };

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
            isManualRate: true,
        });
        setSpringFertilizer({
            n: '',
            p: '',
            k: '',
            ca: '',
            mg: '',
            enabled: false,
            kCompensation: 50,
            isManualRate: true,
        });
        setSpringFertilizerRate(null);
        setNitrogenFertilizer('');
        setPotassiumFertilizer('');
        if (isNonIrrigated) {
            setFertigationRates({ topdressingItems: [] });
        } else {
            setFertigationRates({});
        }
        setCollapsedStages({});
        requestAnimationFrame(() => {
            scrollToStage(showBasic ? 'stage-basic' : 'stage-starter');
        });
    };

    // Concise stage product summaries for scannable headers
    const basicSummaryTags = useMemo(() => {
        const tags: string[] = [];
        if (selectedAmendment) tags.push(selectedAmendment);
        if (complexFertilizer.enabled && parseFloat(complexFertilizer.rate || '0') > 0) {
            tags.push(`${complexFertilizer.name || 'NPK'} (${complexFertilizer.rate} кг)`);
        }
        (['N', 'P2O5', 'K2O', 'CaO', 'MgO'] as const).forEach((el) => {
            const sel = basicFertilizers[el];
            if (sel && !sel.skipBasic && (sel.manualRate ?? 0) > 0) {
                tags.push(`${sel.fertilizerName || el} (${Math.round(sel.manualRate ?? 0)} кг)`);
            }
        });
        return tags;
    }, [selectedAmendment, complexFertilizer, basicFertilizers]);

    const starterSummaryTags = useMemo(() => {
        if (!springFertilizer.enabled || !springFertilizerRate || springFertilizerRate <= 0) return [];
        return [`${springFertilizer.name || 'NPK'} (${Math.round(springFertilizerRate)} кг/га)`];
    }, [springFertilizer, springFertilizerRate]);

    const fertSummaryTags = useMemo(() => {
        if (!showFertigation) return [];
        if (isNonIrrigated) {
            return (fertigationRates.topdressingItems || [])
                .filter((i) => (i.rateKgPerHa ?? 0) > 0)
                .map((i) => `${i.fertilizerName} (${Math.round(i.rateKgPerHa ?? 0)} кг)`);
        }
        const tags: string[] = [];
        if (nitrogenFertilizer && (fertigationRates.nitrogen ?? 0) > 0) {
            tags.push(
                `${nitrogenFertilizer === 'urea' ? t('urea', lang) : t('ammoniumNitrate', lang)} (${fmt(fertigationRates.nitrogen ?? 0)} кг)`
            );
        }
        if ((fertigationRates.phosphorus ?? 0) > 0) {
            tags.push(`H₃PO₄ (${fmt(fertigationRates.phosphorus ?? 0)} кг)`);
        }
        if (potassiumFertilizer && (fertigationRates.potassium ?? 0) > 0) {
            tags.push(
                `${potassiumFertilizer === 'potassium-nitrate' ? 'KNO₃' : 'K₂SO₄'} (${fmt(fertigationRates.potassium ?? 0)} кг)`
            );
        }
        if ((fertigationRates.calcium ?? 0) > 0) {
            tags.push(`Ca(NO₃)₂ (${fmt(fertigationRates.calcium ?? 0)} кг)`);
        }
        if ((fertigationRates.magnesium ?? 0) > 0) {
            tags.push(`MgSO₄ (${fmt(fertigationRates.magnesium ?? 0)} кг)`);
        }
        return tags;
    }, [showFertigation, isNonIrrigated, fertigationRates, nitrogenFertilizer, potassiumFertilizer, lang]);

    const basicAndAmendCost = liveCost.amendmentPerHa + liveCost.basicPerHa;
    const costTotalSafe = Math.max(1, liveCost.totalPerHa);
    const basicCostPct = Math.round((basicAndAmendCost / costTotalSafe) * 100);
    const starterCostPct = Math.round((liveCost.starterPerHa / costTotalSafe) * 100);
    const fertCostPct = Math.max(0, 100 - basicCostPct - starterCostPct);

    const balanceBadge =
        balanceScorePct >= 92
            ? {
                  label: loc === 'uk' ? 'Оптимальний баланс' : loc === 'es' ? 'Balance óptimo' : 'Optimal balance',
                  cls: 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800/70',
              }
            : balanceScorePct >= 75
              ? {
                    label: loc === 'uk' ? 'Близько до норми' : loc === 'es' ? 'Cerca del objetivo' : 'Near target',
                    cls: 'bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800/70',
                }
              : {
                    label: loc === 'uk' ? 'Потребує корекції' : loc === 'es' ? 'Requiere ajuste' : 'Needs adjustment',
                    cls: 'bg-rose-50 dark:bg-rose-950/40 text-rose-800 dark:text-rose-300 border-rose-200 dark:border-rose-800/70',
                };

    const phNumeric = parseFloat(formData.ph || '7.0');
    const basicPhNote =
        !isNaN(phNumeric) && phNumeric <= 6.8
            ? loc === 'uk'
                ? `pH ${formData.ph} → рекомендована меліорація`
                : `pH ${formData.ph} → liming recommended`
            : undefined;

    const stageFlowItems = [
        ...(showBasic
            ? [
                  {
                      id: 'stage-basic',
                      key: 'basic',
                      stepNum: '1',
                      label: loc === 'uk' ? 'Основне внесення' : loc === 'es' ? 'Abonado de fondo' : 'Basic Application',
                      kgPerHa: basicPhysicalKg,
                      costPerHa: basicAndAmendCost,
                      hasData: basicPhysicalKg > 0 || Boolean(selectedAmendment),
                      accent: 'bg-emerald-600',
                      needsSummary: summarizeNonZeroNutrients(basicDemand),
                  },
              ]
            : []),
        {
            id: 'stage-starter',
            key: 'starter',
            stepNum: showBasic ? '2' : '1',
            label: loc === 'uk' ? 'Стартове внесення' : loc === 'es' ? 'Arranque' : 'Starter Application',
            kgPerHa: starterPhysicalKg,
            costPerHa: liveCost.starterPerHa,
            hasData: starterPhysicalKg > 0,
            accent: 'bg-amber-500',
            needsSummary: summarizeNonZeroNutrients(remainingBeforeStarter),
        },
        ...(showFertigation
            ? [
                  {
                      id: 'stage-fertigation',
                      key: 'fertigation',
                      stepNum: showBasic ? '3' : '2',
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
                      kgPerHa: fertPhysicalKg,
                      costPerHa: liveCost.fertigationPerHa,
                      hasData: fertPhysicalKg > 0,
                      accent: 'bg-sky-600',
                      needsSummary: summarizeNonZeroNutrients(remainingBeforeFertigation),
                  },
              ]
            : []),
    ];

    return (
        <div className="space-y-6">
            {/* 1. Clean Executive Header & Action Bar */}
            <div className="flex flex-col gap-3.5 pb-4 border-b border-slate-200 dark:border-slate-800">
                {/* Row 1: Field Title, Agronomic Metadata & Primary Actions */}
                <div className="flex flex-col md:flex-row md:items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2.5">
                            <h2 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-slate-100 tracking-tight break-words">
                                {formData.fieldName?.trim()
                                    ? `${formData.fieldName.trim()} — ${cultureName}`
                                    : cultureName}
                            </h2>
                            <span
                                className={`inline-flex items-center px-2.5 py-0.5 rounded-md border text-[11px] font-semibold shrink-0 ${
                                    isNonIrrigated
                                        ? 'bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800/70'
                                        : 'bg-sky-50 dark:bg-sky-950/40 text-sky-800 dark:text-sky-300 border-sky-200 dark:border-sky-800/70'
                                }`}
                            >
                                {irrigationLabel}
                            </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-slate-500 dark:text-slate-400 mt-1.5 tabular-nums">
                            {formData.hybridName?.trim() && (
                                <>
                                    <span className="font-medium text-slate-700 dark:text-slate-200">{formData.hybridName.trim()}</span>
                                    <span aria-hidden="true">·</span>
                                </>
                            )}
                            <span>
                                {loc === 'uk' ? 'Площа:' : 'Area:'}{' '}
                                <strong className="text-slate-700 dark:text-slate-200">
                                    {fieldArea} {loc === 'uk' ? 'га' : 'ha'}
                                </strong>
                            </span>
                            <span aria-hidden="true">·</span>
                            <span>
                                {loc === 'uk' ? 'Врожайність:' : 'Yield:'}{' '}
                                <strong className="text-slate-700 dark:text-slate-200">
                                    {formData.plannedYield} {loc === 'uk' ? 'т/га' : 't/ha'}
                                </strong>
                            </span>
                            <span aria-hidden="true">·</span>
                            <span>
                                pH <strong className="text-slate-700 dark:text-slate-200">{formData.ph || '7.0'}</strong>
                            </span>
                            {(() => {
                                const minInfo = calculateSoilNitrogenMineralization(
                                    formData,
                                    cultureParams.nitrogenMineralization ?? DEFAULT_NITROGEN_MINERALIZATION
                                );
                                if (!minInfo.soilTypeDef && minInfo.mode === 'missing_som') return null;
                                return (
                                    <>
                                        {minInfo.soilTypeDef && (
                                            <>
                                                <span aria-hidden="true">·</span>
                                                <span className="text-slate-600 dark:text-slate-300">
                                                    {minInfo.soilTypeDef.shortLabel[loc]}
                                                    {minInfo.somPct !== null ? ` (SOM ${minInfo.somPct}%)` : ''}
                                                </span>
                                            </>
                                        )}
                                        <span aria-hidden="true">·</span>
                                        <span
                                            className={
                                                minInfo.mode === 'practical_som'
                                                    ? 'font-semibold text-emerald-700 dark:text-emerald-400'
                                                    : 'text-slate-600 dark:text-slate-300'
                                            }
                                            title={
                                                minInfo.mode === 'practical_som' && minInfo.nMinRaw !== null
                                                    ? `N_min_adj = min(${minInfo.somPct}×22=${minInfo.nMinRaw}, ${minInfo.nCap}) × K_soil ${minInfo.kSoil.toFixed(2)} × K_irr ${minInfo.kIrr.toFixed(2)} × K_pH ${minInfo.kPh.toFixed(2)}`
                                                    : undefined
                                            }
                                        >
                                            {loc === 'uk' ? 'Мінералізація N:' : 'N min.:'}{' '}
                                            <strong>{minInfo.nitrogenKgPerHa} {loc === 'uk' ? 'кг/га' : 'kg/ha'}</strong>
                                        </span>
                                    </>
                                );
                            })()}
                        </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                        {showFertigation && !isNonIrrigated && (
                            <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800 rounded-lg px-2.5 py-1.5">
                                <span className="font-medium whitespace-nowrap">
                                    {loc === 'uk' ? 'Посів:' : 'Sowing:'}
                                </span>
                                <input
                                    type="date"
                                    value={formData.sowingDate || ''}
                                    onChange={(e) => onFormDataChange({ sowingDate: e.target.value })}
                                    className="bg-transparent text-xs font-semibold text-slate-900 dark:text-slate-100 focus:outline-none tabular-nums"
                                />
                            </label>
                        )}

                        {!isGroupMode ? (
                            <>
                                <button
                                    type="button"
                                    onClick={onSaveToHistory}
                                    className={`px-4 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 tabular-nums cursor-pointer ${
                                        isSavedToHistory
                                            ? 'bg-sky-100 dark:bg-sky-900/45 text-sky-800 dark:text-sky-300 border border-sky-300 dark:border-sky-700/80 hover:bg-sky-200 dark:hover:bg-sky-800/60'
                                            : 'bg-emerald-600 text-white hover:bg-emerald-700 shadow-xs'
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
                                        className="px-3.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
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
                                        className={`px-3.5 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                                            isRecorded
                                                ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/70'
                                                : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800/70'
                                        }`}
                                    >
                                        {isRecorded ? `✓ ${t('recordedButton', lang)}` : t('recordButton', lang)}
                                    </button>
                                )}
                                {onContinue && (
                                    <button
                                        type="button"
                                        onClick={onContinue}
                                        className="px-3.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                                    >
                                        + {t('continueButton', lang)}
                                    </button>
                                )}
                                {onOpenSaveModal && (
                                    <button
                                        type="button"
                                        onClick={onOpenSaveModal}
                                        className="px-4 py-2 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                                    >
                                        {loc === 'uk' ? 'Експорт XLSX' : 'Export XLSX'}
                                    </button>
                                )}
                            </>
                        )}
                    </div>
                </div>

                {/* Row 2: Navigation, Auto-Optimization & Editing Controls */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-100 dark:border-slate-800/80">
                    <div className="flex flex-wrap items-center gap-2">
                        <button
                            type="button"
                            onClick={onBack}
                            className="px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800/70 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                        >
                            ← {t('backButton', lang)}
                        </button>

                        <div
                            role="group"
                            aria-label={loc === 'uk' ? 'Режим авторозрахунку' : 'Auto-calculation mode'}
                            className="inline-flex items-center rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-100/80 dark:bg-slate-800 p-0.5 shrink-0"
                        >
                            <button
                                type="button"
                                onClick={() => handleSelectAutoCalcMode('optimum')}
                                title={
                                    loc === 'uk'
                                        ? 'Оптимум: лише безхлорні стартові комплексні добрива'
                                        : 'Optimum: chloride-free starter fertilizers only'
                                }
                                className={`px-2.5 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                                    autoCalcMode === 'optimum'
                                        ? 'bg-emerald-600 text-white shadow-xs'
                                        : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                                }`}
                            >
                                {loc === 'uk' ? 'Оптимум' : loc === 'es' ? 'Óptimo' : 'Optimum'}
                            </button>
                            <button
                                type="button"
                                onClick={() => handleSelectAutoCalcMode('budget')}
                                title={
                                    loc === 'uk'
                                        ? 'Бюджет: допускає хлорвмісні комплексні добрива у старті'
                                        : 'Budget: allows chloride-containing complex starter fertilizers'
                                }
                                className={`px-2.5 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                                    autoCalcMode === 'budget'
                                        ? 'bg-amber-500 text-white shadow-xs'
                                        : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                                }`}
                            >
                                {loc === 'uk' ? 'Бюджет' : loc === 'es' ? 'Económico' : 'Budget'}
                            </button>
                        </div>

                        <button
                            type="button"
                            onClick={handleToggleStockPriority}
                            aria-pressed={prioritizeStock}
                            title={
                                loc === 'uk'
                                    ? 'При автопідборі надавати перевагу добривам, що вже є на складі господарства, щоб зменшити бюджет закупівлі'
                                    : 'Prioritize fertilizers currently available in farm warehouse stock during auto-optimization'
                            }
                            className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                                prioritizeStock
                                    ? 'bg-teal-600 text-white border-teal-600 shadow-xs'
                                    : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800/70'
                            }`}
                        >
                            <span
                                className={`w-2 h-2 rounded-full ${
                                    prioritizeStock ? 'bg-teal-200 dark:bg-teal-900/60' : 'bg-slate-300 dark:bg-slate-600'
                                }`}
                            />
                            <span>
                                {loc === 'uk'
                                    ? 'Пріоритет складу'
                                    : loc === 'es'
                                      ? 'Priorizar almacén'
                                      : 'Stock first'}
                            </span>
                        </button>

                        <button
                            type="button"
                            onClick={handleAutoOptimize}
                            title={
                                loc === 'uk'
                                    ? 'Автоматично підібрати добрива за принципом: оптимальний баланс у ґрунті + найнижча ціна'
                                    : 'Auto-select fertilizers for optimal soil balance and lowest cost'
                            }
                            className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                                autoAppliedFlash
                                    ? 'bg-emerald-600 text-white border-emerald-600'
                                    : 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800/70 hover:bg-emerald-100 dark:hover:bg-emerald-900/60'
                            }`}
                        >
                            <svg xmlns="http://www.w3.org/2000/svg" className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.2}>
                                <path strokeLinecap="round" strokeLinejoin="round" d="M13 10V3L4 14h7v7l9-11h-7z" />
                            </svg>
                            <span>
                                {autoAppliedFlash
                                    ? loc === 'uk'
                                        ? 'Підібрано ✓'
                                        : 'Optimized ✓'
                                    : loc === 'uk'
                                      ? 'Автопідбір'
                                      : loc === 'es'
                                        ? 'Auto-optimizar'
                                        : 'Auto-optimize'}
                            </span>
                        </button>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                        <button
                            type="button"
                            onClick={handleUndo}
                            disabled={!canUndo}
                            title={
                                loc === 'uk'
                                    ? 'Скасувати останню дію (Ctrl+Z)'
                                    : loc === 'es'
                                      ? 'Deshacer la última acción (Ctrl+Z)'
                                      : 'Undo last action (Ctrl+Z)'
                            }
                            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800/70 disabled:opacity-40 disabled:cursor-not-allowed rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer tabular-nums"
                        >
                            <svg xmlns="http://www.w3.org/2000/svg" className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.2}>
                                <path strokeLinecap="round" strokeLinejoin="round" d="M3 10h10a5 5 0 015 5v2M3 10l5-5M3 10l5 5" />
                            </svg>
                            <span>
                                {loc === 'uk'
                                    ? 'Відмінити'
                                    : loc === 'es'
                                      ? 'Deshacer'
                                      : 'Undo'}
                                {undoStack.length > 1 ? ` (${undoStack.length})` : ''}
                            </span>
                        </button>

                        <button
                            type="button"
                            onClick={handleClearAll}
                            disabled={!hasAnySelection}
                            className="px-3 py-2 text-xs font-semibold text-rose-700 dark:text-rose-400 bg-white dark:bg-slate-900 border border-rose-200 dark:border-rose-800/70 hover:bg-rose-50 dark:hover:bg-rose-950/60 disabled:opacity-40 disabled:cursor-not-allowed rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                        >
                            {loc === 'uk' ? 'Очистити все' : loc === 'es' ? 'Limpiar todo' : 'Clear all'}
                        </button>
                    </div>
                </div>
            </div>

            {isAdmin && (
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-3">
                    <div
                        role="tablist"
                        aria-label={loc === 'uk' ? 'Вкладки кроку 3' : 'Step 3 tabs'}
                        className="inline-flex items-center rounded-xl bg-slate-100 dark:bg-slate-800 p-1 border border-slate-200 dark:border-slate-800"
                    >
                        <button
                            type="button"
                            role="tab"
                            aria-selected={activeTab === 'builder'}
                            onClick={() => setActiveTab('builder')}
                            className={`px-3.5 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                                activeTab === 'builder'
                                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                            }`}
                        >
                            {loc === 'uk'
                                ? 'Система живлення'
                                : loc === 'es'
                                  ? 'Sistema de nutrición'
                                  : 'Nutrition system'}
                        </button>
                        <button
                            type="button"
                            role="tab"
                            aria-selected={activeTab === 'audit'}
                            onClick={() => setActiveTab('audit')}
                            className={`px-3.5 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                                activeTab === 'audit'
                                    ? 'bg-white dark:bg-slate-900 text-emerald-800 dark:text-emerald-300 shadow-xs'
                                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                            }`}
                        >
                            {loc === 'uk'
                                ? 'Хід розрахунку'
                                : loc === 'es'
                                  ? 'Paso a paso del cálculo'
                                  : 'Calculation breakdown'}
                        </button>
                    </div>
                    <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400 whitespace-nowrap">
                        {loc === 'uk'
                            ? 'Режим перевірки логіки (адміністратор)'
                            : 'Admin calculation audit view'}
                    </span>
                </div>
            )}

            {isAdmin && activeTab === 'audit' ? (
                <CalculationAuditView
                    formData={formData}
                    results={results}
                    cultureParams={cultureParams}
                    ratioSettings={ratioSettings}
                    showBasic={showBasic}
                    showFertigation={showFertigation}
                    fieldArea={fieldArea}
                    basicDemand={basicDemand}
                    basicSupplied={basicSupplied}
                    basicSurplus={basicSurplus}
                    starterSupplied={starterSupplied}
                    fertSupplied={fertSupplied}
                    totalDemand={totalDemand}
                    totalSupplied={totalSupplied}
                    remainingBeforeStarter={remainingBeforeStarter}
                    remainingBeforeFertigation={remainingBeforeFertigation}
                    selectedAmendment={selectedAmendment}
                    complexFertilizer={complexFertilizer}
                    basicFertilizers={basicFertilizers}
                    springFertilizer={springFertilizer}
                    springFertilizerRate={springFertilizerRate}
                    nitrogenFertilizer={nitrogenFertilizer}
                    potassiumFertilizer={potassiumFertilizer}
                    fertigationRates={fertigationRates}
                    liveCost={liveCost}
                    lang={lang}
                />
            ) : (
                <>
            {/* 2. Dual-Principle Executive Overview: Soil Balance + Optimal Cost */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
                {/* Principle 1: Optimal Soil & Crop Nutrient Balance */}
                <div className="lg:col-span-7 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 flex flex-col justify-between gap-4">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                        <div>
                            <div className="text-[11px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
                                {loc === 'uk'
                                    ? 'Принцип 1 · Баланс елементів у ґрунті'
                                    : loc === 'es'
                                      ? 'Principio 1 · Balance de nutrientes'
                                      : 'Principle 1 · Soil & Crop Balance'}
                            </div>
                            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                                {loc === 'uk'
                                    ? 'Внесено діючої речовини проти розрахованої потреби (кг/га д.р.)'
                                    : 'Supplied active nutrients vs. calculated demand (kg/ha a.i.)'}
                            </p>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                            <span
                                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-bold tabular-nums ${balanceBadge.cls}`}
                            >
                                <span>{balanceScorePct}%</span>
                                <span className="font-semibold">· {balanceBadge.label}</span>
                            </span>
                        </div>
                    </div>

                    {/* 5 Crisp Visual Progress Bars */}
                    <div className="space-y-2.5 tabular-nums">
                        {ELEMENTS.map((el) => {
                            const demand = totalDemand[el];
                            const supplied = Math.round(totalSupplied[el] * 10) / 10;
                            const assessment = assessCoverageStatus(demand, supplied, loc);
                            const pct =
                                demand > 0.5
                                    ? Math.round((supplied / demand) * 100)
                                    : supplied > 0.5
                                      ? 120
                                      : 100;
                            const barWidth = Math.min(100, Math.max(supplied > 0.5 ? 4 : 0, pct));
                            const diff = Math.round((supplied - demand) * 10) / 10;
                            const diffLabel =
                                demand <= 0.5 && supplied <= 0.5
                                    ? '✓'
                                    : Math.abs(diff) < 0.5
                                      ? '0 кг'
                                      : diff > 0
                                        ? `+${fmt(diff)} кг`
                                        : `${fmt(diff)} кг`;

                            return (
                                <div key={el} className="grid grid-cols-[5.5rem_1fr_auto] items-center gap-3">
                                    <div className="flex items-baseline gap-1.5 min-w-0">
                                        <span className="text-xs font-extrabold text-slate-900 dark:text-slate-100 w-10 shrink-0">
                                            {ELEMENT_LABELS[el]}
                                        </span>
                                        <span className="text-[11px] text-slate-400 truncate hidden sm:inline">
                                            {ELEMENT_NAMES[el][loc]}
                                        </span>
                                    </div>

                                    <div className="flex items-center gap-2.5 min-w-0">
                                        <div className="h-2.5 flex-1 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                                            <div
                                                className={`h-full rounded-full transition-all duration-300 ${getGaugeBarClass(assessment.status)}`}
                                                style={{ width: `${barWidth}%` }}
                                            />
                                        </div>
                                        <span className="text-xs font-semibold text-slate-700 dark:text-slate-200 w-24 text-right whitespace-nowrap">
                                            <strong className="text-slate-900 dark:text-slate-100">{fmt(supplied)}</strong>
                                            <span className="text-slate-400 font-normal"> / {fmt(demand)}</span>
                                        </span>
                                    </div>

                                    <span
                                        className={`inline-flex items-center justify-center min-w-[4.25rem] px-2 py-0.5 rounded-md border text-[11px] font-semibold whitespace-nowrap ${getDeltaBadgeClass(assessment.status)}`}
                                    >
                                        {diffLabel}
                                    </span>
                                </div>
                            );
                        })}
                    </div>

                    {/* Expandable Detail Links */}
                    <div className="pt-3 border-t border-slate-100 dark:border-slate-800/80 flex flex-wrap items-center justify-between gap-2 text-xs">
                        <button
                            type="button"
                            onClick={() => setShowDetailedMatrix((prev) => !prev)}
                            className="font-semibold text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white transition-colors cursor-pointer"
                        >
                            {showDetailedMatrix
                                ? loc === 'uk'
                                    ? 'Сховати таблицю по етапах ▲'
                                    : 'Hide stage matrix ▲'
                                : loc === 'uk'
                                  ? 'Таблиця балансу по етапах ▼'
                                  : 'Stage-by-stage balance table ▼'}
                        </button>
                        <button
                            type="button"
                            onClick={() => setShowAdvisor((prev) => !prev)}
                            className="font-semibold text-emerald-700 dark:text-emerald-400 hover:text-emerald-800 dark:hover:text-emerald-300 transition-colors cursor-pointer"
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
                </div>

                {/* Principle 2: Optimal System Cost */}
                <div className="lg:col-span-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 flex flex-col justify-between gap-4">
                    <div>
                        <div className="flex items-start justify-between gap-2">
                            <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                                {loc === 'uk'
                                    ? 'Принцип 2 · Оптимальна ціна'
                                    : loc === 'es'
                                      ? 'Principio 2 · Coste óptimo'
                                      : 'Principle 2 · Optimal Cost'}
                            </div>
                            <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 whitespace-nowrap">
                                {liveCost.totalLines === 0
                                    ? '—'
                                    : liveCost.realPriceLines === liveCost.totalLines
                                      ? loc === 'uk'
                                          ? 'З бази цін'
                                          : 'From Price DB'
                                      : liveCost.realPriceLines > 0
                                        ? loc === 'uk'
                                            ? `База цін (${liveCost.realPriceLines}/${liveCost.totalLines})`
                                            : `Price DB (${liveCost.realPriceLines}/${liveCost.totalLines})`
                                        : loc === 'uk'
                                          ? 'Орієнтовна ринкова'
                                          : 'Market reference'}
                            </span>
                        </div>

                        <div className="mt-2.5 flex items-baseline gap-2 tabular-nums">
                            <span className="text-3xl font-extrabold text-slate-900 dark:text-slate-100 tracking-tight">
                                {fmtMoney(liveCost.totalPerHa, loc)} ₴
                            </span>
                            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                                / {loc === 'uk' ? 'га' : 'ha'}
                            </span>
                        </div>
                        <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                            {loc === 'uk' ? 'На все поле' : 'Total for field'} ({fieldArea}{' '}
                            {loc === 'uk' ? 'га' : 'ha'}):{' '}
                            <strong className="text-slate-800 dark:text-slate-100">
                                {fmtMoney(liveCost.totalForField, loc)} ₴
                            </strong>
                            {' · '}
                            <strong className="text-slate-800 dark:text-slate-100">
                                {basicPhysicalKg + starterPhysicalKg + fertPhysicalKg} кг/га
                            </strong>
                        </div>
                    </div>

                    {/* Stacked Stage Cost Bar + Breakdown */}
                    <div className="space-y-3">
                        <div className="h-2.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden flex">
                            {liveCost.totalPerHa > 0 && (
                                <>
                                    {basicAndAmendCost > 0 && (
                                        <div
                                            className="h-full bg-emerald-600 transition-all duration-300"
                                            style={{ width: `${basicCostPct}%` }}
                                        />
                                    )}
                                    {liveCost.starterPerHa > 0 && (
                                        <div
                                            className="h-full bg-amber-500 transition-all duration-300"
                                            style={{ width: `${starterCostPct}%` }}
                                        />
                                    )}
                                    {liveCost.fertigationPerHa > 0 && (
                                        <div
                                            className="h-full bg-sky-500 transition-all duration-300"
                                            style={{ width: `${fertCostPct}%` }}
                                        />
                                    )}
                                </>
                            )}
                        </div>

                        <div className="space-y-1.5 text-xs tabular-nums">
                            {showBasic && (
                                <div className="flex items-center justify-between gap-2">
                                    <span className="inline-flex items-center gap-2 text-slate-600 dark:text-slate-300">
                                        <span className="w-2.5 h-2.5 rounded-xs bg-emerald-600 shrink-0" />
                                        <span>{loc === 'uk' ? 'Основне + меліорант' : 'Basic + amendment'}</span>
                                    </span>
                                    <span className="font-bold text-slate-900 dark:text-slate-100">
                                        {fmtMoney(basicAndAmendCost, loc)} ₴/га
                                    </span>
                                </div>
                            )}
                            <div className="flex items-center justify-between gap-2">
                                <span className="inline-flex items-center gap-2 text-slate-600 dark:text-slate-300">
                                    <span className="w-2.5 h-2.5 rounded-xs bg-amber-500 shrink-0" />
                                    <span>{loc === 'uk' ? 'Стартове внесення' : 'Starter application'}</span>
                                </span>
                                <span className="font-bold text-slate-900 dark:text-slate-100">
                                    {fmtMoney(liveCost.starterPerHa, loc)} ₴/га
                                </span>
                            </div>
                            {showFertigation && (
                                <div className="flex items-center justify-between gap-2">
                                    <span className="inline-flex items-center gap-2 text-slate-600 dark:text-slate-300">
                                        <span className="w-2.5 h-2.5 rounded-xs bg-sky-500 shrink-0" />
                                        <span>
                                            {isNonIrrigated
                                                ? loc === 'uk'
                                                    ? 'Підживлення'
                                                    : 'Topdressing'
                                                : loc === 'uk'
                                                  ? 'Фертигація'
                                                  : 'Fertigation'}
                                        </span>
                                    </span>
                                    <span className="font-bold text-slate-900 dark:text-slate-100">
                                        {fmtMoney(liveCost.fertigationPerHa, loc)} ₴/га
                                    </span>
                                </div>
                            )}
                        </div>
                    </div>

                    <div className="pt-3 border-t border-slate-100 dark:border-slate-800/80 text-[11px] text-slate-500 dark:text-slate-400 flex items-center justify-between gap-2">
                        <span>
                            {loc === 'uk'
                                ? 'Усі норми нижче можна змінити вручну'
                                : 'Every rate below can be edited manually'}
                        </span>
                        <button
                            type="button"
                            onClick={() => scrollToStage(showBasic ? 'stage-basic' : 'stage-starter')}
                            className="font-semibold text-emerald-700 dark:text-emerald-400 hover:text-emerald-800 dark:hover:text-emerald-300 whitespace-nowrap cursor-pointer"
                        >
                            {loc === 'uk' ? 'Редагувати ↓' : 'Edit ↓'}
                        </button>
                    </div>
                </div>
            </div>

            {/* Optional Expandable Stage-by-Stage Balance Table */}
            {showDetailedMatrix && (
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
                    <div className="overflow-x-auto">
                        <table className="w-full text-xs text-right border-collapse tabular-nums">
                            <thead>
                                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                                    <th className="py-2.5 px-4 text-left">{loc === 'uk' ? 'Етап / Показник' : 'Stage / Metric'}</th>
                                    {ELEMENTS.map((el) => (
                                        <th key={el} className="py-2.5 px-3 font-bold text-slate-700 dark:text-slate-200">
                                            {ELEMENT_LABELS[el]}
                                        </th>
                                    ))}
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                                <tr>
                                    <td className="py-2 px-4 text-left font-semibold text-slate-700 dark:text-slate-200 whitespace-nowrap">
                                        {loc === 'uk' ? 'Розрахована потреба' : 'Target Demand'}
                                    </td>
                                    {ELEMENTS.map((el) => (
                                        <td key={el} className="py-2 px-3 font-bold text-slate-900 dark:text-slate-100">
                                            {fmt(totalDemand[el])}
                                        </td>
                                    ))}
                                </tr>
                                {showBasic && (
                                    <tr className="text-slate-600 dark:text-slate-300">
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
                                <tr className="text-slate-600 dark:text-slate-300">
                                    <td className="py-1.5 px-4 text-left whitespace-nowrap">
                                        {showBasic ? '2. ' : '1. '}
                                        {loc === 'uk' ? 'Стартове' : 'Starter'}
                                    </td>
                                    {ELEMENTS.map((el) => (
                                        <td key={el} className="py-1.5 px-3">
                                            {starterSupplied[el] > 0.05 ? fmt(starterSupplied[el]) : '—'}
                                        </td>
                                    ))}
                                </tr>
                                {showFertigation && (
                                    <tr className="text-slate-600 dark:text-slate-300">
                                        <td className="py-1.5 px-4 text-left whitespace-nowrap">
                                            {showBasic ? '3. ' : '2. '}
                                            {isNonIrrigated
                                                ? loc === 'uk'
                                                    ? 'Підживлення'
                                                    : 'Topdressing'
                                                : loc === 'uk'
                                                  ? 'Фертигація'
                                                  : 'Fertigation'}
                                        </td>
                                        {ELEMENTS.map((el) => (
                                            <td key={el} className="py-1.5 px-3">
                                                {fertSupplied[el] > 0.05 ? fmt(fertSupplied[el]) : '—'}
                                            </td>
                                        ))}
                                    </tr>
                                )}
                                <tr className="border-t border-slate-200 dark:border-slate-800 font-bold">
                                    <td className="py-2 px-4 text-left text-slate-900 dark:text-slate-100 whitespace-nowrap">
                                        {loc === 'uk' ? 'Покриття (Баланс)' : 'Coverage (Balance)'}
                                    </td>
                                    {ELEMENTS.map((el) => {
                                        const supplied = totalSupplied[el];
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
                                                    {totalDemand[el] <= 0 && supplied <= 0 ? '✓' : `${diffStr} кг`}
                                                </span>
                                            </td>
                                        );
                                    })}
                                </tr>
                            </tbody>
                        </table>
                    </div>
                </div>
            )}

            {/* Optional Collapsible Formula Advisor */}
            {showAdvisor && <FormulaAdvisorSection data={formData} lang={lang} readOnly={false} />}

            {/* 2.5 Selected Fertilizers Summary Table for This Field */}
            <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
                <div className="px-5 py-3.5 bg-slate-50/70 dark:bg-slate-800/45 border-b border-slate-200/80 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
                    <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                            <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                                {loc === 'uk'
                                    ? 'Перелік обраних добрив для поля'
                                    : loc === 'es'
                                      ? 'Lista de fertilizantes seleccionados'
                                      : 'Selected Fertilizers for This Field'}
                            </h3>
                            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 tabular-nums">
                                {formData.fieldName?.trim() ? `· ${formData.fieldName.trim()}` : ''} ({fieldArea}{' '}
                                {loc === 'uk' ? 'га' : 'ha'})
                            </span>
                        </div>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                            {loc === 'uk'
                                ? 'Зведений список препаратів, норм на гектар та загальної потреби на всю площу поля'
                                : loc === 'es'
                                  ? 'Resumen de productos, dosis por hectárea y necesidad total del campo'
                                  : 'Consolidated list of products, per-hectare rates, and total field quantities'}
                        </p>
                    </div>
                    <div className="flex items-center gap-3 shrink-0 tabular-nums">
                        <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                            {liveCost.lines.length}{' '}
                            {loc === 'uk'
                                ? liveCost.lines.length === 1
                                    ? 'позиція'
                                    : liveCost.lines.length >= 2 && liveCost.lines.length <= 4
                                      ? 'позиції'
                                      : 'позицій'
                                : loc === 'es'
                                  ? 'productos'
                                  : 'items'}
                        </span>
                        <button
                            type="button"
                            onClick={() => setShowSelectedList((prev) => !prev)}
                            className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800/70 text-xs font-semibold text-slate-700 dark:text-slate-200 transition-colors cursor-pointer"
                        >
                            {showSelectedList
                                ? loc === 'uk'
                                    ? 'Згорнути ▴'
                                    : 'Collapse ▴'
                                : loc === 'uk'
                                  ? 'Показати ▾'
                                  : 'Show ▾'}
                        </button>
                    </div>
                </div>

                {showSelectedList && (
                    <>
                        {liveCost.lines.length === 0 ? (
                            <div className="px-5 py-8 text-center">
                                <p className="text-sm text-slate-500 dark:text-slate-400">
                                    {loc === 'uk'
                                        ? 'Добрива для цього поля ще не обрані.'
                                        : loc === 'es'
                                          ? 'Aún no se han seleccionado fertilizantes para este campo.'
                                          : 'No fertilizers selected for this field yet.'}
                                </p>
                                <button
                                    type="button"
                                    onClick={handleAutoOptimize}
                                    className="mt-3 inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-emerald-800 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/70 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 rounded-lg transition-colors cursor-pointer"
                                >
                                    ⚡ {loc === 'uk' ? 'Підібрати автоматично' : 'Auto-select fertilizers'}
                                </button>
                            </div>
                        ) : (
                            <div className="overflow-x-auto">
                                <table className="w-full text-xs border-collapse tabular-nums">
                                    <thead>
                                        <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/45 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                                            <th className="py-2.5 px-4 text-left whitespace-nowrap">
                                                {loc === 'uk' ? 'Етап' : loc === 'es' ? 'Etapa' : 'Stage'}
                                            </th>
                                            <th className="py-2.5 px-3 text-left">
                                                {loc === 'uk' ? 'Добриво' : loc === 'es' ? 'Fertilizante' : 'Fertilizer'}
                                            </th>
                                            <th className="py-2.5 px-3 text-right whitespace-nowrap">
                                                {loc === 'uk' ? 'Норма / га' : 'Rate / ha'}
                                            </th>
                                             <th className="py-2.5 px-3 text-right whitespace-nowrap">
                                                {loc === 'uk'
                                                    ? `На поле (${fieldArea} га)`
                                                    : `Field (${fieldArea} ha)`}
                                            </th>
                                            <th className="py-2.5 px-3 text-right whitespace-nowrap">
                                                {loc === 'uk'
                                                    ? 'Склад / Докупити'
                                                    : loc === 'es'
                                                      ? 'Stock / Comprar'
                                                      : 'Stock / Buy'}
                                            </th>
                                            <th className="py-2.5 px-3 text-right whitespace-nowrap hidden md:table-cell">
                                                {loc === 'uk' ? 'Ціна, ₴/т' : 'Price, ₴/t'}
                                            </th>
                                            <th className="py-2.5 px-3 text-right whitespace-nowrap">
                                                {loc === 'uk' ? 'Вартість / га' : 'Cost / ha'}
                                            </th>
                                            <th className="py-2.5 px-4 text-right whitespace-nowrap">
                                                {loc === 'uk' ? 'Всього на поле' : 'Total field'}
                                            </th>
                                            <th className="py-2.5 pr-4 pl-1 w-10" aria-label="Edit" />
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                                        {liveCost.lines.map((line, idx) => {
                                            const isAmend = line.stage === 'amendment';
                                            const stageMeta =
                                                line.stage === 'amendment'
                                                    ? {
                                                          dot: 'bg-teal-600',
                                                          label: loc === 'uk' ? 'Меліорація' : 'Amendment',
                                                          targetId: 'stage-basic',
                                                          targetKey: 'basic',
                                                      }
                                                    : line.stage === 'basic'
                                                      ? {
                                                            dot: 'bg-emerald-600',
                                                            label: loc === 'uk' ? 'Основне' : 'Basic',
                                                            targetId: 'stage-basic',
                                                            targetKey: 'basic',
                                                        }
                                                      : line.stage === 'starter'
                                                        ? {
                                                              dot: 'bg-amber-500',
                                                              label: loc === 'uk' ? 'Стартове' : 'Starter',
                                                              targetId: 'stage-starter',
                                                              targetKey: 'starter',
                                                          }
                                                        : {
                                                              dot: 'bg-sky-500',
                                                              label: isNonIrrigated
                                                                  ? loc === 'uk'
                                                                      ? 'Підживлення'
                                                                      : 'Topdressing'
                                                                  : loc === 'uk'
                                                                    ? 'Фертигація'
                                                                    : 'Fertigation',
                                                              targetId: 'stage-fertigation',
                                                              targetKey: 'fertigation',
                                                          };

                                            const totalFieldKg = line.rateKgPerHa * fieldArea;
                                            const ratePerHaDisplay = isAmend
                                                ? `${fmt(line.rateKgPerHa / 1000)} ${loc === 'uk' ? 'т/га' : 't/ha'}`
                                                : `${fmt(line.rateKgPerHa)} ${loc === 'uk' ? 'кг/га' : 'kg/ha'}`;

                                            const totalFieldDisplay =
                                                totalFieldKg >= 1000
                                                    ? `${(totalFieldKg / 1000).toFixed(2)} ${loc === 'uk' ? 'т' : 't'}`
                                                    : `${fmt(totalFieldKg)} ${loc === 'uk' ? 'кг' : 'kg'}`;

                                            const totalFieldSubKg =
                                                totalFieldKg >= 1000 && !isAmend
                                                    ? `${Math.round(totalFieldKg).toLocaleString(loc === 'uk' ? 'uk-UA' : 'en-US')} ${loc === 'uk' ? 'кг' : 'kg'}`
                                                    : null;

                                            const lineTotalCostForField = line.costPerHaUah * fieldArea;
                                            const lineCov = stockCoverage.byLine[idx];
                                            const fmtMass = (kg: number) =>
                                                kg >= 1000
                                                    ? `${(kg / 1000).toFixed(2)} ${loc === 'uk' ? 'т' : 't'}`
                                                    : `${Math.round(kg)} ${loc === 'uk' ? 'кг' : 'kg'}`;

                                            return (
                                                <tr
                                                    key={`${line.stage}-${line.catalogId || line.name}-${idx}`}
                                                    className="hover:bg-slate-50/70 dark:hover:bg-slate-800/70 transition-colors"
                                                >
                                                    <td className="py-2.5 px-4 whitespace-nowrap">
                                                        <span className="inline-flex items-center gap-2 text-slate-700 dark:text-slate-200 font-medium">
                                                            <span className={`w-2 h-2 rounded-full shrink-0 ${stageMeta.dot}`} />
                                                            <span>{stageMeta.label}</span>
                                                        </span>
                                                    </td>
                                                    <td className="py-2.5 px-3">
                                                        <div className="flex flex-wrap items-center gap-1.5">
                                                            <span className="font-semibold text-slate-900 dark:text-slate-100">{line.name}</span>
                                                            {line.containsChloride === true && (
                                                                <span className="inline-flex items-center px-1.5 py-0.5 rounded border border-amber-200 dark:border-amber-800/70 bg-amber-50 dark:bg-amber-950/40 text-[10px] font-semibold text-amber-800 dark:text-amber-300 whitespace-nowrap">
                                                                    {loc === 'uk' ? 'з Cl' : 'Cl'}
                                                                </span>
                                                            )}
                                                            {line.stage === 'starter' && line.containsChloride === false && (
                                                                <span className="inline-flex items-center px-1.5 py-0.5 rounded border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50 dark:bg-emerald-950/40 text-[10px] font-semibold text-emerald-700 dark:text-emerald-400 whitespace-nowrap">
                                                                    {loc === 'uk' ? 'без Cl' : 'Cl-free'}
                                                                </span>
                                                            )}
                                                        </div>
                                                        {line.formula && (
                                                            <div className="text-[11px] text-slate-400 mt-0.5">
                                                                {line.formula}
                                                            </div>
                                                        )}
                                                    </td>
                                                    <td className="py-2.5 px-3 text-right font-semibold text-slate-800 dark:text-slate-100 whitespace-nowrap">
                                                        {ratePerHaDisplay}
                                                    </td>
                                                    <td className="py-2.5 px-3 text-right whitespace-nowrap">
                                                        <div className="font-bold text-slate-900 dark:text-slate-100">{totalFieldDisplay}</div>
                                                        {totalFieldSubKg && (
                                                            <div className="text-[10px] text-slate-400">{totalFieldSubKg}</div>
                                                        )}
                                                    </td>
                                                    <td className="py-2.5 px-3 text-right whitespace-nowrap">
                                                        {lineCov?.status === 'covered' ? (
                                                            <div>
                                                                <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/70 text-[11px] font-semibold text-emerald-800 dark:text-emerald-300">
                                                                    ✓ {loc === 'uk' ? 'На складі' : 'In stock'}
                                                                </span>
                                                                <div className="text-[10px] text-slate-400 mt-0.5">
                                                                    {loc === 'uk' ? 'є' : 'avail.'} {fmtMass(lineCov.stockAvailableKg)}
                                                                </div>
                                                            </div>
                                                        ) : lineCov?.status === 'partial' ? (
                                                            <div>
                                                                <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/70 text-[11px] font-semibold text-amber-800 dark:text-amber-300">
                                                                    {loc === 'uk' ? 'Докупити' : 'Buy'} {fmtMass(lineCov.toBuyKg)}
                                                                </span>
                                                                <div className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5">
                                                                    {loc === 'uk' ? 'є на складі:' : 'in stock:'} {fmtMass(lineCov.coveredFromStockKg)}
                                                                </div>
                                                            </div>
                                                        ) : (
                                                            <div>
                                                                <span className="text-[11px] font-semibold text-rose-700 dark:text-rose-400">
                                                                    {loc === 'uk' ? 'Докупити' : 'Buy'} {fmtMass(lineCov?.toBuyKg ?? totalFieldKg)}
                                                                </span>
                                                                <div className="text-[10px] text-slate-400 mt-0.5">
                                                                    {loc === 'uk' ? 'склад: 0 кг' : 'stock: 0 kg'}
                                                                </div>
                                                            </div>
                                                        )}
                                                    </td>
                                                    <td
                                                        className="py-2.5 px-3 text-right text-slate-500 dark:text-slate-400 whitespace-nowrap hidden md:table-cell"
                                                        title={
                                                            line.isRealPrice
                                                                ? loc === 'uk'
                                                                    ? 'Ціна з бази цін'
                                                                    : 'From Price DB'
                                                                : loc === 'uk'
                                                                  ? 'Орієнтовна ринкова ціна'
                                                                  : 'Market reference price'
                                                        }
                                                    >
                                                        {fmtMoney(line.pricePerTonUah, loc)} ₴
                                                    </td>
                                                    <td className="py-2.5 px-3 text-right font-semibold text-slate-800 dark:text-slate-100 whitespace-nowrap">
                                                        {fmtMoney(line.costPerHaUah, loc)} ₴
                                                    </td>
                                                    <td className="py-2.5 px-4 text-right font-bold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                                                        {fmtMoney(lineTotalCostForField, loc)} ₴
                                                    </td>
                                                    <td className="py-2.5 pr-4 pl-1 text-right">
                                                        <button
                                                            type="button"
                                                            onClick={() => scrollToStage(stageMeta.targetId, stageMeta.targetKey)}
                                                            title={loc === 'uk' ? 'Перейти до редагування етапу' : 'Edit this stage'}
                                                            className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 hover:text-emerald-900 dark:hover:text-emerald-200 px-1.5 py-1 rounded hover:bg-emerald-50 dark:hover:bg-emerald-950/60 transition-colors cursor-pointer"
                                                        >
                                                            ✎
                                                        </button>
                                                    </td>
                                                </tr>
                                            );
                                        })}
                                    </tbody>
                                    <tfoot>
                                        {(() => {
                                            const fertOnlyKgPerHa = liveCost.lines
                                                .filter((l) => l.stage !== 'amendment')
                                                .reduce((s, l) => s + l.rateKgPerHa, 0);
                                            const amendTonsPerHa = liveCost.lines
                                                .filter((l) => l.stage === 'amendment')
                                                .reduce((s, l) => s + l.rateKgPerHa / 1000, 0);
                                            const totalFertFieldKg = fertOnlyKgPerHa * fieldArea;
                                            const totalAmendFieldTons = amendTonsPerHa * fieldArea;
                                            return (
                                                <tr className="border-t border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-800/45 font-bold text-slate-900 dark:text-slate-100">
                                                    <td colSpan={2} className="py-3 px-4 text-left">
                                                        {loc === 'uk' ? 'Разом по полю' : loc === 'es' ? 'Total del campo' : 'Field total'}
                                                    </td>
                                                    <td className="py-3 px-3 text-right whitespace-nowrap">
                                                        <div>
                                                            {Math.round(fertOnlyKgPerHa)} {loc === 'uk' ? 'кг/га' : 'kg/ha'}
                                                        </div>
                                                        {amendTonsPerHa > 0 && (
                                                            <div className="text-[10px] font-semibold text-teal-700 dark:text-teal-400">
                                                                + {fmt(amendTonsPerHa)} {loc === 'uk' ? 'т/га меліор.' : 't/ha amend.'}
                                                            </div>
                                                        )}
                                                    </td>
                                                    <td className="py-3 px-3 text-right whitespace-nowrap">
                                                        <div>
                                                            {totalFertFieldKg >= 1000
                                                                ? `${(totalFertFieldKg / 1000).toFixed(2)} ${loc === 'uk' ? 'т' : 't'}`
                                                                : `${Math.round(totalFertFieldKg)} ${loc === 'uk' ? 'кг' : 'kg'}`}
                                                        </div>
                                                        {totalAmendFieldTons > 0 && (
                                                            <div className="text-[10px] font-semibold text-teal-700 dark:text-teal-400">
                                                                + {fmt(totalAmendFieldTons)} {loc === 'uk' ? 'т меліор.' : 't amend.'}
                                                            </div>
                                                        )}
                                                    </td>
                                                    <td className="py-3 px-3 text-right whitespace-nowrap">
                                                        {stockCoverage.totalToBuyKg <= 0.5 ? (
                                                            <span className="text-emerald-700 dark:text-emerald-400 font-bold">
                                                                ✓ {loc === 'uk' ? 'Покрито складом' : 'Covered'}
                                                            </span>
                                                        ) : (
                                                            <div>
                                                                <span className="text-rose-700 dark:text-rose-400 font-bold">
                                                                    {stockCoverage.totalToBuyKg >= 1000
                                                                        ? `${(stockCoverage.totalToBuyKg / 1000).toFixed(2)} ${loc === 'uk' ? 'т' : 't'}`
                                                                        : `${Math.round(stockCoverage.totalToBuyKg)} ${loc === 'uk' ? 'кг' : 'kg'}`}
                                                                </span>
                                                                <div className="text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                                                                    {loc === 'uk' ? 'до закупівлі' : 'to purchase'}
                                                                </div>
                                                            </div>
                                                        )}
                                                    </td>
                                                    <td className="py-3 px-3 hidden md:table-cell" />
                                                    <td className="py-3 px-3 text-right whitespace-nowrap text-emerald-800 dark:text-emerald-300">
                                                        {fmtMoney(liveCost.totalPerHa, loc)} ₴
                                                    </td>
                                                    <td className="py-3 px-4 text-right whitespace-nowrap text-emerald-800 dark:text-emerald-300">
                                                        {fmtMoney(liveCost.totalForField, loc)} ₴
                                                    </td>
                                                    <td className="py-3 pr-4 pl-1" />
                                                </tr>
                                            );
                                        })()}
                                    </tfoot>
                                </table>

                                {/* Concise Field Procurement Plan Bar */}
                                <div className="px-5 py-3.5 bg-slate-50/70 dark:bg-slate-800/45 border-t border-slate-200/80 dark:border-slate-800 flex flex-wrap items-center justify-between gap-4 tabular-nums">
                                    <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs">
                                        <div>
                                            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 block">
                                                {loc === 'uk' ? 'План закупівлі по полю' : 'Field Procurement Plan'}
                                            </span>
                                            <span className="text-slate-600 dark:text-slate-300">
                                                {loc === 'uk' ? 'Покриття зі складу:' : 'Warehouse coverage:'}{' '}
                                                <strong
                                                    className={
                                                        stockCoverage.coveragePct >= 80
                                                            ? 'text-emerald-700 dark:text-emerald-400'
                                                            : stockCoverage.coveragePct > 0
                                                              ? 'text-amber-700 dark:text-amber-400'
                                                              : 'text-slate-700 dark:text-slate-200'
                                                    }
                                                >
                                                    {stockCoverage.coveragePct}%
                                                </strong>
                                            </span>
                                        </div>

                                        <div className="h-7 w-px bg-slate-200 dark:bg-slate-700 hidden sm:block" />

                                        <div>
                                            <span className="text-[10px] font-semibold text-slate-500 dark:text-slate-400 block">
                                                {loc === 'uk' ? 'Є на складі' : 'Covered from stock'}
                                            </span>
                                            <span className="font-bold text-emerald-700 dark:text-emerald-400">
                                                {stockCoverage.totalCoveredKg >= 1000
                                                    ? `${(stockCoverage.totalCoveredKg / 1000).toFixed(2)} ${loc === 'uk' ? 'т' : 't'}`
                                                    : `${Math.round(stockCoverage.totalCoveredKg)} ${loc === 'uk' ? 'кг' : 'kg'}`}
                                                {stockCoverage.coveredValueUah > 0 && (
                                                    <span className="text-slate-500 dark:text-slate-400 font-medium">
                                                        {' '}
                                                        ({fmtMoney(stockCoverage.coveredValueUah, loc)} ₴)
                                                    </span>
                                                )}
                                            </span>
                                        </div>

                                        <div className="h-7 w-px bg-slate-200 dark:bg-slate-700 hidden sm:block" />

                                        <div>
                                            <span className="text-[10px] font-semibold text-slate-500 dark:text-slate-400 block">
                                                {loc === 'uk' ? 'Потрібно докупити' : 'Purchase needed'}
                                            </span>
                                            <span
                                                className={`font-extrabold ${
                                                    stockCoverage.purchaseBudgetUah > 0
                                                        ? 'text-rose-700 dark:text-rose-400'
                                                        : 'text-emerald-700 dark:text-emerald-400'
                                                }`}
                                            >
                                                {stockCoverage.totalToBuyKg <= 0.5
                                                    ? loc === 'uk'
                                                        ? '0 ₴ (усе є на складі)'
                                                        : '0 ₴ (all in stock)'
                                                    : `${fmtMoney(stockCoverage.purchaseBudgetUah, loc)} ₴`}
                                            </span>
                                        </div>
                                    </div>

                                    {!stockCoverage.hasAnyWarehouseStock ? (
                                        <span className="text-[11px] text-slate-500 dark:text-slate-400">
                                            {loc === 'uk'
                                                ? 'Внесіть залишки у «Бази даних → Склад», щоб автоматично розраховувати дефіцит'
                                                : 'Add inventory in Databases → Warehouse to track deficits automatically'}
                                        </span>
                                    ) : (
                                        prioritizeStock && (
                                            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-teal-50 dark:bg-teal-950/40 border border-teal-200 dark:border-teal-800/70 text-[11px] font-semibold text-teal-800 dark:text-teal-300">
                                                ✓ {loc === 'uk' ? 'Активний режим «Пріоритет складу»' : 'Stock-first mode active'}
                                            </span>
                                        )
                                    )}
                                </div>
                            </div>
                        )}
                    </>
                )}
            </section>

            {/* 3. Visual 3-Stage Quick-Jump Flow Strip */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                {stageFlowItems.map((item) => (
                    <button
                        key={item.id}
                        type="button"
                        onClick={() => scrollToStage(item.id, item.key)}
                        className="group rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-emerald-300 dark:hover:border-emerald-700/80 hover:shadow-xs px-4 py-3 text-left transition-all cursor-pointer flex flex-col justify-between gap-2"
                    >
                        <div className="flex items-center justify-between gap-3 w-full">
                            <div className="flex items-center gap-3 min-w-0">
                                <span
                                    className={`w-7 h-7 rounded-lg text-white text-xs font-extrabold flex items-center justify-center shrink-0 ${
                                        item.hasData ? item.accent : 'bg-slate-300 dark:bg-slate-600'
                                    }`}
                                >
                                    {item.stepNum}
                                </span>
                                <div className="min-w-0">
                                    <div className="text-xs font-bold text-slate-900 dark:text-slate-100 group-hover:text-emerald-700 dark:group-hover:text-emerald-300 transition-colors truncate">
                                        {item.label}
                                    </div>
                                    <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums truncate">
                                        {item.kgPerHa > 0
                                            ? `${item.kgPerHa} кг/га`
                                            : loc === 'uk'
                                              ? 'не обрано'
                                              : 'not selected'}
                                    </div>
                                </div>
                            </div>
                            <div className="text-right shrink-0 tabular-nums">
                                <div className="text-xs font-bold text-slate-900 dark:text-slate-100">
                                    {fmtMoney(item.costPerHa, loc)} ₴
                                </div>
                                <div className="text-[10px] text-slate-400">
                                    / {loc === 'uk' ? 'га' : 'ha'}
                                </div>
                            </div>
                        </div>

                        <div className="pt-2 border-t border-slate-100 dark:border-slate-800/80 text-[11px] text-slate-600 dark:text-slate-300 tabular-nums truncate w-full">
                            <span className="text-slate-400 font-medium">
                                {loc === 'uk' ? 'Потрібно (д.р.): ' : 'Need (a.i.): '}
                            </span>
                            {item.needsSummary.length > 0 ? (
                                <span className="font-semibold text-slate-700 dark:text-slate-200">
                                    {item.needsSummary.join(' · ')}
                                </span>
                            ) : (
                                <span className="text-emerald-700 dark:text-emerald-400 font-semibold">0 кг/га</span>
                            )}
                        </div>
                    </button>
                ))}
            </div>

            {/* 4. All Stages on One Page (Cleanly Structured & Fully Editable) */}
            <div className="space-y-5">
                {showBasic && (
                    <section
                        id="stage-basic"
                        className="scroll-mt-24 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden"
                    >
                        <div className="px-5 py-4 bg-slate-50/70 dark:bg-slate-800/45 border-b border-slate-200/80 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
                            <div className="flex items-center gap-3 min-w-0">
                                <span className="w-7 h-7 rounded-lg bg-emerald-600 text-white text-xs font-extrabold flex items-center justify-center shrink-0">
                                    1
                                </span>
                                <div className="min-w-0">
                                    <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                                        {loc === 'uk'
                                            ? 'Основне внесення та меліорація'
                                            : loc === 'es'
                                              ? 'Abonado de fondo y enmienda'
                                              : 'Basic Application & Amendment'}
                                    </h3>
                                    {basicSummaryTags.length > 0 && (
                                        <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                                            {basicSummaryTags.join(' · ')}
                                        </p>
                                    )}
                                </div>
                            </div>
                            <div className="flex items-center gap-3 shrink-0 tabular-nums">
                                <div className="text-right">
                                    <div className="text-xs font-bold text-slate-900 dark:text-slate-100">
                                        {fmtMoney(basicAndAmendCost, loc)} ₴/га
                                    </div>
                                    <div className="text-[11px] text-slate-500 dark:text-slate-400">{basicPhysicalKg} кг/га</div>
                                </div>
                                <button
                                    type="button"
                                    onClick={() => toggleStageCollapse('basic')}
                                    className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800/70 text-xs font-semibold text-slate-700 dark:text-slate-200 transition-colors cursor-pointer"
                                >
                                    {collapsedStages.basic
                                        ? loc === 'uk'
                                            ? 'Редагувати ▾'
                                            : 'Edit ▾'
                                        : loc === 'uk'
                                          ? 'Згорнути ▴'
                                          : 'Collapse ▴'}
                                </button>
                            </div>
                        </div>

                        <StageNutrientStrip
                            mode="basic"
                            title={
                                loc === 'uk'
                                    ? 'Потрібно внести на основному етапі (кг/га д.р.)'
                                    : loc === 'es'
                                      ? 'Nutrientes necesarios en abonado de fondo (kg/ha)'
                                      : 'Nutrients Needed for Basic Stage (kg/ha a.i.)'
                            }
                            subtitle={
                                loc === 'uk'
                                    ? 'Потреба доведення ґрунту до оптимуму · внесено / потрібно'
                                    : 'Soil buildup requirement · applied / needed'
                            }
                            target={basicDemand}
                            supplied={basicSupplied}
                            loc={loc}
                            phNote={basicPhNote}
                        />

                        {!collapsedStages.basic && (
                            <div className="p-5 sm:p-6">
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
                            </div>
                        )}
                    </section>
                )}

                <section
                    id="stage-starter"
                    className="scroll-mt-24 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden"
                >
                    <div className="px-5 py-4 bg-slate-50/70 dark:bg-slate-800/45 border-b border-slate-200/80 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
                        <div className="flex items-center gap-3 min-w-0">
                            <span className="w-7 h-7 rounded-lg bg-amber-500 text-white text-xs font-extrabold flex items-center justify-center shrink-0">
                                {showBasic ? '2' : '1'}
                            </span>
                            <div className="min-w-0">
                                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                                    {loc === 'uk'
                                        ? 'Стартове (припосівне) внесення'
                                        : loc === 'es'
                                          ? 'Fertilizante de arranque'
                                          : 'Starter Application'}
                                </h3>
                                <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                                    {starterSummaryTags.length > 0
                                        ? starterSummaryTags.join(' · ')
                                        : loc === 'uk'
                                          ? 'Стартове добриво не додано (оптимальніше покрити іншими етапами)'
                                          : 'No starter selected (more cost-effective via other stages)'}
                                </p>
                            </div>
                        </div>
                        <div className="flex items-center gap-3 shrink-0 tabular-nums">
                            <div className="text-right">
                                <div className="text-xs font-bold text-slate-900 dark:text-slate-100">
                                    {fmtMoney(liveCost.starterPerHa, loc)} ₴/га
                                </div>
                                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                                    {starterPhysicalKg > 0 ? `${starterPhysicalKg} кг/га` : '0 кг/га'}
                                </div>
                            </div>
                            <button
                                type="button"
                                onClick={() => toggleStageCollapse('starter')}
                                className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800/70 text-xs font-semibold text-slate-700 dark:text-slate-200 transition-colors cursor-pointer"
                            >
                                {collapsedStages.starter
                                    ? loc === 'uk'
                                        ? 'Редагувати ▾'
                                        : 'Edit ▾'
                                    : loc === 'uk'
                                      ? 'Згорнути ▴'
                                      : 'Collapse ▴'}
                            </button>
                        </div>
                    </div>

                    <StageNutrientStrip
                        mode="starter"
                        title={
                            loc === 'uk'
                                ? 'Залишок потреби культури перед стартовим внесенням (кг/га д.р.)'
                                : loc === 'es'
                                  ? 'Necesidad restante del cultivo antes del arranque (kg/ha)'
                                  : 'Remaining Crop Need Before Starter Stage (kg/ha a.i.)'
                        }
                        subtitle={
                            loc === 'uk'
                                ? 'Частину закриває старт, залишок автоматично переходить на етап 3'
                                : 'Starter covers a share; the remainder carries over to Stage 3'
                        }
                        target={remainingBeforeStarter}
                        supplied={starterSupplied}
                        nextStageRemaining={remainingBeforeFertigation}
                        loc={loc}
                    />

                    {!collapsedStages.starter && (
                        <div className="p-5 sm:p-6">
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
                        </div>
                    )}
                </section>

                {showFertigation && (
                    <section
                        id="stage-fertigation"
                        className="scroll-mt-24 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden"
                    >
                        <div className="px-5 py-4 bg-slate-50/70 dark:bg-slate-800/45 border-b border-slate-200/80 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
                            <div className="flex items-center gap-3 min-w-0">
                                <span className="w-7 h-7 rounded-lg bg-sky-600 text-white text-xs font-extrabold flex items-center justify-center shrink-0">
                                    {showBasic ? '3' : '2'}
                                </span>
                                <div className="min-w-0">
                                    <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                                        {isNonIrrigated
                                            ? loc === 'uk'
                                                ? 'Підживлення (без поливу)'
                                                : loc === 'es'
                                                  ? 'Abonado de cobertera'
                                                  : 'Topdressing (Non-irrigated)'
                                            : loc === 'uk'
                                              ? 'Фертигація та тижневий графік'
                                              : loc === 'es'
                                                ? 'Fertirrigación y plan semanal'
                                                : 'Fertigation & Weekly Schedule'}
                                    </h3>
                                    {fertSummaryTags.length > 0 && (
                                        <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                                            {fertSummaryTags.join(' · ')}
                                        </p>
                                    )}
                                </div>
                            </div>
                            <div className="flex items-center gap-3 shrink-0 tabular-nums">
                                <div className="text-right">
                                    <div className="text-xs font-bold text-slate-900 dark:text-slate-100">
                                        {fmtMoney(liveCost.fertigationPerHa, loc)} ₴/га
                                    </div>
                                    <div className="text-[11px] text-slate-500 dark:text-slate-400">{fertPhysicalKg} кг/га</div>
                                </div>
                                <button
                                    type="button"
                                    onClick={() => toggleStageCollapse('fertigation')}
                                    className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800/70 text-xs font-semibold text-slate-700 dark:text-slate-200 transition-colors cursor-pointer"
                                >
                                    {collapsedStages.fertigation
                                        ? loc === 'uk'
                                            ? 'Редагувати ▾'
                                            : 'Edit ▾'
                                        : loc === 'uk'
                                          ? 'Згорнути ▴'
                                          : 'Collapse ▴'}
                                </button>
                            </div>
                        </div>

                        <StageNutrientStrip
                            mode="fertigation"
                            title={
                                isNonIrrigated
                                    ? loc === 'uk'
                                        ? 'Потрібно внести з підживленням (кг/га д.р.)'
                                        : 'Nutrients Needed for Topdressing (kg/ha a.i.)'
                                    : loc === 'uk'
                                      ? 'Потрібно внести з фертигацією (кг/га д.р.)'
                                      : loc === 'es'
                                        ? 'Nutrientes necesarios en fertirrigación (kg/ha)'
                                        : 'Nutrients Needed for Fertigation (kg/ha a.i.)'
                            }
                            subtitle={
                                loc === 'uk'
                                    ? 'Фінальний залишок після основного та стартового внесення · внесено / потрібно'
                                    : 'Final remainder after Basic and Starter stages · applied / needed'
                            }
                            target={remainingBeforeFertigation}
                            supplied={fertSupplied}
                            loc={loc}
                        />

                        {!collapsedStages.fertigation && (
                            <div className="p-5 sm:p-6">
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
                            </div>
                        )}
                    </section>
                )}
            </div>
                </>
            )}

            {/* 5. Bottom Action Footer */}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-slate-200 dark:border-slate-800">
                <div className="flex flex-wrap items-center gap-2">
                    <button
                        type="button"
                        onClick={onBack}
                        className="px-3.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800/70 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                    >
                        ← {t('backButton', lang)}
                    </button>
                    <button
                        type="button"
                        onClick={handleAutoOptimize}
                        className="px-3.5 py-2 text-xs font-semibold text-emerald-800 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/70 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                    >
                        ⚡ {loc === 'uk' ? 'Автопідбір' : loc === 'es' ? 'Auto-optimizar' : 'Auto-optimize'}
                    </button>
                    <button
                        type="button"
                        onClick={handleUndo}
                        disabled={!canUndo}
                        title={
                            loc === 'uk'
                                ? 'Скасувати останню дію (Ctrl+Z)'
                                : loc === 'es'
                                  ? 'Deshacer la última acción (Ctrl+Z)'
                                  : 'Undo last action (Ctrl+Z)'
                        }
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800/70 disabled:opacity-40 disabled:cursor-not-allowed rounded-lg transition-colors whitespace-nowrap cursor-pointer tabular-nums"
                    >
                        <svg xmlns="http://www.w3.org/2000/svg" className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.2}>
                            <path strokeLinecap="round" strokeLinejoin="round" d="M3 10h10a5 5 0 015 5v2M3 10l5-5M3 10l5 5" />
                        </svg>
                        <span>
                            {loc === 'uk'
                                ? 'Відмінити'
                                : loc === 'es'
                                  ? 'Deshacer'
                                  : 'Undo'}
                            {undoStack.length > 1 ? ` (${undoStack.length})` : ''}
                        </span>
                    </button>
                    <button
                        type="button"
                        onClick={handleClearAll}
                        disabled={!hasAnySelection}
                        className="px-3.5 py-2 text-xs font-semibold text-rose-700 dark:text-rose-400 bg-white dark:bg-slate-900 border border-rose-200 dark:border-rose-800/70 hover:bg-rose-50 dark:hover:bg-rose-950/60 disabled:opacity-40 disabled:cursor-not-allowed rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                    >
                        {loc === 'uk' ? 'Очистити все' : loc === 'es' ? 'Limpiar todo' : 'Clear all'}
                    </button>
                </div>

                <div className="flex items-center gap-2">
                    {!isGroupMode ? (
                        <button
                            type="button"
                            onClick={onSaveToHistory}
                            className={`px-4 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                                isSavedToHistory
                                    ? 'bg-sky-100 dark:bg-sky-900/45 text-sky-800 dark:text-sky-300 border border-sky-300 dark:border-sky-700/80 hover:bg-sky-200 dark:hover:bg-sky-800/60'
                                    : 'text-white bg-emerald-600 hover:bg-emerald-700 shadow-xs'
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
                                className="px-4 py-2 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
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
