import React from 'react';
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

export const Step2CropYield: React.FC<Step2Props> = ({ onBack, onCalculate, data, onDataChange, isGroupMode, isCalculationDisabled, lang }) => {

    const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
        const { name, value } = e.target;
        onDataChange({ [name]: value });
    };

    const handleSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        onCalculate();
    };
    
    const cultureOptions = getEffectiveCultures().map(c => ({ value: c.key, label: c.name[lang] }));

    return (
        <form onSubmit={handleSubmit} className="space-y-8">
            <h2 className="text-xl font-bold text-slate-900 border-b border-slate-200 pb-4">{t('step2Title', lang)}</h2>
            <div className="space-y-6">
                 <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    <StyledFormField
                        label={t('fieldNameLabel', lang)}
                        name="fieldName"
                        value={data.fieldName || ''}
                        onChange={handleChange}
                        unit=""
                        type="text"
                        required={false}
                    />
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
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    <StyledSelectField
                        label={t('cultureLabel', lang)}
                        name="culture"
                        value={data.culture}
                        onChange={handleChange}
                        options={cultureOptions}
                        placeholder={t('culturePlaceholder', lang)}
                    />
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
                    <StyledFormField
                        label={t('plannedYieldLabel', lang)}
                        name="plannedYield"
                        value={data.plannedYield}
                        onChange={handleChange}
                        unit="t/ha"
                    />
                     <StyledFormField
                        label={t('fieldAreaLabel', lang)}
                        name="fieldArea"
                        value={data.fieldArea}
                        onChange={handleChange}
                        unit="ha"
                    />
                </div>
            </div>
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
                    disabled={isGroupMode ? isCalculationDisabled : (!data.culture || !data.plannedYield)}
                    title={isGroupMode && isCalculationDisabled ? t('calculateDisabledTooltip', lang) : ''}
                >
                    {isGroupMode ? t('calculateAllButton', lang) : t('calculateButton', lang)}
                </button>
            </div>
        </form>
    );
};