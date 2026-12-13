import React, { useEffect, useState, useCallback } from 'react';
import type { Language } from '../i18n';

export const ONBOARDING_STORAGE_KEY = 'frai-onboarding-v1-seen';

interface OnboardingGuideProps {
    isOpen: boolean;
    onClose: () => void;
    onStartCalculation: () => void;
    lang: Language;
}

interface SpotlightRect {
    top: number;
    left: number;
    width: number;
    height: number;
    borderRadius: string;
}

interface TourStep {
    id: string;
    targetSelector: string;
    badge: { uk: string; en: string; es: string };
    category: { uk: string; en: string; es: string };
    title: { uk: string; en: string; es: string };
    description: { uk: string; en: string; es: string };
    preferBadgeBelow?: boolean;
}

const TOUR_STEPS: TourStep[] = [
    {
        id: 'start-calc',
        targetSelector: '[data-tour="start-calc"]',
        badge: {
            uk: 'Натисніть тут',
            en: 'Click here',
            es: 'Pulsa aquí',
        },
        category: {
            uk: 'Швидкий старт',
            en: 'Quick Start',
            es: 'Inicio rápido',
        },
        title: {
            uk: 'Створіть першу систему живлення',
            en: 'Create your first nutrition system',
            es: 'Crea tu primer sistema de nutrición',
        },
        description: {
            uk: 'Натисніть підсвічену зелену картку «Розробити систему живлення» або переходьте далі, щоб швидко оглянути головні модулі Frai.',
            en: 'Click the highlighted green card "Design Nutrition System" or continue to quickly preview the main Frai workspace modules.',
            es: 'Pulsa la tarjeta verde resaltada o continúa para conocer los módulos principales de Frai.',
        },
    },
    {
        id: 'irrigation-mode',
        targetSelector: '[data-tour="irrigation-mode"]',
        badge: {
            uk: 'Оберіть режим',
            en: 'Select mode',
            es: 'Elige régimen',
        },
        category: {
            uk: 'Режим поля',
            en: 'Field Regime',
            es: 'Régimen hídrico',
        },
        title: {
            uk: 'Зрошення або вирощування без поливу',
            en: 'Irrigated or non-irrigated mode',
            es: 'Con riego o en secano',
        },
        description: {
            uk: 'Перемикач налаштовує логіку підживлень: тижнева фертигація на зрошенні або ручний підбір добрив із бази для полів без поливу.',
            en: 'Switch between weekly fertigation schedules on irrigated fields or manual topdressing selection from the database for dryland fields.',
            es: 'Alterna entre fertirrigación semanal en regadío o selección manual de abonos de cobertera para secano.',
        },
    },
    {
        id: 'schedules',
        targetSelector: '[data-tour="card-schedules"]',
        badge: {
            uk: 'Графік внесень',
            en: 'Weekly plan',
            es: 'Calendario',
        },
        category: {
            uk: 'Тижневі графіки',
            en: 'Weekly Schedules',
            es: 'Calendarios semanales',
        },
        title: {
            uk: 'Оперативний календар поливів і підживлень',
            en: 'Operational calendar by week and date',
            es: 'Calendario operativo semanal',
        },
        description: {
            uk: 'Усі збережені програми живлення автоматично зводяться у тижневий графік із точними нормами та датами внесення.',
            en: 'All saved nutrition plans automatically combine into a weekly schedule with exact rates and application dates.',
            es: 'Todos los planes guardados se consolidan automáticamente en un calendario semanal con dosis y fechas.',
        },
    },
    {
        id: 'analysis',
        targetSelector: '[data-tour="card-analysis"]',
        badge: {
            uk: 'Аналітика і ціни',
            en: 'Audit & costs',
            es: 'Análisis y costes',
        },
        category: {
            uk: 'Аналіз систем',
            en: 'System Analysis',
            es: 'Análisis de sistemas',
        },
        title: {
            uk: 'Потреба добрив, складські залишки та бюджет',
            en: 'Fertilizer demand, warehouse stock & budget',
            es: 'Demanda de abonos, stock y presupuesto',
        },
        description: {
            uk: 'Звіряйте розраховану потребу по всіх полях із залишками на складі та актуальними ринковими цінами з баз даних.',
            en: 'Compare calculated demand across all fields with warehouse stock balances and up-to-date prices from your databases.',
            es: 'Compara la necesidad calculada con el inventario disponible y los precios actualizados de las bases de datos.',
        },
    },
    {
        id: 'guide-button',
        targetSelector: '[data-tour="nav-guide"]',
        badge: {
            uk: 'Гід завжди тут',
            en: 'Guide is here',
            es: 'Guía siempre aquí',
        },
        category: {
            uk: 'Готово до роботи',
            en: 'Ready to Start',
            es: 'Listo para empezar',
        },
        title: {
            uk: 'Повертайтеся до підказок у будь-який момент',
            en: 'Replay this guide anytime',
            es: 'Repite esta guía cuando quieras',
        },
        description: {
            uk: 'Кнопка «Гід» у меню та вкладка «Про програму» завжди під рукою. Натисніть «Почати», щоб перейти до першого розрахунку.',
            en: 'Use the "Guide" button in the top menu or the "About" tab anytime. Click "Start" to open your first calculation.',
            es: 'Usa el botón «Guía» en el menú superior o la pestaña «Acerca de» en cualquier momento. Pulsa «Empezar» para calcular.',
        },
        preferBadgeBelow: true,
    },
];

export const OnboardingGuide: React.FC<OnboardingGuideProps> = ({
    isOpen,
    onClose,
    onStartCalculation,
    lang,
}) => {
    const loc: 'uk' | 'en' | 'es' = lang === 'uk' ? 'uk' : lang === 'es' ? 'es' : 'en';
    const [stepIndex, setStepIndex] = useState(0);
    const [spotlight, setSpotlight] = useState<SpotlightRect | null>(null);

    const step = TOUR_STEPS[stepIndex] || TOUR_STEPS[0];
    const isLastStep = stepIndex === TOUR_STEPS.length - 1;
    const progressPct = ((stepIndex + 1) / TOUR_STEPS.length) * 100;

    const markSeenAndClose = useCallback(() => {
        try {
            localStorage.setItem(ONBOARDING_STORAGE_KEY, '1');
        } catch {
            // ignore storage errors
        }
        onClose();
    }, [onClose]);

    const handleNext = useCallback(() => {
        if (isLastStep) {
            markSeenAndClose();
            onStartCalculation();
        } else {
            setStepIndex(prev => Math.min(prev + 1, TOUR_STEPS.length - 1));
        }
    }, [isLastStep, markSeenAndClose, onStartCalculation]);

    const handlePrev = useCallback(() => {
        setStepIndex(prev => Math.max(prev - 1, 0));
    }, []);

    // Reset to first step whenever reopened
    useEffect(() => {
        if (isOpen) {
            setStepIndex(0);
        }
    }, [isOpen]);

    // Measure & track target element without blocking the screen
    const updateSpotlight = useCallback(() => {
        if (!isOpen || !step.targetSelector) {
            setSpotlight(null);
            return;
        }
        const el = document.querySelector(step.targetSelector) as HTMLElement | null;
        if (!el) {
            setSpotlight(null);
            return;
        }
        const rect = el.getBoundingClientRect();
        if (rect.width === 0 || rect.height === 0) {
            setSpotlight(null);
            return;
        }
        const computed = window.getComputedStyle(el);
        const pad = 5;
        setSpotlight({
            top: rect.top - pad,
            left: rect.left - pad,
            width: rect.width + pad * 2,
            height: rect.height + pad * 2,
            borderRadius: computed.borderRadius || '16px',
        });
    }, [isOpen, step.targetSelector]);

    // Scroll target softly into comfortable viewport area if off-screen
    useEffect(() => {
        if (!isOpen || !step.targetSelector) return;
        const el = document.querySelector(step.targetSelector) as HTMLElement | null;
        if (el) {
            const rect = el.getBoundingClientRect();
            const outOfView = rect.top < 76 || rect.bottom > window.innerHeight - 130;
            if (outOfView) {
                el.scrollIntoView({ behavior: 'smooth', block: 'center' });
            }
        }
        updateSpotlight();
        const raf = window.requestAnimationFrame(updateSpotlight);
        const timer = window.setTimeout(updateSpotlight, 280);

        window.addEventListener('resize', updateSpotlight);
        window.addEventListener('scroll', updateSpotlight, true);
        return () => {
            window.cancelAnimationFrame(raf);
            window.clearTimeout(timer);
            window.removeEventListener('resize', updateSpotlight);
            window.removeEventListener('scroll', updateSpotlight, true);
        };
    }, [isOpen, step.targetSelector, stepIndex, updateSpotlight]);

    // Keyboard navigation
    useEffect(() => {
        if (!isOpen) return;
        const onKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape') {
                markSeenAndClose();
            } else if (e.key === 'ArrowRight') {
                e.preventDefault();
                handleNext();
            } else if (e.key === 'ArrowLeft') {
                e.preventDefault();
                handlePrev();
            }
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [isOpen, markSeenAndClose, handleNext, handlePrev]);

    if (!isOpen) return null;

    const placeBadgeBelow = Boolean(step.preferBadgeBelow || (spotlight && spotlight.top < 96));
    const badgeTop = spotlight
        ? placeBadgeBelow
            ? spotlight.top + spotlight.height + 10
            : Math.max(12, spotlight.top - 34)
        : 0;
    const badgeLeft = spotlight
        ? Math.max(12, Math.min(spotlight.left + 12, window.innerWidth - 190))
        : 0;

    const nextLabel = isLastStep
        ? loc === 'uk'
            ? 'Почати'
            : loc === 'es'
              ? 'Empezar'
              : 'Start'
        : loc === 'uk'
          ? 'Далі'
          : loc === 'es'
            ? 'Siguiente'
            : 'Next';

    const closeAria = loc === 'uk' ? 'Закрити гід' : loc === 'es' ? 'Cerrar guía' : 'Close guide';
    const prevAria = loc === 'uk' ? 'Попередній крок' : loc === 'es' ? 'Paso anterior' : 'Previous step';

    return (
        <div className="print:hidden">
            {/* Non-blocking animated emerald highlight ring around the target element */}
            {spotlight && (
                <>
                    <div
                        aria-hidden="true"
                        className="fixed z-40 pointer-events-none transition-all duration-300 ease-out"
                        style={{
                            top: spotlight.top,
                            left: spotlight.left,
                            width: spotlight.width,
                            height: spotlight.height,
                            borderRadius: `calc(${spotlight.borderRadius} + 4px)`,
                            border: '2px solid #10b981',
                            boxShadow: '0 0 0 5px rgba(16, 185, 129, 0.18), 0 8px 24px -6px rgba(5, 150, 105, 0.25)',
                        }}
                    >
                        <div
                            className="absolute inset-0 frai-spotlight-ring"
                            style={{
                                borderRadius: 'inherit',
                                border: '2px solid rgba(52, 211, 153, 0.55)',
                            }}
                        />
                    </div>

                    {/* Floating emerald directional badge */}
                    <div
                        aria-hidden="true"
                        className="fixed z-50 pointer-events-none transition-all duration-300 ease-out"
                        style={{
                            top: badgeTop,
                            left: badgeLeft,
                        }}
                    >
                        <div className="frai-float-gentle inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-600 text-white text-xs font-bold shadow-md shadow-emerald-900/15 whitespace-nowrap">
                            <span>{step.badge[loc]}</span>
                            <span className="text-[11px] leading-none" aria-hidden="true">
                                {placeBadgeBelow ? '↑' : '↓'}
                            </span>
                        </div>
                    </div>
                </>
            )}

            {/* Compact floating bottom dock card */}
            <aside
                role="dialog"
                aria-modal="false"
                aria-label={step.title[loc]}
                className="fixed bottom-4 sm:bottom-6 left-1/2 -translate-x-1/2 z-50 w-[calc(100%-1.5rem)] max-w-2xl pointer-events-auto"
            >
                <div className="frai-card-enter relative bg-white/95 dark:bg-slate-900/95 backdrop-blur-md rounded-2xl border border-slate-200/90 dark:border-slate-800 shadow-[0_14px_40px_-10px_rgba(15,23,42,0.18)] overflow-hidden">
                    {/* Slim top progress bar */}
                    <div className="h-[3px] w-full bg-slate-100 dark:bg-slate-800">
                        <div
                            className="h-full bg-emerald-600 transition-all duration-300 ease-out"
                            style={{ width: `${progressPct}%` }}
                        />
                    </div>

                    <div className="px-4 py-3.5 sm:px-5 sm:py-4 flex flex-col sm:flex-row sm:items-center gap-3.5 sm:gap-4">
                        {/* Step counter circle + Copy */}
                        <div className="flex items-start sm:items-center gap-3.5 min-w-0 flex-1">
                            <div
                                className="w-9 h-9 rounded-full bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200/70 dark:border-emerald-800/70 text-emerald-700 dark:text-emerald-400 font-bold text-xs tabular-nums flex items-center justify-center shrink-0"
                                aria-hidden="true"
                            >
                                {stepIndex + 1}/{TOUR_STEPS.length}
                            </div>

                            <div key={step.id} className="frai-step-enter min-w-0 flex-1">
                                <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-sm leading-snug">
                                    <span className="font-bold text-emerald-700 dark:text-emerald-400">
                                        {step.category[loc]}
                                    </span>
                                    <span className="text-slate-300 dark:text-slate-600 font-normal">·</span>
                                    <h3 className="font-bold text-slate-900 dark:text-slate-100 tracking-tight">
                                        {step.title[loc]}
                                    </h3>
                                </div>
                                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed mt-1">
                                    {step.description[loc]}
                                </p>
                            </div>
                        </div>

                        {/* Actions */}
                        <div className="flex items-center justify-end gap-2 shrink-0 sm:pl-1">
                            {stepIndex > 0 && (
                                <button
                                    type="button"
                                    onClick={handlePrev}
                                    aria-label={prevAria}
                                    title={prevAria}
                                    className="h-9 w-9 inline-flex items-center justify-center rounded-xl border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/70 hover:text-slate-900 dark:hover:text-white transition-colors cursor-pointer"
                                >
                                    <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.2}>
                                        <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
                                    </svg>
                                </button>
                            )}

                            <button
                                type="button"
                                onClick={handleNext}
                                className="h-9 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 transition-colors shadow-xs cursor-pointer whitespace-nowrap"
                            >
                                <span>{nextLabel}</span>
                                <span aria-hidden="true">→</span>
                            </button>

                            <button
                                type="button"
                                onClick={markSeenAndClose}
                                aria-label={closeAria}
                                title={closeAria}
                                className="h-9 w-9 inline-flex items-center justify-center rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                            >
                                <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.2}>
                                    <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                                </svg>
                            </button>
                        </div>
                    </div>
                </div>
            </aside>
        </div>
    );
};
