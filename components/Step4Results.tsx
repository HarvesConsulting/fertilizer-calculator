
import React from 'react';
import type { CalculationResults, FormData, CultureParams, BasicFertilizerSelections, ComplexFertilizer, SpringFertilizer } from '../types';
import { BasicApplicationCalculator } from './BasicApplicationCalculator';
import { FertigationProgram } from './FertigationProgram';
import { generateTxtReport, generateXlsxReport, ReportData } from '../utils/reportGenerator';
import { DropdownButton, DropdownAction } from './SaveButtonDropdown';
import { Language, t } from '../i18n';
import { CULTURES } from '../constants';

interface Step4Props {
    onReset: () => void;
    onBack: () => void;
    results: CalculationResults;
    type: 'basic' | 'fertigation' | 'full';
    formData: FormData;
    cultureParams: CultureParams;
    onSaveToHistory: () => void;
    onSaveDownload: () => void;
    springFertilizer: SpringFertilizer;
    setSpringFertilizer: React.Dispatch<React.SetStateAction<SpringFertilizer>>;
    nitrogenFertilizer: string;
    setNitrogenFertilizer: React.Dispatch<React.SetStateAction<string>>;
    basicFertilizers: BasicFertilizerSelections;
    setBasicFertilizers: React.Dispatch<React.SetStateAction<BasicFertilizerSelections>>;
    selectedAmendment: string;
    setSelectedAmendment: React.Dispatch<React.SetStateAction<string>>;
    complexFertilizer: ComplexFertilizer;
    setComplexFertilizer: React.Dispatch<React.SetStateAction<ComplexFertilizer>>;
    springFertilizerRate: number | null;
    setSpringFertilizerRate: (rate: number | null) => void;
    isGroupMode: boolean;
    onSaveAllTxt: () => void;
    lang: Language;
    onOpenAnalysis?: () => void;
    // Optional props for group mode
    onRecord?: () => void;
    onOpenSaveModal?: () => void;
    onContinue?: () => void;
    recordedIndices?: Set<number>;
    activeAnalysisIndex?: number;
}

const SaveReportIcon = () => (
     <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M5 4h14a1 1 0 011 1v14a1 1 0 01-1 1H5a1 1 0 01-1-1V5a1 1 0 011-1z" />
        <path strokeLinecap="round" strokeLinejoin="round" d="M15 8H9" />
        <path strokeLinecap="round" strokeLinejoin="round" d="M9 12h3" />
    </svg>
);

const HistoryIcon = () => (
    <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
    </svg>
);

const PlusIcon = () => (
    <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M12 4v16m8-8H4" />
    </svg>
);

export const Step4Results: React.FC<Step4Props> = ({ 
    onReset, 
    onBack,
    results, 
    type, 
    formData, 
    cultureParams,
    onSaveToHistory,
    onSaveDownload,
    springFertilizer,
    setSpringFertilizer,
    nitrogenFertilizer,
    setNitrogenFertilizer,
    basicFertilizers,
    setBasicFertilizers,
    selectedAmendment,
    setSelectedAmendment,
    complexFertilizer,
    setComplexFertilizer,
    springFertilizerRate,
    setSpringFertilizerRate,
    isGroupMode,
    onSaveAllTxt,
    lang,
    onOpenAnalysis,
    // Destructure onRecord and other group mode props
    onRecord,
    onOpenSaveModal,
    onContinue,
    recordedIndices,
    activeAnalysisIndex,
}) => {
    
    const showBasic = type === 'basic' || type === 'full';
    const showFertigation = type === 'fertigation' || type === 'full';

    const handleSaveTxt = () => {
        const reportContent = generateTxtReport({
            formData,
            results,
            calculationType: type,
            cultureParams,
            springFertilizer,
            nitrogenFertilizer,
            complexFertilizer,
            basicFertilizers,
            selectedAmendment,
            springFertilizerRate,
            lang,
        });

        const blob = new Blob([reportContent], { type: 'text/plain;charset=utf-8' });
        const link = document.createElement('a');
        const url = URL.createObjectURL(blob);
        const fieldName = formData.fieldName ? `${formData.fieldName}_` : '';
        link.setAttribute('href', url);
        link.setAttribute('download', `calculation_${fieldName}${formData.culture}.txt`);
        link.style.visibility = 'hidden';
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        URL.revokeObjectURL(url);
    };

    const handleSaveXlsx = () => {
        const reportData: ReportData = {
            formData,
            results,
            calculationType: type,
            cultureParams,
            springFertilizer,
            nitrogenFertilizer,
            complexFertilizer,
            basicFertilizers,
            selectedAmendment,
            springFertilizerRate,
            lang,
        };
        generateXlsxReport([reportData], lang);
    };

    const saveActions: DropdownAction[] = [
        {
            label: isGroupMode ? t('saveAllJsonAction', lang) : t('saveJsonAction', lang),
            onClick: onSaveDownload,
            iconType: 'json',
        },
        {
            label: t('saveXlsxAction', lang),
            onClick: handleSaveXlsx,
            iconType: 'xlsx',
        },
        {
            label: t('saveTxtAction', lang),
            onClick: handleSaveTxt,
            iconType: 'txt',
        }
    ];

    const cultureName = CULTURES.find(c => c.key === results.culture)?.name[lang] || results.culture;
    const hasRecordings = isGroupMode && recordedIndices && recordedIndices.size > 0;
    // Added isRecorded logic to show current record status in group mode
    const isRecorded = isGroupMode && recordedIndices && activeAnalysisIndex !== undefined && recordedIndices.has(activeAnalysisIndex);

    return (
        <div className="space-y-10">
            <h2 className="text-3xl font-bold text-center text-slate-800 mb-6">
                {t('resultsTitle', lang, { cultureName: formData.fieldName || cultureName })}
            </h2>
            
            <div className="space-y-10">
                {showBasic && (
                    <div className="bg-white p-6 rounded-lg shadow-md border border-slate-100">
                       <BasicApplicationCalculator 
                           needs={results.basic} 
                           formData={formData}
                           selections={basicFertilizers}
                           onSelectionsChange={setBasicFertilizers}
                           amendment={selectedAmendment}
                           onAmendmentChange={setSelectedAmendment}
                           complexFertilizer={complexFertilizer}
                           onComplexFertilizerChange={setComplexFertilizer}
                           lang={lang}
                        />
                    </div>
                )}
                {showFertigation && (
                    <div className="bg-white p-6 rounded-lg shadow-md border border-slate-100">
                        <FertigationProgram 
                            initialNeeds={results.fertigation} 
                            culture={results.culture}
                            cultureParams={cultureParams}
                            formData={formData}
                            springFertilizer={springFertilizer}
                            setSpringFertilizer={setSpringFertilizer}
                            nitrogenFertilizer={nitrogenFertilizer}
                            setNitrogenFertilizer={setNitrogenFertilizer}
                            springFertilizerRate={springFertilizerRate}
                            setSpringFertilizerRate={setSpringFertilizerRate}
                            lang={lang}
                            isGroupMode={isGroupMode}
                        />
                    </div>
                )}
            </div>

            <div className="flex flex-col sm:flex-row justify-between items-center gap-4 pt-8 border-t mt-10">
                <div className="flex flex-col sm:flex-row gap-4 w-full sm:w-auto">
                    <button
                        onClick={onBack}
                        className="w-full sm:w-auto flex items-center justify-center gap-2 bg-slate-300 text-slate-800 font-semibold py-3 px-6 rounded-lg hover:bg-slate-400 transition-colors duration-300"
                    >
                        <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M10 19l-7-7m0 0l7-7m-7 7h18" /></svg>
                        <span>{t('backButton', lang)}</span>
                    </button>
                    {!isGroupMode && (
                        <button
                            onClick={onReset}
                            className="w-full sm:w-auto flex items-center justify-center gap-2 bg-slate-200 text-slate-700 font-semibold py-3 px-6 rounded-lg hover:bg-slate-300 transition-colors duration-300"
                        >
                            <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                <path strokeLinecap="round" strokeLinejoin="round" d="M16.023 9.348h4.992v-.001M2.985 19.644v-4.992m0 0h4.992m-4.993 0l3.181 3.183a8.25 8.25 0 0011.667 0l3.181-3.183m-4.991-2.695V7.5a8.25 8.25 0 00-16.5 0v2.694" />
                            </svg>
                            <span>{t('newCalculationButton', lang)}</span>
                        </button>
                    )}
                </div>
                <div className="flex flex-col sm:flex-row gap-4 w-full sm:w-auto">
                   {isGroupMode ? (
                        <div className="flex flex-col sm:flex-row gap-4 w-full">
                            {/* Added Record button to allow user to toggle calculation inclusion in final report */}
                            {onRecord && (
                                <button
                                    onClick={onRecord}
                                    className={`w-full sm:w-auto flex items-center justify-center gap-2 font-semibold py-3 px-6 rounded-lg transition-colors duration-300 ${
                                        isRecorded 
                                        ? 'bg-emerald-100 text-emerald-700 hover:bg-emerald-200' 
                                        : 'bg-indigo-100 text-indigo-700 hover:bg-indigo-200'
                                    }`}
                                >
                                    {isRecorded ? (
                                        <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                            <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                                        </svg>
                                    ) : (
                                        <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                            <path strokeLinecap="round" strokeLinejoin="round" d="M12 4v16m8-8H4" />
                                        </svg>
                                    )}
                                    <span>{isRecorded ? t('recordedButton', lang) : t('recordButton', lang)}</span>
                                </button>
                            )}
                            {onContinue && (
                                <button
                                    onClick={onContinue}
                                    className="w-full sm:w-auto flex items-center justify-center gap-2 bg-slate-200 text-slate-700 font-semibold py-3 px-6 rounded-lg hover:bg-slate-300 transition-colors duration-300"
                                >
                                    <PlusIcon />
                                    <span>{t('continueButton', lang)}</span>
                                </button>
                            )}
                            <DropdownButton 
                                actions={saveActions} 
                                buttonLabel={t('saveReportButton', lang)}
                                buttonIcon={<SaveReportIcon />}
                            />
                            {onOpenSaveModal && (
                                <button
                                    onClick={onOpenSaveModal}
                                    className={`w-full sm:w-auto flex items-center justify-center gap-2 font-bold py-3 px-6 rounded-lg transition duration-300 shadow-sm ${
                                      hasRecordings 
                                      ? 'bg-emerald-600 text-white hover:bg-emerald-700' 
                                      : 'bg-slate-300 text-slate-500 cursor-not-allowed'
                                    }`}
                                    disabled={!hasRecordings}
                                >
                                     <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" /></svg>
                                    <span>{t('saveXlsxButton', lang, { count: recordedIndices?.size || 0 })}</span>
                                </button>
                            )}
                            {onOpenAnalysis && (
                                <button
                                    type="button"
                                    onClick={onOpenAnalysis}
                                    className="w-full sm:w-auto flex items-center justify-center gap-2 bg-emerald-50 text-emerald-700 border border-emerald-200 font-semibold py-3 px-5 rounded-lg hover:bg-emerald-100 transition-colors"
                                >
                                    <span>{t('navAnalysis', lang)}</span>
                                </button>
                            )}
                        </div>
                    ) : (
                        <div className="flex flex-col sm:flex-row gap-3 flex-wrap">
                            {onOpenAnalysis && (
                                <button
                                    type="button"
                                    onClick={onOpenAnalysis}
                                    className="flex items-center justify-center gap-2 bg-emerald-50 text-emerald-700 border border-emerald-200 font-semibold py-3 px-5 rounded-lg hover:bg-emerald-100 transition-colors"
                                >
                                    <span>{t('analysisTitle', lang)}</span>
                                </button>
                            )}
                            <button
                                onClick={onSaveToHistory}
                                className="flex items-center justify-center gap-2 bg-emerald-600 text-white font-bold py-3 px-6 rounded-lg hover:bg-emerald-700 transition-colors duration-300 shadow-sm"
                            >
                                <HistoryIcon />
                                <span>{t('saveToHistory', lang)}</span>
                            </button>
                            <DropdownButton 
                                actions={saveActions} 
                                buttonLabel={t('saveReportButton', lang)}
                                buttonIcon={<SaveReportIcon />}
                            />
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
};
