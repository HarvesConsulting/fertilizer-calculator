import React, { useState } from 'react';
import { Language, t } from '../i18n';
import type { IrrigationMode } from '../types';
import { isManualTopdressingMode } from '../utils/fertigationCalculator';

interface Step3Props {
    onBack: () => void;
    onSelect: (type: 'basic' | 'fertigation' | 'full') => void;
    culture?: string;
    irrigationMode?: IrrigationMode;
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


export const Step3CalculationChoice: React.FC<Step3Props> = ({ onBack, onSelect, culture = '', irrigationMode, lang }) => {
    const [selected, setSelected] = useState<'basic' | 'fertigation' | 'full' | null>(null);
    const isNonIrrigated = isManualTopdressingMode({ culture, irrigationMode });
    const loc: 'uk' | 'en' | 'es' = lang === 'uk' ? 'uk' : lang === 'es' ? 'es' : 'en';

    const topdressingTitle =
        loc === 'uk' ? 'Підживлення' : loc === 'es' ? 'Abonado de cobertera' : 'Topdressing';
    const topdressingDesc =
        loc === 'uk'
            ? 'Ручний підбір добрив для підживлення з бази даних (аміачна селітра, карбамід, нітрат кальцію, КАС-32 та інші) без поливу.'
            : loc === 'es'
              ? 'Selección manual de fertilizantes de cobertera desde la base de datos (nitrato amónico, urea, nitrato cálcico, UAN-32, etc.) sin riego.'
              : 'Manual selection of topdressing fertilizers from the database (ammonium nitrate, urea, calcium nitrate, UAN-32, etc.) without irrigation.';
    const fullNonIrrigatedDesc =
        loc === 'uk'
            ? 'Повна система живлення: основне та стартове внесення плюс ручне підживлення (без поливу).'
            : loc === 'es'
              ? 'Programa completo: abonado de fondo y arranque más abonado de cobertera manual (sin riego).'
              : 'Complete nutrition system: basic and starter application plus manual topdressing (non-irrigated).';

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
                    title={isNonIrrigated ? topdressingTitle : t('fertigationProgramTitle', lang)}
                    description={isNonIrrigated ? topdressingDesc : t('fertigationProgramDesc', lang)}
                    isSelected={selected === 'fertigation'}
                />
                 <ChoiceButton 
                    onClick={() => handleSelect('full')} 
                    title={t('fullProgramTitle', lang)}
                    description={isNonIrrigated ? fullNonIrrigatedDesc : t('fullProgramDesc', lang)}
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