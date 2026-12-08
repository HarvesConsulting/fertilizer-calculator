import React, { useEffect, useMemo, useState } from 'react';
import { getEffectiveBaseCultureParams, getEffectiveCultures } from '../utils/cropReferenceStorage';
import { Language, t } from '../i18n';
import {
  DEFAULT_CALCIUM_FACTOR,
  DEFAULT_FERTIGATION_RATIO_SETTINGS,
  DEFAULT_MAGNESIUM_FACTOR,
  type CropRatioOverride,
  type FertigationRatioSettings,
} from '../utils/fertigationSettings';

interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  settings: FertigationRatioSettings;
  onSave: (next: FertigationRatioSettings) => void;
  lang: Language;
}

const formatExampleValue = (factor: number) => {
  const val = Math.round(100 * factor * 10) / 10;
  return Number.isInteger(val) ? String(val) : val.toFixed(1);
};

function parseFactor(raw: string, fallback: number): number {
  const normalized = raw.trim().replace(',', '.');
  if (!normalized) return fallback;
  const parsed = parseFloat(normalized);
  if (!Number.isFinite(parsed) || parsed < 0) return fallback;
  return Math.round(parsed * 1000) / 1000;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  isOpen,
  onClose,
  settings,
  onSave,
  lang,
}) => {
  const [mode, setMode] = useState<'global' | 'per_crop'>(settings.mode);
  const [globalCaInput, setGlobalCaInput] = useState<string>(String(settings.globalCalciumFactor));
  const [globalMgInput, setGlobalMgInput] = useState<string>(String(settings.globalMagnesiumFactor));
  const [perCropInputs, setPerCropInputs] = useState<Record<string, { ca: string; mg: string }>>({});
  const [batchCa, setBatchCa] = useState<string>(String(settings.globalCalciumFactor));
  const [batchMg, setBatchMg] = useState<string>(String(settings.globalMagnesiumFactor));

  const effectiveCultures = useMemo(() => (isOpen ? getEffectiveCultures() : []), [isOpen]);

  const buildPerCropInputs = (src: FertigationRatioSettings) => {
    const map: Record<string, { ca: string; mg: string }> = {};
    getEffectiveCultures().forEach(crop => {
      const base = getEffectiveBaseCultureParams(crop.key);
      const ov = src.perCrop[crop.key];
      map[crop.key] = {
        ca: String(ov?.calciumFactor ?? base?.calciumFactor ?? DEFAULT_CALCIUM_FACTOR),
        mg: String(ov?.magnesiumFactor ?? base?.magnesiumFactor ?? DEFAULT_MAGNESIUM_FACTOR),
      };
    });
    return map;
  };

  useEffect(() => {
    if (isOpen) {
      setMode(settings.mode);
      setGlobalCaInput(String(settings.globalCalciumFactor));
      setGlobalMgInput(String(settings.globalMagnesiumFactor));
      setPerCropInputs(buildPerCropInputs(settings));
      setBatchCa(String(settings.globalCalciumFactor));
      setBatchMg(String(settings.globalMagnesiumFactor));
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

  const globalCaNum = parseFactor(globalCaInput, DEFAULT_CALCIUM_FACTOR);
  const globalMgNum = parseFactor(globalMgInput, DEFAULT_MAGNESIUM_FACTOR);

  const handlePerCropInputChange = (cropKey: string, field: 'ca' | 'mg', value: string) => {
    setPerCropInputs(prev => {
      const base = getEffectiveBaseCultureParams(cropKey);
      const current = prev[cropKey] || {
        ca: String(base?.calciumFactor ?? DEFAULT_CALCIUM_FACTOR),
        mg: String(base?.magnesiumFactor ?? DEFAULT_MAGNESIUM_FACTOR),
      };
      return {
        ...prev,
        [cropKey]: {
          ...current,
          [field]: value,
        },
      };
    });
  };

  const handleApplyBatchToAll = () => {
    const caVal = parseFactor(batchCa, DEFAULT_CALCIUM_FACTOR);
    const mgVal = parseFactor(batchMg, DEFAULT_MAGNESIUM_FACTOR);
    const nextMap: Record<string, { ca: string; mg: string }> = {};
    effectiveCultures.forEach(c => {
      nextMap[c.key] = { ca: String(caVal), mg: String(mgVal) };
    });
    setPerCropInputs(nextMap);
    setGlobalCaInput(String(caVal));
    setGlobalMgInput(String(mgVal));
  };

  const handleResetDefaults = () => {
    setMode(DEFAULT_FERTIGATION_RATIO_SETTINGS.mode);
    setGlobalCaInput(String(DEFAULT_CALCIUM_FACTOR));
    setGlobalMgInput(String(DEFAULT_MAGNESIUM_FACTOR));
    setPerCropInputs(buildPerCropInputs(DEFAULT_FERTIGATION_RATIO_SETTINGS));
    setBatchCa(String(DEFAULT_CALCIUM_FACTOR));
    setBatchMg(String(DEFAULT_MAGNESIUM_FACTOR));
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const nextPerCrop: Record<string, CropRatioOverride> = {};
    effectiveCultures.forEach(crop => {
      const base = getEffectiveBaseCultureParams(crop.key);
      const raw = perCropInputs[crop.key];
      const ca = parseFactor(raw?.ca ?? '', base?.calciumFactor ?? DEFAULT_CALCIUM_FACTOR);
      const mg = parseFactor(raw?.mg ?? '', base?.magnesiumFactor ?? DEFAULT_MAGNESIUM_FACTOR);
      if (
        !base ||
        ca !== base.calciumFactor ||
        mg !== base.magnesiumFactor
      ) {
        nextPerCrop[crop.key] = { calciumFactor: ca, magnesiumFactor: mg };
      }
    });

    onSave({
      mode,
      globalCalciumFactor: globalCaNum,
      globalMagnesiumFactor: globalMgNum,
      perCrop: nextPerCrop,
    });
    onClose();
  };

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
        onClick={e => e.stopPropagation()}
        className="bg-white rounded-2xl border border-slate-200 shadow-xl w-full max-w-3xl max-h-[90vh] flex flex-col overflow-hidden"
      >
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-200 flex items-start justify-between gap-4">
          <div>
            <h2 id="settings-modal-title" className="text-lg font-bold text-slate-900">
              {t('settingsTitle', lang)} — {t('settingsRatiosTitle', lang)}
            </h2>
            <p className="text-xs text-slate-600 mt-0.5">{t('settingsRatiosDesc', lang)}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('settingsCancel', lang)}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors"
          >
            <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        {/* Body */}
        <div className="p-6 overflow-y-auto space-y-5 flex-1">
          {/* Mode Switcher */}
          <div className="flex flex-wrap gap-2 p-1 bg-slate-100 rounded-xl w-fit">
            <button
              type="button"
              onClick={() => setMode('global')}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                mode === 'global'
                  ? 'bg-white text-emerald-700 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {t('settingsGlobalMode', lang)}
            </button>
            <button
              type="button"
              onClick={() => setMode('per_crop')}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                mode === 'per_crop'
                  ? 'bg-white text-emerald-700 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {t('settingsPerCropMode', lang)}
            </button>
          </div>

          {mode === 'global' ? (
            <div className="p-5 rounded-xl border border-slate-200 bg-slate-50/70 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 items-end">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {t('settingsPotassiumBase', lang)}
                  </label>
                  <div className="px-3 py-2 bg-slate-100 border border-slate-200 rounded-lg text-center text-sm font-bold text-slate-800 tabular-nums">
                    1
                  </div>
                </div>
                <div>
                  <label htmlFor="global-ca-factor" className="block text-xs font-semibold text-slate-700 mb-1">
                    {t('settingsCalciumRatio', lang)}
                  </label>
                  <input
                    id="global-ca-factor"
                    type="number"
                    min="0"
                    max="5"
                    step="0.01"
                    value={globalCaInput}
                    onChange={e => setGlobalCaInput(e.target.value)}
                    className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg text-center text-sm font-semibold tabular-nums focus:outline-none focus:border-emerald-600"
                  />
                </div>
                <div>
                  <label htmlFor="global-mg-factor" className="block text-xs font-semibold text-slate-700 mb-1">
                    {t('settingsMagnesiumRatio', lang)}
                  </label>
                  <input
                    id="global-mg-factor"
                    type="number"
                    min="0"
                    max="5"
                    step="0.01"
                    value={globalMgInput}
                    onChange={e => setGlobalMgInput(e.target.value)}
                    className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg text-center text-sm font-semibold tabular-nums focus:outline-none focus:border-emerald-600"
                  />
                </div>
              </div>
              <div className="text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg px-3.5 py-2.5 font-medium tabular-nums">
                {t('settingsRatioExample', lang, {
                  ca: formatExampleValue(globalCaNum),
                  mg: formatExampleValue(globalMgNum),
                })}
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              {/* Quick batch apply bar */}
              <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/70 flex flex-wrap items-end gap-3">
                <div className="text-xs font-semibold text-slate-700 pb-2">
                  K₂O = 1 :
                </div>
                <div className="w-28">
                  <label htmlFor="batch-ca" className="block text-[11px] font-semibold text-slate-600 mb-1">
                    {t('settingsCalciumRatio', lang)}
                  </label>
                  <input
                    id="batch-ca"
                    type="number"
                    min="0"
                    max="5"
                    step="0.01"
                    value={batchCa}
                    onChange={e => setBatchCa(e.target.value)}
                    className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-center text-sm font-semibold tabular-nums focus:outline-none focus:border-emerald-600"
                  />
                </div>
                <div className="w-28">
                  <label htmlFor="batch-mg" className="block text-[11px] font-semibold text-slate-600 mb-1">
                    {t('settingsMagnesiumRatio', lang)}
                  </label>
                  <input
                    id="batch-mg"
                    type="number"
                    min="0"
                    max="5"
                    step="0.01"
                    value={batchMg}
                    onChange={e => setBatchMg(e.target.value)}
                    className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-center text-sm font-semibold tabular-nums focus:outline-none focus:border-emerald-600"
                  />
                </div>
                <button
                  type="button"
                  onClick={handleApplyBatchToAll}
                  className="px-3.5 py-1.5 text-xs font-semibold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-lg transition-colors"
                >
                  {t('settingsApplyAll', lang)}
                </button>
              </div>

              {/* Per-crop table */}
              <div className="border border-slate-200 rounded-xl overflow-hidden">
                <div className="max-h-80 overflow-y-auto">
                  <table className="min-w-full text-sm">
                    <thead className="bg-slate-50 text-slate-600 border-b border-slate-200 sticky top-0 z-10">
                      <tr>
                        <th className="py-2.5 px-4 text-left text-xs font-semibold">{t('settingsCropColumn', lang)}</th>
                        <th className="py-2.5 px-3 text-center text-xs font-semibold">CaO / K₂O</th>
                        <th className="py-2.5 px-3 text-center text-xs font-semibold">MgO / K₂O</th>
                        <th className="py-2.5 px-4 text-right text-xs font-semibold">{t('settingsExampleColumn', lang)}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 tabular-nums">
                      {effectiveCultures.map(crop => {
                        const base = getEffectiveBaseCultureParams(crop.key);
                        const raw = perCropInputs[crop.key] || {
                          ca: String(base?.calciumFactor ?? DEFAULT_CALCIUM_FACTOR),
                          mg: String(base?.magnesiumFactor ?? DEFAULT_MAGNESIUM_FACTOR),
                        };
                        const caNum = parseFactor(raw.ca, base?.calciumFactor ?? DEFAULT_CALCIUM_FACTOR);
                        const mgNum = parseFactor(raw.mg, base?.magnesiumFactor ?? DEFAULT_MAGNESIUM_FACTOR);
                        return (
                          <tr key={crop.key} className="hover:bg-slate-50/70">
                            <td className="py-2 px-4 font-medium text-slate-800">{crop.name[lang]}</td>
                            <td className="py-2 px-3 text-center">
                              <input
                                type="number"
                                min="0"
                                max="5"
                                step="0.01"
                                value={raw.ca}
                                onChange={e => handlePerCropInputChange(crop.key, 'ca', e.target.value)}
                                aria-label={`${crop.name[lang]} CaO / K2O`}
                                className="w-20 px-2 py-1 bg-white border border-slate-300 rounded-md text-center text-sm font-semibold focus:outline-none focus:border-emerald-600"
                              />
                            </td>
                            <td className="py-2 px-3 text-center">
                              <input
                                type="number"
                                min="0"
                                max="5"
                                step="0.01"
                                value={raw.mg}
                                onChange={e => handlePerCropInputChange(crop.key, 'mg', e.target.value)}
                                aria-label={`${crop.name[lang]} MgO / K2O`}
                                className="w-20 px-2 py-1 bg-white border border-slate-300 rounded-md text-center text-sm font-semibold focus:outline-none focus:border-emerald-600"
                              />
                            </td>
                            <td className="py-2 px-4 text-right text-xs text-slate-600">
                              Ca {formatExampleValue(caNum)} · Mg {formatExampleValue(mgNum)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={handleResetDefaults}
            className="text-xs font-semibold text-slate-600 hover:text-slate-900 underline underline-offset-2"
          >
            {t('settingsResetDefaults', lang)}
          </button>
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-sm font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors"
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
