import React, { useMemo, useState } from 'react';
import type { FertilizerCatalogItem, FormData } from '../types';
import { loadCatalogFromStorage } from '../data/fertilizerDatabases';
import {
  estimateBaseSaturationFromSoil,
  hasAnyOptionalSoilInputs,
  recommendBasicAndStarterFormulas,
  type IndicatorLevel,
  type RecommendedFormulaSpec,
} from '../utils/formulaRecommendation';
import { Language, t } from '../i18n';

interface FormulaAdvisorSectionProps {
  data: Partial<FormData>;
  onDataChange?: (newData: Partial<FormData>) => void;
  lang: Language;
  readOnly?: boolean;
  defaultExpanded?: boolean;
  onApplyBasicFormula?: (spec: RecommendedFormulaSpec) => void;
  onApplyStarterFormula?: (spec: RecommendedFormulaSpec) => void;
  showBasicApply?: boolean;
  showStarterApply?: boolean;
  appliedBasicFormula?: string;
  appliedStarterFormula?: string;
}

const LEVEL_TEXT_CLASS: Record<IndicatorLevel, string> = {
  low: 'text-rose-700 dark:text-rose-400',
  medium: 'text-amber-700 dark:text-amber-400',
  optimal: 'text-emerald-700 dark:text-emerald-400',
  high: 'text-sky-700 dark:text-sky-400',
};

function levelWord(level: IndicatorLevel, lang: Language): string {
  const loc = lang === 'uk' ? 'uk' : lang === 'es' ? 'es' : 'en';
  const map: Record<'uk' | 'en' | 'es', Record<IndicatorLevel, string>> = {
    uk: { low: 'Дефіцит', medium: 'Помірно низький', optimal: 'Оптимум', high: 'Підвищений' },
    en: { low: 'Deficient', medium: 'Moderate', optimal: 'Optimal', high: 'High' },
    es: { low: 'Déficit', medium: 'Moderado', optimal: 'Óptimo', high: 'Alto' },
  };
  return map[loc][level];
}

export const FormulaAdvisorSection: React.FC<FormulaAdvisorSectionProps> = ({
  data,
  onDataChange,
  lang,
  readOnly = false,
  defaultExpanded,
  onApplyBasicFormula,
  onApplyStarterFormula,
  showBasicApply = true,
  showStarterApply = true,
  appliedBasicFormula,
  appliedStarterFormula,
}) => {
  const hasInputs = hasAnyOptionalSoilInputs(data);
  const [isExpanded, setIsExpanded] = useState<boolean>(() =>
    defaultExpanded !== undefined ? defaultExpanded : hasInputs
  );
  const [justAppliedTarget, setJustAppliedTarget] = useState<'basic' | 'starter' | null>(null);

  const catalog = useMemo<FertilizerCatalogItem[]>(() => loadCatalogFromStorage(), []);

  const recommendation = useMemo(
    () => recommendBasicAndStarterFormulas(data, catalog, lang),
    [data, catalog, lang]
  );

  if (readOnly && !hasInputs) {
    return null;
  }

  const handleFieldChange = (name: keyof FormData, value: string) => {
    onDataChange?.({ [name]: value });
  };

  const handleEstimateBaseSaturation = () => {
    const estimated = estimateBaseSaturationFromSoil(data);
    if (!estimated || !onDataChange) return;
    onDataChange(estimated);
  };

  const handleClearOptional = () => {
    onDataChange?.({
      boron: '',
      zinc: '',
      manganese: '',
      copper: '',
      iron: '',
      sulfur: '',
      molybdenum: '',
      baseSatK: '',
      baseSatCa: '',
      baseSatMg: '',
    });
  };

  const canEstimateBaseSat = (parseFloat(data.cec || '0') || 0) > 0;

  const microFieldConfigs: {
    name: keyof FormData;
    label: string;
    optText: string;
    step: string;
  }[] = [
    { name: 'sulfur', label: t('sulfurLabel', lang), optText: '> 12', step: '0.5' },
    { name: 'boron', label: t('boronLabel', lang), optText: '0.7–1.5', step: '0.05' },
    { name: 'zinc', label: t('zincLabel', lang), optText: '2.5–5.0', step: '0.1' },
    { name: 'manganese', label: t('manganeseLabel', lang), optText: '> 15', step: '0.5' },
    { name: 'copper', label: t('copperLabel', lang), optText: '> 1.0', step: '0.05' },
    { name: 'iron', label: t('ironLabel', lang), optText: '> 15', step: '0.5' },
    { name: 'molybdenum', label: t('molybdenumLabel', lang), optText: '> 0.25', step: '0.01' },
  ];

  const baseSatConfigs: {
    name: keyof FormData;
    label: string;
    optText: string;
    evalItem?: { level: IndicatorLevel; statusLabel: string };
  }[] = [
    {
      name: 'baseSatK',
      label: t('baseSatKLabel', lang),
      optText: '3.0–5.0%',
      evalItem: recommendation.baseSaturation.k,
    },
    {
      name: 'baseSatCa',
      label: t('baseSatCaLabel', lang),
      optText: '65–75%',
      evalItem: recommendation.baseSaturation.ca,
    },
    {
      name: 'baseSatMg',
      label: t('baseSatMgLabel', lang),
      optText: '10–15%',
      evalItem: recommendation.baseSaturation.mg,
    },
  ];

  const renderFormulaCard = (
    title: string,
    spec: RecommendedFormulaSpec,
    kind: 'basic' | 'starter',
    onApply?: (spec: RecommendedFormulaSpec) => void,
    isAlreadyApplied?: boolean
  ) => {
    const showApply = !readOnly && Boolean(onApply);
    const appliedNow = justAppliedTarget === kind || Boolean(isAlreadyApplied);

    const compEntries = [
      { label: 'N', val: spec.composition.n },
      { label: 'P₂O₅', val: spec.composition.p2o5 },
      { label: 'K₂O', val: spec.composition.k2o },
      { label: 'CaO', val: spec.composition.cao },
      { label: 'MgO', val: spec.composition.mgo },
      { label: 'S', val: spec.composition.s },
    ];

    return (
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-5 flex flex-col justify-between gap-4">
        <div className="space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">{title}</p>
              <h5 className="text-base sm:text-lg font-bold text-slate-900 dark:text-slate-100 mt-0.5 tabular-nums">
                {spec.formula}
              </h5>
            </div>
          </div>

          <div className="grid grid-cols-3 sm:grid-cols-6 gap-2 tabular-nums">
            {compEntries.map((item) => (
              <div
                key={item.label}
                className={`rounded-lg border px-2.5 py-2 text-center ${
                  item.val > 0
                    ? 'bg-emerald-50/50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800/70 text-slate-900 dark:text-slate-100'
                    : 'bg-slate-50 dark:bg-slate-800/60 border-slate-200 dark:border-slate-800 text-slate-400'
                }`}
              >
                <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">{item.label}</div>
                <div className="text-sm font-bold mt-0.5">{item.val}%</div>
              </div>
            ))}
          </div>

          <div className="border-t border-slate-100 dark:border-slate-800/80 pt-3 space-y-2">
            <div className="text-xs font-semibold text-slate-700 dark:text-slate-200">{t('microAdditivesLabel', lang)}</div>
            {spec.microAdditives.length > 0 ? (
              <ul className="space-y-1.5 text-xs text-slate-600 dark:text-slate-300">
                {spec.microAdditives.map((m) => (
                  <li key={m.symbol} className="leading-snug">
                    <span className="font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                      {m.label} ({m.targetPct})
                    </span>
                    <span className="mx-1.5 text-slate-300 dark:text-slate-600" aria-hidden="true">·</span>
                    <span>{m.reason}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-xs text-slate-500 dark:text-slate-400">{t('microAdditivesNone', lang)}</p>
            )}
          </div>

          {spec.matchedCatalogItem && (
            <div className="border-t border-slate-100 dark:border-slate-800/80 pt-2.5 text-xs text-slate-600 dark:text-slate-300">
              <span className="font-semibold text-slate-700 dark:text-slate-200">{t('catalogAnalogLabel', lang)}:</span>{' '}
              <span className="font-semibold text-emerald-700 dark:text-emerald-400">{spec.matchedCatalogItem.name}</span>
            </div>
          )}

          {spec.reasons.length > 0 && (
            <ul className="border-t border-slate-100 dark:border-slate-800/80 pt-2.5 space-y-1 text-xs text-slate-600 dark:text-slate-300 list-disc list-inside">
              {spec.reasons.map((r, i) => (
                <li key={i} className="leading-relaxed">
                  {r}
                </li>
              ))}
            </ul>
          )}
        </div>

        {showApply && onApply && (
          <div className="pt-2 border-t border-slate-100 dark:border-slate-800/80 flex justify-end">
            <button
              type="button"
              onClick={() => {
                onApply(spec);
                setJustAppliedTarget(kind);
                window.setTimeout(() => {
                  setJustAppliedTarget((cur) => (cur === kind ? null : cur));
                }, 2500);
              }}
              className={`px-4 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                appliedNow
                  ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                  : 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800/70 hover:bg-emerald-100 dark:hover:bg-emerald-900/60'
              }`}
            >
              {appliedNow
                ? `✓ ${t('formulaAppliedLabel', lang)}`
                : kind === 'basic'
                ? t('applyBasicFormulaButton', lang)
                : t('applyStarterFormulaButton', lang)}
            </button>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="border border-slate-200 dark:border-slate-800 rounded-xl bg-slate-50/70 dark:bg-slate-800/45">
      <div className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="space-y-0.5">
          <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">{t('formulaAdvisorToggleTitle', lang)}</h3>
          <p className="text-xs text-slate-600 dark:text-slate-300">{t('formulaAdvisorToggleDesc', lang)}</p>
        </div>
        {!readOnly && (
          <div className="flex items-center gap-2 shrink-0">
            {hasInputs && (
              <button
                type="button"
                onClick={handleClearOptional}
                className="text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 transition-colors whitespace-nowrap"
              >
                {t('formulaAdvisorClearButton', lang)}
              </button>
            )}
            <button
              type="button"
              onClick={() => setIsExpanded((prev) => !prev)}
              className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:text-emerald-800 dark:hover:text-emerald-300 px-3.5 py-1.5 rounded-lg border border-emerald-200 dark:border-emerald-800/70 bg-white dark:bg-slate-900 hover:bg-emerald-50 dark:hover:bg-emerald-950/60 transition-colors whitespace-nowrap"
              aria-expanded={isExpanded}
            >
              {isExpanded ? t('formulaAdvisorHideButton', lang) : t('formulaAdvisorExpandButton', lang)}
            </button>
          </div>
        )}
      </div>

      {(isExpanded || readOnly) && (
        <div className="px-4 pb-5 pt-2 border-t border-slate-200 dark:border-slate-800 space-y-6">
          {/* 1. Base Saturation */}
          <div className="space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100">{t('baseSaturationSectionTitle', lang)}</h4>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{t('baseSaturationSectionHint', lang)}</p>
              </div>
              {!readOnly && (
                <button
                  type="button"
                  onClick={handleEstimateBaseSaturation}
                  disabled={!canEstimateBaseSat}
                  title={t('estimateBaseSatTooltip', lang)}
                  className="self-start sm:self-auto px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:border-emerald-400 hover:text-emerald-700 dark:hover:text-emerald-300 disabled:opacity-50 disabled:cursor-not-allowed transition-colors whitespace-nowrap"
                >
                  {t('estimateBaseSatButton', lang)}
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {baseSatConfigs.map((cfg) => {
                const rawVal = String(data[cfg.name] ?? '');
                const ev = cfg.evalItem;
                return (
                  <div key={cfg.name} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-3">
                    <div className="flex items-center justify-between gap-2 mb-1.5">
                      <label htmlFor={`opt-${cfg.name}`} className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                        {cfg.label}
                      </label>
                      <span className="text-[11px] text-slate-400 tabular-nums">
                        {t('optimalRangePrefix', lang)} {cfg.optText}
                      </span>
                    </div>
                    <div className="relative">
                      <input
                        type="number"
                        id={`opt-${cfg.name}`}
                        value={rawVal}
                        onChange={(e) => handleFieldChange(cfg.name, e.target.value)}
                        disabled={readOnly}
                        placeholder="—"
                        min="0"
                        max="100"
                        step="any"
                        className="w-full pl-3 pr-8 py-2 bg-slate-50 dark:bg-slate-800/60 border border-slate-300 dark:border-slate-700 rounded-lg text-sm font-semibold tabular-nums text-slate-900 dark:text-slate-100 focus:outline-none focus:border-emerald-600 disabled:bg-slate-100 dark:disabled:bg-slate-800/60"
                      />
                      <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-slate-500 dark:text-slate-400 pointer-events-none">
                        %
                      </span>
                    </div>
                    {ev && (
                      <div className={`mt-1.5 text-xs font-semibold tabular-nums ${LEVEL_TEXT_CLASS[ev.level]}`}>
                        {ev.statusLabel}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {(recommendation.baseSaturation.sumPct !== undefined ||
              recommendation.baseSaturation.caMgRatio !== undefined) && (
              <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-xs text-slate-600 dark:text-slate-300 px-1 tabular-nums">
                {recommendation.baseSaturation.sumPct !== undefined && (
                  <span>
                    {t('baseSatSumLabel', lang)}:{' '}
                    <strong className="text-slate-900 dark:text-slate-100">{recommendation.baseSaturation.sumPct}%</strong>
                  </span>
                )}
                {recommendation.baseSaturation.caMgRatio && (
                  <span>
                    {t('caMgRatioLabel', lang)}:{' '}
                    <strong className="text-slate-900 dark:text-slate-100">
                      {recommendation.baseSaturation.caMgRatio.value} : 1
                    </strong>{' '}
                    <span className={`font-semibold ${LEVEL_TEXT_CLASS[recommendation.baseSaturation.caMgRatio.level]}`}>
                      ({recommendation.baseSaturation.caMgRatio.statusLabel})
                    </span>
                  </span>
                )}
              </div>
            )}
          </div>

          {/* 2. Micronutrients */}
          <div className="space-y-3 border-t border-slate-200 dark:border-slate-800 pt-5">
            <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100">{t('micronutrientsSectionTitle', lang)}</h4>
            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5">
              {microFieldConfigs.map((cfg) => {
                const rawVal = String(data[cfg.name] ?? '');
                const ev = recommendation.micronutrients.find((m) => m.key === cfg.name);
                return (
                  <div key={cfg.name} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-2.5">
                    <label
                      htmlFor={`opt-${cfg.name}`}
                      className="block text-xs font-semibold text-slate-700 dark:text-slate-200 truncate"
                      title={cfg.label}
                    >
                      {cfg.label}
                    </label>
                    <div className="text-[11px] text-slate-400 tabular-nums mb-1.5">
                      {t('optimalRangePrefix', lang)} {cfg.optText}
                    </div>
                    <div className="relative">
                      <input
                        type="number"
                        id={`opt-${cfg.name}`}
                        value={rawVal}
                        onChange={(e) => handleFieldChange(cfg.name, e.target.value)}
                        disabled={readOnly}
                        placeholder="—"
                        min="0"
                        step="any"
                        className="w-full pl-2.5 pr-11 py-1.5 bg-slate-50 dark:bg-slate-800/60 border border-slate-300 dark:border-slate-700 rounded-md text-sm font-semibold tabular-nums text-slate-900 dark:text-slate-100 focus:outline-none focus:border-emerald-600 disabled:bg-slate-100 dark:disabled:bg-slate-800/60"
                      />
                      <span className="absolute right-2 top-1/2 -translate-y-1/2 text-[10px] text-slate-500 dark:text-slate-400 pointer-events-none">
                        mg/kg
                      </span>
                    </div>
                    {ev && (
                      <div className={`mt-1 text-[11px] font-semibold ${LEVEL_TEXT_CLASS[ev.level]}`}>
                        {levelWord(ev.level, lang)}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* 3. Recommended Formulas */}
          <div className="space-y-3 border-t border-slate-200 dark:border-slate-800 pt-5">
            <div>
              <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100">{t('recommendedFormulasHeader', lang)}</h4>
              <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">
                {recommendation.hasOptionalInputs
                  ? t('recommendedFormulasSub', lang)
                  : t('formulaInputPromptHint', lang)}
              </p>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {showBasicApply &&
                renderFormulaCard(
                  t('recommendedBasicCardTitle', lang),
                  recommendation.basicFormula,
                  'basic',
                  onApplyBasicFormula,
                  appliedBasicFormula === recommendation.basicFormula.formula
                )}
              {showStarterApply &&
                renderFormulaCard(
                  t('recommendedStarterCardTitle', lang),
                  recommendation.starterFormula,
                  'starter',
                  onApplyStarterFormula,
                  appliedStarterFormula === recommendation.starterFormula.formula
                )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
