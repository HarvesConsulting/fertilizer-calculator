
import React, { useState, useEffect, useRef, useMemo } from 'react';
import type { FormData } from '../types';
import { StyledFormField } from './StyledFormField';
import { DropdownButton, DropdownAction } from './SaveButtonDropdown';
import { Language, t } from '../i18n';

interface Step1Props {
    onNext: () => void;
    onBack: () => void;
    data: FormData;
    onDataChange: (newData: Partial<FormData>) => void;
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
}

interface SavedSoilSnapshot extends SoilValues {
    savedAt?: string;
}

type FeedbackType = 'saved' | 'loaded' | 'copied' | 'reset' | 'cleared' | 'error';

const LOCAL_STORAGE_KEY = 'savedSoilAnalysisData';

const DEFAULT_SOIL_VALUES: SoilValues = {
    nitrogenAnalysis: '5',
    phosphorus: '50',
    potassium: '100',
    calcium: '2000',
    magnesium: '100',
    ph: '7.0',
    cec: '15',
};

const SOIL_KEYS: (keyof SoilValues)[] = [
    'nitrogenAnalysis',
    'phosphorus',
    'potassium',
    'calcium',
    'magnesium',
    'ph',
    'cec',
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
    };
}

function areSoilValuesEqual(a: SoilValues, b: SoilValues): boolean {
    return SOIL_KEYS.every((key) => String(a[key] ?? '').trim() === String(b[key] ?? '').trim());
}

function readSavedSnapshot(): SavedSoilSnapshot | null {
    try {
        const raw = localStorage.getItem(LOCAL_STORAGE_KEY);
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

export const Step1SoilAnalysis: React.FC<Step1Props> = ({ onNext, onBack, data, onDataChange, lang }) => {
    const [savedSnapshot, setSavedSnapshot] = useState<SavedSoilSnapshot | null>(() => readSavedSnapshot());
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
    ]);

    const hasSavedData = savedSnapshot !== null;
    const isCurrentMatchingSaved = savedSnapshot ? areSoilValuesEqual(currentSoilValues, savedSnapshot) : false;
    const isCurrentDefault = areSoilValuesEqual(currentSoilValues, DEFAULT_SOIL_VALUES);

    const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        const { name, value } = e.target;
        onDataChange({ [name]: value });
    };

    const handleSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        onNext();
    };

    const handleSaveData = () => {
        try {
            const snapshot: SavedSoilSnapshot = {
                ...currentSoilValues,
                savedAt: new Date().toISOString(),
            };
            localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(snapshot));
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
            const loaded = readSavedSnapshot();
            if (loaded) {
                onDataChange(extractSoilValues(loaded));
                setSavedSnapshot(loaded);
                showFeedback('loaded', t('dataLoadedSuccess', lang));
            } else {
                const raw = localStorage.getItem(LOCAL_STORAGE_KEY);
                if (raw) {
                    localStorage.removeItem(LOCAL_STORAGE_KEY);
                    setSavedSnapshot(null);
                    showFeedback('error', t('dataLoadInvalid', lang));
                } else {
                    showFeedback('error', t('dataNotFound', lang));
                }
            }
        } catch (error) {
            console.error('Failed to load saved soil analysis data from localStorage', error);
            localStorage.removeItem(LOCAL_STORAGE_KEY);
            setSavedSnapshot(null);
            showFeedback('error', t('dataLoadError', lang));
        }
    };

    const handleCopyData = async () => {
        const summaryLines = [
            `${t('soilAnalysis', lang)}:`,
            `• ${t('nitrogenAnalysisLabel', lang)}: ${currentSoilValues.nitrogenAnalysis} mg/kg`,
            `• ${t('phosphorusLabel', lang)}: ${currentSoilValues.phosphorus} mg/kg`,
            `• ${t('potassiumLabel', lang)}: ${currentSoilValues.potassium} mg/kg`,
            `• ${t('calciumLabel', lang)}: ${currentSoilValues.calcium} mg/kg`,
            `• ${t('magnesiumLabel', lang)}: ${currentSoilValues.magnesium} mg/kg`,
            `• ${t('phLabel', lang)}: ${currentSoilValues.ph}`,
            `• ${t('cecLabel', lang)}: ${currentSoilValues.cec} mg-eq/100g`,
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
            localStorage.removeItem(LOCAL_STORAGE_KEY);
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
                <span className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-slate-600">
                    <span className={`h-2 w-2 rounded-full ${isCurrentMatchingSaved ? 'bg-emerald-500' : 'bg-amber-500'}`} />
                    {t('savedStatusHeader', lang)}
                </span>
                {formattedSavedTime && (
                    <span className="text-[11px] text-slate-500 font-medium">
                        {t('savedAtTime', lang, { time: formattedSavedTime })}
                    </span>
                )}
            </div>
            <div className="grid grid-cols-4 gap-1.5 text-[11px] text-slate-700 bg-white border border-slate-200 rounded-lg px-2.5 py-2">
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
            <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500">
                <span className="h-2 w-2 rounded-full bg-slate-300" />
                {t('noSavedStatusHeader', lang)}
            </div>
            <p className="text-xs text-slate-500 leading-snug">{t('noSavedStatusHint', lang)}</p>
        </div>
    );

    const statusBadge = justSaved ? (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 text-xs font-semibold rounded-md bg-emerald-600 text-white shadow-sm">
            <svg xmlns="http://www.w3.org/2000/svg" className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
            </svg>
            {t('savedBadge', lang)}
        </span>
    ) : isCurrentMatchingSaved ? (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 text-xs font-semibold rounded-md bg-emerald-100 text-emerald-800 border border-emerald-200">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
            {t('savedBadge', lang)}
        </span>
    ) : hasSavedData ? (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 text-xs font-medium rounded-md bg-amber-50 text-amber-800 border border-amber-200">
            <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />
            {t('templateBadge', lang)}
        </span>
    ) : null;

    const buttonStyleClass = justSaved
        ? 'w-full sm:w-auto inline-flex justify-center items-center gap-2 bg-emerald-50 text-emerald-800 font-semibold py-3 px-4 rounded-lg hover:bg-emerald-100 transition-all duration-300 border-2 border-emerald-500 shadow-sm ring-4 ring-emerald-500/15'
        : isCurrentMatchingSaved
            ? 'w-full sm:w-auto inline-flex justify-center items-center gap-2 bg-white text-slate-800 font-semibold py-3 px-4 rounded-lg hover:bg-slate-50 transition-all duration-300 border border-emerald-400 shadow-sm'
            : 'w-full sm:w-auto inline-flex justify-center items-center gap-2 bg-white text-slate-700 font-semibold py-3 px-4 rounded-lg hover:bg-slate-50 transition-all duration-300 border border-slate-300 shadow-sm';

    return (
        <form onSubmit={handleSubmit} className="space-y-8">
            <h2 className="text-2xl font-semibold text-slate-800 border-b pb-4 mb-6">{t('step1Title', lang)}</h2>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <StyledFormField label={t('nitrogenAnalysisLabel', lang)} name="nitrogenAnalysis" value={data.nitrogenAnalysis} onChange={handleChange} unit="mg/kg" />
                <StyledFormField label={t('phosphorusLabel', lang)} name="phosphorus" value={data.phosphorus} onChange={handleChange} unit="mg/kg" />
                <StyledFormField label={t('potassiumLabel', lang)} name="potassium" value={data.potassium} onChange={handleChange} unit="mg/kg" />
                <StyledFormField label={t('calciumLabel', lang)} name="calcium" value={data.calcium} onChange={handleChange} unit="mg/kg" />
                <StyledFormField label={t('magnesiumLabel', lang)} name="magnesium" value={data.magnesium} onChange={handleChange} unit="mg/kg" />
                <StyledFormField label={t('phLabel', lang)} name="ph" value={data.ph} onChange={handleChange} unit="" step="0.1" max="14" />
                <StyledFormField 
                    label={t('cecLabel', lang)}
                    name="cec" 
                    value={data.cec} 
                    onChange={handleChange} 
                    unit="mg-eq/100g"
                    tooltipText={cecTooltip}
                />
            </div>

            {feedback && (
                <div
                    role="status"
                    aria-live="polite"
                    className={`flex items-center justify-between gap-3 px-4 py-3 rounded-lg border text-sm font-medium transition-all duration-300 ${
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

             <div className="flex flex-col sm:flex-row justify-between items-center gap-4 pt-8 border-t mt-8">
                <div className="flex flex-wrap items-center gap-3 w-full sm:w-auto">
                     <button
                        type="button"
                        onClick={onBack}
                        className="bg-slate-300 text-slate-800 font-bold py-3 px-6 rounded-lg hover:bg-slate-400 transition duration-300 w-full sm:w-auto"
                    >
                        {t('backButton', lang)}
                    </button>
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
                    className="w-full sm:w-auto bg-emerald-600 text-white font-bold py-3 px-10 rounded-lg hover:bg-emerald-700 transition duration-300 shadow-sm text-lg"
                >
                    {t('nextButton', lang)}
                </button>
            </div>
        </form>
    );
};
