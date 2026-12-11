import React, { useState } from 'react';
import type { FormData } from '../types';
import { getEffectiveCultures } from '../utils/cropReferenceStorage';
import { StyledFormField } from './StyledFormField';
import { StyledSelectField } from './StyledSelectField';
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

    return (
        <form onSubmit={handleSubmit} noValidate className="space-y-8">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4">
                <h2 className="text-xl font-bold text-slate-900">{t('step2Title', lang)}</h2>
                {activeFieldName && (
                    <span className="inline-flex items-center gap-1.5 text-sm font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-1">
                        <span className="text-emerald-600 font-normal">
                            {t('fieldNameLabel', lang)}:
                        </span>
                        <span className="font-semibold">{activeFieldName}</span>
                    </span>
                )}
            </div>
            <div className="space-y-6">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    <div>
                        <StyledSelectField
                            label={t('cultureLabel', lang)}
                            name="culture"
                            value={data.culture}
                            onChange={handleChange}
                            options={cultureOptions}
                            placeholder={t('culturePlaceholder', lang)}
                            hasError={Boolean(fieldErrors.culture)}
                        />
                        {fieldErrors.culture && (
                            <p className="mt-1.5 text-xs font-medium text-rose-600">{fieldErrors.culture}</p>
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
                            <p className="mt-1.5 text-xs font-medium text-rose-600">{fieldErrors.plannedYield}</p>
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
                            <p className="mt-1.5 text-xs font-medium text-rose-600">{fieldErrors.fieldArea}</p>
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
                </div>
            </div>

            {summaryError && (
                <div
                    role="alert"
                    aria-live="polite"
                    className="flex items-center justify-between gap-3 px-4 py-3 rounded-xl border bg-rose-50 border-rose-200 text-rose-800 text-sm font-medium"
                >
                    <div className="flex items-center gap-2.5">
                        <svg
                            xmlns="http://www.w3.org/2000/svg"
                            className="h-5 w-5 shrink-0 text-rose-600"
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

            <div className="flex justify-between items-center pt-6 border-t border-slate-200">
                <button
                    type="button"
                    onClick={onBack}
                    className="bg-slate-100 text-slate-700 font-semibold py-2.5 px-6 rounded-lg hover:bg-slate-200 transition-colors"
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