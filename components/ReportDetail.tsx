
import React, { useMemo, useState } from 'react';
import type { SavedReport, ComplexFertilizer } from '../types';
import { BasicApplicationCalculator } from './BasicApplicationCalculator';
import { FertigationProgram } from './FertigationProgram';
import { getCultureDisplayName } from '../utils/cropReferenceStorage';
import {
    getEffectiveCultureParams,
    getEffectiveSoilUtilization,
} from '../utils/fertigationSettings';
import { Language, t } from '../i18n';
import {
    calculateBasicCarryoverToStarter,
    calculateBasicSuppliedNutrients,
    calculateBasicSurplus,
    calculateStarterSuppliedNutrients,
    getAdjustedFertigationNeedsForFullMode,
    getEffectiveAmendmentSuppliedForForm,
    isNonIrrigatedTopdressingCrop,
    subtractBasicSuppliedFromFertigationNeeds,
    type SuppliedNutrients,
} from '../utils/fertigationCalculator';
import { FormulaAdvisorSection } from './FormulaAdvisorSection';

interface ReportDetailProps {
    report: SavedReport;
    onBack: () => void;
    onEdit: (report: SavedReport) => void;
    lang: Language;
}

const InfoBlock: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => (
    <div>
        <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100 mb-2">{title}</h4>
        <div className="bg-slate-50/70 dark:bg-slate-800/45 border border-slate-200 dark:border-slate-800 p-4 rounded-xl space-y-1.5 text-sm text-slate-800 dark:text-slate-100 tabular-nums">
            {children}
        </div>
    </div>
);

const defaultComplexFertilizer: ComplexFertilizer = {
    n: '', p2o5: '', k2o: '', cao: '', mg: '', rate: '', enabled: false
};

export const ReportDetail: React.FC<ReportDetailProps> = ({ report, onBack, onEdit, lang }) => {
    const { formData, results, calculationType, springFertilizer, nitrogenFertilizer, potassiumFertilizer, complexFertilizer } = report;
    const baseCultureParams = getEffectiveCultureParams(formData.culture);
    const cultureParams = baseCultureParams && report.fertigationRatios
        ? { ...baseCultureParams, ...report.fertigationRatios }
        : baseCultureParams!;

    const showBasic = calculationType === 'basic' || calculationType === 'full';
    const showFertigation = calculationType === 'fertigation' || calculationType === 'full';
    
    const isManualReport = Boolean(report.manualMode);
    const isLegacyRainfedCarrot = isNonIrrigatedTopdressingCrop(results.culture);

    const [springFert, setSpringFert] = useState(springFertilizer);
    const [nitroFert, setNitroFert] = useState(nitrogenFertilizer);
    const [potassFert, setPotassFert] = useState(
        isManualReport ? (potassiumFertilizer ?? '') : (potassiumFertilizer || 'potassium-sulfate')
    );
    const [springFertRate, setSpringFertRate] = useState(report.springFertilizerRate ?? null);

    const basicSupplied = useMemo(() => {
        if (!showBasic) return undefined;
        return calculateBasicSuppliedNutrients({
            basicNeeds: results.basic,
            formData,
            selectedAmendment: report.selectedAmendment || '',
            complexFertilizer: complexFertilizer || defaultComplexFertilizer,
            basicFertilizers: report.basicFertilizers || {},
            manualMode: isManualReport,
        });
    }, [showBasic, results.basic, formData, report.selectedAmendment, complexFertilizer, report.basicFertilizers, isManualReport]);

    const basicCarryover = useMemo(() => {
        if (!showBasic || isManualReport) return { K2O: 0, CaO: 0, MgO: 0 };
        return calculateBasicCarryoverToStarter({
            basicNeeds: results.basic,
            formData,
            selectedAmendment: report.selectedAmendment || '',
            complexFertilizer: complexFertilizer || defaultComplexFertilizer,
            basicFertilizers: report.basicFertilizers || {},
        });
    }, [showBasic, isManualReport, results.basic, formData, report.selectedAmendment, complexFertilizer, report.basicFertilizers]);

    const showStarterOnlyCarryover =
        !showFertigation &&
        (basicCarryover.K2O > 0 ||
            basicCarryover.CaO > 0 ||
            basicCarryover.MgO > 0 ||
            Boolean(springFert?.enabled && (springFertRate ?? 0) > 0));

    const plannedAdjustedFertigationNeeds = useMemo(() => {
        if (!showFertigation) return results.fertigation;
        if (!showBasic || isLegacyRainfedCarrot) return results.fertigation;
        return getAdjustedFertigationNeedsForFullMode(
            results.fertigation,
            results.basic,
            getEffectiveSoilUtilization(),
            undefined,
            formData.soilType
        );
    }, [results.fertigation, results.basic, showBasic, showFertigation, isLegacyRainfedCarrot, formData.soilType]);

    const dynamicAdjustedFertigationNeeds = useMemo(() => {
        if (!showFertigation) return results.fertigation;
        if (!showBasic || isLegacyRainfedCarrot) return results.fertigation;
        return getAdjustedFertigationNeedsForFullMode(
            results.fertigation,
            results.basic,
            getEffectiveSoilUtilization(),
            basicSupplied,
            formData.soilType
        );
    }, [results.fertigation, results.basic, showBasic, showFertigation, isLegacyRainfedCarrot, basicSupplied, formData.soilType]);

    const basicSurplus = useMemo<SuppliedNutrients>(() => {
        if (!showBasic || !basicSupplied) return { N: 0, P2O5: 0, K2O: 0, CaO: 0, MgO: 0 };
        const amendSupplied = getEffectiveAmendmentSuppliedForForm(formData, report.selectedAmendment || '');
        return calculateBasicSurplus(results.basic, basicSupplied, amendSupplied);
    }, [showBasic, results.basic, basicSupplied, formData, report.selectedAmendment]);

    const effectiveFertigationNeeds = useMemo(() => {
        if (!showBasic) return dynamicAdjustedFertigationNeeds;
        return subtractBasicSuppliedFromFertigationNeeds(dynamicAdjustedFertigationNeeds, basicSurplus);
    }, [showBasic, dynamicAdjustedFertigationNeeds, basicSurplus]);

    const remainingBeforeStarter = useMemo<SuppliedNutrients>(() => {
        const getVal = (el: string) => {
            if (!showFertigation) return 0;
            if (isLegacyRainfedCarrot) return el === 'N' ? Math.max(0, 50 - basicSurplus.N) : 0;
            return effectiveFertigationNeeds.find((n) => n.element === el)?.norm ?? 0;
        };
        return {
            N: Math.round(getVal('N') * 10) / 10,
            P2O5: Math.round(getVal('P2O5') * 10) / 10,
            K2O: Math.round(getVal('K2O') * 10) / 10,
            CaO: Math.round(getVal('CaO') * 10) / 10,
            MgO: Math.round(getVal('MgO') * 10) / 10,
        };
    }, [showFertigation, isLegacyRainfedCarrot, basicSurplus.N, effectiveFertigationNeeds]);

    const starterSupplied = useMemo(
        () => calculateStarterSuppliedNutrients(springFert, springFertRate),
        [springFert, springFertRate]
    );

    const remainingBeforeFertigation = useMemo<SuppliedNutrients>(
        () => ({
            N: Math.max(0, Math.round((remainingBeforeStarter.N - starterSupplied.N) * 10) / 10),
            P2O5: Math.max(0, Math.round((remainingBeforeStarter.P2O5 - starterSupplied.P2O5) * 10) / 10),
            K2O: Math.max(0, Math.round((remainingBeforeStarter.K2O - starterSupplied.K2O) * 10) / 10),
            CaO: Math.max(0, Math.round((remainingBeforeStarter.CaO - starterSupplied.CaO) * 10) / 10),
            MgO: Math.max(0, Math.round((remainingBeforeStarter.MgO - starterSupplied.MgO) * 10) / 10),
        }),
        [remainingBeforeStarter, starterSupplied]
    );

    const cultureName = getCultureDisplayName(results.culture, lang);

    return (
        <div className="bg-white dark:bg-slate-900 p-5 md:p-8 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-8">
            <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 border-b border-slate-200 dark:border-slate-800 pb-5">
                <div>
                    <h2 className="text-2xl font-bold text-slate-900 dark:text-slate-100 tracking-tight">
                        {t('reportFor', lang, { culture: cultureName })}
                    </h2>
                    <p className="text-slate-500 dark:text-slate-400 text-xs mt-1 tabular-nums">
                        {t('savedAt', lang)}: {new Date(report.timestamp).toLocaleString(lang === 'uk' ? 'uk-UA' : 'en-US')}
                    </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                    <button
                        onClick={onBack}
                        className="bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-semibold py-2 px-4 rounded-lg hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors flex items-center gap-2 text-sm whitespace-nowrap"
                    >
                        <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                            <path strokeLinecap="round" strokeLinejoin="round" d="M10 19l-7-7m0 0l7-7m-7 7h18" />
                        </svg>
                        {t('backToList', lang)}
                    </button>
                    <button
                        onClick={() => onEdit(report)}
                        className="bg-emerald-600 text-white font-semibold py-2 px-5 rounded-lg hover:bg-emerald-700 transition-colors flex items-center gap-2 text-sm whitespace-nowrap"
                    >
                        <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                            <path strokeLinecap="round" strokeLinejoin="round" d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z" />
                        </svg>
                        {t('editButton', lang)}
                    </button>
                </div>
            </div>
            
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <InfoBlock title={t('inputData', lang)}>
                    {formData.fieldName && (<p><strong>{t('fieldNameLabel', lang)}:</strong> {formData.fieldName}</p>)}
                    <p><strong>{t('cultureLabel', lang)}:</strong> {cultureName}</p>
                    {formData.hybridName && (<p><strong>{t('hybridNameLabel', lang)}:</strong> {formData.hybridName}</p>)}
                    {formData.sowingDate && (<p><strong>{t('sowingDateLabel', lang)}:</strong> {new Date(formData.sowingDate).toLocaleDateString(lang === 'uk' ? 'uk-UA' : 'en-US')}</p>)}
                    <p><strong>{t('plannedYieldLabel', lang)}:</strong> {formData.plannedYield} t/ha</p>
                    <p><strong>{t('fieldAreaLabel', lang)}:</strong> {formData.fieldArea || 1} ha</p>
                    <p>
                        <strong>{lang === 'uk' ? 'Режим поливу' : lang === 'es' ? 'Riego' : 'Irrigation mode'}:</strong>{' '}
                        {formData.irrigationMode === 'non-irrigated' || formData.culture === 'Морква (без поливу)'
                            ? lang === 'uk'
                                ? 'Без поливу (підживлення)'
                                : lang === 'es'
                                  ? 'Sin riego (cobertera)'
                                  : 'Non-irrigated (topdressing)'
                            : lang === 'uk'
                              ? 'Зрошення (фертигація)'
                              : lang === 'es'
                                ? 'Con riego (fertirrigación)'
                                : 'Irrigated (fertigation)'}
                    </p>
                </InfoBlock>
                <InfoBlock title={t('soilAnalysis', lang)}>
                     <p><strong>N:</strong> {formData.nitrogenAnalysis} mg/kg, <strong>P₂O₅:</strong> {formData.phosphorus} mg/kg, <strong>K₂O:</strong> {formData.potassium} mg/kg, <strong>CaO:</strong> {formData.calcium} mg/kg, <strong>MgO:</strong> {formData.magnesium} mg/kg</p>
                     <p><strong>{t('phLabel', lang)}:</strong> {formData.ph}, <strong>{t('cecLabel', lang)}:</strong> {formData.cec} mg-eq/100g</p>
                </InfoBlock>
            </div>

            <FormulaAdvisorSection
                data={formData}
                lang={lang}
                readOnly={true}
            />

            <div className="space-y-8">
                {showBasic && (
                    <div className="p-5 md:p-6 rounded-xl border border-slate-200 dark:border-slate-800">
                       <BasicApplicationCalculator 
                           needs={results.basic} 
                           formData={formData}
                           selections={report.basicFertilizers || {}}
                           onSelectionsChange={() => {}}
                           amendment={report.selectedAmendment || ''}
                           onAmendmentChange={() => {}}
                           complexFertilizer={complexFertilizer || defaultComplexFertilizer}
                           onComplexFertilizerChange={() => {}}
                           manualMode={isManualReport}
                           readOnly={true}
                           lang={lang}
                       />
                    </div>
                )}
                {(showFertigation || showStarterOnlyCarryover) && (
                    <div className="p-5 md:p-6 rounded-xl border border-slate-200 dark:border-slate-800">
                        <FertigationProgram 
                            initialNeeds={effectiveFertigationNeeds} 
                            baseFertigationNeeds={plannedAdjustedFertigationNeeds}
                            basicSupplied={basicSupplied}
                            basicCarryover={basicCarryover}
                            remainingBeforeStarter={remainingBeforeStarter}
                            remainingBeforeFertigation={remainingBeforeFertigation}
                            starterOnly={showStarterOnlyCarryover}
                            culture={results.culture}
                            cultureParams={cultureParams}
                            formData={formData}
                            springFertilizer={springFert}
                            setSpringFertilizer={setSpringFert}
                            nitrogenFertilizer={nitroFert}
                            setNitrogenFertilizer={setNitroFert}
                            potassiumFertilizer={potassFert}
                            setPotassiumFertilizer={setPotassFert}
                            springFertilizerRate={springFertRate}
                            setSpringFertilizerRate={setSpringFertRate}
                            fertigationRates={report.fertigationRates}
                            manualMode={isManualReport}
                            readOnly={true}
                            lang={lang}
                        />
                    </div>
                )}
            </div>
        </div>
    );
};
