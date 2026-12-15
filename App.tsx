import React, { useState, useEffect, useMemo, useRef } from 'react';
import type {
    CalculationResults,
    FormData,
    SavedReport,
    SavedSoilAnalysis,
    BasicFertilizerSelections,
    ComplexFertilizer,
    SpringFertilizer,
    FertigationManualRates,
    PriceParseRequest,
    PriceParseTarget,
    FarmProfile,
    IrrigationMode,
} from './types';
import { Stepper } from './components/Stepper';
import {
    Step1SoilAnalysis,
    type CopyFieldToConstructorPayload,
    type SaveFieldSoilPayload,
} from './components/Step1SoilAnalysis';
import { Step2CropYield } from './components/Step2CropYield';
import { Step4Results } from './components/Step4Results';
import { LiveNutrientTrackerBar } from './components/LiveNutrientTrackerBar';
import {
    browserLocalPersistence,
    onAuthStateChanged,
    setPersistence,
    signInWithPopup,
    signOut,
    type User,
} from 'firebase/auth';
import { auth, createGoogleAuthProvider } from './firebase';
import { CloudSyncButton } from './components/CloudSyncButton';
import { GoogleAuthGate, type SavedGoogleProfileHint } from './components/GoogleAuthGate';
import { AdminVisitorCounter } from './components/AdminVisitorCounter';
import {
    clearSessionVisitorFlag,
    isGoogleAuthenticatedUser,
    recordUniqueUserVisit,
} from './utils/visitorAnalytics';
import {
    clearCloudSyncCache,
    CLOUD_SYNC_EVENT,
    deleteFarmFromCloud,
    deleteReportFromCloud,
    deleteSoilAnalysisFromCloud,
    pushCropReferenceToCloud,
    pushFarmToCloud,
    pushReportToCloud,
    pushSoilAnalysisToCloud,
    pushWorkspaceMetaToCloud,
    subscribeToCloudSync,
    syncAllUserDataOnSignIn,
    type SyncSummary,
} from './utils/cloudSync';
import {
    getCultureDisplayName,
    getEffectiveBaseCultureParams,
    getEffectiveCultures,
    loadCropReferenceStorage,
} from './utils/cropReferenceStorage';
import { ReportsList } from './components/ReportsList';
import { ReportDetail } from './components/ReportDetail';
import { generateXlsxReport } from './utils/reportGenerator';
import { t, Language } from './i18n';
import { SaveConfirmationModal } from './components/SaveConfirmationModal';
import { calculateNutrientNeeds } from './utils/nutrientCalculations';
import {
    calculateBasicCarryoverToStarter,
    calculateBasicSuppliedNutrients,
    calculateBasicSurplus,
    calculateFertigationPlan,
    calculateNonIrrigatedNitrogenPlan,
    getAdjustedFertigationNeedsForFullMode,
    isNonIrrigatedTopdressingCrop,
    subtractBasicSuppliedFromFertigationNeeds,
} from './utils/fertigationCalculator';
import { optimizeNutritionSystem } from './utils/autoSystemOptimizer';
import { findScheduleKeyForCulture } from './utils/cropReferenceStorage';
import {
    clearCropRatioOverride,
    getEffectiveCultureParams,
    getEffectiveSoilUtilization,
    loadFertigationRatioSettings,
    saveFertigationRatioSettings,
    type FertigationRatioSettings,
} from './utils/fertigationSettings';
import { SettingsModal } from './components/SettingsModal';
import { FarmProfilesModal } from './components/FarmProfilesModal';
import { ReferenceGuide } from './components/ReferenceGuide';
import { DatabasesHub, DatabaseTabId } from './components/DatabasesHub';
import {
    extractSystemFertilizerTargets,
    savedReportToAnalysisSystem,
} from './components/NutritionAnalysisView';
import { NutritionAnalysisDashboard } from './components/NutritionAnalysisDashboard';
import { WeeklySchedulesView } from './components/WeeklySchedulesView';
import { AboutProgramView } from './components/AboutProgramView';
import { OnboardingGuide, ONBOARDING_STORAGE_KEY } from './components/OnboardingGuide';
import {
    DB_STORAGE_KEYS,
    INITIAL_PRICE_ITEMS,
    loadCatalogFromStorage,
    loadFromDbStorage,
} from './data/fertilizerDatabases';
import {
    DEFAULT_FARM_ID,
    deleteFarmSoilAnalysis,
    deleteFarmStorage,
    initializeEmptyFarmStorage,
    loadActiveFarmId,
    loadFarmProfiles,
    loadFarmReports,
    saveActiveFarmId,
    saveFarmProfiles,
    saveFarmReports,
    upsertFarmSoilAnalysis,
} from './utils/farmProfiles';

const createInitialComplexFertilizer = (): ComplexFertilizer => ({
    n: '', p2o5: '', k2o: '', cao: '', mg: '', rate: '', enabled: false, isManualRate: false
});

const createInitialSpringFertilizer = (): SpringFertilizer => ({
    n: '', p: '', k: '', ca: '', mg: '', enabled: false, kCompensation: 50, isManualRate: false
});

interface FertilizerSelections {
    springFertilizer: SpringFertilizer;
    nitrogenFertilizer: string;
    potassiumFertilizer: string;
    basicFertilizers: BasicFertilizerSelections;
    selectedAmendment: string;
    complexFertilizer: ComplexFertilizer;
    springFertilizerRate: number | null;
    fertigationRates: FertigationManualRates;
}

const createInitialSelections = (): FertilizerSelections => ({
    springFertilizer: createInitialSpringFertilizer(),
    nitrogenFertilizer: 'ammonium-nitrate',
    potassiumFertilizer: '',
    basicFertilizers: {},
    selectedAmendment: '',
    complexFertilizer: createInitialComplexFertilizer(),
    springFertilizerRate: null,
    fertigationRates: {},
});

const INITIAL_FORM_DATA: FormData = {
    culture: '',
    hybridName: '',
    plannedYield: '',
    sowingDate: '',
    vegetationDays: '',
    fieldArea: '1',
    fieldName: '',
    soilType: 'sod_podzolic_drained_peat',
    organicMatter: '6',
    nitrogenAnalysis: '5',
    ph: '7.0',
    phosphorus: '50',
    potassium: '100',
    calcium: '2000',
    magnesium: '100',
    cec: '15',
    amendment: '',
    irrigationMode: 'irrigated',
    autoCalcMode: 'optimum',
};

interface AgroProject {
    version: string;
    type: 'project';
    mode: 'single' | 'group';
    analyses: FormData[];
    activeAnalysisIndex: number;
    calculationType: 'basic' | 'fertigation' | 'full' | null;
    selections: FertilizerSelections[];
}

type MainView = 'landing' | 'calculator' | 'schedules' | 'analysis' | 'reports' | 'reference' | 'databases' | 'about';

interface NavHistoryEntry {
    mainView: MainView;
    dbTab: DatabaseTabId;
    analysisMode: 'single' | 'group' | null;
    calculatorStep: number;
    selectedReportId: string | null;
}

function isSameHistoryEntry(a: NavHistoryEntry, b: NavHistoryEntry): boolean {
    return (
        a.mainView === b.mainView &&
        a.dbTab === b.dbTab &&
        a.analysisMode === b.analysisMode &&
        a.calculatorStep === b.calculatorStep &&
        a.selectedReportId === b.selectedReportId
    );
}

const CATEGORY_SHORT_LABELS: Record<string, { uk: string; en: string; es: string }> = {
    nitrogen: { uk: 'Азотні', en: 'Nitrogen', es: 'Nitrógeno' },
    phosphorus: { uk: 'Фосфорні', en: 'Phosphorus', es: 'Fósforo' },
    potassium: { uk: 'Калійні', en: 'Potassium', es: 'Potasio' },
    calcium_magnesium: { uk: 'Ca / Mg', en: 'Ca / Mg', es: 'Ca / Mg' },
    complex_npk: { uk: 'Комплексні NPK', en: 'Complex NPK', es: 'Complejo NPK' },
    amendment: { uk: 'Меліоранти', en: 'Amendments', es: 'Enmiendas' },
};

function App() {
    const [defaultIrrigationMode, setDefaultIrrigationMode] = useState<IrrigationMode>(() => {
        try {
            const saved = localStorage.getItem('agro-calc-irrigation-mode');
            return saved === 'non-irrigated' ? 'non-irrigated' : 'irrigated';
        } catch {
            return 'irrigated';
        }
    });
    const [mainView, setMainView] = useState<MainView>('landing');
    const [analysisMode, setAnalysisMode] = useState<'single' | 'group' | null>(null);
    const [currentStep, setCurrentStep] = useState(1);
    const [analyses, setAnalyses] = useState<FormData[]>(() => [{ ...INITIAL_FORM_DATA, irrigationMode: defaultIrrigationMode }]);
    const [activeAnalysisIndex, setActiveAnalysisIndex] = useState(0);

    const [results, setResults] = useState<CalculationResults | null>(null);
    const [groupResults, setGroupResults] = useState<(CalculationResults | null)[]>([]);
    const [calculationType, setCalculationType] = useState<'basic' | 'fertigation' | 'full'>('full');
    const [editingReportId, setEditingReportId] = useState<string | null>(null);

    // Single mode states
    const [springFertilizer, setSpringFertilizer] = useState<SpringFertilizer>(createInitialSpringFertilizer());
    const [nitrogenFertilizer, setNitrogenFertilizer] = useState('ammonium-nitrate');
    const [potassiumFertilizer, setPotassiumFertilizer] = useState('');
    const [basicFertilizers, setBasicFertilizers] = useState<BasicFertilizerSelections>({});
    const [selectedAmendment, setSelectedAmendment] = useState('');
    const [complexFertilizer, setComplexFertilizer] = useState<ComplexFertilizer>(createInitialComplexFertilizer());
    const [springFertilizerRate, setSpringFertilizerRate] = useState<number | null>(null);
    const [fertigationRates, setFertigationRates] = useState<FertigationManualRates>({});

    // Group mode states
    const [groupFertilizerSelections, setGroupFertilizerSelections] = useState<FertilizerSelections[]>([]);
    const [recordedIndices, setRecordedIndices] = useState<Set<number>>(new Set());
    const [isSaveModalOpen, setIsSaveModalOpen] = useState(false);

    // Navigation & UI state
    const [dbInitialTab, setDbInitialTab] = useState<DatabaseTabId>('stock');
    const [priceParseRequest, setPriceParseRequest] = useState<PriceParseRequest | null>(null);
    const [navState, setNavState] = useState<{ stack: NavHistoryEntry[]; index: number }>({
        stack: [
            {
                mainView: 'landing',
                dbTab: 'stock',
                analysisMode: null,
                calculatorStep: 1,
                selectedReportId: null,
            },
        ],
        index: 0,
    });
    const [isDbMenuOpen, setIsDbMenuOpen] = useState(false);
    const [isFarmMenuOpen, setIsFarmMenuOpen] = useState(false);
    const [isFarmModalOpen, setIsFarmModalOpen] = useState(false);
    const [farmModalInitialMode, setFarmModalInitialMode] = useState<'list' | 'create'>('list');
    const [farmModalInitialEditId, setFarmModalInitialEditId] = useState<string | null>(null);
    const [inlineRenameFarmId, setInlineRenameFarmId] = useState<string | null>(null);
    const [inlineRenameDraft, setInlineRenameDraft] = useState('');
    const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
    const [isTickerPaused, setIsTickerPaused] = useState(false);
    const [toastMessage, setToastMessage] = useState<{ text: string; tone: 'success' | 'error' } | null>(null);

    const dbMenuRef = useRef<HTMLDivElement>(null);
    const dbMenuCloseTimerRef = useRef<number | null>(null);
    const farmMenuRef = useRef<HTMLDivElement>(null);
    const fileInputRef = useRef<HTMLInputElement>(null);
    const reportInputRef = useRef<HTMLInputElement>(null);

    const handleDbMenuMouseEnter = () => {
        if (dbMenuCloseTimerRef.current !== null) {
            window.clearTimeout(dbMenuCloseTimerRef.current);
            dbMenuCloseTimerRef.current = null;
        }
        setIsDbMenuOpen(true);
    };

    const handleDbMenuMouseLeave = () => {
        if (dbMenuCloseTimerRef.current !== null) {
            window.clearTimeout(dbMenuCloseTimerRef.current);
        }
        dbMenuCloseTimerRef.current = window.setTimeout(() => {
            setIsDbMenuOpen(false);
            dbMenuCloseTimerRef.current = null;
        }, 120);
    };

    const [language, setLanguage] = useState<Language>(() => {
        const savedLang = localStorage.getItem('agro-calc-lang');
        return (savedLang as Language) || 'uk';
    });

    const [theme, setTheme] = useState<'light' | 'dark'>(() => {
        try {
            return localStorage.getItem('frai-theme') === 'dark' ? 'dark' : 'light';
        } catch {
            return 'light';
        }
    });

    useEffect(() => {
        const root = document.documentElement;
        const isDark = theme === 'dark';
        root.classList.toggle('dark', isDark);
        try {
            localStorage.setItem('frai-theme', theme);
        } catch {
            // ignore storage errors
        }
        const metaTheme = document.querySelector('meta[name="theme-color"]');
        if (metaTheme) {
            metaTheme.setAttribute('content', isDark ? '#0f172a' : '#059669');
        }
    }, [theme]);

    const toggleTheme = () => setTheme(prev => (prev === 'dark' ? 'light' : 'dark'));

    const [farmProfiles, setFarmProfiles] = useState<FarmProfile[]>(() =>
        loadFarmProfiles((localStorage.getItem('agro-calc-lang') as Language) || 'uk')
    );
    const [activeFarmId, setActiveFarmId] = useState<string>(() => {
        const initialProfiles = loadFarmProfiles((localStorage.getItem('agro-calc-lang') as Language) || 'uk');
        return loadActiveFarmId(initialProfiles);
    });

    const activeFarm = useMemo(
        () => farmProfiles.find(f => f.id === activeFarmId) || farmProfiles[0],
        [farmProfiles, activeFarmId]
    );

    const [farmReportsState, setFarmReportsState] = useState<{ farmId: string; items: SavedReport[] }>(() => ({
        farmId: activeFarmId,
        items: loadFarmReports(activeFarmId),
    }));
    const reports = farmReportsState.items;
    const setReports = (updater: SavedReport[] | ((prev: SavedReport[]) => SavedReport[])) => {
        setFarmReportsState(prev => ({
            farmId: prev.farmId,
            items: typeof updater === 'function' ? updater(prev.items) : updater,
        }));
    };

    const [selectedReport, setSelectedReport] = useState<SavedReport | null>(null);
    const [customLogoUrl, setCustomLogoUrl] = useState<string | null>(localStorage.getItem('custom-logo'));
    const [ratioSettings, setRatioSettings] = useState<FertigationRatioSettings>(() =>
        loadFertigationRatioSettings()
    );
    const [cropRefVersion, setCropRefVersion] = useState(0);
    const [isSettingsOpen, setIsSettingsOpen] = useState(false);
    const [isOnboardingOpen, setIsOnboardingOpen] = useState(false);

    // Firebase Auth & Cloud Sync state
    const [authReady, setAuthReady] = useState(false);
    const [cloudUser, setCloudUser] = useState<User | null>(null);
    const [isCloudSyncing, setIsCloudSyncing] = useState(false);
    const [cloudSyncError, setCloudSyncError] = useState<string | null>(null);
    const [cloudSyncSummary, setCloudSyncSummary] = useState<SyncSummary | null>(null);
    const [cloudInitialSyncDone, setCloudInitialSyncDone] = useState(false);
    const [visitorRefreshSignal, setVisitorRefreshSignal] = useState(0);
    const [savedGoogleProfile, setSavedGoogleProfile] = useState<SavedGoogleProfileHint | null>(() => {
        try {
            const raw = localStorage.getItem('agro-calc-last-google-profile');
            if (!raw) return null;
            const parsed = JSON.parse(raw) as Partial<SavedGoogleProfileHint>;
            if (typeof parsed.email === 'string' && parsed.email.includes('@')) {
                return {
                    email: parsed.email,
                    displayName: typeof parsed.displayName === 'string' ? parsed.displayName : undefined,
                    photoURL: typeof parsed.photoURL === 'string' ? parsed.photoURL : undefined,
                };
            }
        } catch {
            // ignore storage errors
        }
        return null;
    });
    const syncedUidRef = useRef<string | null>(null);

    useEffect(() => {
        if (!authReady || !cloudUser) return;
        try {
            if (localStorage.getItem(ONBOARDING_STORAGE_KEY) !== '1') {
                const timer = window.setTimeout(() => {
                    setIsOnboardingOpen(true);
                }, 350);
                return () => window.clearTimeout(timer);
            }
        } catch {
            // ignore storage errors
        }
    }, [authReady, cloudUser]);

    // Auto-save state & refs for immediate constructor persistence
    const [autoSaveStatus, setAutoSaveStatus] = useState<'idle' | 'saving' | 'saved'>('idle');
    const [lastSavedTime, setLastSavedTime] = useState<string | null>(null);
    const [manualSavedSig, setManualSavedSig] = useState<string | null>(null);
    const [saveConfirmBanner, setSaveConfirmBanner] = useState<{ text: string; time: string } | null>(null);
    const autoSaveTimerRef = useRef<number | null>(null);
    const saveConfirmTimerRef = useRef<number | null>(null);
    const lastAutoSavedSigRef = useRef<string>('');
    const suppressNextAutoSaveRef = useRef<boolean>(false);
    const syncManualSavedOnLoadRef = useRef<boolean>(false);
    const pendingSaveFnRef = useRef<(() => void) | null>(null);
    const copiedPlanCultureRef = useRef<string | null>(null);

    const currentFormData = analyses[activeAnalysisIndex] || { ...INITIAL_FORM_DATA };
    const loc = language === 'uk' ? 'uk' : language === 'es' ? 'es' : 'en';

    const showToast = (text: string, tone: 'success' | 'error' = 'success') => {
        setToastMessage({ text, tone });
    };

    const triggerSaveConfirmation = (isUpdate: boolean) => {
        const timeStr = new Date().toLocaleTimeString(
            language === 'uk' ? 'uk-UA' : language === 'es' ? 'es-ES' : 'en-GB',
            { hour: '2-digit', minute: '2-digit', second: '2-digit' }
        );
        setLastSavedTime(timeStr);
        setAutoSaveStatus('saved');
        const msg = isUpdate
            ? (language === 'uk' ? 'Зміни збережено' : language === 'es' ? 'Cambios guardados' : 'Changes saved')
            : (language === 'uk' ? 'Розрахунок збережено' : language === 'es' ? 'Cálculo guardado' : 'Calculation saved');
        setSaveConfirmBanner({ text: msg, time: timeStr });
        if (saveConfirmTimerRef.current !== null) {
            window.clearTimeout(saveConfirmTimerRef.current);
        }
        saveConfirmTimerRef.current = window.setTimeout(() => {
            setSaveConfirmBanner(null);
            saveConfirmTimerRef.current = null;
        }, 2800);
    };

    const flushPendingAutoSave = () => {
        if (autoSaveTimerRef.current !== null) {
            window.clearTimeout(autoSaveTimerRef.current);
            autoSaveTimerRef.current = null;
        }
        if (pendingSaveFnRef.current) {
            const fn = pendingSaveFnRef.current;
            pendingSaveFnRef.current = null;
            fn();
        }
    };

    useEffect(() => {
        return () => {
            if (autoSaveTimerRef.current !== null) window.clearTimeout(autoSaveTimerRef.current);
            if (saveConfirmTimerRef.current !== null) window.clearTimeout(saveConfirmTimerRef.current);
        };
    }, []);

    useEffect(() => {
        if (!toastMessage) return;
        const timer = setTimeout(() => setToastMessage(null), 4000);
        return () => clearTimeout(timer);
    }, [toastMessage]);

    useEffect(() => {
        saveFarmReports(farmReportsState.farmId, farmReportsState.items);
    }, [farmReportsState]);

    useEffect(() => {
        localStorage.setItem('agro-calc-lang', language);
    }, [language]);

    const refreshAppStateFromStorage = () => {
        const nextProfiles = loadFarmProfiles(language);
        const nextActiveId = loadActiveFarmId(nextProfiles);
        setFarmProfiles(nextProfiles);
        setActiveFarmId(nextActiveId);
        setFarmReportsState({
            farmId: nextActiveId,
            items: loadFarmReports(nextActiveId),
        });
        setCropRefVersion(v => v + 1);
        const totalReportsCount = nextProfiles.reduce((acc, f) => acc + loadFarmReports(f.id).length, 0);
        const currentPricesCount = loadFromDbStorage(DB_STORAGE_KEYS.PRICES, INITIAL_PRICE_ITEMS).length;
        setCloudSyncSummary(prev =>
            prev
                ? {
                      farmsCount: nextProfiles.length,
                      reportsCount: totalReportsCount,
                      pricesCount: currentPricesCount,
                  }
                : prev
        );
    };

    const runCloudSync = async (uid: string, showFeedbackToast = false) => {
        setIsCloudSyncing(true);
        setCloudSyncError(null);
        try {
            const summary = await syncAllUserDataOnSignIn(uid);
            setCloudSyncSummary(summary);
            refreshAppStateFromStorage();
            setCloudInitialSyncDone(true);
            if (showFeedbackToast) {
                showToast(
                    loc === 'uk'
                        ? `Синхронізовано з хмарою: звітів ${summary.reportsCount}, цін ${summary.pricesCount}.`
                        : `Cloud synced: ${summary.reportsCount} reports, ${summary.pricesCount} prices.`,
                    'success'
                );
            }
        } catch (err: any) {
            const msg = err instanceof Error ? err.message : String(err);
            setCloudSyncError(
                msg.toLowerCase().includes('quota')
                    ? loc === 'uk'
                        ? 'Перевищено добову квоту хмарної бази даних.'
                        : 'Cloud database daily quota exceeded.'
                    : loc === 'uk'
                        ? 'Не вдалося завершити хмарну синхронізацію. Спробуйте ще раз.'
                        : 'Cloud synchronization failed. Please try again.'
            );
        } finally {
            setIsCloudSyncing(false);
        }
    };

    useEffect(() => {
        if (!auth) {
            setCloudSyncError('firebase/not-configured');
            setAuthReady(true);
            return;
        }
        const unsub = onAuthStateChanged(auth, (user) => {
            if (user && !isGoogleAuthenticatedUser(user)) {
                void signOut(auth);
                setCloudUser(null);
                setIsCloudSyncing(false);
                setAuthReady(true);
                return;
            }
            setCloudUser(user);
            setAuthReady(true);
            if (user && user.email) {
                const hint: SavedGoogleProfileHint = {
                    email: user.email,
                    displayName: user.displayName || undefined,
                    photoURL: user.photoURL || undefined,
                };
                setSavedGoogleProfile(hint);
                try {
                    localStorage.setItem('agro-calc-last-google-profile', JSON.stringify(hint));
                } catch {
                    // ignore storage errors
                }
            }
            if (!user) {
                syncedUidRef.current = null;
                setCloudInitialSyncDone(false);
                setCloudSyncSummary(null);
                setIsCloudSyncing(false);
                clearCloudSyncCache();
                clearSessionVisitorFlag();
            }
        });
        return unsub;
    }, []);

    useEffect(() => {
        if (!authReady || !cloudUser?.uid) return;
        if (syncedUidRef.current === cloudUser.uid) return;
        syncedUidRef.current = cloudUser.uid;
        void recordUniqueUserVisit(cloudUser)
            .then((recorded) => {
                if (recorded) {
                    setVisitorRefreshSignal((prev) => prev + 1);
                }
            })
            .catch((err) => {
                console.error('Visitor tracking error:', err);
            });
        void runCloudSync(cloudUser.uid, false);
    }, [authReady, cloudUser?.uid]);

    useEffect(() => {
        if (!authReady || !cloudUser?.uid || !cloudInitialSyncDone) return;
        const unsubscribe = subscribeToCloudSync(cloudUser.uid, activeFarmId, () => {
            refreshAppStateFromStorage();
            window.dispatchEvent(new CustomEvent(CLOUD_SYNC_EVENT));
        });
        return unsubscribe;
    }, [authReady, cloudUser?.uid, activeFarmId, cloudInitialSyncDone]);

    const handleCloudSignIn = async (options?: { loginHint?: string; selectAccount?: boolean }) => {
        if (!auth) {
            setCloudSyncError('firebase/not-configured');
            return;
        }
        setCloudSyncError(null);
        setIsCloudSyncing(true);
        try {
            await setPersistence(auth, browserLocalPersistence).catch(() => {});
            const provider = createGoogleAuthProvider(options);
            await signInWithPopup(auth, provider);
        } catch (err: any) {
            const code = String(err?.code || '');
            if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
                setIsCloudSyncing(false);
                return;
            }
            if (code === 'auth/unauthorized-domain') {
                setCloudSyncError('auth/unauthorized-domain');
            } else {
                setCloudSyncError(
                    loc === 'uk'
                        ? 'Не вдалося виконати вхід через Google. Перевірте, чи дозволені спливаючі вікна.'
                        : 'Google sign-in failed. Please allow popups and try again.'
                );
            }
            setIsCloudSyncing(false);
        }
    };

    const handleCloudSignOut = async () => {
        if (!auth) return;
        try {
            clearSessionVisitorFlag();
            await signOut(auth);
            setCloudSyncError(null);
            showToast(loc === 'uk' ? 'Ви вийшли з облікового запису Google.' : 'Signed out of Google account.', 'success');
        } catch {
            // ignore signout error
        }
    };

    const runCloudWrite = (task: Promise<unknown>) => {
        void task.catch((err) => {
            console.error('Cloud write error:', err);
            setCloudSyncError(
                loc === 'uk'
                    ? 'Зміни збережено локально, але не вдалося синхронізувати з хмарою.'
                    : 'Saved locally, but cloud sync failed.'
            );
        });
    };

    useEffect(() => {
        const handleClickOutside = (e: MouseEvent) => {
            if (dbMenuRef.current && !dbMenuRef.current.contains(e.target as Node)) {
                setIsDbMenuOpen(false);
            }
            if (farmMenuRef.current && !farmMenuRef.current.contains(e.target as Node)) {
                setIsFarmMenuOpen(false);
                setInlineRenameFarmId(null);
            }
        };
        document.addEventListener('mousedown', handleClickOutside);
        return () => {
            document.removeEventListener('mousedown', handleClickOutside);
            if (dbMenuCloseTimerRef.current !== null) {
                window.clearTimeout(dbMenuCloseTimerRef.current);
            }
        };
    }, []);

    const pushHistory = (patch: Partial<NavHistoryEntry>) => {
        setNavState(prev => {
            const current = prev.stack[prev.index];
            const candidate: NavHistoryEntry = { ...current, ...patch };
            if (isSameHistoryEntry(current, candidate)) {
                return prev;
            }
            const trimmed = prev.stack.slice(0, prev.index + 1);
            const nextStack = [...trimmed, candidate].slice(-50);
            return {
                stack: nextStack,
                index: nextStack.length - 1,
            };
        });
    };

    const applyHistoryEntry = (entry: NavHistoryEntry) => {
        if (entry.mainView !== 'calculator') {
            flushPendingAutoSave();
        }
        setPriceParseRequest(null);
        setIsDbMenuOpen(false);
        setIsMobileMenuOpen(false);
        setMainView(entry.mainView);
        setDbInitialTab(entry.dbTab);
        const normalizedStep = Math.min(3, Math.max(1, entry.calculatorStep));
        setAnalysisMode(entry.analysisMode);
        setCurrentStep(normalizedStep);

        if (entry.mainView === 'calculator' && normalizedStep >= 3) {
            if (entry.analysisMode === 'group') {
                setGroupResults(analyses.map(a => calculateNutrientNeeds(a, ratioSettings)));
                setGroupFertilizerSelections(prev =>
                    analyses.map((_, i) => prev[i] || createInitialSelections())
                );
            } else {
                const active = analyses[activeAnalysisIndex] || analyses[0];
                if (active) setResults(calculateNutrientNeeds(active, ratioSettings));
            }
            setCalculationType('full');
        }

        if (entry.mainView === 'reports') {
            setSelectedReport(
                entry.selectedReportId
                    ? reports.find(r => r.id === entry.selectedReportId) || null
                    : null
            );
        } else {
            setSelectedReport(null);
        }
    };

    const canGoBack = navState.index > 0;
    const canGoForward = navState.index < navState.stack.length - 1;

    const handleHistoryBack = () => {
        if (navState.index <= 0) return;
        const nextIndex = navState.index - 1;
        const entry = navState.stack[nextIndex];
        setNavState(prev => ({ ...prev, index: nextIndex }));
        applyHistoryEntry(entry);
    };

    const handleHistoryForward = () => {
        if (navState.index >= navState.stack.length - 1) return;
        const nextIndex = navState.index + 1;
        const entry = navState.stack[nextIndex];
        setNavState(prev => ({ ...prev, index: nextIndex }));
        applyHistoryEntry(entry);
    };

    const updateCurrentAnalysis = (data: Partial<FormData>) => {
        const nextFormData = { ...currentFormData, ...data };
        const cultureChanged = data.culture !== undefined && data.culture !== currentFormData.culture;
        setAnalyses(prev => {
            const newAnalyses = [...prev];
            newAnalyses[activeAnalysisIndex] = { ...newAnalyses[activeAnalysisIndex], ...data };
            return newAnalyses;
        });
        if (cultureChanged) {
            if (analysisMode === 'group') {
                setGroupFertilizerSelections(prev => {
                    const next = [...prev];
                    if (next[activeAnalysisIndex]) {
                        next[activeAnalysisIndex] = {
                            ...next[activeAnalysisIndex],
                            fertigationRates: {},
                        };
                    }
                    return next;
                });
            } else {
                setFertigationRates({});
            }
        }
        if (analysisMode !== 'group' && results && nextFormData.culture && nextFormData.plannedYield) {
            setResults(calculateNutrientNeeds(nextFormData, ratioSettings));
        }
    };

    const handleSaveFieldSoilAnalysis = (payload: SaveFieldSoilPayload): SavedSoilAnalysis => {
        const { item, isUpdate } = upsertFarmSoilAnalysis(activeFarmId, {
            ...payload,
            fieldArea: currentFormData.fieldArea || undefined,
            currentCulture: currentFormData.culture || undefined,
            hybridName: currentFormData.hybridName || undefined,
            sowingDate: currentFormData.sowingDate || undefined,
            weatherLocation: currentFormData.weatherLocation || undefined,
            weatherLat: currentFormData.weatherLat || undefined,
            weatherLon: currentFormData.weatherLon || undefined,
        });
        if (cloudUser?.uid && activeFarm) {
            runCloudWrite(pushSoilAnalysisToCloud(cloudUser.uid, activeFarm, item));
        }
        const toastMsg =
            language === 'uk'
                ? isUpdate
                    ? `Аналіз ґрунту поля «${item.fieldName}» оновлено в БД`
                    : `Аналіз ґрунту поля «${item.fieldName}» збережено в БД`
                : language === 'es'
                  ? isUpdate
                      ? `Análisis de suelo de "${item.fieldName}" actualizado en BD`
                      : `Análisis de suelo de "${item.fieldName}" guardado en BD`
                  : isUpdate
                    ? `Soil analysis for "${item.fieldName}" updated in DB`
                    : `Soil analysis for "${item.fieldName}" saved to DB`;
        showToast(toastMsg, 'success');
        return item;
    };

    const handleDeleteFieldSoilAnalysis = (soilId: string) => {
        deleteFarmSoilAnalysis(activeFarmId, soilId);
        if (cloudUser?.uid) {
            runCloudWrite(deleteSoilAnalysisFromCloud(cloudUser.uid, activeFarmId, soilId));
        }
    };

    const persistFieldPassportSilently = (fd: FormData) => {
        const trimmedName = (fd.fieldName || '').trim();
        if (!trimmedName) return;
        const { item } = upsertFarmSoilAnalysis(activeFarmId, {
            fieldName: trimmedName,
            fieldArea: fd.fieldArea,
            currentCulture: fd.culture,
            hybridName: fd.hybridName,
            sowingDate: fd.sowingDate,
            soilType: fd.soilType,
            organicMatter: fd.organicMatter,
            weatherLocation: fd.weatherLocation,
            weatherLat: fd.weatherLat,
            weatherLon: fd.weatherLon,
            nitrogenAnalysis: fd.nitrogenAnalysis,
            phosphorus: fd.phosphorus,
            potassium: fd.potassium,
            calcium: fd.calcium,
            magnesium: fd.magnesium,
            ph: fd.ph,
            cec: fd.cec,
            boron: fd.boron,
            zinc: fd.zinc,
            manganese: fd.manganese,
            copper: fd.copper,
            iron: fd.iron,
            sulfur: fd.sulfur,
            molybdenum: fd.molybdenum,
            baseSatK: fd.baseSatK,
            baseSatCa: fd.baseSatCa,
            baseSatMg: fd.baseSatMg,
        });
        if (cloudUser?.uid && activeFarm) {
            runCloudWrite(pushSoilAnalysisToCloud(cloudUser.uid, activeFarm, item));
        }
    };

    const handleUseFieldPassportInCalculator = (passport: SavedSoilAnalysis) => {
        const soilPatch: Partial<FormData> = {
            fieldName: passport.fieldName,
            ...(passport.fieldArea?.trim() ? { fieldArea: passport.fieldArea.trim() } : {}),
            ...(passport.currentCulture?.trim() ? { culture: passport.currentCulture.trim() } : {}),
            ...(passport.hybridName?.trim() ? { hybridName: passport.hybridName.trim() } : {}),
            ...(passport.sowingDate?.trim() ? { sowingDate: passport.sowingDate.trim() } : {}),
            ...(passport.soilType ? { soilType: passport.soilType } : {}),
            ...(passport.organicMatter !== undefined ? { organicMatter: passport.organicMatter } : {}),
            ...(passport.weatherLocation?.trim() ? { weatherLocation: passport.weatherLocation.trim() } : {}),
            ...(passport.weatherLat?.trim() ? { weatherLat: passport.weatherLat.trim() } : {}),
            ...(passport.weatherLon?.trim() ? { weatherLon: passport.weatherLon.trim() } : {}),
            nitrogenAnalysis: passport.nitrogenAnalysis,
            phosphorus: passport.phosphorus,
            potassium: passport.potassium,
            calcium: passport.calcium,
            magnesium: passport.magnesium,
            ph: passport.ph,
            cec: passport.cec,
            boron: passport.boron || '',
            zinc: passport.zinc || '',
            manganese: passport.manganese || '',
            copper: passport.copper || '',
            iron: passport.iron || '',
            sulfur: passport.sulfur || '',
            molybdenum: passport.molybdenum || '',
            baseSatK: passport.baseSatK || '',
            baseSatCa: passport.baseSatCa || '',
            baseSatMg: passport.baseSatMg || '',
        };
        copiedPlanCultureRef.current = null;
        setEditingReportId(null);
        setAnalysisMode('single');
        setActiveAnalysisIndex(0);
        setAnalyses(prev => {
            const next = [...prev];
            next[0] = { ...(next[0] || currentFormData), ...soilPatch };
            return next;
        });
        setCurrentStep(1);
        setMainView('calculator');
        pushHistory({ mainView: 'calculator', analysisMode: 'single', calculatorStep: 1 });
        showToast(
            language === 'uk'
                ? `Завантажено паспорт поля «${passport.fieldName}»`
                : `Loaded field passport "${passport.fieldName}"`,
            'success'
        );
    };

    const cloneReportSelections = (report: SavedReport): FertilizerSelections => {
        const deepClone = <T,>(val: T): T => JSON.parse(JSON.stringify(val));
        const restoredSpring: SpringFertilizer = report.springFertilizer
            ? deepClone(report.springFertilizer)
            : createInitialSpringFertilizer();
        const restoredN = report.manualMode
            ? (report.nitrogenFertilizer ?? '')
            : (report.nitrogenFertilizer || 'ammonium-nitrate');
        const restoredK = report.manualMode
            ? (report.potassiumFertilizer ?? '')
            : (report.potassiumFertilizer || 'potassium-sulfate');
        const restoredBasic: BasicFertilizerSelections = report.basicFertilizers
            ? deepClone(report.basicFertilizers)
            : {};
        const restoredAmendment = report.selectedAmendment || '';
        const restoredComplex: ComplexFertilizer = report.complexFertilizer
            ? deepClone(report.complexFertilizer)
            : createInitialComplexFertilizer();
        const restoredSpringRate = report.springFertilizerRate ?? null;

        let restoredFertRates: FertigationManualRates = report.fertigationRates
            ? deepClone(report.fertigationRates)
            : {};

        if (!report.manualMode && !report.fertigationRates && report.calculationType !== 'basic') {
            const isRainfed = isNonIrrigatedTopdressingCrop(report.formData.culture);
            if (isRainfed) {
                const np = calculateNonIrrigatedNitrogenPlan(restoredN);
                restoredFertRates = {
                    nitrogen: Math.round(np.physicalRateKgPerHa * 10) / 10,
                    manualOverrides: { nitrogen: true },
                };
            } else {
                const cKey = findScheduleKeyForCulture(report.formData.culture);
                const baseParams =
                    getEffectiveCultureParams(report.formData.culture, ratioSettings) ||
                    getEffectiveBaseCultureParams(report.formData.culture);
                const effParams =
                    baseParams && report.fertigationRatios
                        ? { ...baseParams, ...report.fertigationRatios }
                        : baseParams;
                if (effParams) {
                    let effNeeds = report.results.fertigation;
                    if (report.calculationType === 'full') {
                        const basicSup = calculateBasicSuppliedNutrients({
                            basicNeeds: report.results.basic,
                            formData: report.formData,
                            selectedAmendment: restoredAmendment,
                            complexFertilizer: restoredComplex,
                            basicFertilizers: restoredBasic,
                        });
                        const dynamicAdjusted = getAdjustedFertigationNeedsForFullMode(
                            report.results.fertigation,
                            report.results.basic,
                            getEffectiveSoilUtilization(ratioSettings),
                            basicSup,
                            report.formData.soilType
                        );
                        const basicSurp = calculateBasicSurplus(report.results.basic, basicSup);
                        effNeeds = subtractBasicSuppliedFromFertigationNeeds(dynamicAdjusted, basicSurp);
                    }
                    const carryover =
                        report.calculationType === 'full'
                            ? calculateBasicCarryoverToStarter({
                                  basicNeeds: report.results.basic,
                                  formData: report.formData,
                                  selectedAmendment: restoredAmendment,
                                  complexFertilizer: restoredComplex,
                                  basicFertilizers: restoredBasic,
                              })
                            : undefined;
                    const legacyPlan = calculateFertigationPlan({
                        initialNeeds: effNeeds,
                        cultureKey: cKey,
                        cultureParams: effParams,
                        springFertilizer: restoredSpring,
                        nitrogenFertilizer: restoredN,
                        potassiumFertilizer: restoredK,
                        manualRate: restoredSpringRate,
                        basicCarryover: carryover,
                    });
                    restoredFertRates = {
                        nitrogen:
                            legacyPlan.totals.nitrogen > 0.05
                                ? Math.round(legacyPlan.totals.nitrogen * 10) / 10
                                : null,
                        phosphorus:
                            legacyPlan.totals.phosphorus > 0.05
                                ? Math.round(legacyPlan.totals.phosphorus * 10) / 10
                                : null,
                        potassium:
                            legacyPlan.totals.potassium > 0.05
                                ? Math.round(legacyPlan.totals.potassium * 10) / 10
                                : null,
                        calcium:
                            legacyPlan.totals.calcium > 0.05
                                ? Math.round(legacyPlan.totals.calcium * 10) / 10
                                : null,
                        magnesium:
                            legacyPlan.totals.magnesium > 0.05
                                ? Math.round(legacyPlan.totals.magnesium * 10) / 10
                                : null,
                        manualOverrides: {
                            nitrogen: true,
                            phosphorus: true,
                            potassium: true,
                            calcium: true,
                            magnesium: true,
                        },
                    };
                }
            }
        }

        return {
            springFertilizer: restoredSpring,
            nitrogenFertilizer: restoredN,
            potassiumFertilizer: restoredK,
            basicFertilizers: restoredBasic,
            selectedAmendment: restoredAmendment,
            complexFertilizer: restoredComplex,
            springFertilizerRate: restoredSpringRate,
            fertigationRates: restoredFertRates,
        };
    };

    const handleCopyFieldToConstructor = (payload: CopyFieldToConstructorPayload) => {
        if (autoSaveTimerRef.current !== null) {
            window.clearTimeout(autoSaveTimerRef.current);
            autoSaveTimerRef.current = null;
        }
        pendingSaveFnRef.current = null;
        suppressNextAutoSaveRef.current = true;
        syncManualSavedOnLoadRef.current = false;
        setAutoSaveStatus('idle');
        setLastSavedTime(null);
        setManualSavedSig(null);
        setEditingReportId(null);

        if (payload.sourceType === 'report' && payload.report) {
            const sourceReport = payload.report;
            const clonedFormData: FormData = {
                ...INITIAL_FORM_DATA,
                ...sourceReport.formData,
                fieldName: payload.targetFieldName,
            };
            const clonedSelections = cloneReportSelections(sourceReport);
            const clonedResults: CalculationResults | null =
                calculateNutrientNeeds(clonedFormData, ratioSettings) ||
                (sourceReport.results ? JSON.parse(JSON.stringify(sourceReport.results)) : null);

            if (analysisMode === 'group') {
                setAnalyses(prev => {
                    const next = [...prev];
                    next[activeAnalysisIndex] = clonedFormData;
                    return next;
                });
                setGroupResults(prev => {
                    const next = [...prev];
                    next[activeAnalysisIndex] = clonedResults;
                    return next;
                });
                setGroupFertilizerSelections(prev => {
                    const next = [...prev];
                    next[activeAnalysisIndex] = clonedSelections;
                    return next;
                });
            } else {
                copiedPlanCultureRef.current = clonedFormData.culture || '';
                setAnalyses([clonedFormData]);
                setActiveAnalysisIndex(0);
                setResults(clonedResults);
                setGroupResults([]);
                setCalculationType(sourceReport.calculationType || 'full');
                setSpringFertilizer(clonedSelections.springFertilizer);
                setNitrogenFertilizer(clonedSelections.nitrogenFertilizer);
                setPotassiumFertilizer(clonedSelections.potassiumFertilizer);
                setBasicFertilizers(clonedSelections.basicFertilizers);
                setSelectedAmendment(clonedSelections.selectedAmendment);
                setComplexFertilizer(clonedSelections.complexFertilizer);
                setSpringFertilizerRate(clonedSelections.springFertilizerRate);
                setFertigationRates(clonedSelections.fertigationRates);
            }

            showToast(
                language === 'uk'
                    ? `Скопійовано всі дані поля «${sourceReport.formData.fieldName || payload.targetFieldName}» у конструктор`
                    : language === 'es'
                      ? `Todos los datos de "${sourceReport.formData.fieldName || payload.targetFieldName}" copiados al constructor`
                      : `Copied all data from "${sourceReport.formData.fieldName || payload.targetFieldName}" into constructor`,
                'success'
            );
            return;
        }

        if (payload.passport) {
            const passport = payload.passport;
            const clonedFormData: FormData = {
                ...INITIAL_FORM_DATA,
                irrigationMode: currentFormData.irrigationMode || defaultIrrigationMode,
                autoCalcMode: currentFormData.autoCalcMode || 'optimum',
                fieldName: payload.targetFieldName,
                fieldArea: passport.fieldArea?.trim() || '1',
                culture: passport.currentCulture?.trim() || '',
                hybridName: passport.hybridName?.trim() || '',
                sowingDate: passport.sowingDate?.trim() || '',
                soilType: passport.soilType || INITIAL_FORM_DATA.soilType,
                organicMatter: passport.organicMatter ?? '',
                weatherLocation: passport.weatherLocation?.trim() || '',
                weatherLat: passport.weatherLat?.trim() || '',
                weatherLon: passport.weatherLon?.trim() || '',
                nitrogenAnalysis: passport.nitrogenAnalysis,
                phosphorus: passport.phosphorus,
                potassium: passport.potassium,
                calcium: passport.calcium,
                magnesium: passport.magnesium,
                ph: passport.ph,
                cec: passport.cec,
                boron: passport.boron || '',
                zinc: passport.zinc || '',
                manganese: passport.manganese || '',
                copper: passport.copper || '',
                iron: passport.iron || '',
                sulfur: passport.sulfur || '',
                molybdenum: passport.molybdenum || '',
                baseSatK: passport.baseSatK || '',
                baseSatCa: passport.baseSatCa || '',
                baseSatMg: passport.baseSatMg || '',
            };

            copiedPlanCultureRef.current = null;
            if (analysisMode === 'group') {
                setAnalyses(prev => {
                    const next = [...prev];
                    next[activeAnalysisIndex] = clonedFormData;
                    return next;
                });
                setGroupResults(prev => {
                    const next = [...prev];
                    next[activeAnalysisIndex] = null;
                    return next;
                });
                setGroupFertilizerSelections(prev => {
                    const next = [...prev];
                    next[activeAnalysisIndex] = createInitialSelections();
                    return next;
                });
            } else {
                setAnalyses([clonedFormData]);
                setActiveAnalysisIndex(0);
                setResults(null);
                setGroupResults([]);
                setCalculationType('full');
                setSpringFertilizer(createInitialSpringFertilizer());
                setNitrogenFertilizer('ammonium-nitrate');
                setPotassiumFertilizer('');
                setBasicFertilizers({});
                setSelectedAmendment('');
                setComplexFertilizer(createInitialComplexFertilizer());
                setSpringFertilizerRate(null);
                setFertigationRates({});
            }

            showToast(
                language === 'uk'
                    ? `Скопійовано паспорт поля «${passport.fieldName}» у конструктор`
                    : language === 'es'
                      ? `Pasaporte del campo "${passport.fieldName}" copiado al constructor`
                      : `Copied field passport "${passport.fieldName}" into constructor`,
                'success'
            );
        }
    };

    const handleNext = () => {
        if (currentStep === 1 && analysisMode === 'group') {
            analyses.forEach((item, idx) => {
                if (idx !== activeAnalysisIndex) {
                    persistFieldPassportSilently(item);
                }
            });
        }
        const nextStep = currentStep + 1;
        setCurrentStep(nextStep);
        pushHistory({ mainView: 'calculator', analysisMode: analysisMode || 'single', calculatorStep: nextStep });
    };

    const handleBack = () => {
        const prevStep = Math.max(1, currentStep - 1);
        setCurrentStep(prevStep);
        pushHistory({ mainView: 'calculator', analysisMode: analysisMode || 'single', calculatorStep: prevStep });
    };

    const handleCalculate = () => {
        persistFieldPassportSilently(currentFormData);
        const computedResults = calculateNutrientNeeds(currentFormData, ratioSettings);
        const preserveCopiedPlan =
            copiedPlanCultureRef.current !== null &&
            copiedPlanCultureRef.current === (currentFormData.culture || '');

        if (!editingReportId) {
            suppressNextAutoSaveRef.current = true;
            syncManualSavedOnLoadRef.current = false;
            setAutoSaveStatus('idle');
            setLastSavedTime(null);
            setManualSavedSig(null);

            if (!preserveCopiedPlan) {
                copiedPlanCultureRef.current = null;
                if (computedResults) {
                    const optimized = optimizeNutritionSystem({
                        formData: currentFormData,
                        results: computedResults,
                        calculationType: 'full',
                        ratioSettings,
                        farmId: activeFarmId,
                        autoCalcMode: currentFormData.autoCalcMode || 'optimum',
                    });
                    setSelectedAmendment(optimized.selectedAmendment);
                    setComplexFertilizer(optimized.complexFertilizer);
                    setBasicFertilizers(optimized.basicFertilizers);
                    setSpringFertilizer(optimized.springFertilizer);
                    setSpringFertilizerRate(optimized.springFertilizerRate);
                    setNitrogenFertilizer(optimized.nitrogenFertilizer);
                    setPotassiumFertilizer(optimized.potassiumFertilizer);
                    setFertigationRates(optimized.fertigationRates);
                }
            }
        }
        setResults(computedResults);
        setGroupResults([]);
        setCalculationType('full');
        setCurrentStep(3);
        pushHistory({ mainView: 'calculator', analysisMode: analysisMode || 'single', calculatorStep: 3 });
    };

    const handleCalculateAll = () => {
        analyses.forEach(f => persistFieldPassportSilently(f));
        const allResults = analyses.map(f => calculateNutrientNeeds(f, ratioSettings));
        setGroupResults(allResults);

        setGroupFertilizerSelections(prev =>
            analyses.map((formItem, i) => {
                const existing = prev[i];
                const hasExistingSelection = Boolean(
                    existing &&
                        (existing.selectedAmendment ||
                            existing.complexFertilizer.enabled ||
                            Object.keys(existing.basicFertilizers || {}).length > 0 ||
                            existing.springFertilizer.enabled ||
                            (existing.nitrogenFertilizer && existing.nitrogenFertilizer !== 'ammonium-nitrate') ||
                            existing.potassiumFertilizer ||
                            existing.fertigationRates?.nitrogen != null ||
                            existing.fertigationRates?.potassium != null ||
                            existing.fertigationRates?.phosphorus != null ||
                            existing.fertigationRates?.calcium != null ||
                            existing.fertigationRates?.magnesium != null ||
                            (existing.fertigationRates?.topdressingItems?.length ?? 0) > 0)
                );
                if (hasExistingSelection) return existing!;
                const res = allResults[i];
                if (!res) return createInitialSelections();
                const optimized = optimizeNutritionSystem({
                    formData: formItem,
                    results: res,
                    calculationType: 'full',
                    ratioSettings,
                    farmId: activeFarmId,
                    autoCalcMode: formItem.autoCalcMode || 'optimum',
                });
                return {
                    springFertilizer: optimized.springFertilizer,
                    nitrogenFertilizer: optimized.nitrogenFertilizer,
                    potassiumFertilizer: optimized.potassiumFertilizer,
                    basicFertilizers: optimized.basicFertilizers,
                    selectedAmendment: optimized.selectedAmendment,
                    complexFertilizer: optimized.complexFertilizer,
                    springFertilizerRate: optimized.springFertilizerRate,
                    fertigationRates: optimized.fertigationRates,
                };
            })
        );

        setRecordedIndices(new Set(analyses.map((_, i) => i)));
        setResults(null);
        setCalculationType('full');
        setCurrentStep(3);
        pushHistory({ mainView: 'calculator', analysisMode: 'group', calculatorStep: 3 });
    };

    const handleSelectDefaultIrrigationMode = (mode: IrrigationMode) => {
        setDefaultIrrigationMode(mode);
        try {
            localStorage.setItem('agro-calc-irrigation-mode', mode);
        } catch {
            // ignore storage quota errors
        }
    };

    const resetConstructorState = (modeOverride?: IrrigationMode) => {
        const effectiveMode = modeOverride ?? defaultIrrigationMode;
        if (autoSaveTimerRef.current !== null) {
            window.clearTimeout(autoSaveTimerRef.current);
            autoSaveTimerRef.current = null;
        }
        pendingSaveFnRef.current = null;
        copiedPlanCultureRef.current = null;
        lastAutoSavedSigRef.current = '';
        suppressNextAutoSaveRef.current = true;
        syncManualSavedOnLoadRef.current = false;
        setAutoSaveStatus('idle');
        setLastSavedTime(null);
        setManualSavedSig(null);
        setCurrentStep(1);
        setAnalyses([{ ...INITIAL_FORM_DATA, irrigationMode: effectiveMode }]);
        setActiveAnalysisIndex(0);
        setResults(null);
        setGroupResults([]);
        setCalculationType('full');
        setEditingReportId(null);
        setSpringFertilizer(createInitialSpringFertilizer());
        setNitrogenFertilizer('ammonium-nitrate');
        setPotassiumFertilizer('');
        setBasicFertilizers({});
        setSelectedAmendment('');
        setComplexFertilizer(createInitialComplexFertilizer());
        setSpringFertilizerRate(null);
        setFertigationRates({});
        setRecordedIndices(new Set());
        setGroupFertilizerSelections([]);
        setPriceParseRequest(null);
        setSelectedReport(null);
        setIsMobileMenuOpen(false);
        setIsDbMenuOpen(false);
        setIsFarmMenuOpen(false);
    };

    const handleSelectFarm = (nextFarmId: string) => {
        setIsFarmMenuOpen(false);
        setIsMobileMenuOpen(false);
        if (nextFarmId === activeFarmId) return;
        const target = farmProfiles.find(f => f.id === nextFarmId);
        if (!target) return;

        saveActiveFarmId(nextFarmId);
        setActiveFarmId(nextFarmId);
        setFarmReportsState({
            farmId: nextFarmId,
            items: loadFarmReports(nextFarmId),
        });
        resetConstructorState();
        if (cloudUser?.uid) {
            runCloudWrite(pushWorkspaceMetaToCloud(cloudUser.uid, nextFarmId, language));
        }
        showToast(t('farmSwitchedToast', language, { name: target.name }), 'success');
    };

    const handleCreateFarm = (payload: { name: string; region?: string; notes?: string }) => {
        const newFarm: FarmProfile = {
            id: `farm-${Date.now()}`,
            name: payload.name,
            region: payload.region,
            notes: payload.notes,
            createdAt: new Date().toISOString(),
        };
        const nextProfiles = [...farmProfiles, newFarm];
        setFarmProfiles(nextProfiles);
        saveFarmProfiles(nextProfiles);
        initializeEmptyFarmStorage(newFarm.id);
        saveActiveFarmId(newFarm.id);
        setActiveFarmId(newFarm.id);
        setFarmReportsState({
            farmId: newFarm.id,
            items: [],
        });
        resetConstructorState();
        if (cloudUser?.uid) {
            runCloudWrite(
                pushFarmToCloud(cloudUser.uid, newFarm).then(() =>
                    pushWorkspaceMetaToCloud(cloudUser.uid, newFarm.id, language)
                )
            );
        }
        showToast(t('farmCreatedToast', language, { name: newFarm.name }), 'success');
    };

    const handleUpdateFarm = (
        farmId: string,
        payload: { name: string; region?: string; notes?: string }
    ) => {
        const nextProfiles = farmProfiles.map(p =>
            p.id === farmId
                ? { ...p, name: payload.name, region: payload.region, notes: payload.notes }
                : p
        );
        setFarmProfiles(nextProfiles);
        saveFarmProfiles(nextProfiles);
        const updated = nextProfiles.find(p => p.id === farmId);
        if (cloudUser?.uid && updated) {
            runCloudWrite(pushFarmToCloud(cloudUser.uid, updated));
        }
        showToast(t('farmUpdatedToast', language), 'success');
    };

    const handleDeleteFarm = (farmId: string) => {
        if (farmProfiles.length <= 1) return;
        const target = farmProfiles.find(p => p.id === farmId);
        const remaining = farmProfiles.filter(p => p.id !== farmId);
        setFarmProfiles(remaining);
        saveFarmProfiles(remaining);
        deleteFarmStorage(farmId);

        if (activeFarmId === farmId && remaining[0]) {
            const fallbackId = remaining[0].id;
            saveActiveFarmId(fallbackId);
            setActiveFarmId(fallbackId);
            setFarmReportsState({
                farmId: fallbackId,
                items: loadFarmReports(fallbackId),
            });
            resetConstructorState();
            if (cloudUser?.uid) {
                runCloudWrite(pushWorkspaceMetaToCloud(cloudUser.uid, fallbackId, language));
            }
        }
        if (cloudUser?.uid) {
            runCloudWrite(deleteFarmFromCloud(cloudUser.uid, farmId));
        }
        if (target) {
            showToast(t('farmDeletedToast', language, { name: target.name }), 'success');
        }
    };

    const openFarmModal = (mode: 'list' | 'create' = 'list', editFarmId: string | null = null) => {
        setIsFarmMenuOpen(false);
        setIsMobileMenuOpen(false);
        setInlineRenameFarmId(null);
        setFarmModalInitialMode(mode);
        setFarmModalInitialEditId(editFarmId);
        setIsFarmModalOpen(true);
    };

    const startInlineRenameFarm = (profile: FarmProfile) => {
        setInlineRenameFarmId(profile.id);
        setInlineRenameDraft(profile.name);
    };

    const cancelInlineRenameFarm = () => {
        setInlineRenameFarmId(null);
        setInlineRenameDraft('');
    };

    const submitInlineRenameFarm = (e: React.FormEvent, profile: FarmProfile) => {
        e.preventDefault();
        const trimmed = inlineRenameDraft.trim();
        if (!trimmed) return;
        handleUpdateFarm(profile.id, {
            name: trimmed,
            region: profile.region,
            notes: profile.notes,
        });
        setInlineRenameFarmId(null);
        setInlineRenameDraft('');
    };

    const startNewConstructor = () => {
        if (isOnboardingOpen) {
            try {
                localStorage.setItem(ONBOARDING_STORAGE_KEY, '1');
            } catch {
                // ignore storage errors
            }
            setIsOnboardingOpen(false);
        }
        resetConstructorState(defaultIrrigationMode);
        setAnalysisMode('single');
        setMainView('calculator');
        pushHistory({ mainView: 'calculator', analysisMode: 'single', calculatorStep: 1, selectedReportId: null });
    };

    const openCalculatorInMode = (mode: 'single' | 'group') => {
        if (mode === 'group' && analysisMode !== 'group') {
            setGroupFertilizerSelections(prev =>
                analyses.map((_, i) =>
                    prev[i] || {
                        springFertilizer,
                        nitrogenFertilizer,
                        potassiumFertilizer,
                        basicFertilizers,
                        selectedAmendment,
                        complexFertilizer,
                        springFertilizerRate,
                        fertigationRates,
                    }
                )
            );
            setGroupResults(analyses.map(a => calculateNutrientNeeds(a, ratioSettings)));
            setRecordedIndices(new Set(analyses.map((_, i) => i)));
        } else if (mode === 'single' && currentStep >= 3 && !results && analyses[0]?.culture && analyses[0]?.plannedYield) {
            setResults(calculateNutrientNeeds(analyses[0], ratioSettings));
        }
        setAnalysisMode(mode);
        setMainView('calculator');
        setPriceParseRequest(null);
        setIsMobileMenuOpen(false);
        setIsDbMenuOpen(false);
        setIsOnboardingOpen(false);
        pushHistory({ mainView: 'calculator', analysisMode: mode, calculatorStep: currentStep });
    };

    const openDatabaseTab = (tab: DatabaseTabId) => {
        flushPendingAutoSave();
        setPriceParseRequest(null);
        setDbInitialTab(tab);
        setMainView('databases');
        setIsDbMenuOpen(false);
        setIsMobileMenuOpen(false);
        setIsOnboardingOpen(false);
        pushHistory({ mainView: 'databases', dbTab: tab });
    };

    const openPriceParsingForTargets = (targets: PriceParseTarget[], label?: string) => {
        flushPendingAutoSave();
        setPriceParseRequest({
            targets,
            autoStart: true,
            label,
            nonce: Date.now(),
        });
        setDbInitialTab('prices');
        setMainView('databases');
        setIsDbMenuOpen(false);
        setIsMobileMenuOpen(false);
        pushHistory({ mainView: 'databases', dbTab: 'prices' });
    };

    const navigateTo = (view: MainView) => {
        if (view !== 'calculator') {
            flushPendingAutoSave();
        }
        const nextMode = view === 'calculator' && !analysisMode ? 'single' : analysisMode;
        if (view === 'calculator' && !analysisMode) {
            setAnalysisMode('single');
        }
        setPriceParseRequest(null);
        setMainView(view);
        setIsDbMenuOpen(false);
        setIsMobileMenuOpen(false);
        if (view !== 'landing') {
            setIsOnboardingOpen(false);
        }
        pushHistory({
            mainView: view,
            analysisMode: nextMode,
            ...(view === 'reports' ? { selectedReportId: null } : {}),
        });
    };

    const handleStartOnboardingTour = () => {
        setIsDbMenuOpen(false);
        setIsMobileMenuOpen(false);
        if (mainView !== 'landing') {
            navigateTo('landing');
        }
        window.scrollTo({ top: 0, behavior: 'smooth' });
        setIsOnboardingOpen(true);
    };

    const effectiveCulturesCount = useMemo(() => getEffectiveCultures().length, [cropRefVersion]);

    const currentCultureParams = useMemo(() => {
        return getEffectiveCultureParams(currentFormData.culture, ratioSettings) || getEffectiveBaseCultureParams(currentFormData.culture);
    }, [currentFormData.culture, ratioSettings, cropRefVersion]);

    const currentFertigationRatios = useMemo(() => {
        if (!currentCultureParams) return undefined;
        return {
            calciumFactor: currentCultureParams.calciumFactor,
            magnesiumFactor: currentCultureParams.magnesiumFactor,
        };
    }, [currentCultureParams]);

    const handleSaveRatioSettings = (next: FertigationRatioSettings) => {
        saveFertigationRatioSettings(next);
        setRatioSettings(next);
        if (results && analyses[activeAnalysisIndex]?.culture && analyses[activeAnalysisIndex]?.plannedYield) {
            setResults(calculateNutrientNeeds(analyses[activeAnalysisIndex], next));
        }
        if (groupResults.length > 0) {
            setGroupResults(analyses.map(a => calculateNutrientNeeds(a, next)));
        }
        showToast(t('settingsSavedToast', language), 'success');
    };

    const handleCropReferencesChange = (editedCropKey?: string, ratiosUpdated?: boolean) => {
        setCropRefVersion(v => v + 1);
        let nextRatioSettings = ratioSettings;
        if (ratiosUpdated) {
            if (editedCropKey) {
                nextRatioSettings = clearCropRatioOverride(ratioSettings, editedCropKey);
            } else {
                nextRatioSettings = {
                    ...ratioSettings,
                    perCrop: {},
                };
                saveFertigationRatioSettings(nextRatioSettings);
            }
            setRatioSettings(nextRatioSettings);
        }
        if (results && analyses[activeAnalysisIndex]?.culture && analyses[activeAnalysisIndex]?.plannedYield) {
            setResults(calculateNutrientNeeds(analyses[activeAnalysisIndex], nextRatioSettings));
        }
        if (groupResults.length > 0) {
            setGroupResults(analyses.map(a => calculateNutrientNeeds(a, nextRatioSettings)));
        }
        if (cloudUser?.uid) {
            runCloudWrite(pushCropReferenceToCloud(cloudUser.uid, loadCropReferenceStorage()));
        }
    };

    const currentReportSignature = useMemo(() => {
        if (!results || !calculationType) return '';
        return JSON.stringify({
            formData: currentFormData,
            results,
            calculationType,
            springFertilizer,
            nitrogenFertilizer,
            potassiumFertilizer,
            basicFertilizers,
            selectedAmendment,
            complexFertilizer,
            springFertilizerRate: springFertilizerRate ?? null,
            fertigationRates: fertigationRates || {},
            manualMode: true,
            fertigationRatios: currentFertigationRatios ?? null,
        });
    }, [
        currentFormData,
        results,
        calculationType,
        springFertilizer,
        nitrogenFertilizer,
        potassiumFertilizer,
        basicFertilizers,
        selectedAmendment,
        complexFertilizer,
        springFertilizerRate,
        fertigationRates,
        currentFertigationRatios,
    ]);

    const editingReport = useMemo(
        () =>
            editingReportId && analysisMode !== 'group'
                ? reports.find(r => r.id === editingReportId) || null
                : null,
        [editingReportId, analysisMode, reports]
    );

    const isCurrentSavedToHistory = useMemo(() => {
        if (!currentReportSignature || analysisMode === 'group') return false;
        const getReportSignature = (r: SavedReport) =>
            JSON.stringify({
                formData: r.formData,
                results: r.results,
                calculationType: r.calculationType,
                springFertilizer: r.springFertilizer || createInitialSpringFertilizer(),
                nitrogenFertilizer: r.manualMode ? (r.nitrogenFertilizer ?? '') : (r.nitrogenFertilizer || 'ammonium-nitrate'),
                potassiumFertilizer: r.manualMode ? (r.potassiumFertilizer ?? '') : (r.potassiumFertilizer || 'potassium-sulfate'),
                basicFertilizers: r.basicFertilizers || {},
                selectedAmendment: r.selectedAmendment || '',
                complexFertilizer: r.complexFertilizer || createInitialComplexFertilizer(),
                springFertilizerRate: r.springFertilizerRate ?? null,
                fertigationRates: r.fertigationRates || {},
                manualMode: Boolean(r.manualMode),
                fertigationRatios: r.fertigationRatios ?? null,
            });
        if (editingReport) {
            return getReportSignature(editingReport) === currentReportSignature;
        }
        return reports.some(r => getReportSignature(r) === currentReportSignature);
    }, [currentReportSignature, analysisMode, reports, editingReport]);

    const persistCurrentReport = (isAuto: boolean) => {
        if (!results || !calculationType) return;
        const freshResults =
            isAuto
                ? results
                : currentFormData.culture && currentFormData.plannedYield
                  ? calculateNutrientNeeds(currentFormData, ratioSettings) || results
                  : results;
        if (!isAuto && freshResults !== results) {
            setResults(freshResults);
        }

        const savedSig =
            freshResults === results
                ? currentReportSignature
                : JSON.stringify({
                      formData: currentFormData,
                      results: freshResults,
                      calculationType,
                      springFertilizer,
                      nitrogenFertilizer,
                      potassiumFertilizer,
                      basicFertilizers,
                      selectedAmendment,
                      complexFertilizer,
                      springFertilizerRate: springFertilizerRate ?? null,
                      fertigationRates: fertigationRates || {},
                      manualMode: true,
                      fertigationRatios: currentFertigationRatios ?? null,
                  });

        if (editingReport) {
            if (isCurrentSavedToHistory) {
                lastAutoSavedSigRef.current = savedSig;
                if (!isAuto) {
                    setManualSavedSig(savedSig);
                    triggerSaveConfirmation(true);
                }
                return;
            }
            const updatedReport: SavedReport = {
                id: editingReport.id,
                timestamp: new Date().toISOString(),
                formData: { ...currentFormData },
                results: freshResults,
                calculationType,
                springFertilizer,
                nitrogenFertilizer,
                potassiumFertilizer,
                basicFertilizers,
                selectedAmendment,
                complexFertilizer,
                springFertilizerRate,
                fertigationRates,
                manualMode: true,
                fertigationRatios: currentFertigationRatios,
            };
            lastAutoSavedSigRef.current = savedSig;
            setReports(prev => prev.map(r => (r.id === editingReport.id ? updatedReport : r)));
            if (cloudUser?.uid && activeFarm) {
                runCloudWrite(pushReportToCloud(cloudUser.uid, activeFarm, updatedReport));
            }
            if (!isAuto) {
                setManualSavedSig(savedSig);
            }
            triggerSaveConfirmation(true);
            return;
        }

        if (isCurrentSavedToHistory) {
            lastAutoSavedSigRef.current = savedSig;
            if (!isAuto) {
                setManualSavedSig(savedSig);
                triggerSaveConfirmation(false);
            }
            return;
        }
        const newReport: SavedReport = {
            id: Date.now().toString(),
            timestamp: new Date().toISOString(),
            formData: { ...currentFormData },
            results: freshResults,
            calculationType,
            springFertilizer,
            nitrogenFertilizer,
            potassiumFertilizer,
            basicFertilizers,
            selectedAmendment,
            complexFertilizer,
            springFertilizerRate,
            fertigationRates,
            manualMode: true,
            fertigationRatios: currentFertigationRatios,
        };
        lastAutoSavedSigRef.current = savedSig;
        setReports(prev => [newReport, ...prev]);
        setEditingReportId(newReport.id);
        if (cloudUser?.uid && activeFarm) {
            runCloudWrite(pushReportToCloud(cloudUser.uid, activeFarm, newReport));
        }
        if (!isAuto) {
            setManualSavedSig(savedSig);
        }
        triggerSaveConfirmation(false);
    };

    const handleSaveToHistory = () => {
        if (autoSaveTimerRef.current !== null) {
            window.clearTimeout(autoSaveTimerRef.current);
            autoSaveTimerRef.current = null;
        }
        pendingSaveFnRef.current = null;
        persistFieldPassportSilently(currentFormData);
        persistCurrentReport(false);
    };

    // Immediate auto-save whenever changes are made in the fertilizer constructor
    useEffect(() => {
        if (mainView !== 'calculator' || analysisMode === 'group' || !currentReportSignature) {
            return;
        }

        if (suppressNextAutoSaveRef.current) {
            lastAutoSavedSigRef.current = currentReportSignature;
            suppressNextAutoSaveRef.current = false;
            if (syncManualSavedOnLoadRef.current) {
                setManualSavedSig(currentReportSignature);
                syncManualSavedOnLoadRef.current = false;
            }
            return;
        }

        const shouldAutoSave = Boolean(editingReport) || currentStep === 3;
        if (!shouldAutoSave) return;

        if (currentReportSignature === lastAutoSavedSigRef.current || isCurrentSavedToHistory) {
            if (autoSaveTimerRef.current !== null) {
                window.clearTimeout(autoSaveTimerRef.current);
                autoSaveTimerRef.current = null;
            }
            pendingSaveFnRef.current = null;
            return;
        }

        setAutoSaveStatus('saving');
        pendingSaveFnRef.current = () => persistCurrentReport(true);

        if (autoSaveTimerRef.current !== null) {
            window.clearTimeout(autoSaveTimerRef.current);
        }
        autoSaveTimerRef.current = window.setTimeout(() => {
            autoSaveTimerRef.current = null;
            if (pendingSaveFnRef.current) {
                const fn = pendingSaveFnRef.current;
                pendingSaveFnRef.current = null;
                fn();
            }
        }, 1200);

        return () => {
            if (autoSaveTimerRef.current !== null) {
                window.clearTimeout(autoSaveTimerRef.current);
                autoSaveTimerRef.current = null;
            }
        };
    }, [
        mainView,
        analysisMode,
        currentStep,
        currentReportSignature,
        editingReport,
        isCurrentSavedToHistory,
    ]);

    const handleEditReport = (report: SavedReport) => {
        if (autoSaveTimerRef.current !== null) {
            window.clearTimeout(autoSaveTimerRef.current);
            autoSaveTimerRef.current = null;
        }
        pendingSaveFnRef.current = null;
        copiedPlanCultureRef.current = null;
        suppressNextAutoSaveRef.current = true;
        syncManualSavedOnLoadRef.current = true;
        setAutoSaveStatus('idle');
        setLastSavedTime(null);
        setManualSavedSig(null);

        const existsInSaved = reports.some(r => r.id === report.id);
        setEditingReportId(existsInSaved ? report.id : null);
        setMainView('calculator');
        setAnalysisMode('single');
        setAnalyses([{ ...report.formData }]);
        setActiveAnalysisIndex(0);
        setResults(report.results);
        setCalculationType('full');

        const restored = cloneReportSelections(report);
        setSpringFertilizer(restored.springFertilizer);
        setNitrogenFertilizer(restored.nitrogenFertilizer);
        setPotassiumFertilizer(restored.potassiumFertilizer);
        setBasicFertilizers(restored.basicFertilizers);
        setSelectedAmendment(restored.selectedAmendment);
        setComplexFertilizer(restored.complexFertilizer);
        setSpringFertilizerRate(restored.springFertilizerRate);
        setFertigationRates(restored.fertigationRates);
        setCurrentStep(3);
        setSelectedReport(null);
        pushHistory({ mainView: 'calculator', analysisMode: 'single', calculatorStep: 3, selectedReportId: null });
    };

    const handleStepperClick = (targetStep: number) => {
        if (targetStep === currentStep) return;
        if (targetStep >= 3 && analysisMode !== 'group' && currentFormData.culture && currentFormData.plannedYield) {
            setResults(calculateNutrientNeeds(currentFormData, ratioSettings));
            setCalculationType('full');
        }
        setCurrentStep(targetStep);
        pushHistory({ mainView: 'calculator', analysisMode: analysisMode || 'single', calculatorStep: targetStep });
    };

    const handleLoadProject = (project: AgroProject) => {
        suppressNextAutoSaveRef.current = true;
        setAutoSaveStatus('idle');
        setLastSavedTime(null);
        setMainView('calculator');
        setAnalysisMode(project.mode);
        setAnalyses(project.analyses);
        setActiveAnalysisIndex(project.activeAnalysisIndex);
        setCalculationType('full');

        if (project.mode === 'single') {
            const sel = project.selections[0];
            setSpringFertilizer(sel.springFertilizer);
            setNitrogenFertilizer(sel.nitrogenFertilizer ?? '');
            setPotassiumFertilizer(sel.potassiumFertilizer ?? '');
            setBasicFertilizers(sel.basicFertilizers);
            setSelectedAmendment(sel.selectedAmendment);
            setComplexFertilizer(sel.complexFertilizer);
            setSpringFertilizerRate(sel.springFertilizerRate);
            setFertigationRates(sel.fertigationRates || {});
            setResults(calculateNutrientNeeds(project.analyses[0], ratioSettings));
        } else {
            setGroupFertilizerSelections(
                project.selections.map(s => ({
                    ...s,
                    nitrogenFertilizer: s.nitrogenFertilizer ?? '',
                    potassiumFertilizer: s.potassiumFertilizer ?? '',
                    fertigationRates: s.fertigationRates || {},
                }))
            );
            const allResults = project.analyses.map(f => calculateNutrientNeeds(f, ratioSettings));
            setGroupResults(allResults);
            setRecordedIndices(new Set(project.analyses.map((_, i) => i)));
        }

        setCurrentStep(3);
        setSelectedReport(null);
        pushHistory({ mainView: 'calculator', analysisMode: project.mode, calculatorStep: 3, selectedReportId: null });
    };

    const handleRecordCalculation = () => {
        setRecordedIndices(prev => {
            const next = new Set(prev);
            if (next.has(activeAnalysisIndex)) next.delete(activeAnalysisIndex);
            else next.add(activeAnalysisIndex);
            return next;
        });
    };

    const handleContinue = () => {
        setAnalyses(prev => [...prev, { ...INITIAL_FORM_DATA, irrigationMode: currentFormData.irrigationMode || defaultIrrigationMode }]);
        setActiveAnalysisIndex(analyses.length);
        setCurrentStep(1);
        pushHistory({ mainView: 'calculator', analysisMode: analysisMode || 'single', calculatorStep: 1 });
    };

    const handleOpenSaveModal = () => setIsSaveModalOpen(true);

    const handleConfirmSave = (selectedIndices: number[]) => {
        const reportsToSave = selectedIndices.map(index => {
            const formData = analyses[index];
            const result = groupResults[index];
            const selections = groupFertilizerSelections[index];
            if (!formData || !result || !selections || !calculationType) return null;
            return {
                formData,
                results: result,
                calculationType,
                cultureParams: getEffectiveCultureParams(formData.culture, ratioSettings) || getEffectiveBaseCultureParams(formData.culture),
                springFertilizer: selections.springFertilizer,
                nitrogenFertilizer: selections.nitrogenFertilizer ?? '',
                potassiumFertilizer: selections.potassiumFertilizer ?? '',
                basicFertilizers: selections.basicFertilizers,
                selectedAmendment: selections.selectedAmendment,
                complexFertilizer: selections.complexFertilizer,
                springFertilizerRate: selections.springFertilizerRate,
                fertigationRates: selections.fertigationRates || {},
                manualMode: true,
                lang: language
            };
        }).filter(Boolean);

        if (reportsToSave.length > 0) generateXlsxReport(reportsToSave as any, language);
        setIsSaveModalOpen(false);
    };

    const analysisFertilizerTargets = useMemo(() => {
        const catalog = loadCatalogFromStorage();
        const savedSystems = reports.map(rep => savedReportToAnalysisSystem(rep, language));
        return extractSystemFertilizerTargets(savedSystems, catalog, language);
    }, [reports, language]);

    const tickerItems = useMemo(() => {
        const featured = loadCatalogFromStorage().slice(0, 10).map(item => ({
            id: item.id,
            category: CATEGORY_SHORT_LABELS[item.category]?.[loc] || item.category,
            name: item.name,
        }));
        return [...featured, ...featured];
    }, [loc]);

    const brandTitle = 'Frai';

    const dbMenuItems: { id: DatabaseTabId; label: string }[] = [
        { id: 'fields', label: loc === 'uk' ? 'Паспорт поля (аналізи ґрунту)' : loc === 'es' ? 'Pasaporte de parcela' : 'Field Passport (Soil)' },
        { id: 'stock', label: loc === 'uk' ? 'База залишків добрив' : loc === 'es' ? 'Inventario' : 'Stock Database' },
        { id: 'compatibility', label: loc === 'uk' ? 'База сумісності добрив' : loc === 'es' ? 'Compatibilidad' : 'Compatibility DB' },
        { id: 'prices', label: loc === 'uk' ? 'База цін та моніторинг' : loc === 'es' ? 'Precios y Monitoreo' : 'Prices & Monitoring' },
        { id: 'catalog', label: loc === 'uk' ? 'База всіх добрив' : loc === 'es' ? 'Todos los Fertilizantes' : 'All Fertilizers DB' },
    ];

    const navLinks: { id: Exclude<MainView, 'reports' | 'databases' | 'about'>; label: string }[] = [
        { id: 'landing', label: t('navHome', language) },
        { id: 'calculator', label: t('navConstructor', language) },
        { id: 'schedules', label: t('navSchedules', language) },
        { id: 'analysis', label: t('navAnalysis', language) },
        { id: 'reference', label: t('reference', language) },
    ];

    if (!authReady || !cloudUser) {
        return (
            <GoogleAuthGate
                brandTitle={brandTitle}
                customLogoUrl={customLogoUrl}
                isLoading={!authReady}
                isSigningIn={isCloudSyncing}
                authError={cloudSyncError}
                savedProfile={savedGoogleProfile}
                onSignIn={handleCloudSignIn}
                language={language}
                onChangeLanguage={setLanguage}
                theme={theme}
                onToggleTheme={toggleTheme}
            />
        );
    }

    return (
        <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 font-sans flex flex-col transition-colors duration-150">
            {isSaveModalOpen && (
                <SaveConfirmationModal
                    isOpen={isSaveModalOpen}
                    onClose={() => setIsSaveModalOpen(false)}
                    onConfirm={handleConfirmSave}
                    analyses={analyses}
                    recordedIndices={recordedIndices}
                    lang={language}
                />
            )}

            <SettingsModal
                isOpen={isSettingsOpen}
                onClose={() => setIsSettingsOpen(false)}
                settings={ratioSettings}
                onSave={handleSaveRatioSettings}
                lang={language}
            />

            <FarmProfilesModal
                isOpen={isFarmModalOpen}
                initialMode={farmModalInitialMode}
                initialEditFarmId={farmModalInitialEditId}
                profiles={farmProfiles}
                activeFarmId={activeFarm.id}
                onClose={() => {
                    setIsFarmModalOpen(false);
                    setFarmModalInitialEditId(null);
                }}
                onSelectFarm={handleSelectFarm}
                onCreateFarm={handleCreateFarm}
                onUpdateFarm={handleUpdateFarm}
                onDeleteFarm={handleDeleteFarm}
                lang={language}
            />

            <OnboardingGuide
                isOpen={isOnboardingOpen}
                onClose={() => setIsOnboardingOpen(false)}
                onStartCalculation={startNewConstructor}
                lang={language}
            />

            <input
                type="file"
                ref={fileInputRef}
                onChange={e => {
                    const file = e.target.files?.[0];
                    if (file) {
                        const reader = new FileReader();
                        reader.onloadend = () => {
                            const b64 = reader.result as string;
                            localStorage.setItem('custom-logo', b64);
                            setCustomLogoUrl(b64);
                        };
                        reader.readAsDataURL(file);
                    }
                }}
                accept="image/*"
                className="hidden"
            />
            <input
                type="file"
                ref={reportInputRef}
                onChange={e => {
                    const file = e.target.files?.[0];
                    if (file) {
                        const reader = new FileReader();
                        reader.onload = ev => {
                            try {
                                const data = JSON.parse(ev.target?.result as string);
                                if (data.type === 'project') {
                                    handleLoadProject(data as AgroProject);
                                } else if (!Array.isArray(data) && data.formData && data.results) {
                                    handleEditReport(data as SavedReport);
                                } else {
                                    const incomingList: SavedReport[] = Array.isArray(data) ? data : [data];
                                    setReports(prev => [...incomingList, ...prev]);
                                    if (cloudUser?.uid && activeFarm) {
                                        incomingList.forEach(rep => {
                                            if (rep && rep.id) {
                                                runCloudWrite(pushReportToCloud(cloudUser.uid, activeFarm, rep));
                                            }
                                        });
                                    }
                                    showToast(t('reportLoadSuccessOne', language), 'success');
                                }
                            } catch {
                                showToast(t('reportLoadError', language), 'error');
                            }
                        };
                        reader.readAsText(file);
                    }
                }}
                className="hidden"
            />

            {/* Top Navigation Header */}
            <header className="bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 sticky top-0 z-40 print:hidden">
                {/* Row 1: Brand Title + Utility Actions */}
                <div className="max-w-7xl mx-auto px-4 sm:px-6 min-h-[3.5rem] py-2 flex items-center justify-between gap-3">
                    {/* Left Back/Forward + Brand Zone */}
                    <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
                        <div
                            className="flex items-center gap-1 shrink-0"
                            role="group"
                            aria-label={loc === 'uk' ? 'Навігація назад і вперед' : 'Back and Forward navigation'}
                        >
                            <button
                                type="button"
                                onClick={handleHistoryBack}
                                disabled={!canGoBack}
                                title={loc === 'uk' ? 'Назад' : loc === 'es' ? 'Atrás' : 'Back'}
                                aria-label={loc === 'uk' ? 'Назад' : 'Back'}
                                className="h-8 w-8 inline-flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800/70 hover:border-slate-300 dark:hover:border-slate-600 disabled:opacity-35 disabled:cursor-not-allowed transition-colors"
                            >
                                <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.2}>
                                    <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
                                </svg>
                            </button>
                            <button
                                type="button"
                                onClick={handleHistoryForward}
                                disabled={!canGoForward}
                                title={loc === 'uk' ? 'Вперед' : loc === 'es' ? 'Adelante' : 'Forward'}
                                aria-label={loc === 'uk' ? 'Вперед' : 'Forward'}
                                className="h-8 w-8 inline-flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800/70 hover:border-slate-300 dark:hover:border-slate-600 disabled:opacity-35 disabled:cursor-not-allowed transition-colors"
                            >
                                <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.2}>
                                    <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
                                </svg>
                            </button>
                        </div>

                        <button
                            type="button"
                            onClick={() => navigateTo('landing')}
                            className="flex items-center gap-2.5 sm:gap-3 text-left min-w-0 group"
                        >
                            {customLogoUrl ? (
                                <img src={customLogoUrl} alt="" className="h-9 w-9 rounded-xl object-cover border border-slate-200 dark:border-slate-800 shrink-0" />
                            ) : (
                                <span className="h-9 w-9 rounded-xl bg-emerald-600 text-white flex items-center justify-center shrink-0 shadow-xs">
                                    <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" viewBox="0 0 24 24" fill="currentColor">
                                        <path d="M12 2L4 5.5v6.09c0 5.05 3.41 9.76 8 10.91 4.59-1.15 8-5.86 8-10.91V5.5L12 2zm3.2 7.2c-.3 2.5-1.7 4.4-4.2 5-.4.1-.8-.3-.7-.7.6-2.5 2.5-3.9 4.9-4.3z" />
                                    </svg>
                                </span>
                            )}
                            <span className="text-sm sm:text-base lg:text-lg font-bold text-slate-900 dark:text-slate-100 leading-tight tracking-tight lg:whitespace-nowrap group-hover:text-emerald-700 dark:group-hover:text-emerald-300 transition-colors">
                                {brandTitle}
                            </span>
                        </button>
                    </div>

                    {/* Right Utility Zone */}
                    <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
                        <button
                            type="button"
                            data-tour="header-saved"
                            onClick={() => {
                                setSelectedReport(null);
                                navigateTo('reports');
                            }}
                            aria-label={t('viewReportsAria', language)}
                            className={`inline-flex items-center gap-1.5 sm:gap-2 px-2.5 sm:px-3.5 py-1.5 rounded-xl border text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap shrink-0 ${
                                mainView === 'reports'
                                    ? 'border-emerald-600 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300'
                                    : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800/70'
                            }`}
                        >
                            <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4 sm:hidden text-slate-600 dark:text-slate-300" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                <path strokeLinecap="round" strokeLinejoin="round" d="M5 5a2 2 0 012-2h10a2 2 0 012 2v16l-7-3.5L5 21V5z" />
                            </svg>
                            <span className="hidden sm:inline">{t('savedPillLabel', language)}</span>
                            <span className="hidden sm:inline text-slate-400">·</span>
                            <span className="text-emerald-700 dark:text-emerald-400 font-bold tabular-nums">{reports.length}</span>
                        </button>

                        <AdminVisitorCounter
                            user={cloudUser}
                            lang={language}
                            refreshSignal={visitorRefreshSignal}
                        />

                        <CloudSyncButton
                            user={cloudUser}
                            authReady={authReady}
                            isSyncing={isCloudSyncing}
                            syncError={cloudSyncError}
                            lastSummary={cloudSyncSummary}
                            onSignIn={handleCloudSignIn}
                            onSignOut={handleCloudSignOut}
                            onManualSync={async () => {
                                if (cloudUser?.uid) await runCloudSync(cloudUser.uid, true);
                            }}
                            lang={language}
                        />

                        <button
                            type="button"
                            onClick={() => setIsSettingsOpen(true)}
                            title={t('settingsButton', language)}
                            aria-label={t('settingsButton', language)}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800/70 hover:border-slate-300 dark:hover:border-slate-600 text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
                        >
                            <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4 text-slate-600 dark:text-slate-300" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                <path strokeLinecap="round" strokeLinejoin="round" d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z" />
                                <path strokeLinecap="round" strokeLinejoin="round" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                            </svg>
                            <span className="hidden md:inline">{t('settingsButton', language)}</span>
                        </button>

                        <button
                            type="button"
                            onClick={toggleTheme}
                            title={
                                theme === 'dark'
                                    ? loc === 'uk'
                                        ? 'Денний режим'
                                        : loc === 'es'
                                          ? 'Modo claro'
                                          : 'Light mode'
                                    : loc === 'uk'
                                      ? 'Нічний режим'
                                      : loc === 'es'
                                        ? 'Modo nocturno'
                                        : 'Dark mode'
                            }
                            aria-label={
                                theme === 'dark'
                                    ? loc === 'uk'
                                        ? 'Увімкнути денний режим'
                                        : 'Switch to light mode'
                                    : loc === 'uk'
                                      ? 'Увімкнути нічний режим'
                                      : 'Switch to dark mode'
                            }
                            aria-pressed={theme === 'dark'}
                            className="h-8 w-8 inline-flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-amber-300 hover:bg-slate-50 dark:hover:bg-slate-800 hover:border-slate-300 dark:hover:border-slate-600 transition-colors shrink-0 cursor-pointer"
                        >
                            {theme === 'dark' ? (
                                <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                    <path strokeLinecap="round" strokeLinejoin="round" d="M12 3v1m0 16v1m9-9h-1M4 12H3m15.364 6.364l-.707-.707M6.343 6.343l-.707-.707m12.728 0l-.707.707M6.343 17.657l-.707.707M16 12a4 4 0 11-8 0 4 4 0 018 0z" />
                                </svg>
                            ) : (
                                <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                    <path strokeLinecap="round" strokeLinejoin="round" d="M20.354 15.354A9 9 0 018.646 3.646 9.003 9.003 0 0012 21a9.003 9.003 0 008.354-5.646z" />
                                </svg>
                            )}
                        </button>

                        <select
                            aria-label="Language"
                            value={language}
                            onChange={e => setLanguage(e.target.value as Language)}
                            className="px-2 sm:px-2.5 py-1.5 text-xs font-bold uppercase bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-700 dark:text-slate-200 hover:border-slate-300 dark:hover:border-slate-600 focus:outline-none cursor-pointer"
                        >
                            <option value="uk">UA</option>
                            <option value="en">EN</option>
                            <option value="es">ES</option>
                        </select>

                        <button
                            type="button"
                            onClick={() => setIsMobileMenuOpen(prev => !prev)}
                            aria-label="Menu"
                            className="lg:hidden p-2 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                        >
                            <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                <path strokeLinecap="round" strokeLinejoin="round" d={isMobileMenuOpen ? 'M6 18L18 6M6 6l12 12' : 'M4 6h16M4 12h16M4 18h16'} />
                            </svg>
                        </button>
                    </div>
                </div>

                {/* Row 2: Desktop Primary Navigation Bar */}
                <div className="hidden lg:block border-t border-slate-100 dark:border-slate-800/80 bg-slate-50/50 dark:bg-slate-800/45">
                    <div className="max-w-7xl mx-auto px-4 sm:px-6 h-10 flex items-center justify-between gap-4">
                        <nav className="flex items-center gap-5 xl:gap-6 h-full">
                            {/* Home Link */}
                            <button
                                type="button"
                                onClick={() => navigateTo('landing')}
                                className={`h-full inline-flex items-center text-sm font-semibold border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                                    mainView === 'landing'
                                        ? 'border-emerald-600 text-emerald-800 dark:text-emerald-300'
                                        : 'border-transparent text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                                }`}
                            >
                                {t('navHome', language)}
                            </button>

                            {/* Active Farm Switcher Dropdown (placed right of Home) */}
                            <div ref={farmMenuRef} className="relative h-full flex items-center shrink-0">
                                <button
                                    type="button"
                                    onClick={() => setIsFarmMenuOpen(prev => !prev)}
                                    aria-expanded={isFarmMenuOpen}
                                    aria-haspopup="menu"
                                    title={`${t('farmLabel', language)}: ${activeFarm?.name || ''}`}
                                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                                        isFarmMenuOpen
                                            ? 'border-emerald-500 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-900 dark:text-emerald-200'
                                            : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 hover:border-emerald-300 dark:hover:border-emerald-700/80 hover:bg-emerald-50/40 dark:hover:bg-emerald-950/60'
                                    }`}
                                >
                                    <svg
                                        xmlns="http://www.w3.org/2000/svg"
                                        className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400 shrink-0"
                                        fill="none"
                                        viewBox="0 0 24 24"
                                        stroke="currentColor"
                                        strokeWidth={2}
                                    >
                                        <path
                                            strokeLinecap="round"
                                            strokeLinejoin="round"
                                            d="M3 21h18M5 21V7l7-4 7 4v14M9 21v-6h6v6"
                                        />
                                    </svg>
                                    <span className="max-w-[140px] xl:max-w-[190px] truncate">
                                        {activeFarm?.name}
                                    </span>
                                    <svg
                                        xmlns="http://www.w3.org/2000/svg"
                                        className={`h-3.5 w-3.5 text-slate-400 transition-transform shrink-0 ${isFarmMenuOpen ? 'rotate-180' : ''}`}
                                        fill="none"
                                        viewBox="0 0 24 24"
                                        stroke="currentColor"
                                        strokeWidth={2.2}
                                    >
                                        <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
                                    </svg>
                                </button>

                                {isFarmMenuOpen && (
                                    <div
                                        role="menu"
                                        className="absolute left-0 top-full mt-1 w-72 max-w-[calc(100vw-2rem)] bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-lg py-1.5 z-50"
                                    >
                                        <div className="px-3.5 py-2 border-b border-slate-100 dark:border-slate-800/80 flex items-center justify-between">
                                            <span className="text-xs font-bold text-slate-700 dark:text-slate-200">
                                                {t('farmProfilesTitle', language)}
                                            </span>
                                            <span className="text-xs text-slate-400 tabular-nums">
                                                {farmProfiles.length}
                                            </span>
                                        </div>
                                        <div className="max-h-72 overflow-y-auto py-1">
                                            {farmProfiles.map(profile => {
                                                const isCurrent = profile.id === activeFarm?.id;
                                                const isPrimary = profile.id === DEFAULT_FARM_ID;
                                                const isRenamingThis = inlineRenameFarmId === profile.id;

                                                if (isRenamingThis) {
                                                    return (
                                                        <form
                                                            key={profile.id}
                                                            onSubmit={(e) => submitInlineRenameFarm(e, profile)}
                                                            className="px-3 py-2 bg-emerald-50/60 dark:bg-emerald-950/40 border-y border-emerald-200 dark:border-emerald-800/70 space-y-2"
                                                        >
                                                            <label className="block text-[11px] font-semibold text-emerald-900 dark:text-emerald-200">
                                                                {isPrimary
                                                                    ? loc === 'uk'
                                                                        ? 'Назва основного господарства'
                                                                        : loc === 'es'
                                                                          ? 'Nombre de la explotación principal'
                                                                          : 'Primary farm name'
                                                                    : loc === 'uk'
                                                                      ? 'Нова назва господарства'
                                                                      : loc === 'es'
                                                                        ? 'Nuevo nombre'
                                                                        : 'New farm name'}
                                                            </label>
                                                            <input
                                                                type="text"
                                                                value={inlineRenameDraft}
                                                                onChange={(e) => setInlineRenameDraft(e.target.value)}
                                                                onKeyDown={(e) => {
                                                                    if (e.key === 'Escape') {
                                                                        e.stopPropagation();
                                                                        cancelInlineRenameFarm();
                                                                    }
                                                                }}
                                                                placeholder={t('farmNamePlaceholder', language)}
                                                                autoFocus
                                                                className="w-full px-2.5 py-1.5 text-xs bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-emerald-300 dark:border-emerald-700 rounded-md focus:outline-none focus:ring-2 focus:ring-emerald-500"
                                                            />
                                                            <div className="flex items-center justify-end gap-1.5">
                                                                <button
                                                                    type="button"
                                                                    onClick={cancelInlineRenameFarm}
                                                                    className="px-2.5 py-1 text-[11px] font-semibold text-slate-600 dark:text-slate-300 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                                                                >
                                                                    {t('farmCancelButton', language)}
                                                                </button>
                                                                <button
                                                                    type="submit"
                                                                    disabled={!inlineRenameDraft.trim()}
                                                                    className="px-2.5 py-1 text-[11px] font-semibold text-white bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 rounded-md cursor-pointer"
                                                                >
                                                                    {t('farmSaveButton', language)}
                                                                </button>
                                                            </div>
                                                        </form>
                                                    );
                                                }

                                                return (
                                                    <div
                                                        key={profile.id}
                                                        className={`flex items-center justify-between gap-1 px-2 py-0.5 transition-colors ${
                                                            isCurrent
                                                                ? 'bg-emerald-50 dark:bg-emerald-950/40'
                                                                : 'hover:bg-slate-50 dark:hover:bg-slate-800/70'
                                                        }`}
                                                    >
                                                        <button
                                                            type="button"
                                                            role="menuitem"
                                                            onClick={() => handleSelectFarm(profile.id)}
                                                            className={`flex-1 min-w-0 text-left px-1.5 py-1.5 text-sm flex items-center justify-between gap-2 cursor-pointer ${
                                                                isCurrent
                                                                    ? 'text-emerald-800 dark:text-emerald-300 font-semibold'
                                                                    : 'text-slate-700 dark:text-slate-200 font-medium'
                                                            }`}
                                                        >
                                                            <div className="min-w-0">
                                                                <div className="flex items-center gap-1.5">
                                                                    <span className="truncate">{profile.name}</span>
                                                                    {isPrimary && (
                                                                        <span className="shrink-0 text-[10px] font-semibold px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400">
                                                                            {loc === 'uk' ? 'Основне' : loc === 'es' ? 'Ppal.' : 'Main'}
                                                                        </span>
                                                                    )}
                                                                </div>
                                                                {profile.region && (
                                                                    <div className="text-xs text-slate-500 dark:text-slate-400 font-normal truncate">
                                                                        {profile.region}
                                                                    </div>
                                                                )}
                                                            </div>
                                                            {isCurrent && (
                                                                <svg
                                                                    xmlns="http://www.w3.org/2000/svg"
                                                                    className="h-4 w-4 text-emerald-600 dark:text-emerald-400 shrink-0"
                                                                    fill="none"
                                                                    viewBox="0 0 24 24"
                                                                    stroke="currentColor"
                                                                    strokeWidth={2.4}
                                                                >
                                                                    <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                                                                </svg>
                                                            )}
                                                        </button>
                                                        <button
                                                            type="button"
                                                            onClick={(e) => {
                                                                e.stopPropagation();
                                                                startInlineRenameFarm(profile);
                                                            }}
                                                            title={
                                                                loc === 'uk'
                                                                    ? 'Змінити назву господарства'
                                                                    : loc === 'es'
                                                                      ? 'Cambiar nombre'
                                                                      : 'Rename farm'
                                                            }
                                                            aria-label={
                                                                loc === 'uk'
                                                                    ? `Змінити назву: ${profile.name}`
                                                                    : `Rename: ${profile.name}`
                                                            }
                                                            className="p-1.5 rounded-md text-slate-400 hover:text-emerald-700 dark:hover:text-emerald-300 hover:bg-emerald-100/60 dark:hover:bg-emerald-900/40 transition-colors shrink-0 cursor-pointer"
                                                        >
                                                            <svg
                                                                xmlns="http://www.w3.org/2000/svg"
                                                                className="h-3.5 w-3.5"
                                                                fill="none"
                                                                viewBox="0 0 24 24"
                                                                stroke="currentColor"
                                                                strokeWidth={2}
                                                            >
                                                                <path
                                                                    strokeLinecap="round"
                                                                    strokeLinejoin="round"
                                                                    d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z"
                                                                />
                                                            </svg>
                                                        </button>
                                                    </div>
                                                );
                                            })}
                                        </div>
                                        <div className="border-t border-slate-100 dark:border-slate-800/80 mt-1 pt-1 px-1.5 space-y-0.5">
                                            {(() => {
                                                const primaryFarm =
                                                    farmProfiles.find(p => p.id === DEFAULT_FARM_ID) || farmProfiles[0];
                                                if (!primaryFarm) return null;
                                                return (
                                                    <button
                                                        type="button"
                                                        onClick={() => startInlineRenameFarm(primaryFarm)}
                                                        className="w-full text-left px-2.5 py-2 rounded-lg text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800/70 transition-colors flex items-center gap-2 cursor-pointer"
                                                    >
                                                        <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4 text-emerald-600 dark:text-emerald-400 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                                            <path strokeLinecap="round" strokeLinejoin="round" d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" />
                                                        </svg>
                                                        <span>
                                                            {loc === 'uk'
                                                                ? 'Назва основного господарства'
                                                                : loc === 'es'
                                                                  ? 'Nombre de la explotación principal'
                                                                  : 'Rename Primary Farm'}
                                                        </span>
                                                    </button>
                                                );
                                            })()}
                                            <button
                                                type="button"
                                                onClick={() => openFarmModal('create')}
                                                className="w-full text-left px-2.5 py-2 rounded-lg text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/60 transition-colors flex items-center gap-2 cursor-pointer"
                                            >
                                                <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.2}>
                                                    <path strokeLinecap="round" strokeLinejoin="round" d="M12 4v16m8-8H4" />
                                                </svg>
                                                <span>{t('farmAddNewButton', language)}</span>
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => openFarmModal('list')}
                                                className="w-full text-left px-2.5 py-2 rounded-lg text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/70 transition-colors flex items-center gap-2 cursor-pointer"
                                            >
                                                <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4 text-slate-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                                    <path strokeLinecap="round" strokeLinejoin="round" d="M12 6V4m0 2a2 2 0 100 4m0-4a2 2 0 110 4m-6 8a2 2 0 100-4m0 4a2 2 0 110-4m0 4v2m0-6V4m6 6v10m6-2a2 2 0 100-4m0 4a2 2 0 110-4m0 4v2m0-6V4" />
                                                </svg>
                                                <span>{t('farmManageButton', language)}</span>
                                            </button>
                                        </div>
                                    </div>
                                )}
                            </div>

                            {navLinks.filter(link => link.id !== 'landing').map(link => {
                                const isActive = mainView === link.id;
                                return (
                                    <button
                                        key={link.id}
                                        type="button"
                                        onClick={() => navigateTo(link.id)}
                                        className={`h-full inline-flex items-center text-sm font-semibold border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                                            isActive
                                                ? 'border-emerald-600 text-emerald-800 dark:text-emerald-300'
                                                : 'border-transparent text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                                        }`}
                                    >
                                        {link.label}
                                    </button>
                                );
                            })}

                            {/* Databases Dropdown */}
                            <div
                                ref={dbMenuRef}
                                data-tour="nav-databases"
                                className="relative h-full flex items-center"
                                onMouseEnter={handleDbMenuMouseEnter}
                                onMouseLeave={handleDbMenuMouseLeave}
                            >
                                <button
                                    type="button"
                                    onClick={() => setIsDbMenuOpen(prev => !prev)}
                                    aria-expanded={isDbMenuOpen}
                                    aria-haspopup="menu"
                                    className={`h-full inline-flex items-center gap-1.5 text-sm font-semibold border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                                        mainView === 'databases'
                                            ? 'border-emerald-600 text-emerald-800 dark:text-emerald-300'
                                            : 'border-transparent text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                                    }`}
                                >
                                    <span>{t('databases', language)}</span>
                                    <svg xmlns="http://www.w3.org/2000/svg" className={`h-4 w-4 transition-transform ${isDbMenuOpen ? 'rotate-180' : ''}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                        <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
                                    </svg>
                                </button>

                                {isDbMenuOpen && (
                                    <div className="absolute left-0 top-full pt-1 w-64 z-50">
                                        <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-lg py-1.5">
                                            {dbMenuItems.map(item => (
                                                <button
                                                    key={item.id}
                                                    type="button"
                                                    onClick={() => openDatabaseTab(item.id)}
                                                    className={`w-full text-left px-4 py-2.5 text-sm transition-colors flex items-center justify-between ${
                                                        mainView === 'databases' && dbInitialTab === item.id
                                                            ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 font-semibold'
                                                            : 'text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800/70 font-medium'
                                                    }`}
                                                >
                                                    <span>{item.label}</span>
                                                </button>
                                            ))}
                                        </div>
                                    </div>
                                )}
                            </div>

                            <button
                                type="button"
                                onClick={() => navigateTo('about')}
                                className={`h-full inline-flex items-center text-sm font-semibold border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                                    mainView === 'about'
                                        ? 'border-emerald-600 text-emerald-800 dark:text-emerald-300'
                                        : 'border-transparent text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                                }`}
                            >
                                {t('navAbout', language)}
                            </button>
                        </nav>

                        <button
                            type="button"
                            data-tour="nav-guide"
                            onClick={handleStartOnboardingTour}
                            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                                isOnboardingOpen
                                    ? 'border-emerald-500 bg-emerald-600 text-white'
                                    : 'border-emerald-200 dark:border-emerald-800/70 bg-emerald-50/70 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-100/70 dark:hover:bg-emerald-900/60 hover:border-emerald-300 dark:hover:border-emerald-700/80'
                            }`}
                        >
                            <svg xmlns="http://www.w3.org/2000/svg" className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.2}>
                                <path strokeLinecap="round" strokeLinejoin="round" d="M14.752 11.168l-3.197-2.132A1 1 0 0010 9.87v4.263a1 1 0 001.555.832l3.197-2.132a1 1 0 000-1.664z" />
                                <path strokeLinecap="round" strokeLinejoin="round" d="M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                            </svg>
                            <span>{loc === 'uk' ? 'Гід' : loc === 'es' ? 'Guía' : 'Guide'}</span>
                        </button>
                    </div>
                </div>

                {/* Mobile Drawer */}
                {isMobileMenuOpen && (
                    <div className="lg:hidden border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-3 space-y-1">
                        <button
                            type="button"
                            onClick={() => navigateTo('landing')}
                            className={`w-full text-left px-3 py-2 rounded-lg text-sm font-semibold ${
                                mainView === 'landing' ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400' : 'text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800/70'
                            }`}
                        >
                            {t('navHome', language)}
                        </button>
                        <div className="px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-800 space-y-1.5">
                            <div className="flex items-center justify-between gap-2">
                                <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                                    {t('farmLabel', language)}
                                </span>
                                <div className="flex items-center gap-3">
                                    <button
                                        type="button"
                                        onClick={() => {
                                            setIsMobileMenuOpen(false);
                                            const primaryFarm =
                                                farmProfiles.find(p => p.id === DEFAULT_FARM_ID) || activeFarm;
                                            openFarmModal('list', primaryFarm?.id || null);
                                        }}
                                        className="text-xs font-semibold text-slate-600 dark:text-slate-300 hover:underline"
                                    >
                                        {loc === 'uk' ? 'Змінити назву' : loc === 'es' ? 'Renombrar' : 'Rename'}
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => {
                                            setIsMobileMenuOpen(false);
                                            openFarmModal('list');
                                        }}
                                        className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:underline"
                                    >
                                        {t('farmManageButton', language)}
                                    </button>
                                </div>
                            </div>
                            <select
                                aria-label={t('farmLabel', language)}
                                value={activeFarm?.id || ''}
                                onChange={(e) => {
                                    handleSelectFarm(e.target.value);
                                    setIsMobileMenuOpen(false);
                                }}
                                className="w-full px-2.5 py-1.5 text-sm font-semibold text-slate-900 dark:text-slate-100 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500"
                            >
                                {farmProfiles.map(profile => (
                                    <option key={profile.id} value={profile.id}>
                                        {profile.name}
                                    </option>
                                ))}
                            </select>
                        </div>
                        {navLinks.filter(link => link.id !== 'landing').map(link => (
                            <button
                                key={link.id}
                                type="button"
                                onClick={() => navigateTo(link.id)}
                                className={`w-full text-left px-3 py-2 rounded-lg text-sm font-semibold ${
                                    mainView === link.id ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400' : 'text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800/70'
                                }`}
                            >
                                {link.label}
                            </button>
                        ))}
                        <div className="pt-2 mt-2 border-t border-slate-100 dark:border-slate-800/80">
                            <div className="px-3 py-1 text-xs font-semibold text-slate-400 uppercase">{t('databases', language)}</div>
                            {dbMenuItems.map(item => (
                                <button
                                    key={item.id}
                                    type="button"
                                    onClick={() => openDatabaseTab(item.id)}
                                    className="w-full text-left px-3 py-2 rounded-lg text-sm text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800/70"
                                >
                                    {item.label}
                                </button>
                            ))}
                        </div>
                        <div className="pt-2 mt-2 border-t border-slate-100 dark:border-slate-800/80 space-y-1">
                            <button
                                type="button"
                                onClick={() => navigateTo('about')}
                                className={`w-full text-left px-3 py-2 rounded-lg text-sm font-semibold ${
                                    mainView === 'about' ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400' : 'text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800/70'
                                }`}
                            >
                                {t('navAbout', language)}
                            </button>
                            <button
                                type="button"
                                onClick={handleStartOnboardingTour}
                                className="w-full text-left px-3 py-2 rounded-lg text-sm font-semibold text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/60"
                            >
                                {loc === 'uk' ? 'Гід' : loc === 'es' ? 'Guía' : 'Guide'}
                            </button>
                        </div>
                    </div>
                )}
            </header>

            {/* Sub-header Workspace Bar: Top Fertilizers Ticker */}
            <div className="bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 print:hidden">
                <div className="max-w-7xl mx-auto px-4 sm:px-6 h-10 flex items-center gap-4">
                    <div className="hidden md:block text-xs font-semibold text-slate-500 dark:text-slate-400 border-r border-slate-200 dark:border-slate-800 pr-4 whitespace-nowrap shrink-0">
                        {loc === 'uk' ? 'ТОП добрива' : loc === 'es' ? 'TOP fertilizantes' : 'TOP Fertilizers'}
                    </div>
                    <div className="ticker-wrapper flex-1 overflow-hidden min-w-0">
                        <div className={`ticker-track items-center gap-8 ${isTickerPaused ? 'paused' : ''}`}>
                            {tickerItems.map((item, idx) => (
                                <button
                                    key={`${item.id}-${idx}`}
                                    type="button"
                                    onClick={() => openDatabaseTab('catalog')}
                                    className="inline-flex items-center gap-2 text-xs whitespace-nowrap hover:opacity-80 transition-opacity shrink-0"
                                >
                                    <span className="text-amber-600 dark:text-amber-400 font-medium">{item.category}</span>
                                    <span className="text-slate-300 dark:text-slate-600">·</span>
                                    <span className="font-semibold text-slate-800 dark:text-slate-100">{item.name}</span>
                                    <span className="text-slate-400">↗</span>
                                </button>
                            ))}
                        </div>
                    </div>
                    <button
                        type="button"
                        onClick={() => setIsTickerPaused(p => !p)}
                        title={isTickerPaused ? (loc === 'uk' ? 'Продовжити стрічку' : 'Resume') : (loc === 'uk' ? 'Пауза стрічки' : 'Pause')}
                        aria-label={isTickerPaused ? 'Resume ticker' : 'Pause ticker'}
                        className="pl-3 border-l border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-100 text-xs font-mono font-bold shrink-0 py-1"
                    >
                        {isTickerPaused ? '▶' : 'II'}
                    </button>
                </div>
            </div>

            {/* Floating Save Confirmation Toast (always visible regardless of scroll) */}
            {saveConfirmBanner && (
                <div
                    role="status"
                    aria-live="polite"
                    className="fixed top-16 right-4 z-50 flex items-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-700 text-white shadow-lg border border-emerald-600 text-xs sm:text-sm font-semibold print:hidden"
                >
                    <svg className="h-4 w-4 shrink-0 text-emerald-200" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
                        <path
                            fillRule="evenodd"
                            d="M16.704 5.29a1 1 0 010 1.42l-7.5 7.5a1 1 0 01-1.415 0l-3.5-3.5a1 1 0 011.415-1.42L8.5 12.085l6.79-6.795a1 1 0 011.414 0z"
                            clipRule="evenodd"
                        />
                    </svg>
                    <span>{saveConfirmBanner.text}</span>
                    <span className="text-emerald-200 font-normal tabular-nums">· {saveConfirmBanner.time}</span>
                </div>
            )}

            {/* Inline Status Notification Banner */}
            {toastMessage && (
                <div className="max-w-7xl w-full mx-auto px-4 sm:px-6 pt-4 print:hidden">
                    <div
                        role="status"
                        className={`px-4 py-3 rounded-xl border text-sm font-medium flex items-center justify-between gap-3 ${
                            toastMessage.tone === 'error'
                                ? 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800/70 text-rose-800 dark:text-rose-300'
                                : 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800/70 text-emerald-800 dark:text-emerald-300'
                        }`}
                    >
                        <span>{toastMessage.text}</span>
                        <button
                            type="button"
                            onClick={() => setToastMessage(null)}
                            className="text-xs font-bold opacity-70 hover:opacity-100"
                        >
                            ✕
                        </button>
                    </div>
                </div>
            )}

            {/* Main Content */}
            <div className={`${mainView === 'databases' ? 'max-w-[1440px]' : 'max-w-7xl'} w-full mx-auto px-4 sm:px-6 py-8 flex-1`}>
                {mainView === 'landing' && (
                    <main className="space-y-6">
                        {/* Irrigation Mode Switcher Bar */}
                        <div
                            data-tour="irrigation-mode"
                            className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                        >
                            <div className="min-w-0">
                                <div className="text-sm font-bold text-slate-900 dark:text-slate-100">
                                    {loc === 'uk'
                                        ? 'Режим вирощування'
                                        : loc === 'es'
                                          ? 'Régimen hídrico'
                                          : 'Cultivation Mode'}
                                </div>
                                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                                    {defaultIrrigationMode === 'non-irrigated'
                                        ? loc === 'uk'
                                            ? 'Без поливу: азот (N) включено до основного внесення (70%) та підживлення (30%) з ручним підбором добрив із бази.'
                                            : loc === 'es'
                                              ? 'Secano: nitrógeno (N) incluido en el abonado de fondo (70%) y cobertera (30%) con selección manual de abonos.'
                                              : 'Non-irrigated: nitrogen (N) is included in basic application (70%) and manual topdressing (30%) from the fertilizer database.'
                                        : loc === 'uk'
                                          ? 'Зрошення: основне, стартове внесення та щотижнева програма фертигації.'
                                          : loc === 'es'
                                            ? 'Riego: aplicación de fondo, arranque y programa semanal de fertirrigación.'
                                            : 'Irrigated: basic, starter application, and weekly fertigation schedule.'}
                                </p>
                            </div>
                            <div
                                role="radiogroup"
                                aria-label={loc === 'uk' ? 'Режим зрошення' : 'Irrigation mode'}
                                className="inline-flex items-center p-1 bg-slate-100 dark:bg-slate-800 rounded-xl border border-slate-200/80 dark:border-slate-800 shrink-0 self-start sm:self-auto"
                            >
                                <button
                                    type="button"
                                    role="radio"
                                    aria-checked={defaultIrrigationMode === 'irrigated'}
                                    onClick={() => handleSelectDefaultIrrigationMode('irrigated')}
                                    className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold transition-all whitespace-nowrap cursor-pointer ${
                                        defaultIrrigationMode === 'irrigated'
                                            ? 'bg-emerald-600 text-white shadow-sm'
                                            : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                                    }`}
                                >
                                    <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                        <path strokeLinecap="round" strokeLinejoin="round" d="M12 3.25c0 0-6 6.35-6 10.75a6 6 0 0012 0C18 9.6 12 3.25 12 3.25z" />
                                    </svg>
                                    <span>{loc === 'uk' ? 'Зрошення' : loc === 'es' ? 'Con riego' : 'Irrigated'}</span>
                                </button>
                                <button
                                    type="button"
                                    role="radio"
                                    aria-checked={defaultIrrigationMode === 'non-irrigated'}
                                    onClick={() => handleSelectDefaultIrrigationMode('non-irrigated')}
                                    className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold transition-all whitespace-nowrap cursor-pointer ${
                                        defaultIrrigationMode === 'non-irrigated'
                                            ? 'bg-amber-600 text-white shadow-sm'
                                            : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                                    }`}
                                >
                                    <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                        <path strokeLinecap="round" strokeLinejoin="round" d="M12 3v1m0 16v1m9-9h-1M4 12H3m15.364 6.364l-.707-.707M6.343 6.343l-.707-.707m12.728 0l-.707.707M6.343 17.657l-.707.707M16 12a4 4 0 11-8 0 4 4 0 018 0z" />
                                    </svg>
                                    <span>{loc === 'uk' ? 'Без поливу' : loc === 'es' ? 'Sin riego' : 'Non-irrigated'}</span>
                                </button>
                            </div>
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                            {/* Card 1: Featured Emerald Primary Card */}
                            <div
                                data-tour="start-calc"
                                role="button"
                                tabIndex={0}
                                onClick={() => startNewConstructor()}
                                onKeyDown={e => {
                                    if (e.key === 'Enter' || e.key === ' ') {
                                        e.preventDefault();
                                        startNewConstructor();
                                    }
                                }}
                                className="bg-emerald-700 hover:bg-emerald-800 text-white rounded-2xl p-6 min-h-[215px] flex flex-col justify-between transition-colors cursor-pointer group focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:ring-offset-2"
                            >
                                <div className="flex items-start justify-between gap-2">
                                    <div className="w-11 h-11 rounded-xl bg-white/15 flex items-center justify-center">
                                        <svg xmlns="http://www.w3.org/2000/svg" className="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                            <path strokeLinecap="round" strokeLinejoin="round" d="M12 4v16m8-8H4" />
                                        </svg>
                                    </div>
                                    <span className="text-[11px] font-semibold px-2.5 py-1 rounded-lg bg-white/15 text-emerald-50 whitespace-nowrap">
                                        {defaultIrrigationMode === 'non-irrigated'
                                            ? loc === 'uk'
                                                ? 'Без поливу'
                                                : loc === 'es'
                                                  ? 'Sin riego'
                                                  : 'Non-irrigated'
                                            : loc === 'uk'
                                              ? 'Зрошення'
                                              : loc === 'es'
                                                ? 'Con riego'
                                                : 'Irrigated'}
                                    </span>
                                </div>
                                <div className="space-y-2 mt-6">
                                    <div className="flex items-center justify-between gap-2">
                                        <h2 className="text-lg font-bold tracking-tight">
                                            {loc === 'uk' ? 'Розробити систему живлення' : loc === 'es' ? 'Crear Sistema de Nutrición' : 'Design Nutrition System'}
                                        </h2>
                                        <span className="text-white/80 group-hover:translate-x-1 transition-transform">→</span>
                                    </div>
                                    <p className="text-sm text-emerald-100 leading-relaxed">
                                        {defaultIrrigationMode === 'non-irrigated'
                                            ? loc === 'uk'
                                                ? 'Введіть аналіз ґрунту, культуру та врожайність — підберіть основне, стартове внесення та підживлення.'
                                                : 'Enter soil analysis, crop and yield — build basic, starter, and manual topdressing plan.'
                                            : loc === 'uk'
                                              ? 'Введіть аналіз ґрунту, культуру та врожайність і сформуйте програму живлення.'
                                              : t('landingDescription', language)}
                                    </p>
                                </div>
                            </div>

                            {/* Card 2: Weekly Schedules */}
                            <button
                                type="button"
                                data-tour="card-schedules"
                                onClick={() => navigateTo('schedules')}
                                className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-600 p-6 min-h-[215px] flex flex-col justify-between text-left transition-colors group"
                            >
                                <div className="flex items-start justify-between w-full">
                                    <div className="w-11 h-11 rounded-xl bg-teal-50 dark:bg-teal-950/40 text-teal-600 dark:text-teal-400 flex items-center justify-center">
                                        <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                            <path strokeLinecap="round" strokeLinejoin="round" d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
                                        </svg>
                                    </div>
                                    <span className="text-xs font-medium text-slate-500 dark:text-slate-400 tabular-nums">
                                        {loc === 'uk' ? `Збережених: ${reports.length}` : `Saved: ${reports.length}`}
                                    </span>
                                </div>
                                <div className="space-y-2 mt-6 w-full">
                                    <div className="flex items-center justify-between gap-2">
                                        <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">
                                            {loc === 'uk' ? 'Тижневі графіки' : loc === 'es' ? 'Calendarios Semanales' : 'Weekly Schedules'}
                                        </h2>
                                        <span className="text-slate-400 group-hover:translate-x-1 group-hover:text-slate-700 dark:group-hover:text-slate-200 transition-all">→</span>
                                    </div>
                                    <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                                        {loc === 'uk'
                                            ? 'Заплановані на тиждень і дату внесення добрив згідно всіх збережених систем живлення.'
                                            : 'Weekly and dated fertilizer applications across all saved nutrition systems.'}
                                    </p>
                                </div>
                            </button>

                            {/* Card 3: Saved Reports */}
                            <button
                                type="button"
                                onClick={() => {
                                    setSelectedReport(null);
                                    navigateTo('reports');
                                }}
                                className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-600 p-6 min-h-[215px] flex flex-col justify-between text-left transition-colors group"
                            >
                                <div className="flex items-start justify-between w-full">
                                    <div className="w-11 h-11 rounded-xl bg-blue-50 dark:bg-blue-950/40 text-blue-600 dark:text-blue-400 flex items-center justify-center">
                                        <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                            <path strokeLinecap="round" strokeLinejoin="round" d="M3 7v10a2 2 0 002 2h14a2 2 0 002-2V9a2 2 0 00-2-2h-6l-2-2H5a2 2 0 00-2 2z" />
                                        </svg>
                                    </div>
                                    <span className="text-xs font-medium text-slate-500 dark:text-slate-400 tabular-nums">
                                        {loc === 'uk' ? `Збережено в БД: ${reports.length}` : `Saved: ${reports.length}`}
                                    </span>
                                </div>
                                <div className="space-y-2 mt-6 w-full">
                                    <div className="flex items-center justify-between gap-2">
                                        <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">
                                            {loc === 'uk' ? 'Збережені системи живлення' : loc === 'es' ? 'Sistemas Guardados' : 'Saved Nutrition Plans'}
                                        </h2>
                                        <span className="text-slate-400 group-hover:translate-x-1 group-hover:text-slate-700 dark:group-hover:text-slate-200 transition-all">→</span>
                                    </div>
                                    <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                                        {loc === 'uk'
                                            ? 'Перегляд, завантаження проєктів, експорт в XLSX/TXT та керування збереженими планами.'
                                            : 'Browse, reload projects, export XLSX/TXT reports, and manage saved calculations.'}
                                    </p>
                                </div>
                            </button>

                            {/* Card 4: Nutrition System Analysis */}
                            <button
                                type="button"
                                data-tour="card-analysis"
                                onClick={() => navigateTo('analysis')}
                                className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-600 p-6 min-h-[215px] flex flex-col justify-between text-left transition-colors group"
                            >
                                <div className="flex items-start justify-between w-full">
                                    <div className="w-11 h-11 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 flex items-center justify-center">
                                        <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                            <path strokeLinecap="round" strokeLinejoin="round" d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z" />
                                        </svg>
                                    </div>
                                    <span className="text-xs font-medium text-slate-500 dark:text-slate-400 tabular-nums">
                                        {loc === 'uk'
                                            ? `Збережених: ${reports.length}`
                                            : `Saved: ${reports.length}`}
                                    </span>
                                </div>
                                <div className="space-y-2 mt-6 w-full">
                                    <div className="flex items-center justify-between gap-2">
                                        <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">
                                            {t('analysisTitle', language)}
                                        </h2>
                                        <span className="text-slate-400 group-hover:translate-x-1 group-hover:text-slate-700 dark:group-hover:text-slate-200 transition-all">→</span>
                                    </div>
                                    <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                                        {loc === 'uk'
                                            ? 'Розбір системи на основі аналізу ґрунту: номенклатура, кількість добрив, складські залишки та реальна ціна.'
                                            : 'Soil-driven audit of fertilizer nomenclature, tonnage, warehouse stock, and real cost.'}
                                    </p>
                                </div>
                            </button>

                            {/* Card 5: Reference Guides */}
                            <button
                                type="button"
                                onClick={() => navigateTo('reference')}
                                className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-600 p-6 min-h-[215px] flex flex-col justify-between text-left transition-colors group"
                            >
                                <div className="flex items-start justify-between w-full">
                                    <div className="w-11 h-11 rounded-xl bg-purple-50 dark:bg-purple-950/40 text-purple-600 dark:text-purple-400 flex items-center justify-center">
                                        <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                            <path strokeLinecap="round" strokeLinejoin="round" d="M5 5a2 2 0 012-2h10a2 2 0 012 2v16l-7-3.5L5 21V5z" />
                                        </svg>
                                    </div>
                                    <span className="text-xs font-medium text-slate-500 dark:text-slate-400 tabular-nums">
                                        {loc === 'uk' ? `Культур: ${effectiveCulturesCount}` : `Crops: ${effectiveCulturesCount}`}
                                    </span>
                                </div>
                                <div className="space-y-2 mt-6 w-full">
                                    <div className="flex items-center justify-between gap-2">
                                        <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">{t('reference', language)}</h2>
                                        <span className="text-slate-400 group-hover:translate-x-1 group-hover:text-slate-700 dark:group-hover:text-slate-200 transition-all">→</span>
                                    </div>
                                    <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                                        {loc === 'uk'
                                            ? 'Повна інформація по кожній культурі: коефіцієнти, графіки та формули розрахунку добрив.'
                                            : 'Complete crop parameters, removal ratios, calculation formulas, and fertigation schedules.'}
                                    </p>
                                </div>
                            </button>

                            {/* Card 6: Databases */}
                            <button
                                type="button"
                                onClick={() => openDatabaseTab('fields')}
                                className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-600 p-6 min-h-[215px] flex flex-col justify-between text-left transition-colors group"
                            >
                                <div className="flex items-start justify-between w-full">
                                    <div className="w-11 h-11 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 flex items-center justify-center">
                                        <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                            <path strokeLinecap="round" strokeLinejoin="round" d="M4 7v10c0 2.21 3.582 4 8 4s8-1.79 8-4V7M4 7c0 2.21 3.582 4 8 4s8-1.79 8-4M4 7c0-2.21 3.582-4 8-4s8 1.79 8 4m0 5c0 2.21-3.582 4-8 4s-8-1.79-8-4" />
                                        </svg>
                                    </div>
                                    <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                                        {loc === 'uk' ? '5 баз даних' : '5 databases'}
                                    </span>
                                </div>
                                <div className="space-y-2 mt-6 w-full">
                                    <div className="flex items-center justify-between gap-2">
                                        <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">{t('databases', language)}</h2>
                                        <span className="text-slate-400 group-hover:translate-x-1 group-hover:text-slate-700 dark:group-hover:text-slate-200 transition-all">→</span>
                                    </div>
                                    <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                                        {loc === 'uk'
                                            ? 'Паспорт поля (аналізи ґрунту), залишки на складі, сумісність добрив, реальні ціни та каталог усіх добрив.'
                                            : 'Field passports (soil analyses), warehouse stock, tank-mix compatibility, real market prices, and full catalog.'}
                                    </p>
                                </div>
                            </button>
                        </div>

                        {/* Companion App Promo: Vegetable Crop Protection System */}
                        <section className="bg-white dark:bg-slate-900 rounded-2xl border border-emerald-200/90 dark:border-emerald-800/70 p-6 sm:p-7 flex flex-col md:flex-row md:items-center justify-between gap-5">
                            <div className="flex items-start gap-4 min-w-0">
                                <div className="w-12 h-12 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-400 flex items-center justify-center shrink-0">
                                    <svg xmlns="http://www.w3.org/2000/svg" className="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                        <path strokeLinecap="round" strokeLinejoin="round" d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" />
                                    </svg>
                                </div>
                                <div className="space-y-1.5 min-w-0">
                                    <p className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 tracking-tight">
                                        {loc === 'uk'
                                            ? 'Рекомендований застосунок автора'
                                            : loc === 'es'
                                              ? 'Aplicación complementaria del autor'
                                              : 'Companion App by the Author'}
                                    </p>
                                    <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-slate-100 tracking-tight">
                                        {loc === 'uk'
                                            ? 'Система захисту овочевих культур'
                                            : loc === 'es'
                                              ? 'Sistema de protección de cultivos hortícolas'
                                              : 'Vegetable Crop Protection System'}
                                    </h2>
                                    <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed max-w-2xl">
                                        {loc === 'uk'
                                            ? 'Плануйте комплексний захист овочевих культур від шкідників, хвороб і бур’янів: підбір препаратів, норми витрати та графіки обробок в єдиній екосистемі разом із системою живлення Frai.'
                                            : loc === 'es'
                                              ? 'Planifique la protección integral de cultivos hortícolas contra plagas, enfermedades y malezas: selección de productos, dosis y calendarios de aplicación junto con Frai.'
                                              : 'Plan integrated vegetable crop protection against pests, diseases, and weeds: product selection, application rates, and treatment schedules alongside Frai.'}
                                    </p>
                                </div>
                            </div>

                            <div className="flex flex-col sm:flex-row md:flex-col items-stretch sm:items-center md:items-end gap-2 shrink-0">
                                <a
                                    href="https://pesticides2.vercel.app/"
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-semibold transition-colors whitespace-nowrap shrink-0"
                                >
                                    <span>
                                        {loc === 'uk'
                                            ? 'Відкрити застосунок'
                                            : loc === 'es'
                                              ? 'Abrir aplicación'
                                              : 'Open App'}
                                    </span>
                                    <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                        <path strokeLinecap="round" strokeLinejoin="round" d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14" />
                                    </svg>
                                </a>
                                <span className="text-[11px] font-mono text-slate-400 dark:text-slate-500 text-center md:text-right">
                                    pesticides2.vercel.app
                                </span>
                            </div>
                        </section>
                    </main>
                )}

                {mainView === 'calculator' && (
                    <>
                    <main className="bg-white dark:bg-slate-900 p-5 md:p-8 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-6 mb-36 sm:mb-40">
                        {/* Mode Switcher */}
                        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-4">
                            <div className="flex items-center gap-1.5 p-1 bg-slate-100 dark:bg-slate-800 rounded-xl w-fit">
                                <button
                                    type="button"
                                    onClick={() => openCalculatorInMode('single')}
                                    className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                                        analysisMode !== 'group'
                                            ? 'bg-white dark:bg-slate-900 text-emerald-700 dark:text-emerald-400 shadow-sm'
                                            : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                                    }`}
                                >
                                    {t('singleAnalysis', language)}
                                </button>
                                <button
                                    type="button"
                                    onClick={() => openCalculatorInMode('group')}
                                    className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                                        analysisMode === 'group'
                                            ? 'bg-white dark:bg-slate-900 text-emerald-700 dark:text-emerald-400 shadow-sm'
                                            : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                                    }`}
                                >
                                    {t('groupAnalysis', language)}
                                </button>
                            </div>

                            <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-xl w-fit">
                                <button
                                    type="button"
                                    onClick={() => {
                                        handleSelectDefaultIrrigationMode('irrigated');
                                        updateCurrentAnalysis({
                                            irrigationMode: 'irrigated',
                                            irrigationType:
                                                currentFormData.irrigationType === 'rainfed' || !currentFormData.irrigationType
                                                    ? 'drip'
                                                    : currentFormData.irrigationType,
                                        });
                                    }}
                                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                                        (currentFormData.irrigationMode || 'irrigated') === 'irrigated'
                                            ? 'bg-white dark:bg-slate-900 text-emerald-700 dark:text-emerald-400 shadow-sm'
                                            : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                                    }`}
                                >
                                    {loc === 'uk' ? 'Зрошення' : loc === 'es' ? 'Con riego' : 'Irrigated'}
                                </button>
                                <button
                                    type="button"
                                    onClick={() => {
                                        handleSelectDefaultIrrigationMode('non-irrigated');
                                        updateCurrentAnalysis({
                                            irrigationMode: 'non-irrigated',
                                            irrigationType: 'rainfed',
                                        });
                                    }}
                                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                                        currentFormData.irrigationMode === 'non-irrigated'
                                            ? 'bg-amber-600 text-white shadow-sm'
                                            : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                                    }`}
                                >
                                    {loc === 'uk' ? 'Без поливу' : loc === 'es' ? 'Sin riego' : 'Non-irrigated'}
                                </button>
                            </div>
                        </div>

                        {analysisMode === 'group' && (
                            <div className="flex gap-2 overflow-x-auto pb-2 border-b border-slate-200 dark:border-slate-800">
                                {analyses.map((a, i) => (
                                    <button
                                        key={i}
                                        type="button"
                                        onClick={() => setActiveAnalysisIndex(i)}
                                        className={`py-2 px-4 rounded-lg text-sm font-semibold whitespace-nowrap transition-colors ${
                                            activeAnalysisIndex === i
                                                ? 'bg-emerald-600 text-white'
                                                : 'text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700'
                                        }`}
                                    >
                                        {a.fieldName || t('analysisTab', language, { index: i + 1 })}
                                    </button>
                                ))}
                                <button
                                    type="button"
                                    onClick={() => {
                                        const nextIndex = analyses.length;
                                        setAnalyses([...analyses, { ...INITIAL_FORM_DATA, irrigationMode: currentFormData.irrigationMode || defaultIrrigationMode }]);
                                        setActiveAnalysisIndex(nextIndex);
                                    }}
                                    className="text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/60 font-bold px-4 py-2 rounded-lg border border-dashed border-emerald-300 dark:border-emerald-700/80"
                                >
                                    +
                                </button>
                            </div>
                        )}

                        {editingReport && (
                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 py-3 rounded-xl border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50/70 dark:bg-emerald-950/40">
                                <div className="flex items-center gap-2.5 min-w-0">
                                    <span className="h-8 w-8 rounded-lg bg-emerald-600 text-white flex items-center justify-center shrink-0">
                                        <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                            <path strokeLinecap="round" strokeLinejoin="round" d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z" />
                                        </svg>
                                    </span>
                                    <div className="min-w-0">
                                        <p className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 uppercase tracking-wide">
                                            {t('editingSavedReportBanner', language)}
                                        </p>
                                        <p className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                                            {editingReport.formData.fieldName
                                                ? `${editingReport.formData.fieldName} (${getCultureDisplayName(editingReport.formData.culture, language)})`
                                                : getCultureDisplayName(editingReport.formData.culture, language)}
                                            {editingReport.formData.hybridName ? ` · ${editingReport.formData.hybridName}` : ''}
                                        </p>
                                    </div>
                                </div>
                                <div className="flex items-center gap-2 shrink-0">
                                    <button
                                        type="button"
                                        onClick={() => {
                                            setSelectedReport(null);
                                            navigateTo('reports');
                                        }}
                                        className="px-3 py-1.5 rounded-lg border border-emerald-200 dark:border-emerald-800/70 bg-white dark:bg-slate-900 text-emerald-800 dark:text-emerald-300 hover:bg-emerald-50 dark:hover:bg-emerald-950/60 text-xs font-semibold transition-colors whitespace-nowrap"
                                    >
                                        {t('backToSavedReports', language)}
                                    </button>
                                    <button
                                        type="button"
                                        onClick={startNewConstructor}
                                        className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800/70 text-xs font-semibold transition-colors whitespace-nowrap"
                                    >
                                        + {t('newCalculationButton', language)}
                                    </button>
                                </div>
                            </div>
                        )}

                        <Stepper
                            currentStep={currentStep}
                            steps={[t('step1', language), t('step2', language), t('step4', language)]}
                            onStepClick={handleStepperClick}
                            maxClickableStep={
                                analysisMode !== 'group' && results
                                    ? 3
                                    : currentStep
                            }
                        />

                        <div className="mt-6">
                            {currentStep === 1 && (
                                <Step1SoilAnalysis
                                    key={activeFarm.id}
                                    farmId={activeFarm.id}
                                    savedReports={reports}
                                    onCopyFieldToConstructor={handleCopyFieldToConstructor}
                                    onNext={handleNext}
                                    data={currentFormData}
                                    onDataChange={updateCurrentAnalysis}
                                    onSaveFieldSoilAnalysis={handleSaveFieldSoilAnalysis}
                                    onDeleteFieldSoilAnalysis={handleDeleteFieldSoilAnalysis}
                                    lang={language}
                                />
                            )}
                            {currentStep === 2 && (
                                <Step2CropYield
                                    onBack={handleBack}
                                    onCalculate={analysisMode === 'group' ? handleCalculateAll : handleCalculate}
                                    data={currentFormData}
                                    onDataChange={updateCurrentAnalysis}
                                    isGroupMode={analysisMode === 'group'}
                                    isCalculationDisabled={false}
                                    lang={language}
                                />
                            )}
                            {currentStep === 3 && (results || groupResults[activeAnalysisIndex]) && (
                                <Step4Results
                                    onBack={handleBack}
                                    results={(analysisMode === 'group' ? groupResults[activeAnalysisIndex] : results)!}
                                    type={calculationType || 'full'}
                                    formData={currentFormData}
                                    onFormDataChange={updateCurrentAnalysis}
                                    cultureParams={currentCultureParams}
                                    onSaveToHistory={handleSaveToHistory}
                                    isSavedToHistory={Boolean(manualSavedSig && manualSavedSig === currentReportSignature)}
                                    isEditingSavedReport={Boolean(editingReport)}
                                    autoSaveStatus={autoSaveStatus}
                                    lastSavedTime={lastSavedTime}
                                    springFertilizer={
                                        analysisMode === 'group'
                                            ? (groupFertilizerSelections[activeAnalysisIndex]?.springFertilizer || createInitialSpringFertilizer())
                                            : springFertilizer
                                    }
                                    setSpringFertilizer={
                                        analysisMode === 'group'
                                            ? val => setGroupFertilizerSelections(prev => {
                                                const next = [...prev];
                                                if (!next[activeAnalysisIndex]) next[activeAnalysisIndex] = createInitialSelections();
                                                next[activeAnalysisIndex].springFertilizer = typeof val === 'function' ? val(next[activeAnalysisIndex].springFertilizer) : val;
                                                return next;
                                            })
                                            : setSpringFertilizer
                                    }
                                    nitrogenFertilizer={
                                        analysisMode === 'group'
                                            ? (groupFertilizerSelections[activeAnalysisIndex]?.nitrogenFertilizer ?? '')
                                            : nitrogenFertilizer
                                    }
                                    setNitrogenFertilizer={
                                        analysisMode === 'group'
                                            ? val => setGroupFertilizerSelections(prev => {
                                                const next = [...prev];
                                                if (!next[activeAnalysisIndex]) next[activeAnalysisIndex] = createInitialSelections();
                                                next[activeAnalysisIndex].nitrogenFertilizer = typeof val === 'function' ? val(next[activeAnalysisIndex].nitrogenFertilizer) : val;
                                                return next;
                                            })
                                            : setNitrogenFertilizer
                                    }
                                    potassiumFertilizer={
                                        analysisMode === 'group'
                                            ? (groupFertilizerSelections[activeAnalysisIndex]?.potassiumFertilizer ?? '')
                                            : potassiumFertilizer
                                    }
                                    setPotassiumFertilizer={
                                        analysisMode === 'group'
                                            ? val => setGroupFertilizerSelections(prev => {
                                                const next = [...prev];
                                                if (!next[activeAnalysisIndex]) next[activeAnalysisIndex] = createInitialSelections();
                                                next[activeAnalysisIndex].potassiumFertilizer = typeof val === 'function' ? val(next[activeAnalysisIndex].potassiumFertilizer) : val;
                                                return next;
                                            })
                                            : setPotassiumFertilizer
                                    }
                                    basicFertilizers={
                                        analysisMode === 'group'
                                            ? (groupFertilizerSelections[activeAnalysisIndex]?.basicFertilizers || {})
                                            : basicFertilizers
                                    }
                                    setBasicFertilizers={
                                        analysisMode === 'group'
                                            ? val => setGroupFertilizerSelections(prev => {
                                                const next = [...prev];
                                                if (!next[activeAnalysisIndex]) next[activeAnalysisIndex] = createInitialSelections();
                                                next[activeAnalysisIndex].basicFertilizers = typeof val === 'function' ? val(next[activeAnalysisIndex].basicFertilizers) : val;
                                                return next;
                                            })
                                            : setBasicFertilizers
                                    }
                                    selectedAmendment={
                                        analysisMode === 'group'
                                            ? (groupFertilizerSelections[activeAnalysisIndex]?.selectedAmendment || '')
                                            : selectedAmendment
                                    }
                                    setSelectedAmendment={
                                        analysisMode === 'group'
                                            ? val => setGroupFertilizerSelections(prev => {
                                                const next = [...prev];
                                                if (!next[activeAnalysisIndex]) next[activeAnalysisIndex] = createInitialSelections();
                                                next[activeAnalysisIndex].selectedAmendment = typeof val === 'function' ? val(next[activeAnalysisIndex].selectedAmendment) : val;
                                                return next;
                                            })
                                            : setSelectedAmendment
                                    }
                                    complexFertilizer={
                                        analysisMode === 'group'
                                            ? (groupFertilizerSelections[activeAnalysisIndex]?.complexFertilizer || createInitialComplexFertilizer())
                                            : complexFertilizer
                                    }
                                    setComplexFertilizer={
                                        analysisMode === 'group'
                                            ? val => setGroupFertilizerSelections(prev => {
                                                const next = [...prev];
                                                if (!next[activeAnalysisIndex]) next[activeAnalysisIndex] = createInitialSelections();
                                                next[activeAnalysisIndex].complexFertilizer = typeof val === 'function' ? val(next[activeAnalysisIndex].complexFertilizer) : val;
                                                return next;
                                            })
                                            : setComplexFertilizer
                                    }
                                    springFertilizerRate={
                                        analysisMode === 'group'
                                            ? (groupFertilizerSelections[activeAnalysisIndex]?.springFertilizerRate ?? null)
                                            : springFertilizerRate
                                    }
                                    setSpringFertilizerRate={
                                        analysisMode === 'group'
                                            ? val => setGroupFertilizerSelections(prev => {
                                                const next = [...prev];
                                                if (!next[activeAnalysisIndex]) next[activeAnalysisIndex] = createInitialSelections();
                                                next[activeAnalysisIndex].springFertilizerRate = val;
                                                return next;
                                            })
                                            : setSpringFertilizerRate
                                    }
                                    fertigationRates={
                                        analysisMode === 'group'
                                            ? (groupFertilizerSelections[activeAnalysisIndex]?.fertigationRates || {})
                                            : fertigationRates
                                    }
                                    setFertigationRates={
                                        analysisMode === 'group'
                                            ? val => setGroupFertilizerSelections(prev => {
                                                const next = [...prev];
                                                if (!next[activeAnalysisIndex]) next[activeAnalysisIndex] = createInitialSelections();
                                                next[activeAnalysisIndex].fertigationRates = typeof val === 'function' ? val(next[activeAnalysisIndex].fertigationRates || {}) : val;
                                                return next;
                                            })
                                            : setFertigationRates
                                    }
                                    isGroupMode={analysisMode === 'group'}
                                    lang={language}
                                    onOpenAnalysis={() => navigateTo('analysis')}
                                    onOpenSettings={() => setIsSettingsOpen(true)}
                                    onRecord={handleRecordCalculation}
                                    onOpenSaveModal={handleOpenSaveModal}
                                    onContinue={handleContinue}
                                    recordedIndices={recordedIndices}
                                    activeAnalysisIndex={activeAnalysisIndex}
                                    ratioSettings={ratioSettings}
                                    farmId={activeFarmId}
                                    isAdmin={cloudUser?.email?.trim().toLowerCase() === 'lashyn.aleksandr@gmail.com'}
                                />
                            )}
                        </div>
                    </main>
                    <LiveNutrientTrackerBar
                        lang={language}
                        currentStep={currentStep}
                        formData={currentFormData}
                        calculationType={calculationType}
                        results={analysisMode === 'group' ? (groupResults[activeAnalysisIndex] || null) : results}
                        ratioSettings={ratioSettings}
                        basicFertilizers={
                            analysisMode === 'group'
                                ? (groupFertilizerSelections[activeAnalysisIndex]?.basicFertilizers || {})
                                : basicFertilizers
                        }
                        selectedAmendment={
                            analysisMode === 'group'
                                ? (groupFertilizerSelections[activeAnalysisIndex]?.selectedAmendment || '')
                                : selectedAmendment
                        }
                        complexFertilizer={
                            analysisMode === 'group'
                                ? (groupFertilizerSelections[activeAnalysisIndex]?.complexFertilizer || createInitialComplexFertilizer())
                                : complexFertilizer
                        }
                        springFertilizer={
                            analysisMode === 'group'
                                ? (groupFertilizerSelections[activeAnalysisIndex]?.springFertilizer || createInitialSpringFertilizer())
                                : springFertilizer
                        }
                        nitrogenFertilizer={
                            analysisMode === 'group'
                                ? (groupFertilizerSelections[activeAnalysisIndex]?.nitrogenFertilizer ?? '')
                                : nitrogenFertilizer
                        }
                        potassiumFertilizer={
                            analysisMode === 'group'
                                ? (groupFertilizerSelections[activeAnalysisIndex]?.potassiumFertilizer ?? '')
                                : potassiumFertilizer
                        }
                        springFertilizerRate={
                            analysisMode === 'group'
                                ? (groupFertilizerSelections[activeAnalysisIndex]?.springFertilizerRate ?? null)
                                : springFertilizerRate
                        }
                        fertigationRates={
                            analysisMode === 'group'
                                ? (groupFertilizerSelections[activeAnalysisIndex]?.fertigationRates || {})
                                : fertigationRates
                        }
                        manualMode={true}
                    />
                    </>
                )}

                {mainView === 'schedules' && (
                    <WeeklySchedulesView
                        key={activeFarm.id}
                        farmId={activeFarm.id}
                        farmName={activeFarm.name}
                        lang={language}
                        reports={reports}
                        onOpenConstructor={() => openCalculatorInMode(analysisMode || 'single')}
                        onOpenAnalysis={() => navigateTo('analysis')}
                    />
                )}

                {mainView === 'analysis' && (
                    <NutritionAnalysisDashboard
                        key={activeFarm.id}
                        farmId={activeFarm.id}
                        farmName={activeFarm.name}
                        lang={language}
                        reports={reports}
                        onOpenConstructor={() => openCalculatorInMode(analysisMode || 'single')}
                        onEditReport={handleEditReport}
                        onParsePrices={openPriceParsingForTargets}
                        onOpenStockDb={() => openDatabaseTab('stock')}
                    />
                )}

                {mainView === 'reports' && (
                    selectedReport ? (
                        <ReportDetail
                            report={selectedReport}
                            onBack={() => {
                                setSelectedReport(null);
                                pushHistory({ mainView: 'reports', selectedReportId: null });
                            }}
                            onEdit={handleEditReport}
                            lang={language}
                        />
                    ) : (
                        <ReportsList
                            key={activeFarm.id}
                            farmId={activeFarm.id}
                            farmName={activeFarm.name}
                            reports={reports}
                            onView={rep => {
                                setSelectedReport(rep);
                                pushHistory({ mainView: 'reports', selectedReportId: rep.id });
                            }}
                            onEdit={handleEditReport}
                            onDelete={id => {
                                setReports(reports.filter(r => r.id !== id));
                                if (editingReportId === id) {
                                    setEditingReportId(null);
                                }
                                if (cloudUser?.uid) {
                                    runCloudWrite(deleteReportFromCloud(cloudUser.uid, activeFarm.id, id));
                                }
                            }}
                            onNewCalculation={startNewConstructor}
                            onLoadReport={() => reportInputRef.current?.click()}
                            lang={language}
                        />
                    )
                )}

                {mainView === 'reference' && (
                    <ReferenceGuide
                        lang={language}
                        ratioSettings={ratioSettings}
                        onCropReferencesChange={handleCropReferencesChange}
                        onSelectCulture={cultureKey => {
                            const nextMode = analysisMode || 'single';
                            if (!analysisMode) setAnalysisMode('single');
                            updateCurrentAnalysis({ culture: cultureKey });
                            setMainView('calculator');
                            setCurrentStep(1);
                            pushHistory({ mainView: 'calculator', analysisMode: nextMode, calculatorStep: 1 });
                        }}
                    />
                )}

                {mainView === 'databases' && (
                    <DatabasesHub
                        key={activeFarm.id}
                        farmId={activeFarm.id}
                        farmName={activeFarm.name}
                        farmProfile={activeFarm}
                        lang={language}
                        initialTab={dbInitialTab}
                        onTabChange={tab => {
                            setPriceParseRequest(null);
                            setDbInitialTab(tab);
                            pushHistory({ mainView: 'databases', dbTab: tab });
                        }}
                        priceParseRequest={priceParseRequest}
                        analysisFertilizerTargets={analysisFertilizerTargets}
                        onUseFieldInCalculator={handleUseFieldPassportInCalculator}
                    />
                )}

                {mainView === 'about' && (
                    <AboutProgramView
                        lang={language}
                        culturesCount={effectiveCulturesCount}
                        savedReportsCount={reports.length}
                        onStartCalculation={startNewConstructor}
                        onStartTour={handleStartOnboardingTour}
                        onNavigate={view => navigateTo(view)}
                        onOpenDatabase={tab => openDatabaseTab(tab)}
                    />
                )}
            </div>

            <footer className="border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 py-5 text-center text-slate-500 dark:text-slate-400 text-xs print:hidden">
                <p>{t('footerText', language, { year: new Date().getFullYear() })}</p>
            </footer>
        </div>
    );
}

export default App;
