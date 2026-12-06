
import React, { useMemo } from 'react';
import type { CalculationResults, FormData, CultureParams, BasicFertilizerSelections, ComplexFertilizer, SpringFertilizer } from '../types';
import { BasicApplicationCalculator } from './BasicApplicationCalculator';
import { FertigationProgram } from './FertigationProgram';
import { Language, t } from '../i18n';
import { CULTURES } from '../constants';
import {
    calculateBasicSuppliedNutrients,
    subtractBasicSuppliedFromFertigationNeeds,
} from '../utils/fertigationCalculator';
import { FormulaAdvisorSection } from './FormulaAdvisorSection';
import type { RecommendedFormulaSpec } from '../utils/formulaRecommendation';

interface Step4Props {
    onBack: () => void;
    results: CalculationResults;
    type: 'basic' | 'fertigation' | 'full';
    formData: FormData;
    onFormDataChange?: (newData: Partial<FormData>) => void;
    cultureParams: CultureParams;
    onSaveToHistory: () => void;
    isSavedToHistory?: boolean;
    springFertilizer: SpringFertilizer;
    setSpringFertilizer: React.Dispatch<React.SetStateAction<SpringFertilizer>>;
    nitrogenFertilizer: string;
    setNitrogenFertilizer: React.Dispatch<React.SetStateAction<string>>;
    potassiumFertilizer?: string;
    setPotassiumFertilizer?: React.Dispatch<React.SetStateAction<string>>;
    basicFertilizers: BasicFertilizerSelections;
    setBasicFertilizers: React.Dispatch<React.SetStateAction<BasicFertilizerSelections>>;
    selectedAmendment: string;
    setSelectedAmendment: React.Dispatch<React.SetStateAction<string>>;
    complexFertilizer: ComplexFertilizer;
    setComplexFertilizer: React.Dispatch<React.SetStateAction<ComplexFertilizer>>;
    springFertilizerRate: number | null;
    setSpringFertilizerRate: (rate: number | null) => void;
    isGroupMode: boolean;
    lang: Language;
    onOpenAnalysis?: () => void;
    onOpenSettings?: () => void;
    // Optional props for group mode
    onRecord?: () => void;
    onOpenSaveModal?: () => void;
    onContinue?: () => void;
    recordedIndices?: Set<number>;
    activeAnalysisIndex?: number;
}

const HistoryIcon = () => (
    <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
    </svg>
);

const CheckIcon = () => (
    <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
    </svg>
);

const PlusIcon = () => (
    <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M12 4v16m8-8H4" />
    </svg>
);

export const Step4Results: React.FC<Step4Props> = ({ 
    onBack,
    results, 
    type, 
    formData, 
    onFormDataChange,
    cultureParams,
    onSaveToHistory,
    isSavedToHistory = false,
    springFertilizer,
    setSpringFertilizer,
    nitrogenFertilizer,
    setNitrogenFertilizer,
    potassiumFertilizer = 'potassium-sulfate',
    setPotassiumFertilizer,
    basicFertilizers,
    setBasicFertilizers,
    selectedAmendment,
    setSelectedAmendment,
    complexFertilizer,
    setComplexFertilizer,
    springFertilizerRate,
    setSpringFertilizerRate,
    isGroupMode,
    lang,
    onOpenAnalysis,
    onOpenSettings,
    // Destructure onRecord and other group mode props
    onRecord,
    onOpenSaveModal,
    onContinue,
    recordedIndices,
    activeAnalysisIndex,
}) => {
    
    const showBasic = type === 'basic' || type === 'full';
    const showFertigation = type === 'fertigation' || type === 'full';

    const basicSupplied = useMemo(() => {
        if (!showBasic) return undefined;
        return calculateBasicSuppliedNutrients({
            basicNeeds: results.basic,
            formData,
            selectedAmendment,
            complexFertilizer,
            basicFertilizers,
        });
    }, [showBasic, results.basic, formData, selectedAmendment, complexFertilizer, basicFertilizers]);

    const effectiveFertigationNeeds = useMemo(() => {
        if (!basicSupplied) return results.fertigation;
        return subtractBasicSuppliedFromFertigationNeeds(results.fertigation, basicSupplied);
    }, [results.fertigation, basicSupplied]);

    const cultureName = CULTURES.find(c => c.key === results.culture)?.name[lang] || results.culture;
    const hasRecordings = isGroupMode && recordedIndices && recordedIndices.size > 0;
    // Added isRecorded logic to show current record status in group mode
    const isRecorded = isGroupMode && recordedIndices && activeAnalysisIndex !== undefined && recordedIndices.has(activeAnalysisIndex);

    return (
        <div className="space-y-8">
            <h2 className="text-2xl font-bold text-slate-900 border-b border-slate-200 pb-4">
                {t('resultsTitle', lang, { cultureName: formData.fieldName || cultureName })}
            </h2>

            <FormulaAdvisorSection
                data={formData}
                onDataChange={onFormDataChange}
                lang={lang}
                showBasicApply={showBasic}
                showStarterApply={showFertigation}
                onApplyBasicFormula={(spec: RecommendedFormulaSpec) => {
                    setComplexFertilizer({
                        n: spec.composition.n ? String(spec.composition.n) : '',
                        p2o5: spec.composition.p2o5 ? String(spec.composition.p2o5) : '',
                        k2o: spec.composition.k2o ? String(spec.composition.k2o) : '',
                        cao: spec.composition.cao ? String(spec.composition.cao) : '',
                        mg: spec.composition.mgo ? String(spec.composition.mgo) : '',
                        rate: '',
                        enabled: true,
                        catalogId: spec.matchedCatalogItem?.id,
                        name: spec.matchedCatalogItem?.name || spec.formula,
                        isManualRate: false,
                    });
                }}
                onApplyStarterFormula={(spec: RecommendedFormulaSpec) => {
                    setSpringFertilizer(prev => ({
                        ...prev,
                        enabled: true,
                        n: String(spec.composition.n),
                        p: String(spec.composition.p2o5),
                        k: String(spec.composition.k2o),
                        ca: String(spec.composition.cao),
                        mg: String(spec.composition.mgo),
                        kCompensation: prev.kCompensation || 50,
                        catalogId: spec.matchedCatalogItem?.id,
                        name: spec.matchedCatalogItem?.name || spec.formula,
                    }));
                }}
            />
            
            <div className="space-y-8">
                {showBasic && (
                    <div className="p-5 md:p-6 rounded-xl border border-slate-200 bg-white">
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
                    <div className="p-5 md:p-6 rounded-xl border border-slate-200 bg-white">
                        <FertigationProgram 
                            initialNeeds={effectiveFertigationNeeds} 
                            baseFertigationNeeds={results.fertigation}
                            basicSupplied={basicSupplied}
                            culture={results.culture}
                            cultureParams={cultureParams}
                            formData={formData}
                            springFertilizer={springFertilizer}
                            setSpringFertilizer={setSpringFertilizer}
                            nitrogenFertilizer={nitrogenFertilizer}
                            setNitrogenFertilizer={setNitrogenFertilizer}
                            potassiumFertilizer={potassiumFertilizer}
                            setPotassiumFertilizer={setPotassiumFertilizer}
                            springFertilizerRate={springFertilizerRate}
                            setSpringFertilizerRate={setSpringFertilizerRate}
                            lang={lang}
                            isGroupMode={isGroupMode}
                            onOpenSettings={onOpenSettings}
                        />
                    </div>
                )}
            </div>

            <div className="flex flex-col sm:flex-row justify-between items-center gap-3 pt-6 border-t border-slate-200">
                <button
                    type="button"
                    onClick={onBack}
                    className="w-full sm:w-auto flex items-center justify-center gap-2 bg-slate-100 text-slate-700 font-semibold py-2.5 px-5 rounded-lg hover:bg-slate-200 transition-colors whitespace-nowrap"
                >
                    <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M10 19l-7-7m0 0l7-7m-7 7h18" /></svg>
                    <span>{t('backButton', lang)}</span>
                </button>
                <div className="flex flex-col sm:flex-row gap-2.5 w-full sm:w-auto flex-wrap">
                   {isGroupMode ? (
                        <>
                            {onRecord && (
                                <button
                                    type="button"
                                    onClick={onRecord}
                                    className={`w-full sm:w-auto flex items-center justify-center gap-1.5 font-semibold py-2.5 px-4 rounded-lg border transition-colors whitespace-nowrap ${
                                        isRecorded 
                                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100' 
                                        : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                                    }`}
                                >
                                    <span>{isRecorded ? `✓ ${t('recordedButton', lang)}` : `+ ${t('recordButton', lang)}`}</span>
                                </button>
                            )}
                            {onContinue && (
                                <button
                                    type="button"
                                    onClick={onContinue}
                                    className="w-full sm:w-auto flex items-center justify-center gap-1.5 bg-slate-100 text-slate-700 font-semibold py-2.5 px-4 rounded-lg hover:bg-slate-200 transition-colors whitespace-nowrap"
                                >
                                    <PlusIcon />
                                    <span>{t('continueButton', lang)}</span>
                                </button>
                            )}
                            {onOpenAnalysis && (
                                <button
                                    type="button"
                                    onClick={onOpenAnalysis}
                                    className="w-full sm:w-auto flex items-center justify-center gap-2 bg-emerald-50 text-emerald-700 border border-emerald-200 font-semibold py-2.5 px-4 rounded-lg hover:bg-emerald-100 transition-colors whitespace-nowrap"
                                >
                                    <span>{t('navAnalysis', lang)}</span>
                                </button>
                            )}
                            {onOpenSaveModal && (
                                <button
                                    type="button"
                                    onClick={onOpenSaveModal}
                                    className={`w-full sm:w-auto flex items-center justify-center gap-2 font-semibold py-2.5 px-5 rounded-lg transition-colors whitespace-nowrap ${
                                      hasRecordings 
                                      ? 'bg-emerald-600 text-white hover:bg-emerald-700' 
                                      : 'bg-slate-200 text-slate-500 cursor-not-allowed'
                                    }`}
                                    disabled={!hasRecordings}
                                >
                                     <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" /></svg>
                                    <span>{t('saveXlsxButton', lang, { count: recordedIndices?.size || 0 })}</span>
                                </button>
                            )}
                        </>
                    ) : (
                        <>
                            {onOpenAnalysis && (
                                <button
                                    type="button"
                                    onClick={onOpenAnalysis}
                                    className="flex items-center justify-center gap-2 bg-emerald-50 text-emerald-700 border border-emerald-200 font-semibold py-2.5 px-4 rounded-lg hover:bg-emerald-100 transition-colors whitespace-nowrap"
                                >
                                    <span>{t('navAnalysis', lang)}</span>
                                </button>
                            )}
                            <button
                                type="button"
                                onClick={onSaveToHistory}
                                className={`flex items-center justify-center gap-2 font-semibold py-2.5 px-5 rounded-lg transition-colors whitespace-nowrap ${
                                    isSavedToHistory
                                        ? 'bg-emerald-600 text-white hover:bg-emerald-700 ring-2 ring-emerald-200'
                                        : 'bg-slate-800 text-white hover:bg-slate-900'
                                }`}
                            >
                                {isSavedToHistory ? <CheckIcon /> : <HistoryIcon />}
                                <span>{isSavedToHistory ? t('savedToHistory', lang) : t('saveToHistory', lang)}</span>
                            </button>
                        </>
                    )}
                </div>
            </div>
        </div>
    );
};
