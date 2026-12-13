import React from 'react';
import { Language, t } from '../i18n';

interface CompatibilityModalProps {
    isOpen: boolean;
    onClose: () => void;
    nitrogenFertilizerName: string;
    potassiumFertilizerName?: string;
    lang: Language;
}

const CheckIcon = () => (
    <svg xmlns="http://www.w3.org/2000/svg" className="h-6 w-6 text-emerald-500" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={3}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
    </svg>
);

const XIcon = () => (
    <svg xmlns="http://www.w3.org/2000/svg" className="h-6 w-6 text-red-500" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={3}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
    </svg>
);


export const CompatibilityModal: React.FC<CompatibilityModalProps> = ({ isOpen, onClose, nitrogenFertilizerName, potassiumFertilizerName, lang }) => {
    if (!isOpen) return null;

    let fertilizers = [
        nitrogenFertilizerName,
        'Ортофосфорна к-та',
        potassiumFertilizerName || 'Сульфат калію',
        'Нітрат кальцію',
        'Сульфат магнію'
    ];
    if (lang === 'en') {
        fertilizers[1] = 'Orthophosphoric acid';
        fertilizers[2] = potassiumFertilizerName || 'Potassium sulfate';
        fertilizers[3] = 'Calcium nitrate';
        fertilizers[4] = 'Magnesium sulfate';
    }


    const compatibilityMap: Record<string, string[]> = {
        'нітрат кальцію': ['ортофосфорна к-та', 'сульфат калію', 'сульфат магнію'],
        'ортофосфорна к-та': ['нітрат кальцію'],
        'сульфат калію': ['нітрат кальцію'],
        'сульфат магнію': ['нітрат кальцію'],
        // English keys
        'calcium nitrate': ['orthophosphoric acid', 'potassium sulfate', 'magnesium sulfate'],
        'orthophosphoric acid': ['calcium nitrate'],
        'potassium sulfate': ['calcium nitrate'],
        'magnesium sulfate': ['calcium nitrate'],
    };

    const areIncompatible = (fert1: string, fert2: string): boolean => {
        const f1 = fert1.toLowerCase();
        const f2 = fert2.toLowerCase();
        return compatibilityMap[f1]?.includes(f2) || compatibilityMap[f2]?.includes(f1);
    };

    return (
        <div 
            className="fixed inset-0 bg-black/50 backdrop-blur-sm z-50 flex items-center justify-center p-4"
            onClick={onClose}
            role="dialog"
            aria-modal="true"
            aria-labelledby="compatibility-modal-title"
        >
            <div 
                className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xl p-6 md:p-8 w-full max-w-4xl"
                onClick={e => e.stopPropagation()}
            >
                <div className="flex justify-between items-center mb-4">
                    <h3 id="compatibility-modal-title" className="text-xl font-bold text-slate-900 dark:text-slate-100">{t('compatibilityModalTitle', lang)}</h3>
                    <button 
                        onClick={onClose} 
                        className="p-2 rounded-lg text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors focus:outline-none focus:ring-2 focus:ring-emerald-500"
                        aria-label={t('compatibilityModalClose', lang)}
                    >
                        <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                            <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                        </svg>
                    </button>
                </div>

                <p className="text-sm text-slate-600 dark:text-slate-300 mb-6">
                    {t('compatibilityModalDesc', lang)}
                </p>

                <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
                    <table className="min-w-full divide-y divide-slate-200 dark:divide-slate-800">
                        <thead className="bg-slate-50 dark:bg-slate-800/60">
                            <tr>
                                <th className="sticky left-0 bg-slate-50 dark:bg-slate-800/60 p-2 md:p-3 z-20"></th>
                                {fertilizers.map(fert => (
                                    <th key={fert} className="p-2 md:p-3 text-xs md:text-sm font-semibold text-slate-600 dark:text-slate-300 tracking-wider align-bottom transform -rotate-45 h-32" style={{ writingMode: 'vertical-rl', transform: 'rotate(180deg)'}}>
                                        <div className="whitespace-nowrap">{fert}</div>
                                    </th>
                                ))}
                            </tr>
                        </thead>
                        <tbody className="bg-white dark:bg-slate-900 divide-y divide-slate-200 dark:divide-slate-800">
                            {fertilizers.map((rowFert) => (
                                <tr key={rowFert} className="group hover:bg-emerald-50/40 dark:hover:bg-emerald-950/60">
                                    <td className="sticky left-0 bg-white dark:bg-slate-900 group-hover:bg-emerald-50/40 dark:group-hover:bg-emerald-950/60 p-2 md:p-3 text-sm font-semibold text-slate-800 dark:text-slate-100 whitespace-nowrap z-10">
                                        {rowFert}
                                    </td>
                                    {fertilizers.map((colFert) => {
                                        const incompatible = areIncompatible(rowFert, colFert);
                                        return (
                                            <td key={colFert} className="p-2 md:p-3 text-center">
                                                <div className="flex justify-center items-center">
                                                    {incompatible ? <XIcon /> : <CheckIcon />}
                                                </div>
                                            </td>
                                        );
                                    })}
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>

                 <div className="mt-6 flex justify-end">
                     <button
                        onClick={onClose}
                        className="bg-emerald-600 text-white font-semibold py-2 px-6 rounded-lg hover:bg-emerald-700 transition-colors"
                    >
                        {t('closeButton', lang)}
                    </button>
                </div>
            </div>
        </div>
    );
};