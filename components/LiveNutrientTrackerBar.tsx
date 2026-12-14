import React, { useMemo, useState } from 'react';
import type {
  BasicFertilizerSelections,
  CalculationResults,
  ComplexFertilizer,
  FertigationManualRates,
  FormData,
  SpringFertilizer,
} from '../types';
import type { Language } from '../i18n';
import type { FertigationRatioSettings } from '../utils/fertigationSettings';
import {
  getEffectiveCultureParams,
  getEffectiveSoilUtilization,
} from '../utils/fertigationSettings';
import {
  DEFAULT_NITROGEN_MINERALIZATION,
  getCultureDisplayName,
} from '../utils/cropReferenceStorage';
import {
  calculateSoilNitrogenMineralization,
  getBasicPotassiumUtilization,
} from '../utils/soilMineralization';
import { isNonIrrigatedTopdressingCrop } from '../utils/fertigationCalculator';
import { NON_IRRIGATED_BASIC_N_SHARE } from '../utils/nutrientCalculations';
import { loadCatalogFromStorage } from '../data/fertilizerDatabases';
import {
  extractSystemBreakdown,
  type ActiveAnalysisSystem,
} from './NutritionAnalysisView';
import { assessCoverageStatus, type CoverageStatus } from './ConsolidatedComparisonTable';

interface LiveNutrientTrackerBarProps {
  lang: Language;
  currentStep: number;
  formData: FormData;
  calculationType: 'basic' | 'fertigation' | 'full' | null;
  results: CalculationResults | null;
  ratioSettings?: FertigationRatioSettings;
  basicFertilizers: BasicFertilizerSelections;
  selectedAmendment: string;
  complexFertilizer: ComplexFertilizer;
  springFertilizer: SpringFertilizer;
  nitrogenFertilizer: string;
  potassiumFertilizer: string;
  springFertilizerRate: number | null;
  fertigationRates?: FertigationManualRates;
  manualMode?: boolean;
}

const ELEMENTS = ['N', 'P2O5', 'K2O', 'CaO', 'MgO'] as const;

const ELEMENT_LABELS: Record<(typeof ELEMENTS)[number], string> = {
  N: 'N',
  P2O5: 'P₂O₅',
  K2O: 'K₂O',
  CaO: 'CaO',
  MgO: 'MgO',
};

function parseOptionalNumber(raw: string | undefined): number | null {
  if (!raw || raw.trim() === '') return null;
  const parsed = parseFloat(raw.replace(',', '.'));
  return Number.isFinite(parsed) ? parsed : null;
}

function formatSigned(val: number): string {
  const r = Math.round(val * 10) / 10;
  if (Math.abs(r) < 0.05) return '0';
  return r > 0 ? `+${r}` : `${r}`;
}

function getDotClass(status: CoverageStatus): string {
  if (status === 'significant_deficit') return 'bg-rose-500';
  if (status === 'minor_deficit') return 'bg-amber-500';
  if (status === 'surplus') return 'bg-sky-500';
  return 'bg-emerald-500';
}

function getBarClass(status: CoverageStatus): string {
  if (status === 'significant_deficit') return 'bg-rose-500';
  if (status === 'minor_deficit') return 'bg-amber-500';
  if (status === 'surplus') return 'bg-sky-500';
  return 'bg-emerald-600';
}

function getBorderClass(status: CoverageStatus): string {
  if (status === 'significant_deficit') return 'border-rose-300 dark:border-rose-700/80';
  if (status === 'minor_deficit') return 'border-amber-300 dark:border-amber-700/80';
  if (status === 'surplus') return 'border-sky-300 dark:border-sky-700/80';
  return 'border-emerald-300 dark:border-emerald-700/80';
}

export const LiveNutrientTrackerBar: React.FC<LiveNutrientTrackerBarProps> = ({
  lang,
  currentStep,
  formData,
  calculationType,
  results,
  ratioSettings,
  basicFertilizers,
  selectedAmendment,
  complexFertilizer,
  springFertilizer,
  nitrogenFertilizer,
  potassiumFertilizer,
  springFertilizerRate,
  fertigationRates,
  manualMode = true,
}) => {
  const loc: 'uk' | 'en' | 'es' = lang === 'uk' ? 'uk' : lang === 'es' ? 'es' : 'en';
  const [isCollapsed, setIsCollapsed] = useState(false);

  const catalogNameById = useMemo(() => {
    const map = new Map<string, string>();
    loadCatalogFromStorage().forEach((item) => map.set(item.id, item.name));
    return map;
  }, [currentStep, complexFertilizer.catalogId, springFertilizer.catalogId, basicFertilizers]);

  const phVal = parseOptionalNumber(formData.ph);
  const needsAmendment = phVal !== null && phVal <= 6.8;
  const amendmentTons = needsAmendment && phVal !== null ? Math.round((7 - phVal) * 5) : 0;
  const cropName = formData.culture ? getCultureDisplayName(formData.culture, lang) : '';

  // Live preview of demand formation (Steps 1–3)
  const formationPreview = useMemo(() => {
    const pSoil = parseOptionalNumber(formData.phosphorus);
    const kSoil = parseOptionalNumber(formData.potassium);
    const caSoil = parseOptionalNumber(formData.calcium);
    const mgSoil = parseOptionalNumber(formData.magnesium);
    const cec = parseOptionalNumber(formData.cec);
    const nSoil = parseOptionalNumber(formData.nitrogenAnalysis) ?? 0;
    const yieldVal = parseOptionalNumber(formData.plannedYield);

    // Basic needs formed from soil analysis
    let basicP: number | null = null;
    if (pSoil !== null) {
      if (pSoil > 30) basicP = 0;
      else if (pSoil > 20) basicP = 100;
      else if (pSoil > 10) basicP = 150;
      else if (pSoil >= 5) basicP = 200;
      else basicP = 250;
    }
    const basicK =
      cec !== null && kSoil !== null
        ? Math.round(Math.max(0, 110 + 2.5 * cec - kSoil) * 3 * 0.5)
        : null;
    const basicCa =
      cec !== null && caSoil !== null
        ? Math.round(Math.max(0, 130 * cec - caSoil) * 3 * 0.5)
        : null;
    const basicMg =
      cec !== null && mgSoil !== null
        ? Math.round(Math.max(0, 8 * cec - mgSoil) * 3 * 0.5)
        : null;

    // Fertigation needs formed from crop + yield + soil K/N
    const params = formData.culture
      ? getEffectiveCultureParams(formData.culture, ratioSettings)
      : undefined;
    const isRainfed = isNonIrrigatedTopdressingCrop(formData.culture);
    const includeBasicInPreview = calculationType !== 'fertigation';

    let basicN: number | null = 0;
    let fertN: number | null = null;
    let fertP: number | null = null;
    let fertK: number | null = null;
    let fertCa: number | null = null;
    let fertMg: number | null = null;
    const includeNitrogenInBasic =
      formData.irrigationMode === 'non-irrigated' && !isRainfed;

    if (params) {
      if (isRainfed) {
        basicN = 0;
        fertN = 50;
        fertP = 0;
        fertK = 0;
        fertCa = 0;
        fertMg = 0;
      } else if (yieldVal !== null && yieldVal > 0) {
        const util = getEffectiveSoilUtilization(ratioSettings);
        const baseMin = params.nitrogenMineralization ?? DEFAULT_NITROGEN_MINERALIZATION;
        const nMin = calculateSoilNitrogenMineralization(formData, baseMin).nitrogenKgPerHa;
        const totalN = Math.round(
          Math.max(0, params.nitrogenFactor * yieldVal - nSoil * 3 * util.N - nMin)
        );
        if (includeNitrogenInBasic) {
          basicN = Math.round(totalN * NON_IRRIGATED_BASIC_N_SHARE);
          fertN = Math.max(0, totalN - basicN);
        } else {
          basicN = 0;
          fertN = totalN;
        }
        const rawFertP =
          pSoil !== null
            ? Math.round(
                Math.max(0, params.phosphorusFactor * yieldVal - pSoil * 3 * util.P2O5)
              )
            : Math.round(params.phosphorusFactor * yieldVal);
        const rawFertK =
          kSoil !== null
            ? Math.round(
                Math.max(0, params.potassiumFactor * yieldVal - kSoil * 3 * util.K2O)
              )
            : Math.round(params.potassiumFactor * yieldVal);
        const rawFertCa =
          caSoil !== null
            ? Math.round(
                Math.max(0, params.calciumRemovalFactor * yieldVal - caSoil * 3 * util.CaO)
              )
            : Math.round(params.calciumRemovalFactor * yieldVal);
        const rawFertMg =
          mgSoil !== null
            ? Math.round(
                Math.max(0, params.magnesiumRemovalFactor * yieldVal - mgSoil * 3 * util.MgO)
              )
            : Math.round(params.magnesiumRemovalFactor * yieldVal);

        fertP =
          includeBasicInPreview && basicP !== null && basicP > 0
            ? Math.round(Math.max(0, rawFertP - basicP * util.P2O5))
            : rawFertP;
        const basicK2OUtil = getBasicPotassiumUtilization(formData.soilType);
        fertK =
          includeBasicInPreview && basicK !== null && basicK > 0
            ? Math.round(Math.max(0, rawFertK - basicK * basicK2OUtil))
            : rawFertK;
        fertCa =
          includeBasicInPreview && basicCa !== null && basicCa > 0
            ? Math.round(Math.max(0, rawFertCa - basicCa * util.CaO))
            : rawFertCa;
        fertMg =
          includeBasicInPreview && basicMg !== null && basicMg > 0
            ? Math.round(Math.max(0, rawFertMg - basicMg * util.MgO))
            : rawFertMg;
      }
    }

    return [
      {
        element: 'N' as const,
        basic: fertN !== null ? basicN : 0,
        fert: fertN,
        total:
          fertN !== null
            ? Number(((basicN ?? 0) + fertN).toFixed(1))
            : null,
        ready: fertN !== null,
      },
      {
        element: 'P2O5' as const,
        basic: basicP,
        fert: fertP,
        total:
          basicP !== null || fertP !== null
            ? Number(((basicP ?? 0) + (fertP ?? 0)).toFixed(1))
            : null,
        ready: basicP !== null || fertP !== null,
      },
      {
        element: 'K2O' as const,
        basic: basicK,
        fert: fertK,
        total: basicK !== null || fertK !== null ? Math.round((basicK ?? 0) + (fertK ?? 0)) : null,
        ready: basicK !== null || fertK !== null,
      },
      {
        element: 'CaO' as const,
        basic: basicCa,
        fert: fertCa,
        total:
          basicCa !== null || fertCa !== null ? Math.round((basicCa ?? 0) + (fertCa ?? 0)) : null,
        ready: basicCa !== null || fertCa !== null,
      },
      {
        element: 'MgO' as const,
        basic: basicMg,
        fert: fertMg,
        total:
          basicMg !== null || fertMg !== null ? Math.round((basicMg ?? 0) + (fertMg ?? 0)) : null,
        ready: basicMg !== null || fertMg !== null,
      },
    ];
  }, [formData, ratioSettings, calculationType]);

  // Live coverage calculation on Step 3 (Results)
  const step4Coverage = useMemo(() => {
    const effectiveCalcType = calculationType || 'full';
    if (currentStep !== 3 || !results) return null;

    const activeSystem: ActiveAnalysisSystem = {
      label: formData.fieldName || cropName || 'Draft',
      formData,
      results,
      calculationType: effectiveCalcType,
      basicFertilizers,
      selectedAmendment,
      complexFertilizer,
      springFertilizer,
      nitrogenFertilizer,
      potassiumFertilizer,
      springFertilizerRate,
      fertigationRates,
      manualMode,
    };

    const breakdown = extractSystemBreakdown(activeSystem, catalogNameById, lang, loc);
    const showBasic = effectiveCalcType === 'basic' || effectiveCalcType === 'full';
    const showFert = effectiveCalcType === 'fertigation' || effectiveCalcType === 'full';
    const isRainfed = isNonIrrigatedTopdressingCrop(formData.culture);

    return ELEMENTS.map((el) => {
      const basicNeed = showBasic ? (results.basic.find((b) => b.element === el)?.norm ?? 0) : 0;
      const rawFertNeed = showFert
        ? isRainfed
          ? el === 'N'
            ? 50
            : 0
          : (breakdown.adjustedBaseFertigation.find((f) => f.element === el)?.norm ?? 0)
        : 0;
      const fertNeed = showFert
        ? isRainfed
          ? el === 'N'
            ? 50
            : 0
          : (breakdown.effectiveFertigationNeeds.find((f) => f.element === el)?.norm ?? 0)
        : 0;
      const totalDemand = Math.round((basicNeed + rawFertNeed) * 10) / 10;

      const suppliedRaw =
        el === 'N'
          ? breakdown.suppliedActive.N
          : el === 'P2O5'
            ? breakdown.suppliedActive.P2O5
            : el === 'K2O'
              ? breakdown.suppliedActive.K2O
              : el === 'CaO'
                ? breakdown.suppliedActive.CaO
                : breakdown.suppliedActive.MgO;
      const supplied = Math.round(suppliedRaw * 10) / 10;
      const assessment = assessCoverageStatus(totalDemand, supplied, loc);

      return {
        element: el,
        basicNeed,
        fertNeed,
        totalDemand,
        supplied,
        assessment,
      };
    });
  }, [
    currentStep,
    results,
    calculationType,
    formData,
    cropName,
    basicFertilizers,
    selectedAmendment,
    complexFertilizer,
    springFertilizer,
    nitrogenFertilizer,
    potassiumFertilizer,
    springFertilizerRate,
    fertigationRates,
    manualMode,
    catalogNameById,
    lang,
    loc,
  ]);

  const isCoverageMode = Boolean(step4Coverage);

  const modeBadgeLabel =
    calculationType === 'basic'
      ? loc === 'uk'
        ? 'Основне'
        : loc === 'es'
          ? 'Fondo'
          : 'Basic'
      : calculationType === 'fertigation'
        ? loc === 'uk'
          ? 'Фертигація'
          : loc === 'es'
            ? 'Fertirrigación'
            : 'Fertigation'
        : calculationType === 'full'
          ? loc === 'uk'
            ? 'Комплексна'
            : loc === 'es'
              ? 'Completa'
              : 'Full'
          : null;

  return (
    <div
      className="fixed bottom-0 inset-x-0 z-30 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-t border-slate-200 dark:border-slate-800 shadow-[0_-6px_24px_rgba(15,23,42,0.08)] print:hidden"
      role="region"
      aria-label={
        loc === 'uk'
          ? 'Онлайн-моніторинг потреби та покриття елементів'
          : 'Live nutrient demand and coverage tracker'
      }
    >
      <div className="max-w-7xl mx-auto px-3 sm:px-6 py-2">
        {/* Top compact header row */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0 overflow-hidden">
            <span className="text-xs font-bold text-slate-800 dark:text-slate-100 truncate">
              {isCoverageMode
                ? loc === 'uk'
                  ? 'Потреба та покриття онлайн (кг/га д.р.)'
                  : loc === 'es'
                    ? 'Necesidad y cobertura en vivo (kg/ha)'
                    : 'Live Demand & Coverage (kg/ha a.i.)'
                : loc === 'uk'
                  ? 'Формування потреби онлайн (кг/га д.р.)'
                  : loc === 'es'
                    ? 'Formación de necesidades en vivo (kg/ha)'
                    : 'Live Nutrient Demand (kg/ha a.i.)'}
            </span>
            {cropName && (
              <span className="hidden sm:inline-block text-xs text-slate-500 dark:text-slate-400 truncate">
                · {cropName}
                {formData.plannedYield ? ` (${formData.plannedYield} т/га)` : ''}
              </span>
            )}
            {isCoverageMode && modeBadgeLabel && (
              <span className="hidden md:inline-block text-[11px] font-semibold px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 shrink-0">
                {modeBadgeLabel}
              </span>
            )}
            {needsAmendment && amendmentTons > 0 && (
              <span className="hidden lg:inline-block text-[11px] font-semibold px-2 py-0.5 rounded bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/70 text-amber-800 dark:text-amber-300 shrink-0 tabular-nums">
                pH {phVal?.toFixed(1)} → {loc === 'uk' ? 'меліорант' : 'amend.'} ~{amendmentTons}{' '}
                {loc === 'uk' ? 'т/га' : 't/ha'}
              </span>
            )}
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {/* Collapsed inline numbers */}
            {isCollapsed && (
              <div className="hidden sm:flex items-center gap-2.5 text-xs tabular-nums">
                {isCoverageMode && step4Coverage
                  ? step4Coverage.map((item) => (
                      <span key={item.element} className="inline-flex items-center gap-1 font-semibold text-slate-800 dark:text-slate-100">
                        <span className={`w-2 h-2 rounded-full ${getDotClass(item.assessment.status)}`} />
                        <span className="text-slate-500 dark:text-slate-400">{ELEMENT_LABELS[item.element]}:</span>
                        <span>
                          {item.supplied}/{item.totalDemand}
                        </span>
                      </span>
                    ))
                  : formationPreview.map((item) => (
                      <span key={item.element} className="inline-flex items-center gap-1 font-semibold text-slate-800 dark:text-slate-100">
                        <span className="text-slate-500 dark:text-slate-400">{ELEMENT_LABELS[item.element]}:</span>
                        <span>{item.ready && item.total !== null ? item.total : '—'}</span>
                      </span>
                    ))}
              </div>
            )}

            {/* Mini legend when expanded in coverage mode */}
            {!isCollapsed && isCoverageMode && (
              <div className="hidden xl:flex items-center gap-2.5 text-[11px] text-slate-500 dark:text-slate-400">
                <span className="inline-flex items-center gap-1">
                  <span className="w-2.5 h-2.5 rounded-sm bg-rose-200 dark:bg-rose-900/60 border border-rose-400" />
                  {loc === 'uk' ? 'дефіцит' : 'deficit'}
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="w-2.5 h-2.5 rounded-sm bg-amber-200 dark:bg-amber-900/60 border border-amber-400" />
                  {loc === 'uk' ? 'незнач.' : 'minor'}
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="w-2.5 h-2.5 rounded-sm bg-emerald-200 dark:bg-emerald-900/60 border border-emerald-400" />
                  {loc === 'uk' ? 'покрито' : 'covered'}
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="w-2.5 h-2.5 rounded-sm bg-sky-200 dark:bg-sky-900/60 border border-sky-400" />
                  {loc === 'uk' ? 'профіцит' : 'surplus'}
                </span>
              </div>
            )}

            <button
              type="button"
              onClick={() => setIsCollapsed((prev) => !prev)}
              className="inline-flex items-center gap-1 px-2 py-1 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-md transition-colors"
              aria-expanded={!isCollapsed}
            >
              <span>
                {isCollapsed
                  ? loc === 'uk'
                    ? 'Розгорнути'
                    : 'Expand'
                  : loc === 'uk'
                    ? 'Згорнути'
                    : 'Collapse'}
              </span>
              <svg
                xmlns="http://www.w3.org/2000/svg"
                className={`h-3.5 w-3.5 transition-transform ${isCollapsed ? 'rotate-180' : ''}`}
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
                strokeWidth={2.2}
              >
                <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
              </svg>
            </button>
          </div>
        </div>

        {/* Expanded 5-element live cards */}
        {!isCollapsed && (
          <div className="grid grid-cols-5 gap-1.5 sm:gap-2.5 mt-2 tabular-nums">
            {isCoverageMode && step4Coverage
              ? step4Coverage.map((item) => {
                  const pctBar =
                    item.totalDemand > 0
                      ? Math.min(100, Math.round((item.supplied / item.totalDemand) * 100))
                      : item.supplied > 0
                        ? 100
                        : 100;
                  return (
                    <div
                      key={item.element}
                      className={`rounded-lg border px-2 py-1.5 sm:px-3 sm:py-2 transition-colors ${item.assessment.cellClass} ${getBorderClass(item.assessment.status)}`}
                      title={`${ELEMENT_LABELS[item.element]}: ${item.assessment.label} (${item.supplied} / ${item.totalDemand} кг/га)`}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-[11px] sm:text-xs font-extrabold tracking-tight">
                          {ELEMENT_LABELS[item.element]}
                        </span>
                        <span className={`text-[10px] sm:text-[11px] font-bold ${item.assessment.subtextClass}`}>
                          {item.assessment.pct !== null
                            ? `${item.assessment.pct}%`
                            : item.assessment.status === 'surplus'
                              ? `+${item.supplied}`
                              : '✓'}
                        </span>
                      </div>
                      <div className="text-xs sm:text-sm font-bold leading-tight mt-0.5 truncate">
                        {item.supplied}
                        <span className="font-normal opacity-70 text-[10px] sm:text-xs">
                          {' '}
                          / {item.totalDemand}
                        </span>
                      </div>
                      <div className="mt-1 h-1 w-full bg-white/70 dark:bg-slate-800/80 rounded-full overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-all duration-300 ${getBarClass(item.assessment.status)}`}
                          style={{ width: `${pctBar}%` }}
                        />
                      </div>
                      <div
                        className={`hidden sm:block text-[10px] font-semibold mt-0.5 truncate ${item.assessment.subtextClass}`}
                      >
                        {item.totalDemand <= 0 && item.supplied <= 0
                          ? item.assessment.label
                          : `${formatSigned(item.assessment.diff)} кг · ${item.assessment.label}`}
                      </div>
                    </div>
                  );
                })
              : formationPreview.map((item) => (
                  <div
                    key={item.element}
                    className={`rounded-lg border px-2 py-1.5 sm:px-3 sm:py-2 transition-colors ${
                      item.ready && (item.total ?? 0) > 0
                        ? 'bg-emerald-50/70 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800/70 text-slate-900 dark:text-slate-100'
                        : 'bg-slate-50 dark:bg-slate-800/60 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-[11px] sm:text-xs font-extrabold text-slate-800 dark:text-slate-100">
                        {ELEMENT_LABELS[item.element]}
                      </span>
                      <span className="hidden sm:inline text-[10px] text-slate-400 font-medium">
                        {loc === 'uk' ? 'кг/га' : 'kg/ha'}
                      </span>
                    </div>
                    <div className="text-sm sm:text-base font-bold leading-tight mt-0.5 text-slate-900 dark:text-slate-100">
                      {item.ready && item.total !== null ? item.total : '—'}
                    </div>
                    <div className="hidden sm:block text-[10px] text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                      {item.element === 'N'
                        ? item.fert !== null
                          ? item.basic !== null && item.basic > 0
                            ? `${loc === 'uk' ? 'Осн:' : 'Bas:'} ${item.basic} · ${
                                loc === 'uk' ? 'Підж:' : 'Top:'
                              } ${item.fert}`
                            : `${loc === 'uk' ? 'Ферт:' : 'Fert:'} ${item.fert}`
                          : loc === 'uk'
                            ? 'Вкажіть культуру й врожай'
                            : 'Select crop & yield'
                        : `${loc === 'uk' ? 'Осн:' : 'Bas:'} ${item.basic ?? '—'} · ${
                            loc === 'uk' ? 'Ферт:' : 'Fert:'
                          } ${item.fert ?? '—'}`}
                    </div>
                  </div>
                ))}
          </div>
        )}
      </div>
    </div>
  );
};
