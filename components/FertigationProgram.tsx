import React, { useMemo, useState, useEffect } from 'react';
import type {
    NutrientNeeds,
    CultureParams,
    SpringFertilizer,
    FormData,
    FertilizerCatalogItem,
    FertigationManualRates,
    TopdressingItem,
    WeeklyFertigationRow,
    CompatibilityRule,
} from '../types';
import {
    FERTILIZER_CONTENTS,
    calculateAutoFertigationRates,
    calculateFertigationPlan,
    calculateManualFertigationSupplied,
    calculateNonIrrigatedNitrogenPlan,
    calculateStarterFertilizerAutoRate,
    calculateStarterSuppliedNutrients,
    calculateTopdressingSupplied,
    getEffectiveTopdressingPhysicalKg,
    getPrimaryTopdressingElement,
    getTopdressingElements,
    isManualTopdressingMode,
    isNonIrrigatedTopdressingCrop,
    reconcileTopdressingItems,
    scaleCustomWeeklyColumn,
    sumWeeklyPlanTotals,
    type BasicCarryoverToStarter,
    type NutrientElementKey,
    type SuppliedNutrients,
} from '../utils/fertigationCalculator';
import { findScheduleKeyForCulture } from '../utils/cropReferenceStorage';
import { Language, t } from '../i18n';
import { FertigationChart } from './FertigationChart';
import { CompatibilityModal } from './CompatibilityModal';
import {
    DB_STORAGE_KEYS,
    INITIAL_COMPATIBILITY_RULES,
    isChlorideFertilizer,
    loadCatalogFromStorage,
    loadFromDbStorage,
} from '../data/fertilizerDatabases';
import { CLOUD_SYNC_EVENT } from '../utils/cloudSync';
import {
    CATALOG_UPDATED_EVENT,
    findMatchingCatalogFertilizer,
} from '../utils/catalogStorage';
import { AddCatalogFertilizerModal } from './AddCatalogFertilizerModal';
import { RateSliderInput } from './RateSliderInput';

interface FertigationProgramProps {
    initialNeeds: NutrientNeeds[];
    baseFertigationNeeds?: NutrientNeeds[];
    basicSupplied?: SuppliedNutrients;
    basicCarryover?: BasicCarryoverToStarter;
    remainingBeforeStarter?: SuppliedNutrients;
    remainingBeforeFertigation?: SuppliedNutrients;
    remainingFertigationK2O?: number;
    starterOnly?: boolean;
    section?: 'all' | 'starter' | 'fertigation';
    culture: string;
    cultureParams: CultureParams;
    formData: FormData;
    springFertilizer: SpringFertilizer;
    setSpringFertilizer: React.Dispatch<React.SetStateAction<SpringFertilizer>>;
    nitrogenFertilizer: string;
    setNitrogenFertilizer: React.Dispatch<React.SetStateAction<string>>;
    potassiumFertilizer: string;
    setPotassiumFertilizer: React.Dispatch<React.SetStateAction<string>>;
    springFertilizerRate: number | null;
    setSpringFertilizerRate: (rate: number | null) => void;
    fertigationRates?: FertigationManualRates;
    setFertigationRates?: React.Dispatch<React.SetStateAction<FertigationManualRates>>;
    onStarterInteraction?: (affectedElements: NutrientElementKey[]) => void;
    manualMode?: boolean;
    readOnly?: boolean;
    lang: Language;
    onOpenSettings?: () => void;
}

function formatNum(val: number, decimals = 1): string {
    const r = Math.round(val * Math.pow(10, decimals)) / Math.pow(10, decimals);
    return Number.isInteger(r) ? String(r) : r.toFixed(decimals);
}

const getWeekDateRange = (sowingDateStr: string, week: number, lang: Language): string => {
    if (!sowingDateStr) return '';
    const sowingDate = new Date(sowingDateStr);
    if (isNaN(sowingDate.getTime())) return '';
    const startDate = new Date(sowingDate);
    startDate.setDate(startDate.getDate() + (week - 1) * 7);
    const endDate = new Date(startDate);
    endDate.setDate(endDate.getDate() + 6);
    const locale = lang === 'uk' ? 'uk-UA' : lang === 'es' ? 'es-ES' : 'en-US';
    const opts: Intl.DateTimeFormatOptions = { day: '2-digit', month: '2-digit' };
    return `${startDate.toLocaleDateString(locale, opts)} – ${endDate.toLocaleDateString(locale, opts)}`;
};

export const FertigationProgram: React.FC<FertigationProgramProps> = ({
    initialNeeds,
    baseFertigationNeeds,
    basicCarryover,
    remainingBeforeStarter,
    remainingBeforeFertigation,
    remainingFertigationK2O,
    starterOnly = false,
    section = 'all',
    culture,
    cultureParams,
    formData,
    springFertilizer,
    setSpringFertilizer,
    nitrogenFertilizer,
    setNitrogenFertilizer,
    potassiumFertilizer,
    setPotassiumFertilizer,
    springFertilizerRate,
    setSpringFertilizerRate,
    fertigationRates,
    setFertigationRates,
    onStarterInteraction,
    manualMode = true,
    readOnly = false,
    lang,
    onOpenSettings,
}) => {
    const loc: 'uk' | 'en' | 'es' = lang === 'uk' ? 'uk' : lang === 'es' ? 'es' : 'en';
    const [isCompatibilityModalOpen, setIsCompatibilityModalOpen] = useState(false);
    const [catalog, setCatalog] = useState<FertilizerCatalogItem[]>(() => loadCatalogFromStorage());
    const [isAddStarterModalOpen, setIsAddStarterModalOpen] = useState(false);
    const [addStarterModalReason, setAddStarterModalReason] = useState<string | undefined>(undefined);
    const [scheduleTab, setScheduleTab] = useState<'table' | 'chart'>('table');
    const [editingWeeklyCell, setEditingWeeklyCell] = useState<{
        week: number;
        key: 'nitrogen' | 'phosphorus' | 'potassium' | 'calcium' | 'magnesium';
        raw: string;
    } | null>(null);

    const [compatibilityRules, setCompatibilityRules] = useState<CompatibilityRule[]>(() =>
        loadFromDbStorage<CompatibilityRule[]>(
            DB_STORAGE_KEYS.COMPATIBILITY,
            INITIAL_COMPATIBILITY_RULES
        )
    );

    useEffect(() => {
        const reload = () => setCatalog(loadCatalogFromStorage());
        const reloadCompat = () =>
            setCompatibilityRules(
                loadFromDbStorage<CompatibilityRule[]>(
                    DB_STORAGE_KEYS.COMPATIBILITY,
                    INITIAL_COMPATIBILITY_RULES
                )
            );
        window.addEventListener(CATALOG_UPDATED_EVENT, reload);
        window.addEventListener(CLOUD_SYNC_EVENT, reloadCompat);
        window.addEventListener('storage', reloadCompat);
        return () => {
            window.removeEventListener(CATALOG_UPDATED_EVENT, reload);
            window.removeEventListener(CLOUD_SYNC_EVENT, reloadCompat);
            window.removeEventListener('storage', reloadCompat);
        };
    }, []);

    const fieldArea = useMemo(() => {
        const parsed = parseFloat(formData.fieldArea);
        return !isNaN(parsed) && parsed > 0 ? parsed : 1;
    }, [formData.fieldArea]);

    const isLegacyRainfedCarrot = isNonIrrigatedTopdressingCrop(culture);
    const isNonIrrigated = isManualTopdressingMode(formData);
    const cultureKey = useMemo(
        () => (isNonIrrigated ? undefined : findScheduleKeyForCulture(culture)),
        [culture, isNonIrrigated]
    );

    const showStarterSection = section === 'all' || section === 'starter';
    const showFertigationSection = !starterOnly && (section === 'all' || section === 'fertigation');

    // Starter catalog filtering
    const starterCatalogOptions = useMemo(
        () =>
            catalog.filter(
                (item) =>
                    item.applicationMethod !== 'fertigation' &&
                    item.category !== 'amendment' &&
                    (item.category === 'complex' ||
                        item.composition.n > 0 ||
                        item.composition.p2o5 > 0 ||
                        item.composition.k2o > 0)
            ),
        [catalog]
    );

    const matchedStarterCatalog = useMemo(() => {
        if (!springFertilizer.enabled) return undefined;
        if (springFertilizer.catalogId) {
            const byId = catalog.find((c) => c.id === springFertilizer.catalogId);
            if (byId) return byId;
        }
        return findMatchingCatalogFertilizer(
            {
                n: parseFloat(springFertilizer.n || '0') || 0,
                p2o5: parseFloat(springFertilizer.p || '0') || 0,
                k2o: parseFloat(springFertilizer.k || '0') || 0,
                cao: parseFloat(springFertilizer.ca || '0') || 0,
                mgo: parseFloat(springFertilizer.mg || '0') || 0,
            },
            catalog
        );
    }, [
        springFertilizer.enabled,
        springFertilizer.catalogId,
        springFertilizer.n,
        springFertilizer.p,
        springFertilizer.k,
        springFertilizer.ca,
        springFertilizer.mg,
        catalog,
    ]);

    const hasNonZeroStarterFormula =
        (parseFloat(springFertilizer.n || '0') || 0) > 0 ||
        (parseFloat(springFertilizer.p || '0') || 0) > 0 ||
        (parseFloat(springFertilizer.k || '0') || 0) > 0 ||
        (parseFloat(springFertilizer.ca || '0') || 0) > 0 ||
        (parseFloat(springFertilizer.mg || '0') || 0) > 0;

    const fallbackBaseFertigationK2O = useMemo(
        () => baseFertigationNeeds?.find((n) => n.element === 'K2O')?.norm ?? 0,
        [baseFertigationNeeds]
    );

    const resolvedRemainingFertK2O = useMemo(() => {
        if (remainingFertigationK2O !== undefined) return Math.max(0, remainingFertigationK2O);
        const totalRemK =
            remainingBeforeStarter?.K2O ??
            (initialNeeds.find((n) => n.element === 'K2O')?.norm ?? 0);
        return Math.max(0, totalRemK - (basicCarryover?.K2O ?? 0));
    }, [remainingFertigationK2O, remainingBeforeStarter, initialNeeds, basicCarryover]);

    const computeStarterAuto = (sf: SpringFertilizer) =>
        calculateStarterFertilizerAutoRate({
            springFertilizer: sf,
            remainingFertigationK2O: resolvedRemainingFertK2O,
            fallbackBaseFertigationK2O,
            isNonIrrigated: isLegacyRainfedCarrot,
            basicCarryover,
            includeFertigationCompensation: !starterOnly,
        });

    const starterAutoResult = useMemo(
        () =>
            calculateStarterFertilizerAutoRate({
                springFertilizer,
                remainingFertigationK2O: resolvedRemainingFertK2O,
                fallbackBaseFertigationK2O,
                isNonIrrigated: isLegacyRainfedCarrot,
                basicCarryover,
                includeFertigationCompensation: !starterOnly,
            }),
        [
            springFertilizer,
            resolvedRemainingFertK2O,
            fallbackBaseFertigationK2O,
            isLegacyRainfedCarrot,
            basicCarryover,
            starterOnly,
        ]
    );
    const autoStarterRate = starterAutoResult.rate;

    // Keep non-overridden starter rate synced if basic stage / compensation changes
    useEffect(() => {
        if (readOnly || !springFertilizer.enabled || springFertilizer.isManualRate !== false) return;
        if (springFertilizerRate !== autoStarterRate) {
            setSpringFertilizerRate(autoStarterRate);
        }
    }, [
        readOnly,
        springFertilizer.enabled,
        springFertilizer.isManualRate,
        springFertilizerRate,
        autoStarterRate,
        setSpringFertilizerRate,
    ]);

    const starterRateNum = springFertilizer.enabled && springFertilizerRate && springFertilizerRate > 0 ? springFertilizerRate : 0;
    const starterSupplied = useMemo(
        () => calculateStarterSuppliedNutrients(springFertilizer, starterRateNum),
        [springFertilizer, starterRateNum]
    );

    const getStarterElements = (sf: SpringFertilizer): NutrientElementKey[] => {
        const res: NutrientElementKey[] = [];
        if ((parseFloat(sf.n || '0') || 0) > 0) res.push('N');
        if ((parseFloat(sf.p || '0') || 0) > 0) res.push('P2O5');
        if ((parseFloat(sf.k || '0') || 0) > 0) res.push('K2O');
        if ((parseFloat(sf.ca || '0') || 0) > 0) res.push('CaO');
        if ((parseFloat(sf.mg || '0') || 0) > 0) res.push('MgO');
        return res;
    };

    // Starter handlers (auto-calculate on selection, manual override supported)
    const handleStarterFieldChange = (field: keyof SpringFertilizer, value: string | boolean | number) => {
        const prevElements = getStarterElements(springFertilizer);
        const next: SpringFertilizer = { ...springFertilizer, [field]: value };
        let nextRateToSet: number | null | undefined = undefined;

        if (field === 'enabled') {
            if (value === true && (springFertilizer.isManualRate === false || springFertilizerRate === null)) {
                next.isManualRate = false;
                nextRateToSet = computeStarterAuto(next).rate;
            }
        } else if (field === 'kCompensation') {
            next.isManualRate = false;
            if (next.enabled) {
                nextRateToSet = computeStarterAuto(next).rate;
            }
        } else if (field === 'n' || field === 'p' || field === 'k' || field === 'ca' || field === 'mg') {
            const matched = findMatchingCatalogFertilizer(
                {
                    n: parseFloat(next.n || '0') || 0,
                    p2o5: parseFloat(next.p || '0') || 0,
                    k2o: parseFloat(next.k || '0') || 0,
                    cao: parseFloat(next.ca || '0') || 0,
                    mgo: parseFloat(next.mg || '0') || 0,
                },
                catalog
            );
            next.catalogId = matched?.id;
            next.name = matched?.name;
            if (next.enabled && (springFertilizer.isManualRate === false || springFertilizerRate === null)) {
                next.isManualRate = false;
                nextRateToSet = computeStarterAuto(next).rate;
            }
        }

        setSpringFertilizer(next);
        if (nextRateToSet !== undefined) {
            setSpringFertilizerRate(nextRateToSet);
        }
        const affected = Array.from(new Set<NutrientElementKey>([...prevElements, ...getStarterElements(next)]));
        if (affected.length > 0) {
            onStarterInteraction?.(affected);
        }
    };

    const handleManualStarterRateChange = (raw: string) => {
        const v = raw.trim();
        setSpringFertilizer((prev) => ({ ...prev, isManualRate: true }));
        if (v === '') {
            setSpringFertilizerRate(null);
        } else {
            const num = Math.max(0, parseFloat(v));
            setSpringFertilizerRate(!isNaN(num) ? num : null);
        }
        const affected = getStarterElements(springFertilizer);
        if (affected.length > 0) {
            onStarterInteraction?.(affected);
        }
    };

    const handleResetStarterAutoRate = () => {
        setSpringFertilizer((prev) => ({ ...prev, isManualRate: false }));
        setSpringFertilizerRate(autoStarterRate);
        const affected = getStarterElements(springFertilizer);
        if (affected.length > 0) {
            onStarterInteraction?.(affected);
        }
    };

    const handleSelectStarterFromCatalog = (catalogId: string) => {
        if (catalogId === '__add_new__') {
            setAddStarterModalReason(undefined);
            setIsAddStarterModalOpen(true);
            return;
        }
        if (!catalogId) {
            setSpringFertilizer((prev) => ({
                ...prev,
                catalogId: undefined,
                name: undefined,
            }));
            return;
        }
        const item = catalog.find((c) => c.id === catalogId);
        if (!item) return;
        const prevElements = getStarterElements(springFertilizer);
        const next: SpringFertilizer = {
            ...springFertilizer,
            enabled: true,
            catalogId: item.id,
            name: item.name,
            n: String(item.composition.n || 0),
            p: String(item.composition.p2o5 || 0),
            k: String(item.composition.k2o || 0),
            ca: String(item.composition.cao || 0),
            mg: String(item.composition.mgo || 0),
            isManualRate: false,
        };
        setSpringFertilizer(next);
        setSpringFertilizerRate(computeStarterAuto(next).rate);
        const affected = Array.from(new Set<NutrientElementKey>([...prevElements, ...getStarterElements(next)]));
        if (affected.length > 0) {
            onStarterInteraction?.(affected);
        }
    };

    const applyStarterPreset = (
        preset: { id: string; n: string; p: string; k: string; ca: string; mg: string }
    ) => {
        const cat = catalog.find((c) => c.id === preset.id);
        const prevElements = getStarterElements(springFertilizer);
        const next: SpringFertilizer = {
            ...springFertilizer,
            enabled: true,
            n: preset.n,
            p: preset.p,
            k: preset.k,
            ca: preset.ca,
            mg: preset.mg,
            catalogId: cat?.id || preset.id,
            name: cat?.name,
            isManualRate: false,
        };
        setSpringFertilizer(next);
        setSpringFertilizerRate(computeStarterAuto(next).rate);
        const affected = Array.from(new Set<NutrientElementKey>([...prevElements, ...getStarterElements(next)]));
        if (affected.length > 0) {
            onStarterInteraction?.(affected);
        }
    };

    const handleClearStarter = () => {
        const prevElements = getStarterElements(springFertilizer);
        setSpringFertilizer({
            n: '',
            p: '',
            k: '',
            ca: '',
            mg: '',
            enabled: false,
            kCompensation: 50,
            isManualRate: false,
        });
        setSpringFertilizerRate(null);
        onStarterInteraction?.(prevElements.length > 0 ? prevElements : ['N', 'P2O5', 'K2O', 'CaO', 'MgO']);
    };

    // Fertigation calculations
    const effectiveFertRates: FertigationManualRates = fertigationRates || {};
    const fertPlan = useMemo(() => {
        if (isNonIrrigated || !cultureParams) {
            return {
                weeklyPlan: [],
                totals: { nitrogen: 0, phosphorus: 0, potassium: 0, calcium: 0, magnesium: 0 },
                suppliedActive: { N: 0, P2O5: 0, K2O: 0, CaO: 0, MgO: 0 },
                adjustedNeeds: initialNeeds,
            };
        }
        return calculateFertigationPlan({
            initialNeeds,
            cultureKey,
            cultureParams,
            springFertilizer,
            nitrogenFertilizer,
            potassiumFertilizer,
            manualRate: starterRateNum > 0 ? starterRateNum : null,
            basicCarryover,
            manualFertigationRates: manualMode ? effectiveFertRates : fertigationRates,
            manualMode,
        });
    }, [
        isNonIrrigated,
        cultureKey,
        cultureParams,
        initialNeeds,
        springFertilizer,
        nitrogenFertilizer,
        potassiumFertilizer,
        starterRateNum,
        basicCarryover,
        effectiveFertRates,
        fertigationRates,
        manualMode,
    ]);

    const topdressingCatalogOptions = useMemo(() => {
        const featuredOrder = ['ammonium-nitrate', 'urea', 'calcium-nitrate', 'kas-32'];
        return catalog
            .filter((item) => item.category !== 'amendment')
            .sort((a, b) => {
                const ai = featuredOrder.indexOf(a.id);
                const bi = featuredOrder.indexOf(b.id);
                if (ai !== -1 && bi !== -1) return ai - bi;
                if (ai !== -1) return -1;
                if (bi !== -1) return 1;
                return a.name.localeCompare(b.name, lang, { sensitivity: 'base' });
            });
    }, [catalog, lang]);

    const featuredTopdressingCatalog = useMemo(() => {
        const ids = ['ammonium-nitrate', 'urea', 'calcium-nitrate', 'kas-32'];
        return ids
            .map((id) => catalog.find((c) => c.id === id))
            .filter((item): item is FertilizerCatalogItem => Boolean(item));
    }, [catalog]);

    const topdressingItems = useMemo<TopdressingItem[]>(() => {
        if (!isNonIrrigated) return [];
        if (Array.isArray(effectiveFertRates.topdressingItems)) {
            return effectiveFertRates.topdressingItems;
        }
        // Backwards compatibility for legacy rainfed carrot reports saved with single nitrogen rate
        if (isLegacyRainfedCarrot && nitrogenFertilizer) {
            const legacyPlan = calculateNonIrrigatedNitrogenPlan(
                nitrogenFertilizer,
                manualMode ? (effectiveFertRates.nitrogen ?? 0) : fertigationRates?.nitrogen
            );
            if (legacyPlan.physicalRateKgPerHa > 0) {
                const catMatch = catalog.find((c) => c.id === legacyPlan.fertilizerId);
                return [
                    {
                        id: `legacy-${legacyPlan.fertilizerId}`,
                        catalogId: legacyPlan.fertilizerId,
                        fertilizerName:
                            catMatch?.name ||
                            (legacyPlan.fertilizerId === 'urea' ? t('urea', lang) : t('ammoniumNitrate', lang)),
                        rateKgPerHa: legacyPlan.physicalRateKgPerHa,
                        composition: {
                            n: catMatch?.composition.n ?? legacyPlan.contentPct,
                            p2o5: catMatch?.composition.p2o5 ?? 0,
                            k2o: catMatch?.composition.k2o ?? 0,
                            cao: catMatch?.composition.cao ?? 0,
                            mgo: catMatch?.composition.mgo ?? 0,
                        },
                    },
                ];
            }
        }
        return [];
    }, [
        isNonIrrigated,
        effectiveFertRates.topdressingItems,
        effectiveFertRates.nitrogen,
        fertigationRates?.nitrogen,
        isLegacyRainfedCarrot,
        nitrogenFertilizer,
        manualMode,
        catalog,
        lang,
    ]);

    const topdressingTotalPhysicalKg = useMemo(
        () => getEffectiveTopdressingPhysicalKg(topdressingItems),
        [topdressingItems]
    );

    const fertSupplied = useMemo(() => {
        if (isNonIrrigated) {
            return calculateTopdressingSupplied(topdressingItems);
        }
        return calculateManualFertigationSupplied(
            fertPlan.totals,
            nitrogenFertilizer,
            potassiumFertilizer
        );
    }, [isNonIrrigated, topdressingItems, fertPlan.totals, nitrogenFertilizer, potassiumFertilizer]);

    const addTopdressingItemFromCatalog = (catalogId: string) => {
        if (readOnly || !setFertigationRates || !catalogId) return;
        const catItem = catalog.find((c) => c.id === catalogId);
        if (!catItem) return;
        const composition = {
            n: catItem.composition.n || 0,
            p2o5: catItem.composition.p2o5 || 0,
            k2o: catItem.composition.k2o || 0,
            cao: catItem.composition.cao || 0,
            mgo: catItem.composition.mgo || 0,
        };
        const newItemId = `td-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
        const newElements = getTopdressingElements(composition);
        const primary = getPrimaryTopdressingElement(composition);
        setFertigationRates((prev) => {
            const base = prev.topdressingItems ?? topdressingItems;
            const existingSupplied = calculateTopdressingSupplied(base);
            const initialActiveRem = primary ? Math.max(0, remFert[primary.element] - existingSupplied[primary.element]) : 0;
            const initialRate = primary && primary.pct > 0 && initialActiveRem > 0.05
                ? Math.round((initialActiveRem / primary.pct) * 100)
                : 0;
            const newItem: TopdressingItem = {
                id: newItemId,
                catalogId: catItem.id,
                fertilizerName: catItem.name,
                rateKgPerHa: initialRate,
                isManualRate: false,
                composition,
            };
            const appended = [...base, newItem];
            const reconciled = reconcileTopdressingItems(appended, remFert, {
                editedItemId: newItemId,
                affectedElements: newElements,
            });
            return {
                ...prev,
                topdressingItems: reconciled,
            };
        });
    };

    const updateTopdressingItemFertilizer = (itemId: string, catalogId: string) => {
        if (readOnly || !setFertigationRates || !catalogId) return;
        const catItem = catalog.find((c) => c.id === catalogId);
        if (!catItem) return;
        const newComposition = {
            n: catItem.composition.n || 0,
            p2o5: catItem.composition.p2o5 || 0,
            k2o: catItem.composition.k2o || 0,
            cao: catItem.composition.cao || 0,
            mgo: catItem.composition.mgo || 0,
        };
        setFertigationRates((prev) => {
            const base = prev.topdressingItems ?? topdressingItems;
            const prevRow = base.find((r) => r.id === itemId);
            const affected = Array.from(
                new Set<NutrientElementKey>([
                    ...getTopdressingElements(prevRow?.composition),
                    ...getTopdressingElements(newComposition),
                ])
            );
            const updated = base.map((row) =>
                row.id === itemId
                    ? {
                          ...row,
                          catalogId: catItem.id,
                          fertilizerName: catItem.name,
                          isManualRate: false,
                          composition: newComposition,
                      }
                    : row
            );
            return {
                ...prev,
                topdressingItems: reconcileTopdressingItems(updated, remFert, {
                    affectedElements: affected,
                }),
            };
        });
    };

    const updateTopdressingItemRate = (itemId: string, raw: string) => {
        if (readOnly || !setFertigationRates) return;
        const trimmed = raw.trim().replace(',', '.');
        const parsed = trimmed === '' ? null : Math.max(0, parseFloat(trimmed));
        const nextVal = parsed !== null && Number.isFinite(parsed) ? parsed : null;
        setFertigationRates((prev) => {
            const base = prev.topdressingItems ?? topdressingItems;
            const editedRow = base.find((r) => r.id === itemId);
            const affected = getTopdressingElements(editedRow?.composition);
            const updated = base.map((row) =>
                row.id === itemId ? { ...row, rateKgPerHa: nextVal, isManualRate: true } : row
            );
            const reconciled = reconcileTopdressingItems(updated, remFert, {
                editedItemId: itemId,
                affectedElements: affected,
            });
            return {
                ...prev,
                topdressingItems: reconciled,
            };
        });
    };

    const removeTopdressingItem = (itemId: string) => {
        if (readOnly || !setFertigationRates) return;
        setFertigationRates((prev) => {
            const base = prev.topdressingItems ?? topdressingItems;
            const removedRow = base.find((r) => r.id === itemId);
            const affected = getTopdressingElements(removedRow?.composition);
            const filtered = base.filter((row) => row.id !== itemId);
            return {
                ...prev,
                topdressingItems: reconcileTopdressingItems(filtered, remFert, {
                    affectedElements: affected,
                }),
            };
        });
    };

    const formatCatalogShortComposition = (comp: {
        n: number;
        p2o5: number;
        k2o: number;
        cao: number;
        mgo: number;
    }): string => {
        const parts: string[] = [];
        if (comp.n > 0) parts.push(`N ${comp.n}%`);
        if (comp.p2o5 > 0) parts.push(`P₂O₅ ${comp.p2o5}%`);
        if (comp.k2o > 0) parts.push(`K₂O ${comp.k2o}%`);
        if (comp.cao > 0) parts.push(`CaO ${comp.cao}%`);
        if (comp.mgo > 0) parts.push(`MgO ${comp.mgo}%`);
        return parts.join(' · ') || '—';
    };

    const remFert = useMemo<SuppliedNutrients>(
        () =>
            remainingBeforeFertigation || {
                N: fertPlan.adjustedNeeds.find((n) => n.element === 'N')?.norm ?? 0,
                P2O5: fertPlan.adjustedNeeds.find((n) => n.element === 'P2O5')?.norm ?? 0,
                K2O: fertPlan.adjustedNeeds.find((n) => n.element === 'K2O')?.norm ?? 0,
                CaO: fertPlan.adjustedNeeds.find((n) => n.element === 'CaO')?.norm ?? 0,
                MgO: fertPlan.adjustedNeeds.find((n) => n.element === 'MgO')?.norm ?? 0,
            },
        [remainingBeforeFertigation, fertPlan.adjustedNeeds]
    );

    const autoFert = useMemo(
        () =>
            calculateAutoFertigationRates({
                remainingNeeds: remFert,
                nitrogenFertilizer,
                potassiumFertilizer,
                currentRates: effectiveFertRates,
            }),
        [remFert, nitrogenFertilizer, potassiumFertilizer, effectiveFertRates]
    );

    // Keep non-overridden irrigated fertigation rates synced when N/K fertilizer or earlier stages change
    useEffect(() => {
        if (readOnly || isNonIrrigated || !manualMode || !setFertigationRates) return;
        const next = autoFert.nextRates;
        const keys = ['nitrogen', 'phosphorus', 'potassium', 'calcium', 'magnesium'] as const;
        const isDifferent = keys.some((k) => {
            const currVal = effectiveFertRates[k] ?? null;
            const nextVal = next[k] ?? null;
            if (currVal === null && nextVal === null) return false;
            if (currVal === null || nextVal === null) return true;
            return Math.abs(currVal - nextVal) > 0.05;
        });
        if (isDifferent) {
            setFertigationRates((prev) => {
                const recomputed = calculateAutoFertigationRates({
                    remainingNeeds: remFert,
                    nitrogenFertilizer,
                    potassiumFertilizer,
                    currentRates: prev,
                }).nextRates;
                return recomputed;
            });
        }
    }, [
        readOnly,
        isNonIrrigated,
        manualMode,
        setFertigationRates,
        autoFert.nextRates,
        effectiveFertRates,
        remFert,
        nitrogenFertilizer,
        potassiumFertilizer,
    ]);

    const handleNitrogenFertilizerChange = (val: string) => {
        setNitrogenFertilizer(val);
        if (!setFertigationRates || !manualMode) return;

        if (isNonIrrigated) {
            if (!val) {
                setFertigationRates((prev) => ({
                    ...prev,
                    nitrogen: null,
                    manualOverrides: prev.manualOverrides
                        ? { ...prev.manualOverrides, nitrogen: false }
                        : undefined,
                }));
            } else {
                const autoRate = calculateNonIrrigatedNitrogenPlan(val).physicalRateKgPerHa;
                setFertigationRates((prev) => ({
                    ...prev,
                    nitrogen: autoRate,
                    manualOverrides: prev.manualOverrides
                        ? { ...prev.manualOverrides, nitrogen: false }
                        : undefined,
                }));
            }
            return;
        }

        setFertigationRates((prev) => {
            const nextOverrides = { ...(prev.manualOverrides || {}) };
            delete nextOverrides.nitrogen;
            return calculateAutoFertigationRates({
                remainingNeeds: remFert,
                nitrogenFertilizer: val,
                potassiumFertilizer,
                currentRates: { ...prev, manualOverrides: nextOverrides },
            }).nextRates;
        });
    };

    const handlePotassiumFertilizerChange = (val: string) => {
        setPotassiumFertilizer(val);
        if (!setFertigationRates || !manualMode || isNonIrrigated) return;

        setFertigationRates((prev) => {
            const nextOverrides = { ...(prev.manualOverrides || {}) };
            delete nextOverrides.potassium;
            // Switching between K2SO4 (0% N) and KNO3 (13.5% N) directly changes secondary N -> rebalance nitrogen
            delete nextOverrides.nitrogen;
            return calculateAutoFertigationRates({
                remainingNeeds: remFert,
                nitrogenFertilizer,
                potassiumFertilizer: val,
                currentRates: { ...prev, manualOverrides: nextOverrides },
            }).nextRates;
        });
    };

    type FertRateKey = 'nitrogen' | 'phosphorus' | 'potassium' | 'calcium' | 'magnesium';

    const canEditWeekly = !readOnly && Boolean(setFertigationRates);
    const isCustomWeekly = Boolean(
        effectiveFertRates.customWeeklyPlan && effectiveFertRates.customWeeklyPlan.length > 0
    );

    const buildWeeklySnapshot = (prev: FertigationManualRates): WeeklyFertigationRow[] => {
        if (Array.isArray(prev.customWeeklyPlan) && prev.customWeeklyPlan.length > 0) {
            return prev.customWeeklyPlan.map((row) => ({ ...row }));
        }
        return fertPlan.weeklyPlan.map((w) => ({
            week: w.week,
            nitrogen: w.nitrogen > 0.05 ? Math.round(w.nitrogen * 10) / 10 : 0,
            phosphorus: w.phosphorus > 0.05 ? Math.round(w.phosphorus * 10) / 10 : 0,
            potassium: w.potassium > 0.05 ? Math.round(w.potassium * 10) / 10 : 0,
            calcium: w.calcium > 0.05 ? Math.round(w.calcium * 10) / 10 : 0,
            magnesium: w.magnesium > 0.05 ? Math.round(w.magnesium * 10) / 10 : 0,
        }));
    };

    const handleWeeklyCellChange = (week: number, key: FertRateKey, raw: string) => {
        setEditingWeeklyCell({ week, key, raw });
        if (!setFertigationRates) return;

        const normalized = raw.replace(',', '.').trim();
        let numericVal: number;
        if (normalized === '') {
            numericVal = 0;
        } else {
            const parsed = parseFloat(normalized);
            if (!Number.isFinite(parsed) || parsed < 0) return;
            numericVal = Math.round(parsed * 10) / 10;
        }

        setFertigationRates((prev) => {
            const baseRows = buildWeeklySnapshot(prev);
            const nextRows = baseRows.map((row) =>
                row.week === week ? { ...row, [key]: numericVal } : row
            );
            const nextTotals = sumWeeklyPlanTotals(nextRows);
            const nextOverrides = {
                ...(prev.manualOverrides || {}),
                [key]: true,
            };
            const impactsNitrogen =
                key === 'calcium' ||
                (key === 'potassium' && potassiumFertilizer === 'potassium-nitrate');
            const draft: FertigationManualRates = {
                ...prev,
                [key]: nextTotals[key],
                manualOverrides: nextOverrides,
                customWeeklyPlan: nextRows,
            };
            if (impactsNitrogen && !isNonIrrigated) {
                delete nextOverrides.nitrogen;
                return calculateAutoFertigationRates({
                    remainingNeeds: remFert,
                    nitrogenFertilizer,
                    potassiumFertilizer,
                    currentRates: { ...draft, manualOverrides: nextOverrides },
                }).nextRates;
            }
            return draft;
        });
    };

    const handleAddWeeklyRow = () => {
        if (!setFertigationRates) return;
        setFertigationRates((prev) => {
            const baseRows = buildWeeklySnapshot(prev);
            const nextWeek =
                baseRows.length > 0 ? Math.max(...baseRows.map((r) => r.week)) + 1 : 1;
            const nextRows: WeeklyFertigationRow[] = [
                ...baseRows,
                {
                    week: nextWeek,
                    nitrogen: 0,
                    phosphorus: 0,
                    potassium: 0,
                    calcium: 0,
                    magnesium: 0,
                },
            ];
            return {
                ...prev,
                customWeeklyPlan: nextRows,
            };
        });
    };

    const handleRemoveWeeklyRow = (weekToRemove: number) => {
        if (!setFertigationRates) return;
        setEditingWeeklyCell((curr) => (curr?.week === weekToRemove ? null : curr));
        setFertigationRates((prev) => {
            const baseRows = buildWeeklySnapshot(prev);
            if (baseRows.length <= 1) return prev;
            const prevTotals = sumWeeklyPlanTotals(baseRows);
            const nextRows = baseRows.filter((row) => row.week !== weekToRemove);
            const nextTotals = sumWeeklyPlanTotals(nextRows);
            const nextOverrides = { ...(prev.manualOverrides || {}) };
            const keys: FertRateKey[] = ['nitrogen', 'phosphorus', 'potassium', 'calcium', 'magnesium'];
            const updatedRates: Partial<FertigationManualRates> = {};
            let changedCaOrKno3 = false;
            keys.forEach((k) => {
                if (Math.abs(prevTotals[k] - nextTotals[k]) > 0.01) {
                    updatedRates[k] = nextTotals[k];
                    nextOverrides[k] = true;
                    if (
                        k === 'calcium' ||
                        (k === 'potassium' && potassiumFertilizer === 'potassium-nitrate')
                    ) {
                        changedCaOrKno3 = true;
                    }
                }
            });
            const draft: FertigationManualRates = {
                ...prev,
                ...updatedRates,
                manualOverrides: Object.keys(nextOverrides).length > 0 ? nextOverrides : undefined,
                customWeeklyPlan: nextRows,
            };
            if (changedCaOrKno3 && !isNonIrrigated) {
                delete nextOverrides.nitrogen;
                return calculateAutoFertigationRates({
                    remainingNeeds: remFert,
                    nitrogenFertilizer,
                    potassiumFertilizer,
                    currentRates: {
                        ...draft,
                        manualOverrides: Object.keys(nextOverrides).length > 0 ? nextOverrides : undefined,
                    },
                }).nextRates;
            }
            return draft;
        });
    };

    const handleResetWeeklyToTemplate = () => {
        if (!setFertigationRates) return;
        setEditingWeeklyCell(null);
        setFertigationRates((prev) => {
            const next = { ...prev };
            delete next.customWeeklyPlan;
            return next;
        });
    };

    const handleCreateCustomWeeklyFromSeasonal = () => {
        if (!setFertigationRates) return;
        const weeksCount = 6;
        let rows: WeeklyFertigationRow[] = Array.from({ length: weeksCount }, (_, idx) => ({
            week: idx + 1,
            nitrogen: 0,
            phosphorus: 0,
            potassium: 0,
            calcium: 0,
            magnesium: 0,
        }));
        rows = scaleCustomWeeklyColumn(rows, 'nitrogen', fertPlan.totals.nitrogen);
        rows = scaleCustomWeeklyColumn(rows, 'phosphorus', fertPlan.totals.phosphorus);
        rows = scaleCustomWeeklyColumn(rows, 'potassium', fertPlan.totals.potassium);
        rows = scaleCustomWeeklyColumn(rows, 'calcium', fertPlan.totals.calcium);
        rows = scaleCustomWeeklyColumn(rows, 'magnesium', fertPlan.totals.magnesium);
        setFertigationRates((prev) => ({
            ...prev,
            customWeeklyPlan: rows,
        }));
    };

    const updateFertRate = (key: FertRateKey, raw: string) => {
        if (!setFertigationRates) return;
        const trimmed = raw.trim();
        const parsed = trimmed === '' ? null : Math.max(0, parseFloat(trimmed));
        const cleanVal = parsed !== null && !isNaN(parsed) ? parsed : null;
        setFertigationRates((prev) => {
            const nextCustomWeekly =
                Array.isArray(prev.customWeeklyPlan) && prev.customWeeklyPlan.length > 0
                    ? scaleCustomWeeklyColumn(prev.customWeeklyPlan, key, cleanVal ?? 0)
                    : prev.customWeeklyPlan;
            const nextOverrides = {
                ...(prev.manualOverrides || {}),
                [key]: true,
            };
            const impactsNitrogen =
                !isNonIrrigated &&
                (key === 'calcium' ||
                    (key === 'potassium' && potassiumFertilizer === 'potassium-nitrate'));
            const draft: FertigationManualRates = {
                ...prev,
                [key]: cleanVal,
                manualOverrides: nextOverrides,
                ...(nextCustomWeekly ? { customWeeklyPlan: nextCustomWeekly } : {}),
            };
            if (impactsNitrogen) {
                delete nextOverrides.nitrogen;
                return calculateAutoFertigationRates({
                    remainingNeeds: remFert,
                    nitrogenFertilizer,
                    potassiumFertilizer,
                    currentRates: { ...draft, manualOverrides: nextOverrides },
                }).nextRates;
            }
            return draft;
        });
    };

    const resetFertRateToAuto = (key: FertRateKey) => {
        if (!setFertigationRates) return;
        setFertigationRates((prev) => {
            const nextOverrides = { ...(prev.manualOverrides || {}) };
            delete nextOverrides[key];
            if (
                key === 'calcium' ||
                (key === 'potassium' && potassiumFertilizer === 'potassium-nitrate')
            ) {
                delete nextOverrides.nitrogen;
            }
            return calculateAutoFertigationRates({
                remainingNeeds: remFert,
                nitrogenFertilizer,
                potassiumFertilizer,
                currentRates: { ...prev, manualOverrides: nextOverrides },
            }).nextRates;
        });
    };

    const clearFertRates = () => {
        setNitrogenFertilizer('');
        setPotassiumFertilizer('');
        setEditingWeeklyCell(null);
        if (setFertigationRates) {
            setFertigationRates({});
        }
    };

    const isUrea = nitrogenFertilizer === 'urea';
    const isKNO3 = potassiumFertilizer === 'potassium-nitrate';
    const nFertName = !nitrogenFertilizer
        ? loc === 'uk'
            ? 'Азотне добриво'
            : 'Nitrogen Fertilizer'
        : isUrea
          ? t('urea', lang)
          : t('ammoniumNitrate', lang);
    const kFertName = !potassiumFertilizer
        ? loc === 'uk'
            ? 'Калійне добриво'
            : 'Potassium Fertilizer'
        : isKNO3
          ? t('potassiumNitrate', lang)
          : t('potassiumSulfate', lang);

    const nRatePhys = fertPlan.totals.nitrogen;
    const pRatePhys = fertPlan.totals.phosphorus;
    const kRatePhys = fertPlan.totals.potassium;
    const caRatePhys = fertPlan.totals.calcium;
    const mgRatePhys = fertPlan.totals.magnesium;

    const nDirectActive =
        nRatePhys *
        ((isUrea
            ? FERTILIZER_CONTENTS.NITROGEN_IN_UREA
            : FERTILIZER_CONTENTS.NITROGEN_IN_AMMONIUM_NITRATE) /
            100);
    const nFromCaActive = caRatePhys * (FERTILIZER_CONTENTS.N_IN_CALCIUM_NITRATE / 100);
    const nFromKActive = isKNO3 ? kRatePhys * (FERTILIZER_CONTENTS.N_IN_POTASSIUM_NITRATE / 100) : 0;

    const totalFertPhysicalKgPerHa =
        nRatePhys + pRatePhys + kRatePhys + caRatePhys + mgRatePhys;

    const fertRows = [
        {
            key: 'nitrogen' as const,
            element: 'N' as const,
            elementLabel: 'N',
            color: 'text-indigo-700 dark:text-indigo-400',
            remaining: remFert.N,
            physRate: nRatePhys,
            inputValue: manualMode ? (effectiveFertRates.nitrogen ?? '') : (nRatePhys ? Math.round(nRatePhys * 10) / 10 : ''),
            activePrimary: nDirectActive,
            secondaryNote:
                nFromCaActive > 0.05 || nFromKActive > 0.05
                    ? [
                          nFromCaActive > 0.05 ? `+${formatNum(nFromCaActive)} з Ca(NO₃)₂` : '',
                          nFromKActive > 0.05 ? `+${formatNum(nFromKActive)} з KNO₃` : '',
                      ]
                          .filter(Boolean)
                          .join(' · ')
                    : '',
            totalActive: fertSupplied.N,
        },
        {
            key: 'phosphorus' as const,
            element: 'P2O5' as const,
            elementLabel: 'P₂O₅',
            color: 'text-amber-700 dark:text-amber-400',
            remaining: remFert.P2O5,
            physRate: pRatePhys,
            inputValue: manualMode ? (effectiveFertRates.phosphorus ?? '') : (pRatePhys ? Math.round(pRatePhys * 10) / 10 : ''),
            activePrimary: fertSupplied.P2O5,
            secondaryNote: '',
            totalActive: fertSupplied.P2O5,
        },
        {
            key: 'potassium' as const,
            element: 'K2O' as const,
            elementLabel: 'K₂O',
            color: 'text-purple-700 dark:text-purple-400',
            remaining: remFert.K2O,
            physRate: kRatePhys,
            inputValue: manualMode ? (effectiveFertRates.potassium ?? '') : (kRatePhys ? Math.round(kRatePhys * 10) / 10 : ''),
            activePrimary: fertSupplied.K2O,
            secondaryNote: nFromKActive > 0.05 ? `+N ${formatNum(nFromKActive)}` : '',
            totalActive: fertSupplied.K2O,
        },
        {
            key: 'calcium' as const,
            element: 'CaO' as const,
            elementLabel: 'CaO',
            color: 'text-sky-700 dark:text-sky-400',
            remaining: remFert.CaO,
            physRate: caRatePhys,
            inputValue: manualMode ? (effectiveFertRates.calcium ?? '') : (caRatePhys ? Math.round(caRatePhys * 10) / 10 : ''),
            activePrimary: fertSupplied.CaO,
            secondaryNote: nFromCaActive > 0.05 ? `+N ${formatNum(nFromCaActive)}` : '',
            totalActive: fertSupplied.CaO,
        },
        {
            key: 'magnesium' as const,
            element: 'MgO' as const,
            elementLabel: 'MgO',
            color: 'text-teal-700 dark:text-teal-400',
            remaining: remFert.MgO,
            physRate: mgRatePhys,
            inputValue: manualMode ? (effectiveFertRates.magnesium ?? '') : (mgRatePhys ? Math.round(mgRatePhys * 10) / 10 : ''),
            activePrimary: fertSupplied.MgO,
            secondaryNote: '',
            totalActive: fertSupplied.MgO,
        },
    ];

    const chartLabels = [
        nFertName,
        t('phosphoricAcid', lang),
        kFertName,
        t('calciumNitrate', lang),
        t('magnesiumSulfate', lang),
    ];

    // Automatic Tank A / Tank B separation & compatibility check against DB rules
    const tankAnalysis = useMemo(() => {
        if (isNonIrrigated) {
            return {
                activeItems: [] as {
                    key: FertRateKey;
                    id: string;
                    name: string;
                    shortFormula: string;
                    rateKgPerHa: number;
                    tank: 'A' | 'B';
                }[],
                tankA: [] as {
                    key: FertRateKey;
                    id: string;
                    name: string;
                    shortFormula: string;
                    rateKgPerHa: number;
                    tank: 'A' | 'B';
                }[],
                tankB: [] as {
                    key: FertRateKey;
                    id: string;
                    name: string;
                    shortFormula: string;
                    rateKgPerHa: number;
                    tank: 'A' | 'B';
                }[],
                incompatiblePairs: [] as { aName: string; bName: string; reason: string }[],
                cautionPairs: [] as { aName: string; bName: string; reason: string }[],
                needsTwoTanks: false,
            };
        }

        const nCatalogId = isUrea ? 'urea' : 'ammonium-nitrate';
        const kCatalogId = isKNO3 ? 'potassium-nitrate' : 'potassium-sulfate';

        const activeItems: {
            key: FertRateKey;
            id: string;
            name: string;
            shortFormula: string;
            rateKgPerHa: number;
            tank: 'A' | 'B';
        }[] = [];

        if (caRatePhys > 0.05) {
            activeItems.push({
                key: 'calcium',
                id: 'calcium-nitrate',
                name: t('calciumNitrate', lang),
                shortFormula: 'Ca(NO₃)₂',
                rateKgPerHa: caRatePhys,
                tank: 'A',
            });
        }
        if (nitrogenFertilizer && nRatePhys > 0.05) {
            activeItems.push({
                key: 'nitrogen',
                id: nCatalogId,
                name: nFertName,
                shortFormula: isUrea ? 'CO(NH₂)₂' : 'NH₄NO₃',
                rateKgPerHa: nRatePhys,
                tank: 'A',
            });
        }
        if (potassiumFertilizer && kRatePhys > 0.05) {
            activeItems.push({
                key: 'potassium',
                id: kCatalogId,
                name: kFertName,
                shortFormula: isKNO3 ? 'KNO₃' : 'K₂SO₄',
                rateKgPerHa: kRatePhys,
                tank: isKNO3 ? 'A' : 'B',
            });
        }
        if (pRatePhys > 0.05) {
            activeItems.push({
                key: 'phosphorus',
                id: 'phosphoric-acid',
                name: t('phosphoricAcid', lang),
                shortFormula: 'H₃PO₄',
                rateKgPerHa: pRatePhys,
                tank: 'B',
            });
        }
        if (mgRatePhys > 0.05) {
            activeItems.push({
                key: 'magnesium',
                id: 'magnesium-sulfate',
                name: t('magnesiumSulfate', lang),
                shortFormula: 'MgSO₄',
                rateKgPerHa: mgRatePhys,
                tank: 'B',
            });
        }

        const findRule = (idA: string, idB: string) =>
            compatibilityRules.find(
                (r) =>
                    (r.fertAId === idA && r.fertBId === idB) ||
                    (r.fertAId === idB && r.fertBId === idA)
            );

        const incompatiblePairs: { aName: string; bName: string; reason: string }[] = [];
        const cautionPairs: { aName: string; bName: string; reason: string }[] = [];

        for (let i = 0; i < activeItems.length; i++) {
            for (let j = i + 1; j < activeItems.length; j++) {
                const a = activeItems[i];
                const b = activeItems[j];
                const rule = findRule(a.id, b.id);
                if (rule?.status === 'incompatible') {
                    incompatiblePairs.push({
                        aName: `${a.name} (${a.shortFormula})`,
                        bName: `${b.name} (${b.shortFormula})`,
                        reason: rule.reason,
                    });
                } else if (rule?.status === 'caution') {
                    cautionPairs.push({
                        aName: `${a.name} (${a.shortFormula})`,
                        bName: `${b.name} (${b.shortFormula})`,
                        reason: rule.reason,
                    });
                }
            }
        }

        const tankA = activeItems.filter((item) => item.tank === 'A');
        const tankB = activeItems.filter((item) => item.tank === 'B');
        const needsTwoTanks = tankA.length > 0 && tankB.length > 0 && incompatiblePairs.length > 0;

        return {
            activeItems,
            tankA,
            tankB,
            incompatiblePairs,
            cautionPairs,
            needsTwoTanks,
        };
    }, [
        isNonIrrigated,
        isUrea,
        isKNO3,
        nitrogenFertilizer,
        potassiumFertilizer,
        nFertName,
        kFertName,
        nRatePhys,
        pRatePhys,
        kRatePhys,
        caRatePhys,
        mgRatePhys,
        compatibilityRules,
        lang,
    ]);

    const keyTankMap = useMemo<Record<FertRateKey, 'A' | 'B'>>(
        () => ({
            nitrogen: 'A',
            calcium: 'A',
            potassium: isKNO3 ? 'A' : 'B',
            phosphorus: 'B',
            magnesium: 'B',
        }),
        [isKNO3]
    );

    return (
        <div className="space-y-6">
            {/* ==================== STAGE 2: STARTER APPLICATION ==================== */}
            {showStarterSection && (
                <div className="space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                        <div>
                            <h3 className="text-lg font-bold text-slate-900 dark:text-slate-100">
                                {loc === 'uk'
                                    ? 'Стартове (весняне) внесення'
                                    : loc === 'es'
                                      ? 'Fertilizante de arranque'
                                      : 'Starter (Spring) Application'}
                            </h3>
                            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                                {loc === 'uk'
                                    ? 'Оберіть стартове добриво — норма розрахується автоматично за потребою K₂O з можливістю зміни вручну (кг/га).'
                                    : 'Select a starter fertilizer — the rate auto-calculates by K₂O target with manual override (kg/ha).'}
                            </p>
                        </div>
                        {!readOnly && (springFertilizer.enabled || starterRateNum > 0) && (
                            <button
                                type="button"
                                onClick={handleClearStarter}
                                className="px-3 py-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:text-rose-700 dark:hover:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/60 border border-slate-200 dark:border-slate-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
                            >
                                {loc === 'uk' ? 'Очистити етап' : 'Clear stage'}
                            </button>
                        )}
                    </div>

                    {/* Compact inline remaining need before starter */}
                    {remainingBeforeStarter && (
                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-2.5 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800 text-xs tabular-nums">
                            <span className="font-semibold text-slate-600 dark:text-slate-300">
                                {loc === 'uk' ? 'Непокритий залишок перед стартовим (д.р.):' : 'Uncovered before starter (a.i.):'}
                            </span>
                            <span>N: <strong className="text-slate-900 dark:text-slate-100">{formatNum(remainingBeforeStarter.N)}</strong></span>
                            <span>P₂O₅: <strong className="text-slate-900 dark:text-slate-100">{formatNum(remainingBeforeStarter.P2O5)}</strong></span>
                            <span>K₂O: <strong className="text-slate-900 dark:text-slate-100">{formatNum(remainingBeforeStarter.K2O)}</strong></span>
                            <span>CaO: <strong className="text-slate-900 dark:text-slate-100">{formatNum(remainingBeforeStarter.CaO)}</strong></span>
                            <span>MgO: <strong className="text-slate-900 dark:text-slate-100">{formatNum(remainingBeforeStarter.MgO)}</strong></span>
                        </div>
                    )}

                    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
                        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 bg-slate-50/70 dark:bg-slate-800/45 border-b border-slate-200 dark:border-slate-800">
                            <label className="inline-flex items-center gap-2.5 cursor-pointer select-none">
                                <input
                                    type="checkbox"
                                    checked={springFertilizer.enabled}
                                    onChange={(e) => handleStarterFieldChange('enabled', e.target.checked)}
                                    disabled={readOnly}
                                    className="h-4 w-4 rounded border-slate-300 dark:border-slate-700 text-emerald-600 dark:text-emerald-400 focus:ring-emerald-500"
                                />
                                <span className="text-sm font-bold text-slate-900 dark:text-slate-100">
                                    {loc === 'uk'
                                        ? 'Застосувати стартове добриво'
                                        : loc === 'es'
                                          ? 'Aplicar fertilizante de arranque'
                                          : 'Enable starter fertilizer'}
                                </span>
                            </label>
                            <div className="flex flex-wrap items-center gap-2">
                                {springFertilizer.enabled && matchedStarterCatalog && (
                                    <span
                                        className={`inline-flex items-center px-2 py-0.5 rounded-md border text-[11px] font-semibold ${
                                            isChlorideFertilizer(matchedStarterCatalog)
                                                ? 'bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800/70'
                                                : 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 border-emerald-200 dark:border-emerald-800/70'
                                        }`}
                                    >
                                        {isChlorideFertilizer(matchedStarterCatalog)
                                            ? loc === 'uk'
                                                ? 'Хлорвмісне (Cl)'
                                                : 'Contains Cl'
                                            : loc === 'uk'
                                              ? 'Безхлорне'
                                              : 'Chloride-free'}
                                    </span>
                                )}
                                {springFertilizer.enabled && starterRateNum > 0 && (
                                    <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 tabular-nums">
                                        {formatNum(starterRateNum, 0)} кг/га · {formatNum(starterRateNum * fieldArea, 0)} кг на поле
                                    </span>
                                )}
                            </div>
                        </div>

                        {springFertilizer.enabled ? (
                            <div className="p-4 space-y-4">
                                {!readOnly && (
                                    <div className="flex flex-col lg:flex-row lg:items-center gap-2.5">
                                        <div className="flex items-center gap-2 flex-1 min-w-0">
                                            <select
                                                value={matchedStarterCatalog?.id || ''}
                                                onChange={(e) => handleSelectStarterFromCatalog(e.target.value)}
                                                className="flex-1 min-w-0 px-3 py-2 text-sm bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                                            >
                                                <option value="">
                                                    {loc === 'uk'
                                                        ? '— Обрати з бази добрив або ввести NPK вручну —'
                                                        : '— Select from database or enter NPK manually —'}
                                                </option>
                                                {starterCatalogOptions.map((item) => (
                                                    <option key={item.id} value={item.id}>
                                                        {item.name} ({item.composition.n}-{item.composition.p2o5}-{item.composition.k2o}
                                                        {item.composition.cao ? ` +${item.composition.cao}Ca` : ''}
                                                        {item.composition.mgo ? ` +${item.composition.mgo}Mg` : ''}) ·{' '}
                                                        {isChlorideFertilizer(item)
                                                            ? loc === 'uk'
                                                                ? 'з Cl'
                                                                : 'Cl'
                                                            : loc === 'uk'
                                                              ? 'без Cl'
                                                              : 'Cl-free'}
                                                    </option>
                                                ))}
                                                <option value="__add_new__">
                                                    + {loc === 'uk' ? 'Додати нове добриво в базу...' : 'Add new fertilizer to DB...'}
                                                </option>
                                            </select>
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    setAddStarterModalReason(undefined);
                                                    setIsAddStarterModalOpen(true);
                                                }}
                                                className="px-3 py-2 text-xs font-semibold text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/40 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 border border-emerald-200 dark:border-emerald-800/70 rounded-lg transition-colors whitespace-nowrap shrink-0"
                                            >
                                                + {loc === 'uk' ? 'В базу' : 'Add'}
                                            </button>
                                        </div>

                                        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                                            {[
                                                { id: 'nitroammophoska-16', label: '16-16-16', n: '16', p: '16', k: '16', ca: '0', mg: '0' },
                                                { id: 'diammophoska-9', label: '9-25-25', n: '9', p: '25', k: '25', ca: '0', mg: '0' },
                                                { id: 'yaramila-cropcare', label: 'YaraMila 11-11-21', n: '11', p: '11', k: '21', ca: '0', mg: '2.6' },
                                                { id: 'rosafert-12', label: 'ROSAFERT 12-12-17', n: '12', p: '12', k: '17', ca: '0', mg: '2' },
                                            ].map((p) => (
                                                <button
                                                    key={p.id}
                                                    type="button"
                                                    onClick={() => applyStarterPreset(p)}
                                                    className="px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-md transition-colors whitespace-nowrap shrink-0 tabular-nums"
                                                >
                                                    {p.label}
                                                </button>
                                            ))}
                                        </div>
                                    </div>
                                )}

                                {/* Starter K2O compensation control */}
                                {!starterOnly && (
                                    <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800 text-xs tabular-nums">
                                        <div className="flex flex-wrap items-center gap-2">
                                            <span className="font-semibold text-slate-700 dark:text-slate-200">
                                                {loc === 'uk'
                                                    ? 'Компенсація K₂O з фертигації:'
                                                    : 'Fertigation K₂O compensation:'}
                                            </span>
                                            <div className="inline-flex items-center gap-1">
                                                <input
                                                    type="number"
                                                    min="0"
                                                    max="100"
                                                    step="5"
                                                    disabled={readOnly}
                                                    value={springFertilizer.kCompensation ?? 50}
                                                    onChange={(e) => {
                                                        const num = Math.max(
                                                            0,
                                                            Math.min(100, parseFloat(e.target.value) || 0)
                                                        );
                                                        handleStarterFieldChange('kCompensation', num);
                                                    }}
                                                    className="w-16 px-2 py-1 text-xs font-bold text-right bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-md text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500 disabled:bg-slate-100 dark:disabled:bg-slate-800/60"
                                                />
                                                <span className="text-slate-500 dark:text-slate-400 font-semibold">%</span>
                                            </div>
                                            {!readOnly && (
                                                <div className="inline-flex items-center gap-1">
                                                    {[30, 50, 70, 100].map((pct) => (
                                                        <button
                                                            key={pct}
                                                            type="button"
                                                            onClick={() => handleStarterFieldChange('kCompensation', pct)}
                                                            className={`px-2 py-0.5 text-[11px] font-semibold rounded transition-colors ${
                                                                (springFertilizer.kCompensation ?? 50) === pct
                                                                    ? 'bg-emerald-600 text-white'
                                                                    : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800'
                                                            }`}
                                                        >
                                                            {pct}%
                                                        </button>
                                                    ))}
                                                </div>
                                            )}
                                        </div>
                                        <div className="text-slate-600 dark:text-slate-300">
                                            {loc === 'uk' ? 'Ціль K₂O:' : 'Target K₂O:'}{' '}
                                            <strong className="text-slate-900 dark:text-slate-100">
                                                {formatNum(starterAutoResult.targetK2O)} кг/га
                                            </strong>
                                            {starterAutoResult.carryoverK2O > 0 && (
                                                <span className="text-slate-500 dark:text-slate-400">
                                                    {' '}
                                                    ({loc === 'uk' ? 'у т.ч. з осн.:' : 'incl. basic:'}{' '}
                                                    {formatNum(starterAutoResult.carryoverK2O)})
                                                </span>
                                            )}
                                        </div>
                                    </div>
                                )}

                                {/* Formula Grid */}
                                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 items-end">
                                    {(
                                        [
                                            ['n', 'N %'],
                                            ['p', 'P₂O₅ %'],
                                            ['k', 'K₂O %'],
                                            ['ca', 'CaO %'],
                                            ['mg', 'MgO %'],
                                        ] as const
                                    ).map(([field, label]) => (
                                        <div key={field}>
                                            <label className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-1">
                                                {label}
                                            </label>
                                            <input
                                                type="number"
                                                step="0.1"
                                                min="0"
                                                max="100"
                                                value={springFertilizer[field] || ''}
                                                onChange={(e) => handleStarterFieldChange(field, e.target.value)}
                                                disabled={readOnly}
                                                placeholder="0"
                                                className="w-full px-2.5 py-2 text-sm bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 tabular-nums focus:outline-none focus:ring-2 focus:ring-emerald-500 disabled:bg-slate-50 dark:disabled:bg-slate-800/40"
                                            />
                                        </div>
                                    ))}
                                </div>

                                {/* Starter Rate Slider Row */}
                                <div className="p-3 rounded-lg bg-emerald-50/40 dark:bg-emerald-950/40 border border-emerald-200/80 dark:border-emerald-800/70 space-y-1.5">
                                    <div className="flex items-center justify-between gap-2">
                                        <label className="text-xs font-bold text-emerald-800 dark:text-emerald-300">
                                            {loc === 'uk' ? 'Норма стартового добрива (кг/га)' : 'Starter fertilizer rate (kg/ha)'}
                                        </label>
                                        {(autoStarterRate !== null && autoStarterRate > 0) ||
                                        (springFertilizer.isManualRate && starterRateNum > 0) ? (
                                            <span className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                                                {loc === 'uk' ? 'Авторозрахунок:' : 'Auto:'}{' '}
                                                <strong className="text-slate-700 dark:text-slate-200">
                                                    {autoStarterRate ?? 0} кг/га
                                                </strong>
                                            </span>
                                        ) : null}
                                    </div>
                                    <RateSliderInput
                                        variant="wide"
                                        min={0}
                                        baseMax={500}
                                        step={5}
                                        inputStep={1}
                                        autoValue={autoStarterRate}
                                        unit={loc === 'uk' ? 'кг/га' : 'kg/ha'}
                                        disabled={readOnly}
                                        highlightInput={true}
                                        value={springFertilizerRate ?? ''}
                                        numericValue={starterRateNum}
                                        onChange={(raw) => handleManualStarterRateChange(raw)}
                                        placeholder="0"
                                        ariaLabel={loc === 'uk' ? 'Норма стартового добрива, кг/га' : 'Starter fertilizer rate, kg/ha'}
                                        resetAction={
                                            !readOnly &&
                                            springFertilizer.isManualRate &&
                                            Math.abs(starterRateNum - (autoStarterRate ?? 0)) >= 1 ? (
                                                <button
                                                    type="button"
                                                    onClick={handleResetStarterAutoRate}
                                                    className="px-2.5 py-1.5 text-xs font-semibold text-emerald-800 dark:text-emerald-300 bg-white dark:bg-slate-900 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 border border-emerald-300 dark:border-emerald-700/80 rounded-lg transition-colors whitespace-nowrap tabular-nums"
                                                    title={loc === 'uk' ? 'Повернути автоматичну норму' : 'Reset to auto rate'}
                                                >
                                                    ↺ {loc === 'uk' ? 'Авто' : 'Auto'} ({autoStarterRate ?? 0})
                                                </button>
                                            ) : undefined
                                        }
                                    />
                                </div>

                                {starterAutoResult.missingKInStarter && (
                                    <div className="px-3 py-2 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/70 text-xs text-amber-900 dark:text-amber-200">
                                        {loc === 'uk'
                                            ? 'У вибраному стартовому добриві 0% K₂O — непокритий дефіцит калію буде перенесено на фертигацію.'
                                            : 'Selected starter has 0% K₂O — uncovered potassium deficit will transfer to fertigation.'}
                                    </div>
                                )}

                                {!readOnly && hasNonZeroStarterFormula && !matchedStarterCatalog && (
                                    <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/70 text-xs text-amber-900 dark:text-amber-200">
                                        <span>
                                            {loc === 'uk'
                                                ? 'Введеної формули немає в базі добрив — додайте її для обліку цін та складу.'
                                                : 'Formula not found in catalog — add it for pricing and stock.'}
                                        </span>
                                        <button
                                            type="button"
                                            onClick={() => {
                                                setAddStarterModalReason(
                                                    loc === 'uk'
                                                        ? 'Додайте стартове добриво в каталог для збереження.'
                                                        : 'Add starter fertilizer to catalog.'
                                                );
                                                setIsAddStarterModalOpen(true);
                                            }}
                                            className="px-2.5 py-1 text-xs font-semibold text-amber-900 dark:text-amber-200 bg-amber-100 dark:bg-amber-900/45 hover:bg-amber-200 dark:hover:bg-amber-800/60 rounded-md transition-colors whitespace-nowrap shrink-0"
                                        >
                                            + {loc === 'uk' ? 'Додати в базу' : 'Add to DB'}
                                        </button>
                                    </div>
                                )}

                                {/* Supplied summary */}
                                <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-100 dark:border-slate-800/80 text-xs tabular-nums text-slate-600 dark:text-slate-300">
                                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                                        <span className="font-bold text-slate-800 dark:text-slate-100">
                                            {loc === 'uk' ? 'Вносить стартове (д.р., кг/га):' : 'Starter supplies (a.i., kg/ha):'}
                                        </span>
                                        <span>N: <strong className="text-slate-900 dark:text-slate-100">{formatNum(starterSupplied.N)}</strong></span>
                                        <span>P₂O₅: <strong className="text-slate-900 dark:text-slate-100">{formatNum(starterSupplied.P2O5)}</strong></span>
                                        <span>K₂O: <strong className="text-slate-900 dark:text-slate-100">{formatNum(starterSupplied.K2O)}</strong></span>
                                        <span>CaO: <strong className="text-slate-900 dark:text-slate-100">{formatNum(starterSupplied.CaO)}</strong></span>
                                        <span>MgO: <strong className="text-slate-900 dark:text-slate-100">{formatNum(starterSupplied.MgO)}</strong></span>
                                    </div>
                                    <span className="font-semibold text-slate-700 dark:text-slate-200">
                                        {loc === 'uk' ? 'На поле:' : 'Field total:'}{' '}
                                        <strong className="text-slate-900 dark:text-slate-100">{formatNum(starterRateNum * fieldArea, 0)} кг</strong>
                                    </span>
                                </div>
                            </div>
                        ) : (
                            <div className="px-4 py-6 text-center text-xs text-slate-500 dark:text-slate-400">
                                {loc === 'uk'
                                    ? 'Стартове внесення вимкнено. Поставте галочку вище, якщо плануєте вносити стартове добриво.'
                                    : 'Starter application is disabled. Enable the checkbox above to configure a starter fertilizer.'}
                            </div>
                        )}
                    </div>
                </div>
            )}

            {showStarterSection && showFertigationSection && (
                <hr className="border-slate-200 dark:border-slate-800" />
            )}

            {/* ==================== STAGE 3: FERTIGATION / TOPDRESSING ==================== */}
            {showFertigationSection && (
                <div className="space-y-5">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                        <div>
                            <h3 className="text-lg font-bold text-slate-900 dark:text-slate-100">
                                {isNonIrrigated
                                    ? loc === 'uk'
                                        ? 'Підживлення (без поливу)'
                                        : loc === 'es'
                                          ? 'Abonado de cobertera (Sin riego)'
                                          : 'Topdressing (Non-irrigated)'
                                    : loc === 'uk'
                                      ? 'Програма фертигації'
                                      : loc === 'es'
                                        ? 'Programa de fertirrigación'
                                        : 'Fertigation Program'}
                            </h3>
                            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                                {isNonIrrigated
                                    ? loc === 'uk'
                                        ? 'Оберіть добрива для підживлення з бази даних (аміачна селітра, карбамід, нітрат кальцію, КАС-32 та інші) та вкажіть норми внесення вручну.'
                                        : loc === 'es'
                                          ? 'Seleccione manualmente fertilizantes de la base de datos e ingrese la dosis de aplicación (kg/ha).'
                                          : 'Select topdressing fertilizers manually from the database (ammonium nitrate, urea, calcium nitrate, UAN-32, etc.) and enter rates in kg/ha.'
                                    : loc === 'uk'
                                      ? 'Оберіть азотне та/або калійне добриво — сезонні норми розрахуються автоматично з можливістю ручної корекції.'
                                      : 'Select nitrogen and/or potassium fertilizers — seasonal rates auto-calculate with manual override.'}
                            </p>
                        </div>

                        {isNonIrrigated ? (
                            !readOnly && topdressingItems.length > 0 && setFertigationRates && (
                                <button
                                    type="button"
                                    onClick={clearFertRates}
                                    className="px-3 py-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:text-rose-700 dark:hover:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/60 border border-slate-200 dark:border-slate-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
                                >
                                    {loc === 'uk' ? 'Очистити етап' : 'Clear stage'}
                                </button>
                            )
                        ) : (
                            <div className="flex flex-wrap items-center gap-2 shrink-0">
                                <button
                                    type="button"
                                    onClick={() => setIsCompatibilityModalOpen(true)}
                                    className="px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg transition-colors whitespace-nowrap shrink-0"
                                >
                                    {t('compatibilityTableButton', lang)}
                                </button>
                                {!readOnly && onOpenSettings && (
                                    <button
                                        type="button"
                                        onClick={onOpenSettings}
                                        className="px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/70 rounded-lg transition-colors whitespace-nowrap shrink-0"
                                    >
                                        {loc === 'uk' ? 'Засвоєння з ґрунту' : 'Soil uptake'}
                                    </button>
                                )}
                                {!readOnly &&
                                    (totalFertPhysicalKgPerHa > 0 || nitrogenFertilizer || potassiumFertilizer) &&
                                    setFertigationRates && (
                                        <button
                                            type="button"
                                            onClick={clearFertRates}
                                            className="px-3 py-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:text-rose-700 dark:hover:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/60 border border-slate-200 dark:border-slate-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
                                        >
                                            {loc === 'uk' ? 'Очистити етап' : 'Clear stage'}
                                        </button>
                                    )}
                            </div>
                        )}
                    </div>

                    {isNonIrrigated ? (
                        /* Non-irrigated Manual Topdressing Workbench */
                        <div className="space-y-4">
                            {/* Remaining Nutrient Reference Bar */}
                            <div className="rounded-xl border border-amber-200/80 dark:border-amber-800/70 bg-amber-50/40 dark:bg-amber-950/40 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
                                <span className="text-xs font-semibold text-amber-900 dark:text-amber-200">
                                    {loc === 'uk'
                                        ? 'Залишкова потреба до підживлення (кг/га д.р.):'
                                        : 'Remaining nutrient need for topdressing (kg/ha a.i.):'}
                                </span>
                                <div className="flex flex-wrap items-center gap-3 text-xs tabular-nums">
                                    {(
                                        [
                                            { label: 'N', rem: remFert.N, sup: fertSupplied.N },
                                            { label: 'P₂O₅', rem: remFert.P2O5, sup: fertSupplied.P2O5 },
                                            { label: 'K₂O', rem: remFert.K2O, sup: fertSupplied.K2O },
                                            { label: 'CaO', rem: remFert.CaO, sup: fertSupplied.CaO },
                                            { label: 'MgO', rem: remFert.MgO, sup: fertSupplied.MgO },
                                        ] as const
                                    ).map((el) => (
                                        <span key={el.label} className="inline-flex items-center gap-1 text-slate-700 dark:text-slate-200">
                                            <strong className="text-slate-900 dark:text-slate-100">{el.label}:</strong>
                                            <span>{formatNum(el.rem)}</span>
                                            {el.sup > 0.05 && (
                                                <span className="text-emerald-700 dark:text-emerald-400 font-semibold">
                                                    (+{formatNum(el.sup)})
                                                </span>
                                            )}
                                        </span>
                                    ))}
                                </div>
                            </div>

                            {/* Quick Add & Database Selector */}
                            {!readOnly && (
                                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/45 p-4 space-y-3">
                                    <div className="flex flex-wrap items-center gap-2">
                                        <span className="text-xs font-semibold text-slate-600 dark:text-slate-300 mr-1">
                                            {loc === 'uk' ? 'Швидко додати:' : 'Quick add:'}
                                        </span>
                                        {featuredTopdressingCatalog.map((item) => (
                                            <button
                                                key={item.id}
                                                type="button"
                                                onClick={() => addTopdressingItemFromCatalog(item.id)}
                                                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 hover:border-emerald-500 hover:bg-emerald-50 dark:hover:bg-emerald-950/60 text-slate-800 dark:text-slate-100 hover:text-emerald-800 dark:hover:text-emerald-300 rounded-lg transition-colors cursor-pointer"
                                            >
                                                <span className="text-emerald-600 dark:text-emerald-400 font-bold">+</span>
                                                <span>{item.name}</span>
                                                <span className="text-[11px] font-normal text-slate-500 dark:text-slate-400">
                                                    ({formatCatalogShortComposition(item.composition)})
                                                </span>
                                            </button>
                                        ))}
                                    </div>

                                    <div className="flex flex-col sm:flex-row sm:items-center gap-2 pt-2 border-t border-slate-200/80 dark:border-slate-800">
                                        <label className="text-xs font-semibold text-slate-600 dark:text-slate-300 whitespace-nowrap">
                                            {loc === 'uk'
                                                ? 'Або оберіть будь-яке добриво з бази:'
                                                : 'Or choose any fertilizer from database:'}
                                        </label>
                                        <select
                                            value=""
                                            onChange={(e) => {
                                                if (e.target.value) {
                                                    addTopdressingItemFromCatalog(e.target.value);
                                                }
                                            }}
                                            className="w-full sm:max-w-md px-3 py-2 text-sm bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                                        >
                                            <option value="">
                                                {loc === 'uk'
                                                    ? '— Додати добриво зі списку бази даних —'
                                                    : '— Add fertilizer from database —'}
                                            </option>
                                            {topdressingCatalogOptions.map((item) => (
                                                <option key={item.id} value={item.id}>
                                                    {item.name} ({formatCatalogShortComposition(item.composition)})
                                                </option>
                                            ))}
                                        </select>
                                    </div>
                                </div>
                            )}

                            {/* Selected Topdressing Fertilizers Table */}
                            {topdressingItems.length > 0 ? (
                                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
                                    <div className="overflow-x-auto">
                                        <table className="w-full text-sm text-left border-collapse">
                                            <thead>
                                                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/45 text-[11px] font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                                                    <th className="py-2.5 px-4">
                                                        {loc === 'uk' ? 'Добриво для підживлення' : 'Topdressing Fertilizer'}
                                                    </th>
                                                    <th className="py-2.5 px-3 text-right whitespace-nowrap">
                                                        {loc === 'uk' ? 'Норма (кг/га)' : 'Rate (kg/ha)'}
                                                    </th>
                                                    <th className="py-2.5 px-3 text-right whitespace-nowrap">
                                                        {loc === 'uk' ? 'Вноситься д.р. (кг/га)' : 'Supplied a.i. (kg/ha)'}
                                                    </th>
                                                    <th className="py-2.5 px-4 text-right whitespace-nowrap">
                                                        {loc === 'uk' ? 'На поле (кг)' : 'Field Total (kg)'}
                                                    </th>
                                                    {!readOnly && <th className="py-2.5 px-3 w-10"></th>}
                                                </tr>
                                            </thead>
                                            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 tabular-nums">
                                                {topdressingItems.map((row) => {
                                                    const rate = Math.max(0, Number(row.rateKgPerHa ?? 0) || 0);
                                                    const c = row.composition;
                                                    const suppliedParts = [
                                                        c.n > 0 ? `N ${formatNum(rate * (c.n / 100))}` : '',
                                                        c.p2o5 > 0 ? `P₂O₅ ${formatNum(rate * (c.p2o5 / 100))}` : '',
                                                        c.k2o > 0 ? `K₂O ${formatNum(rate * (c.k2o / 100))}` : '',
                                                        c.cao > 0 ? `CaO ${formatNum(rate * (c.cao / 100))}` : '',
                                                        c.mgo > 0 ? `MgO ${formatNum(rate * (c.mgo / 100))}` : '',
                                                    ].filter(Boolean);

                                                    return (
                                                        <tr key={row.id} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/70">
                                                            <td className="py-3 px-4 min-w-[220px]">
                                                                {readOnly ? (
                                                                    <div>
                                                                        <div className="font-semibold text-slate-900 dark:text-slate-100">
                                                                            {row.fertilizerName}
                                                                        </div>
                                                                        <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                                                                            {formatCatalogShortComposition(c)}
                                                                        </div>
                                                                    </div>
                                                                ) : (
                                                                    <div>
                                                                        <select
                                                                            value={
                                                                                topdressingCatalogOptions.some(
                                                                                    (opt) => opt.id === row.catalogId
                                                                                )
                                                                                    ? row.catalogId
                                                                                    : ''
                                                                            }
                                                                            onChange={(e) =>
                                                                                updateTopdressingItemFertilizer(
                                                                                    row.id,
                                                                                    e.target.value
                                                                                )
                                                                            }
                                                                            className="w-full px-2.5 py-1.5 text-sm font-medium bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                                                                        >
                                                                            {!topdressingCatalogOptions.some(
                                                                                (opt) => opt.id === row.catalogId
                                                                            ) && (
                                                                                <option value="">
                                                                                    {row.fertilizerName}
                                                                                </option>
                                                                            )}
                                                                            {topdressingCatalogOptions.map((opt) => (
                                                                                <option key={opt.id} value={opt.id}>
                                                                                    {opt.name}
                                                                                </option>
                                                                            ))}
                                                                        </select>
                                                                        <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                                                                            {formatCatalogShortComposition(c)}
                                                                        </div>
                                                                    </div>
                                                                )}
                                                            </td>
                                                            <td className="py-3 px-3 text-right w-56">
                                                                <RateSliderInput
                                                                    variant="compact"
                                                                    min={0}
                                                                    baseMax={500}
                                                                    step={5}
                                                                    inputStep="any"
                                                                    disabled={readOnly}
                                                                    highlightInput={true}
                                                                    value={row.rateKgPerHa ?? ''}
                                                                    numericValue={rate}
                                                                    onChange={(raw) =>
                                                                        updateTopdressingItemRate(row.id, raw)
                                                                    }
                                                                    placeholder="0"
                                                                    ariaLabel={`${row.fertilizerName} ${loc === 'uk' ? 'норма кг/га' : 'rate kg/ha'}`}
                                                                />
                                                            </td>
                                                            <td className="py-3 px-3 text-right text-xs text-slate-700 dark:text-slate-200 whitespace-nowrap">
                                                                {rate > 0 && suppliedParts.length > 0 ? (
                                                                    <span className="font-semibold text-emerald-800 dark:text-emerald-300">
                                                                        {suppliedParts.join(' · ')}
                                                                    </span>
                                                                ) : (
                                                                    <span className="text-slate-400">—</span>
                                                                )}
                                                            </td>
                                                            <td className="py-3 px-4 text-right font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                                                                {rate > 0 ? `${formatNum(rate * fieldArea, 1)} кг` : '—'}
                                                            </td>
                                                            {!readOnly && (
                                                                <td className="py-3 px-3 text-right">
                                                                    <button
                                                                        type="button"
                                                                        onClick={() => removeTopdressingItem(row.id)}
                                                                        title={loc === 'uk' ? 'Видалити' : 'Remove'}
                                                                        className="p-1.5 text-slate-400 hover:text-rose-600 dark:hover:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/60 rounded-lg transition-colors"
                                                                    >
                                                                        <svg
                                                                            xmlns="http://www.w3.org/2000/svg"
                                                                            className="h-4 w-4"
                                                                            fill="none"
                                                                            viewBox="0 0 24 24"
                                                                            stroke="currentColor"
                                                                            strokeWidth={2}
                                                                        >
                                                                            <path
                                                                                strokeLinecap="round"
                                                                                strokeLinejoin="round"
                                                                                d="M6 18L18 6M6 6l12 12"
                                                                            />
                                                                        </svg>
                                                                    </button>
                                                                </td>
                                                            )}
                                                        </tr>
                                                    );
                                                })}
                                            </tbody>
                                            <tfoot className="bg-slate-50 dark:bg-slate-800/60 border-t border-slate-200 dark:border-slate-800 tabular-nums text-xs font-bold text-slate-900 dark:text-slate-100">
                                                <tr>
                                                    <td className="py-2.5 px-4">
                                                        {loc === 'uk' ? 'Разом за підживлення' : 'Total topdressing'}
                                                    </td>
                                                    <td className="py-2.5 px-3 text-right whitespace-nowrap">
                                                        {formatNum(topdressingTotalPhysicalKg, 1)} кг/га
                                                    </td>
                                                    <td className="py-2.5 px-3 text-right text-emerald-800 dark:text-emerald-300 whitespace-nowrap">
                                                        {[
                                                            fertSupplied.N > 0.05 ? `N ${formatNum(fertSupplied.N)}` : '',
                                                            fertSupplied.P2O5 > 0.05 ? `P₂O₅ ${formatNum(fertSupplied.P2O5)}` : '',
                                                            fertSupplied.K2O > 0.05 ? `K₂O ${formatNum(fertSupplied.K2O)}` : '',
                                                            fertSupplied.CaO > 0.05 ? `CaO ${formatNum(fertSupplied.CaO)}` : '',
                                                            fertSupplied.MgO > 0.05 ? `MgO ${formatNum(fertSupplied.MgO)}` : '',
                                                        ]
                                                            .filter(Boolean)
                                                            .join(' · ') || '—'}
                                                    </td>
                                                    <td className="py-2.5 px-4 text-right whitespace-nowrap">
                                                        {formatNum(topdressingTotalPhysicalKg * fieldArea, 1)} кг
                                                        {topdressingTotalPhysicalKg * fieldArea >= 1000 && (
                                                            <span className="text-slate-500 dark:text-slate-400 font-medium ml-1">
                                                                ({formatNum((topdressingTotalPhysicalKg * fieldArea) / 1000, 2)} т)
                                                            </span>
                                                        )}
                                                    </td>
                                                    {!readOnly && <td></td>}
                                                </tr>
                                            </tfoot>
                                        </table>
                                    </div>
                                </div>
                            ) : (
                                <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-800/45 px-4 py-6 text-center text-xs text-slate-500 dark:text-slate-400">
                                    {loc === 'uk'
                                        ? 'Добрива для підживлення ще не додано. Натисніть швидку кнопку вище (Аміачна селітра, Карбамід, Нітрат кальцію, КАС-32) або оберіть будь-яке добриво з бази даних.'
                                        : 'No topdressing fertilizers added yet. Click a quick-add button above or select any fertilizer from the database.'}
                                </div>
                            )}
                        </div>
                    ) : (
                        /* Irrigated Fertigation Manual Dosing Workbench */
                        <>
                            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
                                <div className="overflow-x-auto">
                                    <table className="w-full text-sm text-left border-collapse">
                                        <thead>
                                            <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/45 text-[11px] font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                                                <th className="py-2.5 px-4">{loc === 'uk' ? 'Елемент' : 'Element'}</th>
                                                <th className="py-2.5 px-3 text-right whitespace-nowrap">
                                                    {loc === 'uk' ? 'Залишок до ферт.' : 'Remaining Need'}
                                                </th>
                                                <th className="py-2.5 px-3">{loc === 'uk' ? 'Добриво' : 'Fertilizer'}</th>
                                                <th className="py-2.5 px-3 text-right whitespace-nowrap">
                                                    {loc === 'uk' ? 'Норма за сезон (кг/га)' : 'Season Rate (kg/ha)'}
                                                </th>
                                                <th className="py-2.5 px-3 text-right whitespace-nowrap">
                                                    {loc === 'uk' ? 'Вноситься д.р.' : 'Active (kg/ha)'}
                                                </th>
                                                <th className="py-2.5 px-4 text-right whitespace-nowrap">
                                                    {loc === 'uk' ? 'На поле (кг)' : 'Field Total (kg)'}
                                                </th>
                                            </tr>
                                        </thead>
                                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 tabular-nums">
                                            {fertRows.map((row) => {
                                                const postDiff = row.totalActive - row.remaining;
                                                const isCovered = row.remaining <= 0.5 || postDiff >= -Math.max(5, row.remaining * 0.05);
                                                return (
                                                    <tr
                                                        key={row.key}
                                                        className={row.physRate > 0 ? 'bg-emerald-50/20 dark:bg-emerald-950/40' : 'bg-white dark:bg-slate-900'}
                                                    >
                                                        <td className="py-3 px-4 font-bold whitespace-nowrap">
                                                            <span className={row.color}>{row.elementLabel}</span>
                                                        </td>
                                                        <td className="py-3 px-3 text-right whitespace-nowrap">
                                                            <span
                                                                className={`font-semibold ${
                                                                    row.remaining > 0.5 && !isCovered
                                                                        ? 'text-rose-700 dark:text-rose-400'
                                                                        : 'text-slate-700 dark:text-slate-200'
                                                                }`}
                                                            >
                                                                {formatNum(row.remaining)}
                                                            </span>
                                                            <span className="text-xs text-slate-400"> кг/га</span>
                                                        </td>
                                                        <td className="py-3 px-3 min-w-[230px]">
                                                            {row.key === 'nitrogen' ? (
                                                                <select
                                                                    value={nitrogenFertilizer}
                                                                    onChange={(e) => handleNitrogenFertilizerChange(e.target.value)}
                                                                    disabled={readOnly}
                                                                    className="w-full px-2.5 py-1.5 text-sm bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500 disabled:bg-slate-50 dark:disabled:bg-slate-800/40"
                                                                >
                                                                    <option value="">
                                                                        {loc === 'uk'
                                                                            ? '— Оберіть азотне добриво —'
                                                                            : '— Select nitrogen fertilizer —'}
                                                                    </option>
                                                                    <option value="ammonium-nitrate">
                                                                        {t('ammoniumNitrate', lang)} (34.4% N)
                                                                    </option>
                                                                    <option value="urea">
                                                                        {t('urea', lang)} (46.2% N)
                                                                    </option>
                                                                </select>
                                                            ) : row.key === 'potassium' ? (
                                                                <select
                                                                    value={potassiumFertilizer}
                                                                    onChange={(e) => handlePotassiumFertilizerChange(e.target.value)}
                                                                    disabled={readOnly}
                                                                    className="w-full px-2.5 py-1.5 text-sm bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500 disabled:bg-slate-50 dark:disabled:bg-slate-800/40"
                                                                >
                                                                    <option value="">
                                                                        {loc === 'uk'
                                                                            ? '— Оберіть калійне добриво —'
                                                                            : '— Select potassium fertilizer —'}
                                                                    </option>
                                                                    <option value="potassium-sulfate">
                                                                        {t('potassiumSulfate', lang)} (52% K₂O)
                                                                    </option>
                                                                    <option value="potassium-nitrate">
                                                                        {t('potassiumNitrate', lang)} (46% K₂O · 13.5% N)
                                                                    </option>
                                                                </select>
                                                            ) : row.key === 'phosphorus' ? (
                                                                <span className="text-sm font-medium text-slate-800 dark:text-slate-100">
                                                                    {t('phosphoricAcid', lang)}{' '}
                                                                    <span className="text-xs text-slate-400">(61.6% P₂O₅)</span>
                                                                </span>
                                                            ) : row.key === 'calcium' ? (
                                                                <span className="text-sm font-medium text-slate-800 dark:text-slate-100">
                                                                    {t('calciumNitrate', lang)}{' '}
                                                                    <span className="text-xs text-slate-400">(26.3% CaO · 15.5% N)</span>
                                                                </span>
                                                            ) : (
                                                                <span className="text-sm font-medium text-slate-800 dark:text-slate-100">
                                                                    {t('magnesiumSulfate', lang)}{' '}
                                                                    <span className="text-xs text-slate-400">(16% MgO)</span>
                                                                </span>
                                                            )}
                                                        </td>
                                                        <td className="py-3 px-3 text-right w-56">
                                                            {(() => {
                                                                const isRowDisabled =
                                                                    readOnly ||
                                                                    !setFertigationRates ||
                                                                    (row.key === 'nitrogen' && !nitrogenFertilizer) ||
                                                                    (row.key === 'potassium' && !potassiumFertilizer);
                                                                const suggestedVal = autoFert.suggested[row.key];
                                                                const isOverridden = Boolean(
                                                                    effectiveFertRates.manualOverrides?.[row.key]
                                                                );
                                                                const canResetAuto =
                                                                    !readOnly &&
                                                                    manualMode &&
                                                                    isOverridden &&
                                                                    (row.key === 'nitrogen'
                                                                        ? Boolean(nitrogenFertilizer)
                                                                        : row.key === 'potassium'
                                                                          ? Boolean(potassiumFertilizer)
                                                                          : Boolean(
                                                                                nitrogenFertilizer ||
                                                                                    potassiumFertilizer ||
                                                                                    (remFert.N <= 0.5 && remFert.K2O <= 0.5)
                                                                            )) &&
                                                                    Math.abs(suggestedVal - row.physRate) > 0.05;
                                                                const rowBaseMax =
                                                                    row.key === 'phosphorus' || row.key === 'magnesium'
                                                                        ? 200
                                                                        : 500;
                                                                const rowSliderStep =
                                                                    suggestedVal > 0 && suggestedVal <= 80 ? 1 : 5;
                                                                return (
                                                                    <RateSliderInput
                                                                        variant="compact"
                                                                        min={0}
                                                                        baseMax={rowBaseMax}
                                                                        step={rowSliderStep}
                                                                        inputStep={0.1}
                                                                        autoValue={suggestedVal}
                                                                        disabled={isRowDisabled}
                                                                        highlightInput={row.physRate > 0}
                                                                        value={
                                                                            (row.key === 'nitrogen' &&
                                                                                !nitrogenFertilizer) ||
                                                                            (row.key === 'potassium' &&
                                                                                !potassiumFertilizer)
                                                                                ? ''
                                                                                : row.inputValue
                                                                        }
                                                                        numericValue={isRowDisabled ? 0 : row.physRate}
                                                                        onChange={(raw) =>
                                                                            updateFertRate(row.key, raw)
                                                                        }
                                                                        placeholder={isRowDisabled ? '—' : '0'}
                                                                        ariaLabel={`${row.elementLabel} ${loc === 'uk' ? 'норма кг/га' : 'rate kg/ha'}`}
                                                                        resetAction={
                                                                            canResetAuto ? (
                                                                                <button
                                                                                    type="button"
                                                                                    onClick={() =>
                                                                                        resetFertRateToAuto(row.key)
                                                                                    }
                                                                                    className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 hover:text-emerald-900 dark:hover:text-emerald-200 hover:underline whitespace-nowrap tabular-nums"
                                                                                >
                                                                                    ↺ {loc === 'uk' ? 'Авто' : 'Auto'} (
                                                                                    {formatNum(suggestedVal)})
                                                                                </button>
                                                                            ) : undefined
                                                                        }
                                                                    />
                                                                );
                                                            })()}
                                                        </td>
                                                        <td className="py-3 px-3 text-right whitespace-nowrap">
                                                            {row.totalActive > 0.05 ? (
                                                                <div>
                                                                    <span className="font-bold text-emerald-700 dark:text-emerald-400">
                                                                        {formatNum(row.totalActive)}
                                                                    </span>
                                                                    <span className="text-xs text-slate-400"> кг/га</span>
                                                                    {row.secondaryNote && (
                                                                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                                                                            {row.secondaryNote}
                                                                        </div>
                                                                    )}
                                                                </div>
                                                            ) : (
                                                                <span className="text-slate-300 dark:text-slate-600">—</span>
                                                            )}
                                                        </td>
                                                        <td className="py-3 px-4 text-right whitespace-nowrap font-semibold text-slate-800 dark:text-slate-100">
                                                            {row.physRate > 0 ? (
                                                                formatNum(row.physRate * fieldArea, 0)
                                                            ) : (
                                                                <span className="text-slate-300 dark:text-slate-600 font-normal">—</span>
                                                            )}
                                                        </td>
                                                    </tr>
                                                );
                                            })}
                                        </tbody>
                                    </table>
                                </div>

                                {/* Stage Summary Footer */}
                                <div className="px-4 py-3 bg-slate-50 dark:bg-slate-800/60 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs tabular-nums">
                                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-slate-600 dark:text-slate-300">
                                        <span className="font-bold text-slate-800 dark:text-slate-100">
                                            {loc === 'uk' ? 'Разом фертигація (д.р., кг/га):' : 'Fertigation total (a.i., kg/ha):'}
                                        </span>
                                        <span>N: <strong className="text-slate-900 dark:text-slate-100">{formatNum(fertSupplied.N)}</strong></span>
                                        <span>P₂O₅: <strong className="text-slate-900 dark:text-slate-100">{formatNum(fertSupplied.P2O5)}</strong></span>
                                        <span>K₂O: <strong className="text-slate-900 dark:text-slate-100">{formatNum(fertSupplied.K2O)}</strong></span>
                                        <span>CaO: <strong className="text-slate-900 dark:text-slate-100">{formatNum(fertSupplied.CaO)}</strong></span>
                                        <span>MgO: <strong className="text-slate-900 dark:text-slate-100">{formatNum(fertSupplied.MgO)}</strong></span>
                                    </div>
                                    <div className="font-semibold text-slate-700 dark:text-slate-200">
                                        {loc === 'uk' ? 'Фіз. вага:' : 'Physical:'}{' '}
                                        <strong className="text-slate-900 dark:text-slate-100">
                                            {formatNum(totalFertPhysicalKgPerHa, 0)} кг/га
                                        </strong>
                                    </div>
                                </div>
                            </div>

                            {/* Automatic Tank A / Tank B Split & Compatibility Guard */}
                            {tankAnalysis.activeItems.length > 0 && (
                                <div
                                    className={`rounded-xl border overflow-hidden ${
                                        tankAnalysis.needsTwoTanks
                                            ? 'border-amber-200 dark:border-amber-800/70 bg-white dark:bg-slate-900'
                                            : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900'
                                    }`}
                                >
                                    <div
                                        className={`px-4 py-3 border-b flex flex-wrap items-center justify-between gap-2.5 ${
                                            tankAnalysis.needsTwoTanks
                                                ? 'bg-amber-50/70 dark:bg-amber-950/40 border-amber-200/80 dark:border-amber-800/70'
                                                : 'bg-slate-50/70 dark:bg-slate-800/45 border-slate-200 dark:border-slate-800'
                                        }`}
                                    >
                                        <div className="min-w-0">
                                            <div className="flex flex-wrap items-center gap-2">
                                                <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                                                    {loc === 'uk'
                                                        ? 'Маточні баки (Бак A / Бак B) та контроль сумісності'
                                                        : loc === 'es'
                                                          ? 'Tanques madre (Tanque A / Tanque B) y compatibilidad'
                                                          : 'Stock Tanks (Tank A / Tank B) & Compatibility Guard'}
                                                </h4>
                                                {tankAnalysis.needsTwoTanks ? (
                                                    <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/70 text-rose-700 dark:text-rose-400 text-[11px] font-bold">
                                                        {loc === 'uk'
                                                            ? 'Обов’язкове розділення A / B'
                                                            : 'Split Tank A / B required'}
                                                    </span>
                                                ) : (
                                                    <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/70 text-emerald-700 dark:text-emerald-400 text-[11px] font-semibold">
                                                        ✓{' '}
                                                        {loc === 'uk'
                                                            ? 'Сумісні в одному баку'
                                                            : 'Single-tank compatible'}
                                                    </span>
                                                )}
                                            </div>
                                            <p className="text-[11px] text-slate-600 dark:text-slate-300 mt-0.5">
                                                {tankAnalysis.needsTwoTanks
                                                    ? loc === 'uk'
                                                        ? 'Кальцієві добрива (Бак A) не можна змішувати з фосфатами та сульфатами (Бак B) в одному концентрованому розчині — випадає нерозчинний осад.'
                                                        : 'Calcium fertilizers (Tank A) must not be mixed with phosphates or sulfates (Tank B) in one concentrated stock solution due to precipitation.'
                                                    : loc === 'uk'
                                                      ? 'Усі активні добрива поточного плану не утворюють нерозчинного осаду за матрицею сумісності.'
                                                      : 'All active fertilizers in this plan are free of precipitation conflicts.'}
                                            </p>
                                        </div>

                                        <button
                                            type="button"
                                            onClick={() => setIsCompatibilityModalOpen(true)}
                                            className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800/70 text-xs font-semibold text-slate-700 dark:text-slate-200 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                                        >
                                            {loc === 'uk' ? 'Матриця сумісності' : 'Compatibility matrix'}
                                        </button>
                                    </div>

                                    <div className="p-4 space-y-3">
                                        {tankAnalysis.needsTwoTanks ? (
                                            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 tabular-nums">
                                                {/* Tank A */}
                                                <div className="rounded-xl border border-sky-200 dark:border-sky-800/70 bg-sky-50/40 dark:bg-sky-950/40 p-3.5">
                                                    <div className="flex items-center justify-between gap-2 pb-2 border-b border-sky-200/70 dark:border-sky-800/70">
                                                        <div className="flex items-center gap-2">
                                                            <span className="inline-flex items-center justify-center w-6 h-6 rounded-md bg-sky-600 text-white text-xs font-extrabold">
                                                                A
                                                            </span>
                                                            <div>
                                                                <div className="text-xs font-bold text-slate-900 dark:text-slate-100">
                                                                    {loc === 'uk'
                                                                        ? 'Бак A · Кальцієво-нітратний'
                                                                        : 'Tank A · Calcium & Nitrates'}
                                                                </div>
                                                                <div className="text-[10px] text-slate-500 dark:text-slate-400">
                                                                    {loc === 'uk'
                                                                        ? 'Без фосфатів та сульфатів'
                                                                        : 'No phosphates or sulfates'}
                                                                </div>
                                                            </div>
                                                        </div>
                                                        <span className="text-xs font-bold text-sky-800 dark:text-sky-300">
                                                            {formatNum(
                                                                tankAnalysis.tankA.reduce(
                                                                    (s, i) => s + i.rateKgPerHa,
                                                                    0
                                                                ),
                                                                0
                                                            )}{' '}
                                                            кг/га
                                                        </span>
                                                    </div>
                                                    <ul className="mt-2.5 space-y-1.5">
                                                        {tankAnalysis.tankA.map((item) => (
                                                            <li
                                                                key={item.id}
                                                                className="flex items-center justify-between gap-2 text-xs"
                                                            >
                                                                <span className="text-slate-800 dark:text-slate-100 font-medium truncate">
                                                                    {item.name}{' '}
                                                                    <span className="text-slate-400">
                                                                        ({item.shortFormula})
                                                                    </span>
                                                                </span>
                                                                <span className="font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                                                                    {formatNum(item.rateKgPerHa)} кг/га
                                                                    <span className="text-slate-400 font-normal">
                                                                        {' '}
                                                                        · {formatNum(item.rateKgPerHa * fieldArea, 0)} кг
                                                                    </span>
                                                                </span>
                                                            </li>
                                                        ))}
                                                    </ul>
                                                </div>

                                                {/* Tank B */}
                                                <div className="rounded-xl border border-amber-200 dark:border-amber-800/70 bg-amber-50/40 dark:bg-amber-950/40 p-3.5">
                                                    <div className="flex items-center justify-between gap-2 pb-2 border-b border-amber-200/70 dark:border-amber-800/70">
                                                        <div className="flex items-center gap-2">
                                                            <span className="inline-flex items-center justify-center w-6 h-6 rounded-md bg-amber-600 text-white text-xs font-extrabold">
                                                                B
                                                            </span>
                                                            <div>
                                                                <div className="text-xs font-bold text-slate-900 dark:text-slate-100">
                                                                    {loc === 'uk'
                                                                        ? 'Бак B · Фосфати + Сульфати'
                                                                        : 'Tank B · Phosphates + Sulfates'}
                                                                </div>
                                                                <div className="text-[10px] text-slate-500 dark:text-slate-400">
                                                                    {loc === 'uk'
                                                                        ? 'Кислотний / сульфатний концентрат'
                                                                        : 'Acid / sulfate concentrate'}
                                                                </div>
                                                            </div>
                                                        </div>
                                                        <span className="text-xs font-bold text-amber-800 dark:text-amber-300">
                                                            {formatNum(
                                                                tankAnalysis.tankB.reduce(
                                                                    (s, i) => s + i.rateKgPerHa,
                                                                    0
                                                                ),
                                                                0
                                                            )}{' '}
                                                            кг/га
                                                        </span>
                                                    </div>
                                                    <ul className="mt-2.5 space-y-1.5">
                                                        {tankAnalysis.tankB.map((item) => (
                                                            <li
                                                                key={item.id}
                                                                className="flex items-center justify-between gap-2 text-xs"
                                                            >
                                                                <span className="text-slate-800 dark:text-slate-100 font-medium truncate">
                                                                    {item.name}{' '}
                                                                    <span className="text-slate-400">
                                                                        ({item.shortFormula})
                                                                    </span>
                                                                </span>
                                                                <span className="font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                                                                    {formatNum(item.rateKgPerHa)} кг/га
                                                                    <span className="text-slate-400 font-normal">
                                                                        {' '}
                                                                        · {formatNum(item.rateKgPerHa * fieldArea, 0)} кг
                                                                    </span>
                                                                </span>
                                                            </li>
                                                        ))}
                                                    </ul>
                                                </div>
                                            </div>
                                        ) : (
                                            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-700 dark:text-slate-200 tabular-nums">
                                                {tankAnalysis.activeItems.map((item) => (
                                                    <span
                                                        key={item.id}
                                                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800"
                                                    >
                                                        <span className="font-semibold text-slate-900 dark:text-slate-100">
                                                            {item.shortFormula}
                                                        </span>
                                                        <span className="text-slate-500 dark:text-slate-400">
                                                            {formatNum(item.rateKgPerHa)} кг/га
                                                        </span>
                                                    </span>
                                                ))}
                                            </div>
                                        )}

                                        {/* Explicit Precipitation Warnings */}
                                        {tankAnalysis.incompatiblePairs.length > 0 && (
                                            <div className="rounded-lg bg-rose-50/70 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/70 px-3.5 py-2.5 space-y-1">
                                                <div className="text-[11px] font-bold uppercase tracking-wider text-rose-800 dark:text-rose-300">
                                                    {loc === 'uk'
                                                        ? `Виявлено несумісні пари (${tankAnalysis.incompatiblePairs.length}) — не змішувати в одному баку:`
                                                        : `Incompatible pairs detected (${tankAnalysis.incompatiblePairs.length}) — do not mix:`}
                                                </div>
                                                <ul className="space-y-1 text-xs text-rose-900 dark:text-rose-200">
                                                    {tankAnalysis.incompatiblePairs.map((pair, idx) => (
                                                        <li key={idx}>
                                                            <strong>
                                                                {pair.aName} × {pair.bName}:
                                                            </strong>{' '}
                                                            <span className="text-rose-800 dark:text-rose-300">{pair.reason}</span>
                                                        </li>
                                                    ))}
                                                </ul>
                                            </div>
                                        )}

                                        {tankAnalysis.cautionPairs.length > 0 && (
                                            <div className="rounded-lg bg-amber-50/70 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/70 px-3.5 py-2 text-xs text-amber-900 dark:text-amber-200 space-y-1">
                                                <div className="text-[11px] font-bold uppercase tracking-wider text-amber-800 dark:text-amber-300">
                                                    {loc === 'uk'
                                                        ? 'Обережно при змішуванні:'
                                                        : 'Mixing caution:'}
                                                </div>
                                                {tankAnalysis.cautionPairs.map((pair, idx) => (
                                                    <div key={idx}>
                                                        <strong>
                                                            {pair.aName} + {pair.bName}:
                                                        </strong>{' '}
                                                        {pair.reason}
                                                    </div>
                                                ))}
                                            </div>
                                        )}
                                    </div>
                                </div>
                            )}

                            {/* Weekly Schedule & Chart */}
                            {fertPlan.weeklyPlan.length > 0 ? (
                                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
                                    <div className="px-4 py-3 bg-slate-50/70 dark:bg-slate-800/45 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2.5">
                                        <div className="min-w-0">
                                            <div className="flex flex-wrap items-center gap-2">
                                                <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                                                    {loc === 'uk'
                                                        ? 'Тижневий розподіл фертигації (кг/га фіз. ваги)'
                                                        : loc === 'es'
                                                          ? 'Distribución semanal de fertirrigación (kg/ha peso fís.)'
                                                          : 'Weekly Fertigation Schedule (kg/ha physical)'}
                                                </h4>
                                                {isCustomWeekly && (
                                                    <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/70 text-emerald-700 dark:text-emerald-400 text-[11px] font-semibold">
                                                        {loc === 'uk'
                                                            ? 'Ручний розподіл'
                                                            : loc === 'es'
                                                              ? 'Edición manual'
                                                              : 'Custom schedule'}
                                                    </span>
                                                )}
                                            </div>
                                            {canEditWeekly && scheduleTab === 'table' && (
                                                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                                                    {loc === 'uk'
                                                        ? 'Натисніть будь-яку клітинку, щоб скоригувати норму на тиждень — сезонні підсумки та баланс оновляться автоматично.'
                                                        : loc === 'es'
                                                          ? 'Pulsa cualquier celda para ajustar la dosis semanal; los totales y el balance se actualizan al instante.'
                                                          : 'Click any cell to adjust weekly doses — seasonal totals and nutrient balance update live.'}
                                                </p>
                                            )}
                                        </div>

                                        <div className="flex flex-wrap items-center gap-2">
                                            {canEditWeekly && scheduleTab === 'table' && (
                                                <>
                                                    <button
                                                        type="button"
                                                        onClick={handleAddWeeklyRow}
                                                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800/70 hover:border-slate-300 dark:hover:border-slate-600 text-slate-700 dark:text-slate-200 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
                                                    >
                                                        <span>+</span>
                                                        <span>
                                                            {loc === 'uk'
                                                                ? 'Тиждень'
                                                                : loc === 'es'
                                                                  ? 'Semana'
                                                                  : 'Week'}
                                                        </span>
                                                    </button>
                                                    {isCustomWeekly && cultureKey && (
                                                        <button
                                                            type="button"
                                                            onClick={handleResetWeeklyToTemplate}
                                                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50/70 dark:bg-emerald-950/40 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 text-emerald-700 dark:text-emerald-400 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
                                                        >
                                                            <span>↺</span>
                                                            <span>
                                                                {loc === 'uk'
                                                                    ? 'За шаблоном'
                                                                    : loc === 'es'
                                                                      ? 'Por plantilla'
                                                                      : 'Reset to template'}
                                                            </span>
                                                        </button>
                                                    )}
                                                </>
                                            )}

                                            <div className="inline-flex items-center p-0.5 bg-slate-200/70 dark:bg-slate-700 rounded-lg text-xs font-semibold">
                                                <button
                                                    type="button"
                                                    onClick={() => setScheduleTab('table')}
                                                    className={`px-3 py-1 rounded-md transition-colors cursor-pointer ${
                                                        scheduleTab === 'table'
                                                            ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                                                            : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                                                    }`}
                                                >
                                                    {loc === 'uk' ? 'Таблиця' : loc === 'es' ? 'Tabla' : 'Table'}
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={() => setScheduleTab('chart')}
                                                    className={`px-3 py-1 rounded-md transition-colors cursor-pointer ${
                                                        scheduleTab === 'chart'
                                                            ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                                                            : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                                                    }`}
                                                >
                                                    {loc === 'uk' ? 'Графік' : loc === 'es' ? 'Gráfico' : 'Chart'}
                                                </button>
                                            </div>
                                        </div>
                                    </div>

                                    {scheduleTab === 'table' ? (
                                        <div className="overflow-x-auto">
                                            <table className="w-full text-xs text-left border-collapse tabular-nums">
                                                <thead>
                                                    <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/40 dark:bg-slate-800/45 text-slate-500 dark:text-slate-400 font-semibold">
                                                        <th className="py-2.5 px-4 whitespace-nowrap">
                                                            {loc === 'uk' ? 'Тиждень' : loc === 'es' ? 'Semana' : 'Week'}
                                                        </th>
                                                        {formData.sowingDate && (
                                                            <th className="py-2.5 px-3 whitespace-nowrap">
                                                                {loc === 'uk' ? 'Дати' : loc === 'es' ? 'Fechas' : 'Dates'}
                                                            </th>
                                                        )}
                                                        <th className="py-2.5 px-2.5 text-right">
                                                            <span>{nFertName}</span>
                                                            {tankAnalysis.needsTwoTanks && (
                                                                <span className="ml-1 inline-flex items-center px-1 rounded bg-sky-100 dark:bg-sky-900/45 text-sky-800 dark:text-sky-300 text-[10px] font-bold">
                                                                    A
                                                                </span>
                                                            )}
                                                        </th>
                                                        <th className="py-2.5 px-2.5 text-right">
                                                            <span>{t('phosphoricAcid', lang)}</span>
                                                            {tankAnalysis.needsTwoTanks && (
                                                                <span className="ml-1 inline-flex items-center px-1 rounded bg-amber-100 dark:bg-amber-900/45 text-amber-800 dark:text-amber-300 text-[10px] font-bold">
                                                                    B
                                                                </span>
                                                            )}
                                                        </th>
                                                        <th className="py-2.5 px-2.5 text-right">
                                                            <span>{kFertName}</span>
                                                            {tankAnalysis.needsTwoTanks && (
                                                                <span
                                                                    className={`ml-1 inline-flex items-center px-1 rounded text-[10px] font-bold ${
                                                                        keyTankMap.potassium === 'A'
                                                                            ? 'bg-sky-100 dark:bg-sky-900/45 text-sky-800 dark:text-sky-300'
                                                                            : 'bg-amber-100 dark:bg-amber-900/45 text-amber-800 dark:text-amber-300'
                                                                    }`}
                                                                >
                                                                    {keyTankMap.potassium}
                                                                </span>
                                                            )}
                                                        </th>
                                                        <th className="py-2.5 px-2.5 text-right">
                                                            <span>{t('calciumNitrate', lang)}</span>
                                                            {tankAnalysis.needsTwoTanks && (
                                                                <span className="ml-1 inline-flex items-center px-1 rounded bg-sky-100 dark:bg-sky-900/45 text-sky-800 dark:text-sky-300 text-[10px] font-bold">
                                                                    A
                                                                </span>
                                                            )}
                                                        </th>
                                                        <th className="py-2.5 px-3 text-right">
                                                            <span>{t('magnesiumSulfate', lang)}</span>
                                                            {tankAnalysis.needsTwoTanks && (
                                                                <span className="ml-1 inline-flex items-center px-1 rounded bg-amber-100 dark:bg-amber-900/45 text-amber-800 dark:text-amber-300 text-[10px] font-bold">
                                                                    B
                                                                </span>
                                                            )}
                                                        </th>
                                                        {canEditWeekly && (
                                                            <th className="py-2.5 pr-3 w-8" aria-label={loc === 'uk' ? 'Дії' : 'Actions'} />
                                                        )}
                                                    </tr>
                                                </thead>
                                                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                                                    {fertPlan.weeklyPlan.map((w) => {
                                                        const weeklyCols: {
                                                            key: FertRateKey;
                                                            label: string;
                                                            val: number;
                                                            disabled: boolean;
                                                        }[] = [
                                                            {
                                                                key: 'nitrogen',
                                                                label: nFertName,
                                                                val: w.nitrogen,
                                                                disabled: !nitrogenFertilizer,
                                                            },
                                                            {
                                                                key: 'phosphorus',
                                                                label: t('phosphoricAcid', lang),
                                                                val: w.phosphorus,
                                                                disabled: false,
                                                            },
                                                            {
                                                                key: 'potassium',
                                                                label: kFertName,
                                                                val: w.potassium,
                                                                disabled: !potassiumFertilizer,
                                                            },
                                                            {
                                                                key: 'calcium',
                                                                label: t('calciumNitrate', lang),
                                                                val: w.calcium,
                                                                disabled: false,
                                                            },
                                                            {
                                                                key: 'magnesium',
                                                                label: t('magnesiumSulfate', lang),
                                                                val: w.magnesium,
                                                                disabled: false,
                                                            },
                                                        ];

                                                        const weekHasCa = w.calcium > 0.05;
                                                        const weekHasB =
                                                            w.phosphorus > 0.05 ||
                                                            w.magnesium > 0.05 ||
                                                            (!isKNO3 && Boolean(potassiumFertilizer) && w.potassium > 0.05);
                                                        const weekNeedsSplitAB =
                                                            tankAnalysis.needsTwoTanks && weekHasCa && weekHasB;

                                                        return (
                                                            <tr key={w.week} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/70 transition-colors">
                                                                <td className="py-1.5 px-4 font-bold text-slate-800 dark:text-slate-100 whitespace-nowrap">
                                                                    <div className="inline-flex items-center gap-1.5">
                                                                        <span>
                                                                            {loc === 'uk'
                                                                                ? `Тиждень ${w.week}`
                                                                                : loc === 'es'
                                                                                  ? `Semana ${w.week}`
                                                                                  : `Week ${w.week}`}
                                                                        </span>
                                                                        {weekNeedsSplitAB && (
                                                                            <span
                                                                                title={
                                                                                    loc === 'uk'
                                                                                        ? 'На цьому тижні є кальцій (Бак A) і фосфати/сульфати (Бак B) — подавайте через окремі баки або в різні поливи.'
                                                                                        : 'This week includes both Calcium (Tank A) and Phosphates/Sulfates (Tank B) — inject via separate tanks or separate irrigations.'
                                                                                }
                                                                                className="inline-flex items-center px-1.5 py-0.5 rounded bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-700/80 text-amber-800 dark:text-amber-300 text-[10px] font-extrabold"
                                                                            >
                                                                                A+B
                                                                            </span>
                                                                        )}
                                                                    </div>
                                                                </td>
                                                                {formData.sowingDate && (
                                                                    <td className="py-1.5 px-3 text-slate-500 dark:text-slate-400 whitespace-nowrap">
                                                                        {getWeekDateRange(formData.sowingDate, w.week, lang)}
                                                                    </td>
                                                                )}
                                                                {weeklyCols.map((col, colIdx) => {
                                                                    const isEditingThis =
                                                                        editingWeeklyCell?.week === w.week &&
                                                                        editingWeeklyCell?.key === col.key;
                                                                    const displayStr = isEditingThis
                                                                        ? editingWeeklyCell.raw
                                                                        : col.val > 0.05
                                                                          ? formatNum(col.val)
                                                                          : '';

                                                                    if (!canEditWeekly) {
                                                                        return (
                                                                            <td
                                                                                key={col.key}
                                                                                className={`py-2 ${colIdx === weeklyCols.length - 1 ? 'px-3' : 'px-2.5'} text-right text-slate-800 dark:text-slate-100`}
                                                                            >
                                                                                {col.val > 0.05 ? formatNum(col.val) : '—'}
                                                                            </td>
                                                                        );
                                                                    }

                                                                    return (
                                                                        <td
                                                                            key={col.key}
                                                                            className={`py-1.5 ${colIdx === weeklyCols.length - 1 ? 'px-3' : 'px-2.5'} text-right`}
                                                                        >
                                                                            <input
                                                                                type="text"
                                                                                inputMode="decimal"
                                                                                disabled={col.disabled}
                                                                                value={col.disabled ? '' : displayStr}
                                                                                placeholder={col.disabled ? '—' : '0'}
                                                                                title={
                                                                                    col.disabled
                                                                                        ? loc === 'uk'
                                                                                            ? 'Спочатку оберіть добриво у таблиці вище'
                                                                                            : 'Select this fertilizer in the table above first'
                                                                                        : `${col.label} · ${loc === 'uk' ? 'Тиждень' : 'Week'} ${w.week} (кг/га)`
                                                                                }
                                                                                aria-label={`${col.label}, ${loc === 'uk' ? 'Тиждень' : 'Week'} ${w.week}`}
                                                                                onFocus={(e) => {
                                                                                    setEditingWeeklyCell({
                                                                                        week: w.week,
                                                                                        key: col.key,
                                                                                        raw: col.val > 0.05 ? formatNum(col.val) : '',
                                                                                    });
                                                                                    e.currentTarget.select();
                                                                                }}
                                                                                onChange={(e) =>
                                                                                    handleWeeklyCellChange(w.week, col.key, e.target.value)
                                                                                }
                                                                                onBlur={() => setEditingWeeklyCell(null)}
                                                                                onKeyDown={(e) => {
                                                                                    if (e.key === 'Enter') {
                                                                                        e.currentTarget.blur();
                                                                                    }
                                                                                }}
                                                                                className={`w-[4.75rem] text-right tabular-nums px-2 py-1 rounded-lg border text-xs transition-colors focus:outline-none ${
                                                                                    col.disabled
                                                                                        ? 'border-transparent bg-slate-50/70 dark:bg-slate-800/45 text-slate-300 dark:text-slate-600 cursor-not-allowed'
                                                                                        : col.val > 0.05
                                                                                          ? 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 font-semibold text-slate-900 dark:text-slate-100 hover:border-emerald-400 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20'
                                                                                          : 'border-slate-200/70 dark:border-slate-800 bg-slate-50/40 dark:bg-slate-800/45 text-slate-500 dark:text-slate-400 hover:border-slate-300 dark:hover:border-slate-600 hover:bg-white dark:hover:bg-slate-800 focus:border-emerald-500 focus:bg-white dark:focus:bg-slate-900 focus:text-slate-900 dark:focus:text-slate-100 focus:ring-2 focus:ring-emerald-500/20'
                                                                                }`}
                                                                            />
                                                                        </td>
                                                                    );
                                                                })}
                                                                {canEditWeekly && (
                                                                    <td className="py-1.5 pr-3 text-right">
                                                                        {fertPlan.weeklyPlan.length > 1 && (
                                                                            <button
                                                                                type="button"
                                                                                onClick={() => handleRemoveWeeklyRow(w.week)}
                                                                                title={
                                                                                    loc === 'uk'
                                                                                        ? `Видалити тиждень ${w.week}`
                                                                                        : `Remove week ${w.week}`
                                                                                }
                                                                                aria-label={
                                                                                    loc === 'uk'
                                                                                        ? `Видалити тиждень ${w.week}`
                                                                                        : `Remove week ${w.week}`
                                                                                }
                                                                                className="w-6 h-6 inline-flex items-center justify-center rounded-md text-slate-400 hover:text-rose-600 dark:hover:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/60 transition-colors cursor-pointer"
                                                                            >
                                                                                ×
                                                                            </button>
                                                                        )}
                                                                    </td>
                                                                )}
                                                            </tr>
                                                        );
                                                    })}
                                                </tbody>
                                                <tfoot>
                                                    <tr className="border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 font-bold text-slate-900 dark:text-slate-100">
                                                        <td className="py-2.5 px-4" colSpan={formData.sowingDate ? 2 : 1}>
                                                            {loc === 'uk'
                                                                ? 'Всього (кг/га)'
                                                                : loc === 'es'
                                                                  ? 'Total (kg/ha)'
                                                                  : 'Total (kg/ha)'}
                                                        </td>
                                                        <td className="py-2.5 px-2.5 text-right">{formatNum(nRatePhys)}</td>
                                                        <td className="py-2.5 px-2.5 text-right">{formatNum(pRatePhys)}</td>
                                                        <td className="py-2.5 px-2.5 text-right">{formatNum(kRatePhys)}</td>
                                                        <td className="py-2.5 px-2.5 text-right">{formatNum(caRatePhys)}</td>
                                                        <td className="py-2.5 px-3 text-right">{formatNum(mgRatePhys)}</td>
                                                        {canEditWeekly && <td className="pr-3" />}
                                                    </tr>
                                                    <tr className="border-t border-slate-100 dark:border-slate-800/80 bg-emerald-50/40 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 font-semibold">
                                                        <td className="py-2 px-4 text-[11px]" colSpan={formData.sowingDate ? 2 : 1}>
                                                            {loc === 'uk'
                                                                ? `На поле (${formatNum(fieldArea)} га), кг`
                                                                : loc === 'es'
                                                                  ? `Total parcela (${formatNum(fieldArea)} ha), kg`
                                                                  : `Field total (${formatNum(fieldArea)} ha), kg`}
                                                        </td>
                                                        <td className="py-2 px-2.5 text-right text-[11px]">
                                                            {nRatePhys > 0.05 ? formatNum(nRatePhys * fieldArea, 0) : '—'}
                                                        </td>
                                                        <td className="py-2 px-2.5 text-right text-[11px]">
                                                            {pRatePhys > 0.05 ? formatNum(pRatePhys * fieldArea, 0) : '—'}
                                                        </td>
                                                        <td className="py-2 px-2.5 text-right text-[11px]">
                                                            {kRatePhys > 0.05 ? formatNum(kRatePhys * fieldArea, 0) : '—'}
                                                        </td>
                                                        <td className="py-2 px-2.5 text-right text-[11px]">
                                                            {caRatePhys > 0.05 ? formatNum(caRatePhys * fieldArea, 0) : '—'}
                                                        </td>
                                                        <td className="py-2 px-3 text-right text-[11px]">
                                                            {mgRatePhys > 0.05 ? formatNum(mgRatePhys * fieldArea, 0) : '—'}
                                                        </td>
                                                        {canEditWeekly && <td className="pr-3" />}
                                                    </tr>
                                                </tfoot>
                                            </table>
                                        </div>
                                    ) : (
                                        <div className="p-4">
                                            <FertigationChart
                                                data={fertPlan.weeklyPlan}
                                                labels={chartLabels}
                                                fieldArea={fieldArea}
                                                lang={lang}
                                                sowingDate={formData.sowingDate}
                                            />
                                        </div>
                                    )}
                                </div>
                            ) : (
                                <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-800/45 px-4 py-6 text-center text-xs text-slate-500 dark:text-slate-400 space-y-3">
                                    <p>
                                        {!cultureKey
                                            ? loc === 'uk'
                                                ? 'Сезонні норми фертигації розраховано вище. Для цієї культури ще не задано шаблон тижневого розподілу.'
                                                : 'Seasonal fertigation rates are calculated above. No weekly distribution template is configured for this crop yet.'
                                            : loc === 'uk'
                                              ? 'Оберіть азотне та/або калійне добриво у таблиці вище, щоб автоматично розрахувати сезонні норми та сформувати тижневий графік.'
                                              : 'Select nitrogen and/or potassium fertilizers above to auto-calculate seasonal rates and generate the weekly schedule.'}
                                    </p>
                                    {canEditWeekly && !cultureKey && totalFertPhysicalKgPerHa > 0.05 && (
                                        <button
                                            type="button"
                                            onClick={handleCreateCustomWeeklyFromSeasonal}
                                            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold transition-colors cursor-pointer"
                                        >
                                            <span>+</span>
                                            <span>
                                                {loc === 'uk'
                                                    ? 'Створити тижневий розподіл вручну'
                                                    : loc === 'es'
                                                      ? 'Crear distribución semanal manual'
                                                      : 'Create custom weekly schedule'}
                                            </span>
                                        </button>
                                    )}
                                </div>
                            )}
                        </>
                    )}
                </div>
            )}

            <CompatibilityModal
                isOpen={isCompatibilityModalOpen}
                onClose={() => setIsCompatibilityModalOpen(false)}
                nitrogenFertilizerName={nFertName}
                potassiumFertilizerName={kFertName}
                lang={lang}
            />

            <AddCatalogFertilizerModal
                isOpen={isAddStarterModalOpen}
                onClose={() => setIsAddStarterModalOpen(false)}
                onSaved={(newItem) => {
                    setCatalog(loadCatalogFromStorage());
                    const prevElements = getStarterElements(springFertilizer);
                    const next: SpringFertilizer = {
                        ...springFertilizer,
                        enabled: true,
                        catalogId: newItem.id,
                        name: newItem.name,
                        n: String(newItem.composition.n || 0),
                        p: String(newItem.composition.p2o5 || 0),
                        k: String(newItem.composition.k2o || 0),
                        ca: String(newItem.composition.cao || 0),
                        mg: String(newItem.composition.mgo || 0),
                        isManualRate: false,
                    };
                    setSpringFertilizer(next);
                    setSpringFertilizerRate(computeStarterAuto(next).rate);
                    const affected = Array.from(
                        new Set<NutrientElementKey>([...prevElements, ...getStarterElements(next)])
                    );
                    if (affected.length > 0) {
                        onStarterInteraction?.(affected);
                    }
                    setIsAddStarterModalOpen(false);
                }}
                role="starter"
                initialComposition={{
                    n: parseFloat(springFertilizer.n || '0') || 0,
                    p2o5: parseFloat(springFertilizer.p || '0') || 0,
                    k2o: parseFloat(springFertilizer.k || '0') || 0,
                    cao: parseFloat(springFertilizer.ca || '0') || 0,
                    mgo: parseFloat(springFertilizer.mg || '0') || 0,
                }}
                mandatoryReason={addStarterModalReason}
                lang={lang}
            />
        </div>
    );
};
