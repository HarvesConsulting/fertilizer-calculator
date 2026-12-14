
import React, { useState, useEffect, useRef, useMemo } from 'react';
import type { FormData, SavedSoilAnalysis, SoilTypeId } from '../types';
import { StyledFormField } from './StyledFormField';
import { DropdownButton, DropdownAction } from './SaveButtonDropdown';
import { FormulaAdvisorSection } from './FormulaAdvisorSection';
import { Language, t } from '../i18n';
import {
    DEFAULT_FARM_ID,
    getFarmSoilDraftStorageKey,
    loadFarmSoilAnalyses,
} from '../utils/farmProfiles';
import { CLOUD_SYNC_EVENT } from '../utils/cloudSync';
import {
    SOIL_TYPE_DEFINITIONS,
    getSoilTypeDefinition,
    isValidSoilTypeId,
} from '../utils/soilMineralization';

export type SaveFieldSoilPayload = Omit<SavedSoilAnalysis, 'id' | 'updatedAt'> & { id?: string };

interface Step1Props {
    onNext: () => void;
    onBack?: () => void;
    data: FormData;
    onDataChange: (newData: Partial<FormData>) => void;
    farmId?: string;
    onSaveFieldSoilAnalysis?: (payload: SaveFieldSoilPayload) => SavedSoilAnalysis | void;
    onDeleteFieldSoilAnalysis?: (soilId: string, fieldName?: string) => void;
    lang: Language;
}

interface SoilValues {
    soilType: string;
    organicMatter: string;
    nitrogenAnalysis: string;
    phosphorus: string;
    potassium: string;
    calcium: string;
    magnesium: string;
    ph: string;
    cec: string;
    boron: string;
    zinc: string;
    manganese: string;
    copper: string;
    iron: string;
    sulfur: string;
    molybdenum: string;
    baseSatK: string;
    baseSatCa: string;
    baseSatMg: string;
}

interface SavedSoilSnapshot extends SoilValues {
    savedAt?: string;
}

type FeedbackType = 'saved' | 'loaded' | 'copied' | 'reset' | 'cleared' | 'error';

const DEFAULT_SOIL_VALUES: SoilValues = {
    soilType: 'sod_podzolic_drained_peat',
    organicMatter: '6',
    nitrogenAnalysis: '5',
    phosphorus: '50',
    potassium: '100',
    calcium: '2000',
    magnesium: '100',
    ph: '7.0',
    cec: '15',
    boron: '',
    zinc: '',
    manganese: '',
    copper: '',
    iron: '',
    sulfur: '',
    molybdenum: '',
    baseSatK: '',
    baseSatCa: '',
    baseSatMg: '',
};

const SOIL_KEYS: (keyof SoilValues)[] = [
    'soilType',
    'organicMatter',
    'nitrogenAnalysis',
    'phosphorus',
    'potassium',
    'calcium',
    'magnesium',
    'ph',
    'cec',
    'boron',
    'zinc',
    'manganese',
    'copper',
    'iron',
    'sulfur',
    'molybdenum',
    'baseSatK',
    'baseSatCa',
    'baseSatMg',
];

type NumericSoilKey = Exclude<keyof SoilValues, 'soilType'>;

function extractSoilValues(
    source: Partial<FormData> | Partial<SoilValues> | Record<string, unknown>
): SoilValues {
    return {
        soilType: isValidSoilTypeId(source.soilType) ? source.soilType : '',
        organicMatter: String(source.organicMatter ?? ''),
        nitrogenAnalysis: String(source.nitrogenAnalysis ?? ''),
        phosphorus: String(source.phosphorus ?? ''),
        potassium: String(source.potassium ?? ''),
        calcium: String(source.calcium ?? ''),
        magnesium: String(source.magnesium ?? ''),
        ph: String(source.ph ?? ''),
        cec: String(source.cec ?? ''),
        boron: String(source.boron ?? ''),
        zinc: String(source.zinc ?? ''),
        manganese: String(source.manganese ?? ''),
        copper: String(source.copper ?? ''),
        iron: String(source.iron ?? ''),
        sulfur: String(source.sulfur ?? ''),
        molybdenum: String(source.molybdenum ?? ''),
        baseSatK: String(source.baseSatK ?? ''),
        baseSatCa: String(source.baseSatCa ?? ''),
        baseSatMg: String(source.baseSatMg ?? ''),
    };
}

function areSoilValuesEqual(a: SoilValues, b: SoilValues): boolean {
    return SOIL_KEYS.every((key) => String(a[key] ?? '').trim() === String(b[key] ?? '').trim());
}

const NUMERIC_SOIL_KEYS_FOR_AVG: NumericSoilKey[] = [
    'organicMatter',
    'nitrogenAnalysis',
    'phosphorus',
    'potassium',
    'calcium',
    'magnesium',
    'ph',
    'cec',
    'boron',
    'zinc',
    'manganese',
    'copper',
    'iron',
    'sulfur',
    'molybdenum',
    'baseSatK',
    'baseSatCa',
    'baseSatMg',
];

const AVG_DECIMALS_BY_KEY: Record<NumericSoilKey, number> = {
    ph: 2,
    cec: 1,
    organicMatter: 1,
    nitrogenAnalysis: 1,
    phosphorus: 1,
    potassium: 1,
    calcium: 0,
    magnesium: 1,
    baseSatK: 1,
    baseSatCa: 1,
    baseSatMg: 1,
    boron: 2,
    zinc: 2,
    manganese: 2,
    copper: 2,
    iron: 2,
    sulfur: 2,
    molybdenum: 2,
};

function parseAnyNumericValue(raw: string | undefined): number | null {
    if (raw === undefined || raw === null) return null;
    const cleaned = String(raw).trim().replace(/\s+/g, '').replace(',', '.');
    if (!cleaned) return null;
    const num = Number(cleaned);
    return Number.isFinite(num) ? num : null;
}

function formatAveragedNumber(val: number, decimals: number): string {
    if (decimals === 0) return String(Math.round(val));
    return String(Number(val.toFixed(decimals)));
}

function computeAveragedSoilValues(
    fields: SavedSoilAnalysis[],
    fallbackSoilType?: string
): { values: SoilValues; microCount: number; baseSatCount: number } {
    const result: SoilValues = {
        soilType: '',
        organicMatter: '',
        nitrogenAnalysis: '',
        phosphorus: '',
        potassium: '',
        calcium: '',
        magnesium: '',
        ph: '',
        cec: '',
        boron: '',
        zinc: '',
        manganese: '',
        copper: '',
        iron: '',
        sulfur: '',
        molybdenum: '',
        baseSatK: '',
        baseSatCa: '',
        baseSatMg: '',
    };

    if (fields.length === 0) {
        return { values: result, microCount: 0, baseSatCount: 0 };
    }

    // Pick most common valid soilType across selected fields
    const soilTypeCounts = new Map<string, number>();
    fields.forEach((f) => {
        if (isValidSoilTypeId(f.soilType)) {
            soilTypeCounts.set(f.soilType, (soilTypeCounts.get(f.soilType) || 0) + 1);
        }
    });
    let bestSoilType = isValidSoilTypeId(fallbackSoilType)
        ? fallbackSoilType
        : DEFAULT_SOIL_VALUES.soilType;
    let bestCount = 0;
    soilTypeCounts.forEach((count, st) => {
        if (count > bestCount) {
            bestCount = count;
            bestSoilType = st;
        }
    });
    result.soilType = bestSoilType;

    NUMERIC_SOIL_KEYS_FOR_AVG.forEach((key) => {
        const nums: number[] = [];
        fields.forEach((f) => {
            const parsed = parseAnyNumericValue(f[key]);
            if (parsed !== null) nums.push(parsed);
        });
        if (nums.length > 0) {
            const avg = nums.reduce((sum, n) => sum + n, 0) / nums.length;
            result[key] = formatAveragedNumber(avg, AVG_DECIMALS_BY_KEY[key]);
        }
    });

    const microKeys: NumericSoilKey[] = ['boron', 'zinc', 'manganese', 'copper', 'iron', 'sulfur', 'molybdenum'];
    const baseSatKeys: NumericSoilKey[] = ['baseSatK', 'baseSatCa', 'baseSatMg'];
    const microCount = microKeys.filter((k) => result[k] !== '').length;
    const baseSatCount = baseSatKeys.filter((k) => result[k] !== '').length;

    return { values: result, microCount, baseSatCount };
}

function suggestAveragedFieldName(
    fields: SavedSoilAnalysis[],
    loc: 'uk' | 'en' | 'es'
): string {
    if (fields.length < 2) return '';
    const tokenLists = fields.map((f) =>
        f.fieldName
            .trim()
            .split(/\s+/)
            .filter(Boolean)
    );
    const minLen = Math.min(...tokenLists.map((t) => t.length));
    const commonTokens: string[] = [];
    for (let i = 0; i < minLen; i++) {
        const ref = tokenLists[0][i];
        const refLower = ref.toLowerCase();
        if (tokenLists.every((t) => t[i].toLowerCase() === refLower)) {
            commonTokens.push(ref);
        } else {
            break;
        }
    }
    const prefix = commonTokens
        .join(' ')
        .replace(/[-–—:,(\s]+$/, '')
        .trim();
    const n = fields.length;
    if (prefix.length >= 2) {
        if (loc === 'uk') {
            const unit = n >= 2 && n <= 4 ? 'проби' : 'проб';
            return `${prefix} (середнє, ${n} ${unit})`;
        }
        if (loc === 'es') return `${prefix} (promedio, ${n} muestras)`;
        return `${prefix} (avg, ${n} samples)`;
    }
    if (loc === 'uk') {
        const unit = n >= 2 && n <= 4 ? 'поля' : 'полів';
        return `Середнє (${n} ${unit})`;
    }
    if (loc === 'es') return `Promedio (${n} campos)`;
    return `Average (${n} fields)`;
}

function readSavedSnapshot(storageKey: string): SavedSoilSnapshot | null {
    try {
        const raw = localStorage.getItem(storageKey);
        if (!raw) return null;
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
            return null;
        }
        const hasAnyKey = SOIL_KEYS.some((key) => key in parsed);
        if (!hasAnyKey) return null;

        return {
            ...extractSoilValues(parsed),
            savedAt: typeof parsed.savedAt === 'string' ? parsed.savedAt : undefined,
        };
    } catch {
        return null;
    }
}

function formatSavedTime(isoDate: string | undefined, lang: Language): string | null {
    if (!isoDate) return null;
    try {
        const date = new Date(isoDate);
        if (Number.isNaN(date.getTime())) return null;
        const locale = lang === 'uk' ? 'uk-UA' : lang === 'es' ? 'es-ES' : 'en-US';
        return date.toLocaleString(locale, {
            day: '2-digit',
            month: '2-digit',
            hour: '2-digit',
            minute: '2-digit',
        });
    } catch {
        return null;
    }
}

const DataActionsIcon = () => (
    <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M12 6V4m0 2a2 2 0 100 4m0-4a2 2 0 110 4m-6 8a2 2 0 100-4m0 4a2 2 0 110-4m12 0a2 2 0 100-4m0 4a2 2 0 110-4m-6 0a2 2 0 100-4m0 4a2 2 0 110-4" />
        <path strokeLinecap="round" strokeLinejoin="round" d="M12 18a2 2 0 100-4m0 4a2 2 0 110-4" />
    </svg>
);

const SavedCheckIcon = () => (
    <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5 shrink-0 text-emerald-600 dark:text-emerald-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.4}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
    </svg>
);

export const Step1SoilAnalysis: React.FC<Step1Props> = ({
    onNext,
    onBack,
    data,
    onDataChange,
    farmId = DEFAULT_FARM_ID,
    onSaveFieldSoilAnalysis,
    onDeleteFieldSoilAnalysis,
    lang,
}) => {
    const storageKey = getFarmSoilDraftStorageKey(farmId);
    const [savedSnapshot, setSavedSnapshot] = useState<SavedSoilSnapshot | null>(() => readSavedSnapshot(storageKey));
    const [savedFields, setSavedFields] = useState<SavedSoilAnalysis[]>(() => loadFarmSoilAnalyses(farmId));
    const [selectedFieldId, setSelectedFieldId] = useState<string>(() => {
        const currentName = (data.fieldName || '').trim().toLowerCase();
        if (!currentName) return '';
        const match = loadFarmSoilAnalyses(farmId).find(
            (f) => f.fieldName.trim().toLowerCase() === currentName
        );
        return match ? match.id : '';
    });
    const [confirmDeleteFieldId, setConfirmDeleteFieldId] = useState<string | null>(null);
    const [justSaved, setJustSaved] = useState(false);
    const [feedback, setFeedback] = useState<{ type: FeedbackType; message: string } | null>(null);
    const [importToolMode, setImportToolMode] = useState<'closed' | 'pull_single' | 'average'>('closed');
    const [importSearch, setImportSearch] = useState('');
    const [pullSourceFieldId, setPullSourceFieldId] = useState<string>('');
    const [avgSelectedFieldIds, setAvgSelectedFieldIds] = useState<string[]>([]);
    const [targetNewFieldName, setTargetNewFieldName] = useState<string>('');
    const [hasCustomNewFieldName, setHasCustomNewFieldName] = useState<boolean>(false);

    const feedbackTimerRef = useRef<number | null>(null);
    const justSavedTimerRef = useRef<number | null>(null);

    useEffect(() => {
        setSavedFields(loadFarmSoilAnalyses(farmId));
        setSavedSnapshot(readSavedSnapshot(storageKey));
    }, [farmId, storageKey]);

    useEffect(() => {
        const handleSyncRefresh = () => {
            setSavedFields(loadFarmSoilAnalyses(farmId));
        };
        window.addEventListener(CLOUD_SYNC_EVENT, handleSyncRefresh);
        return () => {
            window.removeEventListener(CLOUD_SYNC_EVENT, handleSyncRefresh);
        };
    }, [farmId]);

    useEffect(() => {
        const trimmed = (data.fieldName || '').trim().toLowerCase();
        if (!trimmed) {
            setSelectedFieldId('');
            setConfirmDeleteFieldId(null);
            return;
        }
        const match = savedFields.find(
            (f) => f.fieldName.trim().toLowerCase() === trimmed
        );
        setSelectedFieldId(match ? match.id : '');
    }, [data.fieldName, savedFields]);

    useEffect(() => {
        return () => {
            if (feedbackTimerRef.current) window.clearTimeout(feedbackTimerRef.current);
            if (justSavedTimerRef.current) window.clearTimeout(justSavedTimerRef.current);
        };
    }, []);

    const showFeedback = (type: FeedbackType, message: string) => {
        setFeedback({ type, message });
        if (feedbackTimerRef.current) window.clearTimeout(feedbackTimerRef.current);
        feedbackTimerRef.current = window.setTimeout(() => {
            setFeedback(null);
        }, 4500);
    };

    const currentSoilValues = useMemo(() => extractSoilValues(data), [
        data.soilType,
        data.organicMatter,
        data.nitrogenAnalysis,
        data.phosphorus,
        data.potassium,
        data.calcium,
        data.magnesium,
        data.ph,
        data.cec,
        data.boron,
        data.zinc,
        data.manganese,
        data.copper,
        data.iron,
        data.sulfur,
        data.molybdenum,
        data.baseSatK,
        data.baseSatCa,
        data.baseSatMg,
    ]);

    const hasSavedData = savedSnapshot !== null;
    const isCurrentMatchingSaved = savedSnapshot ? areSoilValuesEqual(currentSoilValues, savedSnapshot) : false;
    const isCurrentDefault = areSoilValuesEqual(currentSoilValues, DEFAULT_SOIL_VALUES);

    const matchedFieldByName = useMemo(() => {
        const trimmed = (data.fieldName || '').trim().toLowerCase();
        if (!trimmed) return null;
        return savedFields.find((f) => f.fieldName.trim().toLowerCase() === trimmed) || null;
    }, [data.fieldName, savedFields]);

    const activeSelectedField = useMemo(
        () => savedFields.find((f) => f.id === selectedFieldId) || null,
        [savedFields, selectedFieldId]
    );

    const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
        const { name, value } = e.target;
        if (name === 'fieldName') {
            const matched = savedFields.find(
                (f) => f.fieldName.trim().toLowerCase() === value.trim().toLowerCase()
            );
            setSelectedFieldId(matched ? matched.id : '');
            setConfirmDeleteFieldId(null);
        }
        if (name === 'soilType') {
            onDataChange({ soilType: isValidSoilTypeId(value) ? value : undefined });
            return;
        }
        onDataChange({ [name]: value });
    };

    const handleSelectSavedField = (e: React.ChangeEvent<HTMLSelectElement>) => {
        const nextId = e.target.value;
        setConfirmDeleteFieldId(null);
        if (!nextId) {
            setSelectedFieldId('');
            onDataChange({
                fieldName: '',
                ...DEFAULT_SOIL_VALUES,
                soilType: DEFAULT_SOIL_VALUES.soilType as SoilTypeId,
            });
            return;
        }
        const found = savedFields.find((f) => f.id === nextId);
        if (!found) return;
        setSelectedFieldId(found.id);
        const extracted = extractSoilValues(found);
        onDataChange({
            fieldName: found.fieldName,
            ...(found.fieldArea?.trim() ? { fieldArea: found.fieldArea.trim() } : {}),
            ...(found.currentCulture?.trim() ? { culture: found.currentCulture.trim() } : {}),
            ...(found.hybridName?.trim() ? { hybridName: found.hybridName.trim() } : {}),
            ...(found.sowingDate?.trim() ? { sowingDate: found.sowingDate.trim() } : {}),
            ...(found.weatherLocation?.trim() ? { weatherLocation: found.weatherLocation.trim() } : {}),
            ...(found.weatherLat?.trim() ? { weatherLat: found.weatherLat.trim() } : {}),
            ...(found.weatherLon?.trim() ? { weatherLon: found.weatherLon.trim() } : {}),
            ...extracted,
            soilType: isValidSoilTypeId(extracted.soilType) ? extracted.soilType : undefined,
        });
        showFeedback(
            'loaded',
            lang === 'uk'
                ? `Завантажено збережений аналіз ґрунту для поля «${found.fieldName}»`
                : lang === 'es'
                  ? `Análisis de suelo cargado para el campo "${found.fieldName}"`
                  : `Loaded saved soil analysis for field "${found.fieldName}"`
        );
    };

    const handleConfirmDeleteSavedField = () => {
        if (!confirmDeleteFieldId) return;
        const target = savedFields.find((f) => f.id === confirmDeleteFieldId);
        onDeleteFieldSoilAnalysis?.(confirmDeleteFieldId, target?.fieldName);
        setSavedFields(loadFarmSoilAnalyses(farmId));
        if (selectedFieldId === confirmDeleteFieldId) {
            setSelectedFieldId('');
        }
        setConfirmDeleteFieldId(null);
        showFeedback(
            'cleared',
            lang === 'uk'
                ? `Збережене поле «${target?.fieldName || ''}» видалено з БД`
                : lang === 'es'
                  ? `Campo guardado "${target?.fieldName || ''}" eliminado de la BD`
                  : `Saved field "${target?.fieldName || ''}" removed from DB`
        );
    };

    const locCode: 'uk' | 'en' | 'es' = lang === 'uk' ? 'uk' : lang === 'es' ? 'es' : 'en';

    const filteredImportFields = useMemo(() => {
        const q = importSearch.trim().toLowerCase();
        if (!q) return savedFields;
        return savedFields.filter((f) => f.fieldName.toLowerCase().includes(q));
    }, [savedFields, importSearch]);

    const avgSelectedFields = useMemo(
        () => savedFields.filter((f) => avgSelectedFieldIds.includes(f.id)),
        [savedFields, avgSelectedFieldIds]
    );

    const avgPreview = useMemo(
        () => computeAveragedSoilValues(avgSelectedFields, data.soilType),
        [avgSelectedFields, data.soilType]
    );

    const pullSourceField = useMemo(
        () => savedFields.find((f) => f.id === pullSourceFieldId) || null,
        [savedFields, pullSourceFieldId]
    );

    const openImportTool = (mode: 'pull_single' | 'average') => {
        if (importToolMode === mode) {
            setImportToolMode('closed');
            return;
        }
        setImportToolMode(mode);
        setImportSearch('');
        setHasCustomNewFieldName(false);
        const currentTrimmed = (data.fieldName || '').trim();
        const isExistingDbName = savedFields.some(
            (f) => f.fieldName.trim().toLowerCase() === currentTrimmed.toLowerCase()
        );
        if (mode === 'pull_single') {
            setTargetNewFieldName(!isExistingDbName ? currentTrimmed : '');
        } else {
            if (avgSelectedFields.length >= 2) {
                setTargetNewFieldName(suggestAveragedFieldName(avgSelectedFields, locCode));
            } else {
                setTargetNewFieldName(!isExistingDbName ? currentTrimmed : '');
            }
        }
    };

    const toggleAvgFieldId = (id: string) => {
        setAvgSelectedFieldIds((prev) => {
            const next = prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id];
            if (!hasCustomNewFieldName) {
                const nextFields = savedFields.filter((f) => next.includes(f.id));
                if (nextFields.length >= 2) {
                    setTargetNewFieldName(suggestAveragedFieldName(nextFields, locCode));
                }
            }
            return next;
        });
    };

    const handleSelectAllFilteredForAvg = () => {
        const visibleIds = filteredImportFields.map((f) => f.id);
        setAvgSelectedFieldIds((prev) => {
            const merged = Array.from(new Set([...prev, ...visibleIds]));
            if (!hasCustomNewFieldName) {
                const nextFields = savedFields.filter((f) => merged.includes(f.id));
                if (nextFields.length >= 2) {
                    setTargetNewFieldName(suggestAveragedFieldName(nextFields, locCode));
                }
            }
            return merged;
        });
    };

    const handleApplyPulledAnalysisForNewField = () => {
        if (!pullSourceField) return;
        const extracted = extractSoilValues(pullSourceField);
        const currentTrimmed = (data.fieldName || '').trim();
        const currentMatchesExisting = savedFields.some(
            (f) => f.fieldName.trim().toLowerCase() === currentTrimmed.toLowerCase()
        );
        const desiredName = targetNewFieldName.trim() || (!currentMatchesExisting ? currentTrimmed : '');

        setSelectedFieldId('');
        onDataChange({
            fieldName: desiredName,
            ...extracted,
            soilType: isValidSoilTypeId(extracted.soilType) ? extracted.soilType : undefined,
        });
        setImportToolMode('closed');
        showFeedback(
            'loaded',
            locCode === 'uk'
                ? `Аналіз ґрунту підтягнуто з «${pullSourceField.fieldName}» для нового поля${desiredName ? ` «${desiredName}»` : ''}`
                : locCode === 'es'
                  ? `Análisis copiado de "${pullSourceField.fieldName}" para un nuevo campo${desiredName ? ` "${desiredName}"` : ''}`
                  : `Soil analysis pulled from "${pullSourceField.fieldName}" for new field${desiredName ? ` "${desiredName}"` : ''}`
        );
    };

    const handleApplyAveragedAnalysis = () => {
        if (avgSelectedFields.length < 2) return;
        const desiredName =
            targetNewFieldName.trim() || suggestAveragedFieldName(avgSelectedFields, locCode);
        const { values } = avgPreview;

        setSelectedFieldId('');
        onDataChange({
            fieldName: desiredName,
            ...values,
            soilType: isValidSoilTypeId(values.soilType) ? values.soilType : undefined,
        });
        setImportToolMode('closed');
        showFeedback(
            'loaded',
            locCode === 'uk'
                ? `Розраховано середній аналіз з ${avgSelectedFields.length} полів${desiredName ? ` → «${desiredName}»` : ''}`
                : locCode === 'es'
                  ? `Promedio calculado de ${avgSelectedFields.length} campos${desiredName ? ` → "${desiredName}"` : ''}`
                  : `Averaged soil analysis calculated from ${avgSelectedFields.length} fields${desiredName ? ` → "${desiredName}"` : ''}`
        );
    };

    const parseSoilNumber = (raw: string | undefined): number | null => {
        if (raw === undefined || raw === null) return null;
        const normalized = String(raw).trim().replace(',', '.');
        if (!normalized) return null;
        const num = Number(normalized);
        return Number.isFinite(num) ? num : null;
    };

    const handleSubmit = (e: React.FormEvent) => {
        e.preventDefault();

        const requiredFields: { key: NumericSoilKey; label: string }[] = [
            { key: 'nitrogenAnalysis', label: t('nitrogenAnalysisLabel', lang) },
            { key: 'phosphorus', label: t('phosphorusLabel', lang) },
            { key: 'potassium', label: t('potassiumLabel', lang) },
            { key: 'calcium', label: t('calciumLabel', lang) },
            { key: 'magnesium', label: t('magnesiumLabel', lang) },
            { key: 'ph', label: t('phLabel', lang) },
            { key: 'cec', label: t('cecLabel', lang) },
        ];

        const normalizedPatch: Partial<FormData> = {};

        for (const field of requiredFields) {
            const raw = currentSoilValues[field.key];
            const num = parseSoilNumber(raw);
            if (num === null || num < 0) {
                showFeedback('error', t('soilValidationRequiredError', lang, { field: field.label }));
                document.getElementById(field.key)?.focus();
                return;
            }
            if (field.key === 'ph' && (num < 0 || num > 14)) {
                showFeedback('error', t('soilValidationPhRangeError', lang));
                document.getElementById('ph')?.focus();
                return;
            }
            const dotVal = raw.trim().replace(',', '.');
            if (dotVal !== raw) {
                normalizedPatch[field.key] = dotVal;
            }
        }

        const baseSatFields: { key: NumericSoilKey; label: string }[] = [
            { key: 'baseSatK', label: t('baseSatKLabel', lang) },
            { key: 'baseSatCa', label: t('baseSatCaLabel', lang) },
            { key: 'baseSatMg', label: t('baseSatMgLabel', lang) },
        ];

        for (const field of baseSatFields) {
            const raw = currentSoilValues[field.key].trim();
            if (!raw) continue;
            const num = parseSoilNumber(raw);
            if (num === null || num < 0 || num > 100) {
                showFeedback('error', t('soilValidationBaseSatRangeError', lang, { field: field.label }));
                document.getElementById(`opt-${field.key}`)?.focus();
                return;
            }
            const dotVal = raw.replace(',', '.');
            if (dotVal !== currentSoilValues[field.key]) {
                normalizedPatch[field.key] = dotVal;
            }
        }

        const microFields: { key: NumericSoilKey; label: string }[] = [
            { key: 'sulfur', label: t('sulfurLabel', lang) },
            { key: 'boron', label: t('boronLabel', lang) },
            { key: 'zinc', label: t('zincLabel', lang) },
            { key: 'manganese', label: t('manganeseLabel', lang) },
            { key: 'copper', label: t('copperLabel', lang) },
            { key: 'iron', label: t('ironLabel', lang) },
            { key: 'molybdenum', label: t('molybdenumLabel', lang) },
        ];

        for (const field of microFields) {
            const raw = currentSoilValues[field.key].trim();
            if (!raw) continue;
            const num = parseSoilNumber(raw);
            if (num === null || num < 0) {
                showFeedback('error', t('soilValidationOptionalNegativeError', lang, { field: field.label }));
                document.getElementById(`opt-${field.key}`)?.focus();
                return;
            }
            const dotVal = raw.replace(',', '.');
            if (dotVal !== currentSoilValues[field.key]) {
                normalizedPatch[field.key] = dotVal;
            }
        }

        const rawSom = currentSoilValues.organicMatter.trim();
        if (rawSom) {
            const numSom = parseSoilNumber(rawSom);
            if (numSom === null || numSom < 0 || numSom > 100) {
                showFeedback(
                    'error',
                    lang === 'uk'
                        ? 'Вміст органічної речовини має бути від 0 до 100%'
                        : lang === 'es'
                          ? 'La materia orgánica debe estar entre 0 y 100%'
                          : 'Organic matter content must be between 0 and 100%'
                );
                document.getElementById('organicMatter')?.focus();
                return;
            }
            const dotSom = rawSom.replace(',', '.');
            if (dotSom !== currentSoilValues.organicMatter) {
                normalizedPatch.organicMatter = dotSom;
            }
        }

        if (Object.keys(normalizedPatch).length > 0) {
            onDataChange(normalizedPatch);
        }

        const trimmedFieldName = (data.fieldName || '').trim();
        if (trimmedFieldName && onSaveFieldSoilAnalysis) {
            const mergedSoil: SoilValues = {
                ...currentSoilValues,
                ...extractSoilValues({ ...currentSoilValues, ...normalizedPatch }),
            };
            const savedRecord = onSaveFieldSoilAnalysis({
                id: matchedFieldByName?.id || selectedFieldId || undefined,
                fieldName: trimmedFieldName,
                ...mergedSoil,
                soilType: isValidSoilTypeId(mergedSoil.soilType) ? mergedSoil.soilType : undefined,
            });
            setSavedFields(loadFarmSoilAnalyses(farmId));
            if (savedRecord && savedRecord.id) {
                setSelectedFieldId(savedRecord.id);
            }
        }

        onNext();
    };

    const handleSaveData = () => {
        try {
            const snapshot: SavedSoilSnapshot = {
                ...currentSoilValues,
                savedAt: new Date().toISOString(),
            };
            localStorage.setItem(storageKey, JSON.stringify(snapshot));
            setSavedSnapshot(snapshot);
            setJustSaved(true);
            if (justSavedTimerRef.current) window.clearTimeout(justSavedTimerRef.current);
            justSavedTimerRef.current = window.setTimeout(() => {
                setJustSaved(false);
            }, 3500);
            showFeedback('saved', t('dataSavedSuccess', lang));
        } catch (error) {
            console.error('Failed to save soil analysis data to localStorage', error);
            showFeedback('error', t('dataSaveError', lang));
        }
    };

    const handleLoadData = () => {
        try {
            const loaded = readSavedSnapshot(storageKey);
            if (loaded) {
                const extracted = extractSoilValues(loaded);
                onDataChange({
                    ...extracted,
                    soilType: isValidSoilTypeId(extracted.soilType) ? extracted.soilType : undefined,
                });
                setSavedSnapshot(loaded);
                showFeedback('loaded', t('dataLoadedSuccess', lang));
            } else {
                const raw = localStorage.getItem(storageKey);
                if (raw) {
                    localStorage.removeItem(storageKey);
                    setSavedSnapshot(null);
                    showFeedback('error', t('dataLoadInvalid', lang));
                } else {
                    showFeedback('error', t('dataNotFound', lang));
                }
            }
        } catch (error) {
            console.error('Failed to load saved soil analysis data from localStorage', error);
            localStorage.removeItem(storageKey);
            setSavedSnapshot(null);
            showFeedback('error', t('dataLoadError', lang));
        }
    };

    const handleCopyData = async () => {
        const optionalLines: string[] = [];
        if (currentSoilValues.baseSatK) optionalLines.push(`• ${t('baseSatKLabel', lang)}: ${currentSoilValues.baseSatK}%`);
        if (currentSoilValues.baseSatCa) optionalLines.push(`• ${t('baseSatCaLabel', lang)}: ${currentSoilValues.baseSatCa}%`);
        if (currentSoilValues.baseSatMg) optionalLines.push(`• ${t('baseSatMgLabel', lang)}: ${currentSoilValues.baseSatMg}%`);
        if (currentSoilValues.sulfur) optionalLines.push(`• ${t('sulfurLabel', lang)}: ${currentSoilValues.sulfur} mg/kg`);
        if (currentSoilValues.boron) optionalLines.push(`• ${t('boronLabel', lang)}: ${currentSoilValues.boron} mg/kg`);
        if (currentSoilValues.zinc) optionalLines.push(`• ${t('zincLabel', lang)}: ${currentSoilValues.zinc} mg/kg`);
        if (currentSoilValues.manganese) optionalLines.push(`• ${t('manganeseLabel', lang)}: ${currentSoilValues.manganese} mg/kg`);
        if (currentSoilValues.copper) optionalLines.push(`• ${t('copperLabel', lang)}: ${currentSoilValues.copper} mg/kg`);
        if (currentSoilValues.iron) optionalLines.push(`• ${t('ironLabel', lang)}: ${currentSoilValues.iron} mg/kg`);
        if (currentSoilValues.molybdenum) optionalLines.push(`• ${t('molybdenumLabel', lang)}: ${currentSoilValues.molybdenum} mg/kg`);

        const summaryLines = [
            `${t('soilAnalysis', lang)}:`,
            `• ${t('nitrogenAnalysisLabel', lang)}: ${currentSoilValues.nitrogenAnalysis} mg/kg`,
            `• ${t('phosphorusLabel', lang)}: ${currentSoilValues.phosphorus} mg/kg`,
            `• ${t('potassiumLabel', lang)}: ${currentSoilValues.potassium} mg/kg`,
            `• ${t('calciumLabel', lang)}: ${currentSoilValues.calcium} mg/kg`,
            `• ${t('magnesiumLabel', lang)}: ${currentSoilValues.magnesium} mg/kg`,
            `• ${t('phLabel', lang)}: ${currentSoilValues.ph}`,
            `• ${t('cecLabel', lang)}: ${currentSoilValues.cec} mg-eq/100g`,
            ...optionalLines,
        ].join('\n');

        try {
            if (navigator.clipboard && navigator.clipboard.writeText) {
                await navigator.clipboard.writeText(summaryLines);
            } else {
                const textarea = document.createElement('textarea');
                textarea.value = summaryLines;
                textarea.setAttribute('readonly', '');
                textarea.className = 'fixed -left-[9999px]';
                document.body.appendChild(textarea);
                textarea.select();
                document.execCommand('copy');
                document.body.removeChild(textarea);
            }
            showFeedback('copied', t('dataCopiedSuccess', lang));
        } catch (error) {
            console.error('Failed to copy soil analysis data', error);
            showFeedback('error', t('dataCopyError', lang));
        }
    };

    const handleResetDefaults = () => {
        onDataChange({
            ...DEFAULT_SOIL_VALUES,
            soilType: DEFAULT_SOIL_VALUES.soilType as SoilTypeId,
        });
        showFeedback('reset', t('dataResetSuccess', lang));
    };

    const handleClearSaved = () => {
        try {
            localStorage.removeItem(storageKey);
            setSavedSnapshot(null);
            setJustSaved(false);
            showFeedback('cleared', t('dataClearedSuccess', lang));
        } catch (error) {
            console.error('Failed to clear saved soil analysis data', error);
            showFeedback('error', t('dataSaveError', lang));
        }
    };

    const cecTooltip = t('cecTooltip', lang);
    const formattedSavedTime = formatSavedTime(savedSnapshot?.savedAt, lang);

    const dataActions: DropdownAction[] = [
        {
            label: t('saveDataAction', lang),
            description: isCurrentMatchingSaved
                ? t('saveDataDescCurrent', lang)
                : hasSavedData
                    ? t('saveDataDescOverwrite', lang)
                    : t('saveDataDescNew', lang),
            badge: isCurrentMatchingSaved ? t('savedBadge', lang) : undefined,
            badgeVariant: 'emerald',
            onClick: handleSaveData,
            iconType: isCurrentMatchingSaved || justSaved ? 'check' : 'save',
            variant: isCurrentMatchingSaved ? 'success' : 'default',
        },
        {
            label: t('loadDataAction', lang),
            description: savedSnapshot
                ? `N ${savedSnapshot.nitrogenAnalysis} · P ${savedSnapshot.phosphorus} · K ${savedSnapshot.potassium} · pH ${savedSnapshot.ph}`
                : t('loadDataDescEmpty', lang),
            onClick: handleLoadData,
            iconType: 'upload',
            disabled: !hasSavedData,
        },
        {
            label: t('copyDataAction', lang),
            description: t('copyDataDesc', lang),
            onClick: handleCopyData,
            iconType: 'copy',
        },
        {
            label: t('resetDataAction', lang),
            description: t('resetDataDesc', lang),
            onClick: handleResetDefaults,
            iconType: 'reset',
            disabled: isCurrentDefault,
            dividerBefore: true,
        },
        ...(hasSavedData
            ? [
                  {
                      label: t('clearSavedDataAction', lang),
                      description: t('clearSavedDataDesc', lang),
                      onClick: handleClearSaved,
                      iconType: 'trash' as const,
                      variant: 'danger' as const,
                  },
              ]
            : []),
    ];

    const dropdownHeader = savedSnapshot ? (
        <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-300">
                    {t('savedStatusHeader', lang)}
                </span>
                {formattedSavedTime && (
                    <span className="text-[11px] text-slate-500 dark:text-slate-400 font-medium tabular-nums">
                        {t('savedAtTime', lang, { time: formattedSavedTime })}
                    </span>
                )}
            </div>
            <div className="grid grid-cols-4 gap-1.5 text-[11px] text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg px-2.5 py-2 tabular-nums">
                <div><span className="text-slate-400">N:</span> <span className="font-semibold">{savedSnapshot.nitrogenAnalysis}</span></div>
                <div><span className="text-slate-400">P:</span> <span className="font-semibold">{savedSnapshot.phosphorus}</span></div>
                <div><span className="text-slate-400">K:</span> <span className="font-semibold">{savedSnapshot.potassium}</span></div>
                <div><span className="text-slate-400">pH:</span> <span className="font-semibold">{savedSnapshot.ph}</span></div>
                <div><span className="text-slate-400">Ca:</span> <span className="font-semibold">{savedSnapshot.calcium}</span></div>
                <div><span className="text-slate-400">Mg:</span> <span className="font-semibold">{savedSnapshot.magnesium}</span></div>
                <div className="col-span-2">
                    <span className="text-slate-400">{lang === 'uk' ? 'ЄКО' : lang === 'es' ? 'CIC' : 'CEC'}:</span>{' '}
                    <span className="font-semibold">{savedSnapshot.cec}</span>
                </div>
            </div>
            <p className={`text-xs font-medium flex items-center gap-1.5 ${isCurrentMatchingSaved ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-700 dark:text-amber-400'}`}>
                {isCurrentMatchingSaved ? (
                    <>
                        <svg xmlns="http://www.w3.org/2000/svg" className="h-3.5 w-3.5 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                            <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                        </svg>
                        <span>{t('matchesSavedStatus', lang)}</span>
                    </>
                ) : (
                    <span>{t('differsFromSavedStatus', lang)}</span>
                )}
            </p>
        </div>
    ) : (
        <div className="space-y-1">
            <div className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                {t('noSavedStatusHeader', lang)}
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 leading-snug">{t('noSavedStatusHint', lang)}</p>
        </div>
    );

    const statusBadge = justSaved ? (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 text-xs font-semibold rounded bg-emerald-600 text-white">
            ✓ {t('savedBadge', lang)}
        </span>
    ) : isCurrentMatchingSaved ? (
        <span className="inline-flex items-center px-2 py-0.5 text-xs font-semibold rounded bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800/70">
            {t('savedBadge', lang)}
        </span>
    ) : hasSavedData ? (
        <span className="inline-flex items-center px-2 py-0.5 text-xs font-medium rounded bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800/70">
            {t('templateBadge', lang)}
        </span>
    ) : null;

    const buttonStyleClass = justSaved
        ? 'w-full sm:w-auto inline-flex justify-center items-center gap-2 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 font-semibold py-2.5 px-4 rounded-lg hover:bg-emerald-100 dark:hover:bg-emerald-900/60 transition-colors border border-emerald-500'
        : isCurrentMatchingSaved
            ? 'w-full sm:w-auto inline-flex justify-center items-center gap-2 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 font-semibold py-2.5 px-4 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800/70 transition-colors border border-emerald-400'
            : 'w-full sm:w-auto inline-flex justify-center items-center gap-2 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 font-semibold py-2.5 px-4 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800/70 transition-colors border border-slate-300 dark:border-slate-700';

    const uiText = {
        savedFieldLabel:
            lang === 'uk'
                ? 'Обрати збережене поле з БД'
                : lang === 'es'
                  ? 'Seleccionar campo guardado (BD)'
                  : 'Select saved field from DB',
        newFieldOption:
            lang === 'uk'
                ? '— Нове поле (ввести вручну) —'
                : lang === 'es'
                  ? '— Nuevo campo (ingresar manualmente) —'
                  : '— New field (enter manually) —',
        fieldNamePlaceholder:
            lang === 'uk'
                ? 'Наприклад: Поле №1 (Північне)'
                : lang === 'es'
                  ? 'Ej.: Campo #1 (Norte)'
                  : 'e.g. Field #1 (North)',
        autoSaveHintEmpty:
            lang === 'uk'
                ? 'Вкажіть назву поля — при переході до Кроку 2 аналіз ґрунту автоматично збережеться в БД.'
                : lang === 'es'
                  ? 'Indique el nombre del campo: al pasar al Paso 2, el análisis se guardará automáticamente en la BD.'
                  : 'Enter a field name — soil analysis will automatically be saved to the DB when moving to Step 2.',
        autoSaveHintNew:
            lang === 'uk'
                ? 'Нове поле: дані аналізу збережуться в БД при натисканні «Далі».'
                : lang === 'es'
                  ? 'Nuevo campo: los datos se guardarán en la BD al pulsar «Siguiente».'
                  : 'New field: soil analysis will be saved to the DB when clicking Next.',
        autoSaveHintUpdate:
            lang === 'uk'
                ? 'Поле вже є в БД: дані оновляться при натисканні «Далі».'
                : lang === 'es'
                  ? 'El campo ya existe en la BD: los datos se actualizarán al pulsar «Siguiente».'
                  : 'Field exists in DB: soil analysis will be updated when clicking Next.',
        noSavedFieldsYet:
            lang === 'uk'
                ? 'Збережених полів ще немає — перше поле зʼявиться тут після переходу в Крок 2.'
                : lang === 'es'
                  ? 'Aún no hay campos guardados: aparecerán aquí tras pasar al Paso 2.'
                  : 'No saved fields yet — your first field will appear here after moving to Step 2.',
        deleteFieldBtn: lang === 'uk' ? 'Видалити поле з БД' : lang === 'es' ? 'Eliminar campo' : 'Delete saved field',
        confirmDeleteQ: lang === 'uk' ? 'Видалити?' : lang === 'es' ? '¿Eliminar?' : 'Delete?',
        yes: lang === 'uk' ? 'Так' : lang === 'es' ? 'Sí' : 'Yes',
        no: lang === 'uk' ? 'Ні' : lang === 'es' ? 'No' : 'No',
    };

    return (
        <form onSubmit={handleSubmit} noValidate className="space-y-8">
            <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100 border-b border-slate-200 dark:border-slate-800 pb-4">{t('step1Title', lang)}</h2>

            {/* Field selector from DB + Field Name input */}
            <div className="bg-slate-50/90 dark:bg-slate-800/45 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-5 space-y-4">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-start">
                    {/* Saved field dropdown */}
                    <div className="space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                            <label htmlFor="savedFieldSelector" className="block text-sm font-medium text-slate-700 dark:text-slate-200">
                                {uiText.savedFieldLabel}
                            </label>
                            {savedFields.length > 0 && (
                                <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 tabular-nums">
                                    {savedFields.length}
                                </span>
                            )}
                        </div>
                        <div className="flex items-center gap-2">
                            <div className="relative flex-1">
                                <select
                                    id="savedFieldSelector"
                                    value={selectedFieldId}
                                    onChange={handleSelectSavedField}
                                    className="w-full appearance-none pl-3.5 pr-9 py-2.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-sm font-medium text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 transition-colors cursor-pointer"
                                >
                                    <option value="">{uiText.newFieldOption}</option>
                                    {savedFields.map((field) => (
                                        <option key={field.id} value={field.id}>
                                            {field.fieldName} (N:{field.nitrogenAnalysis} · P:{field.phosphorus} · K:{field.potassium} · pH:{field.ph})
                                        </option>
                                    ))}
                                </select>
                                <div className="pointer-events-none absolute inset-y-0 right-0 flex items-center pr-3 text-slate-400">
                                    <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                        <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
                                    </svg>
                                </div>
                            </div>
                            {activeSelectedField && onDeleteFieldSoilAnalysis && (
                                confirmDeleteFieldId === activeSelectedField.id ? (
                                    <div className="flex items-center gap-1 shrink-0 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/70 rounded-lg px-2 py-1.5">
                                        <span className="text-xs font-medium text-rose-700 dark:text-rose-400 mr-1">{uiText.confirmDeleteQ}</span>
                                        <button
                                            type="button"
                                            onClick={handleConfirmDeleteSavedField}
                                            className="px-2 py-0.5 text-xs font-semibold bg-rose-600 text-white rounded hover:bg-rose-700 transition-colors"
                                        >
                                            {uiText.yes}
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => setConfirmDeleteFieldId(null)}
                                            className="px-2 py-0.5 text-xs font-semibold bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-800 rounded hover:bg-slate-50 dark:hover:bg-slate-800/70 transition-colors"
                                        >
                                            {uiText.no}
                                        </button>
                                    </div>
                                ) : (
                                    <button
                                        type="button"
                                        onClick={() => setConfirmDeleteFieldId(activeSelectedField.id)}
                                        title={uiText.deleteFieldBtn}
                                        aria-label={uiText.deleteFieldBtn}
                                        className="p-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-500 dark:text-slate-400 hover:text-rose-600 dark:hover:text-rose-300 hover:border-rose-300 dark:hover:border-rose-700/80 hover:bg-rose-50 dark:hover:bg-rose-950/60 transition-colors shrink-0"
                                    >
                                        <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                            <path strokeLinecap="round" strokeLinejoin="round" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                                        </svg>
                                    </button>
                                )
                            )}
                        </div>
                        {savedFields.length === 0 && (
                            <p className="text-xs text-slate-500 dark:text-slate-400 leading-snug">{uiText.noSavedFieldsYet}</p>
                        )}
                    </div>

                    {/* Field Name text input */}
                    <div className="space-y-1.5">
                        <label htmlFor="fieldName" className="block text-sm font-medium text-slate-700 dark:text-slate-200">
                            {t('fieldNameLabel', lang)}
                        </label>
                        <input
                            id="fieldName"
                            name="fieldName"
                            type="text"
                            value={data.fieldName || ''}
                            onChange={handleChange}
                            placeholder={uiText.fieldNamePlaceholder}
                            maxLength={120}
                            className="w-full px-3.5 py-2.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-sm font-medium text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 transition-colors"
                        />
                        <p className={`text-xs leading-snug ${
                            !(data.fieldName || '').trim()
                                ? 'text-slate-500 dark:text-slate-400'
                                : matchedFieldByName
                                  ? 'text-emerald-700 dark:text-emerald-400 font-medium'
                                  : 'text-sky-700 dark:text-sky-400 font-medium'
                        }`}>
                            {!(data.fieldName || '').trim()
                                ? uiText.autoSaveHintEmpty
                                : matchedFieldByName
                                  ? uiText.autoSaveHintUpdate
                                  : uiText.autoSaveHintNew}
                        </p>
                    </div>
                </div>

                {/* Pull soil analysis for new field OR compute average from multiple fields */}
                {savedFields.length > 0 && (
                    <div className="pt-3.5 border-t border-slate-200/80 dark:border-slate-700/70 space-y-3.5">
                        <div className="flex flex-wrap items-center gap-2">
                            <button
                                type="button"
                                onClick={() => openImportTool('pull_single')}
                                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                                    importToolMode === 'pull_single'
                                        ? 'bg-emerald-600 text-white border-emerald-600 shadow-sm'
                                        : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-300 dark:border-slate-700 hover:border-emerald-400 dark:hover:border-emerald-600 hover:text-emerald-700 dark:hover:text-emerald-300'
                                }`}
                            >
                                <svg xmlns="http://www.w3.org/2000/svg" className="h-3.5 w-3.5 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                    <path strokeLinecap="round" strokeLinejoin="round" d="M8 7v8a2 2 0 002 2h6M8 7V5a2 2 0 012-2h4.586a1 1 0 01.707.293l4.414 4.414a1 1 0 01.293.707V15a2 2 0 01-2 2h-2M8 7H6a2 2 0 00-2 2v10a2 2 0 002 2h8a2 2 0 002-2v-2" />
                                </svg>
                                <span>
                                    {locCode === 'uk'
                                        ? 'Витягнути аналіз для нового поля'
                                        : locCode === 'es'
                                          ? 'Copiar análisis para nuevo campo'
                                          : 'Pull analysis for new field'}
                                </span>
                            </button>

                            {savedFields.length >= 2 && (
                                <button
                                    type="button"
                                    onClick={() => openImportTool('average')}
                                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                                        importToolMode === 'average'
                                            ? 'bg-emerald-600 text-white border-emerald-600 shadow-sm'
                                            : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-300 dark:border-slate-700 hover:border-emerald-400 dark:hover:border-emerald-600 hover:text-emerald-700 dark:hover:text-emerald-300'
                                    }`}
                                >
                                    <svg xmlns="http://www.w3.org/2000/svg" className="h-3.5 w-3.5 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                        <path strokeLinecap="round" strokeLinejoin="round" d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z" />
                                    </svg>
                                    <span>
                                        {locCode === 'uk'
                                            ? 'Середнє значення з кількох полів'
                                            : locCode === 'es'
                                              ? 'Promedio de varios campos'
                                              : 'Average from multiple fields'}
                                    </span>
                                </button>
                            )}

                            {importToolMode !== 'closed' && (
                                <button
                                    type="button"
                                    onClick={() => setImportToolMode('closed')}
                                    className="ml-auto text-xs font-medium text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 px-2 py-1 rounded cursor-pointer"
                                >
                                    {locCode === 'uk' ? 'Згорнути' : locCode === 'es' ? 'Cerrar' : 'Close'}
                                </button>
                            )}
                        </div>

                        {importToolMode !== 'closed' && (
                            <div className="rounded-xl border border-emerald-200/90 dark:border-emerald-800/70 bg-white dark:bg-slate-900 p-4 space-y-3.5 shadow-sm">
                                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                                    <div>
                                        <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                                            {importToolMode === 'pull_single'
                                                ? locCode === 'uk'
                                                    ? 'Витягнути аналіз із Паспорта поля для нового поля'
                                                    : locCode === 'es'
                                                      ? 'Importar análisis desde Pasaporte para un nuevo campo'
                                                      : 'Pull Soil Analysis from Field Passport for a New Field'
                                                : locCode === 'uk'
                                                  ? 'Розрахунок середнього аналізу з кількох полів / проб'
                                                  : locCode === 'es'
                                                    ? 'Calcular análisis promedio de varios campos'
                                                    : 'Calculate Average Soil Analysis from Multiple Fields'}
                                        </h3>
                                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                                            {importToolMode === 'pull_single'
                                                ? locCode === 'uk'
                                                    ? 'Оберіть поле-джерело — показники аналізу скопіюються у форму, а вихідний запис у Паспорті поля залишиться без змін.'
                                                    : 'Select a source field — soil metrics will copy into the form without modifying the original passport.'
                                                : locCode === 'uk'
                                                  ? 'Позначте 2 або більше полів/проб — програма автоматично обчислить середнє арифметичне для всіх макро-, мезо- та мікроелементів.'
                                                  : 'Check 2 or more fields/samples — the app calculates the arithmetic mean across all macro-, meso-, and micronutrients.'}
                                        </p>
                                    </div>
                                    {importToolMode === 'average' && avgSelectedFieldIds.length > 0 && (
                                        <span className="inline-flex items-center px-2.5 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 text-xs font-bold text-emerald-800 dark:text-emerald-300 tabular-nums shrink-0 self-start">
                                            {locCode === 'uk'
                                                ? `Обрано: ${avgSelectedFieldIds.length}`
                                                : locCode === 'es'
                                                  ? `Seleccionados: ${avgSelectedFieldIds.length}`
                                                  : `Selected: ${avgSelectedFieldIds.length}`}
                                        </span>
                                    )}
                                </div>

                                {/* Search & bulk helpers */}
                                <div className="flex flex-wrap items-center gap-2">
                                    <div className="relative flex-1 min-w-[200px]">
                                        <input
                                            type="text"
                                            value={importSearch}
                                            onChange={(e) => setImportSearch(e.target.value)}
                                            placeholder={
                                                locCode === 'uk'
                                                    ? 'Пошук поля або проби (напр. 1 гонка, Аврамиха)...'
                                                    : locCode === 'es'
                                                      ? 'Buscar campo o muestra...'
                                                      : 'Search field or sample...'
                                            }
                                            className="w-full pl-3 pr-8 py-2 text-xs bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500"
                                        />
                                        {importSearch && (
                                            <button
                                                type="button"
                                                onClick={() => setImportSearch('')}
                                                className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 text-xs px-1"
                                                aria-label="Clear"
                                            >
                                                ✕
                                            </button>
                                        )}
                                    </div>
                                    {importToolMode === 'average' && (
                                        <>
                                            <button
                                                type="button"
                                                onClick={handleSelectAllFilteredForAvg}
                                                disabled={filteredImportFields.length === 0}
                                                className="px-2.5 py-2 text-xs font-semibold rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 text-slate-700 dark:text-slate-200 hover:bg-emerald-50 dark:hover:bg-emerald-950/50 hover:border-emerald-300 dark:hover:border-emerald-700 disabled:opacity-40 transition-colors cursor-pointer"
                                            >
                                                {locCode === 'uk'
                                                    ? `Обрати знайдені (${filteredImportFields.length})`
                                                    : locCode === 'es'
                                                      ? `Seleccionar (${filteredImportFields.length})`
                                                      : `Select shown (${filteredImportFields.length})`}
                                            </button>
                                            {avgSelectedFieldIds.length > 0 && (
                                                <button
                                                    type="button"
                                                    onClick={() => {
                                                        setAvgSelectedFieldIds([]);
                                                        if (!hasCustomNewFieldName) setTargetNewFieldName('');
                                                    }}
                                                    className="px-2.5 py-2 text-xs font-semibold rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-500 dark:text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:border-rose-300 dark:hover:border-rose-800 transition-colors cursor-pointer"
                                                >
                                                    {locCode === 'uk' ? 'Очистити' : locCode === 'es' ? 'Limpiar' : 'Clear'}
                                                </button>
                                            )}
                                        </>
                                    )}
                                </div>

                                {/* Saved fields list */}
                                <div className="max-h-60 overflow-y-auto rounded-lg border border-slate-200 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800/80">
                                    {filteredImportFields.length === 0 ? (
                                        <div className="px-4 py-6 text-center text-xs text-slate-500 dark:text-slate-400">
                                            {locCode === 'uk'
                                                ? 'Полів за вашим запитом не знайдено.'
                                                : locCode === 'es'
                                                  ? 'No se encontraron campos.'
                                                  : 'No matching fields found.'}
                                        </div>
                                    ) : (
                                        filteredImportFields.map((field) => {
                                            const isSelected =
                                                importToolMode === 'pull_single'
                                                    ? pullSourceFieldId === field.id
                                                    : avgSelectedFieldIds.includes(field.id);
                                            return (
                                                <label
                                                    key={field.id}
                                                    className={`flex items-start gap-3 px-3.5 py-2.5 cursor-pointer transition-colors ${
                                                        isSelected
                                                            ? 'bg-emerald-50/75 dark:bg-emerald-950/45'
                                                            : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                                                    }`}
                                                >
                                                    <input
                                                        type={importToolMode === 'pull_single' ? 'radio' : 'checkbox'}
                                                        name="step1-import-field"
                                                        checked={isSelected}
                                                        onChange={() => {
                                                            if (importToolMode === 'pull_single') {
                                                                setPullSourceFieldId(field.id);
                                                            } else {
                                                                toggleAvgFieldId(field.id);
                                                            }
                                                        }}
                                                        className="mt-0.5 h-4 w-4 accent-emerald-600 cursor-pointer shrink-0"
                                                    />
                                                    <div className="min-w-0 flex-1">
                                                        <div className="text-xs sm:text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                                                            {field.fieldName}
                                                        </div>
                                                        <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 tabular-nums mt-0.5 flex flex-wrap gap-x-2.5 gap-y-0.5">
                                                            <span>pH {field.ph || '—'}</span>
                                                            <span>ЄКО {field.cec || '—'}</span>
                                                            {field.organicMatter && <span>SOM {field.organicMatter}%</span>}
                                                            <span>N {field.nitrogenAnalysis || '—'}</span>
                                                            <span>P {field.phosphorus || '—'}</span>
                                                            <span>K {field.potassium || '—'}</span>
                                                            <span>Ca {field.calcium || '—'}</span>
                                                            <span>Mg {field.magnesium || '—'}</span>
                                                        </div>
                                                    </div>
                                                </label>
                                            );
                                        })
                                    )}
                                </div>

                                {/* Live Average Preview when 2+ fields selected */}
                                {importToolMode === 'average' && avgSelectedFields.length >= 2 && (
                                    <div className="rounded-lg border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50/60 dark:bg-emerald-950/40 p-3 space-y-2">
                                        <div className="flex flex-wrap items-center justify-between gap-2">
                                            <span className="text-[11px] font-bold uppercase tracking-wide text-emerald-800 dark:text-emerald-300">
                                                {locCode === 'uk'
                                                    ? `Попередній перегляд середнього (${avgSelectedFields.length} полів)`
                                                    : locCode === 'es'
                                                      ? `Vista previa del promedio (${avgSelectedFields.length} campos)`
                                                      : `Calculated Average Preview (${avgSelectedFields.length} fields)`}
                                            </span>
                                            {(avgPreview.microCount > 0 || avgPreview.baseSatCount > 0) && (
                                                <span className="text-[11px] text-emerald-700 dark:text-emerald-400">
                                                    {locCode === 'uk'
                                                        ? `+ усереднено мікроелементів: ${avgPreview.microCount}, насичення: ${avgPreview.baseSatCount}`
                                                        : `+ averaged micros: ${avgPreview.microCount}, base sat: ${avgPreview.baseSatCount}`}
                                                </span>
                                            )}
                                        </div>
                                        <div className="grid grid-cols-4 sm:grid-cols-8 gap-2 text-center font-mono tabular-nums">
                                            {[
                                                { label: 'pH', val: avgPreview.values.ph },
                                                { label: locCode === 'uk' ? 'ЄКО' : 'CEC', val: avgPreview.values.cec },
                                                { label: 'SOM%', val: avgPreview.values.organicMatter || '—' },
                                                { label: 'N', val: avgPreview.values.nitrogenAnalysis },
                                                { label: 'P₂O₅', val: avgPreview.values.phosphorus },
                                                { label: 'K₂O', val: avgPreview.values.potassium },
                                                { label: 'CaO', val: avgPreview.values.calcium },
                                                { label: 'MgO', val: avgPreview.values.magnesium },
                                            ].map((metric) => (
                                                <div
                                                    key={metric.label}
                                                    className="rounded-md bg-white/90 dark:bg-slate-900/80 border border-emerald-200/70 dark:border-emerald-800/60 px-1.5 py-1.5"
                                                >
                                                    <div className="text-[10px] font-sans font-semibold text-slate-500 dark:text-slate-400">
                                                        {metric.label}
                                                    </div>
                                                    <div className="text-xs font-bold text-slate-900 dark:text-slate-100 mt-0.5">
                                                        {metric.val || '—'}
                                                    </div>
                                                </div>
                                            ))}
                                        </div>
                                    </div>
                                )}

                                {/* New Field Name + Apply Action */}
                                <div className="flex flex-col sm:flex-row sm:items-end gap-3 pt-1">
                                    <div className="flex-1 space-y-1">
                                        <label
                                            htmlFor="step1-new-field-target-name"
                                            className="block text-xs font-semibold text-slate-700 dark:text-slate-200"
                                        >
                                            {locCode === 'uk'
                                                ? 'Назва нового поля (можна змінити)'
                                                : locCode === 'es'
                                                  ? 'Nombre del nuevo campo (editable)'
                                                  : 'New field name (editable)'}
                                        </label>
                                        <input
                                            id="step1-new-field-target-name"
                                            type="text"
                                            value={targetNewFieldName}
                                            onChange={(e) => {
                                                setTargetNewFieldName(e.target.value);
                                                setHasCustomNewFieldName(true);
                                            }}
                                            placeholder={
                                                importToolMode === 'pull_single'
                                                    ? locCode === 'uk'
                                                        ? 'Напр.: Аврамиха (капуста 2027)'
                                                        : 'e.g. North Field 2027'
                                                    : locCode === 'uk'
                                                      ? 'Напр.: 1 гонка (середнє)'
                                                      : 'e.g. Field 1 (average)'
                                            }
                                            maxLength={120}
                                            className="w-full px-3 py-2 text-xs sm:text-sm bg-slate-50 dark:bg-slate-800/70 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500"
                                        />
                                    </div>

                                    {importToolMode === 'pull_single' ? (
                                        <button
                                            type="button"
                                            onClick={handleApplyPulledAnalysisForNewField}
                                            disabled={!pullSourceField}
                                            className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-45 disabled:cursor-not-allowed text-white text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                                        >
                                            {locCode === 'uk'
                                                ? 'Підтягнути аналіз у нове поле'
                                                : locCode === 'es'
                                                  ? 'Aplicar al nuevo campo'
                                                  : 'Pull into new field'}
                                        </button>
                                    ) : (
                                        <button
                                            type="button"
                                            onClick={handleApplyAveragedAnalysis}
                                            disabled={avgSelectedFields.length < 2}
                                            className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-45 disabled:cursor-not-allowed text-white text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                                        >
                                            {avgSelectedFields.length < 2
                                                ? locCode === 'uk'
                                                    ? 'Оберіть щонайменше 2 поля'
                                                    : locCode === 'es'
                                                      ? 'Seleccione al menos 2 campos'
                                                      : 'Select at least 2 fields'
                                                : locCode === 'uk'
                                                  ? `Застосувати середнє (${avgSelectedFields.length})`
                                                  : locCode === 'es'
                                                    ? `Aplicar promedio (${avgSelectedFields.length})`
                                                    : `Apply average (${avgSelectedFields.length})`}
                                        </button>
                                    )}
                                </div>
                            </div>
                        )}
                    </div>
                )}
            </div>

            {/* Soil Type & Organic Matter (SOM) for N mineralization */}
            {(() => {
                const loc: 'uk' | 'en' | 'es' = lang === 'uk' ? 'uk' : lang === 'es' ? 'es' : 'en';
                const selectedSoilDef = getSoilTypeDefinition(data.soilType);

                return (
                    <div className="bg-emerald-50/40 dark:bg-emerald-950/40 border border-emerald-200/80 dark:border-emerald-800/70 rounded-xl p-4 sm:p-5 space-y-3.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="text-sm font-bold text-slate-900 dark:text-slate-100">
                                {loc === 'uk'
                                    ? 'Тип ґрунту та органічна речовина (вплив на мінералізацію азоту)'
                                    : loc === 'es'
                                      ? 'Tipo de suelo y materia orgánica (mineralización de N)'
                                      : 'Soil Type & Organic Matter (Nitrogen Mineralization)'}
                            </div>
                            {selectedSoilDef && (
                                <span className="inline-flex items-center px-2 py-0.5 rounded-md border border-emerald-300 dark:border-emerald-700/80 bg-emerald-100/80 dark:bg-emerald-900/45 text-[11px] font-semibold text-emerald-900 dark:text-emerald-200 tabular-nums">
                                    K_soil = {selectedSoilDef.kSoil.toFixed(2)}
                                </span>
                            )}
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-start">
                            {/* Soil Type dropdown */}
                            <div className="space-y-1.5">
                                <label htmlFor="soilType" className="block text-sm font-medium text-slate-700 dark:text-slate-200">
                                    {loc === 'uk' ? 'Тип ґрунту' : loc === 'es' ? 'Tipo de suelo' : 'Soil type'}
                                </label>
                                <div className="relative">
                                    <select
                                        id="soilType"
                                        name="soilType"
                                        value={data.soilType || ''}
                                        onChange={handleChange}
                                        className="w-full appearance-none pl-3.5 pr-9 py-2.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-sm font-medium text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 transition-colors cursor-pointer"
                                    >
                                        <option value="">
                                            {loc === 'uk'
                                                ? '— Оберіть тип ґрунту —'
                                                : loc === 'es'
                                                  ? '— Seleccione tipo de suelo —'
                                                  : '— Select soil type —'}
                                        </option>
                                        {SOIL_TYPE_DEFINITIONS.map((st) => (
                                            <option key={st.id} value={st.id}>
                                                {st.label[loc]} (K_soil {st.kSoil.toFixed(2)})
                                            </option>
                                        ))}
                                    </select>
                                    <div className="pointer-events-none absolute inset-y-0 right-0 flex items-center pr-3 text-slate-400">
                                        <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                            <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
                                        </svg>
                                    </div>
                                </div>
                                {selectedSoilDef && (
                                    <p className="text-xs text-slate-600 dark:text-slate-300 leading-snug">
                                        {selectedSoilDef.description[loc]}
                                    </p>
                                )}
                            </div>

                            {/* Organic Matter (SOM) input */}
                            <div className="space-y-1.5">
                                <label htmlFor="organicMatter" className="block text-sm font-medium text-slate-700 dark:text-slate-200">
                                    {loc === 'uk'
                                        ? 'Вміст органічної речовини (SOM)'
                                        : loc === 'es'
                                          ? 'Materia orgánica del suelo (SOM)'
                                          : 'Soil Organic Matter (SOM)'}
                                </label>
                                <div className="relative flex items-center">
                                    <input
                                        id="organicMatter"
                                        name="organicMatter"
                                        type="number"
                                        step="any"
                                        min="0"
                                        max="100"
                                        value={data.organicMatter ?? ''}
                                        onChange={handleChange}
                                        placeholder="6.0"
                                        className="w-full pl-3.5 pr-16 py-2.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-sm font-semibold text-slate-900 dark:text-slate-100 tabular-nums placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 transition-colors"
                                    />
                                    <span className="pointer-events-none absolute right-3 text-xs font-semibold text-slate-500 dark:text-slate-400">
                                        % (SOM)
                                    </span>
                                </div>
                                <p className="text-xs text-slate-500 dark:text-slate-400 leading-snug">
                                    {loc === 'uk'
                                        ? `Вказуйте у % (наприклад, 6.8%).${selectedSoilDef ? ` Типово для цього ґрунту: ${selectedSoilDef.typicalOrganicMatterPct}.` : ''}`
                                        : loc === 'es'
                                          ? `Indique en % (p. ej., 6.8%).${selectedSoilDef ? ` Típico: ${selectedSoilDef.typicalOrganicMatterPct}.` : ''}`
                                          : `Enter in % (e.g., 6.8%).${selectedSoilDef ? ` Typical range: ${selectedSoilDef.typicalOrganicMatterPct}.` : ''}`}
                                </p>
                            </div>
                        </div>
                    </div>
                );
            })()}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <StyledFormField label={t('nitrogenAnalysisLabel', lang)} name="nitrogenAnalysis" value={data.nitrogenAnalysis} onChange={handleChange} unit="mg/kg" />
                <StyledFormField label={t('phosphorusLabel', lang)} name="phosphorus" value={data.phosphorus} onChange={handleChange} unit="mg/kg" />
                <StyledFormField label={t('potassiumLabel', lang)} name="potassium" value={data.potassium} onChange={handleChange} unit="mg/kg" />
                <StyledFormField label={t('calciumLabel', lang)} name="calcium" value={data.calcium} onChange={handleChange} unit="mg/kg" />
                <StyledFormField label={t('magnesiumLabel', lang)} name="magnesium" value={data.magnesium} onChange={handleChange} unit="mg/kg" />
                <StyledFormField label={t('phLabel', lang)} name="ph" value={data.ph} onChange={handleChange} unit="" step="any" max="14" />
                <StyledFormField 
                    label={t('cecLabel', lang)}
                    name="cec" 
                    value={data.cec} 
                    onChange={handleChange} 
                    unit="mg-eq/100g"
                    tooltipText={cecTooltip}
                />
            </div>

            <FormulaAdvisorSection
                data={data}
                onDataChange={onDataChange}
                lang={lang}
            />

            {feedback && (
                <div
                    role="status"
                    aria-live="polite"
                    className={`flex items-center justify-between gap-3 px-4 py-3 rounded-xl border text-sm font-medium transition-colors ${
                        feedback.type === 'error'
                            ? 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800/70 text-rose-800 dark:text-rose-300'
                            : feedback.type === 'saved' || feedback.type === 'loaded' || feedback.type === 'copied'
                                ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800/70 text-emerald-800 dark:text-emerald-300'
                                : 'bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200'
                    }`}
                >
                    <div className="flex items-center gap-2.5">
                        {feedback.type === 'error' ? (
                            <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5 shrink-0 text-rose-600 dark:text-rose-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                <path strokeLinecap="round" strokeLinejoin="round" d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                            </svg>
                        ) : (
                            <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5 shrink-0 text-emerald-600 dark:text-emerald-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.2}>
                                <path strokeLinecap="round" strokeLinejoin="round" d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
                            </svg>
                        )}
                        <span>{feedback.message}</span>
                    </div>
                    <button
                        type="button"
                        onClick={() => setFeedback(null)}
                        className="text-current opacity-60 hover:opacity-100 p-0.5 rounded"
                        aria-label="Close"
                    >
                        <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                            <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                        </svg>
                    </button>
                </div>
            )}

             <div className="flex flex-col sm:flex-row justify-between items-center gap-3 pt-6 border-t border-slate-200 dark:border-slate-800">
                <div className="w-full sm:w-auto">
                    <DropdownButton
                        actions={dataActions}
                        buttonLabel={t('dataActionsButton', lang)}
                        buttonIcon={justSaved ? <SavedCheckIcon /> : <DataActionsIcon />}
                        headerContent={dropdownHeader}
                        statusBadge={statusBadge}
                        buttonClassName={buttonStyleClass}
                        menuWidthClass="w-80"
                        align="left"
                        alwaysShowLabel={true}
                    />
                </div>
                <button
                    type="submit"
                    className="w-full sm:w-auto bg-emerald-600 text-white font-semibold py-2.5 px-8 rounded-lg hover:bg-emerald-700 transition-colors text-base"
                >
                    {t('nextButton', lang)}
                </button>
            </div>
        </form>
    );
};
