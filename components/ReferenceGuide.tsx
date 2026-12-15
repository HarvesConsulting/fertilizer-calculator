import React, { useEffect, useMemo, useState } from 'react';
import {
    AMENDMENTS,
    AMENDMENT_EFFECTS,
    SIMPLE_FERTILIZERS,
} from '../constants';
import { Language, t } from '../i18n';
import { calculateNutrientNeeds } from '../utils/nutrientCalculations';
import { isNonIrrigatedTopdressingCrop } from '../utils/fertigationCalculator';
import {
    getEffectiveCultureParams,
    getEffectiveSoilUtilization,
    type FertigationRatioSettings,
} from '../utils/fertigationSettings';
import {
    addCustomCrop,
    createDefaultSchedule,
    DEFAULT_NITROGEN_MINERALIZATION,
    deleteCustomCrop,
    getEffectiveBaseCultureParams,
    getEffectiveCultures,
    getEffectiveSchedule,
    getGrowthStageBadgeClass,
    getGrowthStageLabel,
    getSchedulesForCulture,
    GROWTH_STAGE_KEYS,
    hasAnyCropReferenceModifications,
    inferDefaultGrowthStage,
    isCropModified,
    isCustomCrop,
    resetAllCropReferences,
    resetCropToDefaults,
    saveCropReferenceChanges,
    type CropScheduleData,
    type CropScheduleDistributionRow,
    type GrowthStageKey,
} from '../utils/cropReferenceStorage';

interface ReferenceGuideProps {
    lang: Language;
    onSelectCulture?: (cultureKey: string) => void;
    ratioSettings?: FertigationRatioSettings;
    onCropReferencesChange?: (editedCropKey?: string, ratiosUpdated?: boolean) => void;
}

type RefTab = 'crops' | 'methodology' | 'fertilizers';
type CropSubView = 'detail' | 'matrix';
type ScheduleNutrientCol = 'N' | 'P' | 'K' | 'Ca' | 'Mg';

interface EditableScheduleRow {
    phase: GrowthStageKey;
    N: string;
    P: string;
    K: string;
    Ca: string;
    Mg: string;
}

const COMPLEX_PRESETS = [
    { nameKey: 'nitroammophoskaButton' as const, category: 'basic', n: 16, p2o5: 16, k2o: 16, cao: 0, mgo: 0 },
    { nameKey: 'chickenManureButton' as const, category: 'basic', n: 2, p2o5: 2, k2o: 1, cao: 2.4, mgo: 0.2 },
    { nameKey: 'diammophoskaButton' as const, category: 'both', n: 9, p2o5: 25, k2o: 25, cao: 0, mgo: 0 },
    { nameKey: 'yaraMilaButton' as const, category: 'starter', n: 11, p2o5: 11, k2o: 21, cao: 0, mgo: 2.6 },
    { nameKey: 'rosafertButton' as const, category: 'starter', n: 12, p2o5: 12, k2o: 17, cao: 4.3, mgo: 2 },
];

const FERTIGATION_FERTILIZERS = [
    { key: 'ammoniumNitrate', nutrient: 'N', pct: '34.4%' },
    { key: 'urea', nutrient: 'N', pct: '46.2%' },
    { key: 'phosphoricAcid', nutrient: 'P₂O₅', pct: '61.6%' },
    { key: 'potassiumSulfate', nutrient: 'K₂O', pct: '52%' },
    { key: 'potassiumNitrate', nutrient: 'K₂O (+N)', pct: '46% K₂O + 13.5% N' },
    { key: 'calciumNitrate', nutrient: 'CaO (+N)', pct: '26.3% CaO + 15.5% N' },
    { key: 'magnesiumSulfate', nutrient: 'MgO', pct: '16%' },
] as const;

function formatCoeff(val: number): string {
    return Number.isFinite(val) ? val.toFixed(2) : '0.00';
}

function formatUtilPct(fraction: number): string {
    const pct = Math.round(fraction * 10000) / 100;
    return `${pct}%`;
}

function parseLocaleNum(raw: string, fallback = 0): number {
    const normalized = raw.trim().replace(',', '.');
    if (!normalized) return fallback;
    const parsed = parseFloat(normalized);
    if (!Number.isFinite(parsed) || parsed < 0) return fallback;
    return parsed;
}

function roundPctDisplay(val: number): string {
    const pct = Math.round(val * 1000) / 10;
    return Number.isInteger(pct) ? String(pct) : String(pct);
}

export const ReferenceGuide: React.FC<ReferenceGuideProps> = ({
    lang,
    onSelectCulture,
    ratioSettings,
    onCropReferencesChange,
}) => {
    const [activeTab, setActiveTab] = useState<RefTab>('crops');
    const [cropSubView, setCropSubView] = useState<CropSubView>('detail');
    const [searchQuery, setSearchQuery] = useState('');
    const [refRevision, setRefRevision] = useState(0);

    const effectiveCultures = useMemo(() => getEffectiveCultures(), [refRevision]);

    const [selectedCropKey, setSelectedCropKey] = useState<string>(
        () => getEffectiveCultures()[0]?.key || 'Томат'
    );
    const [selectedScheduleVariant, setSelectedScheduleVariant] = useState<string>('');

    // Feedback & confirmation states
    const [statusBanner, setStatusBanner] = useState<string | null>(null);
    const [confirmAction, setConfirmAction] = useState<'resetCrop' | 'deleteCrop' | 'resetAll' | null>(null);

    // Edit mode states
    const [isEditing, setIsEditing] = useState(false);
    const [editName, setEditName] = useState('');
    const [editNitrogenFactor, setEditNitrogenFactor] = useState('');
    const [editPhosphorusFactor, setEditPhosphorusFactor] = useState('');
    const [editPotassiumFactor, setEditPotassiumFactor] = useState('');
    const [editCalciumRemovalFactor, setEditCalciumRemovalFactor] = useState('');
    const [editMagnesiumRemovalFactor, setEditMagnesiumRemovalFactor] = useState('');
    const [editNitrogenMineralization, setEditNitrogenMineralization] = useState(String(DEFAULT_NITROGEN_MINERALIZATION));
    const [editScheduleRows, setEditScheduleRows] = useState<EditableScheduleRow[] | null>(null);
    const [editCreatedNewSchedule, setEditCreatedNewSchedule] = useState(false);
    const [editError, setEditError] = useState<string | null>(null);

    // Add custom crop panel
    const [isAddCropOpen, setIsAddCropOpen] = useState(false);
    const [newCropName, setNewCropName] = useState('');
    const [newCropN, setNewCropN] = useState('3.00');
    const [newCropP, setNewCropP] = useState('1.10');
    const [newCropK, setNewCropK] = useState('4.20');
    const [newCropCa, setNewCropCa] = useState('2.00');
    const [newCropMg, setNewCropMg] = useState('0.60');
    const [newCropNMin, setNewCropNMin] = useState(String(DEFAULT_NITROGEN_MINERALIZATION));
    const [newCropWithSchedule, setNewCropWithSchedule] = useState(true);
    const [newCropWeeks, setNewCropWeeks] = useState('10');
    const [newCropError, setNewCropError] = useState<string | null>(null);

    // Interactive sandbox values for the live worked example
    const [sampleYield, setSampleYield] = useState<string>('100');
    const [sampleN, setSampleN] = useState<string>('5');
    const [sampleK, setSampleK] = useState<string>('100');
    const [sampleP, setSampleP] = useState<string>('25');
    const [sampleCa, setSampleCa] = useState<string>('2000');
    const [sampleMg, setSampleMg] = useState<string>('100');
    const [sampleCec, setSampleCec] = useState<string>('15');
    const [samplePh, setSamplePh] = useState<string>('7.0');

    useEffect(() => {
        if (!statusBanner) return;
        const timer = window.setTimeout(() => setStatusBanner(null), 4000);
        return () => window.clearTimeout(timer);
    }, [statusBanner]);

    const filteredCultures = useMemo(() => {
        const q = searchQuery.trim().toLowerCase();
        if (!q) return effectiveCultures;
        return effectiveCultures.filter(
            (c) =>
                c.name[lang].toLowerCase().includes(q) ||
                c.key.toLowerCase().includes(q) ||
                c.name.uk.toLowerCase().includes(q) ||
                c.name.en.toLowerCase().includes(q)
        );
    }, [searchQuery, lang, effectiveCultures]);

    const activeCrop = useMemo(
        () => effectiveCultures.find((c) => c.key === selectedCropKey) || effectiveCultures[0],
        [selectedCropKey, effectiveCultures]
    );

    const activeBaseParams = useMemo(
        () => (activeCrop ? getEffectiveBaseCultureParams(activeCrop.key) : undefined),
        [activeCrop, refRevision]
    );

    const activeParams = useMemo(() => {
        if (!activeCrop) return undefined;
        return getEffectiveCultureParams(activeCrop.key, ratioSettings) || activeBaseParams;
    }, [activeCrop, ratioSettings, activeBaseParams]);

    const availableSchedules = useMemo(
        () => (activeCrop ? getSchedulesForCulture(activeCrop.key) : []),
        [activeCrop, refRevision]
    );

    const activeScheduleKey = useMemo(() => {
        if (availableSchedules.length === 0) return null;
        const found = availableSchedules.find((s) => s.scheduleKey === selectedScheduleVariant);
        return found ? found.scheduleKey : availableSchedules[0].scheduleKey;
    }, [availableSchedules, selectedScheduleVariant]);

    const activeSchedule = useMemo(
        () => (activeScheduleKey ? getEffectiveSchedule(activeScheduleKey) : null),
        [activeScheduleKey, refRevision]
    );

    const soilUtil = useMemo(() => getEffectiveSoilUtilization(ratioSettings), [ratioSettings]);

    const exampleCalc = useMemo(() => {
        if (!activeCrop) return null;
        return calculateNutrientNeeds(
            {
                culture: activeCrop.key,
                plannedYield: sampleYield || '0',
                sowingDate: '',
                fieldArea: '1',
                fieldName: '',
                nitrogenAnalysis: sampleN || '0',
                ph: samplePh || '7.0',
                phosphorus: sampleP || '0',
                potassium: sampleK || '0',
                calcium: sampleCa || '0',
                magnesium: sampleMg || '0',
                cec: sampleCec || '0',
                amendment: '',
            },
            ratioSettings
        );
    }, [activeCrop, sampleYield, sampleN, sampleK, sampleP, sampleCa, sampleMg, sampleCec, samplePh, ratioSettings, refRevision]);

    const scheduleTotals = useMemo(() => {
        if (!activeSchedule) return null;
        return activeSchedule.distribution.reduce(
            (acc, row) => ({
                N: acc.N + row.N,
                P: acc.P + row.P,
                K: acc.K + row.K,
                Ca: acc.Ca + row.Ca,
                Mg: acc.Mg + row.Mg,
            }),
            { N: 0, P: 0, K: 0, Ca: 0, Mg: 0 }
        );
    }, [activeSchedule]);

    const editScheduleTotals = useMemo(() => {
        if (!editScheduleRows) return null;
        return editScheduleRows.reduce(
            (acc, row) => ({
                N: acc.N + parseLocaleNum(row.N, 0),
                P: acc.P + parseLocaleNum(row.P, 0),
                K: acc.K + parseLocaleNum(row.K, 0),
                Ca: acc.Ca + parseLocaleNum(row.Ca, 0),
                Mg: acc.Mg + parseLocaleNum(row.Mg, 0),
            }),
            { N: 0, P: 0, K: 0, Ca: 0, Mg: 0 }
        );
    }, [editScheduleRows]);

    const handlePickCrop = (key: string) => {
        setSelectedCropKey(key);
        setSelectedScheduleVariant('');
        setIsEditing(false);
        setConfirmAction(null);
        setEditError(null);
    };

    const startEditingCurrentCrop = (scheduleKeyOverride?: string) => {
        if (!activeCrop || !activeBaseParams) return;
        const targetSchedKey = scheduleKeyOverride ?? activeScheduleKey;
        const sched = targetSchedKey ? getEffectiveSchedule(targetSchedKey) : null;

        setEditName(activeCrop.name[lang]);
        setEditNitrogenFactor(String(activeBaseParams.nitrogenFactor));
        setEditPhosphorusFactor(String(activeBaseParams.phosphorusFactor));
        setEditPotassiumFactor(String(activeBaseParams.potassiumFactor));
        setEditCalciumRemovalFactor(String(activeBaseParams.calciumRemovalFactor));
        setEditMagnesiumRemovalFactor(String(activeBaseParams.magnesiumRemovalFactor));
        setEditNitrogenMineralization(
            String(activeBaseParams.nitrogenMineralization ?? DEFAULT_NITROGEN_MINERALIZATION)
        );
        setEditScheduleRows(
            sched
                ? sched.distribution.map((row, idx) => ({
                      phase: row.phase ?? inferDefaultGrowthStage(idx, sched.distribution.length),
                      N: roundPctDisplay(row.N),
                      P: roundPctDisplay(row.P),
                      K: roundPctDisplay(row.K),
                      Ca: roundPctDisplay(row.Ca),
                      Mg: roundPctDisplay(row.Mg),
                  }))
                : null
        );
        setEditCreatedNewSchedule(false);
        setEditError(null);
        setConfirmAction(null);
        setIsEditing(true);
    };

    const handleSwitchScheduleVariant = (nextKey: string) => {
        setSelectedScheduleVariant(nextKey);
        if (isEditing) {
            const sched = getEffectiveSchedule(nextKey);
            setEditScheduleRows(
                sched
                    ? sched.distribution.map((row, idx) => ({
                          phase: row.phase ?? inferDefaultGrowthStage(idx, sched.distribution.length),
                          N: roundPctDisplay(row.N),
                          P: roundPctDisplay(row.P),
                          K: roundPctDisplay(row.K),
                          Ca: roundPctDisplay(row.Ca),
                          Mg: roundPctDisplay(row.Mg),
                      }))
                    : null
            );
            setEditCreatedNewSchedule(false);
        }
    };

    const handleCancelEdit = () => {
        setIsEditing(false);
        setEditError(null);
        setConfirmAction(null);
    };

    const handleSaveEdit = () => {
        if (!activeCrop || !activeBaseParams) return;
        const trimmedName = editName.trim();
        if (!trimmedName) {
            setEditError(t('refCropNameRequired', lang));
            return;
        }

        const nFactor = parseLocaleNum(editNitrogenFactor, activeBaseParams.nitrogenFactor);
        const pFactor = parseLocaleNum(editPhosphorusFactor, activeBaseParams.phosphorusFactor);
        const kFactor = parseLocaleNum(editPotassiumFactor, activeBaseParams.potassiumFactor);
        const caRemFactor = parseLocaleNum(editCalciumRemovalFactor, activeBaseParams.calciumRemovalFactor);
        const mgRemFactor = parseLocaleNum(editMagnesiumRemovalFactor, activeBaseParams.magnesiumRemovalFactor);
        const nMineralization = parseLocaleNum(
            editNitrogenMineralization,
            activeBaseParams.nitrogenMineralization ?? DEFAULT_NITROGEN_MINERALIZATION
        );

        let nextSchedule: CropScheduleData | null = null;
        if (editScheduleRows && editScheduleRows.length > 0) {
            const distribution: CropScheduleDistributionRow[] = editScheduleRows.map((row) => ({
                phase: row.phase,
                N: Math.round((parseLocaleNum(row.N, 0) / 100) * 10000) / 10000,
                P: Math.round((parseLocaleNum(row.P, 0) / 100) * 10000) / 10000,
                K: Math.round((parseLocaleNum(row.K, 0) / 100) * 10000) / 10000,
                Ca: Math.round((parseLocaleNum(row.Ca, 0) / 100) * 10000) / 10000,
                Mg: Math.round((parseLocaleNum(row.Mg, 0) / 100) * 10000) / 10000,
            }));
            nextSchedule = {
                weeks: distribution.map((_, idx) => idx + 1),
                distribution,
            };
        }

        saveCropReferenceChanges({
            cultureKey: activeCrop.key,
            displayName: trimmedName,
            lang,
            params: {
                nitrogenFactor: nFactor,
                phosphorusFactor: pFactor,
                potassiumFactor: kFactor,
                calciumRemovalFactor: caRemFactor,
                magnesiumRemovalFactor: mgRemFactor,
                nitrogenMineralization: nMineralization,
                calciumFactor: activeBaseParams.calciumFactor,
                magnesiumFactor: activeBaseParams.magnesiumFactor,
                potassiumRanges: activeBaseParams.potassiumRanges,
            },
            scheduleKey: activeScheduleKey,
            schedule: nextSchedule,
            createNewScheduleKey: editCreatedNewSchedule,
        });

        setIsEditing(false);
        setEditError(null);
        setConfirmAction(null);
        setRefRevision((v) => v + 1);
        setStatusBanner(t('refCropSavedBanner', lang));
        onCropReferencesChange?.(activeCrop.key, false);
    };

    const handleResetCurrentCrop = () => {
        if (!activeCrop) return;
        if (confirmAction !== 'resetCrop') {
            setConfirmAction('resetCrop');
            return;
        }
        resetCropToDefaults(activeCrop.key);
        setIsEditing(false);
        setConfirmAction(null);
        setRefRevision((v) => v + 1);
        setStatusBanner(t('refCropResetBanner', lang));
        onCropReferencesChange?.(activeCrop.key, true);
    };

    const handleDeleteCurrentCustomCrop = () => {
        if (!activeCrop || !isCustomCrop(activeCrop.key)) return;
        if (confirmAction !== 'deleteCrop') {
            setConfirmAction('deleteCrop');
            return;
        }
        const deletedKey = activeCrop.key;
        deleteCustomCrop(deletedKey);
        const remaining = getEffectiveCultures();
        setSelectedCropKey(remaining[0]?.key || 'Томат');
        setSelectedScheduleVariant('');
        setIsEditing(false);
        setConfirmAction(null);
        setRefRevision((v) => v + 1);
        onCropReferencesChange?.(deletedKey, true);
    };

    const handleResetAll = () => {
        if (confirmAction !== 'resetAll') {
            setConfirmAction('resetAll');
            return;
        }
        resetAllCropReferences();
        const fresh = getEffectiveCultures();
        if (!fresh.some((c) => c.key === selectedCropKey)) {
            setSelectedCropKey(fresh[0]?.key || 'Томат');
        }
        setSelectedScheduleVariant('');
        setIsEditing(false);
        setConfirmAction(null);
        setRefRevision((v) => v + 1);
        setStatusBanner(t('refCropResetBanner', lang));
        onCropReferencesChange?.(undefined, true);
    };

    const handleAddCustomCropSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        const trimmed = newCropName.trim();
        if (!trimmed) {
            setNewCropError(t('refCropNameRequired', lang));
            return;
        }

        const created = addCustomCrop({
            name: trimmed,
            lang,
            nitrogenFactor: parseLocaleNum(newCropN, 3.0),
            phosphorusFactor: parseLocaleNum(newCropP, 1.1),
            potassiumFactor: parseLocaleNum(newCropK, 4.2),
            calciumRemovalFactor: parseLocaleNum(newCropCa, 2.0),
            magnesiumRemovalFactor: parseLocaleNum(newCropMg, 0.6),
            nitrogenMineralization: parseLocaleNum(newCropNMin, DEFAULT_NITROGEN_MINERALIZATION),
            createSchedule: newCropWithSchedule,
            weeksCount: Math.max(2, Math.min(30, Math.round(parseLocaleNum(newCropWeeks, 10)))),
        });

        setIsAddCropOpen(false);
        setNewCropName('');
        setNewCropN('3.00');
        setNewCropP('1.10');
        setNewCropK('4.20');
        setNewCropCa('2.00');
        setNewCropMg('0.60');
        setNewCropNMin(String(DEFAULT_NITROGEN_MINERALIZATION));
        setNewCropError(null);
        setSelectedCropKey(created.key);
        setSelectedScheduleVariant('');
        setCropSubView('detail');
        setIsEditing(false);
        setRefRevision((v) => v + 1);
        setStatusBanner(t('refCropAddedBanner', lang));
        onCropReferencesChange?.(created.key, false);
    };

    const handleUpdateScheduleCell = (
        weekIdx: number,
        col: ScheduleNutrientCol,
        val: string
    ) => {
        setEditScheduleRows((prev) =>
            prev ? prev.map((row, i) => (i === weekIdx ? { ...row, [col]: val } : row)) : prev
        );
    };

    const handleUpdateSchedulePhase = (weekIdx: number, phase: GrowthStageKey) => {
        setEditScheduleRows((prev) =>
            prev ? prev.map((row, i) => (i === weekIdx ? { ...row, phase } : row)) : prev
        );
    };

    const handleAddScheduleWeek = () => {
        setEditScheduleRows((prev) => {
            if (!prev) return prev;
            const lastPhase = prev[prev.length - 1]?.phase ?? 'ripening';
            return [...prev, { phase: lastPhase, N: '0', P: '0', K: '0', Ca: '0', Mg: '0' }];
        });
    };

    const handleRemoveLastScheduleWeek = () => {
        setEditScheduleRows((prev) => (prev && prev.length > 1 ? prev.slice(0, -1) : prev));
    };

    const handleCreateEmptyScheduleInEdit = () => {
        const def = createDefaultSchedule(12);
        setEditScheduleRows(
            def.distribution.map((row, idx) => ({
                phase: row.phase ?? inferDefaultGrowthStage(idx, def.distribution.length),
                N: roundPctDisplay(row.N),
                P: roundPctDisplay(row.P),
                K: roundPctDisplay(row.K),
                Ca: roundPctDisplay(row.Ca),
                Mg: roundPctDisplay(row.Mg),
            }))
        );
        setEditCreatedNewSchedule(true);
    };

    const handleNormalizeScheduleColumn = (col: ScheduleNutrientCol) => {
        if (!editScheduleRows) return;
        const sum = editScheduleRows.reduce((acc, r) => acc + parseLocaleNum(r[col], 0), 0);
        if (sum <= 0) return;

        let running = 0;
        const normalized = editScheduleRows.map((row, idx) => {
            const raw = parseLocaleNum(row[col], 0);
            if (idx === editScheduleRows.length - 1 && raw > 0) {
                const rem = Math.max(0, Math.round((100 - running) * 10) / 10);
                return { ...row, [col]: String(rem) };
            }
            const scaled = Math.round(((raw / sum) * 100) * 10) / 10;
            running += scaled;
            return { ...row, [col]: String(scaled) };
        });

        // In case last row was 0, put remainder on last non-zero row
        const lastRaw = parseLocaleNum(editScheduleRows[editScheduleRows.length - 1][col], 0);
        if (lastRaw === 0) {
            const lastNonZeroIdx = [...editScheduleRows]
                .reverse()
                .findIndex((r) => parseLocaleNum(r[col], 0) > 0);
            if (lastNonZeroIdx >= 0) {
                const targetIdx = editScheduleRows.length - 1 - lastNonZeroIdx;
                const totalOthers = normalized.reduce(
                    (acc, r, i) => (i === targetIdx ? acc : acc + parseLocaleNum(r[col], 0)),
                    0
                );
                normalized[targetIdx] = {
                    ...normalized[targetIdx],
                    [col]: String(Math.max(0, Math.round((100 - totalOthers) * 10) / 10)),
                };
            }
        }

        setEditScheduleRows(normalized);
    };

    const getElementNorm = (list: { element: string; norm: number }[] | undefined, el: string) =>
        list?.find((n) => n.element === el)?.norm ?? 0;

    const anyModified = hasAnyCropReferenceModifications();
    const currentIsModified = activeCrop ? isCropModified(activeCrop.key) : false;
    const currentIsCustom = activeCrop ? isCustomCrop(activeCrop.key) : false;

    const scheduleHasNon100Total = useMemo(() => {
        if (!editScheduleTotals) return false;
        const cols: (keyof EditableScheduleRow)[] = ['N', 'P', 'K', 'Ca', 'Mg'];
        return cols.some((c) => {
            const total = Math.round(editScheduleTotals[c] * 10) / 10;
            return total > 0 && Math.abs(total - 100) > 0.2;
        });
    }, [editScheduleTotals]);

    return (
        <main className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 md:p-8 space-y-6">
            {/* Page header */}
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-5">
                <div className="space-y-1 max-w-3xl">
                    <h2 className="text-2xl font-bold text-slate-900 dark:text-slate-100 tracking-tight">{t('refTitle', lang)}</h2>
                    <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">{t('refSubtitle', lang)}</p>
                </div>

                {activeTab === 'crops' && anyModified && (
                    <div className="flex items-center gap-2 shrink-0">
                        {confirmAction === 'resetAll' ? (
                            <div className="flex items-center gap-2 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/70 rounded-lg px-3 py-1.5">
                                <span className="text-xs font-semibold text-amber-900 dark:text-amber-200">
                                    {t('refConfirmResetAllCrops', lang)}
                                </span>
                                <button
                                    type="button"
                                    onClick={handleResetAll}
                                    className="text-xs font-bold text-rose-700 dark:text-rose-400 hover:underline"
                                >
                                    {t('refResetAllCropsButton', lang)}
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setConfirmAction(null)}
                                    className="text-xs font-semibold text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white"
                                >
                                    {t('refCancelEditButton', lang)}
                                </button>
                            </div>
                        ) : (
                            <button
                                type="button"
                                onClick={handleResetAll}
                                className="px-3 py-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white bg-slate-50 dark:bg-slate-800/60 hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg transition-colors whitespace-nowrap"
                            >
                                {t('refResetAllCropsButton', lang)}
                            </button>
                        )}
                    </div>
                )}
            </div>

            {statusBanner && (
                <div
                    role="status"
                    className="flex items-center justify-between gap-3 px-4 py-3 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/70 rounded-xl text-sm font-medium text-emerald-900 dark:text-emerald-200"
                >
                    <span>{statusBanner}</span>
                    <button
                        type="button"
                        onClick={() => setStatusBanner(null)}
                        className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:text-emerald-950 dark:hover:text-emerald-200"
                    >
                        ✕
                    </button>
                </div>
            )}

            {/* Primary Navigation Tabs */}
            <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg w-fit">
                {(
                    [
                        { id: 'crops', label: t('refTabCrops', lang) },
                        { id: 'methodology', label: t('refTabMethodology', lang) },
                        { id: 'fertilizers', label: t('refTabFertilizers', lang) },
                    ] as const
                ).map((tab) => (
                    <button
                        key={tab.id}
                        type="button"
                        onClick={() => setActiveTab(tab.id)}
                        className={`px-4 py-2 text-sm font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                            activeTab === tab.id
                                ? 'bg-white dark:bg-slate-900 text-emerald-700 dark:text-emerald-400 shadow-sm'
                                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                        }`}
                    >
                        {tab.label}
                    </button>
                ))}
            </div>

            {/* TAB 1: CROPS & COEFFICIENTS */}
            {activeTab === 'crops' && (
                <div className="space-y-6">
                    {/* Sub-toolbar */}
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="relative flex-1 max-w-sm">
                            <svg
                                xmlns="http://www.w3.org/2000/svg"
                                className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                                fill="none"
                                viewBox="0 0 24 24"
                                stroke="currentColor"
                                strokeWidth={2}
                            >
                                <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-4.35-4.35M17 11a6 6 0 11-12 0 6 6 0 0112 0z" />
                            </svg>
                            <input
                                type="text"
                                value={searchQuery}
                                onChange={(e) => setSearchQuery(e.target.value)}
                                placeholder={t('refSearchPlaceholder', lang)}
                                className="w-full pl-10 pr-4 py-2 text-sm bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600/15 focus:border-emerald-600"
                            />
                        </div>

                        <div className="flex flex-wrap items-center gap-2.5 self-start sm:self-auto">
                            <button
                                type="button"
                                onClick={() => {
                                    setIsAddCropOpen((prev) => !prev);
                                    setNewCropError(null);
                                }}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/40 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 border border-emerald-200 dark:border-emerald-800/70 rounded-lg transition-colors whitespace-nowrap"
                            >
                                <span>+</span>
                                <span>{t('refAddCropButton', lang)}</span>
                            </button>

                            <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
                                <button
                                    type="button"
                                    onClick={() => setCropSubView('detail')}
                                    className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                                        cropSubView === 'detail'
                                            ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                                            : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                                    }`}
                                >
                                    {t('refViewDetail', lang)}
                                </button>
                                <button
                                    type="button"
                                    onClick={() => {
                                        setIsEditing(false);
                                        setCropSubView('matrix');
                                    }}
                                    className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                                        cropSubView === 'matrix'
                                            ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                                            : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                                    }`}
                                >
                                    {t('refViewMatrix', lang)}
                                </button>
                            </div>
                        </div>
                    </div>

                    {/* Add New Custom Crop Form */}
                    {isAddCropOpen && (
                        <form
                            onSubmit={handleAddCustomCropSubmit}
                            className="border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50/40 dark:bg-emerald-950/40 rounded-xl p-4 md:p-5 space-y-4"
                        >
                            <div className="flex items-center justify-between gap-3">
                                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">{t('refAddCropTitle', lang)}</h3>
                                <button
                                    type="button"
                                    onClick={() => setIsAddCropOpen(false)}
                                    className="text-xs font-semibold text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-100"
                                >
                                    {t('refCancelEditButton', lang)}
                                </button>
                            </div>

                            {newCropError && (
                                <p className="text-xs font-semibold text-rose-700 dark:text-rose-400">{newCropError}</p>
                            )}

                            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                                <label className="block text-xs text-slate-700 dark:text-slate-200 sm:col-span-2">
                                    <span className="block mb-1 font-semibold">{t('refCropNameLabel', lang)}</span>
                                    <input
                                        type="text"
                                        value={newCropName}
                                        onChange={(e) => setNewCropName(e.target.value)}
                                        placeholder={lang === 'uk' ? 'Наприклад: Шпинат' : 'e.g. Spinach'}
                                        className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-sm font-medium focus:outline-none focus:border-emerald-600"
                                    />
                                </label>
                                <label className="block text-xs text-slate-700 dark:text-slate-200">
                                    <span className="block mb-1 font-semibold">N ({t('refNitrogenFactorUnit', lang)})</span>
                                    <input
                                        type="number"
                                        min="0"
                                        step="any"
                                        value={newCropN}
                                        onChange={(e) => setNewCropN(e.target.value)}
                                        className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-sm font-semibold tabular-nums focus:outline-none focus:border-emerald-600"
                                    />
                                </label>
                                <label className="block text-xs text-slate-700 dark:text-slate-200">
                                    <span className="block mb-1 font-semibold">P₂O₅ ({t('refNitrogenFactorUnit', lang)})</span>
                                    <input
                                        type="number"
                                        min="0"
                                        step="any"
                                        value={newCropP}
                                        onChange={(e) => setNewCropP(e.target.value)}
                                        className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-sm font-semibold tabular-nums focus:outline-none focus:border-emerald-600"
                                    />
                                </label>
                                <label className="block text-xs text-slate-700 dark:text-slate-200">
                                    <span className="block mb-1 font-semibold">K₂O ({t('refNitrogenFactorUnit', lang)})</span>
                                    <input
                                        type="number"
                                        min="0"
                                        step="any"
                                        value={newCropK}
                                        onChange={(e) => setNewCropK(e.target.value)}
                                        className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-sm font-semibold tabular-nums focus:outline-none focus:border-emerald-600"
                                    />
                                </label>
                                <label className="block text-xs text-slate-700 dark:text-slate-200">
                                    <span className="block mb-1 font-semibold">CaO ({t('refNitrogenFactorUnit', lang)})</span>
                                    <input
                                        type="number"
                                        min="0"
                                        step="any"
                                        value={newCropCa}
                                        onChange={(e) => setNewCropCa(e.target.value)}
                                        className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-sm font-semibold tabular-nums focus:outline-none focus:border-emerald-600"
                                    />
                                </label>
                                <label className="block text-xs text-slate-700 dark:text-slate-200">
                                    <span className="block mb-1 font-semibold">MgO ({t('refNitrogenFactorUnit', lang)})</span>
                                    <input
                                        type="number"
                                        min="0"
                                        step="any"
                                        value={newCropMg}
                                        onChange={(e) => setNewCropMg(e.target.value)}
                                        className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-sm font-semibold tabular-nums focus:outline-none focus:border-emerald-600"
                                    />
                                </label>
                                <label className="block text-xs text-slate-700 dark:text-slate-200">
                                    <span className="block mb-1 font-semibold">
                                        {t('refNitrogenMineralizationLabel', lang)} ({t('refNitrogenMineralizationUnit', lang)})
                                    </span>
                                    <input
                                        type="number"
                                        min="0"
                                        step="any"
                                        value={newCropNMin}
                                        onChange={(e) => setNewCropNMin(e.target.value)}
                                        className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-sm font-semibold tabular-nums focus:outline-none focus:border-emerald-600"
                                    />
                                </label>
                            </div>

                            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                                <div className="flex flex-wrap items-center gap-4">
                                    <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer">
                                        <input
                                            type="checkbox"
                                            checked={newCropWithSchedule}
                                            onChange={(e) => setNewCropWithSchedule(e.target.checked)}
                                            className="h-4 w-4 rounded border-slate-300 dark:border-slate-700 text-emerald-600 dark:text-emerald-400 focus:ring-emerald-600"
                                        />
                                        <span>{t('refCreateScheduleOption', lang)}</span>
                                    </label>
                                    {newCropWithSchedule && (
                                        <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-200">
                                            <span className="font-medium">{t('refInitialWeeksLabel', lang)}:</span>
                                            <input
                                                type="number"
                                                min="2"
                                                max="30"
                                                step="1"
                                                value={newCropWeeks}
                                                onChange={(e) => setNewCropWeeks(e.target.value)}
                                                className="w-16 px-2 py-1 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-md text-center text-sm font-semibold tabular-nums focus:outline-none focus:border-emerald-600"
                                            />
                                        </label>
                                    )}
                                </div>

                                <button
                                    type="submit"
                                    className="px-4 py-2 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg transition-colors"
                                >
                                    {t('refAddCropButton', lang)}
                                </button>
                            </div>
                        </form>
                    )}

                    {cropSubView === 'detail' && activeCrop ? (
                        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                            {/* Left crop list */}
                            <aside className="lg:col-span-4 xl:col-span-3 border border-slate-200 dark:border-slate-800 rounded-xl bg-slate-50/60 dark:bg-slate-800/45 overflow-hidden">
                                <div className="px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 bg-slate-100/70 dark:bg-slate-800 flex items-center justify-between text-xs font-semibold text-slate-600 dark:text-slate-300 tabular-nums">
                                    <span>{t('refAllCropsCount', lang, { count: filteredCultures.length })}</span>
                                </div>
                                <div className="max-h-[300px] lg:max-h-[680px] overflow-y-auto divide-y divide-slate-200/70 dark:divide-slate-800">
                                    {filteredCultures.length === 0 ? (
                                        <p className="p-4 text-sm text-slate-500 dark:text-slate-400 text-center">{t('refNoCropsFound', lang)}</p>
                                    ) : (
                                        filteredCultures.map((culture) => {
                                            const params = getEffectiveCultureParams(culture.key, ratioSettings) || getEffectiveBaseCultureParams(culture.key);
                                            const schedules = getSchedulesForCulture(culture.key);
                                            const isSelected = culture.key === activeCrop.key;
                                            const modified = isCropModified(culture.key);
                                            const custom = Boolean(culture.isCustom);
                                            return (
                                                <button
                                                    key={culture.key}
                                                    type="button"
                                                    onClick={() => handlePickCrop(culture.key)}
                                                    className={`w-full text-left px-4 py-3 transition-colors ${
                                                        isSelected
                                                            ? 'bg-emerald-600 text-white'
                                                            : 'hover:bg-white dark:hover:bg-slate-800 text-slate-800 dark:text-slate-100'
                                                    }`}
                                                >
                                                    <div className="flex items-center justify-between gap-2">
                                                        <span className="font-semibold text-sm truncate">{culture.name[lang]}</span>
                                                        {(custom || modified) && (
                                                            <span
                                                                className={`text-[11px] font-semibold shrink-0 ${
                                                                    isSelected
                                                                        ? 'text-emerald-100'
                                                                        : custom
                                                                            ? 'text-sky-700 dark:text-sky-400'
                                                                            : 'text-amber-700 dark:text-amber-400'
                                                                }`}
                                                            >
                                                                {custom ? t('refCustomMark', lang) : t('refModifiedMark', lang)}
                                                            </span>
                                                        )}
                                                    </div>
                                                    {params && (
                                                        <div
                                                            className={`text-[11px] mt-0.5 tabular-nums truncate ${
                                                                isSelected ? 'text-emerald-100' : 'text-slate-500 dark:text-slate-400'
                                                            }`}
                                                        >
                                                            N {formatCoeff(params.nitrogenFactor)} · P {formatCoeff(params.phosphorusFactor)} · K {formatCoeff(params.potassiumFactor)} · Ca {formatCoeff(params.calciumRemovalFactor)} · Mg {formatCoeff(params.magnesiumRemovalFactor)}
                                                            {schedules.length > 0
                                                                ? ` · ${schedules[0].weeksCount} ${t('refWeeksUnit', lang)}`
                                                                : ''}
                                                        </div>
                                                    )}
                                                </button>
                                            );
                                        })
                                    )}
                                </div>
                            </aside>

                            {/* Right crop detail / edit form */}
                            <section className="lg:col-span-8 xl:col-span-9 space-y-6 min-w-0">
                                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-200 dark:border-slate-800">
                                    <div>
                                        <div className="flex items-center gap-2.5 flex-wrap">
                                            <h3 className="text-xl font-bold text-slate-900 dark:text-slate-100">{activeCrop.name[lang]}</h3>
                                            {currentIsCustom && (
                                                <span className="text-xs font-semibold text-sky-700 dark:text-sky-400">
                                                    · {t('refCustomMark', lang)}
                                                </span>
                                            )}
                                            {!currentIsCustom && currentIsModified && (
                                                <span className="text-xs font-semibold text-amber-700 dark:text-amber-400">
                                                    · {t('refModifiedMark', lang)}
                                                </span>
                                            )}
                                        </div>
                                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                                            {availableSchedules.length > 0
                                                ? `${t('refScheduleDurationLabel', lang)}: ${availableSchedules
                                                      .map((s) => `${s.weeksCount} ${t('refWeeksUnit', lang)}`)
                                                      .join(' / ')}`
                                                : t('refNoScheduleBadge', lang)}
                                        </p>
                                    </div>

                                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                                        {!isEditing ? (
                                            <>
                                                <button
                                                    type="button"
                                                    onClick={() => startEditingCurrentCrop()}
                                                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-800 dark:text-slate-100 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800/70 border border-slate-300 dark:border-slate-700 rounded-lg transition-colors whitespace-nowrap"
                                                >
                                                    <svg xmlns="http://www.w3.org/2000/svg" className="h-3.5 w-3.5 text-slate-600 dark:text-slate-300" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                                        <path strokeLinecap="round" strokeLinejoin="round" d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" />
                                                    </svg>
                                                    <span>{t('refEditCropButton', lang)}</span>
                                                </button>

                                                {!currentIsCustom && currentIsModified && (
                                                    confirmAction === 'resetCrop' ? (
                                                        <div className="inline-flex items-center gap-2 px-3 py-1.5 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/70 rounded-lg text-xs">
                                                            <span className="font-semibold text-amber-900 dark:text-amber-200">{t('refConfirmResetCrop', lang)}</span>
                                                            <button
                                                                type="button"
                                                                onClick={handleResetCurrentCrop}
                                                                className="font-bold text-rose-700 dark:text-rose-400 hover:underline"
                                                            >
                                                                {t('refResetCropButton', lang)}
                                                            </button>
                                                            <button
                                                                type="button"
                                                                onClick={() => setConfirmAction(null)}
                                                                className="font-semibold text-slate-600 dark:text-slate-300"
                                                            >
                                                                ✕
                                                            </button>
                                                        </div>
                                                    ) : (
                                                        <button
                                                            type="button"
                                                            onClick={handleResetCurrentCrop}
                                                            className="px-3 py-2 text-xs font-semibold text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 hover:bg-amber-100 dark:hover:bg-amber-900/60 border border-amber-200 dark:border-amber-800/70 rounded-lg transition-colors whitespace-nowrap"
                                                        >
                                                            {t('refResetCropButton', lang)}
                                                        </button>
                                                    )
                                                )}

                                                {currentIsCustom && (
                                                    confirmAction === 'deleteCrop' ? (
                                                        <div className="inline-flex items-center gap-2 px-3 py-1.5 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/70 rounded-lg text-xs">
                                                            <span className="font-semibold text-rose-900 dark:text-rose-200">{t('refConfirmDeleteCrop', lang)}</span>
                                                            <button
                                                                type="button"
                                                                onClick={handleDeleteCurrentCustomCrop}
                                                                className="font-bold text-rose-700 dark:text-rose-400 hover:underline"
                                                            >
                                                                {t('refDeleteCropButton', lang)}
                                                            </button>
                                                            <button
                                                                type="button"
                                                                onClick={() => setConfirmAction(null)}
                                                                className="font-semibold text-slate-600 dark:text-slate-300"
                                                            >
                                                                ✕
                                                            </button>
                                                        </div>
                                                    ) : (
                                                        <button
                                                            type="button"
                                                            onClick={handleDeleteCurrentCustomCrop}
                                                            className="px-3 py-2 text-xs font-semibold text-rose-700 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/40 hover:bg-rose-100 dark:hover:bg-rose-900/60 border border-rose-200 dark:border-rose-800/70 rounded-lg transition-colors whitespace-nowrap"
                                                        >
                                                            {t('refDeleteCropButton', lang)}
                                                        </button>
                                                    )
                                                )}

                                                {onSelectCulture && (
                                                    <button
                                                        type="button"
                                                        onClick={() => onSelectCulture(activeCrop.key)}
                                                        className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg transition-colors whitespace-nowrap shrink-0"
                                                    >
                                                        <span>{t('refUseInCalc', lang)}</span>
                                                        <svg xmlns="http://www.w3.org/2000/svg" className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                                            <path strokeLinecap="round" strokeLinejoin="round" d="M14 5l7 7m0 0l-7 7m7-7H3" />
                                                        </svg>
                                                    </button>
                                                )}
                                            </>
                                        ) : (
                                            <>
                                                <button
                                                    type="button"
                                                    onClick={handleCancelEdit}
                                                    className="px-3.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800/70 border border-slate-300 dark:border-slate-700 rounded-lg transition-colors whitespace-nowrap"
                                                >
                                                    {t('refCancelEditButton', lang)}
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={handleSaveEdit}
                                                    className="px-4 py-2 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg transition-colors whitespace-nowrap"
                                                >
                                                    {t('refSaveCropButton', lang)}
                                                </button>
                                            </>
                                        )}
                                    </div>
                                </div>

                                {isEditing ? (
                                    /* EDIT MODE FORM */
                                    <div className="space-y-6">
                                        {editError && (
                                            <div className="px-4 py-2.5 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/70 rounded-lg text-xs font-semibold text-rose-800 dark:text-rose-300">
                                                {editError}
                                            </div>
                                        )}

                                        {/* Name & Removal Coefficients */}
                                        <div className="border border-slate-200 dark:border-slate-800 rounded-xl p-4 bg-slate-50/50 dark:bg-slate-800/45 space-y-4">
                                            <label className="block text-xs text-slate-700 dark:text-slate-200">
                                                <span className="block mb-1 font-semibold">{t('refCropNameLabel', lang)}</span>
                                                <input
                                                    type="text"
                                                    value={editName}
                                                    onChange={(e) => setEditName(e.target.value)}
                                                    className="w-full max-w-md px-3 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-sm font-semibold focus:outline-none focus:border-emerald-600"
                                                />
                                            </label>

                                            <div>
                                                <div className="text-xs font-semibold text-slate-700 dark:text-slate-200 mb-2">
                                                    {lang === 'uk'
                                                        ? 'Коефіцієнти виносу елементів живлення (кг/т продукції) та мінералізація N'
                                                        : 'Nutrient removal coefficients (kg/t yield) & N mineralization'}
                                                </div>
                                                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
                                                    <label className="block text-xs text-slate-700 dark:text-slate-200">
                                                        <span className="block mb-1 font-semibold">N ({t('refNitrogenFactorUnit', lang)})</span>
                                                        <input
                                                            type="number"
                                                            min="0"
                                                            step="any"
                                                            value={editNitrogenFactor}
                                                            onChange={(e) => setEditNitrogenFactor(e.target.value)}
                                                            className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-sm font-semibold tabular-nums focus:outline-none focus:border-emerald-600"
                                                        />
                                                    </label>
                                                    <label className="block text-xs text-slate-700 dark:text-slate-200">
                                                        <span className="block mb-1 font-semibold">P₂O₅ ({t('refNitrogenFactorUnit', lang)})</span>
                                                        <input
                                                            type="number"
                                                            min="0"
                                                            step="any"
                                                            value={editPhosphorusFactor}
                                                            onChange={(e) => setEditPhosphorusFactor(e.target.value)}
                                                            className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-sm font-semibold tabular-nums focus:outline-none focus:border-emerald-600"
                                                        />
                                                    </label>
                                                    <label className="block text-xs text-slate-700 dark:text-slate-200">
                                                        <span className="block mb-1 font-semibold">K₂O ({t('refNitrogenFactorUnit', lang)})</span>
                                                        <input
                                                            type="number"
                                                            min="0"
                                                            step="any"
                                                            value={editPotassiumFactor}
                                                            onChange={(e) => setEditPotassiumFactor(e.target.value)}
                                                            className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-sm font-semibold tabular-nums focus:outline-none focus:border-emerald-600"
                                                        />
                                                    </label>
                                                    <label className="block text-xs text-slate-700 dark:text-slate-200">
                                                        <span className="block mb-1 font-semibold">CaO ({t('refNitrogenFactorUnit', lang)})</span>
                                                        <input
                                                            type="number"
                                                            min="0"
                                                            step="any"
                                                            value={editCalciumRemovalFactor}
                                                            onChange={(e) => setEditCalciumRemovalFactor(e.target.value)}
                                                            className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-sm font-semibold tabular-nums focus:outline-none focus:border-emerald-600"
                                                        />
                                                    </label>
                                                    <label className="block text-xs text-slate-700 dark:text-slate-200">
                                                        <span className="block mb-1 font-semibold">MgO ({t('refNitrogenFactorUnit', lang)})</span>
                                                        <input
                                                            type="number"
                                                            min="0"
                                                            step="any"
                                                            value={editMagnesiumRemovalFactor}
                                                            onChange={(e) => setEditMagnesiumRemovalFactor(e.target.value)}
                                                            className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-sm font-semibold tabular-nums focus:outline-none focus:border-emerald-600"
                                                        />
                                                    </label>
                                                    <label className="block text-xs text-slate-700 dark:text-slate-200">
                                                        <span className="block mb-1 font-semibold">
                                                            {lang === 'uk' ? 'N мінер. (кг/га)' : 'N miner. (kg/ha)'}
                                                        </span>
                                                        <input
                                                            type="number"
                                                            min="0"
                                                            step="any"
                                                            value={editNitrogenMineralization}
                                                            onChange={(e) => setEditNitrogenMineralization(e.target.value)}
                                                            className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-sm font-semibold tabular-nums focus:outline-none focus:border-emerald-600"
                                                        />
                                                    </label>
                                                </div>
                                            </div>
                                        </div>

                                        {/* Editable Weekly Fertigation Distribution */}
                                        <div className="space-y-3">
                                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                                                <h4 className="text-sm font-semibold text-slate-800 dark:text-slate-100">{t('refWeeklyScheduleTitle', lang)}</h4>
                                                {availableSchedules.length > 1 && (
                                                    <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg self-start">
                                                        {availableSchedules.map((variant) => (
                                                            <button
                                                                key={variant.scheduleKey}
                                                                type="button"
                                                                onClick={() => handleSwitchScheduleVariant(variant.scheduleKey)}
                                                                className={`px-2.5 py-1 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                                                                    activeScheduleKey === variant.scheduleKey
                                                                        ? 'bg-white dark:bg-slate-900 text-emerald-700 dark:text-emerald-400 shadow-sm'
                                                                        : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                                                                }`}
                                                            >
                                                                {variant.scheduleKey} ({variant.weeksCount} {t('refWeeksUnit', lang)})
                                                            </button>
                                                        ))}
                                                    </div>
                                                )}
                                            </div>

                                            {editScheduleRows ? (
                                                <div className="space-y-3">
                                                    <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-lg">
                                                        <table className="min-w-full text-sm">
                                                            <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-800">
                                                                <tr>
                                                                    <th className="py-2.5 px-3 text-left font-semibold whitespace-nowrap">
                                                                        {lang === 'uk'
                                                                            ? 'Фаза розвитку'
                                                                            : lang === 'es'
                                                                              ? 'Fase de desarrollo'
                                                                              : 'Growth stage'}
                                                                    </th>
                                                                    <th className="py-2.5 px-3 text-left font-semibold">{t('refWeekCol', lang)}</th>
                                                                    <th className="py-2.5 px-2 text-right font-semibold">N (%)</th>
                                                                    <th className="py-2.5 px-2 text-right font-semibold">P₂O₅ (%)</th>
                                                                    <th className="py-2.5 px-2 text-right font-semibold">K₂O (%)</th>
                                                                    <th className="py-2.5 px-2 text-right font-semibold">CaO (%)</th>
                                                                    <th className="py-2.5 px-2 text-right font-semibold">MgO (%)</th>
                                                                </tr>
                                                            </thead>
                                                            <tbody className="divide-y divide-slate-200 dark:divide-slate-800 tabular-nums">
                                                                {editScheduleRows.map((row, idx) => (
                                                                    <tr key={idx}>
                                                                        <td className="py-1.5 px-3 whitespace-nowrap">
                                                                            <select
                                                                                value={row.phase}
                                                                                onChange={(e) =>
                                                                                    handleUpdateSchedulePhase(
                                                                                        idx,
                                                                                        e.target.value as GrowthStageKey
                                                                                    )
                                                                                }
                                                                                aria-label={`${lang === 'uk' ? 'Фаза розвитку' : 'Growth stage'}, ${t('chartWeekLabel', lang)} ${idx + 1}`}
                                                                                className="px-2 py-1 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-md text-xs font-semibold text-slate-800 dark:text-slate-100 focus:outline-none focus:border-emerald-600"
                                                                            >
                                                                                {GROWTH_STAGE_KEYS.map((stageKey) => (
                                                                                    <option key={stageKey} value={stageKey}>
                                                                                        {getGrowthStageLabel(stageKey, lang)}
                                                                                    </option>
                                                                                ))}
                                                                            </select>
                                                                        </td>
                                                                        <td className="py-1.5 px-3 font-medium text-slate-700 dark:text-slate-200 whitespace-nowrap">
                                                                            {t('chartWeekLabel', lang)} {idx + 1}
                                                                        </td>
                                                                        {(['N', 'P', 'K', 'Ca', 'Mg'] as const).map((col) => (
                                                                            <td key={col} className="py-1.5 px-2 text-right">
                                                                                <input
                                                                                    type="number"
                                                                                    min="0"
                                                                                    max="100"
                                                                                    step="any"
                                                                                    value={row[col]}
                                                                                    onChange={(e) =>
                                                                                        handleUpdateScheduleCell(idx, col, e.target.value)
                                                                                    }
                                                                                    className="w-20 px-2 py-1 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-md text-right text-sm font-semibold focus:outline-none focus:border-emerald-600"
                                                                                />
                                                                            </td>
                                                                        ))}
                                                                    </tr>
                                                                ))}
                                                            </tbody>
                                                            {editScheduleTotals && (
                                                                <tfoot className="bg-slate-100 dark:bg-slate-800 border-t border-slate-200 dark:border-slate-800 font-bold text-slate-800 dark:text-slate-100 tabular-nums">
                                                                    <tr>
                                                                        <td colSpan={2} className="py-2.5 px-3">{t('totalLabel', lang)}</td>
                                                                        {(['N', 'P', 'K', 'Ca', 'Mg'] as const).map((col) => {
                                                                            const sum = Math.round(editScheduleTotals[col] * 10) / 10;
                                                                            const ok = sum === 0 || Math.abs(sum - 100) <= 0.2;
                                                                            return (
                                                                                <td
                                                                                    key={col}
                                                                                    className={`py-2.5 px-2 text-right ${
                                                                                        ok ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-700 dark:text-amber-400'
                                                                                    }`}
                                                                                >
                                                                                    <div>{sum}%</div>
                                                                                    {!ok && sum > 0 && (
                                                                                        <button
                                                                                            type="button"
                                                                                            onClick={() => handleNormalizeScheduleColumn(col)}
                                                                                            className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 hover:underline mt-0.5"
                                                                                        >
                                                                                            {t('refNormalize100Button', lang)}
                                                                                        </button>
                                                                                    )}
                                                                                </td>
                                                                            );
                                                                        })}
                                                                    </tr>
                                                                </tfoot>
                                                            )}
                                                        </table>
                                                    </div>

                                                    <div className="flex flex-wrap items-center justify-between gap-3">
                                                        <div className="flex items-center gap-2">
                                                            <button
                                                                type="button"
                                                                onClick={handleAddScheduleWeek}
                                                                className="px-3 py-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/40 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 border border-emerald-200 dark:border-emerald-800/70 rounded-lg transition-colors"
                                                            >
                                                                + {t('refAddWeekButton', lang)}
                                                            </button>
                                                            {editScheduleRows.length > 1 && (
                                                                <button
                                                                    type="button"
                                                                    onClick={handleRemoveLastScheduleWeek}
                                                                    className="px-3 py-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg transition-colors"
                                                                >
                                                                    − {t('refRemoveWeekButton', lang)}
                                                                </button>
                                                            )}
                                                        </div>
                                                        {scheduleHasNon100Total && (
                                                            <span className="text-xs font-medium text-amber-800 dark:text-amber-300">
                                                                {t('refScheduleSumWarning', lang)}
                                                            </span>
                                                        )}
                                                    </div>
                                                </div>
                                            ) : (
                                                <div className="p-4 border border-slate-200 dark:border-slate-800 rounded-lg bg-slate-50 dark:bg-slate-800/60 flex flex-wrap items-center justify-between gap-3">
                                                    <span className="text-sm text-slate-600 dark:text-slate-300">{t('refNoWeeklyScheduleDesc', lang)}</span>
                                                    <button
                                                        type="button"
                                                        onClick={handleCreateEmptyScheduleInEdit}
                                                        className="px-3.5 py-2 text-xs font-semibold text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/40 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 border border-emerald-200 dark:border-emerald-800/70 rounded-lg transition-colors whitespace-nowrap"
                                                    >
                                                        + {t('refCreateScheduleButton', lang)}
                                                    </button>
                                                </div>
                                            )}
                                        </div>

                                        {/* Bottom Save/Cancel bar */}
                                        <div className="flex items-center justify-end gap-2.5 pt-4 border-t border-slate-200 dark:border-slate-800">
                                            <button
                                                type="button"
                                                onClick={handleCancelEdit}
                                                className="px-4 py-2 text-sm font-semibold text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800/70 border border-slate-300 dark:border-slate-700 rounded-lg transition-colors"
                                            >
                                                {t('refCancelEditButton', lang)}
                                            </button>
                                            <button
                                                type="button"
                                                onClick={handleSaveEdit}
                                                className="px-5 py-2 text-sm font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg transition-colors"
                                            >
                                                {t('refSaveCropButton', lang)}
                                            </button>
                                        </div>
                                    </div>
                                ) : (
                                    /* READ VIEW */
                                    <>
                                        {/* Key Removal Coefficients (Balance Method) */}
                                        {activeParams && (
                                            <div className="space-y-2.5">
                                                <div className="flex flex-wrap items-center justify-between gap-2">
                                                    <h4 className="text-sm font-semibold text-slate-800 dark:text-slate-100">
                                                        {lang === 'uk'
                                                            ? 'Коефіцієнти виносу елементів (балансовий метод для фертигації)'
                                                            : 'Nutrient removal coefficients (fertigation balance method)'}
                                                    </h4>
                                                    <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                                                        {lang === 'uk' ? 'Засвоєння з ґрунту:' : 'Soil uptake:'}{' '}
                                                        N {formatUtilPct(soilUtil.N)} · P {formatUtilPct(soilUtil.P2O5)} · K {formatUtilPct(soilUtil.K2O)} · Ca {formatUtilPct(soilUtil.CaO)} · Mg {formatUtilPct(soilUtil.MgO)}
                                                    </span>
                                                </div>
                                                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
                                                    <div className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/45">
                                                        <div className="text-xs font-semibold text-indigo-700 dark:text-indigo-400">N</div>
                                                        <div className="text-2xl font-bold text-slate-900 dark:text-slate-100 mt-1 tabular-nums">
                                                            {formatCoeff(activeParams.nitrogenFactor)}
                                                        </div>
                                                        <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{t('refNitrogenFactorUnit', lang)}</div>
                                                    </div>
                                                    <div className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/45">
                                                        <div className="text-xs font-semibold text-amber-700 dark:text-amber-400">P₂O₅</div>
                                                        <div className="text-2xl font-bold text-slate-900 dark:text-slate-100 mt-1 tabular-nums">
                                                            {formatCoeff(activeParams.phosphorusFactor)}
                                                        </div>
                                                        <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{t('refNitrogenFactorUnit', lang)}</div>
                                                    </div>
                                                    <div className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/45">
                                                        <div className="text-xs font-semibold text-purple-700 dark:text-purple-400">K₂O</div>
                                                        <div className="text-2xl font-bold text-slate-900 dark:text-slate-100 mt-1 tabular-nums">
                                                            {formatCoeff(activeParams.potassiumFactor)}
                                                        </div>
                                                        <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{t('refNitrogenFactorUnit', lang)}</div>
                                                    </div>
                                                    <div className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/45">
                                                        <div className="text-xs font-semibold text-sky-700 dark:text-sky-400">CaO</div>
                                                        <div className="text-2xl font-bold text-slate-900 dark:text-slate-100 mt-1 tabular-nums">
                                                            {formatCoeff(activeParams.calciumRemovalFactor)}
                                                        </div>
                                                        <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{t('refNitrogenFactorUnit', lang)}</div>
                                                    </div>
                                                    <div className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/45">
                                                        <div className="text-xs font-semibold text-teal-700 dark:text-teal-400">MgO</div>
                                                        <div className="text-2xl font-bold text-slate-900 dark:text-slate-100 mt-1 tabular-nums">
                                                            {formatCoeff(activeParams.magnesiumRemovalFactor)}
                                                        </div>
                                                        <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{t('refNitrogenFactorUnit', lang)}</div>
                                                    </div>
                                                    <div className="p-3.5 rounded-lg border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50/50 dark:bg-emerald-950/40">
                                                        <div className="text-xs font-semibold text-emerald-800 dark:text-emerald-300">{t('refNitrogenMineralizationLabel', lang)}</div>
                                                        <div className="text-2xl font-bold text-slate-900 dark:text-slate-100 mt-1 tabular-nums">
                                                            {activeParams.nitrogenMineralization ?? DEFAULT_NITROGEN_MINERALIZATION}
                                                        </div>
                                                        <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{t('refNitrogenMineralizationUnit', lang)}</div>
                                                    </div>
                                                </div>
                                            </div>
                                        )}

                                        {/* Interactive Worked Formula Sandbox */}
                                        {activeParams && exampleCalc && (
                                            <div className="border border-slate-200 dark:border-slate-800 rounded-xl p-4 md:p-5 bg-slate-50/50 dark:bg-slate-800/45 space-y-4">
                                                <div>
                                                    <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                                                        {t('refWorkedExampleTitle', lang, { crop: activeCrop.name[lang] })}
                                                    </h4>
                                                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                                                        {t('refExampleInputs', lang, {
                                                            yield: sampleYield || '0',
                                                            n: sampleN || '0',
                                                            k: sampleK || '0',
                                                            p: sampleP || '0',
                                                            cec: sampleCec || '0',
                                                        })}
                                                    </p>
                                                </div>

                                                <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5">
                                                    <label className="block text-xs text-slate-600 dark:text-slate-300">
                                                        <span className="block mb-1 font-medium">{t('plannedYieldLabel', lang)} (t/ha)</span>
                                                        <input
                                                            type="number"
                                                            min="0"
                                                            step="any"
                                                            value={sampleYield}
                                                            onChange={(e) => setSampleYield(e.target.value)}
                                                            className="w-full px-2.5 py-1.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-md text-sm font-semibold tabular-nums focus:outline-none focus:border-emerald-600"
                                                        />
                                                    </label>
                                                    <label className="block text-xs text-slate-600 dark:text-slate-300">
                                                        <span className="block mb-1 font-medium">N (mg/kg)</span>
                                                        <input
                                                            type="number"
                                                            min="0"
                                                            step="any"
                                                            value={sampleN}
                                                            onChange={(e) => setSampleN(e.target.value)}
                                                            className="w-full px-2.5 py-1.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-md text-sm font-semibold tabular-nums focus:outline-none focus:border-emerald-600"
                                                        />
                                                    </label>
                                                    <label className="block text-xs text-slate-600 dark:text-slate-300">
                                                        <span className="block mb-1 font-medium">P₂O₅ (mg/kg)</span>
                                                        <input
                                                            type="number"
                                                            min="0"
                                                            step="any"
                                                            value={sampleP}
                                                            onChange={(e) => setSampleP(e.target.value)}
                                                            className="w-full px-2.5 py-1.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-md text-sm font-semibold tabular-nums focus:outline-none focus:border-emerald-600"
                                                        />
                                                    </label>
                                                    <label className="block text-xs text-slate-600 dark:text-slate-300">
                                                        <span className="block mb-1 font-medium">K₂O (mg/kg)</span>
                                                        <input
                                                            type="number"
                                                            min="0"
                                                            step="any"
                                                            value={sampleK}
                                                            onChange={(e) => setSampleK(e.target.value)}
                                                            className="w-full px-2.5 py-1.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-md text-sm font-semibold tabular-nums focus:outline-none focus:border-emerald-600"
                                                        />
                                                    </label>
                                                    <label className="block text-xs text-slate-600 dark:text-slate-300">
                                                        <span className="block mb-1 font-medium">CaO (mg/kg)</span>
                                                        <input
                                                            type="number"
                                                            min="0"
                                                            step="any"
                                                            value={sampleCa}
                                                            onChange={(e) => setSampleCa(e.target.value)}
                                                            className="w-full px-2.5 py-1.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-md text-sm font-semibold tabular-nums focus:outline-none focus:border-emerald-600"
                                                        />
                                                    </label>
                                                    <label className="block text-xs text-slate-600 dark:text-slate-300">
                                                        <span className="block mb-1 font-medium">MgO (mg/kg)</span>
                                                        <input
                                                            type="number"
                                                            min="0"
                                                            step="any"
                                                            value={sampleMg}
                                                            onChange={(e) => setSampleMg(e.target.value)}
                                                            className="w-full px-2.5 py-1.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-md text-sm font-semibold tabular-nums focus:outline-none focus:border-emerald-600"
                                                        />
                                                    </label>
                                                    <label className="block text-xs text-slate-600 dark:text-slate-300">
                                                        <span className="block mb-1 font-medium">{lang === 'uk' ? 'ЄКО' : lang === 'es' ? 'CIC' : 'CEC'}</span>
                                                        <input
                                                            type="number"
                                                            min="0"
                                                            step="any"
                                                            value={sampleCec}
                                                            onChange={(e) => setSampleCec(e.target.value)}
                                                            className="w-full px-2.5 py-1.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-md text-sm font-semibold tabular-nums focus:outline-none focus:border-emerald-600"
                                                        />
                                                    </label>
                                                </div>

                                                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs tabular-nums">
                                                    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-3.5 space-y-2">
                                                        <div className="font-semibold text-slate-800 dark:text-slate-100">{t('basicApplicationHeader', lang)}</div>
                                                        <div className="flex justify-between gap-2 text-slate-600 dark:text-slate-300">
                                                            <span>P₂O₅ ({sampleP || 0} mg/kg):</span>
                                                            <span className="font-semibold text-slate-900 dark:text-slate-100">
                                                                {getElementNorm(exampleCalc.basic, 'P2O5')} kg/ha
                                                            </span>
                                                        </div>
                                                        <div className="flex justify-between gap-2 text-slate-600 dark:text-slate-300">
                                                            <span>K₂O = max(0, (110 + 2.5 × {sampleCec || 0}) − {sampleK || 0}) × 3 × 0.5:</span>
                                                            <span className="font-semibold text-slate-900 dark:text-slate-100">
                                                                {getElementNorm(exampleCalc.basic, 'K2O')} kg/ha
                                                            </span>
                                                        </div>
                                                        <div className="flex justify-between gap-2 text-slate-600 dark:text-slate-300">
                                                            <span>CaO = max(0, (130 × {sampleCec || 0}) − {sampleCa || 0}) × 3 × 0.5:</span>
                                                            <span className="font-semibold text-slate-900 dark:text-slate-100">
                                                                {getElementNorm(exampleCalc.basic, 'CaO')} kg/ha
                                                            </span>
                                                        </div>
                                                        <div className="flex justify-between gap-2 text-slate-600 dark:text-slate-300">
                                                            <span>MgO = max(0, (8 × {sampleCec || 0}) − {sampleMg || 0}) × 3 × 0.5:</span>
                                                            <span className="font-semibold text-slate-900 dark:text-slate-100">
                                                                {getElementNorm(exampleCalc.basic, 'MgO')} kg/ha
                                                            </span>
                                                        </div>
                                                    </div>

                                                    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-3.5 space-y-2">
                                                        <div className="font-semibold text-slate-800 dark:text-slate-100">
                                                            {t('fertigationProgramHeader', lang)} ({lang === 'uk' ? 'балансовий метод' : 'balance method'})
                                                        </div>
                                                        <div className="flex justify-between gap-2 text-slate-600 dark:text-slate-300">
                                                            <span>
                                                                N = ({formatCoeff(activeParams.nitrogenFactor)} × {sampleYield || 0}) − ({sampleN || 0} × 3 × {formatUtilPct(soilUtil.N)}) −{' '}
                                                                {activeParams.nitrogenMineralization ?? DEFAULT_NITROGEN_MINERALIZATION}:
                                                            </span>
                                                            <span className="font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                                                                {getElementNorm(exampleCalc.fertigation, 'N')} kg/ha
                                                            </span>
                                                        </div>
                                                        <div className="flex justify-between gap-2 text-slate-600 dark:text-slate-300">
                                                            <span>
                                                                P₂O₅ = ({formatCoeff(activeParams.phosphorusFactor)} × {sampleYield || 0}) − ({sampleP || 0} × 3 × {formatUtilPct(soilUtil.P2O5)}):
                                                            </span>
                                                            <span className="font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                                                                {getElementNorm(exampleCalc.fertigation, 'P2O5')} kg/ha
                                                            </span>
                                                        </div>
                                                        <div className="flex justify-between gap-2 text-slate-600 dark:text-slate-300">
                                                            <span>
                                                                K₂O = ({formatCoeff(activeParams.potassiumFactor)} × {sampleYield || 0}) − ({sampleK || 0} × 3 × {formatUtilPct(soilUtil.K2O)}):
                                                            </span>
                                                            <span className="font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                                                                {getElementNorm(exampleCalc.fertigation, 'K2O')} kg/ha
                                                            </span>
                                                        </div>
                                                        <div className="flex justify-between gap-2 text-slate-600 dark:text-slate-300">
                                                            <span>
                                                                CaO = ({formatCoeff(activeParams.calciumRemovalFactor)} × {sampleYield || 0}) − ({sampleCa || 0} × 3 × {formatUtilPct(soilUtil.CaO)}):
                                                            </span>
                                                            <span className="font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                                                                {getElementNorm(exampleCalc.fertigation, 'CaO')} kg/ha
                                                            </span>
                                                        </div>
                                                        <div className="flex justify-between gap-2 text-slate-600 dark:text-slate-300">
                                                            <span>
                                                                MgO = ({formatCoeff(activeParams.magnesiumRemovalFactor)} × {sampleYield || 0}) − ({sampleMg || 0} × 3 × {formatUtilPct(soilUtil.MgO)}):
                                                            </span>
                                                            <span className="font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                                                                {getElementNorm(exampleCalc.fertigation, 'MgO')} kg/ha
                                                            </span>
                                                        </div>
                                                    </div>
                                                </div>
                                            </div>
                                        )}

                                        {/* Weekly Fertigation Distribution Table */}
                                        <div className="space-y-3">
                                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                                                <h4 className="text-sm font-semibold text-slate-800 dark:text-slate-100">{t('refWeeklyScheduleTitle', lang)}</h4>
                                                {availableSchedules.length > 1 && (
                                                    <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg self-start">
                                                        {availableSchedules.map((variant) => (
                                                            <button
                                                                key={variant.scheduleKey}
                                                                type="button"
                                                                onClick={() => setSelectedScheduleVariant(variant.scheduleKey)}
                                                                className={`px-2.5 py-1 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                                                                    activeScheduleKey === variant.scheduleKey
                                                                        ? 'bg-white dark:bg-slate-900 text-emerald-700 dark:text-emerald-400 shadow-sm'
                                                                        : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                                                                }`}
                                                            >
                                                                {variant.scheduleKey} ({variant.weeksCount} {t('refWeeksUnit', lang)})
                                                            </button>
                                                        ))}
                                                    </div>
                                                )}
                                            </div>

                                            {activeSchedule ? (
                                                <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-lg">
                                                    <table className="min-w-full text-sm">
                                                        <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-800">
                                                            <tr>
                                                                <th className="py-2.5 px-3 text-left font-semibold whitespace-nowrap">
                                                                    {lang === 'uk'
                                                                        ? 'Фаза розвитку'
                                                                        : lang === 'es'
                                                                          ? 'Fase de desarrollo'
                                                                          : 'Growth stage'}
                                                                </th>
                                                                <th className="py-2.5 px-3 text-left font-semibold">{t('refWeekCol', lang)}</th>
                                                                <th className="py-2.5 px-3 text-right font-semibold">N (%)</th>
                                                                <th className="py-2.5 px-3 text-right font-semibold">P₂O₅ (%)</th>
                                                                <th className="py-2.5 px-3 text-right font-semibold">K₂O (%)</th>
                                                                <th className="py-2.5 px-3 text-right font-semibold">CaO (%)</th>
                                                                <th className="py-2.5 px-3 text-right font-semibold">MgO (%)</th>
                                                            </tr>
                                                        </thead>
                                                        <tbody className="divide-y divide-slate-200 dark:divide-slate-800 tabular-nums">
                                                            {activeSchedule.weeks.map((weekNum, idx) => {
                                                                const dist = activeSchedule.distribution[idx] || {
                                                                    N: 0,
                                                                    P: 0,
                                                                    K: 0,
                                                                    Ca: 0,
                                                                    Mg: 0,
                                                                    phase: inferDefaultGrowthStage(idx, activeSchedule.weeks.length),
                                                                };
                                                                const resolvedPhase =
                                                                    dist.phase ??
                                                                    inferDefaultGrowthStage(idx, activeSchedule.weeks.length);
                                                                const pct = (v: number) => `${roundPctDisplay(v)}%`;
                                                                return (
                                                                    <tr key={weekNum} className="hover:bg-slate-50 dark:hover:bg-slate-800/70">
                                                                        <td className="py-2 px-3 whitespace-nowrap">
                                                                            <span
                                                                                className={`inline-flex items-center px-2 py-0.5 rounded-md border text-xs font-semibold ${getGrowthStageBadgeClass(resolvedPhase)}`}
                                                                            >
                                                                                {getGrowthStageLabel(resolvedPhase, lang)}
                                                                            </span>
                                                                        </td>
                                                                        <td className="py-2 px-3 font-medium text-slate-700 dark:text-slate-200 whitespace-nowrap">
                                                                            {t('chartWeekLabel', lang)} {weekNum}
                                                                        </td>
                                                                        <td className={`py-2 px-3 text-right ${dist.N > 0 ? 'font-semibold text-slate-900 dark:text-slate-100' : 'text-slate-300 dark:text-slate-600'}`}>
                                                                            {pct(dist.N)}
                                                                        </td>
                                                                        <td className={`py-2 px-3 text-right ${dist.P > 0 ? 'font-semibold text-emerald-700 dark:text-emerald-400' : 'text-slate-300 dark:text-slate-600'}`}>
                                                                            {pct(dist.P)}
                                                                        </td>
                                                                        <td className={`py-2 px-3 text-right ${dist.K > 0 ? 'font-semibold text-amber-700 dark:text-amber-400' : 'text-slate-300 dark:text-slate-600'}`}>
                                                                            {pct(dist.K)}
                                                                        </td>
                                                                        <td className={`py-2 px-3 text-right ${dist.Ca > 0 ? 'font-semibold text-sky-700 dark:text-sky-400' : 'text-slate-300 dark:text-slate-600'}`}>
                                                                            {pct(dist.Ca)}
                                                                        </td>
                                                                        <td className={`py-2 px-3 text-right ${dist.Mg > 0 ? 'font-semibold text-rose-700 dark:text-rose-400' : 'text-slate-300 dark:text-slate-600'}`}>
                                                                            {pct(dist.Mg)}
                                                                        </td>
                                                                    </tr>
                                                                );
                                                            })}
                                                        </tbody>
                                                        {scheduleTotals && (
                                                            <tfoot className="bg-slate-100 dark:bg-slate-800 border-t border-slate-200 dark:border-slate-800 font-bold text-slate-800 dark:text-slate-100 tabular-nums">
                                                                <tr>
                                                                    <td colSpan={2} className="py-2.5 px-3">{t('totalLabel', lang)}</td>
                                                                    <td className="py-2.5 px-3 text-right">{roundPctDisplay(scheduleTotals.N)}%</td>
                                                                    <td className="py-2.5 px-3 text-right">{roundPctDisplay(scheduleTotals.P)}%</td>
                                                                    <td className="py-2.5 px-3 text-right">{roundPctDisplay(scheduleTotals.K)}%</td>
                                                                    <td className="py-2.5 px-3 text-right">{roundPctDisplay(scheduleTotals.Ca)}%</td>
                                                                    <td className="py-2.5 px-3 text-right">{roundPctDisplay(scheduleTotals.Mg)}%</td>
                                                                </tr>
                                                            </tfoot>
                                                        )}
                                                    </table>
                                                </div>
                                            ) : (
                                                <div className="p-4 border border-slate-200 dark:border-slate-800 rounded-lg bg-slate-50 dark:bg-slate-800/60 text-sm text-slate-600 dark:text-slate-300">
                                                    {isNonIrrigatedTopdressingCrop(activeCrop.key)
                                                        ? t('nonIrrigatedRefNote', lang)
                                                        : t('refNoWeeklyScheduleDesc', lang)}
                                                </div>
                                            )}
                                        </div>
                                    </>
                                )}
                            </section>
                        </div>
                    ) : (
                        /* ALL CROPS MATRIX VIEW */
                        <div className="space-y-3">
                            <div>
                                <h3 className="text-lg font-bold text-slate-900 dark:text-slate-100">
                                    {t('refAllCropsMatrixTitle', lang, { count: filteredCultures.length })}
                                </h3>
                                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{t('refAllCropsMatrixDesc', lang)}</p>
                            </div>
                            <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-lg">
                                <table className="min-w-full text-sm">
                                    <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-800">
                                        <tr>
                                            <th className="py-3 px-3 text-left font-semibold">{t('cultureLabel', lang)}</th>
                                            <th className="py-3 px-3 text-right font-semibold">N ({t('refNitrogenFactorUnit', lang)})</th>
                                            <th className="py-3 px-3 text-right font-semibold">P₂O₅ ({t('refNitrogenFactorUnit', lang)})</th>
                                            <th className="py-3 px-3 text-right font-semibold">K₂O ({t('refNitrogenFactorUnit', lang)})</th>
                                            <th className="py-3 px-3 text-right font-semibold">CaO ({t('refNitrogenFactorUnit', lang)})</th>
                                            <th className="py-3 px-3 text-right font-semibold">MgO ({t('refNitrogenFactorUnit', lang)})</th>
                                            <th className="py-3 px-3 text-right font-semibold">
                                                {lang === 'uk' ? 'N мінер. (кг/га)' : 'N miner. (kg/ha)'}
                                            </th>
                                            <th className="py-3 px-3 text-right font-semibold">{t('refScheduleDurationLabel', lang)}</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800 tabular-nums">
                                        {filteredCultures.map((culture) => {
                                            const p =
                                                getEffectiveCultureParams(culture.key, ratioSettings) ||
                                                getEffectiveBaseCultureParams(culture.key);
                                            if (!p) return null;
                                            const schedules = getSchedulesForCulture(culture.key);
                                            const modified = isCropModified(culture.key);
                                            return (
                                                <tr
                                                    key={culture.key}
                                                    onClick={() => {
                                                        handlePickCrop(culture.key);
                                                        setCropSubView('detail');
                                                    }}
                                                    className="hover:bg-emerald-50/60 dark:hover:bg-emerald-950/60 cursor-pointer transition-colors"
                                                >
                                                    <td className="py-2.5 px-3 font-semibold text-emerald-700 dark:text-emerald-400 whitespace-nowrap">
                                                        <span>{culture.name[lang]}</span>
                                                        {culture.isCustom && (
                                                            <span className="ml-1.5 text-[11px] font-medium text-sky-700 dark:text-sky-400">
                                                                ({t('refCustomMark', lang)})
                                                            </span>
                                                        )}
                                                        {!culture.isCustom && modified && (
                                                            <span className="ml-1.5 text-[11px] font-medium text-amber-700 dark:text-amber-400">
                                                                ({t('refModifiedMark', lang)})
                                                            </span>
                                                        )}
                                                    </td>
                                                    <td className="py-2.5 px-3 text-right font-medium text-slate-900 dark:text-slate-100">{formatCoeff(p.nitrogenFactor)}</td>
                                                    <td className="py-2.5 px-3 text-right text-slate-700 dark:text-slate-200">{formatCoeff(p.phosphorusFactor)}</td>
                                                    <td className="py-2.5 px-3 text-right text-slate-700 dark:text-slate-200">{formatCoeff(p.potassiumFactor)}</td>
                                                    <td className="py-2.5 px-3 text-right text-slate-700 dark:text-slate-200">{formatCoeff(p.calciumRemovalFactor)}</td>
                                                    <td className="py-2.5 px-3 text-right text-slate-700 dark:text-slate-200">{formatCoeff(p.magnesiumRemovalFactor)}</td>
                                                    <td className="py-2.5 px-3 text-right text-slate-700 dark:text-slate-200">
                                                        {p.nitrogenMineralization ?? DEFAULT_NITROGEN_MINERALIZATION}
                                                    </td>
                                                    <td className="py-2.5 px-3 text-right text-slate-600 dark:text-slate-300 whitespace-nowrap">
                                                        {schedules.length > 0
                                                            ? schedules.map((s) => `${s.weeksCount}`).join(' / ') + ` ${t('refWeeksUnit', lang)}`
                                                            : '—'}
                                                    </td>
                                                </tr>
                                            );
                                        })}
                                    </tbody>
                                </table>
                            </div>
                        </div>
                    )}
                </div>
            )}

            {/* TAB 2: CALCULATION METHODOLOGY */}
            {activeTab === 'methodology' && (
                <div className="space-y-8">
                    {/* Section 1: Basic Application */}
                    <section className="space-y-5">
                        <div>
                            <h3 className="text-lg font-bold text-slate-900 dark:text-slate-100">{t('refBasicAppMethodologyTitle', lang)}</h3>
                            <p className="text-sm text-slate-600 dark:text-slate-300 mt-0.5">{t('refBasicAppMethodologyDesc', lang)}</p>
                        </div>

                        {/* Summary Table of Basic Application Element Formulas */}
                        <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900">
                            <table className="min-w-full text-xs md:text-sm text-left border-collapse">
                                <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-800 text-[11px] uppercase tracking-wider">
                                    <tr>
                                        <th className="py-2.5 px-4 font-semibold">
                                            {lang === 'uk' ? 'Елемент' : lang === 'es' ? 'Elemento' : 'Element'}
                                        </th>
                                        <th className="py-2.5 px-4 font-semibold">
                                            {lang === 'uk' ? 'Формула розрахунку потреби (кг/га д.р.)' : lang === 'es' ? 'Fórmula de necesidad (kg/ha i.a.)' : 'Need Formula (kg/ha a.i.)'}
                                        </th>
                                        <th className="py-2.5 px-4 font-semibold">
                                            {lang === 'uk' ? 'Вхідні показники ґрунту' : lang === 'es' ? 'Datos del suelo' : 'Soil Inputs'}
                                        </th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-slate-700 dark:text-slate-200">
                                    <tr>
                                        <td className="py-3 px-4 font-bold text-amber-700 dark:text-amber-400 whitespace-nowrap">P₂O₅</td>
                                        <td className="py-3 px-4 font-mono text-xs text-slate-900 dark:text-slate-100">
                                            {lang === 'uk'
                                                ? 'Ступінчаста шкала за вмістом P₂O₅ (див. таблицю нижче): 250 / 200 / 150 / 100 / 0'
                                                : lang === 'es'
                                                    ? 'Escala por tramos de P₂O₅: 250 / 200 / 150 / 100 / 0'
                                                    : 'Step-based scale by soil P₂O₅: 250 / 200 / 150 / 100 / 0'}
                                        </td>
                                        <td className="py-3 px-4 text-xs text-slate-600 dark:text-slate-300">
                                            P₂O₅ ({lang === 'uk' ? 'мг/кг' : 'mg/kg'})
                                        </td>
                                    </tr>
                                    <tr>
                                        <td className="py-3 px-4 font-bold text-purple-700 dark:text-purple-400 whitespace-nowrap">K₂O</td>
                                        <td className="py-3 px-4 font-mono text-xs text-slate-900 dark:text-slate-100">
                                            K₂O = round(max(0, (110 + 2.5 × {lang === 'uk' ? 'ЄКО' : lang === 'es' ? 'CIC' : 'CEC'}) − K₂O_{lang === 'uk' ? 'ґрунт' : 'soil'}) × 3 × 0.5)
                                        </td>
                                        <td className="py-3 px-4 text-xs text-slate-600 dark:text-slate-300">
                                            {lang === 'uk' ? 'ЄКО (мг-екв/100 г), K₂O (мг/кг → кг/га ×3 × 1/2 річної корекції)' : lang === 'es' ? 'CIC (meq/100 g), K₂O (mg/kg → kg/ha ×3 × 1/2 corrección anual)' : 'CEC (meq/100 g), K₂O (mg/kg → kg/ha ×3 × 1/2 annual correction)'}
                                        </td>
                                    </tr>
                                    <tr>
                                        <td className="py-3 px-4 font-bold text-sky-700 dark:text-sky-400 whitespace-nowrap">CaO</td>
                                        <td className="py-3 px-4 font-mono text-xs text-slate-900 dark:text-slate-100">
                                            CaO = round(max(0, (130 × {lang === 'uk' ? 'ЄКО' : lang === 'es' ? 'CIC' : 'CEC'}) − CaO_{lang === 'uk' ? 'ґрунт' : 'soil'}) × 3 × 0.5)
                                        </td>
                                        <td className="py-3 px-4 text-xs text-slate-600 dark:text-slate-300">
                                            {lang === 'uk' ? 'ЄКО (мг-екв/100 г), CaO (мг/кг → кг/га ×3 × 1/2 річної корекції), pH' : lang === 'es' ? 'CIC (meq/100 g), CaO (mg/kg → kg/ha ×3 × 1/2 corrección anual), pH' : 'CEC (meq/100 g), CaO (mg/kg → kg/ha ×3 × 1/2 annual correction), pH'}
                                        </td>
                                    </tr>
                                    <tr>
                                        <td className="py-3 px-4 font-bold text-teal-700 dark:text-teal-400 whitespace-nowrap">MgO</td>
                                        <td className="py-3 px-4 font-mono text-xs text-slate-900 dark:text-slate-100">
                                            MgO = round(max(0, (8 × {lang === 'uk' ? 'ЄКО' : lang === 'es' ? 'CIC' : 'CEC'}) − MgO_{lang === 'uk' ? 'ґрунт' : 'soil'}) × 3 × 0.5)
                                        </td>
                                        <td className="py-3 px-4 text-xs text-slate-600 dark:text-slate-300">
                                            {lang === 'uk' ? 'ЄКО (мг-екв/100 г), MgO (мг/кг → кг/га ×3 × 1/2 річної корекції), pH' : lang === 'es' ? 'CIC (meq/100 g), MgO (mg/kg → kg/ha ×3 × 1/2 corrección anual), pH' : 'CEC (meq/100 g), MgO (mg/kg → kg/ha ×3 × 1/2 annual correction), pH'}
                                        </td>
                                    </tr>
                                    <tr className="bg-slate-50/50 dark:bg-slate-800/45">
                                        <td className="py-3 px-4 font-bold text-indigo-700 dark:text-indigo-400 whitespace-nowrap">N</td>
                                        <td className="py-3 px-4 text-xs text-slate-700 dark:text-slate-200">
                                            {lang === 'uk'
                                                ? 'Окремо в основному не нормується (потреба N розраховується на планову врожайність у фертигації; супутній N з осінніх NPK враховується у загальному балансі).'
                                                : lang === 'es'
                                                    ? 'No se calcula como base separada (el N se calcula por rendimiento en fertirrigación; el N aportado por NPK de fondo se descuenta en el balance).'
                                                    : 'Not dosed separately in basic stage (N is calculated from target yield in fertigation; any N supplied by basic NPK is credited in the balance).'}
                                        </td>
                                        <td className="py-3 px-4 text-xs text-slate-500 dark:text-slate-400">—</td>
                                    </tr>
                                </tbody>
                            </table>
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                            <div className="p-4 border border-slate-200 dark:border-slate-800 rounded-lg space-y-2.5">
                                <h4 className="font-semibold text-slate-900 dark:text-slate-100 text-sm">P₂O₅ — {t('phosphorusLabel', lang)}</h4>
                                <table className="w-full text-xs tabular-nums">
                                    <thead className="text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                                        <tr>
                                            <th className="py-1.5 text-left font-medium">P₂O₅ ({lang === 'uk' ? 'мг/кг ґрунту' : 'mg/kg'})</th>
                                            <th className="py-1.5 text-right font-medium">{t('need', lang)} ({lang === 'uk' ? 'кг/га д.р.' : 'kg/ha a.i.'})</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-slate-700 dark:text-slate-200">
                                        <tr><td className="py-1.5">&lt; 5</td><td className="py-1.5 text-right font-semibold">250</td></tr>
                                        <tr><td className="py-1.5">5 – 10</td><td className="py-1.5 text-right font-semibold">200</td></tr>
                                        <tr><td className="py-1.5">10.1 – 20</td><td className="py-1.5 text-right font-semibold">150</td></tr>
                                        <tr><td className="py-1.5">20.1 – 30</td><td className="py-1.5 text-right font-semibold">100</td></tr>
                                        <tr><td className="py-1.5">&gt; 30</td><td className="py-1.5 text-right font-semibold">0</td></tr>
                                    </tbody>
                                </table>
                            </div>

                            <div className="p-4 border border-slate-200 dark:border-slate-800 rounded-lg space-y-3 text-xs text-slate-700 dark:text-slate-200">
                                <h4 className="font-semibold text-slate-900 dark:text-slate-100 text-sm">
                                    {lang === 'uk'
                                        ? 'Перерахунок у фізичну вагу та узгодження з фертигацією'
                                        : lang === 'es'
                                            ? 'Conversión a peso físico y ajuste con fertirrigación'
                                            : 'Physical Weight Conversion & Fertigation Alignment'}
                                </h4>
                                <div className="space-y-2 font-mono bg-slate-50 dark:bg-slate-800/60 p-3 rounded-md border border-slate-200 dark:border-slate-800">
                                    <div>
                                        {lang === 'uk'
                                            ? 'Норма простого добрива (кг/га) = round((Потреба_залишок / %_д.р.) × 100)'
                                            : lang === 'es'
                                                ? 'Dosis simple (kg/ha) = round((Necesidad_restante / %_i.a.) × 100)'
                                                : 'Simple rate (kg/ha) = round((Remaining_need / %_a.i.) × 100)'}
                                    </div>
                                    <div>
                                        {lang === 'uk'
                                            ? 'Внесено д.р. (кг/га) = Норма_фіз × (%_д.р. / 100)'
                                            : 'Active supplied (kg/ha) = Physical_rate × (%_a.i. / 100)'}
                                    </div>
                                </div>
                                <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
                                    {lang === 'uk'
                                        ? 'Корекція ґрунту за ЄКО (1/2 річної норми) розраховується окремо й не переноситься у стартове добриво чи фертигацію. У комплексному режимі потреба фертигації по P₂O₅, K₂O, CaO та MgO автоматично зменшується на доступну культурі частку фактично внесеної основної корекції (min(Основне_факт, Основне_норма) × К_засвоєння), щоб уникнути подвійного рахунку.'
                                        : lang === 'es'
                                            ? 'La corrección del suelo por CIC (1/2 anual) se mantiene independiente y no se transfiere al arranque ni a la fertirrigación. En modo completo, la fertirrigación (P₂O₅, K₂O, CaO y MgO) descuenta la fracción disponible de la corrección de fondo aplicada (min(Fondo_aplicado, Fondo_norma) × K_aprovechamiento) para evitar doble conteo.'
                                            : 'CEC soil correction (1/2 annual share) stays separate and never inflates starter or fertigation rates. In full mode, fertigation (P₂O₅, K₂O, CaO, MgO) automatically deducts the crop-available fraction of applied basic correction (min(Basic_applied, Basic_norm) × soil utilization) to prevent double-counting.'}
                                </p>
                            </div>
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs text-slate-700 dark:text-slate-200">
                            <div className="p-4 border border-slate-200 dark:border-slate-800 rounded-lg space-y-2">
                                <h4 className="font-semibold text-slate-900 dark:text-slate-100 text-sm">{t('amendmentLabel', lang)} (pH ≤ 6.8)</h4>
                                <div className="space-y-1.5 font-mono bg-slate-50 dark:bg-slate-800/60 p-2.5 rounded border border-slate-200 dark:border-slate-800">
                                    <div>
                                        {lang === 'uk' ? 'Норма (т/га)' : lang === 'es' ? 'Dosis (t/ha)' : 'Rate (t/ha)'} = round((7 − pH) × 5)
                                    </div>
                                    <div>
                                        CaO_{lang === 'uk' ? 'після_мел' : 'after'} = max(0, CaO − CaO_{lang === 'uk' ? 'т' : 'per_t'} × K_Ca × {lang === 'uk' ? 'Норма' : 'Rate'})
                                    </div>
                                    <div>
                                        MgO_{lang === 'uk' ? 'після_мел' : 'after'} = max(0, MgO − MgO_{lang === 'uk' ? 'т' : 'per_t'} × K_Mg × {lang === 'uk' ? 'Норма' : 'Rate'})
                                    </div>
                                </div>
                                <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
                                    {lang === 'uk'
                                        ? 'Кожна тонна внесеного меліоранту постачає CaO та MgO з урахуванням коефіцієнта використання (дефекат та вапно/крейда — 30%, доломітове борошно — 15% CaO та 15% MgO; див. вкладку «Добрива та меліоранти»), зменшуючи потребу ґрунту перед розрахунком мінеральних добрив.'
                                        : lang === 'es'
                                            ? 'Cada tonelada de enmienda aporta CaO y MgO aplicando el coeficiente de aprovechamiento (defecado y cal/creta 30%, dolomita 15% CaO y 15% MgO), reduciendo la necesidad restante en fondo.'
                                            : 'Each ton of applied amendment contributes CaO and MgO multiplied by its utilization coefficient (defecate & lime/chalk 30%, dolomite flour 15% CaO & 15% MgO), reducing the basic CaO and MgO requirement.'}
                                </p>
                            </div>
                            <div className="p-4 border border-slate-200 dark:border-slate-800 rounded-lg space-y-2">
                                <h4 className="font-semibold text-slate-900 dark:text-slate-100 text-sm">{t('complexFertilizer', lang)}</h4>
                                <div className="space-y-1.5 font-mono bg-slate-50 dark:bg-slate-800/60 p-2.5 rounded border border-slate-200 dark:border-slate-800">
                                    <div>
                                        {lang === 'uk'
                                            ? '1) По P₂O₅ та K₂O: Норма = round(min(P₂O₅_потр / P₂O₅%, K₂O_потр / K₂O%) × 100)'
                                            : '1) By P₂O₅ & K₂O: Rate = round(min(P₂O₅_need / P₂O₅%, K₂O_need / K₂O%) × 100)'}
                                    </div>
                                    <div>
                                        {lang === 'uk'
                                            ? '2) Якщо потрібен лише один із них — за цим елементом'
                                            : '2) If only one is needed — sized to that element'}
                                    </div>
                                    <div>
                                        {lang === 'uk'
                                            ? '3) Інакше: min(CaO_потр / CaO%, MgO_потр / MgO%) × 100'
                                            : '3) Else: min(CaO_need / CaO%, MgO_need / MgO%) × 100'}
                                    </div>
                                </div>
                                <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
                                    {lang === 'uk'
                                        ? 'Норма комплексного добрива обмежується найменшим із потрібних макроелементів (P₂O₅ або K₂O), щоб уникнути передозування фосфору й азоту. Залишок дефіциту добирається простими добривами; норму завжди можна змінити вручну.'
                                        : lang === 'es'
                                            ? 'La dosis del complejo de fondo se limita al mínimo entre P₂O₅ y K₂O necesarios para evitar sobredosis de fósforo o nitrógeno; el resto se completa con fertilizantes simples.'
                                            : 'Basic complex rate is capped by the minimum required macronutrient (P₂O₅ or K₂O) to avoid overdosing phosphorus or nitrogen; remaining deficit is topped up with simple fertilizers.'}
                                </p>
                            </div>
                        </div>

                        {/* Interactive Basic Formula Check */}
                        {(() => {
                            const pVal = parseLocaleNum(sampleP, 0);
                            const kVal = parseLocaleNum(sampleK, 0);
                            const caVal = parseLocaleNum(sampleCa, 0);
                            const mgVal = parseLocaleNum(sampleMg, 0);
                            const cecVal = parseLocaleNum(sampleCec, 0);
                            const phVal = parseLocaleNum(samplePh, 7.0);

                            const pNorm = pVal > 30 ? 0 : pVal > 20 ? 100 : pVal > 10 ? 150 : pVal >= 5 ? 200 : 250;
                            const kTarget = Math.round((110 + 2.5 * cecVal) * 10) / 10;
                            const kNorm = Math.round(Math.max(0, 110 + 2.5 * cecVal - kVal) * 3 * 0.5);
                            const caTarget = Math.round(130 * cecVal * 10) / 10;
                            const caNorm = Math.round(Math.max(0, 130 * cecVal - caVal) * 3 * 0.5);
                            const mgTarget = Math.round(8 * cecVal * 10) / 10;
                            const mgNorm = Math.round(Math.max(0, 8 * cecVal - mgVal) * 3 * 0.5);
                            const amendTons = phVal <= 6.8 ? Math.round((7 - phVal) * 5) : 0;

                            return (
                                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/45 p-4 space-y-4">
                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                        <div>
                                            <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                                                {lang === 'uk'
                                                    ? 'Приклад розрахунку основного внесення за вашими даними ґрунту'
                                                    : lang === 'es'
                                                        ? 'Ejemplo interactivo de aplicación de fondo'
                                                        : 'Interactive Basic Application Formula Check'}
                                            </h4>
                                            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                                                {lang === 'uk'
                                                    ? 'Підставте показники аналізу ґрунту, щоб побачити покрокове обчислення кожного елемента.'
                                                    : 'Enter soil analysis values to verify each element calculation step by step.'}
                                            </p>
                                        </div>
                                    </div>

                                    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
                                        <label className="block text-xs text-slate-600 dark:text-slate-300">
                                            <span className="block mb-1 font-semibold">{lang === 'uk' ? 'ЄКО (мг-екв/100 г)' : 'CEC (meq/100 g)'}</span>
                                            <input
                                                type="number"
                                                min="0"
                                                step="any"
                                                value={sampleCec}
                                                onChange={(e) => setSampleCec(e.target.value)}
                                                className="w-full px-2.5 py-1.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-md text-sm font-semibold tabular-nums focus:outline-none focus:border-emerald-600"
                                            />
                                        </label>
                                        <label className="block text-xs text-slate-600 dark:text-slate-300">
                                            <span className="block mb-1 font-semibold">pH</span>
                                            <input
                                                type="number"
                                                min="0"
                                                max="14"
                                                step="0.1"
                                                value={samplePh}
                                                onChange={(e) => setSamplePh(e.target.value)}
                                                className="w-full px-2.5 py-1.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-md text-sm font-semibold tabular-nums focus:outline-none focus:border-emerald-600"
                                            />
                                        </label>
                                        <label className="block text-xs text-slate-600 dark:text-slate-300">
                                            <span className="block mb-1 font-semibold">P₂O₅ ({lang === 'uk' ? 'мг/кг' : 'mg/kg'})</span>
                                            <input
                                                type="number"
                                                min="0"
                                                step="any"
                                                value={sampleP}
                                                onChange={(e) => setSampleP(e.target.value)}
                                                className="w-full px-2.5 py-1.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-md text-sm font-semibold tabular-nums focus:outline-none focus:border-emerald-600"
                                            />
                                        </label>
                                        <label className="block text-xs text-slate-600 dark:text-slate-300">
                                            <span className="block mb-1 font-semibold">K₂O ({lang === 'uk' ? 'мг/кг' : 'mg/kg'})</span>
                                            <input
                                                type="number"
                                                min="0"
                                                step="any"
                                                value={sampleK}
                                                onChange={(e) => setSampleK(e.target.value)}
                                                className="w-full px-2.5 py-1.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-md text-sm font-semibold tabular-nums focus:outline-none focus:border-emerald-600"
                                            />
                                        </label>
                                        <label className="block text-xs text-slate-600 dark:text-slate-300">
                                            <span className="block mb-1 font-semibold">CaO ({lang === 'uk' ? 'мг/кг' : 'mg/kg'})</span>
                                            <input
                                                type="number"
                                                min="0"
                                                step="any"
                                                value={sampleCa}
                                                onChange={(e) => setSampleCa(e.target.value)}
                                                className="w-full px-2.5 py-1.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-md text-sm font-semibold tabular-nums focus:outline-none focus:border-emerald-600"
                                            />
                                        </label>
                                        <label className="block text-xs text-slate-600 dark:text-slate-300">
                                            <span className="block mb-1 font-semibold">MgO ({lang === 'uk' ? 'мг/кг' : 'mg/kg'})</span>
                                            <input
                                                type="number"
                                                min="0"
                                                step="any"
                                                value={sampleMg}
                                                onChange={(e) => setSampleMg(e.target.value)}
                                                className="w-full px-2.5 py-1.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-md text-sm font-semibold tabular-nums focus:outline-none focus:border-emerald-600"
                                            />
                                        </label>
                                    </div>

                                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 text-xs tabular-nums">
                                        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg px-3.5 py-2.5 flex items-center justify-between gap-2">
                                            <span className="font-mono text-slate-600 dark:text-slate-300">
                                                P₂O₅ ({pVal} {lang === 'uk' ? 'мг/кг' : 'mg/kg'}) → {lang === 'uk' ? 'шкала' : 'tier'}
                                            </span>
                                            <strong className="text-slate-900 dark:text-slate-100 whitespace-nowrap">{pNorm} {lang === 'uk' ? 'кг/га д.р.' : 'kg/ha'}</strong>
                                        </div>
                                        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg px-3.5 py-2.5 flex items-center justify-between gap-2">
                                            <span className="font-mono text-slate-600 dark:text-slate-300">
                                                K₂O = max(0, (110 + 2.5 × {cecVal} = {kTarget}) − {kVal}) × 3 × 0.5
                                            </span>
                                            <strong className="text-slate-900 dark:text-slate-100 whitespace-nowrap">{kNorm} {lang === 'uk' ? 'кг/га д.р.' : 'kg/ha'}</strong>
                                        </div>
                                        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg px-3.5 py-2.5 flex items-center justify-between gap-2">
                                            <span className="font-mono text-slate-600 dark:text-slate-300">
                                                CaO = max(0, (130 × {cecVal} = {caTarget}) − {caVal}) × 3 × 0.5
                                            </span>
                                            <strong className="text-slate-900 dark:text-slate-100 whitespace-nowrap">{caNorm} {lang === 'uk' ? 'кг/га д.р.' : 'kg/ha'}</strong>
                                        </div>
                                        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg px-3.5 py-2.5 flex items-center justify-between gap-2">
                                            <span className="font-mono text-slate-600 dark:text-slate-300">
                                                MgO = max(0, (8 × {cecVal} = {mgTarget}) − {mgVal}) × 3 × 0.5
                                            </span>
                                            <strong className="text-slate-900 dark:text-slate-100 whitespace-nowrap">{mgNorm} {lang === 'uk' ? 'кг/га д.р.' : 'kg/ha'}</strong>
                                        </div>
                                        {amendTons > 0 && (
                                            <div className="md:col-span-2 bg-amber-50/70 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/70 rounded-lg px-3.5 py-2 flex items-center justify-between gap-2 text-amber-900 dark:text-amber-200">
                                                <span className="font-mono">
                                                    {lang === 'uk' ? 'Меліорант' : 'Amendment'} (pH {phVal} ≤ 6.8): round((7 − {phVal}) × 5)
                                                </span>
                                                <strong className="whitespace-nowrap">{amendTons} {lang === 'uk' ? 'т/га' : 't/ha'}</strong>
                                            </div>
                                        )}
                                    </div>
                                </div>
                            );
                        })()}
                    </section>

                    {/* Section 2: Fertigation */}
                    <section className="space-y-4 pt-6 border-t border-slate-200 dark:border-slate-800">
                        <div>
                            <h3 className="text-lg font-bold text-slate-900 dark:text-slate-100">{t('refFertigationMethodologyTitle', lang)}</h3>
                            <p className="text-sm text-slate-600 dark:text-slate-300 mt-0.5">{t('refFertigationMethodologyDesc', lang)}</p>
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs text-slate-700 dark:text-slate-200">
                            <div className="p-4 border border-slate-200 dark:border-slate-800 rounded-lg space-y-2.5">
                                <h4 className="font-semibold text-slate-900 dark:text-slate-100 text-sm">
                                    {lang === 'uk'
                                        ? 'Балансовий метод розрахунку фертигації (кг/га д.р.)'
                                        : lang === 'es'
                                            ? 'Método de balance para fertirrigación (kg/ha i.a.)'
                                            : 'Balance Method for Fertigation (kg/ha a.i.)'}
                                </h4>
                                <div className="space-y-1.5 font-mono bg-slate-50 dark:bg-slate-800/60 p-3 rounded border border-slate-200 dark:border-slate-800">
                                    <div>N = max(0, (K_N × Врожай) − (N_ґрунт × 3 × {formatUtilPct(soilUtil.N)}) − N_мінер)</div>
                                    <div>P₂O₅ = max(0, (K_P × Врожай) − (P₂O₅_ґрунт × 3 × {formatUtilPct(soilUtil.P2O5)}))</div>
                                    <div>K₂O = max(0, (K_K × Врожай) − (K₂O_ґрунт × 3 × {formatUtilPct(soilUtil.K2O)}))</div>
                                    <div>CaO = max(0, (K_Ca × Врожай) − (CaO_ґрунт × 3 × {formatUtilPct(soilUtil.CaO)}))</div>
                                    <div>MgO = max(0, (K_Mg × Врожай) − (MgO_ґрунт × 3 × {formatUtilPct(soilUtil.MgO)}))</div>
                                </div>
                                <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
                                    {lang === 'uk'
                                        ? `Запаси елемента в орному шарі ґрунту (0–25 см) обчислюються як вміст (мг/кг) × 3 (кг/га) з урахуванням коефіцієнта засвоєння з ґрунту (налаштовується кнопкою «Засвоєння з ґрунту» у налаштуваннях). N_мінер — сезонна мінералізація азоту (за замовчуванням ${DEFAULT_NITROGEN_MINERALIZATION} кг/га, редагується для кожної культури).`
                                        : `Topsoil reserves are calculated as soil test (mg/kg) × 3 (kg/ha) multiplied by the seasonal soil uptake percentage (configurable in Settings). N_miner is seasonal soil nitrogen mineralization (default ${DEFAULT_NITROGEN_MINERALIZATION} kg/ha, editable per crop).`}
                                </p>
                            </div>

                            <div className="p-4 border border-slate-200 dark:border-slate-800 rounded-lg space-y-2.5">
                                <h4 className="font-semibold text-slate-900 dark:text-slate-100 text-sm">
                                    {lang === 'uk' ? 'Стартове добриво та баланс азоту' : lang === 'es' ? 'Fertilizante de arranque y balance de N' : 'Starter Fertilizer & Nitrogen Balance'}
                                </h4>
                                <ul className="space-y-2 text-slate-600 dark:text-slate-300 leading-relaxed list-disc pl-4">
                                    <li>
                                        {lang === 'uk'
                                            ? 'У комплексній програмі елементи живлення (N, P₂O₅, K₂O, CaO, MgO), внесені з основними добривами, автоматично віднімаються від потреби, що береться для розрахунку фертигації.'
                                            : lang === 'es'
                                                ? 'En el programa integral, los nutrientes aplicados con los fertilizantes de fondo se descuentan automáticamente de la necesidad de fertirrigación.'
                                                : 'In the comprehensive program, nutrients applied with basic fertilizers are automatically subtracted from the fertigation needs.'}
                                    </li>
                                    <li>
                                        {lang === 'uk'
                                            ? 'Стартове добриво автоматично розраховується за K₂O (за замовчуванням 50% від потреби фертигації + непокритий дефіцит K₂O з основного): Норма = round((Ціль_K₂O / %_K_добрива) × 100).'
                                            : lang === 'es'
                                                ? 'El fertilizante de arranque se calcula por K₂O (50% por defecto de la fertirrigación + déficit de K₂O de fondo).'
                                                : 'Starter fertilizer auto-calculates by K₂O (default 50% of fertigation K₂O + uncovered basic K₂O deficit): Rate = round((Target_K₂O / K_content%) × 100).'}
                                    </li>
                                    <li>
                                        {lang === 'uk'
                                            ? 'Надлишок основного внесення (понад норму корекції ґрунту, плюс увесь основний N) та всі елементи зі стартового добрива автоматично віднімаються перед розрахунком фертигації.'
                                            : lang === 'es'
                                                ? 'El excedente del abonado de fondo (sobre la corrección del suelo, más todo el N de fondo) y todos los nutrientes del arranque se descuentan automáticamente antes de la fertirrigación.'
                                                : 'Any surplus from basic application (above soil-correction norms, plus all basic N) and all nutrients from starter fertilizer are automatically deducted before calculating fertigation.'}
                                    </li>
                                    <li>
                                        {lang === 'uk'
                                            ? 'Нітрат кальцію (26.3% CaO) містить 15.5% N, а калійна селітра (46% K₂O) — 13.5% N. Цей супутній азот автоматично віднімається перед розрахунком аміачної селітри (34.4%) чи карбаміду (46.2%).'
                                            : lang === 'es'
                                                ? 'El nitrato de calcio (26.3% CaO) aporta 15.5% N y el nitrato de potasio (46% K₂O) 13.5% N; ambos se descuentan antes de calcular nitrato de amonio (34.4%) o urea (46.2%).'
                                                : 'Calcium nitrate (26.3% CaO) supplies 15.5% N and potassium nitrate (46% K₂O) supplies 13.5% N; both are automatically deducted before calculating ammonium nitrate (34.4%) or urea (46.2%).'}
                                    </li>
                                </ul>
                            </div>
                        </div>
                    </section>
                </div>
            )}

            {/* TAB 3: FERTILIZERS & AMENDMENTS */}
            {activeTab === 'fertilizers' && (
                <div className="space-y-8">
                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                        {/* Simple Basic Fertilizers */}
                        <section className="space-y-2.5">
                            <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">{t('refSimpleFertilizersTitle', lang)}</h3>
                            <div className="border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
                                <table className="min-w-full text-sm">
                                    <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-800">
                                        <tr>
                                            <th className="py-2.5 px-4 text-left font-semibold">{t('element', lang)}</th>
                                            <th className="py-2.5 px-4 text-left font-semibold">{t('fertilizerNameHeader', lang)}</th>
                                            <th className="py-2.5 px-4 text-right font-semibold">%</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800 tabular-nums">
                                        {Object.entries(SIMPLE_FERTILIZERS).flatMap(([element, list]) =>
                                            list.map((fert) => (
                                                <tr key={`${element}-${fert.value}`} className="hover:bg-slate-50 dark:hover:bg-slate-800/70">
                                                    <td className="py-2.5 px-4 font-semibold text-slate-800 dark:text-slate-100">{element}</td>
                                                    <td className="py-2.5 px-4 text-slate-700 dark:text-slate-200">{fert.label[lang]}</td>
                                                    <td className="py-2.5 px-4 text-right font-semibold text-emerald-700 dark:text-emerald-400">{fert.value}%</td>
                                                </tr>
                                            ))
                                        )}
                                    </tbody>
                                </table>
                            </div>
                        </section>

                        {/* Water-Soluble Fertigation Fertilizers */}
                        <section className="space-y-2.5">
                            <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">{t('refFertigationFertilizersTitle', lang)}</h3>
                            <div className="border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
                                <table className="min-w-full text-sm">
                                    <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-800">
                                        <tr>
                                            <th className="py-2.5 px-4 text-left font-semibold">{t('element', lang)}</th>
                                            <th className="py-2.5 px-4 text-left font-semibold">{t('fertilizerNameHeader', lang)}</th>
                                            <th className="py-2.5 px-4 text-right font-semibold">{t('composition', lang)}</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800 tabular-nums">
                                        {FERTIGATION_FERTILIZERS.map((item) => (
                                            <tr key={item.key} className="hover:bg-slate-50 dark:hover:bg-slate-800/70">
                                                <td className="py-2.5 px-4 font-semibold text-slate-800 dark:text-slate-100">{item.nutrient}</td>
                                                <td className="py-2.5 px-4 text-slate-700 dark:text-slate-200">{t(item.key, lang)}</td>
                                                <td className="py-2.5 px-4 text-right font-semibold text-emerald-700 dark:text-emerald-400">{item.pct}</td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        </section>
                    </div>

                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                        {/* Complex & Starter Presets */}
                        <section className="space-y-2.5">
                            <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">{t('refComplexPresetsTitle', lang)}</h3>
                            <div className="border border-slate-200 dark:border-slate-800 rounded-lg overflow-x-auto">
                                <table className="min-w-full text-sm">
                                    <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-800">
                                        <tr>
                                            <th className="py-2.5 px-3 text-left font-semibold">{t('fertilizerNameHeader', lang)}</th>
                                            <th className="py-2.5 px-3 text-right font-semibold">N</th>
                                            <th className="py-2.5 px-3 text-right font-semibold">P₂O₅</th>
                                            <th className="py-2.5 px-3 text-right font-semibold">K₂O</th>
                                            <th className="py-2.5 px-3 text-right font-semibold">CaO</th>
                                            <th className="py-2.5 px-3 text-right font-semibold">MgO</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800 tabular-nums">
                                        {COMPLEX_PRESETS.map((preset) => (
                                            <tr key={preset.nameKey} className="hover:bg-slate-50 dark:hover:bg-slate-800/70">
                                                <td className="py-2.5 px-3 font-medium text-slate-800 dark:text-slate-100">{t(preset.nameKey, lang)}</td>
                                                <td className="py-2.5 px-3 text-right text-slate-700 dark:text-slate-200">{preset.n}%</td>
                                                <td className="py-2.5 px-3 text-right text-slate-700 dark:text-slate-200">{preset.p2o5}%</td>
                                                <td className="py-2.5 px-3 text-right text-slate-700 dark:text-slate-200">{preset.k2o}%</td>
                                                <td className="py-2.5 px-3 text-right text-slate-700 dark:text-slate-200">{preset.cao}%</td>
                                                <td className="py-2.5 px-3 text-right text-slate-700 dark:text-slate-200">{preset.mgo}%</td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        </section>

                        {/* Amendments */}
                        <section className="space-y-2.5">
                            <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">{t('refAmendmentsTitle', lang)}</h3>
                            <div className="border border-slate-200 dark:border-slate-800 rounded-lg overflow-x-auto">
                                <table className="min-w-full text-sm">
                                    <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-800">
                                        <tr>
                                            <th className="py-2.5 px-4 text-left font-semibold">{t('amendmentLabel', lang)}</th>
                                            <th className="py-2.5 px-4 text-right font-semibold">{t('refCaOEffect', lang)}</th>
                                            <th className="py-2.5 px-4 text-right font-semibold">{t('refMgOEffect', lang)}</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800 tabular-nums">
                                        {AMENDMENTS.map((amend) => {
                                            const effect = AMENDMENT_EFFECTS[amend.value];
                                            const availCa = Math.round(effect.calcium * effect.calciumUtilization);
                                            const availMg = Math.round(effect.magnesium * effect.magnesiumUtilization);
                                            const caPct = Math.round(effect.calciumUtilization * 100);
                                            const mgPct = Math.round(effect.magnesiumUtilization * 100);
                                            return (
                                                <tr key={amend.value} className="hover:bg-slate-50 dark:hover:bg-slate-800/70">
                                                    <td className="py-2.5 px-4 font-medium text-slate-800 dark:text-slate-100">{amend.label[lang]}</td>
                                                    <td className="py-2.5 px-4 text-right">
                                                        <span className="font-semibold text-emerald-700 dark:text-emerald-400">+{availCa} {lang === 'uk' ? 'кг' : 'kg'}</span>
                                                        <span className="block text-[11px] text-slate-500 dark:text-slate-400">
                                                            {effect.calcium} {lang === 'uk' ? 'кг' : 'kg'} × {caPct}%
                                                        </span>
                                                    </td>
                                                    <td className="py-2.5 px-4 text-right">
                                                        <span className="font-semibold text-emerald-700 dark:text-emerald-400">+{availMg} {lang === 'uk' ? 'кг' : 'kg'}</span>
                                                        <span className="block text-[11px] text-slate-500 dark:text-slate-400">
                                                            {effect.magnesium} {lang === 'uk' ? 'кг' : 'kg'} × {mgPct}%
                                                        </span>
                                                    </td>
                                                </tr>
                                            );
                                        })}
                                    </tbody>
                                </table>
                            </div>
                        </section>
                    </div>
                </div>
            )}
        </main>
    );
};
