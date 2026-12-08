
import React, { useState, useEffect, useRef, useMemo } from 'react';
import type { FormData } from '../types';
import { StyledFormField } from './StyledFormField';
import { DropdownButton, DropdownAction } from './SaveButtonDropdown';
import { FormulaAdvisorSection } from './FormulaAdvisorSection';
import { Language, t } from '../i18n';
import { DEFAULT_FARM_ID, getFarmSoilDraftStorageKey } from '../utils/farmProfiles';

interface Step1Props {
    onNext: () => void;
    onBack?: () => void;
    data: FormData;
    onDataChange: (newData: Partial<FormData>) => void;
    farmId?: string;
    lang: Language;
}

interface SoilValues {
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

function extractSoilValues(source: Partial<FormData> | Record<string, unknown>): SoilValues {
    return {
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
    <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5 shrink-0 text-emerald-600" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.4}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
    </svg>
);

export const Step1SoilAnalysis: React.FC<Step1Props> = ({ onNext, onBack, data, onDataChange, farmId = DEFAULT_FARM_ID, lang }) => {
    const storageKey = getFarmSoilDraftStorageKey(farmId);
    const [savedSnapshot, setSavedSnapshot] = useState<SavedSoilSnapshot | null>(() => readSavedSnapshot(storageKey));
    const [justSaved, setJustSaved] = useState(false);
    const [feedback, setFeedback] = useState<{ type: FeedbackType; message: string } | null>(null);

    const feedbackTimerRef = useRef<number | null>(null);
    const justSavedTimerRef = useRef<number | null>(null);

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

    const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        const { name, value } = e.target;
        onDataChange({ [name]: value });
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

        const requiredFields: { key: keyof SoilValues; label: string }[] = [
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

        const baseSatFields: { key: keyof SoilValues; label: string }[] = [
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

        const microFields: { key: keyof SoilValues; label: string }[] = [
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

        if (Object.keys(normalizedPatch).length > 0) {
            onDataChange(normalizedPatch);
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
                onDataChange(extractSoilValues(loaded));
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
        onDataChange(DEFAULT_SOIL_VALUES);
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
                <span className="text-xs font-semibold uppercase tracking-wide text-slate-600">
                    {t('savedStatusHeader', lang)}
                </span>
                {formattedSavedTime && (
                    <span className="text-[11px] text-slate-500 font-medium tabular-nums">
                        {t('savedAtTime', lang, { time: formattedSavedTime })}
                    </span>
                )}
            </div>
            <div className="grid grid-cols-4 gap-1.5 text-[11px] text-slate-700 bg-white border border-slate-200 rounded-lg px-2.5 py-2 tabular-nums">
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
            <p className={`text-xs font-medium flex items-center gap-1.5 ${isCurrentMatchingSaved ? 'text-emerald-700' : 'text-amber-700'}`}>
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
            <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                {t('noSavedStatusHeader', lang)}
            </div>
            <p className="text-xs text-slate-500 leading-snug">{t('noSavedStatusHint', lang)}</p>
        </div>
    );

    const statusBadge = justSaved ? (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 text-xs font-semibold rounded bg-emerald-600 text-white">
            ✓ {t('savedBadge', lang)}
        </span>
    ) : isCurrentMatchingSaved ? (
        <span className="inline-flex items-center px-2 py-0.5 text-xs font-semibold rounded bg-emerald-50 text-emerald-700 border border-emerald-200">
            {t('savedBadge', lang)}
        </span>
    ) : hasSavedData ? (
        <span className="inline-flex items-center px-2 py-0.5 text-xs font-medium rounded bg-amber-50 text-amber-800 border border-amber-200">
            {t('templateBadge', lang)}
        </span>
    ) : null;

    const buttonStyleClass = justSaved
        ? 'w-full sm:w-auto inline-flex justify-center items-center gap-2 bg-emerald-50 text-emerald-800 font-semibold py-2.5 px-4 rounded-lg hover:bg-emerald-100 transition-colors border border-emerald-500'
        : isCurrentMatchingSaved
            ? 'w-full sm:w-auto inline-flex justify-center items-center gap-2 bg-white text-slate-800 font-semibold py-2.5 px-4 rounded-lg hover:bg-slate-50 transition-colors border border-emerald-400'
            : 'w-full sm:w-auto inline-flex justify-center items-center gap-2 bg-white text-slate-700 font-semibold py-2.5 px-4 rounded-lg hover:bg-slate-50 transition-colors border border-slate-300';

    return (
        <form onSubmit={handleSubmit} noValidate className="space-y-8">
            <h2 className="text-xl font-bold text-slate-900 border-b border-slate-200 pb-4">{t('step1Title', lang)}</h2>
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
                            ? 'bg-rose-50 border-rose-200 text-rose-800'
                            : feedback.type === 'saved' || feedback.type === 'loaded' || feedback.type === 'copied'
                                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                                : 'bg-slate-100 border-slate-200 text-slate-700'
                    }`}
                >
                    <div className="flex items-center gap-2.5">
                        {feedback.type === 'error' ? (
                            <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5 shrink-0 text-rose-600" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                <path strokeLinecap="round" strokeLinejoin="round" d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                            </svg>
                        ) : (
                            <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5 shrink-0 text-emerald-600" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.2}>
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

             <div className="flex flex-col sm:flex-row justify-between items-center gap-3 pt-6 border-t border-slate-200">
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
