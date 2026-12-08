import React, { useState } from 'react';
import { Language, t } from '../i18n';
import { isNonIrrigatedTopdressingCrop } from '../utils/fertigationCalculator';

interface Step3Props {
    onBack: () => void;
    onSelect: (type: 'basic' | 'fertigation' | 'full') => void;
    culture?: string;
    lang: Language;
}

const ChoiceButton: React.FC<{ onClick: () => void; title: string; description: string; isSelected: boolean; }> = ({ onClick, title, description, isSelected }) => (
    <button
        onClick={onClick}
        className={`group w-full text-left p-5 border rounded-xl transition-colors focus:outline-none focus:ring-2 focus:ring-emerald-500/40 ${
            isSelected 
                ? 'bg-emerald-50 border-emerald-500' 
                : 'border-slate-200 hover:bg-emerald-50/60 hover:border-emerald-400'
        }`}
    >
        <h3 className={`text-lg font-bold transition-colors ${isSelected ? 'text-emerald-800' : 'text-slate-900 group-hover:text-emerald-800'}`}>{title}</h3>
        <p className={`mt-1.5 text-sm transition-colors ${isSelected ? 'text-emerald-700' : 'text-slate-600 group-hover:text-emerald-700'}`}>{description}</p>
    </button>
);


export const Step3CalculationChoice: React.FC<Step3Props> = ({ onBack, onSelect, culture = '', lang }) => {
    const [selected, setSelected] = useState<'basic' | 'fertigation' | 'full' | null>(null);
    const isNonIrrigated = isNonIrrigatedTopdressingCrop(culture);

    const handleSelect = (type: 'basic' | 'fertigation' | 'full') => {
        setSelected(type);
        setTimeout(() => {
            onSelect(type);
        }, 200);
    };

    return (
        <div className="space-y-6">
            <h2 className="text-xl font-bold text-slate-900 border-b border-slate-200 pb-4">{t('step3Title', lang)}</h2>
            <div className="space-y-3">
                <ChoiceButton 
                    onClick={() => handleSelect('basic')} 
                    title={t('basicApplicationTitle', lang)}
                    description={t('basicApplicationDesc', lang)}
                    isSelected={selected === 'basic'}
                />
                <ChoiceButton 
                    onClick={() => handleSelect('fertigation')} 
                    title={isNonIrrigated ? t('nonIrrigatedProgramTitle', lang) : t('fertigationProgramTitle', lang)}
                    description={isNonIrrigated ? t('nonIrrigatedProgramDesc', lang) : t('fertigationProgramDesc', lang)}
                    isSelected={selected === 'fertigation'}
                />
                 <ChoiceButton 
                    onClick={() => handleSelect('full')} 
                    title={t('fullProgramTitle', lang)}
                    description={isNonIrrigated ? t('nonIrrigatedFullDesc', lang) : t('fullProgramDesc', lang)}
                    isSelected={selected === 'full'}
                />
            </div>
            <div className="flex justify-start items-center pt-6 border-t border-slate-200">
                 <button
                    type="button"
                    onClick={onBack}
                    className="bg-slate-100 text-slate-700 font-semibold py-2.5 px-6 rounded-lg hover:bg-slate-200 transition-colors"
                >
                    {t('backButton', lang)}
                </button>
            </div>
        </div>
    );
};