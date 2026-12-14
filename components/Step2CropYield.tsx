import React, { useState } from 'react';
import type { AutoCalculationMode, FormData, IrrigationMoistureType } from '../types';
import { getEffectiveCultures } from '../utils/cropReferenceStorage';
import {
    IRRIGATION_MOISTURE_DEFINITIONS,
    getIrrigationMoistureDefinition,
    getSoilTypeDefinition,
} from '../utils/soilMineralization';
import { StyledFormField } from './StyledFormField';
import { SearchableCultureSelect } from './SearchableCultureSelect';
import { Language, t } from '../i18n';

interface Step2Props {
    onBack: () => void;
    onCalculate: () => void;
    data: FormData;
    onDataChange: (newData: Partial<FormData>) => void;
    isGroupMode: boolean;
    isCalculationDisabled: boolean;
    lang: Language;
}

type ValidatedFieldKey = 'culture' | 'plannedYield' | 'fieldArea';

export const Step2CropYield: React.FC<Step2Props> = ({
    onBack,
    onCalculate,
    data,
    onDataChange,
    isGroupMode,
    isCalculationDisabled,
    lang,
}) => {
    const [fieldErrors, setFieldErrors] = useState<Partial<Record<ValidatedFieldKey, string>>>({});
    const [summaryError, setSummaryError] = useState<string | null>(null);

    const loc: 'uk' | 'en' | 'es' = lang === 'uk' ? 'uk' : lang === 'es' ? 'es' : 'en';

    const parsePositiveNumber = (raw: string | undefined): number | null => {
        if (raw === undefined || raw === null) return null;
        const normalized = String(raw).trim().replace(',', '.');
        if (!normalized) return null;
        const num = Number(normalized);
        return Number.isFinite(num) && num > 0 ? num : null;
    };

    const getErrorMessages = () => ({
        cultureRequired:
            lang === 'uk'
                ? 'Оберіть культуру зі списку'
                : lang === 'es'
                  ? 'Seleccione un cultivo de la lista'
                  : 'Please select a crop from the list',
        yieldRequired:
            lang === 'uk'
                ? 'Вкажіть планову врожайність (більше 0)'
                : lang === 'es'
                  ? 'Indique el rendimiento esperado (mayor que 0)'
                  : 'Enter planned yield (greater than 0)',
        areaRequired:
            lang === 'uk'
                ? 'Вкажіть площу поля (більше 0)'
                : lang === 'es'
                  ? 'Indique el área del campo (mayor que 0)'
                  : 'Enter field area (greater than 0)',
        summaryPrefix:
            lang === 'uk'
                ? 'Заповніть обовʼязкові поля перед розрахунком'
                : lang === 'es'
                  ? 'Complete los campos obligatorios antes de calcular'
                  : 'Please fill in the required fields before calculating',
    });

    const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
        const { name, value } = e.target;
        onDataChange({ [name]: value });

        if (name === 'culture' || name === 'plannedYield' || name === 'fieldArea') {
            setFieldErrors(prev => {
                if (!prev[name]) return prev;
                const next = { ...prev };
                delete next[name];
                if (Object.keys(next).length === 0) {
                    setSummaryError(null);
                }
                return next;
            });
        }
    };

    const handleIrrigationMoistureSelect = (moistureId: IrrigationMoistureType) => {
        const patch: Partial<FormData> = { irrigationType: moistureId };
        if (moistureId === 'rainfed') {
            patch.irrigationMode = 'non-irrigated';
        } else if (data.irrigationMode === 'non-irrigated') {
            patch.irrigationMode = 'irrigated';
        }
        onDataChange(patch);
    };

    const handleSubmit = (e: React.FormEvent) => {
        e.preventDefault();

        const msgs = getErrorMessages();
        const nextErrors: Partial<Record<ValidatedFieldKey, string>> = {};
        const missingLabels: string[] = [];
        const normalizedPatch: Partial<FormData> = {};

        if (!data.culture || !data.culture.trim()) {
            nextErrors.culture = msgs.cultureRequired;
            missingLabels.push(t('cultureLabel', lang));
        }

        const parsedYield = parsePositiveNumber(data.plannedYield);
        if (parsedYield === null) {
            nextErrors.plannedYield = msgs.yieldRequired;
            missingLabels.push(t('plannedYieldLabel', lang));
        } else {
            const dotYield = String(data.plannedYield).trim().replace(',', '.');
            if (dotYield !== data.plannedYield) {
                normalizedPatch.plannedYield = dotYield;
            }
        }

        const parsedArea = parsePositiveNumber(data.fieldArea);
        if (parsedArea === null) {
            nextErrors.fieldArea = msgs.areaRequired;
            missingLabels.push(t('fieldAreaLabel', lang));
        } else {
            const dotArea = String(data.fieldArea).trim().replace(',', '.');
            if (dotArea !== data.fieldArea) {
                normalizedPatch.fieldArea = dotArea;
            }
        }

        if (Object.keys(nextErrors).length > 0) {
            setFieldErrors(nextErrors);
            setSummaryError(`${msgs.summaryPrefix}: ${missingLabels.join(', ')}.`);
            const firstMissingKey: ValidatedFieldKey = nextErrors.culture
                ? 'culture'
                : nextErrors.plannedYield
                  ? 'plannedYield'
                  : 'fieldArea';
            document.getElementById(firstMissingKey)?.focus();
            return;
        }

        setFieldErrors({});
        setSummaryError(null);

        if (Object.keys(normalizedPatch).length > 0) {
            onDataChange(normalizedPatch);
        }

        onCalculate();
    };

    const cultureOptions = getEffectiveCultures()
        .map(c => ({ value: c.key, label: c.name[lang] }))
        .sort((a, b) => a.label.localeCompare(b.label, lang, { sensitivity: 'base' }));

    const activeFieldName = (data.fieldName || '').trim();
    const activeAutoCalcMode: AutoCalculationMode = data.autoCalcMode || 'optimum';
    const soilTypeDef = getSoilTypeDefinition(data.soilType);
    const activeIrrigationDef = getIrrigationMoistureDefinition(data.irrigationType, data.irrigationMode);
    const parsedSom = parsePositiveNumber(data.organicMatter);

    return (
        <form onSubmit={handleSubmit} noValidate className="space-y-8">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-4">
                <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100">{t('step2Title', lang)}</h2>
                <div className="flex flex-wrap items-center gap-2">
                    {soilTypeDef && (
                        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-teal-800 dark:text-teal-300 bg-teal-50 dark:bg-teal-950/40 border border-teal-200 dark:border-teal-800/70 rounded-lg px-2.5 py-1">
                            <span>{soilTypeDef.shortLabel[loc]}</span>
                            {parsedSom !== null && (
                                <span className="text-teal-700 dark:text-teal-400 tabular-nums">· SOM {parsedSom}%</span>
                            )}
                        </span>
                    )}
                    {activeFieldName && (
                        <span className="inline-flex items-center gap-1.5 text-sm font-medium text-emerald-800 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/70 rounded-lg px-3 py-1">
                            <span className="text-emerald-600 dark:text-emerald-400 font-normal">
                                {t('fieldNameLabel', lang)}:
                            </span>
                            <span className="font-semibold">{activeFieldName}</span>
                        </span>
                    )}
                </div>
            </div>

            <div className="space-y-6">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    <div>
                        <SearchableCultureSelect
                            id="culture"
                            label={t('cultureLabel', lang)}
                            variant="floating"
                            value={data.culture}
                            onChange={(nextCulture) => {
                                onDataChange({ culture: nextCulture });
                                setFieldErrors((prev) => {
                                    if (!prev.culture) return prev;
                                    const next = { ...prev };
                                    delete next.culture;
                                    if (Object.keys(next).length === 0) {
                                        setSummaryError(null);
                                    }
                                    return next;
                                });
                            }}
                            options={cultureOptions}
                            placeholder={
                                loc === 'uk'
                                    ? 'Введіть перші літери або оберіть культуру...'
                                    : loc === 'es'
                                      ? 'Escriba o seleccione un cultivo...'
                                      : 'Type first letters or select a crop...'
                            }
                            noResultsLabel={
                                loc === 'uk'
                                    ? 'Культуру не знайдено'
                                    : loc === 'es'
                                      ? 'No se encontraron cultivos'
                                      : 'No matching crops found'
                            }
                            hasError={Boolean(fieldErrors.culture)}
                        />
                        {fieldErrors.culture && (
                            <p className="mt-1.5 text-xs font-medium text-rose-600 dark:text-rose-400">{fieldErrors.culture}</p>
                        )}
                    </div>
                    <StyledFormField
                        label={t('hybridNameLabel', lang)}
                        name="hybridName"
                        value={data.hybridName || ''}
                        onChange={handleChange}
                        unit=""
                        type="text"
                        required={false}
                    />
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    <div>
                        <StyledFormField
                            label={t('plannedYieldLabel', lang)}
                            name="plannedYield"
                            value={data.plannedYield}
                            onChange={handleChange}
                            unit="t/ha"
                            hasError={Boolean(fieldErrors.plannedYield)}
                        />
                        {fieldErrors.plannedYield && (
                            <p className="mt-1.5 text-xs font-medium text-rose-600 dark:text-rose-400">{fieldErrors.plannedYield}</p>
                        )}
                    </div>
                    <div>
                        <StyledFormField
                            label={t('fieldAreaLabel', lang)}
                            name="fieldArea"
                            value={data.fieldArea}
                            onChange={handleChange}
                            unit="ha"
                            hasError={Boolean(fieldErrors.fieldArea)}
                        />
                        {fieldErrors.fieldArea && (
                            <p className="mt-1.5 text-xs font-medium text-rose-600 dark:text-rose-400">{fieldErrors.fieldArea}</p>
                        )}
                    </div>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    <StyledFormField
                        label={t('sowingDateLabel', lang)}
                        name="sowingDate"
                        value={data.sowingDate}
                        onChange={handleChange}
                        unit=""
                        type="date"
                        required={false}
                    />
                    <div className="space-y-1.5">
                        <label htmlFor="irrigationType" className="block text-sm font-medium text-slate-700 dark:text-slate-200">
                            {loc === 'uk'
                                ? 'Спосіб зволоження'
                                : loc === 'es'
                                  ? 'Tipo de riego / humedad'
                                  : 'Irrigation / moisture type'}
                        </label>
                        <div className="relative">
                            <select
                                id="irrigationType"
                                name="irrigationType"
                                value={activeIrrigationDef.id}
                                onChange={(e) =>
                                    handleIrrigationMoistureSelect(e.target.value as IrrigationMoistureType)
                                }
                                className="w-full appearance-none pl-3.5 pr-9 py-2.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-sm font-medium text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 transition-colors cursor-pointer"
                            >
                                {IRRIGATION_MOISTURE_DEFINITIONS.map((opt) => (
                                    <option key={opt.id} value={opt.id}>
                                        {opt.label[loc]}
                                    </option>
                                ))}
                            </select>
                            <div className="pointer-events-none absolute inset-y-0 right-0 flex items-center pr-3 text-slate-400">
                                <svg
                                    xmlns="http://www.w3.org/2000/svg"
                                    className="h-4 w-4"
                                    fill="none"
                                    viewBox="0 0 24 24"
                                    stroke="currentColor"
                                    strokeWidth={2}
                                >
                                    <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
                                </svg>
                            </div>
                        </div>
                    </div>
                </div>

                {/* Auto-calculation mode selector: Optimum vs Budget */}
                <div className="pt-2">
                    <div className="flex flex-wrap items-baseline justify-between gap-2 mb-2.5">
                        <label className="text-sm font-bold text-slate-800 dark:text-slate-100">
                            {loc === 'uk'
                                ? 'Режим авторозрахунку системи живлення'
                                : loc === 'es'
                                  ? 'Modo de cálculo automático'
                                  : 'Auto-calculation mode'}
                        </label>
                        <span className="text-xs text-slate-500 dark:text-slate-400">
                            {loc === 'uk'
                                ? 'Визначає підбір стартових комплексних добрив (вміст хлору)'
                                : loc === 'es'
                                  ? 'Define los fertilizantes complejos de arranque permitidos (cloro)'
                                  : 'Controls starter complex fertilizer selection (chloride content)'}
                        </span>
                    </div>

                    <div
                        role="radiogroup"
                        aria-label={
                            loc === 'uk'
                                ? 'Режим авторозрахунку'
                                : loc === 'es'
                                  ? 'Modo de cálculo automático'
                                  : 'Auto-calculation mode'
                        }
                        className="grid grid-cols-1 md:grid-cols-2 gap-3.5"
                    >
                        <button
                            type="button"
                            role="radio"
                            aria-checked={activeAutoCalcMode === 'optimum'}
                            onClick={() => onDataChange({ autoCalcMode: 'optimum' })}
                            className={`text-left rounded-xl border-2 p-4 transition-all cursor-pointer ${
                                activeAutoCalcMode === 'optimum'
                                    ? 'border-emerald-600 bg-emerald-50/60 dark:bg-emerald-950/40 shadow-xs'
                                    : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-slate-300 dark:hover:border-slate-600 hover:bg-slate-50/70 dark:hover:bg-slate-800/70'
                            }`}
                        >
                            <div className="flex items-start justify-between gap-2">
                                <div className="flex items-center gap-2.5">
                                    <span
                                        className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border ${
                                            activeAutoCalcMode === 'optimum'
                                                ? 'border-emerald-600 bg-emerald-600'
                                                : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900'
                                        }`}
                                    >
                                        {activeAutoCalcMode === 'optimum' && (
                                            <span className="h-1.5 w-1.5 rounded-full bg-white dark:bg-slate-900" />
                                        )}
                                    </span>
                                    <span className="text-sm font-bold text-slate-900 dark:text-slate-100">
                                        {loc === 'uk' ? 'Оптимум' : loc === 'es' ? 'Óptimo' : 'Optimum'}
                                    </span>
                                </div>
                                <span className="inline-flex items-center px-2 py-0.5 rounded-md border border-emerald-200 dark:border-emerald-800/70 bg-emerald-100/70 dark:bg-emerald-900/45 text-[11px] font-semibold text-emerald-800 dark:text-emerald-300 whitespace-nowrap">
                                    {loc === 'uk'
                                        ? 'Лише безхлорний старт'
                                        : loc === 'es'
                                          ? 'Solo arranque sin Cl'
                                          : 'Chloride-free starter only'}
                                </span>
                            </div>
                            <p className="mt-2 pl-6 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                                {loc === 'uk'
                                    ? 'Оптимальна схема використовує у стартовому внесенні виключно безхлорні комплексні добрива (напр. YaraMila, ROSAFERT). Безпечно для чутливих до хлору овочів.'
                                    : loc === 'es'
                                      ? 'El esquema óptimo utiliza únicamente fertilizantes de arranque libres de cloro (p. ej. YaraMila, ROSAFERT).'
                                      : 'Uses strictly chloride-free complex starter fertilizers (e.g. YaraMila, ROSAFERT) for safe early root development.'}
                            </p>
                        </button>

                        <button
                            type="button"
                            role="radio"
                            aria-checked={activeAutoCalcMode === 'budget'}
                            onClick={() => onDataChange({ autoCalcMode: 'budget' })}
                            className={`text-left rounded-xl border-2 p-4 transition-all cursor-pointer ${
                                activeAutoCalcMode === 'budget'
                                    ? 'border-amber-500 bg-amber-50/60 dark:bg-amber-950/40 shadow-xs'
                                    : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-slate-300 dark:hover:border-slate-600 hover:bg-slate-50/70 dark:hover:bg-slate-800/70'
                            }`}
                        >
                            <div className="flex items-start justify-between gap-2">
                                <div className="flex items-center gap-2.5">
                                    <span
                                        className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border ${
                                            activeAutoCalcMode === 'budget'
                                                ? 'border-amber-500 bg-amber-500'
                                                : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900'
                                        }`}
                                    >
                                        {activeAutoCalcMode === 'budget' && (
                                            <span className="h-1.5 w-1.5 rounded-full bg-white dark:bg-slate-900" />
                                        )}
                                    </span>
                                    <span className="text-sm font-bold text-slate-900 dark:text-slate-100">
                                        {loc === 'uk' ? 'Бюджет' : loc === 'es' ? 'Económico' : 'Budget'}
                                    </span>
                                </div>
                                <span className="inline-flex items-center px-2 py-0.5 rounded-md border border-amber-200 dark:border-amber-800/70 bg-amber-100/70 dark:bg-amber-900/45 text-[11px] font-semibold text-amber-900 dark:text-amber-200 whitespace-nowrap">
                                    {loc === 'uk'
                                        ? 'Допускає Cl у старті'
                                        : loc === 'es'
                                          ? 'Permite Cl en arranque'
                                          : 'Allows Cl starter'}
                                </span>
                            </div>
                            <p className="mt-2 pl-6 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                                {loc === 'uk'
                                    ? 'Бюджетна схема допускає використання хлорвмісних комплексних добрив у стартовому внесенні (напр. Нітроамофоска 16-16-16, Діамофоска 9-25-25) для зниження вартості на гектар.'
                                    : loc === 'es'
                                      ? 'El esquema económico permite fertilizantes complejos con cloro en el arranque para reducir el costo por hectárea.'
                                      : 'Allows chloride-containing complex fertilizers as starters (e.g. Nitroammophoska, Diammophoska) to minimize cost per hectare.'}
                            </p>
                        </button>
                    </div>
                </div>
            </div>

            {summaryError && (
                <div
                    role="alert"
                    aria-live="polite"
                    className="flex items-center justify-between gap-3 px-4 py-3 rounded-xl border bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800/70 text-rose-800 dark:text-rose-300 text-sm font-medium"
                >
                    <div className="flex items-center gap-2.5">
                        <svg
                            xmlns="http://www.w3.org/2000/svg"
                            className="h-5 w-5 shrink-0 text-rose-600 dark:text-rose-400"
                            fill="none"
                            viewBox="0 0 24 24"
                            stroke="currentColor"
                            strokeWidth={2}
                        >
                            <path
                                strokeLinecap="round"
                                strokeLinejoin="round"
                                d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"
                            />
                        </svg>
                        <span>{summaryError}</span>
                    </div>
                    <button
                        type="button"
                        onClick={() => setSummaryError(null)}
                        className="text-current opacity-60 hover:opacity-100 p-0.5 rounded"
                        aria-label="Close"
                    >
                        <svg
                            xmlns="http://www.w3.org/2000/svg"
                            className="h-4 w-4"
                            fill="none"
                            viewBox="0 0 24 24"
                            stroke="currentColor"
                            strokeWidth={2}
                        >
                            <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                        </svg>
                    </button>
                </div>
            )}

            <div className="flex justify-between items-center pt-6 border-t border-slate-200 dark:border-slate-800">
                <button
                    type="button"
                    onClick={onBack}
                    className="bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-semibold py-2.5 px-6 rounded-lg hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors"
                >
                    {t('backButton', lang)}
                </button>
                <button
                    type="submit"
                    className="bg-emerald-600 text-white font-semibold py-2.5 px-8 rounded-lg hover:bg-emerald-700 transition-colors text-base disabled:bg-emerald-300 disabled:cursor-not-allowed"
                    disabled={isGroupMode && isCalculationDisabled}
                    title={isGroupMode && isCalculationDisabled ? t('calculateDisabledTooltip', lang) : ''}
                >
                    {isGroupMode ? t('calculateAllButton', lang) : t('calculateButton', lang)}
                </button>
            </div>
        </form>
    );
};