
import React, { useMemo, useEffect, useState } from 'react';
import type { FormData, NutrientNeeds, BasicFertilizerSelections, ComplexFertilizer, FertilizerCatalogItem } from '../types';
import { SIMPLE_FERTILIZERS, AMENDMENTS, AMENDMENT_EFFECTS } from '../constants';
import { loadCatalogFromStorage } from '../data/fertilizerDatabases';
import { CATALOG_UPDATED_EVENT } from '../utils/catalogStorage';
import { CLOUD_SYNC_EVENT } from '../utils/cloudSync';
import { AddCatalogFertilizerModal } from './AddCatalogFertilizerModal';
import { Tooltip } from './Tooltip';
import { InfoIcon } from './InfoIcon';
import { calculateBasicComplexAutoRate } from '../utils/fertigationCalculator';
import { Language, t } from '../i18n';

interface BasicApplicationCalculatorProps {
    needs: NutrientNeeds[];
    formData: Partial<FormData>;
    selections: BasicFertilizerSelections;
    onSelectionsChange: (selections: BasicFertilizerSelections) => void;
    amendment: string;
    onAmendmentChange: (amendment: string) => void;
    complexFertilizer: ComplexFertilizer;
    onComplexFertilizerChange: (fertilizer: ComplexFertilizer) => void;
    onCarryoverToStarter?: (element: 'K2O' | 'CaO' | 'MgO', deficitKgPerHa: number) => void;
    readOnly?: boolean;
    lang: Language;
}

const DEFAULT_FERTILIZERS: Record<string, string> = {
    'P2O5': '19', // Суперфосфат
    'K2O': '60',  // Калій хлористий
    'CaO': '35',  // Сульфат кальцію (гіпс)
    'MgO': '16',  // Сульфат магнію
};

const ComplexFertilizerInput: React.FC<{ label: string, name: keyof Omit<ComplexFertilizer, 'rate' | 'enabled'>, value: string, onChange: (e: React.ChangeEvent<HTMLInputElement>) => void, disabled?: boolean }> = ({ label, name, value, onChange, disabled }) => (
    <div>
        <label htmlFor={`complex-${name}`} className="block text-xs font-semibold text-slate-700 text-center" dangerouslySetInnerHTML={{ __html: label }} />
        <div className="mt-1 relative">
            <input
                type="number"
                name={name}
                id={`complex-${name}`}
                value={value}
                onChange={onChange}
                className="w-full pl-2 pr-6 py-1.5 bg-white border border-slate-300 rounded-lg text-center text-sm font-semibold tabular-nums focus:outline-none focus:border-emerald-600 disabled:bg-slate-100"
                placeholder="0"
                min="0"
                max="100"
                step="0.1"
                disabled={disabled}
                aria-label={`Відсоток ${label}`}
            />
            <div className="absolute inset-y-0 right-0 pr-2 flex items-center pointer-events-none">
                <span className="text-slate-500 text-xs">%</span>
            </div>
        </div>
    </div>
);


export const BasicApplicationCalculator: React.FC<BasicApplicationCalculatorProps> = ({
    needs,
    formData,
    selections,
    onSelectionsChange,
    amendment,
    onAmendmentChange,
    complexFertilizer,
    onComplexFertilizerChange,
    onCarryoverToStarter,
    readOnly = false,
    lang
}) => {
    const loc = lang === 'uk' ? 'uk' : lang === 'es' ? 'es' : 'en';
    const [catalog, setCatalog] = useState<FertilizerCatalogItem[]>(() => loadCatalogFromStorage());
    const [isAddModalOpen, setIsAddModalOpen] = useState(false);

    useEffect(() => {
        const reloadCatalog = () => setCatalog(loadCatalogFromStorage());
        window.addEventListener(CATALOG_UPDATED_EVENT, reloadCatalog);
        window.addEventListener(CLOUD_SYNC_EVENT, reloadCatalog);
        return () => {
            window.removeEventListener(CATALOG_UPDATED_EVENT, reloadCatalog);
            window.removeEventListener(CLOUD_SYNC_EVENT, reloadCatalog);
        };
    }, []);

    const basicDbOptions = useMemo(() => {
        return catalog
            .filter(item => {
                if (item.category === 'amendment') return false;
                const { n, p2o5, k2o, cao, mgo } = item.composition;
                return n > 0 || p2o5 > 0 || k2o > 0 || cao > 0 || mgo > 0;
            })
            .sort((a, b) => {
                const aBasic = a.applicationMethod !== 'fertigation' ? 0 : 1;
                const bBasic = b.applicationMethod !== 'fertigation' ? 0 : 1;
                if (aBasic !== bBasic) return aBasic - bBasic;
                const aComplex = a.category === 'complex' ? 0 : 1;
                const bComplex = b.category === 'complex' ? 0 : 1;
                if (aComplex !== bComplex) return aComplex - bComplex;
                return a.name.localeCompare(b.name);
            });
    }, [catalog]);

    const getCatalogElementPct = (item: FertilizerCatalogItem, element: string): number => {
        if (element === 'P2O5') return item.composition.p2o5;
        if (element === 'K2O') return item.composition.k2o;
        if (element === 'CaO') return item.composition.cao;
        if (element === 'MgO') return item.composition.mgo;
        return 0;
    };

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

    useEffect(() => {
        if (!readOnly) {
            const initialSelections: BasicFertilizerSelections = {};
            needs.forEach(need => {
                if (
                    need.norm > 0 &&
                    DEFAULT_FERTILIZERS[need.element] &&
                    !Object.prototype.hasOwnProperty.call(selections, need.element)
                ) {
                    initialSelections[need.element] = {
                        selectedFertilizer: DEFAULT_FERTILIZERS[need.element],
                    };
                }
            });
            if (Object.keys(initialSelections).length > 0) {
                onSelectionsChange({ ...selections, ...initialSelections });
            }
        }
    }, [needs, readOnly]);

    const fieldArea = parseFloat(formData.fieldArea || '1') || 1;
    const ph = formData.ph;
    const needsAmendment = ph && parseFloat(ph) <= 6.8;

    const displayNeeds = useMemo<NutrientNeeds[]>(() => {
        if (!amendment || !needsAmendment || !formData.ph) {
            return needs.map(need => need.element === 'Меліорант' ? { ...need, norm: 0 } : need);
        }
        const amendmentEffects = AMENDMENT_EFFECTS[amendment as keyof typeof AMENDMENT_EFFECTS];
        const numericPh = parseFloat(formData.ph);
        const initialCaNeed = needs.find(n => n.element === 'CaO')?.norm ?? 0;
        const initialMgNeed = needs.find(n => n.element === 'MgO')?.norm ?? 0;
        const amendmentRateTons = Math.round((7 - numericPh) * 5);
        const amendmentRateKg = amendmentRateTons * 1000;
        const calciumFromAmendment = amendmentEffects.calcium * amendmentRateTons;
        const magnesiumFromAmendment = amendmentEffects.magnesium * amendmentRateTons;
        const newCalciumRate = Math.round(Math.max(0, initialCaNeed - calciumFromAmendment));
        const newMagnesiumRate = Math.round(Math.max(0, initialMgNeed - magnesiumFromAmendment));
        return needs.map(need => {
            if (need.element === 'Меліорант') return { ...need, norm: amendmentRateKg };
            if (need.element === 'CaO') return { ...need, norm: newCalciumRate };
            if (need.element === 'MgO') return { ...need, norm: newMagnesiumRate };
            return need;
        });
    }, [needs, amendment, needsAmendment, formData.ph]);

    // Check if there are any nutrient needs (except amendment) to decide whether to show complex fertilizer option
    const hasNutrientNeeds = useMemo(() => {
        return needs.some(n => n.element !== 'Меліорант' && n.norm > 0);
    }, [needs]);
    
    const autoComplexRate = useMemo(() => {
        const computed = calculateBasicComplexAutoRate(complexFertilizer, displayNeeds);
        return computed > 0 ? computed.toString() : '';
    }, [complexFertilizer, displayNeeds]);

    const complexKDeficitBasis = useMemo(() => {
        const kNeed = displayNeeds.find(n => n.element === 'K2O')?.norm ?? 0;
        const kPct = parseFloat(complexFertilizer.k2o || '0') || 0;
        return complexFertilizer.enabled && kNeed > 0 && kPct > 0 ? kNeed : 0;
    }, [complexFertilizer.enabled, complexFertilizer.k2o, displayNeeds]);
    
    useEffect(() => {
        if (!complexFertilizer.enabled || complexFertilizer.isManualRate) return;
        if (autoComplexRate !== complexFertilizer.rate) {
            onComplexFertilizerChange({ ...complexFertilizer, rate: autoComplexRate });
        }
    }, [complexFertilizer.enabled, complexFertilizer.isManualRate, autoComplexRate, complexFertilizer.rate]);

    const handleToggleComplexFertilizer = (e: React.ChangeEvent<HTMLInputElement>) => {
        const isEnabled = e.target.checked;
        if (isEnabled) {
            onComplexFertilizerChange({ ...complexFertilizer, enabled: true, isManualRate: false });
        } else {
            onComplexFertilizerChange({ n: '', p2o5: '', k2o: '', cao: '', mg: '', rate: '', enabled: false, catalogId: undefined, name: undefined, isManualRate: false });
        }
    };

    const handleComplexFertilizerInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        const { name, value } = e.target;
        onComplexFertilizerChange({ ...complexFertilizer, [name]: value, catalogId: undefined, name: undefined });
    };

    const handleComplexRateChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        onComplexFertilizerChange({
            ...complexFertilizer,
            rate: e.target.value,
            isManualRate: true,
        });
    };

    const handleAutoCalculateComplexRate = () => {
        onComplexFertilizerChange({
            ...complexFertilizer,
            rate: autoComplexRate,
            isManualRate: false,
        });
    };

    const handleSelectComplexFromDb = (e: React.ChangeEvent<HTMLSelectElement>) => {
        const catalogId = e.target.value;
        if (!catalogId) {
            onComplexFertilizerChange({ ...complexFertilizer, catalogId: undefined, name: undefined, isManualRate: false });
            return;
        }
        const item = catalog.find(c => c.id === catalogId);
        if (!item) return;
        onComplexFertilizerChange({
            ...complexFertilizer,
            n: item.composition.n ? String(item.composition.n) : '',
            p2o5: item.composition.p2o5 ? String(item.composition.p2o5) : '',
            k2o: item.composition.k2o ? String(item.composition.k2o) : '',
            cao: item.composition.cao ? String(item.composition.cao) : '',
            mg: item.composition.mgo ? String(item.composition.mgo) : '',
            enabled: true,
            catalogId: item.id,
            name: item.name,
            isManualRate: false,
        });
    };

    const handleNewBasicSavedToCatalog = (item: FertilizerCatalogItem) => {
        setCatalog(loadCatalogFromStorage());
        setIsAddModalOpen(false);
        onComplexFertilizerChange({
            ...complexFertilizer,
            n: item.composition.n ? String(item.composition.n) : '',
            p2o5: item.composition.p2o5 ? String(item.composition.p2o5) : '',
            k2o: item.composition.k2o ? String(item.composition.k2o) : '',
            cao: item.composition.cao ? String(item.composition.cao) : '',
            mg: item.composition.mgo ? String(item.composition.mgo) : '',
            enabled: true,
            catalogId: item.id,
            name: item.name,
            isManualRate: complexFertilizer.isManualRate,
        });
    };

    const hasCustomBasicComposition =
        complexFertilizer.enabled &&
        !complexFertilizer.catalogId &&
        (parseFloat(complexFertilizer.n || '0') > 0 ||
            parseFloat(complexFertilizer.p2o5 || '0') > 0 ||
            parseFloat(complexFertilizer.k2o || '0') > 0 ||
            parseFloat(complexFertilizer.cao || '0') > 0 ||
            parseFloat(complexFertilizer.mg || '0') > 0);

    const handleNitroammophoskaClick = () => {
        const cat = catalog.find(c => c.id === 'nitroammophoska-16');
        onComplexFertilizerChange({
            ...complexFertilizer,
            n: '16', p2o5: '16', k2o: '16', cao: '', mg: '',
            enabled: true,
            catalogId: 'nitroammophoska-16',
            name: cat?.name,
            isManualRate: false,
        });
    };

    const handleChickenManureClick = () => {
        const cat = catalog.find(c => c.id === 'chicken-manure');
        onComplexFertilizerChange({
            ...complexFertilizer,
            n: '2', p2o5: '2', k2o: '1', cao: '2.4', mg: '0.2',
            enabled: true,
            catalogId: 'chicken-manure',
            name: cat?.name,
            isManualRate: false,
        });
    };

    const handleDiammophoskaClick = () => {
        const cat = catalog.find(c => c.id === 'diammophoska-9');
        onComplexFertilizerChange({
            ...complexFertilizer,
            n: '9', p2o5: '25', k2o: '25', cao: '', mg: '',
            enabled: true,
            catalogId: 'diammophoska-9',
            name: cat?.name,
            isManualRate: false,
        });
    };

    const finalNeeds = useMemo(() => {
        const rate = parseFloat(complexFertilizer.rate);
        if (!complexFertilizer.enabled || !rate || isNaN(rate) || rate <= 0) return displayNeeds;
        const supplied = {
            'P2O5': rate * (parseFloat(complexFertilizer.p2o5 || '0') / 100),
            'K2O': rate * (parseFloat(complexFertilizer.k2o || '0') / 100),
            'CaO': rate * (parseFloat(complexFertilizer.cao || '0') / 100),
            'MgO': rate * (parseFloat(complexFertilizer.mg || '0') / 100),
        };
        return displayNeeds.map(need => {
            if (need.element === 'Меліорант') return need;
            const suppliedAmount = supplied[need.element as keyof typeof supplied] || 0;
            return { ...need, norm: Math.round(Math.max(0, need.norm - suppliedAmount)) };
        });
    }, [displayNeeds, complexFertilizer]);

    const handleAmendmentChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
        onAmendmentChange(e.target.value);
    };

    const handleFertilizerChange = (element: string, rawValue: string) => {
        const isCarryoverEl = element === 'K2O' || element === 'CaO' || element === 'MgO';
        if (rawValue === '') {
            onSelectionsChange({
                ...selections,
                [element]: {
                    selectedFertilizer: '',
                    skipBasic: isCarryoverEl,
                },
            });
            if (isCarryoverEl) {
                const needNorm = finalNeeds.find(n => n.element === element)?.norm ?? 0;
                if (needNorm > 0) {
                    onCarryoverToStarter?.(element, needNorm);
                }
            }
            return;
        }
        if (rawValue.startsWith('db::')) {
            const catId = rawValue.slice(4);
            const item = catalog.find(c => c.id === catId);
            if (item) {
                const pct = getCatalogElementPct(item, element);
                onSelectionsChange({
                    ...selections,
                    [element]: {
                        selectedFertilizer: pct > 0 ? String(pct) : '',
                        catalogId: item.id,
                        fertilizerName: item.name,
                        skipBasic: false,
                    },
                });
                return;
            }
        }
        onSelectionsChange({
            ...selections,
            [element]: { selectedFertilizer: rawValue, skipBasic: false },
        });
    };

    const handleToggleSkipCarryover = (element: 'K2O' | 'CaO' | 'MgO', needNorm: number, currentlySkipped: boolean) => {
        if (currentlySkipped) {
            onSelectionsChange({
                ...selections,
                [element]: {
                    selectedFertilizer: DEFAULT_FERTILIZERS[element] || '',
                    skipBasic: false,
                },
            });
        } else {
            onSelectionsChange({
                ...selections,
                [element]: {
                    selectedFertilizer: '',
                    skipBasic: true,
                },
            });
            if (needNorm > 0) {
                onCarryoverToStarter?.(element, needNorm);
            }
        }
    };
    
    const getCalculatedNorm = (element: string, nutrientNorm: number) => {
        const selection = selections[element];
        if (!selection || selection.skipBasic || !selection.selectedFertilizer) return 0;
        const percentage = parseFloat(selection.selectedFertilizer);
        if (isNaN(percentage) || percentage === 0 || nutrientNorm === 0) return 0;
        return Math.round((nutrientNorm / percentage) * 100);
    };

    const handleSimpleRateChange = (element: string, rawValue: string) => {
        const existing = selections[element] || { selectedFertilizer: '' };
        const nextManual = rawValue === '' ? null : Math.max(0, parseFloat(rawValue) || 0);
        onSelectionsChange({
            ...selections,
            [element]: {
                ...existing,
                manualRate: nextManual,
                skipBasic: false,
            },
        });
        if ((element === 'K2O' || element === 'CaO' || element === 'MgO') && nextManual === 0) {
            const needNorm = finalNeeds.find(n => n.element === element)?.norm ?? 0;
            if (needNorm > 0) {
                onCarryoverToStarter?.(element, needNorm);
            }
        }
    };

    const handleResetSimpleRate = (element: string) => {
        const existing = selections[element];
        if (!existing) return;
        const { manualRate: _removed, ...rest } = existing;
        onSelectionsChange({
            ...selections,
            [element]: rest,
        });
    };

    const nutrientNeeds = finalNeeds.filter(need => need.element !== 'Меліорант' && need.norm > 0);
    const complexFertilizerTotal = (parseFloat(complexFertilizer.rate) || 0) * fieldArea;

    const carryoverSummary = useMemo(() => {
        const items: { element: 'K2O' | 'CaO' | 'MgO'; deficit: number }[] = [];
        (['K2O', 'CaO', 'MgO'] as const).forEach(el => {
            const need = finalNeeds.find(n => n.element === el);
            if (!need || need.norm <= 0) return;
            if (!Object.prototype.hasOwnProperty.call(selections, el)) return;
            const sel = selections[el];
            const pctNum = parseFloat(sel?.selectedFertilizer || '0') || 0;
            if (sel?.skipBasic || pctNum <= 0) {
                items.push({ element: el, deficit: Number(need.norm.toFixed(1)) });
                return;
            }
            if (sel && sel.manualRate !== undefined) {
                const supplied = Math.max(0, sel.manualRate ?? 0) * (pctNum / 100);
                const def = Math.max(0, need.norm - supplied);
                if (def >= 0.5) {
                    items.push({ element: el, deficit: Number(def.toFixed(1)) });
                }
            }
        });
        return items;
    }, [finalNeeds, selections]);

    return (
        <div>
            <h3 className="text-lg font-bold mb-4 text-slate-900 border-b border-slate-200 pb-2">{t('basicApplicationHeader', lang)}</h3>
            
            {(hasNutrientNeeds || complexFertilizer.enabled || !readOnly) && (
                 <div className="mb-5 p-4 border border-emerald-200 rounded-xl bg-emerald-50/50">
                    <div className="relative flex items-start">
                        <div className="flex h-6 items-center">
                            <input id="complex-toggle" type="checkbox" checked={complexFertilizer.enabled} onChange={handleToggleComplexFertilizer} className="h-4 w-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-600" disabled={readOnly} />
                        </div>
                        <div className="ml-3 text-sm leading-6">
                            <label htmlFor="complex-toggle" className="font-semibold text-slate-900 cursor-pointer">{t('addComplexFertilizer', lang)}</label>
                            <p className="text-slate-600 text-xs mt-0.5">{t('addComplexFertilizerDesc', lang)}</p>
                        </div>
                    </div>
                 </div>
            )}
            
            {complexFertilizer.enabled && (
                <div className="mb-6 p-4 border border-slate-200 rounded-xl bg-slate-50/70 space-y-4">
                    <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2">
                        <h4 className="text-sm font-bold text-slate-900">{t('complexFertilizerHeader', lang)}</h4>
                        {!readOnly && (
                            <div className="flex flex-wrap gap-2">
                                <button type="button" onClick={handleNitroammophoskaClick} className="bg-white border border-slate-200 text-slate-700 hover:border-emerald-400 hover:text-emerald-700 text-xs font-semibold px-3 py-1.5 rounded-lg transition-colors">{t('nitroammophoskaButton', lang)}</button>
                                <button type="button" onClick={handleChickenManureClick} className="bg-white border border-slate-200 text-slate-700 hover:border-amber-400 hover:text-amber-700 text-xs font-semibold px-3 py-1.5 rounded-lg transition-colors">{t('chickenManureButton', lang)}</button>
                                <button type="button" onClick={handleDiammophoskaClick} className="bg-white border border-slate-200 text-slate-700 hover:border-emerald-400 hover:text-emerald-700 text-xs font-semibold px-3 py-1.5 rounded-lg transition-colors">{t('diammophoskaButton', lang)}</button>
                            </div>
                        )}
                    </div>
                    {!readOnly && (
                        <div>
                            <label htmlFor="complex-db-select" className="block text-xs font-medium text-slate-600 mb-1">
                                {t('selectFromDb', lang)}
                            </label>
                            <div className="flex flex-col sm:flex-row gap-2 sm:items-center">
                                <select
                                    id="complex-db-select"
                                    value={complexFertilizer.catalogId || ''}
                                    onChange={handleSelectComplexFromDb}
                                    className="w-full sm:max-w-lg px-3 py-2 bg-white border border-slate-300 rounded-lg text-sm font-medium text-slate-800 focus:outline-none focus:border-emerald-600"
                                >
                                    <option value="">{t('selectFromDbPlaceholder', lang)}</option>
                                    {basicDbOptions.map(item => (
                                        <option key={item.id} value={item.id}>
                                            {formatCatalogShort(item)}
                                        </option>
                                    ))}
                                </select>
                                <button
                                    type="button"
                                    onClick={() => setIsAddModalOpen(true)}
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
                    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-3">
                       <ComplexFertilizerInput label="N" name="n" value={complexFertilizer.n} onChange={handleComplexFertilizerInputChange} disabled={readOnly} />
                       <ComplexFertilizerInput label="P₂O₅" name="p2o5" value={complexFertilizer.p2o5} onChange={handleComplexFertilizerInputChange} disabled={readOnly} />
                       <ComplexFertilizerInput label="K₂O" name="k2o" value={complexFertilizer.k2o} onChange={handleComplexFertilizerInputChange} disabled={readOnly} />
                       <ComplexFertilizerInput label="CaO" name="cao" value={complexFertilizer.cao} onChange={handleComplexFertilizerInputChange} disabled={readOnly} />
                       <ComplexFertilizerInput label="MgO" name="mg" value={complexFertilizer.mg} onChange={handleComplexFertilizerInputChange} disabled={readOnly} />
                    </div>
                    {!readOnly && hasCustomBasicComposition && (
                        <div className="p-3.5 rounded-xl border border-amber-300 bg-amber-50/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                            <div className="text-xs text-amber-950 space-y-0.5">
                                <div className="font-bold">
                                    {loc === 'uk'
                                        ? 'Нове основне добриво ще не внесено в базу'
                                        : loc === 'es'
                                          ? 'El nuevo fertilizante aún no está en el catálogo'
                                          : 'New basic fertilizer is not saved in the database yet'}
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
                                onClick={() => setIsAddModalOpen(true)}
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
                        isOpen={isAddModalOpen}
                        onClose={() => setIsAddModalOpen(false)}
                        onSaved={handleNewBasicSavedToCatalog}
                        role="basic"
                        initialName={complexFertilizer.name || ''}
                        initialComposition={{
                            n: parseFloat(complexFertilizer.n || '0') || 0,
                            p2o5: parseFloat(complexFertilizer.p2o5 || '0') || 0,
                            k2o: parseFloat(complexFertilizer.k2o || '0') || 0,
                            cao: parseFloat(complexFertilizer.cao || '0') || 0,
                            mgo: parseFloat(complexFertilizer.mg || '0') || 0,
                            s: 0,
                        }}
                        lang={lang}
                    />
                     <div className="pt-1">
                        <div className="bg-emerald-50/70 border border-emerald-200 p-3 rounded-xl">
                            <div className="flex flex-col sm:flex-row justify-between sm:items-center gap-2">
                                <div className="flex flex-col">
                                    <label htmlFor="complex-manual-rate" className="text-sm font-semibold text-slate-800">
                                        {t('applicationRate', lang)}
                                    </label>
                                    {complexKDeficitBasis > 0 && !complexFertilizer.isManualRate && (
                                        <span className="text-xs text-emerald-700 font-medium tabular-nums">
                                            {loc === 'uk'
                                                ? `За дефіцитом калію K₂O (${complexKDeficitBasis} кг/га д.р.)`
                                                : loc === 'es'
                                                  ? `Según déficit de potasio K₂O (${complexKDeficitBasis} kg/ha)`
                                                  : `Based on K₂O deficit (${complexKDeficitBasis} kg/ha a.i.)`}
                                        </span>
                                    )}
                                </div>
                                <div className="flex items-center gap-2">
                                    {!readOnly && complexFertilizer.isManualRate && (
                                        <button
                                            type="button"
                                            onClick={handleAutoCalculateComplexRate}
                                            className="bg-white border border-emerald-300 text-emerald-700 text-xs font-semibold px-3 py-1.5 rounded-lg hover:bg-emerald-100 transition-colors"
                                            title={t('autoCalculateTooltip', lang)}
                                        >
                                            {t('autoCalculateButton', lang)}
                                        </button>
                                    )}
                                    <div className="relative">
                                        <input
                                            type="number"
                                            id="complex-manual-rate"
                                            value={complexFertilizer.rate}
                                            onChange={handleComplexRateChange}
                                            disabled={readOnly}
                                            className="w-32 text-right font-bold text-base tabular-nums text-emerald-800 bg-white border border-emerald-300 rounded-lg py-1.5 pl-3 pr-14 focus:outline-none focus:border-emerald-600 disabled:bg-slate-100 disabled:text-slate-500"
                                            placeholder={autoComplexRate || '0'}
                                            min="0"
                                            step="1"
                                        />
                                        <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-slate-500 pointer-events-none">kg/ha</span>
                                    </div>
                                </div>
                            </div>
                            {complexFertilizerTotal > 0 && (
                                <p className="text-sm text-slate-600 mt-2 text-right font-medium tabular-nums">
                                    {t('totalForArea', lang)} <span className="font-bold text-emerald-700">{complexFertilizerTotal.toFixed(1)} kg</span>
                                </p>
                            )}
                        </div>
                    </div>
                </div>
            )}
            <div className="overflow-x-auto rounded-xl border border-slate-200">
                <table className="min-w-full bg-white text-sm">
                    <thead className="bg-slate-50 border-b border-slate-200">
                        <tr>
                            <th className="py-3 px-4 text-left text-xs font-semibold uppercase text-slate-600">{t('element', lang)}</th>
                            <th className="py-3 px-4 text-left text-xs font-semibold uppercase text-slate-600">{complexFertilizer.enabled ? t('remainingNeed', lang) : t('need', lang)}</th>
                            <th className="py-3 px-4 text-left text-xs font-semibold uppercase text-slate-600">{t('fertilizerLabel', lang)}</th>
                            <th className="py-3 px-4 text-right text-xs font-semibold uppercase text-slate-600">{t('applicationRate', lang)}</th>
                        </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 tabular-nums">
                        {nutrientNeeds.map(need => {
                            const autoNorm = getCalculatedNorm(need.element, need.norm);
                            const sel = selections[need.element];
                            const isCarryoverEl = need.element === 'K2O' || need.element === 'CaO' || need.element === 'MgO';
                            const selectValue = sel?.skipBasic
                                ? ''
                                : sel?.catalogId
                                  ? `db::${sel.catalogId}`
                                  : (sel?.selectedFertilizer || '');
                            const pctNum = sel?.skipBasic ? 0 : (parseFloat(sel?.selectedFertilizer || '0') || 0);
                            const hasManual = Boolean(!sel?.skipBasic && sel && sel.manualRate !== undefined);
                            const effectiveNorm = hasManual ? Math.max(0, sel?.manualRate ?? 0) : autoNorm;
                            const suppliedActiveForRow = pctNum > 0
                                ? (hasManual ? effectiveNorm * (pctNum / 100) : need.norm)
                                : 0;
                            const isSkippedToStarter = Boolean(
                                isCarryoverEl &&
                                    Object.prototype.hasOwnProperty.call(selections, need.element) &&
                                    (sel?.skipBasic || pctNum <= 0 || (hasManual && effectiveNorm <= 0))
                            );
                            const partialDeficit =
                                isCarryoverEl && !isSkippedToStarter && pctNum > 0 && hasManual
                                    ? Math.max(0, Number((need.norm - suppliedActiveForRow).toFixed(1)))
                                    : 0;
                            const elementDbItems = basicDbOptions.filter(item => getCatalogElementPct(item, need.element) > 0);
                            const hasSelectedCatalogInList = !sel?.catalogId || elementDbItems.some(item => item.id === sel.catalogId);
                            return (
                                <tr key={need.element} className={isSkippedToStarter ? 'bg-amber-50/40' : 'hover:bg-slate-50/70'}>
                                    <td className="py-3.5 px-4 whitespace-nowrap font-semibold text-slate-900">{need.element}</td>
                                    <td className="py-3.5 px-4 whitespace-nowrap text-slate-700">{need.norm} kg/ha</td>
                                    <td className="py-3.5 px-4">
                                        <div className="flex flex-col gap-1.5 min-w-[210px]">
                                            <select
                                                value={selectValue}
                                                onChange={(e) => handleFertilizerChange(need.element, e.target.value)}
                                                className={`w-full px-3 py-1.5 bg-white border rounded-lg text-sm focus:outline-none focus:border-emerald-600 disabled:bg-slate-100 ${
                                                    isSkippedToStarter ? 'border-amber-300 text-amber-900 bg-amber-50/40' : 'border-slate-300'
                                                }`}
                                                disabled={readOnly}
                                            >
                                                <option value="">
                                                    {isCarryoverEl
                                                        ? loc === 'uk'
                                                            ? '— Не вносити в основне (на стартове / фертигацію) —'
                                                            : loc === 'es'
                                                              ? '— No aplicar en fondo (arrancador / fertirriego) —'
                                                              : '— Skip in basic (to starter / fertigation) —'
                                                        : loc === 'uk'
                                                          ? '— Не вносити —'
                                                          : loc === 'es'
                                                            ? '— No aplicar —'
                                                            : '— Do not apply —'}
                                                </option>
                                                <optgroup label={t('standardFertilizersGroup', lang)}>
                                                    {(SIMPLE_FERTILIZERS[need.element] || []).map(fert => <option key={fert.value} value={fert.value}>{fert.label[lang]} ({fert.value}%)</option>)}
                                                </optgroup>
                                                {elementDbItems.length > 0 && (
                                                    <optgroup label={t('dbFertilizersGroup', lang)}>
                                                        {elementDbItems.map(item => {
                                                            const pct = getCatalogElementPct(item, need.element);
                                                            return (
                                                                <option key={`db-${item.id}`} value={`db::${item.id}`}>
                                                                    {item.name} ({pct}%)
                                                                </option>
                                                            );
                                                        })}
                                                    </optgroup>
                                                )}
                                                {!hasSelectedCatalogInList && sel?.catalogId && sel?.fertilizerName && (
                                                    <option value={`db::${sel.catalogId}`}>
                                                        {sel.fertilizerName} ({sel.selectedFertilizer}%)
                                                    </option>
                                                )}
                                            </select>
                                            {isCarryoverEl && !readOnly && (
                                                <div className="flex items-center">
                                                    <button
                                                        type="button"
                                                        onClick={() =>
                                                            handleToggleSkipCarryover(
                                                                need.element as 'K2O' | 'CaO' | 'MgO',
                                                                need.norm,
                                                                isSkippedToStarter
                                                            )
                                                        }
                                                        className={`text-[11px] font-semibold px-2 py-0.5 rounded-md border transition-colors ${
                                                            isSkippedToStarter
                                                                ? 'bg-white border-emerald-300 text-emerald-700 hover:bg-emerald-50'
                                                                : 'bg-white border-amber-300 text-amber-800 hover:bg-amber-50'
                                                        }`}
                                                    >
                                                        {isSkippedToStarter
                                                            ? loc === 'uk'
                                                                ? '↩ Повернути в основне'
                                                                : loc === 'es'
                                                                  ? '↩ Volver a fondo'
                                                                  : '↩ Restore to basic'
                                                            : loc === 'uk'
                                                              ? 'Не вносити → на стартове / фертигацію'
                                                              : loc === 'es'
                                                                ? 'No aplicar → arrancador / fertirriego'
                                                                : 'Skip basic → starter / fertigation'}
                                                    </button>
                                                </div>
                                            )}
                                        </div>
                                    </td>
                                    <td className="py-3.5 px-4 whitespace-nowrap text-right font-semibold text-emerald-700">
                                        {isSkippedToStarter ? (
                                            <div className="inline-flex flex-col items-end">
                                                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-100 text-amber-900 text-xs font-bold border border-amber-200">
                                                    → {loc === 'uk' ? 'Стартове / фертигація' : loc === 'es' ? 'Arrancador / fertirriego' : 'Starter / fertigation'}: +{need.norm} kg/ha
                                                </span>
                                                <span className="text-[11px] text-amber-800/90 font-normal mt-0.5">
                                                    ({(need.norm * fieldArea).toFixed(1)} kg {t('activeIngredientShort', lang)})
                                                </span>
                                            </div>
                                        ) : pctNum > 0 && (
                                            readOnly ? (
                                                effectiveNorm > 0 && (
                                                    <div>
                                                        <p>{effectiveNorm} kg/ha</p>
                                                        <p className="text-xs text-slate-500 font-normal">({(effectiveNorm * fieldArea).toFixed(1)} kg)</p>
                                                        {partialDeficit >= 0.5 && (
                                                            <p className="text-[11px] text-amber-800 font-semibold mt-0.5">
                                                                → +{partialDeficit} kg/ha {loc === 'uk' ? 'на стартове' : 'to starter'}
                                                            </p>
                                                        )}
                                                    </div>
                                                )
                                            ) : (
                                                <div className="flex flex-col items-end gap-1">
                                                    <div className="flex items-center justify-end gap-1.5">
                                                        {hasManual && (
                                                            <button
                                                                type="button"
                                                                onClick={() => handleResetSimpleRate(need.element)}
                                                                title={t('autoCalculateTooltip', lang)}
                                                                className="text-[11px] font-semibold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 px-2 py-1 rounded-md transition-colors"
                                                            >
                                                                {t('autoCalculateButton', lang)}
                                                            </button>
                                                        )}
                                                        <div className="relative">
                                                            <input
                                                                type="number"
                                                                value={hasManual ? (sel?.manualRate ?? '') : autoNorm}
                                                                onChange={(e) => handleSimpleRateChange(need.element, e.target.value)}
                                                                placeholder={String(autoNorm)}
                                                                min="0"
                                                                step="1"
                                                                aria-label={`${t('applicationRate', lang)} ${need.element}`}
                                                                className={`w-28 text-right font-semibold text-sm tabular-nums bg-white border rounded-lg py-1.5 pl-2.5 pr-12 focus:outline-none focus:border-emerald-600 ${
                                                                    hasManual ? 'border-emerald-400 text-emerald-800 bg-emerald-50/40' : 'border-slate-300 text-emerald-700'
                                                                }`}
                                                            />
                                                            <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[11px] text-slate-500 pointer-events-none">kg/ha</span>
                                                        </div>
                                                    </div>
                                                    <div className="text-xs text-slate-500 font-normal">
                                                        ({(effectiveNorm * fieldArea).toFixed(1)} kg)
                                                        {hasManual && (
                                                            <span className="ml-1.5 text-emerald-700 font-medium">
                                                                · {suppliedActiveForRow.toFixed(1)} kg {t('activeIngredientShort', lang)}
                                                            </span>
                                                        )}
                                                    </div>
                                                    {partialDeficit >= 0.5 && (
                                                        <div className="text-[11px] text-amber-800 font-semibold">
                                                            → {loc === 'uk' ? 'Брак перенесено на стартове:' : loc === 'es' ? 'Déficit al arrancador:' : 'Deficit to starter:'}{' '}
                                                            +{partialDeficit} kg/ha {t('activeIngredientShort', lang)}
                                                        </div>
                                                    )}
                                                </div>
                                            )
                                        )}
                                    </td>
                                </tr>
                            );
                        })}
                        {needsAmendment && (
                             <tr className="bg-emerald-50/40">
                                <td className="py-3.5 px-4 whitespace-nowrap font-semibold text-slate-900 flex items-center gap-1.5">{t('amendmentLabel', lang)} <Tooltip text={t('amendmentTooltip', lang)}><InfoIcon className="h-4 w-4" /></Tooltip></td>
                                <td className="py-3.5 px-4 whitespace-nowrap font-semibold text-slate-800">{Math.round((7 - parseFloat(ph)) * 5) * 1000} kg/ha</td>
                                <td className="py-3.5 px-4 whitespace-nowrap">
                                    <select value={amendment} onChange={handleAmendmentChange} className="w-full px-3 py-1.5 bg-white border border-slate-300 rounded-lg text-sm focus:outline-none focus:border-emerald-600 disabled:bg-slate-100" disabled={readOnly}>
                                        <option value=""></option>
                                        {AMENDMENTS.map(amend => <option key={amend.value} value={amend.value}>{amend.label[lang]}</option>)}
                                    </select>
                                </td>
                                 <td className="py-3.5 px-4 whitespace-nowrap text-right text-sm text-emerald-700 font-semibold">{amendment && `${(Math.round((7 - parseFloat(ph)) * 5) * 1000 * fieldArea).toFixed(0)} kg`}</td>
                            </tr>
                        )}
                        {nutrientNeeds.length === 0 && !needsAmendment && (
                             <tr>
                                <td colSpan={4} className="py-8 text-center text-slate-500">
                                    {t('basicApplicationNotNeeded', lang)}
                                </td>
                            </tr>
                        )}
                    </tbody>
                </table>
            </div>
            {carryoverSummary.length > 0 && (
                <div className="mt-4 p-3.5 rounded-xl border border-amber-300 bg-amber-50/80 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-amber-950">
                    <div>
                        <span className="font-bold">
                            {loc === 'uk'
                                ? 'Брак перенесено з основного внесення: '
                                : loc === 'es'
                                  ? 'Déficit transferido de aplicación de fondo: '
                                  : 'Uncovered basic deficit transferred: '}
                        </span>
                        <span className="tabular-nums font-semibold">
                            {carryoverSummary
                                .map(c => `${c.element === 'K2O' ? 'K₂O' : c.element} +${c.deficit} kg/ha ${t('activeIngredientShort', lang)}`)
                                .join(' · ')}
                        </span>
                    </div>
                    <span className="text-amber-800 shrink-0">
                        {loc === 'uk'
                            ? 'Стартове (за K₂O), непокритий залишок CaO/MgO → у фертигацію ↓'
                            : loc === 'es'
                              ? 'Arrancador (por K₂O), resto de CaO/MgO → a fertirriego ↓'
                              : 'Starter (by K₂O), uncovered CaO/MgO remainder → to fertigation ↓'}
                    </span>
                </div>
            )}
        </div>
    );
};
