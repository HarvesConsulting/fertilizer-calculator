import React, { useEffect, useState } from 'react';
import { Language, t } from '../i18n';
import {
  DEFAULT_SOIL_UTILIZATION,
  getEffectiveSoilUtilization,
  type FertigationRatioSettings,
  type SoilUtilizationSettings,
} from '../utils/fertigationSettings';
import {
  DEFAULT_NITROGEN_MINERALIZATION,
  getEffectiveBaseCultureParams,
} from '../utils/cropReferenceStorage';

interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  settings: FertigationRatioSettings;
  onSave: (next: FertigationRatioSettings) => void;
  lang: Language;
}

type ElementKey = keyof SoilUtilizationSettings;

const ELEMENT_META: {
  key: ElementKey;
  symbol: string;
  label: { uk: string; en: string; es: string };
  hint: { uk: string; en: string; es: string };
  exampleSoilMgKg: number;
}[] = [
  {
    key: 'N',
    symbol: 'N',
    label: { uk: 'Азот (N)', en: 'Nitrogen (N)', es: 'Nitrógeno (N)' },
    hint: {
      uk: 'Мінеральний азот у ґрунті засвоюється повністю (+ мінералізація)',
      en: 'Mineral soil N is fully available (+ seasonal mineralization)',
      es: 'El N mineral del suelo es totalmente disponible (+ mineralización)',
    },
    exampleSoilMgKg: 5,
  },
  {
    key: 'P2O5',
    symbol: 'P₂O₅',
    label: { uk: 'Фосфор (P₂O₅)', en: 'Phosphorus (P₂O₅)', es: 'Fósforo (P₂O₅)' },
    hint: {
      uk: 'Типове засвоєння рухомого фосфору з ґрунту за сезон: 10–20%',
      en: 'Typical seasonal uptake of available soil P: 10–20%',
      es: 'Aprovechamiento estacional típico de P del suelo: 10–20%',
    },
    exampleSoilMgKg: 50,
  },
  {
    key: 'K2O',
    symbol: 'K₂O',
    label: { uk: 'Калій (K₂O)', en: 'Potassium (K₂O)', es: 'Potasio (K₂O)' },
    hint: {
      uk: 'Типове засвоєння обмінного калію з ґрунту за сезон: 20–40%',
      en: 'Typical seasonal uptake of exchangeable soil K: 20–40%',
      es: 'Aprovechamiento estacional típico de K del suelo: 20–40%',
    },
    exampleSoilMgKg: 100,
  },
  {
    key: 'CaO',
    symbol: 'CaO',
    label: { uk: 'Кальцій (CaO)', en: 'Calcium (CaO)', es: 'Calcio (CaO)' },
    hint: {
      uk: 'Частка обмінного кальцію, доступна кореневій системі за сезон: 1–5%',
      en: 'Fraction of exchangeable soil Ca accessible in one season: 1–5%',
      es: 'Fracción de Ca intercambiable disponible por ciclo: 1–5%',
    },
    exampleSoilMgKg: 2000,
  },
  {
    key: 'MgO',
    symbol: 'MgO',
    label: { uk: 'Магній (MgO)', en: 'Magnesium (MgO)', es: 'Magnesio (MgO)' },
    hint: {
      uk: 'Частка обмінного магнію, доступна за сезон: 8–15%',
      en: 'Fraction of exchangeable soil Mg accessible in one season: 8–15%',
      es: 'Fracción de Mg intercambiable disponible por ciclo: 8–15%',
    },
    exampleSoilMgKg: 100,
  },
];

function pctToString(fraction: number): string {
  const pct = Math.round(fraction * 10000) / 100;
  return String(pct);
}

function parsePctToFraction(raw: string, fallbackFraction: number): number {
  const normalized = raw.trim().replace(',', '.');
  if (!normalized) return fallbackFraction;
  const parsed = parseFloat(normalized);
  if (!Number.isFinite(parsed) || parsed < 0) return fallbackFraction;
  const clampedPct = Math.min(100, Math.max(0, parsed));
  return Math.round((clampedPct / 100) * 10000) / 10000;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  isOpen,
  onClose,
  settings,
  onSave,
  lang,
}) => {
  const loc: 'uk' | 'en' | 'es' = lang === 'uk' ? 'uk' : lang === 'es' ? 'es' : 'en';

  const [inputs, setInputs] = useState<Record<ElementKey, string>>(() => {
    const util = getEffectiveSoilUtilization(settings);
    return {
      N: pctToString(util.N),
      P2O5: pctToString(util.P2O5),
      K2O: pctToString(util.K2O),
      CaO: pctToString(util.CaO),
      MgO: pctToString(util.MgO),
    };
  });

  useEffect(() => {
    if (isOpen) {
      const util = getEffectiveSoilUtilization(settings);
      setInputs({
        N: pctToString(util.N),
        P2O5: pctToString(util.P2O5),
        K2O: pctToString(util.K2O),
        CaO: pctToString(util.CaO),
        MgO: pctToString(util.MgO),
      });
    }
  }, [isOpen, settings]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const currentUtil: SoilUtilizationSettings = {
    N: parsePctToFraction(inputs.N, DEFAULT_SOIL_UTILIZATION.N),
    P2O5: parsePctToFraction(inputs.P2O5, DEFAULT_SOIL_UTILIZATION.P2O5),
    K2O: parsePctToFraction(inputs.K2O, DEFAULT_SOIL_UTILIZATION.K2O),
    CaO: parsePctToFraction(inputs.CaO, DEFAULT_SOIL_UTILIZATION.CaO),
    MgO: parsePctToFraction(inputs.MgO, DEFAULT_SOIL_UTILIZATION.MgO),
  };

  const applyAgronomicPreset = () => {
    setInputs({
      N: pctToString(DEFAULT_SOIL_UTILIZATION.N),
      P2O5: pctToString(DEFAULT_SOIL_UTILIZATION.P2O5),
      K2O: pctToString(DEFAULT_SOIL_UTILIZATION.K2O),
      CaO: pctToString(DEFAULT_SOIL_UTILIZATION.CaO),
      MgO: pctToString(DEFAULT_SOIL_UTILIZATION.MgO),
    });
  };

  const applyDirectPreset = () => {
    setInputs({
      N: '100',
      P2O5: '100',
      K2O: '100',
      CaO: '100',
      MgO: '100',
    });
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSave({
      ...settings,
      soilUtilization: currentUtil,
    });
    onClose();
  };

  // Live worked example: Open-field Tomato, 100 t/ha
  const tomato = getEffectiveBaseCultureParams('Томат');
  const exYield = 100;
  const exMinN = tomato?.nitrogenMineralization ?? DEFAULT_NITROGEN_MINERALIZATION;
  const exampleRows = ELEMENT_META.map((meta) => {
    const removalFactor =
      meta.key === 'N'
        ? (tomato?.nitrogenFactor ?? 2.85)
        : meta.key === 'P2O5'
          ? (tomato?.phosphorusFactor ?? 1.0)
          : meta.key === 'K2O'
            ? (tomato?.potassiumFactor ?? 4.6)
            : meta.key === 'CaO'
              ? (tomato?.calciumRemovalFactor ?? 2.6)
              : (tomato?.magnesiumRemovalFactor ?? 0.65);

    const cropRemoval = Math.round(removalFactor * exYield);
    const soilTotal = meta.exampleSoilMgKg * 3;
    const soilUsed = Math.round(soilTotal * currentUtil[meta.key] * 10) / 10;
    const extraN = meta.key === 'N' ? exMinN : 0;
    const netNeed = Math.round(Math.max(0, cropRemoval - soilUsed - extraN));

    return {
      ...meta,
      removalFactor,
      cropRemoval,
      soilTotal,
      soilUsed,
      extraN,
      netNeed,
    };
  });

  const isAgronomicActive =
    Math.abs(currentUtil.N - DEFAULT_SOIL_UTILIZATION.N) < 0.0001 &&
    Math.abs(currentUtil.P2O5 - DEFAULT_SOIL_UTILIZATION.P2O5) < 0.0001 &&
    Math.abs(currentUtil.K2O - DEFAULT_SOIL_UTILIZATION.K2O) < 0.0001 &&
    Math.abs(currentUtil.CaO - DEFAULT_SOIL_UTILIZATION.CaO) < 0.0001 &&
    Math.abs(currentUtil.MgO - DEFAULT_SOIL_UTILIZATION.MgO) < 0.0001;

  const isDirectActive =
    Math.abs(currentUtil.N - 1) < 0.0001 &&
    Math.abs(currentUtil.P2O5 - 1) < 0.0001 &&
    Math.abs(currentUtil.K2O - 1) < 0.0001 &&
    Math.abs(currentUtil.CaO - 1) < 0.0001 &&
    Math.abs(currentUtil.MgO - 1) < 0.0001;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="settings-modal-title"
    >
      <form
        onSubmit={handleSubmit}
        onClick={(e) => e.stopPropagation()}
        className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xl w-full max-w-3xl max-h-[90vh] flex flex-col overflow-hidden"
      >
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-start justify-between gap-4">
          <div>
            <h2 id="settings-modal-title" className="text-lg font-bold text-slate-900 dark:text-slate-100">
              {loc === 'uk'
                ? 'Балансовий розрахунок фертигації — засвоєння з ґрунту'
                : loc === 'es'
                  ? 'Balance de fertirrigación — aprovechamiento del suelo'
                  : 'Fertigation Balance — Soil Reserve Utilization'}
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">
              {loc === 'uk'
                ? 'Визначає частку ґрунтових запасів (мг/кг × 3 = кг/га в орному шарі), яка віднімається від виносу культури при розрахунку фертигації.'
                : loc === 'es'
                  ? 'Define la fracción de reservas del suelo (mg/kg × 3 = kg/ha) que se descuenta de la extracción del cultivo en fertirrigación.'
                  : 'Sets the fraction of soil reserves (mg/kg × 3 = kg/ha in topsoil) subtracted from crop removal when calculating fertigation.'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('settingsCancel', lang)}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          >
            <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        {/* Body */}
        <div className="p-6 overflow-y-auto space-y-5 flex-1">
          {/* Formula strip */}
          <div className="px-4 py-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/70 text-xs text-emerald-900 dark:text-emerald-200 space-y-1">
            <div className="font-bold">
              {loc === 'uk'
                ? 'Формула балансового методу для фертигації:'
                : loc === 'es'
                  ? 'Fórmula del método de balance para fertirrigación:'
                  : 'Balance method formula for fertigation:'}
            </div>
            <div className="font-mono text-[11px] sm:text-xs text-emerald-800 dark:text-emerald-300">
              {loc === 'uk'
                ? 'Потреба (кг/га д.р.) = (Коефіцієнт виносу × Плановий врожай) − (Аналіз ґрунту × 3 × % засвоєння)'
                : 'Need (kg/ha a.i.) = (Removal coeff. × Planned yield) − (Soil test × 3 × % utilization)'}
            </div>
            <div className="text-[11px] text-emerald-700 dark:text-emerald-400">
              {loc === 'uk'
                ? 'Для азоту (N) додатково віднімається мінералізація азоту з ґрунту (за замовчуванням 50 кг/га; налаштовується у Довідниках).'
                : 'For nitrogen (N), soil nitrogen mineralization is also subtracted (default 50 kg/ha; configurable per crop in Reference Guide).'}
            </div>
          </div>

          {/* Quick presets */}
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-semibold text-slate-600 dark:text-slate-300 mr-1">
              {loc === 'uk' ? 'Пресет:' : 'Preset:'}
            </span>
            <button
              type="button"
              onClick={applyAgronomicPreset}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                isAgronomicActive
                  ? 'bg-emerald-600 text-white border-emerald-600'
                  : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800/70'
              }`}
            >
              {loc === 'uk'
                ? 'Агрономічні за замовчуванням (100 / 15 / 30 / 2 / 10%)'
                : 'Agronomic defaults (100 / 15 / 30 / 2 / 10%)'}
            </button>
            <button
              type="button"
              onClick={applyDirectPreset}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                isDirectActive
                  ? 'bg-emerald-600 text-white border-emerald-600'
                  : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800/70'
              }`}
            >
              {loc === 'uk'
                ? 'Пряме віднімання запасів (100% для всіх)'
                : 'Direct reserve subtraction (100% for all)'}
            </button>
          </div>

          {/* 5-element percentage inputs */}
          <div className="grid grid-cols-1 sm:grid-cols-5 gap-3">
            {ELEMENT_META.map((meta) => (
              <div
                key={meta.key}
                className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/45 flex flex-col justify-between gap-2"
              >
                <div>
                  <label
                    htmlFor={`soil-util-${meta.key}`}
                    className="block text-xs font-bold text-slate-800 dark:text-slate-100 mb-1"
                  >
                    {meta.label[loc]}
                  </label>
                  <div className="relative">
                    <input
                      id={`soil-util-${meta.key}`}
                      type="number"
                      min="0"
                      max="100"
                      step="0.5"
                      value={inputs[meta.key]}
                      onChange={(e) =>
                        setInputs((prev) => ({ ...prev, [meta.key]: e.target.value }))
                      }
                      className="w-full pr-7 pl-2.5 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-center text-sm font-bold text-slate-900 dark:text-slate-100 tabular-nums focus:outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-100"
                    />
                    <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-xs font-semibold text-slate-400">
                      %
                    </span>
                  </div>
                </div>
                <p className="text-[11px] leading-snug text-slate-500 dark:text-slate-400">{meta.hint[loc]}</p>
              </div>
            ))}
          </div>

          {/* Live worked example table */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
            <div className="px-4 py-2.5 bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold text-slate-800 dark:text-slate-100">
                {loc === 'uk'
                  ? 'Приклад розрахунку: Томат (відкритий ґрунт), 100 т/га'
                  : 'Worked example: Tomato (open field), 100 t/ha'}
              </span>
              <span className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                {loc === 'uk'
                  ? `Ґрунт: N=5, P=50, K=100, Ca=2000, Mg=100 мг/кг · N мінер.=${exMinN} кг/га`
                  : `Soil: N=5, P=50, K=100, Ca=2000, Mg=100 mg/kg · N min.=${exMinN} kg/ha`}
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="min-w-full text-xs tabular-nums">
                <thead className="bg-white dark:bg-slate-900 text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                  <tr>
                    <th className="py-2 px-3 text-left font-semibold">
                      {loc === 'uk' ? 'Елемент' : 'Element'}
                    </th>
                    <th className="py-2 px-3 text-right font-semibold">
                      {loc === 'uk' ? 'Винос (кг/га)' : 'Removal'}
                    </th>
                    <th className="py-2 px-3 text-right font-semibold">
                      {loc === 'uk' ? 'Запас ×3' : 'Soil ×3'}
                    </th>
                    <th className="py-2 px-3 text-right font-semibold">
                      {loc === 'uk' ? 'Доступно з ґрунту' : 'Available'}
                    </th>
                    <th className="py-2 px-3 text-right font-semibold text-emerald-700 dark:text-emerald-400">
                      {loc === 'uk' ? 'Фертигація (д.р.)' : 'Fertigation (a.i.)'}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 bg-white dark:bg-slate-900">
                  {exampleRows.map((row) => (
                    <tr key={row.key}>
                      <td className="py-2 px-3 font-bold text-slate-800 dark:text-slate-100">
                        {row.symbol}{' '}
                        <span className="font-normal text-slate-400">({row.removalFactor} кг/т)</span>
                      </td>
                      <td className="py-2 px-3 text-right text-slate-700 dark:text-slate-200">{row.cropRemoval}</td>
                      <td className="py-2 px-3 text-right text-slate-500 dark:text-slate-400">{row.soilTotal}</td>
                      <td className="py-2 px-3 text-right text-slate-700 dark:text-slate-200">
                        −{row.soilUsed}
                        {row.extraN > 0 ? ` − ${row.extraN}` : ''}
                      </td>
                      <td className="py-2 px-3 text-right font-bold text-emerald-700 dark:text-emerald-400">
                        {row.netNeed} {loc === 'uk' ? 'кг/га' : 'kg/ha'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={applyAgronomicPreset}
            className="text-xs font-semibold text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white underline underline-offset-2"
          >
            {t('settingsResetDefaults', lang)}
          </button>
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-sm font-semibold text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800/70 transition-colors"
            >
              {t('settingsCancel', lang)}
            </button>
            <button
              type="submit"
              className="px-5 py-2 text-sm font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg transition-colors"
            >
              {t('settingsSave', lang)}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
};
