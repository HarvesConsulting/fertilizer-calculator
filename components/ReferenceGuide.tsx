import React, { useEffect, useMemo, useState } from 'react';
import {
    AMENDMENTS,
    AMENDMENT_EFFECTS,
    SIMPLE_FERTILIZERS,
} from '../constants';
import { Language, t } from '../i18n';
import { calculateNutrientNeeds } from '../utils/nutrientCalculations';
import { isNonIrrigatedTopdressingCrop } from '../utils/fertigationCalculator';
import { getEffectiveCultureParams, type FertigationRatioSettings } from '../utils/fertigationSettings';
import {
    addCustomCrop,
    createDefaultSchedule,
    DEFAULT_NITROGEN_MINERALIZATION,
    DEFAULT_POTASSIUM_RANGES,
    deleteCustomCrop,
    getEffectiveBaseCultureParams,
    getEffectiveCultures,
    getEffectiveSchedule,
    getSchedulesForCulture,
    hasAnyCropReferenceModifications,
    isCropModified,
    isCustomCrop,
    resetAllCropReferences,
    resetCropToDefaults,
    saveCropReferenceChanges,
    type CropScheduleData,
    type CropScheduleDistributionRow,
} from '../utils/cropReferenceStorage';

interface ReferenceGuideProps {
    lang: Language;
    onSelectCulture?: (cultureKey: string) => void;
    ratioSettings?: FertigationRatioSettings;
    onCropReferencesChange?: (editedCropKey?: string, ratiosUpdated?: boolean) => void;
}

type RefTab = 'crops' | 'methodology' | 'fertilizers';
type CropSubView = 'detail' | 'matrix';

interface EditableKRange {
    min: string;
    max: string;
    isInfinity: boolean;
    value: string;
}

interface EditableScheduleRow {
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
    { key: 'ammoniumNitrate', nutrient: 'N', pct: '34%' },
    { key: 'urea', nutrient: 'N', pct: '46%' },
    { key: 'phosphoricAcid', nutrient: 'P₂O₅', pct: '68%' },
    { key: 'potassiumSulfate', nutrient: 'K₂O', pct: '52%' },
    { key: 'potassiumNitrate', nutrient: 'K₂O (+N)', pct: '46% K₂O + 13.5% N' },
    { key: 'calciumNitrate', nutrient: 'CaO (+N)', pct: '26% CaO + 15.5% N' },
    { key: 'magnesiumSulfate', nutrient: 'MgO', pct: '16%' },
] as const;

function formatRangeLabel(min: number, max: number): string {
    if (max === Infinity) return `> ${Math.max(0, min - 1)}`;
    return `${min}–${max}`;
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
    const [editNitrogenMineralization, setEditNitrogenMineralization] = useState(String(DEFAULT_NITROGEN_MINERALIZATION));
    const [editCalciumFactor, setEditCalciumFactor] = useState('');
    const [editMagnesiumFactor, setEditMagnesiumFactor] = useState('');
    const [editKRanges, setEditKRanges] = useState<EditableKRange[]>([]);
    const [editScheduleRows, setEditScheduleRows] = useState<EditableScheduleRow[] | null>(null);
    const [editCreatedNewSchedule, setEditCreatedNewSchedule] = useState(false);
    const [editError, setEditError] = useState<string | null>(null);

    // Add custom crop panel
    const [isAddCropOpen, setIsAddCropOpen] = useState(false);
    const [newCropName, setNewCropName] = useState('');
    const [newCropN, setNewCropN] = useState('2.5');
    const [newCropNMin, setNewCropNMin] = useState(String(DEFAULT_NITROGEN_MINERALIZATION));
    const [newCropCa, setNewCropCa] = useState('0.5');
    const [newCropMg, setNewCropMg] = useState('0.2');
    const [newCropWithSchedule, setNewCropWithSchedule] = useState(true);
    const [newCropWeeks, setNewCropWeeks] = useState('10');
    const [newCropError, setNewCropError] = useState<string | null>(null);

    // Interactive sandbox values for the live worked example
    const [sampleYield, setSampleYield] = useState<string>('100');
    const [sampleN, setSampleN] = useState<string>('5');
    const [sampleK, setSampleK] = useState<string>('100');
    const [sampleP, setSampleP] = useState<string>('25');
    const [sampleCec, setSampleCec] = useState<string>('15');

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

    const sortedPotassiumRanges = useMemo(() => {
        if (!activeParams) return [];
        return [...activeParams.potassiumRanges].sort((a, b) => a.min - b.min);
    }, [activeParams]);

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
                ph: '7.0',
                phosphorus: sampleP || '0',
                potassium: sampleK || '0',
                calcium: '2000',
                magnesium: '100',
                cec: sampleCec || '0',
                amendment: '',
            },
            ratioSettings
        );
    }, [activeCrop, sampleYield, sampleN, sampleK, sampleP, sampleCec, ratioSettings, refRevision]);

    const matchedKRange = useMemo(() => {
        const kVal = parseFloat(sampleK || '0') || 0;
        return activeParams?.potassiumRanges.find((r) => kVal >= r.min && kVal <= r.max);
    }, [activeParams, sampleK]);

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
        setEditNitrogenMineralization(
            String(activeBaseParams.nitrogenMineralization ?? DEFAULT_NITROGEN_MINERALIZATION)
        );
        setEditCalciumFactor(String(activeBaseParams.calciumFactor));
        setEditMagnesiumFactor(String(activeBaseParams.magnesiumFactor));
        setEditKRanges(
            [...activeBaseParams.potassiumRanges]
                .sort((a, b) => a.min - b.min)
                .map((r) => ({
                    min: String(r.min),
                    max: r.max === Infinity ? '' : String(r.max),
                    isInfinity: r.max === Infinity,
                    value: String(r.value),
                }))
        );
        setEditScheduleRows(
            sched
                ? sched.distribution.map((row) => ({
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
                    ? sched.distribution.map((row) => ({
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
        const nMineralization = parseLocaleNum(
            editNitrogenMineralization,
            activeBaseParams.nitrogenMineralization ?? DEFAULT_NITROGEN_MINERALIZATION
        );
        const caFactor = parseLocaleNum(editCalciumFactor, activeBaseParams.calciumFactor);
        const mgFactor = parseLocaleNum(editMagnesiumFactor, activeBaseParams.magnesiumFactor);

        const parsedRanges = editKRanges
            .map((r) => ({
                min: parseLocaleNum(r.min, 0),
                max: r.isInfinity ? Infinity : parseLocaleNum(r.max, 0),
                value: parseLocaleNum(r.value, 0),
            }))
            .sort((a, b) => b.min - a.min);

        let nextSchedule: CropScheduleData | null = null;
        if (editScheduleRows && editScheduleRows.length > 0) {
            const distribution: CropScheduleDistributionRow[] = editScheduleRows.map((row) => ({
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

        const ratiosChanged =
            caFactor !== activeBaseParams.calciumFactor || mgFactor !== activeBaseParams.magnesiumFactor;

        saveCropReferenceChanges({
            cultureKey: activeCrop.key,
            displayName: trimmedName,
            lang,
            params: {
                nitrogenFactor: nFactor,
                nitrogenMineralization: nMineralization,
                calciumFactor: caFactor,
                magnesiumFactor: mgFactor,
                potassiumRanges: parsedRanges.length > 0 ? parsedRanges : DEFAULT_POTASSIUM_RANGES,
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
        onCropReferencesChange?.(activeCrop.key, ratiosChanged);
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
            nitrogenFactor: parseLocaleNum(newCropN, 2.5),
            nitrogenMineralization: parseLocaleNum(newCropNMin, DEFAULT_NITROGEN_MINERALIZATION),
            calciumFactor: parseLocaleNum(newCropCa, 0.5),
            magnesiumFactor: parseLocaleNum(newCropMg, 0.2),
            createSchedule: newCropWithSchedule,
            weeksCount: Math.max(2, Math.min(30, Math.round(parseLocaleNum(newCropWeeks, 10)))),
        });

        setIsAddCropOpen(false);
        setNewCropName('');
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

    const handleUpdateKRange = (idx: number, patch: Partial<EditableKRange>) => {
        setEditKRanges((prev) => prev.map((row, i) => (i === idx ? { ...row, ...patch } : row)));
    };

    const handleAddKRangeRow = () => {
        setEditKRanges((prev) => [...prev, { min: '0', max: '50', isInfinity: false, value: '150' }]);
    };

    const handleRemoveKRangeRow = (idx: number) => {
        setEditKRanges((prev) => (prev.length <= 1 ? prev : prev.filter((_, i) => i !== idx)));
    };

    const handleUpdateScheduleCell = (
        weekIdx: number,
        col: keyof EditableScheduleRow,
        val: string
    ) => {
        setEditScheduleRows((prev) =>
            prev ? prev.map((row, i) => (i === weekIdx ? { ...row, [col]: val } : row)) : prev
        );
    };

    const handleAddScheduleWeek = () => {
        setEditScheduleRows((prev) =>
            prev ? [...prev, { N: '0', P: '0', K: '0', Ca: '0', Mg: '0' }] : prev
        );
    };

    const handleRemoveLastScheduleWeek = () => {
        setEditScheduleRows((prev) => (prev && prev.length > 1 ? prev.slice(0, -1) : prev));
    };

    const handleCreateEmptyScheduleInEdit = () => {
        const def = createDefaultSchedule(12);
        setEditScheduleRows(
            def.distribution.map((row) => ({
                N: roundPctDisplay(row.N),
                P: roundPctDisplay(row.P),
                K: roundPctDisplay(row.K),
                Ca: roundPctDisplay(row.Ca),
                Mg: roundPctDisplay(row.Mg),
            }))
        );
        setEditCreatedNewSchedule(true);
    };

    const handleNormalizeScheduleColumn = (col: keyof EditableScheduleRow) => {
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

    const getMatrixKForSample = (
        ranges: { min: number; max: number; value: number }[],
        probeValue: number
    ) => {
        const match = ranges.find((r) => probeValue >= r.min && probeValue <= r.max);
        return match ? match.value : '—';
    };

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
        <main className="bg-white rounded-2xl border border-slate-200 p-5 md:p-8 space-y-6">
            {/* Page header */}
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 border-b border-slate-200 pb-5">
                <div className="space-y-1 max-w-3xl">
                    <h2 className="text-2xl font-bold text-slate-900 tracking-tight">{t('refTitle', lang)}</h2>
                    <p className="text-sm text-slate-600 leading-relaxed">{t('refSubtitle', lang)}</p>
                </div>

                {activeTab === 'crops' && anyModified && (
                    <div className="flex items-center gap-2 shrink-0">
                        {confirmAction === 'resetAll' ? (
                            <div className="flex items-center gap-2 bg-amber-50 border border-amber-200 rounded-lg px-3 py-1.5">
                                <span className="text-xs font-semibold text-amber-900">
                                    {t('refConfirmResetAllCrops', lang)}
                                </span>
                                <button
                                    type="button"
                                    onClick={handleResetAll}
                                    className="text-xs font-bold text-rose-700 hover:underline"
                                >
                                    {t('refResetAllCropsButton', lang)}
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setConfirmAction(null)}
                                    className="text-xs font-semibold text-slate-600 hover:text-slate-900"
                                >
                                    {t('refCancelEditButton', lang)}
                                </button>
                            </div>
                        ) : (
                            <button
                                type="button"
                                onClick={handleResetAll}
                                className="px-3 py-1.5 text-xs font-semibold text-slate-600 hover:text-slate-900 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-lg transition-colors whitespace-nowrap"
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
                    className="flex items-center justify-between gap-3 px-4 py-3 bg-emerald-50 border border-emerald-200 rounded-xl text-sm font-medium text-emerald-900"
                >
                    <span>{statusBanner}</span>
                    <button
                        type="button"
                        onClick={() => setStatusBanner(null)}
                        className="text-xs font-semibold text-emerald-700 hover:text-emerald-950"
                    >
                        ✕
                    </button>
                </div>
            )}

            {/* Primary Navigation Tabs */}
            <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg w-fit">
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
                                ? 'bg-white text-emerald-700 shadow-sm'
                                : 'text-slate-600 hover:text-slate-900'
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
                                className="w-full pl-10 pr-4 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600/15 focus:border-emerald-600"
                            />
                        </div>

                        <div className="flex flex-wrap items-center gap-2.5 self-start sm:self-auto">
                            <button
                                type="button"
                                onClick={() => {
                                    setIsAddCropOpen((prev) => !prev);
                                    setNewCropError(null);
                                }}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-lg transition-colors whitespace-nowrap"
                            >
                                <span>+</span>
                                <span>{t('refAddCropButton', lang)}</span>
                            </button>

                            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
                                <button
                                    type="button"
                                    onClick={() => setCropSubView('detail')}
                                    className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                                        cropSubView === 'detail'
                                            ? 'bg-white text-slate-900 shadow-sm'
                                            : 'text-slate-600 hover:text-slate-900'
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
                                            ? 'bg-white text-slate-900 shadow-sm'
                                            : 'text-slate-600 hover:text-slate-900'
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
                            className="border border-emerald-200 bg-emerald-50/40 rounded-xl p-4 md:p-5 space-y-4"
                        >
                            <div className="flex items-center justify-between gap-3">
                                <h3 className="text-sm font-bold text-slate-900">{t('refAddCropTitle', lang)}</h3>
                                <button
                                    type="button"
                                    onClick={() => setIsAddCropOpen(false)}
                                    className="text-xs font-semibold text-slate-500 hover:text-slate-800"
                                >
                                    {t('refCancelEditButton', lang)}
                                </button>
                            </div>

                            {newCropError && (
                                <p className="text-xs font-semibold text-rose-700">{newCropError}</p>
                            )}

                            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
                                <label className="block text-xs text-slate-700 sm:col-span-2 lg:col-span-1">
                                    <span className="block mb-1 font-semibold">{t('refCropNameLabel', lang)}</span>
                                    <input
                                        type="text"
                                        value={newCropName}
                                        onChange={(e) => setNewCropName(e.target.value)}
                                        placeholder={lang === 'uk' ? 'Наприклад: Шпинат' : 'e.g. Spinach'}
                                        className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg text-sm font-medium focus:outline-none focus:border-emerald-600"
                                    />
                                </label>
                                <label className="block text-xs text-slate-700">
                                    <span className="block mb-1 font-semibold">N ({t('refNitrogenFactorUnit', lang)})</span>
                                    <input
                                        type="number"
                                        min="0"
                                        step="any"
                                        value={newCropN}
                                        onChange={(e) => setNewCropN(e.target.value)}
                                        className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg text-sm font-semibold tabular-nums focus:outline-none focus:border-emerald-600"
                                    />
                                </label>
                                <label className="block text-xs text-slate-700">
                                    <span className="block mb-1 font-semibold">
                                        {t('refNitrogenMineralizationLabel', lang)} ({t('refNitrogenMineralizationUnit', lang)})
                                    </span>
                                    <input
                                        type="number"
                                        min="0"
                                        step="any"
                                        value={newCropNMin}
                                        onChange={(e) => setNewCropNMin(e.target.value)}
                                        className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg text-sm font-semibold tabular-nums focus:outline-none focus:border-emerald-600"
                                    />
                                </label>
                                <label className="block text-xs text-slate-700">
                                    <span className="block mb-1 font-semibold">CaO / K₂O</span>
                                    <input
                                        type="number"
                                        min="0"
                                        step="any"
                                        value={newCropCa}
                                        onChange={(e) => setNewCropCa(e.target.value)}
                                        className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg text-sm font-semibold tabular-nums focus:outline-none focus:border-emerald-600"
                                    />
                                </label>
                                <label className="block text-xs text-slate-700">
                                    <span className="block mb-1 font-semibold">MgO / K₂O</span>
                                    <input
                                        type="number"
                                        min="0"
                                        step="any"
                                        value={newCropMg}
                                        onChange={(e) => setNewCropMg(e.target.value)}
                                        className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg text-sm font-semibold tabular-nums focus:outline-none focus:border-emerald-600"
                                    />
                                </label>
                            </div>

                            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                                <div className="flex flex-wrap items-center gap-4">
                                    <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
                                        <input
                                            type="checkbox"
                                            checked={newCropWithSchedule}
                                            onChange={(e) => setNewCropWithSchedule(e.target.checked)}
                                            className="h-4 w-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-600"
                                        />
                                        <span>{t('refCreateScheduleOption', lang)}</span>
                                    </label>
                                    {newCropWithSchedule && (
                                        <label className="inline-flex items-center gap-2 text-xs text-slate-700">
                                            <span className="font-medium">{t('refInitialWeeksLabel', lang)}:</span>
                                            <input
                                                type="number"
                                                min="2"
                                                max="30"
                                                step="1"
                                                value={newCropWeeks}
                                                onChange={(e) => setNewCropWeeks(e.target.value)}
                                                className="w-16 px-2 py-1 bg-white border border-slate-300 rounded-md text-center text-sm font-semibold tabular-nums focus:outline-none focus:border-emerald-600"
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
                            <aside className="lg:col-span-4 xl:col-span-3 border border-slate-200 rounded-xl bg-slate-50/60 overflow-hidden">
                                <div className="px-4 py-2.5 border-b border-slate-200 bg-slate-100/70 flex items-center justify-between text-xs font-semibold text-slate-600 tabular-nums">
                                    <span>{t('refAllCropsCount', lang, { count: filteredCultures.length })}</span>
                                </div>
                                <div className="max-h-[300px] lg:max-h-[680px] overflow-y-auto divide-y divide-slate-200/70">
                                    {filteredCultures.length === 0 ? (
                                        <p className="p-4 text-sm text-slate-500 text-center">{t('refNoCropsFound', lang)}</p>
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
                                                            : 'hover:bg-white text-slate-800'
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
                                                                            ? 'text-sky-700'
                                                                            : 'text-amber-700'
                                                                }`}
                                                            >
                                                                {custom ? t('refCustomMark', lang) : t('refModifiedMark', lang)}
                                                            </span>
                                                        )}
                                                    </div>
                                                    {params && (
                                                        <div
                                                            className={`text-xs mt-0.5 tabular-nums ${
                                                                isSelected ? 'text-emerald-100' : 'text-slate-500'
                                                            }`}
                                                        >
                                                            N ×{params.nitrogenFactor} · Ca {params.calciumFactor} · Mg {params.magnesiumFactor}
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
                                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-200">
                                    <div>
                                        <div className="flex items-center gap-2.5 flex-wrap">
                                            <h3 className="text-xl font-bold text-slate-900">{activeCrop.name[lang]}</h3>
                                            {currentIsCustom && (
                                                <span className="text-xs font-semibold text-sky-700">
                                                    · {t('refCustomMark', lang)}
                                                </span>
                                            )}
                                            {!currentIsCustom && currentIsModified && (
                                                <span className="text-xs font-semibold text-amber-700">
                                                    · {t('refModifiedMark', lang)}
                                                </span>
                                            )}
                                        </div>
                                        <p className="text-xs text-slate-500 mt-1">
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
                                                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-800 bg-white hover:bg-slate-50 border border-slate-300 rounded-lg transition-colors whitespace-nowrap"
                                                >
                                                    <svg xmlns="http://www.w3.org/2000/svg" className="h-3.5 w-3.5 text-slate-600" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                                        <path strokeLinecap="round" strokeLinejoin="round" d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" />
                                                    </svg>
                                                    <span>{t('refEditCropButton', lang)}</span>
                                                </button>

                                                {!currentIsCustom && currentIsModified && (
                                                    confirmAction === 'resetCrop' ? (
                                                        <div className="inline-flex items-center gap-2 px-3 py-1.5 bg-amber-50 border border-amber-200 rounded-lg text-xs">
                                                            <span className="font-semibold text-amber-900">{t('refConfirmResetCrop', lang)}</span>
                                                            <button
                                                                type="button"
                                                                onClick={handleResetCurrentCrop}
                                                                className="font-bold text-rose-700 hover:underline"
                                                            >
                                                                {t('refResetCropButton', lang)}
                                                            </button>
                                                            <button
                                                                type="button"
                                                                onClick={() => setConfirmAction(null)}
                                                                className="font-semibold text-slate-600"
                                                            >
                                                                ✕
                                                            </button>
                                                        </div>
                                                    ) : (
                                                        <button
                                                            type="button"
                                                            onClick={handleResetCurrentCrop}
                                                            className="px-3 py-2 text-xs font-semibold text-amber-800 bg-amber-50 hover:bg-amber-100 border border-amber-200 rounded-lg transition-colors whitespace-nowrap"
                                                        >
                                                            {t('refResetCropButton', lang)}
                                                        </button>
                                                    )
                                                )}

                                                {currentIsCustom && (
                                                    confirmAction === 'deleteCrop' ? (
                                                        <div className="inline-flex items-center gap-2 px-3 py-1.5 bg-rose-50 border border-rose-200 rounded-lg text-xs">
                                                            <span className="font-semibold text-rose-900">{t('refConfirmDeleteCrop', lang)}</span>
                                                            <button
                                                                type="button"
                                                                onClick={handleDeleteCurrentCustomCrop}
                                                                className="font-bold text-rose-700 hover:underline"
                                                            >
                                                                {t('refDeleteCropButton', lang)}
                                                            </button>
                                                            <button
                                                                type="button"
                                                                onClick={() => setConfirmAction(null)}
                                                                className="font-semibold text-slate-600"
                                                            >
                                                                ✕
                                                            </button>
                                                        </div>
                                                    ) : (
                                                        <button
                                                            type="button"
                                                            onClick={handleDeleteCurrentCustomCrop}
                                                            className="px-3 py-2 text-xs font-semibold text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200 rounded-lg transition-colors whitespace-nowrap"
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
                                                    className="px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white hover:bg-slate-50 border border-slate-300 rounded-lg transition-colors whitespace-nowrap"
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
                                            <div className="px-4 py-2.5 bg-rose-50 border border-rose-200 rounded-lg text-xs font-semibold text-rose-800">
                                                {editError}
                                            </div>
                                        )}

                                        {/* Name & Core Coefficients */}
                                        <div className="border border-slate-200 rounded-xl p-4 bg-slate-50/50 space-y-4">
                                            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
                                                <label className="block text-xs text-slate-700 sm:col-span-2 lg:col-span-1">
                                                    <span className="block mb-1 font-semibold">{t('refCropNameLabel', lang)}</span>
                                                    <input
                                                        type="text"
                                                        value={editName}
                                                        onChange={(e) => setEditName(e.target.value)}
                                                        className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg text-sm font-semibold focus:outline-none focus:border-emerald-600"
                                                    />
                                                </label>
                                                <label className="block text-xs text-slate-700">
                                                    <span className="block mb-1 font-semibold">{t('refNitrogenFactorLabel', lang)}</span>
                                                    <input
                                                        type="number"
                                                        min="0"
                                                        step="any"
                                                        value={editNitrogenFactor}
                                                        onChange={(e) => setEditNitrogenFactor(e.target.value)}
                                                        className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg text-sm font-semibold tabular-nums focus:outline-none focus:border-emerald-600"
                                                    />
                                                </label>
                                                <label className="block text-xs text-slate-700">
                                                    <span className="block mb-1 font-semibold">
                                                        {t('refNitrogenMineralizationLabel', lang)} ({t('refNitrogenMineralizationUnit', lang)})
                                                    </span>
                                                    <input
                                                        type="number"
                                                        min="0"
                                                        step="any"
                                                        value={editNitrogenMineralization}
                                                        onChange={(e) => setEditNitrogenMineralization(e.target.value)}
                                                        className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg text-sm font-semibold tabular-nums focus:outline-none focus:border-emerald-600"
                                                    />
                                                </label>
                                                <label className="block text-xs text-slate-700">
                                                    <span className="block mb-1 font-semibold">{t('refCalciumFactorLabel', lang)}</span>
                                                    <input
                                                        type="number"
                                                        min="0"
                                                        step="any"
                                                        value={editCalciumFactor}
                                                        onChange={(e) => setEditCalciumFactor(e.target.value)}
                                                        className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg text-sm font-semibold tabular-nums focus:outline-none focus:border-emerald-600"
                                                    />
                                                </label>
                                                <label className="block text-xs text-slate-700">
                                                    <span className="block mb-1 font-semibold">{t('refMagnesiumFactorLabel', lang)}</span>
                                                    <input
                                                        type="number"
                                                        min="0"
                                                        step="any"
                                                        value={editMagnesiumFactor}
                                                        onChange={(e) => setEditMagnesiumFactor(e.target.value)}
                                                        className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg text-sm font-semibold tabular-nums focus:outline-none focus:border-emerald-600"
                                                    />
                                                </label>
                                            </div>
                                            {ratioSettings?.mode === 'global' && (
                                                <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
                                                    {t('refGlobalRatioOverrideNote', lang)}
                                                </p>
                                            )}
                                        </div>

                                        {/* Editable Potassium Ranges */}
                                        <div className="space-y-2.5">
                                            <div className="flex items-center justify-between gap-2">
                                                <h4 className="text-sm font-semibold text-slate-800">{t('refPotassiumTableTitle', lang)}</h4>
                                                <button
                                                    type="button"
                                                    onClick={handleAddKRangeRow}
                                                    className="px-2.5 py-1 text-xs font-semibold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-md transition-colors"
                                                >
                                                    + {t('refAddRangeRow', lang)}
                                                </button>
                                            </div>

                                            <div className="overflow-x-auto border border-slate-200 rounded-lg">
                                                <table className="min-w-full text-sm">
                                                    <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                                                        <tr>
                                                            <th className="py-2.5 px-3 text-left font-semibold">{t('refMinSoilK', lang)}</th>
                                                            <th className="py-2.5 px-3 text-left font-semibold">{t('refMaxSoilK', lang)}</th>
                                                            <th className="py-2.5 px-3 text-center font-semibold">{t('refUnlimitedMax', lang)}</th>
                                                            <th className="py-2.5 px-3 text-right font-semibold">{t('refFertigationKNeed', lang)}</th>
                                                            <th className="py-2.5 px-3 text-right font-semibold">CaO</th>
                                                            <th className="py-2.5 px-3 text-right font-semibold">MgO</th>
                                                            <th className="py-2.5 px-2 w-10"></th>
                                                        </tr>
                                                    </thead>
                                                    <tbody className="divide-y divide-slate-200 tabular-nums">
                                                        {editKRanges.map((row, idx) => {
                                                            const kVal = parseLocaleNum(row.value, 0);
                                                            const caPreview = Math.round(kVal * parseLocaleNum(editCalciumFactor, 0.5));
                                                            const mgPreview = Math.round(kVal * parseLocaleNum(editMagnesiumFactor, 0.2));
                                                            return (
                                                                <tr key={idx}>
                                                                    <td className="py-2 px-3">
                                                                        <input
                                                                            type="number"
                                                                            min="0"
                                                                            step="any"
                                                                            value={row.min}
                                                                            onChange={(e) => handleUpdateKRange(idx, { min: e.target.value })}
                                                                            className="w-24 px-2 py-1 bg-white border border-slate-300 rounded-md text-sm font-semibold focus:outline-none focus:border-emerald-600"
                                                                        />
                                                                    </td>
                                                                    <td className="py-2 px-3">
                                                                        {row.isInfinity ? (
                                                                            <span className="text-sm font-semibold text-slate-500 px-2">∞</span>
                                                                        ) : (
                                                                            <input
                                                                                type="number"
                                                                                min="0"
                                                                                step="any"
                                                                                value={row.max}
                                                                                onChange={(e) => handleUpdateKRange(idx, { max: e.target.value })}
                                                                                className="w-24 px-2 py-1 bg-white border border-slate-300 rounded-md text-sm font-semibold focus:outline-none focus:border-emerald-600"
                                                                            />
                                                                        )}
                                                                    </td>
                                                                    <td className="py-2 px-3 text-center">
                                                                        <input
                                                                            type="checkbox"
                                                                            checked={row.isInfinity}
                                                                            onChange={(e) =>
                                                                                handleUpdateKRange(idx, {
                                                                                    isInfinity: e.target.checked,
                                                                                    max: e.target.checked ? '' : row.max || '250',
                                                                                })
                                                                            }
                                                                            className="h-4 w-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-600"
                                                                        />
                                                                    </td>
                                                                    <td className="py-2 px-3 text-right">
                                                                        <input
                                                                            type="number"
                                                                            min="0"
                                                                            step="any"
                                                                            value={row.value}
                                                                            onChange={(e) => handleUpdateKRange(idx, { value: e.target.value })}
                                                                            className="w-24 px-2 py-1 bg-white border border-slate-300 rounded-md text-right text-sm font-semibold focus:outline-none focus:border-emerald-600"
                                                                        />
                                                                    </td>
                                                                    <td className="py-2 px-3 text-right text-slate-600">{caPreview}</td>
                                                                    <td className="py-2 px-3 text-right text-slate-600">{mgPreview}</td>
                                                                    <td className="py-2 px-2 text-right">
                                                                        {editKRanges.length > 1 && (
                                                                            <button
                                                                                type="button"
                                                                                onClick={() => handleRemoveKRangeRow(idx)}
                                                                                className="text-xs font-semibold text-slate-400 hover:text-rose-600 px-1.5 py-1"
                                                                                aria-label="Remove row"
                                                                            >
                                                                                ✕
                                                                            </button>
                                                                        )}
                                                                    </td>
                                                                </tr>
                                                            );
                                                        })}
                                                    </tbody>
                                                </table>
                                            </div>
                                        </div>

                                        {/* Editable Weekly Fertigation Distribution */}
                                        <div className="space-y-3">
                                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                                                <h4 className="text-sm font-semibold text-slate-800">{t('refWeeklyScheduleTitle', lang)}</h4>
                                                {availableSchedules.length > 1 && (
                                                    <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg self-start">
                                                        {availableSchedules.map((variant) => (
                                                            <button
                                                                key={variant.scheduleKey}
                                                                type="button"
                                                                onClick={() => handleSwitchScheduleVariant(variant.scheduleKey)}
                                                                className={`px-2.5 py-1 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                                                                    activeScheduleKey === variant.scheduleKey
                                                                        ? 'bg-white text-emerald-700 shadow-sm'
                                                                        : 'text-slate-600 hover:text-slate-900'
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
                                                    <div className="overflow-x-auto border border-slate-200 rounded-lg">
                                                        <table className="min-w-full text-sm">
                                                            <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                                                                <tr>
                                                                    <th className="py-2.5 px-3 text-left font-semibold">{t('refWeekCol', lang)}</th>
                                                                    <th className="py-2.5 px-2 text-right font-semibold">N (%)</th>
                                                                    <th className="py-2.5 px-2 text-right font-semibold">P₂O₅ (%)</th>
                                                                    <th className="py-2.5 px-2 text-right font-semibold">K₂O (%)</th>
                                                                    <th className="py-2.5 px-2 text-right font-semibold">CaO (%)</th>
                                                                    <th className="py-2.5 px-2 text-right font-semibold">MgO (%)</th>
                                                                </tr>
                                                            </thead>
                                                            <tbody className="divide-y divide-slate-200 tabular-nums">
                                                                {editScheduleRows.map((row, idx) => (
                                                                    <tr key={idx}>
                                                                        <td className="py-1.5 px-3 font-medium text-slate-700 whitespace-nowrap">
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
                                                                                    className="w-20 px-2 py-1 bg-white border border-slate-300 rounded-md text-right text-sm font-semibold focus:outline-none focus:border-emerald-600"
                                                                                />
                                                                            </td>
                                                                        ))}
                                                                    </tr>
                                                                ))}
                                                            </tbody>
                                                            {editScheduleTotals && (
                                                                <tfoot className="bg-slate-100 border-t border-slate-200 font-bold text-slate-800 tabular-nums">
                                                                    <tr>
                                                                        <td className="py-2.5 px-3">{t('totalLabel', lang)}</td>
                                                                        {(['N', 'P', 'K', 'Ca', 'Mg'] as const).map((col) => {
                                                                            const sum = Math.round(editScheduleTotals[col] * 10) / 10;
                                                                            const ok = sum === 0 || Math.abs(sum - 100) <= 0.2;
                                                                            return (
                                                                                <td
                                                                                    key={col}
                                                                                    className={`py-2.5 px-2 text-right ${
                                                                                        ok ? 'text-emerald-700' : 'text-amber-700'
                                                                                    }`}
                                                                                >
                                                                                    <div>{sum}%</div>
                                                                                    {!ok && sum > 0 && (
                                                                                        <button
                                                                                            type="button"
                                                                                            onClick={() => handleNormalizeScheduleColumn(col)}
                                                                                            className="text-[11px] font-semibold text-emerald-700 hover:underline mt-0.5"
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
                                                                className="px-3 py-1.5 text-xs font-semibold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-lg transition-colors"
                                                            >
                                                                + {t('refAddWeekButton', lang)}
                                                            </button>
                                                            {editScheduleRows.length > 1 && (
                                                                <button
                                                                    type="button"
                                                                    onClick={handleRemoveLastScheduleWeek}
                                                                    className="px-3 py-1.5 text-xs font-semibold text-slate-600 hover:text-slate-900 bg-white border border-slate-200 rounded-lg transition-colors"
                                                                >
                                                                    − {t('refRemoveWeekButton', lang)}
                                                                </button>
                                                            )}
                                                        </div>
                                                        {scheduleHasNon100Total && (
                                                            <span className="text-xs font-medium text-amber-800">
                                                                {t('refScheduleSumWarning', lang)}
                                                            </span>
                                                        )}
                                                    </div>
                                                </div>
                                            ) : (
                                                <div className="p-4 border border-slate-200 rounded-lg bg-slate-50 flex flex-wrap items-center justify-between gap-3">
                                                    <span className="text-sm text-slate-600">{t('refNoWeeklyScheduleDesc', lang)}</span>
                                                    <button
                                                        type="button"
                                                        onClick={handleCreateEmptyScheduleInEdit}
                                                        className="px-3.5 py-2 text-xs font-semibold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-lg transition-colors whitespace-nowrap"
                                                    >
                                                        + {t('refCreateScheduleButton', lang)}
                                                    </button>
                                                </div>
                                            )}
                                        </div>

                                        {/* Bottom Save/Cancel bar */}
                                        <div className="flex items-center justify-end gap-2.5 pt-4 border-t border-slate-200">
                                            <button
                                                type="button"
                                                onClick={handleCancelEdit}
                                                className="px-4 py-2 text-sm font-semibold text-slate-700 bg-white hover:bg-slate-50 border border-slate-300 rounded-lg transition-colors"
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
                                        {ratioSettings?.mode === 'global' && (
                                            <div className="px-4 py-2.5 bg-amber-50 border border-amber-200 rounded-lg text-xs font-medium text-amber-900">
                                                {t('refGlobalRatioOverrideNote', lang)}
                                            </div>
                                        )}

                                        {/* Key Coefficients */}
                                        {activeParams && (
                                            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
                                                <div className="p-4 rounded-lg border border-slate-200 bg-slate-50/70">
                                                    <div className="text-xs text-slate-500">{t('refNitrogenFactorLabel', lang)}</div>
                                                    <div className="text-2xl font-bold text-slate-900 mt-1 tabular-nums">
                                                        {activeParams.nitrogenFactor}
                                                    </div>
                                                    <div className="text-xs text-slate-500 mt-0.5">{t('refNitrogenFactorUnit', lang)}</div>
                                                </div>
                                                <div className="p-4 rounded-lg border border-slate-200 bg-slate-50/70">
                                                    <div className="text-xs text-slate-500">{t('refNitrogenMineralizationLabel', lang)}</div>
                                                    <div className="text-2xl font-bold text-slate-900 mt-1 tabular-nums">
                                                        {activeParams.nitrogenMineralization ?? DEFAULT_NITROGEN_MINERALIZATION}
                                                    </div>
                                                    <div className="text-xs text-slate-500 mt-0.5">{t('refNitrogenMineralizationUnit', lang)}</div>
                                                </div>
                                                <div className="p-4 rounded-lg border border-slate-200 bg-slate-50/70">
                                                    <div className="text-xs text-slate-500">{t('refCalciumFactorLabel', lang)}</div>
                                                    <div className="text-2xl font-bold text-slate-900 mt-1 tabular-nums">
                                                        {activeParams.calciumFactor}
                                                    </div>
                                                    <div className="text-xs text-slate-500 mt-0.5">× K₂O</div>
                                                </div>
                                                <div className="p-4 rounded-lg border border-slate-200 bg-slate-50/70">
                                                    <div className="text-xs text-slate-500">{t('refMagnesiumFactorLabel', lang)}</div>
                                                    <div className="text-2xl font-bold text-slate-900 mt-1 tabular-nums">
                                                        {activeParams.magnesiumFactor}
                                                    </div>
                                                    <div className="text-xs text-slate-500 mt-0.5">× K₂O</div>
                                                </div>
                                                <div className="p-4 rounded-lg border border-slate-200 bg-slate-50/70">
                                                    <div className="text-xs text-slate-500">{t('refScheduleDurationLabel', lang)}</div>
                                                    <div className="text-2xl font-bold text-slate-900 mt-1 tabular-nums">
                                                        {availableSchedules.length > 0 ? availableSchedules[0].weeksCount : '—'}
                                                    </div>
                                                    <div className="text-xs text-slate-500 mt-0.5">
                                                        {availableSchedules.length > 0 ? t('refWeeksUnit', lang) : t('refNoScheduleBadge', lang)}
                                                    </div>
                                                </div>
                                            </div>
                                        )}

                                        {/* Potassium lookup table + CaO / MgO derivative */}
                                        {activeParams && (
                                            <div className="space-y-2.5">
                                                <h4 className="text-sm font-semibold text-slate-800">{t('refPotassiumTableTitle', lang)}</h4>
                                                <div className="overflow-x-auto border border-slate-200 rounded-lg">
                                                    <table className="min-w-full text-sm">
                                                        <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                                                            <tr>
                                                                <th className="py-2.5 px-4 text-left font-semibold">{t('refSoilKRange', lang)}</th>
                                                                <th className="py-2.5 px-4 text-right font-semibold">{t('refFertigationKNeed', lang)}</th>
                                                                <th className="py-2.5 px-4 text-right font-semibold">CaO (×{activeParams.calciumFactor})</th>
                                                                <th className="py-2.5 px-4 text-right font-semibold">MgO (×{activeParams.magnesiumFactor})</th>
                                                            </tr>
                                                        </thead>
                                                        <tbody className="divide-y divide-slate-200 tabular-nums">
                                                            {sortedPotassiumRanges.map((range, idx) => {
                                                                const ca = Math.round(range.value * activeParams.calciumFactor);
                                                                const mg = Math.round(range.value * activeParams.magnesiumFactor);
                                                                const isMatched =
                                                                    matchedKRange &&
                                                                    matchedKRange.min === range.min &&
                                                                    matchedKRange.max === range.max;
                                                                return (
                                                                    <tr
                                                                        key={idx}
                                                                        className={isMatched ? 'bg-emerald-50/80 font-semibold text-emerald-950' : 'hover:bg-slate-50'}
                                                                    >
                                                                        <td className="py-2.5 px-4 text-slate-700">
                                                                            {formatRangeLabel(range.min, range.max)} mg/kg
                                                                        </td>
                                                                        <td className="py-2.5 px-4 text-right font-semibold text-slate-900">
                                                                            {range.value} kg/ha
                                                                        </td>
                                                                        <td className="py-2.5 px-4 text-right text-slate-700">{ca} kg/ha</td>
                                                                        <td className="py-2.5 px-4 text-right text-slate-700">{mg} kg/ha</td>
                                                                    </tr>
                                                                );
                                                            })}
                                                        </tbody>
                                                    </table>
                                                </div>
                                            </div>
                                        )}

                                        {/* Interactive Worked Formula Sandbox */}
                                        {activeParams && exampleCalc && (
                                            <div className="border border-slate-200 rounded-xl p-4 md:p-5 bg-slate-50/50 space-y-4">
                                                <div>
                                                    <h4 className="text-sm font-semibold text-slate-900">
                                                        {t('refWorkedExampleTitle', lang, { crop: activeCrop.name[lang] })}
                                                    </h4>
                                                    <p className="text-xs text-slate-500 mt-0.5">
                                                        {t('refExampleInputs', lang, {
                                                            yield: sampleYield || '0',
                                                            n: sampleN || '0',
                                                            k: sampleK || '0',
                                                            p: sampleP || '0',
                                                            cec: sampleCec || '0',
                                                        })}
                                                    </p>
                                                </div>

                                                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
                                                    <label className="block text-xs text-slate-600">
                                                        <span className="block mb-1 font-medium">{t('plannedYieldLabel', lang)} (t/ha)</span>
                                                        <input
                                                            type="number"
                                                            min="0"
                                                            step="any"
                                                            value={sampleYield}
                                                            onChange={(e) => setSampleYield(e.target.value)}
                                                            className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-md text-sm font-semibold tabular-nums focus:outline-none focus:border-emerald-600"
                                                        />
                                                    </label>
                                                    <label className="block text-xs text-slate-600">
                                                        <span className="block mb-1 font-medium">N (mg/kg)</span>
                                                        <input
                                                            type="number"
                                                            min="0"
                                                            step="any"
                                                            value={sampleN}
                                                            onChange={(e) => setSampleN(e.target.value)}
                                                            className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-md text-sm font-semibold tabular-nums focus:outline-none focus:border-emerald-600"
                                                        />
                                                    </label>
                                                    <label className="block text-xs text-slate-600">
                                                        <span className="block mb-1 font-medium">P₂O₅ (mg/kg)</span>
                                                        <input
                                                            type="number"
                                                            min="0"
                                                            step="any"
                                                            value={sampleP}
                                                            onChange={(e) => setSampleP(e.target.value)}
                                                            className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-md text-sm font-semibold tabular-nums focus:outline-none focus:border-emerald-600"
                                                        />
                                                    </label>
                                                    <label className="block text-xs text-slate-600">
                                                        <span className="block mb-1 font-medium">K₂O (mg/kg)</span>
                                                        <input
                                                            type="number"
                                                            min="0"
                                                            step="any"
                                                            value={sampleK}
                                                            onChange={(e) => setSampleK(e.target.value)}
                                                            className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-md text-sm font-semibold tabular-nums focus:outline-none focus:border-emerald-600"
                                                        />
                                                    </label>
                                                    <label className="block text-xs text-slate-600">
                                                        <span className="block mb-1 font-medium">{lang === 'uk' ? 'ЄКО' : lang === 'es' ? 'CIC' : 'CEC'}</span>
                                                        <input
                                                            type="number"
                                                            min="0"
                                                            step="any"
                                                            value={sampleCec}
                                                            onChange={(e) => setSampleCec(e.target.value)}
                                                            className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-md text-sm font-semibold tabular-nums focus:outline-none focus:border-emerald-600"
                                                        />
                                                    </label>
                                                </div>

                                                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs tabular-nums">
                                                    <div className="bg-white border border-slate-200 rounded-lg p-3.5 space-y-2">
                                                        <div className="font-semibold text-slate-800">{t('basicApplicationHeader', lang)}</div>
                                                        <div className="flex justify-between gap-2 text-slate-600">
                                                            <span>P₂O₅ ({sampleP || 0} mg/kg):</span>
                                                            <span className="font-semibold text-slate-900">
                                                                {getElementNorm(exampleCalc.basic, 'P2O5')} kg/ha
                                                            </span>
                                                        </div>
                                                        <div className="flex justify-between gap-2 text-slate-600">
                                                            <span>K₂O = max(0, (110 + 2.5 × {sampleCec || 0}) − {sampleK || 0}):</span>
                                                            <span className="font-semibold text-slate-900">
                                                                {getElementNorm(exampleCalc.basic, 'K2O')} kg/ha
                                                            </span>
                                                        </div>
                                                        <div className="flex justify-between gap-2 text-slate-600">
                                                            <span>CaO = max(0, (130 × {sampleCec || 0}) − 2000):</span>
                                                            <span className="font-semibold text-slate-900">
                                                                {getElementNorm(exampleCalc.basic, 'CaO')} kg/ha
                                                            </span>
                                                        </div>
                                                        <div className="flex justify-between gap-2 text-slate-600">
                                                            <span>MgO = max(0, (8 × {sampleCec || 0}) − 100):</span>
                                                            <span className="font-semibold text-slate-900">
                                                                {getElementNorm(exampleCalc.basic, 'MgO')} kg/ha
                                                            </span>
                                                        </div>
                                                    </div>

                                                    <div className="bg-white border border-slate-200 rounded-lg p-3.5 space-y-2">
                                                        <div className="font-semibold text-slate-800">{t('fertigationProgramHeader', lang)}</div>
                                                        <div className="flex justify-between gap-2 text-slate-600">
                                                            <span>
                                                                N = max(0, ({activeParams.nitrogenFactor} × {sampleYield || 0}) − ({sampleN || 0} × 3) −{' '}
                                                                {activeParams.nitrogenMineralization ?? DEFAULT_NITROGEN_MINERALIZATION}):
                                                            </span>
                                                            <span className="font-semibold text-slate-900">
                                                                {getElementNorm(exampleCalc.fertigation, 'N')} kg/ha
                                                            </span>
                                                        </div>
                                                        <div className="flex justify-between gap-2 text-slate-600">
                                                            <span>P₂O₅ (30 kg H₃PO₄ × 68%):</span>
                                                            <span className="font-semibold text-slate-900">
                                                                {getElementNorm(exampleCalc.fertigation, 'P2O5')} kg/ha
                                                            </span>
                                                        </div>
                                                        <div className="flex justify-between gap-2 text-slate-600">
                                                            <span>
                                                                K₂O ({matchedKRange ? `${formatRangeLabel(matchedKRange.min, matchedKRange.max)} mg/kg` : '—'}):
                                                            </span>
                                                            <span className="font-semibold text-slate-900">
                                                                {getElementNorm(exampleCalc.fertigation, 'K2O')} kg/ha
                                                            </span>
                                                        </div>
                                                        <div className="flex justify-between gap-2 text-slate-600">
                                                            <span>
                                                                CaO ({getElementNorm(exampleCalc.fertigation, 'K2O')} × {activeParams.calciumFactor}):
                                                            </span>
                                                            <span className="font-semibold text-slate-900">
                                                                {getElementNorm(exampleCalc.fertigation, 'CaO')} kg/ha
                                                            </span>
                                                        </div>
                                                        <div className="flex justify-between gap-2 text-slate-600">
                                                            <span>
                                                                MgO ({getElementNorm(exampleCalc.fertigation, 'K2O')} × {activeParams.magnesiumFactor}):
                                                            </span>
                                                            <span className="font-semibold text-slate-900">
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
                                                <h4 className="text-sm font-semibold text-slate-800">{t('refWeeklyScheduleTitle', lang)}</h4>
                                                {availableSchedules.length > 1 && (
                                                    <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg self-start">
                                                        {availableSchedules.map((variant) => (
                                                            <button
                                                                key={variant.scheduleKey}
                                                                type="button"
                                                                onClick={() => setSelectedScheduleVariant(variant.scheduleKey)}
                                                                className={`px-2.5 py-1 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                                                                    activeScheduleKey === variant.scheduleKey
                                                                        ? 'bg-white text-emerald-700 shadow-sm'
                                                                        : 'text-slate-600 hover:text-slate-900'
                                                                }`}
                                                            >
                                                                {variant.scheduleKey} ({variant.weeksCount} {t('refWeeksUnit', lang)})
                                                            </button>
                                                        ))}
                                                    </div>
                                                )}
                                            </div>

                                            {activeSchedule ? (
                                                <div className="overflow-x-auto border border-slate-200 rounded-lg">
                                                    <table className="min-w-full text-sm">
                                                        <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                                                            <tr>
                                                                <th className="py-2.5 px-3 text-left font-semibold">{t('refWeekCol', lang)}</th>
                                                                <th className="py-2.5 px-3 text-right font-semibold">N (%)</th>
                                                                <th className="py-2.5 px-3 text-right font-semibold">P₂O₅ (%)</th>
                                                                <th className="py-2.5 px-3 text-right font-semibold">K₂O (%)</th>
                                                                <th className="py-2.5 px-3 text-right font-semibold">CaO (%)</th>
                                                                <th className="py-2.5 px-3 text-right font-semibold">MgO (%)</th>
                                                            </tr>
                                                        </thead>
                                                        <tbody className="divide-y divide-slate-200 tabular-nums">
                                                            {activeSchedule.weeks.map((weekNum, idx) => {
                                                                const dist = activeSchedule.distribution[idx] || {
                                                                    N: 0,
                                                                    P: 0,
                                                                    K: 0,
                                                                    Ca: 0,
                                                                    Mg: 0,
                                                                };
                                                                const pct = (v: number) => `${roundPctDisplay(v)}%`;
                                                                return (
                                                                    <tr key={weekNum} className="hover:bg-slate-50">
                                                                        <td className="py-2 px-3 font-medium text-slate-700">
                                                                            {t('chartWeekLabel', lang)} {weekNum}
                                                                        </td>
                                                                        <td className={`py-2 px-3 text-right ${dist.N > 0 ? 'font-semibold text-slate-900' : 'text-slate-300'}`}>
                                                                            {pct(dist.N)}
                                                                        </td>
                                                                        <td className={`py-2 px-3 text-right ${dist.P > 0 ? 'font-semibold text-emerald-700' : 'text-slate-300'}`}>
                                                                            {pct(dist.P)}
                                                                        </td>
                                                                        <td className={`py-2 px-3 text-right ${dist.K > 0 ? 'font-semibold text-amber-700' : 'text-slate-300'}`}>
                                                                            {pct(dist.K)}
                                                                        </td>
                                                                        <td className={`py-2 px-3 text-right ${dist.Ca > 0 ? 'font-semibold text-sky-700' : 'text-slate-300'}`}>
                                                                            {pct(dist.Ca)}
                                                                        </td>
                                                                        <td className={`py-2 px-3 text-right ${dist.Mg > 0 ? 'font-semibold text-rose-700' : 'text-slate-300'}`}>
                                                                            {pct(dist.Mg)}
                                                                        </td>
                                                                    </tr>
                                                                );
                                                            })}
                                                        </tbody>
                                                        {scheduleTotals && (
                                                            <tfoot className="bg-slate-100 border-t border-slate-200 font-bold text-slate-800 tabular-nums">
                                                                <tr>
                                                                    <td className="py-2.5 px-3">{t('totalLabel', lang)}</td>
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
                                                <div className="p-4 border border-slate-200 rounded-lg bg-slate-50 text-sm text-slate-600">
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
                                <h3 className="text-lg font-bold text-slate-900">
                                    {t('refAllCropsMatrixTitle', lang, { count: filteredCultures.length })}
                                </h3>
                                <p className="text-xs text-slate-500 mt-0.5">{t('refAllCropsMatrixDesc', lang)}</p>
                            </div>
                            <div className="overflow-x-auto border border-slate-200 rounded-lg">
                                <table className="min-w-full text-sm">
                                    <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                                        <tr>
                                            <th className="py-3 px-3 text-left font-semibold">{t('cultureLabel', lang)}</th>
                                            <th className="py-3 px-3 text-right font-semibold">N (kg/t)</th>
                                            <th className="py-3 px-3 text-right font-semibold">
                                                {lang === 'uk' ? 'N мінер. (кг/га)' : lang === 'es' ? 'N miner. (kg/ha)' : 'N miner. (kg/ha)'}
                                            </th>
                                            <th className="py-3 px-3 text-right font-semibold">K₂O (0–59)</th>
                                            <th className="py-3 px-3 text-right font-semibold">K₂O (60–120)</th>
                                            <th className="py-3 px-3 text-right font-semibold">K₂O (121–200)</th>
                                            <th className="py-3 px-3 text-right font-semibold">K₂O (201–250)</th>
                                            <th className="py-3 px-3 text-right font-semibold">K₂O (&gt;250)</th>
                                            <th className="py-3 px-3 text-right font-semibold">CaO / K₂O</th>
                                            <th className="py-3 px-3 text-right font-semibold">MgO / K₂O</th>
                                            <th className="py-3 px-3 text-right font-semibold">{t('refScheduleDurationLabel', lang)}</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-200 tabular-nums">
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
                                                    className="hover:bg-emerald-50/60 cursor-pointer transition-colors"
                                                >
                                                    <td className="py-2.5 px-3 font-semibold text-emerald-700 whitespace-nowrap">
                                                        <span>{culture.name[lang]}</span>
                                                        {culture.isCustom && (
                                                            <span className="ml-1.5 text-[11px] font-medium text-sky-700">
                                                                ({t('refCustomMark', lang)})
                                                            </span>
                                                        )}
                                                        {!culture.isCustom && modified && (
                                                            <span className="ml-1.5 text-[11px] font-medium text-amber-700">
                                                                ({t('refModifiedMark', lang)})
                                                            </span>
                                                        )}
                                                    </td>
                                                    <td className="py-2.5 px-3 text-right font-medium text-slate-900">{p.nitrogenFactor}</td>
                                                    <td className="py-2.5 px-3 text-right text-slate-700">
                                                        {p.nitrogenMineralization ?? DEFAULT_NITROGEN_MINERALIZATION}
                                                    </td>
                                                    <td className="py-2.5 px-3 text-right text-slate-700">{getMatrixKForSample(p.potassiumRanges, 30)}</td>
                                                    <td className="py-2.5 px-3 text-right text-slate-700">{getMatrixKForSample(p.potassiumRanges, 90)}</td>
                                                    <td className="py-2.5 px-3 text-right text-slate-700">{getMatrixKForSample(p.potassiumRanges, 160)}</td>
                                                    <td className="py-2.5 px-3 text-right text-slate-700">{getMatrixKForSample(p.potassiumRanges, 225)}</td>
                                                    <td className="py-2.5 px-3 text-right text-slate-700">{getMatrixKForSample(p.potassiumRanges, 300)}</td>
                                                    <td className="py-2.5 px-3 text-right text-slate-700">{p.calciumFactor}</td>
                                                    <td className="py-2.5 px-3 text-right text-slate-700">{p.magnesiumFactor}</td>
                                                    <td className="py-2.5 px-3 text-right text-slate-600 whitespace-nowrap">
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
                    <section className="space-y-4">
                        <div>
                            <h3 className="text-lg font-bold text-slate-900">{t('refBasicAppMethodologyTitle', lang)}</h3>
                            <p className="text-sm text-slate-600 mt-0.5">{t('refBasicAppMethodologyDesc', lang)}</p>
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                            <div className="p-4 border border-slate-200 rounded-lg space-y-2.5">
                                <h4 className="font-semibold text-slate-900 text-sm">P₂O₅ — {t('phosphorusLabel', lang)}</h4>
                                <table className="w-full text-xs tabular-nums">
                                    <thead className="text-slate-500 border-b border-slate-200">
                                        <tr>
                                            <th className="py-1.5 text-left font-medium">P₂O₅ (mg/kg)</th>
                                            <th className="py-1.5 text-right font-medium">{t('need', lang)} (kg/ha)</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-100 text-slate-700">
                                        <tr><td className="py-1.5">&lt; 5</td><td className="py-1.5 text-right font-semibold">250</td></tr>
                                        <tr><td className="py-1.5">5 – 10</td><td className="py-1.5 text-right font-semibold">200</td></tr>
                                        <tr><td className="py-1.5">10.1 – 20</td><td className="py-1.5 text-right font-semibold">150</td></tr>
                                        <tr><td className="py-1.5">20.1 – 30</td><td className="py-1.5 text-right font-semibold">100</td></tr>
                                        <tr><td className="py-1.5">&gt; 30</td><td className="py-1.5 text-right font-semibold">0</td></tr>
                                    </tbody>
                                </table>
                            </div>

                            <div className="p-4 border border-slate-200 rounded-lg space-y-3 text-sm">
                                <h4 className="font-semibold text-slate-900">K₂O, CaO, MgO ({lang === 'uk' ? 'за формулою ЄКО' : lang === 'es' ? 'por fórmula CIC' : 'CEC-based'})</h4>
                                <div className="space-y-2 text-xs text-slate-700 font-mono bg-slate-50 p-3 rounded-md border border-slate-200">
                                    <div>K₂O = max(0, (110 + 2.5 × CEC) − K₂O_soil)</div>
                                    <div>CaO = max(0, (130 × CEC) − CaO_soil)</div>
                                    <div>MgO = max(0, (8 × CEC) − MgO_soil)</div>
                                </div>
                                <p className="text-xs text-slate-600 leading-relaxed">
                                    {lang === 'uk'
                                        ? 'Норма простого добрива (фіз. вага, кг/га) = (Залишкова потреба д.р. / % діючої речовини) × 100.'
                                        : lang === 'es'
                                            ? 'Dosis física (kg/ha) = (Necesidad restante / % ingrediente activo) × 100.'
                                            : 'Physical fertilizer rate (kg/ha) = (Remaining nutrient need / % active ingredient) × 100.'}
                                </p>
                            </div>
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs text-slate-700">
                            <div className="p-4 border border-slate-200 rounded-lg space-y-2">
                                <h4 className="font-semibold text-slate-900 text-sm">{t('amendmentLabel', lang)} (pH ≤ 6.8)</h4>
                                <p className="font-mono bg-slate-50 p-2.5 rounded border border-slate-200">
                                    {lang === 'uk' ? 'Норма (т/га)' : lang === 'es' ? 'Dosis (t/ha)' : 'Rate (t/ha)'} = round((7 − pH) × 5)
                                </p>
                                <p className="text-slate-600 leading-relaxed">
                                    {lang === 'uk'
                                        ? 'Кожна тонна внесеного меліоранту автоматично постачає CaO та MgO (див. вкладку «Добрива та меліоранти»), що зменшує основну потребу в кальції та магнії.'
                                        : lang === 'es'
                                            ? 'Cada tonelada de enmienda aporta CaO y MgO, reduciendo la necesidad restante de calcio y magnesio en la aplicación de fondo.'
                                            : 'Each ton of applied amendment contributes CaO and MgO, reducing the basic CaO and MgO requirement accordingly.'}
                                </p>
                            </div>
                            <div className="p-4 border border-slate-200 rounded-lg space-y-2">
                                <h4 className="font-semibold text-slate-900 text-sm">{t('complexFertilizer', lang)}</h4>
                                <p className="font-mono bg-slate-50 p-2.5 rounded border border-slate-200">
                                    Rate = max(Need_i / Content_i% × 100)
                                </p>
                                <p className="text-slate-600 leading-relaxed">
                                    {lang === 'uk'
                                        ? 'Норма комплексного добрива визначається по лімітуючому елементу (найбільша потреба відносно вмісту). Внесені з ним P₂O₅, K₂O, CaO, MgO віднімаються від потреби, а залишок покривається простими добривами.'
                                        : lang === 'es'
                                            ? 'La dosis se calcula por el elemento limitante (mayor relación necesidad/%). Los nutrientes aportados se restan de la necesidad base.'
                                            : 'Rate is determined by the limiting nutrient (highest need-to-content ratio). Supplied P₂O₅, K₂O, CaO, MgO are subtracted from remaining basic needs.'}
                                </p>
                            </div>
                        </div>
                    </section>

                    {/* Section 2: Fertigation */}
                    <section className="space-y-4 pt-6 border-t border-slate-200">
                        <div>
                            <h3 className="text-lg font-bold text-slate-900">{t('refFertigationMethodologyTitle', lang)}</h3>
                            <p className="text-sm text-slate-600 mt-0.5">{t('refFertigationMethodologyDesc', lang)}</p>
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs text-slate-700">
                            <div className="p-4 border border-slate-200 rounded-lg space-y-2.5">
                                <h4 className="font-semibold text-slate-900 text-sm">
                                    {lang === 'uk' ? 'Формули сезонної потреби (д.р., кг/га)' : lang === 'es' ? 'Fórmulas de necesidad estacional (kg/ha)' : 'Seasonal Nutrient Formulas (kg/ha a.i.)'}
                                </h4>
                                <div className="space-y-2 font-mono bg-slate-50 p-3 rounded border border-slate-200">
                                    <div>N = max(0, (N_factor × Yield) − (N_soil × 3) − N_mineralization)</div>
                                    <div>P₂O₅ = 20.4 kg/ha (30 kg H₃PO₄ 68%)</div>
                                    <div>K₂O = CropRangeLookup(K₂O_soil)</div>
                                    <div>CaO = K₂O_fertigation × Ca_factor</div>
                                    <div>MgO = K₂O_fertigation × Mg_factor</div>
                                </div>
                                <p className="text-slate-600 leading-relaxed">
                                    {lang === 'uk'
                                        ? `N_mineralization — мінералізація азоту з ґрунту за сезон (за замовчуванням ${DEFAULT_NITROGEN_MINERALIZATION} кг/га д.р., змінюється індивідуально для кожної культури у вкладці «Культури та коефіцієнти»).`
                                        : lang === 'es'
                                            ? `N_mineralization es la mineralización estacional de nitrógeno del suelo (${DEFAULT_NITROGEN_MINERALIZATION} kg/ha i.a. por defecto, editable por cultivo).`
                                            : `N_mineralization is seasonal soil nitrogen mineralization (default ${DEFAULT_NITROGEN_MINERALIZATION} kg/ha a.i., customizable per crop in the Crops tab).`}
                                </p>
                            </div>

                            <div className="p-4 border border-slate-200 rounded-lg space-y-2.5">
                                <h4 className="font-semibold text-slate-900 text-sm">
                                    {lang === 'uk' ? 'Стартове добриво та баланс азоту' : lang === 'es' ? 'Fertilizante de arranque y balance de N' : 'Starter Fertilizer & Nitrogen Balance'}
                                </h4>
                                <ul className="space-y-2 text-slate-600 leading-relaxed list-disc pl-4">
                                    <li>
                                        {lang === 'uk'
                                            ? 'У комплексній програмі елементи живлення (N, P₂O₅, K₂O, CaO, MgO), внесені з основними добривами, автоматично віднімаються від потреби, що береться для розрахунку фертигації.'
                                            : lang === 'es'
                                                ? 'En el programa integral, los nutrientes aplicados con los fertilizantes de fondo se descuentan automáticamente de la necesidad de fertirrigación.'
                                                : 'In the comprehensive program, nutrients applied with basic fertilizers are automatically subtracted from the fertigation needs.'}
                                    </li>
                                    <li>
                                        {lang === 'uk'
                                            ? 'Стартове добриво автоматично покриває задану частку K₂O (за замовчуванням 50%): Норма = (Потреба_K₂O × %_комп / %_K_добрива).'
                                            : lang === 'es'
                                                ? 'El fertilizante de arranque cubre por defecto el 50% de la necesidad de K₂O y recalcula CaO y MgO según el K₂O restante.'
                                                : 'Starter fertilizer defaults to covering 50% of K₂O need: Rate = (K₂O_need × comp% / K_content%).'}
                                    </li>
                                    <li>
                                        {lang === 'uk'
                                            ? 'Після стартового внесення залишкова потреба CaO та MgO перераховується від залишку K₂O мінус внесені CaO і MgO зі стартового добрива.'
                                            : lang === 'es'
                                                ? 'Después del arranque, CaO y MgO se recalculan a partir del K₂O restante menos lo aportado por el arranque.'
                                                : 'After starter deduction, remaining CaO and MgO are recalculated from remaining K₂O minus starter CaO/MgO.'}
                                    </li>
                                    <li>
                                        {lang === 'uk'
                                            ? 'Нітрат кальцію (26% CaO) додатково містить 15.5% N. Цей азот віднімається від загальної потреби N перед розрахунком селітри (34%) чи карбаміду (46%).'
                                            : lang === 'es'
                                                ? 'El nitrato de calcio (26% CaO) aporta 15.5% de N, que se descuenta antes de calcular nitrato de amonio (34%) o urea (46%).'
                                                : 'Calcium nitrate (26% CaO) supplies 15.5% N, which is deducted from N need before calculating ammonium nitrate (34%) or urea (46%).'}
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
                            <h3 className="text-base font-bold text-slate-900">{t('refSimpleFertilizersTitle', lang)}</h3>
                            <div className="border border-slate-200 rounded-lg overflow-hidden">
                                <table className="min-w-full text-sm">
                                    <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                                        <tr>
                                            <th className="py-2.5 px-4 text-left font-semibold">{t('element', lang)}</th>
                                            <th className="py-2.5 px-4 text-left font-semibold">{t('fertilizerNameHeader', lang)}</th>
                                            <th className="py-2.5 px-4 text-right font-semibold">%</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-200 tabular-nums">
                                        {Object.entries(SIMPLE_FERTILIZERS).flatMap(([element, list]) =>
                                            list.map((fert) => (
                                                <tr key={`${element}-${fert.value}`} className="hover:bg-slate-50">
                                                    <td className="py-2.5 px-4 font-semibold text-slate-800">{element}</td>
                                                    <td className="py-2.5 px-4 text-slate-700">{fert.label[lang]}</td>
                                                    <td className="py-2.5 px-4 text-right font-semibold text-emerald-700">{fert.value}%</td>
                                                </tr>
                                            ))
                                        )}
                                    </tbody>
                                </table>
                            </div>
                        </section>

                        {/* Water-Soluble Fertigation Fertilizers */}
                        <section className="space-y-2.5">
                            <h3 className="text-base font-bold text-slate-900">{t('refFertigationFertilizersTitle', lang)}</h3>
                            <div className="border border-slate-200 rounded-lg overflow-hidden">
                                <table className="min-w-full text-sm">
                                    <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                                        <tr>
                                            <th className="py-2.5 px-4 text-left font-semibold">{t('element', lang)}</th>
                                            <th className="py-2.5 px-4 text-left font-semibold">{t('fertilizerNameHeader', lang)}</th>
                                            <th className="py-2.5 px-4 text-right font-semibold">{t('composition', lang)}</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-200 tabular-nums">
                                        {FERTIGATION_FERTILIZERS.map((item) => (
                                            <tr key={item.key} className="hover:bg-slate-50">
                                                <td className="py-2.5 px-4 font-semibold text-slate-800">{item.nutrient}</td>
                                                <td className="py-2.5 px-4 text-slate-700">{t(item.key, lang)}</td>
                                                <td className="py-2.5 px-4 text-right font-semibold text-emerald-700">{item.pct}</td>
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
                            <h3 className="text-base font-bold text-slate-900">{t('refComplexPresetsTitle', lang)}</h3>
                            <div className="border border-slate-200 rounded-lg overflow-x-auto">
                                <table className="min-w-full text-sm">
                                    <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                                        <tr>
                                            <th className="py-2.5 px-3 text-left font-semibold">{t('fertilizerNameHeader', lang)}</th>
                                            <th className="py-2.5 px-3 text-right font-semibold">N</th>
                                            <th className="py-2.5 px-3 text-right font-semibold">P₂O₅</th>
                                            <th className="py-2.5 px-3 text-right font-semibold">K₂O</th>
                                            <th className="py-2.5 px-3 text-right font-semibold">CaO</th>
                                            <th className="py-2.5 px-3 text-right font-semibold">MgO</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-200 tabular-nums">
                                        {COMPLEX_PRESETS.map((preset) => (
                                            <tr key={preset.nameKey} className="hover:bg-slate-50">
                                                <td className="py-2.5 px-3 font-medium text-slate-800">{t(preset.nameKey, lang)}</td>
                                                <td className="py-2.5 px-3 text-right text-slate-700">{preset.n}%</td>
                                                <td className="py-2.5 px-3 text-right text-slate-700">{preset.p2o5}%</td>
                                                <td className="py-2.5 px-3 text-right text-slate-700">{preset.k2o}%</td>
                                                <td className="py-2.5 px-3 text-right text-slate-700">{preset.cao}%</td>
                                                <td className="py-2.5 px-3 text-right text-slate-700">{preset.mgo}%</td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        </section>

                        {/* Amendments */}
                        <section className="space-y-2.5">
                            <h3 className="text-base font-bold text-slate-900">{t('refAmendmentsTitle', lang)}</h3>
                            <div className="border border-slate-200 rounded-lg overflow-hidden">
                                <table className="min-w-full text-sm">
                                    <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                                        <tr>
                                            <th className="py-2.5 px-4 text-left font-semibold">{t('amendmentLabel', lang)}</th>
                                            <th className="py-2.5 px-4 text-right font-semibold">{t('refCaOEffect', lang)}</th>
                                            <th className="py-2.5 px-4 text-right font-semibold">{t('refMgOEffect', lang)}</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-200 tabular-nums">
                                        {AMENDMENTS.map((amend) => {
                                            const effect = AMENDMENT_EFFECTS[amend.value as keyof typeof AMENDMENT_EFFECTS];
                                            return (
                                                <tr key={amend.value} className="hover:bg-slate-50">
                                                    <td className="py-2.5 px-4 font-medium text-slate-800">{amend.label[lang]}</td>
                                                    <td className="py-2.5 px-4 text-right font-semibold text-slate-700">+{effect.calcium} kg</td>
                                                    <td className="py-2.5 px-4 text-right font-semibold text-slate-700">+{effect.magnesium} kg</td>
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
