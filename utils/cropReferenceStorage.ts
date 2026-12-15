import { CULTURES, CULTURE_PARAMS, FERTIGATION_CULTURES } from '../constants';
import {
    FERTIGATION_SCHEDULES,
    GROWTH_STAGE_KEYS,
    getGrowthStageBadgeClass,
    getGrowthStageLabel,
    inferDefaultGrowthStage,
    isValidGrowthStage,
    type GrowthStageKey,
} from '../components/FertigationSchedules';
import type { Language } from '../i18n';
import type { CultureParams } from '../types';

export {
    GROWTH_STAGE_KEYS,
    getGrowthStageBadgeClass,
    getGrowthStageLabel,
    inferDefaultGrowthStage,
    isValidGrowthStage,
    type GrowthStageKey,
};

export const CROP_REFERENCE_STORAGE_KEY = 'agro-crop-reference-v1';
export const DEFAULT_NITROGEN_MINERALIZATION = 50;

export interface CropScheduleDistributionRow {
    N: number;
    P: number;
    K: number;
    Ca: number;
    Mg: number;
    phase?: GrowthStageKey;
}

export interface CropScheduleData {
    weeks: number[];
    distribution: CropScheduleDistributionRow[];
}

export interface CropItem {
    key: string;
    name: Record<Language, string>;
    isCustom?: boolean;
}

export interface SerializedPotassiumRange {
    min: number;
    max: number | null;
    value: number;
}

export interface CropReferenceOverride {
    name?: Partial<Record<Language, string>>;
    nitrogenFactor?: number;
    phosphorusFactor?: number;
    potassiumFactor?: number;
    calciumRemovalFactor?: number;
    magnesiumRemovalFactor?: number;
    nitrogenMineralization?: number;
    calciumFactor?: number;
    magnesiumFactor?: number;
    potassiumRanges?: SerializedPotassiumRange[];
}

export interface CustomCropEntry {
    key: string;
    name: Record<Language, string>;
    nitrogenFactor: number;
    phosphorusFactor?: number;
    potassiumFactor?: number;
    calciumRemovalFactor?: number;
    magnesiumRemovalFactor?: number;
    nitrogenMineralization?: number;
    calciumFactor: number;
    magnesiumFactor: number;
    potassiumRanges: SerializedPotassiumRange[];
    scheduleKey?: string;
}

export interface CropReferenceStorageData {
    overrides: Record<string, CropReferenceOverride>;
    customCrops: CustomCropEntry[];
    scheduleOverrides: Record<string, CropScheduleData>;
    customScheduleMappings: Record<string, string>;
    updatedAt?: string;
}

const ALL_LANGUAGES: Language[] = ['en', 'uk', 'es', 'pt', 'fr', 'kk', 'sw'];

const EMPTY_STORAGE: CropReferenceStorageData = {
    overrides: {},
    customCrops: [],
    scheduleOverrides: {},
    customScheduleMappings: {},
};

function roundNum(val: number, decimals = 4): number {
    const factor = Math.pow(10, decimals);
    return Math.round(val * factor) / factor;
}

function sanitizeNumber(val: unknown, fallback: number, min = 0): number {
    const num = typeof val === 'number' ? val : parseFloat(String(val ?? '').replace(',', '.'));
    if (!Number.isFinite(num) || num < min) return fallback;
    return roundNum(num, 4);
}

export function serializePotassiumRanges(
    ranges: { min: number; max: number; value: number }[]
): SerializedPotassiumRange[] {
    return ranges.map((r) => ({
        min: sanitizeNumber(r.min, 0, 0),
        max: r.max === Infinity || !Number.isFinite(r.max) ? null : sanitizeNumber(r.max, 0, 0),
        value: sanitizeNumber(r.value, 0, 0),
    }));
}

export function deserializePotassiumRanges(
    ranges: SerializedPotassiumRange[] | { min: number; max: number | null; value: number }[]
): { min: number; max: number; value: number }[] {
    return ranges
        .map((r) => {
            const maxVal =
                r.max === null || r.max === undefined || !Number.isFinite(Number(r.max))
                    ? Infinity
                    : sanitizeNumber(r.max, 0, 0);
            return {
                min: sanitizeNumber(r.min, 0, 0),
                max: maxVal,
                value: sanitizeNumber(r.value, 0, 0),
            };
        })
        .sort((a, b) => b.min - a.min);
}

function sanitizeScheduleData(raw: unknown): CropScheduleData | null {
    if (!raw || typeof raw !== 'object') return null;
    const obj = raw as Partial<CropScheduleData>;
    if (!Array.isArray(obj.distribution) || obj.distribution.length === 0) return null;

    const distribution: CropScheduleDistributionRow[] = obj.distribution.map((row) => {
        const r = (row || {}) as Partial<CropScheduleDistributionRow>;
        const cleanRow: CropScheduleDistributionRow = {
            N: sanitizeNumber(r.N, 0, 0),
            P: sanitizeNumber(r.P, 0, 0),
            K: sanitizeNumber(r.K, 0, 0),
            Ca: sanitizeNumber(r.Ca, 0, 0),
            Mg: sanitizeNumber(r.Mg, 0, 0),
        };
        if (isValidGrowthStage(r.phase)) {
            cleanRow.phase = r.phase;
        }
        return cleanRow;
    });

    const weeks = distribution.map((_, idx) => idx + 1);
    return { weeks, distribution };
}

function hydrateSchedulePhases(
    schedule: CropScheduleData,
    builtInKey?: string
): CropScheduleData {
    const builtIn = builtInKey ? FERTIGATION_SCHEDULES[builtInKey] : undefined;
    const total = schedule.distribution.length;
    return {
        weeks: [...schedule.weeks],
        distribution: schedule.distribution.map((row, idx) => ({
            ...row,
            phase: isValidGrowthStage(row.phase)
                ? row.phase
                : builtIn?.distribution[idx]?.phase ?? inferDefaultGrowthStage(idx, total),
        })),
    };
}

function buildLocalizedName(primaryName: string, existing?: Partial<Record<Language, string>>): Record<Language, string> {
    const result = {} as Record<Language, string>;
    ALL_LANGUAGES.forEach((l) => {
        result[l] = existing?.[l]?.trim() || primaryName;
    });
    return result;
}

export function loadCropReferenceStorage(): CropReferenceStorageData {
    try {
        const raw = localStorage.getItem(CROP_REFERENCE_STORAGE_KEY);
        if (!raw) {
            return {
                overrides: {},
                customCrops: [],
                scheduleOverrides: {},
                customScheduleMappings: {},
            };
        }
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== 'object') {
            return { ...EMPTY_STORAGE };
        }

        const overrides: Record<string, CropReferenceOverride> = {};
        if (parsed.overrides && typeof parsed.overrides === 'object') {
            Object.entries(parsed.overrides).forEach(([key, val]) => {
                if (!val || typeof val !== 'object') return;
                const ov = val as CropReferenceOverride;
                const clean: CropReferenceOverride = {};
                if (ov.name && typeof ov.name === 'object') {
                    clean.name = { ...ov.name };
                }
                if (ov.nitrogenFactor !== undefined) {
                    clean.nitrogenFactor = sanitizeNumber(ov.nitrogenFactor, 2.8, 0);
                }
                if (ov.phosphorusFactor !== undefined) {
                    clean.phosphorusFactor = sanitizeNumber(ov.phosphorusFactor, 1.2, 0);
                }
                if (ov.potassiumFactor !== undefined) {
                    clean.potassiumFactor = sanitizeNumber(ov.potassiumFactor, 4.2, 0);
                }
                if (ov.calciumRemovalFactor !== undefined) {
                    clean.calciumRemovalFactor = sanitizeNumber(ov.calciumRemovalFactor, 2.0, 0);
                }
                if (ov.magnesiumRemovalFactor !== undefined) {
                    clean.magnesiumRemovalFactor = sanitizeNumber(ov.magnesiumRemovalFactor, 0.6, 0);
                }
                if (ov.nitrogenMineralization !== undefined) {
                    clean.nitrogenMineralization = sanitizeNumber(
                        ov.nitrogenMineralization,
                        DEFAULT_NITROGEN_MINERALIZATION,
                        0
                    );
                }
                if (ov.calciumFactor !== undefined) {
                    clean.calciumFactor = sanitizeNumber(ov.calciumFactor, 0.5, 0);
                }
                if (ov.magnesiumFactor !== undefined) {
                    clean.magnesiumFactor = sanitizeNumber(ov.magnesiumFactor, 0.2, 0);
                }
                if (Array.isArray(ov.potassiumRanges) && ov.potassiumRanges.length > 0) {
                    clean.potassiumRanges = serializePotassiumRanges(
                        deserializePotassiumRanges(ov.potassiumRanges)
                    );
                }
                overrides[key] = clean;
            });
        }

        const customCrops: CustomCropEntry[] = [];
        if (Array.isArray(parsed.customCrops)) {
            parsed.customCrops.forEach((item: unknown) => {
                if (!item || typeof item !== 'object') return;
                const c = item as Partial<CustomCropEntry>;
                if (!c.key || typeof c.key !== 'string') return;
                const fallbackName = c.name?.uk || c.name?.en || c.key;
                const ranges =
                    Array.isArray(c.potassiumRanges) && c.potassiumRanges.length > 0
                        ? serializePotassiumRanges(deserializePotassiumRanges(c.potassiumRanges))
                        : serializePotassiumRanges(DEFAULT_POTASSIUM_RANGES);
                customCrops.push({
                    key: c.key,
                    name: buildLocalizedName(fallbackName, c.name),
                    nitrogenFactor: sanitizeNumber(c.nitrogenFactor, 2.8, 0),
                    phosphorusFactor: sanitizeNumber(c.phosphorusFactor, 1.2, 0),
                    potassiumFactor: sanitizeNumber(c.potassiumFactor, 4.2, 0),
                    calciumRemovalFactor: sanitizeNumber(c.calciumRemovalFactor, 2.0, 0),
                    magnesiumRemovalFactor: sanitizeNumber(c.magnesiumRemovalFactor, 0.6, 0),
                    nitrogenMineralization: sanitizeNumber(
                        c.nitrogenMineralization,
                        DEFAULT_NITROGEN_MINERALIZATION,
                        0
                    ),
                    calciumFactor: sanitizeNumber(c.calciumFactor, 0.5, 0),
                    magnesiumFactor: sanitizeNumber(c.magnesiumFactor, 0.2, 0),
                    potassiumRanges: ranges,
                    scheduleKey: typeof c.scheduleKey === 'string' ? c.scheduleKey : undefined,
                });
            });
        }

        const scheduleOverrides: Record<string, CropScheduleData> = {};
        if (parsed.scheduleOverrides && typeof parsed.scheduleOverrides === 'object') {
            Object.entries(parsed.scheduleOverrides).forEach(([sKey, sVal]) => {
                const clean = sanitizeScheduleData(sVal);
                if (clean) scheduleOverrides[sKey] = clean;
            });
        }

        const customScheduleMappings: Record<string, string> = {};
        if (parsed.customScheduleMappings && typeof parsed.customScheduleMappings === 'object') {
            Object.entries(parsed.customScheduleMappings).forEach(([sKey, cKey]) => {
                if (typeof cKey === 'string' && cKey.trim()) {
                    customScheduleMappings[sKey] = cKey;
                }
            });
        }

        return {
            overrides,
            customCrops,
            scheduleOverrides,
            customScheduleMappings,
            updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : undefined,
        };
    } catch {
        return {
            overrides: {},
            customCrops: [],
            scheduleOverrides: {},
            customScheduleMappings: {},
        };
    }
}

export function saveCropReferenceStorage(data: CropReferenceStorageData): void {
    try {
        localStorage.setItem(
            CROP_REFERENCE_STORAGE_KEY,
            JSON.stringify({
                ...data,
                updatedAt: new Date().toISOString(),
            })
        );
    } catch (error) {
        console.error('Failed to save crop reference storage:', error);
    }
}

export const DEFAULT_POTASSIUM_RANGES: { min: number; max: number; value: number }[] = [
    { min: 251, max: Infinity, value: 0 },
    { min: 201, max: 250, value: 50 },
    { min: 121, max: 200, value: 100 },
    { min: 60, max: 120, value: 125 },
    { min: 0, max: 59, value: 150 },
];

export function createDefaultSchedule(weeksCount = 10): CropScheduleData {
    const count = Math.max(2, Math.min(30, Math.round(weeksCount)));
    const weeks = Array.from({ length: count }, (_, i) => i + 1);
    const activeWeeks = count - 1; // week 1 is 0% (adaptation)
    const evenShare = roundNum(1 / activeWeeks, 4);
    const distribution: CropScheduleDistributionRow[] = weeks.map((w, idx) => {
        const phase = inferDefaultGrowthStage(idx, count);
        if (w === 1) {
            return { N: 0, P: 0, K: 0, Ca: 0, Mg: 0, phase };
        }
        // Adjust last week so sum is exactly 1.00
        if (idx === count - 1) {
            const prevSum = roundNum(evenShare * (activeWeeks - 1), 4);
            const rem = Math.max(0, roundNum(1 - prevSum, 4));
            return { N: rem, P: rem, K: rem, Ca: rem, Mg: rem, phase };
        }
        return { N: evenShare, P: evenShare, K: evenShare, Ca: evenShare, Mg: evenShare, phase };
    });
    return { weeks, distribution };
}

export function getEffectiveCultures(): CropItem[] {
    const storage = loadCropReferenceStorage();
    const builtIn: CropItem[] = CULTURES.map((crop) => {
        const ov = storage.overrides[crop.key];
        if (!ov?.name) {
            return { key: crop.key, name: { ...crop.name }, isCustom: false };
        }
        return {
            key: crop.key,
            name: {
                ...crop.name,
                ...ov.name,
            },
            isCustom: false,
        };
    });

    const custom: CropItem[] = storage.customCrops.map((c) => {
        const ov = storage.overrides[c.key];
        return {
            key: c.key,
            name: ov?.name ? { ...c.name, ...ov.name } : { ...c.name },
            isCustom: true,
        };
    });

    return [...builtIn, ...custom];
}

export function getCultureDisplayName(cultureKey: string, lang: Language): string {
    if (!cultureKey) return '';
    const found = getEffectiveCultures().find((c) => c.key === cultureKey);
    return found?.name[lang] || found?.name.uk || found?.name.en || cultureKey;
}

export function getEffectiveBaseCultureParams(cultureKey: string): CultureParams | undefined {
    if (!cultureKey) return undefined;
    const storage = loadCropReferenceStorage();
    const builtIn = CULTURE_PARAMS[cultureKey];
    const custom = storage.customCrops.find((c) => c.key === cultureKey);

    let base: CultureParams | undefined;
    if (builtIn) {
        base = {
            nitrogenFactor: builtIn.nitrogenFactor,
            phosphorusFactor: builtIn.phosphorusFactor,
            potassiumFactor: builtIn.potassiumFactor,
            calciumRemovalFactor: builtIn.calciumRemovalFactor,
            magnesiumRemovalFactor: builtIn.magnesiumRemovalFactor,
            nitrogenMineralization: builtIn.nitrogenMineralization ?? DEFAULT_NITROGEN_MINERALIZATION,
            calciumFactor: builtIn.calciumFactor,
            magnesiumFactor: builtIn.magnesiumFactor,
            potassiumRanges: builtIn.potassiumRanges.map((r) => ({ ...r })),
        };
    } else if (custom) {
        base = {
            nitrogenFactor: custom.nitrogenFactor,
            phosphorusFactor: custom.phosphorusFactor ?? 1.2,
            potassiumFactor: custom.potassiumFactor ?? 4.2,
            calciumRemovalFactor: custom.calciumRemovalFactor ?? 2.0,
            magnesiumRemovalFactor: custom.magnesiumRemovalFactor ?? 0.6,
            nitrogenMineralization: custom.nitrogenMineralization ?? DEFAULT_NITROGEN_MINERALIZATION,
            calciumFactor: custom.calciumFactor,
            magnesiumFactor: custom.magnesiumFactor,
            potassiumRanges: deserializePotassiumRanges(custom.potassiumRanges),
        };
    }

    if (!base) return undefined;

    const ov = storage.overrides[cultureKey];
    if (!ov) return base;

    return {
        nitrogenFactor: ov.nitrogenFactor ?? base.nitrogenFactor,
        phosphorusFactor: ov.phosphorusFactor ?? base.phosphorusFactor,
        potassiumFactor: ov.potassiumFactor ?? base.potassiumFactor,
        calciumRemovalFactor: ov.calciumRemovalFactor ?? base.calciumRemovalFactor,
        magnesiumRemovalFactor: ov.magnesiumRemovalFactor ?? base.magnesiumRemovalFactor,
        nitrogenMineralization: ov.nitrogenMineralization ?? base.nitrogenMineralization,
        calciumFactor: ov.calciumFactor ?? base.calciumFactor,
        magnesiumFactor: ov.magnesiumFactor ?? base.magnesiumFactor,
        potassiumRanges:
            ov.potassiumRanges && ov.potassiumRanges.length > 0
                ? deserializePotassiumRanges(ov.potassiumRanges)
                : base.potassiumRanges,
    };
}

export function getEffectiveFertigationCultures(): Record<string, string> {
    const storage = loadCropReferenceStorage();
    const mappings: Record<string, string> = {
        ...FERTIGATION_CULTURES,
        ...storage.customScheduleMappings,
    };
    storage.customCrops.forEach((c) => {
        if (c.scheduleKey) {
            mappings[c.scheduleKey] = c.key;
        }
    });
    return mappings;
}

export function getEffectiveFertigationSchedules(): Record<string, CropScheduleData> {
    const storage = loadCropReferenceStorage();
    const combined: Record<string, CropScheduleData> = {};

    Object.entries(FERTIGATION_SCHEDULES).forEach(([key, val]) => {
        combined[key] = hydrateSchedulePhases(val, key);
    });

    Object.entries(storage.scheduleOverrides).forEach(([key, val]) => {
        combined[key] = hydrateSchedulePhases(val, key);
    });

    return combined;
}

export function getEffectiveSchedule(scheduleKey: string): CropScheduleData | undefined {
    const storage = loadCropReferenceStorage();
    const override = storage.scheduleOverrides[scheduleKey];
    if (override) {
        return hydrateSchedulePhases(override, scheduleKey);
    }
    const builtIn = FERTIGATION_SCHEDULES[scheduleKey];
    if (!builtIn) return undefined;
    return hydrateSchedulePhases(builtIn, scheduleKey);
}

export function findScheduleKeyForCulture(cultureKey: string): string | undefined {
    if (!cultureKey) return undefined;
    const mappings = getEffectiveFertigationCultures();
    const schedules = getEffectiveFertigationSchedules();

    const exact = Object.keys(mappings).find(
        (k) => mappings[k] === cultureKey && Boolean(schedules[k])
    );
    if (exact) return exact;

    return Object.keys(mappings).find(
        (k) => mappings[k].startsWith(cultureKey) && Boolean(schedules[k])
    );
}

export function getSchedulesForCulture(
    cultureKey: string
): { scheduleKey: string; weeksCount: number }[] {
    const mappings = getEffectiveFertigationCultures();
    const schedules = getEffectiveFertigationSchedules();

    return Object.entries(mappings)
        .filter(([, mappedCulture]) => mappedCulture === cultureKey)
        .map(([scheduleKey]) => ({
            scheduleKey,
            weeksCount: schedules[scheduleKey]?.weeks.length ?? 0,
        }))
        .filter((item) => item.weeksCount > 0);
}

export function isCustomCrop(cultureKey: string): boolean {
    const storage = loadCropReferenceStorage();
    return storage.customCrops.some((c) => c.key === cultureKey);
}

export function isCropModified(cultureKey: string): boolean {
    const storage = loadCropReferenceStorage();
    if (storage.overrides[cultureKey]) return true;
    const mappings = getEffectiveFertigationCultures();
    return Object.entries(mappings).some(
        ([scheduleKey, mappedCulture]) =>
            mappedCulture === cultureKey && Boolean(storage.scheduleOverrides[scheduleKey])
    );
}

export function hasAnyCropReferenceModifications(): boolean {
    const storage = loadCropReferenceStorage();
    return (
        Object.keys(storage.overrides).length > 0 ||
        storage.customCrops.length > 0 ||
        Object.keys(storage.scheduleOverrides).length > 0 ||
        Object.keys(storage.customScheduleMappings).length > 0
    );
}

export function saveCropReferenceChanges(input: {
    cultureKey: string;
    displayName: string;
    lang: Language;
    params: CultureParams;
    scheduleKey?: string | null;
    schedule?: CropScheduleData | null;
    createNewScheduleKey?: boolean;
}): void {
    const storage = loadCropReferenceStorage();
    const trimmedName = input.displayName.trim();
    const builtInCrop = CULTURES.find((c) => c.key === input.cultureKey);
    const builtInParams = CULTURE_PARAMS[input.cultureKey];
    const customCropIdx = storage.customCrops.findIndex((c) => c.key === input.cultureKey);

    const serializedRanges = serializePotassiumRanges(input.params.potassiumRanges);

    if (customCropIdx >= 0) {
        const existing = storage.customCrops[customCropIdx];
        storage.customCrops[customCropIdx] = {
            ...existing,
            name: trimmedName
                ? { ...existing.name, [input.lang]: trimmedName }
                : existing.name,
            nitrogenFactor: sanitizeNumber(input.params.nitrogenFactor, existing.nitrogenFactor, 0),
            phosphorusFactor: sanitizeNumber(input.params.phosphorusFactor, existing.phosphorusFactor ?? 1.2, 0),
            potassiumFactor: sanitizeNumber(input.params.potassiumFactor, existing.potassiumFactor ?? 4.2, 0),
            calciumRemovalFactor: sanitizeNumber(input.params.calciumRemovalFactor, existing.calciumRemovalFactor ?? 2.0, 0),
            magnesiumRemovalFactor: sanitizeNumber(input.params.magnesiumRemovalFactor, existing.magnesiumRemovalFactor ?? 0.6, 0),
            nitrogenMineralization: sanitizeNumber(
                input.params.nitrogenMineralization,
                existing.nitrogenMineralization ?? DEFAULT_NITROGEN_MINERALIZATION,
                0
            ),
            calciumFactor: sanitizeNumber(input.params.calciumFactor, existing.calciumFactor, 0),
            magnesiumFactor: sanitizeNumber(input.params.magnesiumFactor, existing.magnesiumFactor, 0),
            potassiumRanges: serializedRanges,
        };
        delete storage.overrides[input.cultureKey];
    } else if (builtInCrop && builtInParams) {
        const nextOv: CropReferenceOverride = {};

        if (trimmedName && trimmedName !== builtInCrop.name[input.lang]) {
            nextOv.name = {
                ...(storage.overrides[input.cultureKey]?.name || {}),
                [input.lang]: trimmedName,
            };
        } else if (storage.overrides[input.cultureKey]?.name) {
            const copyNames = { ...storage.overrides[input.cultureKey].name };
            delete copyNames[input.lang];
            if (Object.keys(copyNames).length > 0) {
                nextOv.name = copyNames;
            }
        }

        const builtInMineralization =
            builtInParams.nitrogenMineralization ?? DEFAULT_NITROGEN_MINERALIZATION;
        const nFactor = sanitizeNumber(input.params.nitrogenFactor, builtInParams.nitrogenFactor, 0);
        const pFactor = sanitizeNumber(input.params.phosphorusFactor, builtInParams.phosphorusFactor, 0);
        const kFactor = sanitizeNumber(input.params.potassiumFactor, builtInParams.potassiumFactor, 0);
        const caRemFactor = sanitizeNumber(input.params.calciumRemovalFactor, builtInParams.calciumRemovalFactor, 0);
        const mgRemFactor = sanitizeNumber(input.params.magnesiumRemovalFactor, builtInParams.magnesiumRemovalFactor, 0);
        const nMineralization = sanitizeNumber(
            input.params.nitrogenMineralization,
            builtInMineralization,
            0
        );
        const caFactor = sanitizeNumber(input.params.calciumFactor, builtInParams.calciumFactor, 0);
        const mgFactor = sanitizeNumber(input.params.magnesiumFactor, builtInParams.magnesiumFactor, 0);

        if (nFactor !== builtInParams.nitrogenFactor) nextOv.nitrogenFactor = nFactor;
        if (pFactor !== builtInParams.phosphorusFactor) nextOv.phosphorusFactor = pFactor;
        if (kFactor !== builtInParams.potassiumFactor) nextOv.potassiumFactor = kFactor;
        if (caRemFactor !== builtInParams.calciumRemovalFactor) nextOv.calciumRemovalFactor = caRemFactor;
        if (mgRemFactor !== builtInParams.magnesiumRemovalFactor) nextOv.magnesiumRemovalFactor = mgRemFactor;
        if (nMineralization !== builtInMineralization) nextOv.nitrogenMineralization = nMineralization;
        if (caFactor !== builtInParams.calciumFactor) nextOv.calciumFactor = caFactor;
        if (mgFactor !== builtInParams.magnesiumFactor) nextOv.magnesiumFactor = mgFactor;

        const defaultSerialized = JSON.stringify(serializePotassiumRanges(builtInParams.potassiumRanges));
        if (JSON.stringify(serializedRanges) !== defaultSerialized) {
            nextOv.potassiumRanges = serializedRanges;
        }

        if (Object.keys(nextOv).length > 0) {
            storage.overrides[input.cultureKey] = nextOv;
        } else {
            delete storage.overrides[input.cultureKey];
        }
    }

    if (input.schedule && input.schedule.distribution.length > 0) {
        const cleanSchedule = sanitizeScheduleData(input.schedule);
        if (cleanSchedule) {
            let targetScheduleKey = input.scheduleKey || undefined;
            if (!targetScheduleKey && input.createNewScheduleKey) {
                targetScheduleKey = `custom_sched_${Date.now()}`;
                storage.customScheduleMappings[targetScheduleKey] = input.cultureKey;
                if (customCropIdx >= 0) {
                    storage.customCrops[customCropIdx].scheduleKey = targetScheduleKey;
                }
            }

            if (targetScheduleKey) {
                const builtInSched = FERTIGATION_SCHEDULES[targetScheduleKey];
                const hydratedClean = hydrateSchedulePhases(cleanSchedule, targetScheduleKey);
                const hydratedBuiltIn = builtInSched
                    ? hydrateSchedulePhases(builtInSched, targetScheduleKey)
                    : null;
                if (
                    hydratedBuiltIn &&
                    JSON.stringify(hydratedClean.distribution) === JSON.stringify(hydratedBuiltIn.distribution)
                ) {
                    delete storage.scheduleOverrides[targetScheduleKey];
                } else {
                    storage.scheduleOverrides[targetScheduleKey] = hydratedClean;
                }
            }
        }
    }

    saveCropReferenceStorage(storage);
}

export function addCustomCrop(input: {
    name: string;
    lang: Language;
    nitrogenFactor: number;
    phosphorusFactor?: number;
    potassiumFactor?: number;
    calciumRemovalFactor?: number;
    magnesiumRemovalFactor?: number;
    nitrogenMineralization?: number;
    calciumFactor?: number;
    magnesiumFactor?: number;
    potassiumRanges?: { min: number; max: number; value: number }[];
    createSchedule?: boolean;
    weeksCount?: number;
}): CropItem {
    const storage = loadCropReferenceStorage();
    const cleanName = input.name.trim();
    const slugBase = cleanName || 'custom_crop';
    const existingKeys = new Set(getEffectiveCultures().map((c) => c.key));

    let cropKey = slugBase;
    let counter = 2;
    while (existingKeys.has(cropKey)) {
        cropKey = `${slugBase} (${counter})`;
        counter += 1;
    }

    const ranges = serializePotassiumRanges(
        input.potassiumRanges && input.potassiumRanges.length > 0
            ? input.potassiumRanges
            : DEFAULT_POTASSIUM_RANGES
    );

    let scheduleKey: string | undefined;
    if (input.createSchedule) {
        scheduleKey = `custom_sched_${Date.now()}`;
        storage.scheduleOverrides[scheduleKey] = createDefaultSchedule(input.weeksCount ?? 10);
        storage.customScheduleMappings[scheduleKey] = cropKey;
    }

    const localized = buildLocalizedName(cleanName);
    storage.customCrops.push({
        key: cropKey,
        name: localized,
        nitrogenFactor: sanitizeNumber(input.nitrogenFactor, 2.8, 0),
        phosphorusFactor: sanitizeNumber(input.phosphorusFactor, 1.2, 0),
        potassiumFactor: sanitizeNumber(input.potassiumFactor, 4.2, 0),
        calciumRemovalFactor: sanitizeNumber(input.calciumRemovalFactor, 2.0, 0),
        magnesiumRemovalFactor: sanitizeNumber(input.magnesiumRemovalFactor, 0.6, 0),
        nitrogenMineralization: sanitizeNumber(
            input.nitrogenMineralization,
            DEFAULT_NITROGEN_MINERALIZATION,
            0
        ),
        calciumFactor: sanitizeNumber(input.calciumFactor, 0.5, 0),
        magnesiumFactor: sanitizeNumber(input.magnesiumFactor, 0.2, 0),
        potassiumRanges: ranges,
        scheduleKey,
    });

    saveCropReferenceStorage(storage);
    return { key: cropKey, name: localized, isCustom: true };
}

export function deleteCustomCrop(cultureKey: string): void {
    const storage = loadCropReferenceStorage();
    const target = storage.customCrops.find((c) => c.key === cultureKey);
    if (!target) return;

    storage.customCrops = storage.customCrops.filter((c) => c.key !== cultureKey);
    delete storage.overrides[cultureKey];

    Object.entries(storage.customScheduleMappings).forEach(([sKey, mappedCulture]) => {
        if (mappedCulture === cultureKey) {
            delete storage.customScheduleMappings[sKey];
            delete storage.scheduleOverrides[sKey];
        }
    });

    if (target.scheduleKey) {
        delete storage.scheduleOverrides[target.scheduleKey];
    }

    saveCropReferenceStorage(storage);
}

export function resetCropToDefaults(cultureKey: string): void {
    const storage = loadCropReferenceStorage();
    delete storage.overrides[cultureKey];

    Object.entries(FERTIGATION_CULTURES).forEach(([sKey, mappedCulture]) => {
        if (mappedCulture === cultureKey) {
            delete storage.scheduleOverrides[sKey];
        }
    });

    Object.entries(storage.customScheduleMappings).forEach(([sKey, mappedCulture]) => {
        if (mappedCulture === cultureKey) {
            delete storage.customScheduleMappings[sKey];
            delete storage.scheduleOverrides[sKey];
        }
    });

    saveCropReferenceStorage(storage);
}

export function resetAllCropReferences(): void {
    saveCropReferenceStorage({
        overrides: {},
        customCrops: [],
        scheduleOverrides: {},
        customScheduleMappings: {},
    });
}
