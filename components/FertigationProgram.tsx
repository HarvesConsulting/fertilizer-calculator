
import React, { useEffect, useState, useMemo } from 'react';
import { findScheduleKeyForCulture, getEffectiveSchedule } from '../utils/cropReferenceStorage';
import type { NutrientNeeds, CultureParams, SpringFertilizer, FormData, FertilizerCatalogItem } from '../types';
import { loadCatalogFromStorage } from '../data/fertilizerDatabases';
import { CATALOG_UPDATED_EVENT } from '../utils/catalogStorage';
import { CLOUD_SYNC_EVENT } from '../utils/cloudSync';
import { AddCatalogFertilizerModal } from './AddCatalogFertilizerModal';
import {
    calculateFertigationPlan,
    calculateNonIrrigatedNitrogenPlan,
    calculateStarterFertilizerAutoRate,
    isNonIrrigatedTopdressingCrop,
    type BasicCarryoverToStarter,
    type SuppliedNutrients,
} from '../utils/fertigationCalculator';
import { FertigationChart } from './FertigationChart';
import { Tooltip } from './Tooltip';
import { InfoIcon } from './InfoIcon';
import { CompatibilityModal } from './CompatibilityModal';
import { Language, t } from '../i18n';

interface FertigationProgramProps {
    initialNeeds: NutrientNeeds[];
    baseFertigationNeeds?: NutrientNeeds[];
    basicSupplied?: SuppliedNutrients;
    basicCarryover?: BasicCarryoverToStarter;
    starterOnly?: boolean;
    culture: string;
    cultureParams: CultureParams;
    formData: Partial<FormData>;
    springFertilizer: SpringFertilizer;
    setSpringFertilizer: React.Dispatch<React.SetStateAction<SpringFertilizer>>;
    nitrogenFertilizer: string;
    setNitrogenFertilizer: React.Dispatch<React.SetStateAction<string>>;
    potassiumFertilizer?: string;
    setPotassiumFertilizer?: React.Dispatch<React.SetStateAction<string>>;
    springFertilizerRate: number | null;
    setSpringFertilizerRate: (rate: number | null) => void;
    readOnly?: boolean;
    lang: Language;
    isGroupMode?: boolean;
    onOpenSettings?: () => void;
}

const NutrientInput: React.FC<{ label: string; name: string; value: string; onChange: (e: React.ChangeEvent<HTMLInputElement>) => void; disabled?: boolean; }> = ({ label, name, value, onChange, disabled }) => (
    <div>
        <label htmlFor={name} className="block text-xs font-semibold text-slate-700 text-center">{label}</label>
        <div className="mt-1 relative">
            <input
                type="number"
                name={name}
                id={name}
                value={value}
                onChange={onChange}
                className="w-full pl-3 pr-8 py-2 bg-white border border-slate-300 rounded-lg text-center text-sm font-semibold tabular-nums focus:outline-none focus:border-emerald-600 disabled:bg-slate-100"
                placeholder="0"
                min="0"
                step="0.1"
                disabled={disabled}
            />
            <div className="absolute inset-y-0 right-0 pr-3 flex items-center pointer-events-none">
                <span className="text-slate-500 text-xs">%</span>
            </div>
        </div>
    </div>
);


export const FertigationProgram: React.FC<FertigationProgramProps> = ({ 
    initialNeeds, 
    baseFertigationNeeds,
    basicSupplied,
    basicCarryover,
    starterOnly = false,
    culture,
    cultureParams,
    formData,
    springFertilizer,
    setSpringFertilizer,
    nitrogenFertilizer,
    setNitrogenFertilizer,
    potassiumFertilizer = 'potassium-sulfate',
    setPotassiumFertilizer,
    springFertilizerRate,
    setSpringFertilizerRate,
    readOnly = false,
    lang,
    isGroupMode = false,
    onOpenSettings,
}) => {
    const loc = lang === 'uk' ? 'uk' : lang === 'es' ? 'es' : 'en';
    const [isCompatibilityModalOpen, setIsCompatibilityModalOpen] = useState(false);
    const [isAddStarterModalOpen, setIsAddStarterModalOpen] = useState(false);

    const [catalog, setCatalog] = useState<FertilizerCatalogItem[]>(() => loadCatalogFromStorage());

    useEffect(() => {
        const reloadCatalog = () => setCatalog(loadCatalogFromStorage());
        window.addEventListener(CATALOG_UPDATED_EVENT, reloadCatalog);
        window.addEventListener(CLOUD_SYNC_EVENT, reloadCatalog);
        return () => {
            window.removeEventListener(CATALOG_UPDATED_EVENT, reloadCatalog);
            window.removeEventListener(CLOUD_SYNC_EVENT, reloadCatalog);
        };
    }, []);

    const starterDbOptions = useMemo(() => {
        return catalog
            .filter(item => {
                if (item.category === 'amendment') return false;
                const { n, p2o5, k2o, cao, mgo } = item.composition;
                return n > 0 || p2o5 > 0 || k2o > 0 || cao > 0 || mgo > 0;
            })
            .sort((a, b) => {
                const aScore = a.category === 'complex' ? 0 : a.category === 'water_soluble' ? 1 : 2;
                const bScore = b.category === 'complex' ? 0 : b.category === 'water_soluble' ? 1 : 2;
                if (aScore !== bScore) return aScore - bScore;
                return a.name.localeCompare(b.name);
            });
    }, [catalog]);

    const formatCatalogShort = (item: FertilizerCatalogItem): string => {
        const { n, p2o5, k2o, cao, mgo } = item.composition;
        const parts: string[] = [];
        if (n > 0) parts.push(`N ${n}`);
        if (p2o5 > 0) parts.push(`P ${p2o5}`);
        if (k2o > 0) parts.push(`K ${k2o}`);
        if (cao > 0) parts.push(`Ca ${cao}`);
        if (mgo > 0) parts.push(`Mg ${mgo}`);
        return parts.length > 0 ? `${item.name} (${parts.join(' · ')})` : item.name;
    };

    const isNonIrrigated = isNonIrrigatedTopdressingCrop(culture);
    const cultureKey = isNonIrrigated ? undefined : findScheduleKeyForCulture(culture);
    const area = parseFloat(formData.fieldArea || '1') || 1;
    
    const starterRateCalc = useMemo(() => {
        const remainingKNeed = initialNeeds.find(n => n.element === 'K2O')?.norm ?? 0;
        const fallbackBaseK = isNonIrrigated
            ? (baseFertigationNeeds?.find(n => n.element === 'K2O')?.norm ?? 0)
            : 0;
        return calculateStarterFertilizerAutoRate({
            springFertilizer,
            remainingFertigationK2O: remainingKNeed,
            fallbackBaseFertigationK2O: fallbackBaseK,
            isNonIrrigated,
            basicCarryover,
            includeFertigationCompensation: !starterOnly,
        });
    }, [springFertilizer, initialNeeds, baseFertigationNeeds, isNonIrrigated, basicCarryover, starterOnly]);

    const calculatedRate = starterRateCalc.rate;

    const fieldIdentity = `${isGroupMode ? 'group' : 'single'}::${formData.fieldName || ''}::${culture}`;
    const prevFieldIdentityRef = React.useRef<string>(fieldIdentity);
    const carryoverSig = `${starterRateCalc.carryoverK2O}`;
    const prevCarryoverSigRef = React.useRef<string>(carryoverSig);

    const [isRateManuallySet, setIsRateManuallySet] = useState<boolean>(() => {
        if (!springFertilizer.enabled || springFertilizerRate === null) return false;
        return calculatedRate !== springFertilizerRate;
    });

    useEffect(() => {
        if (prevFieldIdentityRef.current !== fieldIdentity) {
            prevFieldIdentityRef.current = fieldIdentity;
            setIsRateManuallySet(
                Boolean(springFertilizer.enabled && springFertilizerRate !== null && calculatedRate !== springFertilizerRate)
            );
        }
    }, [fieldIdentity, springFertilizer.enabled, springFertilizerRate, calculatedRate]);

    useEffect(() => {
        if (prevCarryoverSigRef.current !== carryoverSig) {
            prevCarryoverSigRef.current = carryoverSig;
            if (!readOnly) {
                setIsRateManuallySet(false);
            }
        }
    }, [carryoverSig, readOnly]);
    
    useEffect(() => {
        if (!readOnly && !isRateManuallySet) {
            setSpringFertilizerRate(calculatedRate);
        }
    }, [calculatedRate, readOnly, isRateManuallySet, setSpringFertilizerRate]);


    const planData = useMemo(() => {
        if (starterOnly || !cultureKey) {
            return {
                weeklyPlan: [],
                totals: { nitrogen: 0, phosphorus: 0, potassium: 0, calcium: 0, magnesium: 0 },
            };
        }
        
        const rateToUse = springFertilizerRate ?? calculatedRate;

        const newPlanData = calculateFertigationPlan({
            initialNeeds,
            cultureKey,
            cultureParams,
            springFertilizer,
            nitrogenFertilizer,
            potassiumFertilizer,
            manualRate: rateToUse,
            basicCarryover,
        });
        
        return {
            weeklyPlan: newPlanData.weeklyPlan,
            totals: newPlanData.totals,
        }

    }, [starterOnly, initialNeeds, cultureKey, cultureParams, springFertilizer, nitrogenFertilizer, potassiumFertilizer, springFertilizerRate, calculatedRate, basicCarryover]);
    
    const { weeklyPlan, totals } = planData;
    
    const handleToggleSpringFertilizer = (e: React.ChangeEvent<HTMLInputElement>) => {
        const isEnabled = e.target.checked;
        setSpringFertilizer(prev => {
             if (isEnabled) {
                return { ...prev, enabled: true, kCompensation: prev.kCompensation || 50 };
            }
            return { n: '', p: '', k: '', ca: '', mg: '', enabled: false, kCompensation: 50, catalogId: undefined, name: undefined };
        });
        if (!isEnabled) {
            setSpringFertilizerRate(null);
        }
        setIsRateManuallySet(false);
    };
    
    const handleFertilizerChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        const { name, value } = e.target;
        if (name === 'kCompensation') {
            setSpringFertilizer(prev => ({ ...prev, kCompensation: parseFloat(value) || 0 }));
            setIsRateManuallySet(false);
        } else {
            setSpringFertilizer(prev => ({ ...prev, [name]: value, catalogId: undefined, name: undefined }));
        }
    };

    const handleSelectStarterFromDb = (e: React.ChangeEvent<HTMLSelectElement>) => {
        const catalogId = e.target.value;
        if (!catalogId) {
            setSpringFertilizer(prev => ({ ...prev, catalogId: undefined, name: undefined }));
            return;
        }
        const item = catalog.find(c => c.id === catalogId);
        if (!item) return;
        setSpringFertilizer(prev => ({
            ...prev,
            enabled: true,
            n: item.composition.n ? String(item.composition.n) : '0',
            p: item.composition.p2o5 ? String(item.composition.p2o5) : '0',
            k: item.composition.k2o ? String(item.composition.k2o) : '0',
            ca: item.composition.cao ? String(item.composition.cao) : '0',
            mg: item.composition.mgo ? String(item.composition.mgo) : '0',
            catalogId: item.id,
            name: item.name,
        }));
        setIsRateManuallySet(false);
    };

    const handleNewStarterSavedToCatalog = (item: FertilizerCatalogItem) => {
        setCatalog(loadCatalogFromStorage());
        setIsAddStarterModalOpen(false);
        setSpringFertilizer(prev => ({
            ...prev,
            enabled: true,
            n: item.composition.n ? String(item.composition.n) : '0',
            p: item.composition.p2o5 ? String(item.composition.p2o5) : '0',
            k: item.composition.k2o ? String(item.composition.k2o) : '0',
            ca: item.composition.cao ? String(item.composition.cao) : '0',
            mg: item.composition.mgo ? String(item.composition.mgo) : '0',
            catalogId: item.id,
            name: item.name,
        }));
    };

    const hasCustomStarterComposition =
        springFertilizer.enabled &&
        !springFertilizer.catalogId &&
        (parseFloat(springFertilizer.n || '0') > 0 ||
            parseFloat(springFertilizer.p || '0') > 0 ||
            parseFloat(springFertilizer.k || '0') > 0 ||
            parseFloat(springFertilizer.ca || '0') > 0 ||
            parseFloat(springFertilizer.mg || '0') > 0);

    const handleYaraMilaClick = () => {
        const cat = catalog.find(c => c.id === 'yaramila-cropcare');
        setSpringFertilizer(prev => ({
            ...prev,
            enabled: true,
            n: '11', p: '11', k: '21', ca: '0', mg: '2.6',
            catalogId: 'yaramila-cropcare',
            name: cat?.name,
        }));
        setIsRateManuallySet(false);
    };
    
    const handleRosafertClick = () => {
        const cat = catalog.find(c => c.id === 'rosafert-12');
        setSpringFertilizer(prev => ({
            ...prev,
            enabled: true,
            n: '12', p: '12', k: '17', ca: '4.3', mg: '2',
            catalogId: 'rosafert-12',
            name: cat?.name,
        }));
        setIsRateManuallySet(false);
    };

    const handleDiammophoskaClick = () => {
        const cat = catalog.find(c => c.id === 'diammophoska-9');
        setSpringFertilizer(prev => ({
            ...prev,
            enabled: true,
            n: '9', p: '25', k: '25', ca: '0', mg: '0',
            catalogId: 'diammophoska-9',
            name: cat?.name,
        }));
        setIsRateManuallySet(false);
    };

    const handleRateChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        const value = e.target.value;
        setSpringFertilizerRate(value === '' ? null : parseFloat(value));
        setIsRateManuallySet(true);
    };

    const handleAutoCalculateRate = () => {
        setSpringFertilizerRate(calculatedRate);
        setIsRateManuallySet(false);
    };


    const hasBasicDeduction = Boolean(
        basicSupplied &&
        (basicSupplied.N > 0 ||
            basicSupplied.P2O5 > 0 ||
            basicSupplied.K2O > 0 ||
            basicSupplied.CaO > 0 ||
            basicSupplied.MgO > 0)
    );

    const basicDeductionBlock = hasBasicDeduction && basicSupplied ? (
        <div className="mb-5 p-4 border border-slate-200 rounded-xl bg-slate-50/70 space-y-2.5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                <h4 className="text-xs font-bold text-slate-800">{t('basicDeductedFromFertigationHeader', lang)}</h4>
                <span className="text-xs text-slate-500">{t('basicDeductedFromFertigationSub', lang)}</span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 tabular-nums">
                {(['N', 'P2O5', 'K2O', 'CaO', 'MgO'] as const).map((el) => {
                    const remaining = initialNeeds.find(n => n.element === el)?.norm ?? 0;
                    const base = baseFertigationNeeds?.find(n => n.element === el)?.norm ?? remaining;
                    const deducted = basicSupplied[el] || 0;
                    const displayLabel = el === 'P2O5' ? 'P₂O₅' : el === 'K2O' ? 'K₂O' : el;
                    return (
                        <div key={el} className="bg-white border border-slate-200 rounded-lg px-3 py-2">
                            <div className="text-[11px] font-semibold text-slate-500">{displayLabel}</div>
                            <div className="text-sm font-bold text-slate-900 mt-0.5">{remaining}</div>
                            {deducted > 0 && (
                                <div className="text-[11px] text-emerald-700 font-medium">
                                    {base} − {Number(deducted.toFixed(1))}
                                </div>
                            )}
                        </div>
                    );
                })}
            </div>
        </div>
    ) : null;

    const hasCarryover =
        starterRateCalc.carryoverK2O > 0 ||
        starterRateCalc.carryoverCaO > 0 ||
        starterRateCalc.carryoverMgO > 0;
    const activeStarterRateForDisplay = springFertilizer.enabled
        ? (springFertilizerRate ?? calculatedRate ?? 0)
        : 0;
    const starterSuppliedK = Number(
        ((activeStarterRateForDisplay * (parseFloat(springFertilizer.k || '0') || 0)) / 100).toFixed(1)
    );
    const starterSuppliedCa = Number(
        ((activeStarterRateForDisplay * (parseFloat(springFertilizer.ca || '0') || 0)) / 100).toFixed(1)
    );
    const starterSuppliedMg = Number(
        ((activeStarterRateForDisplay * (parseFloat(springFertilizer.mg || '0') || 0)) / 100).toFixed(1)
    );
    const kCarryoverCovered = Math.min(starterSuppliedK, starterRateCalc.carryoverK2O);
    const kCarryoverToFert = Math.max(
        0,
        Number((starterRateCalc.carryoverK2O - starterSuppliedK).toFixed(1))
    );
    const caCarryoverCovered = Math.min(starterSuppliedCa, starterRateCalc.carryoverCaO);
    const caCarryoverToFert = Math.max(
        0,
        Number((starterRateCalc.carryoverCaO - starterSuppliedCa).toFixed(1))
    );
    const mgCarryoverCovered = Math.min(starterSuppliedMg, starterRateCalc.carryoverMgO);
    const mgCarryoverToFert = Math.max(
        0,
        Number((starterRateCalc.carryoverMgO - starterSuppliedMg).toFixed(1))
    );

    const carryoverNoticeBlock = hasCarryover ? (
        <div className="mb-4 p-4 rounded-xl border border-amber-300 bg-amber-50/80 space-y-2.5 text-xs">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="font-bold text-amber-950">
                    {loc === 'uk'
                        ? 'Перенесено з основного внесення (стартове за K₂O → залишок CaO/MgO у фертигацію)'
                        : loc === 'es'
                          ? 'Transferido de aplicación de fondo (arrancador por K₂O → resto CaO/MgO a fertirriego)'
                          : 'Transferred from Basic Application (starter by K₂O → uncovered CaO/MgO to fertigation)'}
                </div>
                <div className="flex flex-wrap items-center gap-1.5 tabular-nums">
                    {starterRateCalc.carryoverK2O > 0 && (
                        <span className="px-2 py-0.5 rounded-md bg-white border border-amber-300 font-bold text-amber-950">
                            K₂O +{starterRateCalc.carryoverK2O} kg/ha {t('activeIngredientShort', lang)}
                        </span>
                    )}
                    {starterRateCalc.carryoverCaO > 0 && (
                        <span className="px-2 py-0.5 rounded-md bg-white border border-amber-300 font-bold text-amber-950">
                            CaO +{starterRateCalc.carryoverCaO} kg/ha {t('activeIngredientShort', lang)}
                        </span>
                    )}
                    {starterRateCalc.carryoverMgO > 0 && (
                        <span className="px-2 py-0.5 rounded-md bg-white border border-amber-300 font-bold text-amber-950">
                            MgO +{starterRateCalc.carryoverMgO} kg/ha {t('activeIngredientShort', lang)}
                        </span>
                    )}
                </div>
            </div>

            {!springFertilizer.enabled ? (
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-1 border-t border-amber-200/80">
                    <p className="text-amber-900">
                        {starterOnly
                            ? loc === 'uk'
                                ? 'Увімкніть стартове добриво, щоб компенсувати перенесений брак (норма розраховується за K₂O).'
                                : loc === 'es'
                                  ? 'Active el fertilizante arrancador para cubrir el déficit (dosis calculada por K₂O).'
                                  : 'Enable starter fertilizer to cover the transferred deficit (rate calculated by K₂O).'
                            : loc === 'uk'
                              ? 'Стартове добриво вимкнено — весь непокритий дефіцит автоматично перенесено на фертигацію (або увімкніть стартове добриво).'
                              : loc === 'es'
                                ? 'Arrancador desactivado: todo el déficit se transfirió automáticamente al fertirriego.'
                                : 'Starter fertilizer is off — all uncovered deficit has been automatically transferred to fertigation.'}
                    </p>
                    {!readOnly && (
                        <button
                            type="button"
                            onClick={() => {
                                setSpringFertilizer(prev => ({
                                    ...prev,
                                    enabled: true,
                                    kCompensation: prev.kCompensation ?? 50,
                                }));
                                setIsRateManuallySet(false);
                            }}
                            className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-semibold transition-colors whitespace-nowrap shrink-0"
                        >
                            {loc === 'uk'
                                ? 'Увімкнути стартове добриво'
                                : loc === 'es'
                                  ? 'Activar arrancador'
                                  : 'Enable Starter Fertilizer'}
                        </button>
                    )}
                </div>
            ) : (
                <div className="space-y-2 pt-1.5 border-t border-amber-200/80 tabular-nums">
                    <div className="flex flex-col gap-1.5">
                        {starterRateCalc.carryoverK2O > 0 && (
                            <div className="flex flex-wrap items-center gap-1.5">
                                <span className="font-semibold text-slate-700">K₂O:</span>
                                {kCarryoverToFert <= 0.4 ? (
                                    <span className="text-emerald-700 font-bold">
                                        ✓ {loc === 'uk' ? 'Покрито стартовим' : loc === 'es' ? 'Cubierto por arrancador' : 'Covered by starter'} ({kCarryoverCovered} / {starterRateCalc.carryoverK2O} kg/ha)
                                    </span>
                                ) : (
                                    <span className="text-amber-900 font-semibold">
                                        {loc === 'uk' ? 'Стартове:' : loc === 'es' ? 'Arrancador:' : 'Starter:'} {kCarryoverCovered} / {starterRateCalc.carryoverK2O} kg/ha
                                        {' → '}
                                        <span className="text-emerald-800 font-bold">
                                            {starterOnly
                                                ? `${loc === 'uk' ? 'непокритий залишок' : 'uncovered'} ${kCarryoverToFert} kg/ha`
                                                : `${loc === 'uk' ? 'перенесено на фертигацію' : loc === 'es' ? 'transferido a fertirriego' : 'transferred to fertigation'}: +${kCarryoverToFert} kg/ha`}
                                        </span>
                                    </span>
                                )}
                            </div>
                        )}
                        {starterRateCalc.carryoverCaO > 0 && (
                            <div className="flex flex-wrap items-center gap-1.5">
                                <span className="font-semibold text-slate-700">CaO:</span>
                                {caCarryoverToFert <= 0.4 ? (
                                    <span className="text-emerald-700 font-bold">
                                        ✓ {loc === 'uk' ? 'Покрито стартовим' : loc === 'es' ? 'Cubierto por arrancador' : 'Covered by starter'} ({caCarryoverCovered} / {starterRateCalc.carryoverCaO} kg/ha)
                                    </span>
                                ) : (
                                    <span className="text-amber-900 font-semibold">
                                        {loc === 'uk' ? 'Стартове:' : loc === 'es' ? 'Arrancador:' : 'Starter:'} {caCarryoverCovered} / {starterRateCalc.carryoverCaO} kg/ha
                                        {' → '}
                                        <span className="text-emerald-800 font-bold">
                                            {starterOnly
                                                ? `${loc === 'uk' ? 'потрібна фертигація CaO' : 'needs CaO fertigation'}: +${caCarryoverToFert} kg/ha`
                                                : `${loc === 'uk' ? 'перенесено на фертигацію' : loc === 'es' ? 'transferido a fertirriego' : 'transferred to fertigation'}: +${caCarryoverToFert} kg/ha`}
                                        </span>
                                    </span>
                                )}
                            </div>
                        )}
                        {starterRateCalc.carryoverMgO > 0 && (
                            <div className="flex flex-wrap items-center gap-1.5">
                                <span className="font-semibold text-slate-700">MgO:</span>
                                {mgCarryoverToFert <= 0.4 ? (
                                    <span className="text-emerald-700 font-bold">
                                        ✓ {loc === 'uk' ? 'Покрито стартовим' : loc === 'es' ? 'Cubierto por arrancador' : 'Covered by starter'} ({mgCarryoverCovered} / {starterRateCalc.carryoverMgO} kg/ha)
                                    </span>
                                ) : (
                                    <span className="text-amber-900 font-semibold">
                                        {loc === 'uk' ? 'Стартове:' : loc === 'es' ? 'Arrancador:' : 'Starter:'} {mgCarryoverCovered} / {starterRateCalc.carryoverMgO} kg/ha
                                        {' → '}
                                        <span className="text-emerald-800 font-bold">
                                            {starterOnly
                                                ? `${loc === 'uk' ? 'потрібна фертигація MgO' : 'needs MgO fertigation'}: +${mgCarryoverToFert} kg/ha`
                                                : `${loc === 'uk' ? 'перенесено на фертигацію' : loc === 'es' ? 'transferido a fertirriego' : 'transferred to fertigation'}: +${mgCarryoverToFert} kg/ha`}
                                        </span>
                                    </span>
                                )}
                            </div>
                        )}
                    </div>

                    {starterRateCalc.missingKInStarter && (
                        <p className="text-amber-900 font-medium">
                            {loc === 'uk'
                                ? 'Обране стартове добриво містить 0% K₂O — оберіть добриво з калієм для розрахунку норми за K₂O або залиште покриття у фертигації.'
                                : loc === 'es'
                                  ? 'El arrancador seleccionado tiene 0% K₂O: elija un fertilizante con potasio para calcular la dosis por K₂O.'
                                  : 'Selected starter fertilizer has 0% K₂O — choose a potassium-containing starter to calculate rate by K₂O.'}
                        </p>
                    )}
                </div>
            )}
        </div>
    ) : null;

    const starterToggleAndEditorBlock = (
        <>
             {carryoverNoticeBlock}
             <div className="mb-5 p-4 border border-emerald-200 rounded-xl bg-emerald-50/50">
                <div className="relative flex items-start">
                    <div className="flex h-6 items-center">
                        <input id="spring-fert-toggle" aria-describedby="spring-fert-description" name="spring-fert-toggle" type="checkbox" checked={springFertilizer.enabled} onChange={handleToggleSpringFertilizer} className="h-4 w-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-600" disabled={readOnly} />
                    </div>
                    <div className="ml-3 text-sm leading-6">
                        <label htmlFor="spring-fert-toggle" className="font-semibold text-slate-900 cursor-pointer">
                            {t('addSpringFertilizer', lang)}
                        </label>
                        <p id="spring-fert-description" className="text-slate-600 text-xs mt-0.5">
                            {t('addSpringFertilizerDesc', lang)}
                        </p>
                    </div>
                </div>
            </div>

            {springFertilizer.enabled && (
                <div className="mb-6 p-4 border border-slate-200 rounded-xl bg-slate-50/70 space-y-4">
                     <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2">
                        <h4 className="text-sm font-bold text-slate-900">{t('springFertilizerHeader', lang)}</h4>
                        {!readOnly && (
                            <div className="flex flex-wrap gap-2">
                                <button type="button" onClick={handleYaraMilaClick} className="bg-white border border-slate-200 text-slate-700 hover:border-emerald-400 hover:text-emerald-700 text-xs font-semibold px-3 py-1.5 rounded-lg transition-colors flex-shrink-0" title="Заповнити поля даними YaraMila CROPCARE 11-11-21">
                                    {t('yaraMilaButton', lang)}
                                </button>
                                <button type="button" onClick={handleRosafertClick} className="bg-white border border-slate-200 text-slate-700 hover:border-emerald-400 hover:text-emerald-700 text-xs font-semibold px-3 py-1.5 rounded-lg transition-colors flex-shrink-0" title="Заповнити поля даними ROSAFERT 12-12-17">
                                    {t('rosafertButton', lang)}
                                </button>
                                <button type="button" onClick={handleDiammophoskaClick} className="bg-white border border-slate-200 text-slate-700 hover:border-emerald-400 hover:text-emerald-700 text-xs font-semibold px-3 py-1.5 rounded-lg transition-colors flex-shrink-0" title="Заповнити поля даними Діамофоска 9-25-25">
                                    {t('diammophoskaButton', lang)}
                                </button>
                            </div>
                        )}
                     </div>
                     {!readOnly && (
                         <div>
                             <label htmlFor="starter-db-select" className="block text-xs font-medium text-slate-600 mb-1">
                                 {t('selectFromDb', lang)}
                             </label>
                             <div className="flex flex-col sm:flex-row gap-2 sm:items-center">
                                 <select
                                     id="starter-db-select"
                                     value={springFertilizer.catalogId || ''}
                                     onChange={handleSelectStarterFromDb}
                                     className="w-full sm:max-w-lg px-3 py-2 bg-white border border-slate-300 rounded-lg text-sm font-medium text-slate-800 focus:outline-none focus:border-emerald-600"
                                 >
                                     <option value="">{t('selectFromDbPlaceholder', lang)}</option>
                                     {starterDbOptions.map(item => (
                                         <option key={item.id} value={item.id}>
                                             {formatCatalogShort(item)}
                                         </option>
                                     ))}
                                 </select>
                                 <button
                                     type="button"
                                     onClick={() => setIsAddStarterModalOpen(true)}
                                     className="px-3.5 py-2 text-xs font-semibold text-emerald-700 bg-white hover:bg-emerald-50 border border-emerald-300 rounded-lg transition-colors whitespace-nowrap shrink-0"
                                 >
                                     {loc === 'uk'
                                         ? '+ Додати нове добриво в базу'
                                         : loc === 'es'
                                           ? '+ Nuevo fertilizante al catálogo'
                                           : '+ Add New Fertilizer to DB'}
                                 </button>
                             </div>
                         </div>
                     )}

                     <div className={`grid grid-cols-2 sm:grid-cols-3 ${starterOnly ? 'lg:grid-cols-5' : 'lg:grid-cols-6'} gap-3`}>
                         <NutrientInput label={t('nitrogenAnalysisLabel', lang)} name="n" value={springFertilizer.n} onChange={handleFertilizerChange} disabled={readOnly} />
                         <NutrientInput label={t('phosphorusLabel', lang)} name="p" value={springFertilizer.p} onChange={handleFertilizerChange} disabled={readOnly} />
                         <NutrientInput label={t('potassiumLabel', lang)} name="k" value={springFertilizer.k} onChange={handleFertilizerChange} disabled={readOnly} />
                         <NutrientInput label={t('calciumLabel', lang)} name="ca" value={springFertilizer.ca} onChange={handleFertilizerChange} disabled={readOnly} />
                         <NutrientInput label={t('magnesiumLabel', lang)} name="mg" value={springFertilizer.mg} onChange={handleFertilizerChange} disabled={readOnly} />
                         {!starterOnly && (
                             <div className="relative group">
                                <label htmlFor="kCompensation" className="block text-xs font-semibold text-slate-700 text-center flex items-center justify-center gap-1">
                                    {t('kCompensationLabel', lang)}
                                    <Tooltip text={t('kCompensationTooltip', lang)}><InfoIcon className="h-3.5 w-3.5" /></Tooltip>
                                </label>
                                <div className="mt-1 relative">
                                    <input
                                        type="number"
                                        name="kCompensation"
                                        id="kCompensation"
                                        value={springFertilizer.kCompensation ?? 50}
                                        onChange={handleFertilizerChange}
                                        className="w-full pl-3 pr-8 py-2 border border-emerald-300 bg-emerald-50/40 rounded-lg text-center text-sm font-semibold tabular-nums text-emerald-800 focus:outline-none focus:border-emerald-600 disabled:bg-slate-100"
                                        placeholder="50"
                                        min="0"
                                        max="100"
                                        step="1"
                                        disabled={readOnly}
                                    />
                                    <div className="absolute inset-y-0 right-0 pr-3 flex items-center pointer-events-none">
                                        <span className="text-emerald-600 text-xs">%</span>
                                    </div>
                                </div>
                            </div>
                         )}
                     </div>
                     {!readOnly && hasCustomStarterComposition && (
                         <div className="p-3.5 rounded-xl border border-amber-300 bg-amber-50/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                             <div className="text-xs text-amber-950 space-y-0.5">
                                 <div className="font-bold">
                                     {loc === 'uk'
                                         ? 'Нове стартове добриво ще не внесено в базу'
                                         : loc === 'es'
                                           ? 'El nuevo fertilizante arrancador aún no está en el catálogo'
                                           : 'New starter fertilizer is not saved in the database yet'}
                                 </div>
                                 <div className="text-amber-800">
                                     {loc === 'uk'
                                         ? 'Обовʼязково вкажіть назву, фірму-виробника та інші характеристики для внесення в базу добрив.'
                                         : loc === 'es'
                                           ? 'Debe ingresar nombre, fabricante y características para guardarlo en el catálogo.'
                                           : 'Please enter name, manufacturer, and full characteristics to save it to the database.'}
                                 </div>
                             </div>
                             <button
                                 type="button"
                                 onClick={() => setIsAddStarterModalOpen(true)}
                                 className="px-4 py-2 text-xs font-semibold text-white bg-amber-600 hover:bg-amber-700 rounded-lg transition-colors whitespace-nowrap shrink-0"
                             >
                                 {loc === 'uk'
                                     ? 'Внести характеристики в базу'
                                     : loc === 'es'
                                       ? 'Completar datos'
                                       : 'Enter Characteristics'}
                             </button>
                         </div>
                     )}
                     <AddCatalogFertilizerModal
                         isOpen={isAddStarterModalOpen}
                         onClose={() => setIsAddStarterModalOpen(false)}
                         onSaved={handleNewStarterSavedToCatalog}
                         role="starter"
                         initialName={springFertilizer.name || ''}
                         initialComposition={{
                             n: parseFloat(springFertilizer.n || '0') || 0,
                             p2o5: parseFloat(springFertilizer.p || '0') || 0,
                             k2o: parseFloat(springFertilizer.k || '0') || 0,
                             cao: parseFloat(springFertilizer.ca || '0') || 0,
                             mgo: parseFloat(springFertilizer.mg || '0') || 0,
                             s: 0,
                         }}
                         lang={lang}
                     />
                     <div className="pt-1">
                         <div className="bg-emerald-50/70 border border-emerald-200 p-3 rounded-xl">
                            <div className="flex flex-col sm:flex-row justify-between sm:items-center gap-2">
                                 <label htmlFor="manual-rate" className="text-sm font-semibold text-slate-800 flex items-center gap-1.5">
                                     {t('applicationRate', lang)}
                                     <Tooltip text={t('springFertilizerRateTooltip', lang, { percent: springFertilizer.kCompensation || 50 })}><InfoIcon className="h-4 w-4" /></Tooltip>
                                 </label>
                                 <div className="flex items-center gap-2">
                                     {!readOnly && (
                                         <button 
                                             type="button" 
                                             onClick={handleAutoCalculateRate} 
                                             className="bg-white border border-emerald-300 text-emerald-700 text-xs font-semibold px-3 py-1.5 rounded-lg hover:bg-emerald-100 transition-colors"
                                             title={t('autoCalculateTooltip', lang)}
                                         >
                                             {t('autoCalculateButton', lang)}
                                         </button>
                                     )}
                                     <div className="relative">
                                         <input
                                            type="number"
                                            id="manual-rate"
                                            value={springFertilizerRate ?? ''}
                                            onChange={handleRateChange}
                                            disabled={readOnly}
                                            className="w-32 text-right font-bold text-base tabular-nums text-emerald-800 bg-white border border-emerald-300 rounded-lg py-1.5 pl-3 pr-14 focus:outline-none focus:border-emerald-600 disabled:bg-slate-100 disabled:text-slate-500"
                                            placeholder={calculatedRate?.toString() || '0'}
                                            min="0"
                                            step="1"
                                         />
                                         <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-slate-500 pointer-events-none">kg/ha</span>
                                     </div>
                                 </div>
                            </div>
                             {(springFertilizerRate ?? 0) > 0 && <p className="text-sm text-slate-600 mt-2 text-right font-medium tabular-nums">{t('totalForArea', lang)} <span className="font-bold text-emerald-700">{(springFertilizerRate! * area).toFixed(1)} kg</span></p>}
                             {springFertilizer.enabled && (parseFloat(springFertilizer.k || '0') <= 0) && (
                                 <p className="text-xs text-amber-700 mt-1.5">{t('starterNoKHint', lang)}</p>
                             )}
                         </div>
                     </div>
                </div>
            )}
        </>
    );

    if (starterOnly) {
        return (
            <div>
                <h3 className="text-lg font-bold mb-4 text-slate-900 border-b border-slate-200 pb-2">
                    {loc === 'uk'
                        ? 'Стартове добриво (компенсація перенесеного браку)'
                        : loc === 'es'
                          ? 'Fertilizante arrancador (compensación del déficit)'
                          : 'Starter Fertilizer (Transferred Deficit Compensation)'}
                </h3>
                {starterToggleAndEditorBlock}
            </div>
        );
    }

    if (isNonIrrigated) {
        const nPlan = calculateNonIrrigatedNitrogenPlan(nitrogenFertilizer);
        const nFertLabel = nitrogenFertilizer === 'urea' ? t('urea', lang) : t('ammoniumNitrate', lang);
        const activeStarterRate = springFertilizer.enabled ? (springFertilizerRate ?? calculatedRate ?? 0) : 0;
        const starterNSupplied = activeStarterRate > 0
            ? Number(((activeStarterRate * (parseFloat(springFertilizer.n || '0') || 0)) / 100).toFixed(1))
            : 0;

        return (
            <div className="space-y-6">
                <div className="border-b border-slate-200 pb-2">
                    <h3 className="text-lg font-bold text-slate-900">{t('nonIrrigatedHeader', lang)}</h3>
                </div>

                {starterToggleAndEditorBlock}

                <div className="p-4 md:p-5 border border-slate-200 rounded-xl bg-slate-50/70 space-y-4">
                    <div>
                        <h4 className="text-sm font-bold text-slate-900">{t('nonIrrigatedTopdressingHeader', lang)}</h4>
                        <p className="text-xs text-slate-600 mt-0.5">{t('nonIrrigatedTopdressingDesc', lang)}</p>
                    </div>

                    <div className="max-w-md">
                        <label htmlFor="nitrogen-fertilizer-rainfed" className="block text-xs font-medium text-slate-600">
                            {t('nitrogenFertilizerLabel', lang)}
                        </label>
                        <select
                            id="nitrogen-fertilizer-rainfed"
                            value={nitrogenFertilizer}
                            onChange={(e) => setNitrogenFertilizer(e.target.value)}
                            className="mt-1.5 block w-full px-3 py-2 bg-white text-sm font-medium border border-slate-300 focus:outline-none focus:border-emerald-600 rounded-lg disabled:bg-slate-100"
                            disabled={readOnly}
                        >
                            <option value="ammonium-nitrate">{t('ammoniumNitrate', lang)} (34% N)</option>
                            <option value="urea">{t('urea', lang)} (46% N)</option>
                        </select>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 tabular-nums">
                        <div className="bg-white p-4 rounded-xl border border-slate-200">
                            <p className="text-xs text-slate-500">{t('nonIrrigatedActiveNormLabel', lang)}</p>
                            <p className="text-xl font-bold text-slate-900 mt-1">
                                {nPlan.activeNitrogenKgPerHa} <span className="text-xs font-medium text-slate-500">kg/ha</span>
                            </p>
                            <p className="text-xs font-semibold text-emerald-700 mt-0.5">
                                {t('totalLabel', lang)} {(nPlan.activeNitrogenKgPerHa * area).toFixed(1)} kg
                            </p>
                        </div>

                        <div className="bg-white p-4 rounded-xl border border-emerald-200">
                            <p className="text-xs text-slate-500">
                                {t('nonIrrigatedPhysicalRateLabel', lang)} · {nFertLabel} ({nPlan.contentPct}%)
                            </p>
                            <p className="text-xl font-bold text-emerald-800 mt-1">
                                {nPlan.physicalRateKgPerHa.toFixed(1)} <span className="text-xs font-medium text-slate-500">kg/ha</span>
                            </p>
                            <p className="text-xs font-semibold text-emerald-700 mt-0.5">
                                {t('totalLabel', lang)} {(nPlan.physicalRateKgPerHa * area).toFixed(1)} kg
                            </p>
                        </div>

                        {starterNSupplied > 0 && (
                            <div className="bg-white p-4 rounded-xl border border-slate-200">
                                <p className="text-xs text-slate-500">{t('nonIrrigatedStarterPlusNTotal', lang)}</p>
                                <p className="text-xl font-bold text-slate-900 mt-1">
                                    {(starterNSupplied + nPlan.activeNitrogenKgPerHa).toFixed(1)}{' '}
                                    <span className="text-xs font-medium text-slate-500">kg/ha</span>
                                </p>
                                <p className="text-xs text-slate-500 mt-0.5">
                                    {starterNSupplied} + {nPlan.activeNitrogenKgPerHa} kg/ha N
                                </p>
                            </div>
                        )}
                    </div>
                </div>
            </div>
        );
    }

    if (!cultureKey || !getEffectiveSchedule(cultureKey)) {
        return (
            <div>
                <h3 className="text-lg font-bold mb-4 text-slate-900 border-b border-slate-200 pb-2">{t('fertigationProgramHeader', lang)}</h3>
                <div className="bg-amber-50 border border-amber-200 text-amber-900 rounded-xl p-4" role="alert">
                    <p className="font-bold text-sm">{t('noScheduleWarningTitle', lang)}</p>
                    <p className="text-sm mt-0.5">{t('noScheduleWarningText', lang, { culture: culture })}</p>
                </div>
            </div>
        );
    }

    if (initialNeeds.every(need => need.norm === 0) && !hasCarryover) {
         return (
            <div>
                <h3 className="text-lg font-bold mb-4 text-slate-900 border-b border-slate-200 pb-2">{t('fertigationProgramHeader', lang)}</h3>
                {basicDeductionBlock}
                {springFertilizer.enabled && starterToggleAndEditorBlock}
                <p className="text-sm text-slate-600">{t('fertigationNotNeeded', lang)}</p>
            </div>
        );
    }

    const nitrogenFertilizerName = nitrogenFertilizer === 'ammonium-nitrate' ? t('ammoniumNitrate', lang) : t('urea', lang);
    const potassiumFertilizerName = potassiumFertilizer === 'potassium-nitrate' ? t('potassiumNitrate', lang) : t('potassiumSulfate', lang);
    const chartLabels = [nitrogenFertilizerName, 'Ортофосфорна к-та', potassiumFertilizerName, 'Нітрат кальцію', 'Сульфат магнію'];
    if (lang === 'en') {
        chartLabels[1] = 'Orthophosphoric acid';
        chartLabels[2] = potassiumFertilizerName;
        chartLabels[3] = 'Calcium nitrate';
        chartLabels[4] = 'Magnesium sulfate';
    }

    const rateTooltipText = t('springFertilizerRateTooltip', lang, { percent: springFertilizer.kCompensation || 50 });

    return (
        <div>
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-4 border-b border-slate-200 pb-2">
                <h3 className="text-lg font-bold text-slate-900">{t('fertigationProgramHeader', lang)}</h3>
                <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="text-slate-600 tabular-nums">
                        {t('settingsActiveRatioLabel', lang)}: <strong className="text-slate-900">1 : {cultureParams.calciumFactor} : {cultureParams.magnesiumFactor}</strong>
                    </span>
                    {!readOnly && onOpenSettings && (
                        <button
                            type="button"
                            onClick={onOpenSettings}
                            className="text-emerald-700 hover:text-emerald-800 font-semibold underline underline-offset-2"
                        >
                            {t('settingsConfigureLink', lang)}
                        </button>
                    )}
                </div>
            </div>
            
            {basicDeductionBlock}

            {starterToggleAndEditorBlock}

            <div className="mb-6 p-4 border border-slate-200 rounded-xl bg-slate-50/70 space-y-3">
                <h4 className="text-sm font-bold text-slate-900">{t('fertigationFertilizersChoiceHeader', lang)}</h4>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div>
                        <label htmlFor="nitrogen-fertilizer" className="block text-xs font-medium text-slate-600">{t('nitrogenFertilizerLabel', lang)}</label>
                        <select id="nitrogen-fertilizer" value={nitrogenFertilizer} onChange={(e) => setNitrogenFertilizer(e.target.value)} className="mt-1.5 block w-full px-3 py-2 bg-white text-sm border border-slate-300 focus:outline-none focus:border-emerald-600 rounded-lg disabled:bg-slate-100" disabled={readOnly}>
                            <option value="ammonium-nitrate">{t('ammoniumNitrate', lang)}</option>
                            <option value="urea">{t('urea', lang)}</option>
                        </select>
                    </div>
                    <div>
                        <label htmlFor="potassium-fertilizer" className="block text-xs font-medium text-slate-600">{t('potassiumFertilizerLabel', lang)}</label>
                        <select
                            id="potassium-fertilizer"
                            value={potassiumFertilizer}
                            onChange={(e) => setPotassiumFertilizer?.(e.target.value)}
                            className="mt-1.5 block w-full px-3 py-2 bg-white text-sm border border-slate-300 focus:outline-none focus:border-emerald-600 rounded-lg disabled:bg-slate-100"
                            disabled={readOnly || !setPotassiumFertilizer}
                        >
                            <option value="potassium-sulfate">{t('potassiumSulfate', lang)} (52% K₂O)</option>
                            <option value="potassium-nitrate">{t('potassiumNitrate', lang)} (46% K₂O · 13.5% N)</option>
                        </select>
                    </div>
                </div>
                {potassiumFertilizer === 'potassium-nitrate' && (
                    <p className="text-xs text-emerald-700 font-medium">{t('potassiumNitrateNote', lang)}</p>
                )}
            </div>

            <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center mb-4 gap-3">
                 <h4 className="text-base font-bold text-slate-900">{t('weeklyPlanHeader', lang)}</h4>
                 <button type="button" onClick={() => setIsCompatibilityModalOpen(true)} className="flex-shrink-0 inline-flex items-center gap-2 bg-white text-emerald-700 border border-emerald-200 font-semibold py-2 px-3.5 rounded-lg hover:bg-emerald-50 transition-colors text-xs whitespace-nowrap">
                     <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M19.428 15.428a2 2 0 00-1.022-.547l-2.387-.477a6 6 0 00-3.86.517l-.318.158a6 6 0 01-3.86.517L6.05 15.21a2 2 0 00-1.806.547M8 4h8l-1 1v5.172a2 2 0 00.586 1.414l5 5c1.26 1.26.367 3.414-1.415 3.414H4.828c-1.782 0-2.674-2.154-1.414-3.414l5-5A2 2 0 009 10.172V5L8 4z" /></svg>
                     <span>{t('compatibilityTableButton', lang)}</span>
                 </button>
            </div>


            {weeklyPlan && weeklyPlan.length > 0 ? (
                <FertigationChart data={weeklyPlan} labels={chartLabels} fieldArea={area} lang={lang} sowingDate={formData.sowingDate} />
            ) : (
                <div className="text-center py-8 bg-slate-50 rounded-xl border border-slate-200">
                    <p className="text-slate-600 text-sm">Немає даних для побудови графіка.</p>
                </div>
            )}

            <div className="mt-6">
                 <h4 className="text-sm font-bold mb-3 text-slate-900">{t('totalForSeasonHeader', lang)}</h4>
                 <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-3 tabular-nums">
                     {[
                         { label: chartLabels[0], value: totals.nitrogen },
                         { label: chartLabels[1], value: totals.phosphorus },
                         { label: chartLabels[2], value: totals.potassium },
                         { label: chartLabels[3], value: totals.calcium },
                         { label: chartLabels[4], value: totals.magnesium },
                     ].map(item => (
                        <div key={item.label} className="bg-slate-50/70 p-3.5 rounded-xl border border-slate-200">
                            <p className="text-xs text-slate-500 truncate" title={item.label}>{item.label}</p>
                            <p className="text-xl font-bold text-slate-900 mt-1">{item.value.toFixed(1)} <span className="text-xs font-medium text-slate-500">kg/ha</span></p>
                            <p className="text-xs font-semibold text-emerald-700 mt-0.5">{t('totalLabel', lang)} {(item.value * area).toFixed(1)} kg</p>
                        </div>
                     ))}
                 </div>
            </div>
            <CompatibilityModal isOpen={isCompatibilityModalOpen} onClose={() => setIsCompatibilityModalOpen(false)} nitrogenFertilizerName={nitrogenFertilizerName} potassiumFertilizerName={potassiumFertilizerName} lang={lang} />
        </div>
    );
};
