import React, { useEffect, useState } from 'react';
import type { SavedReport } from '../types';
import { Language, t } from '../i18n';
import { getCultureDisplayName } from '../utils/cropReferenceStorage';
import { ConsolidatedReportView } from './ConsolidatedReportView';

interface ReportsListProps {
    reports: SavedReport[];
    farmId?: string;
    farmName?: string;
    onView: (report: SavedReport) => void;
    onEdit: (report: SavedReport) => void;
    onDelete: (id: string) => void;
    onNewCalculation: () => void;
    onLoadReport: () => void;
    lang: Language;
}

const formatDate = (dateString: string, lang: Language) => {
    return new Date(dateString).toLocaleString(lang === 'uk' ? 'uk-UA' : 'en-US', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
    });
};

export const ReportsList: React.FC<ReportsListProps> = ({
    reports,
    farmId,
    farmName,
    onView,
    onEdit,
    onDelete,
    onNewCalculation,
    onLoadReport,
    lang,
}) => {
    const [showConsolidated, setShowConsolidated] = useState(false);
    const [pendingDeleteReport, setPendingDeleteReport] = useState<{
        id: string;
        title: string;
        meta: string;
    } | null>(null);
    const [selectedIds, setSelectedIds] = useState<Set<string>>(
        () => new Set(reports.map(r => r.id))
    );

    useEffect(() => {
        if (!pendingDeleteReport) return;
        const onKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape') setPendingDeleteReport(null);
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [pendingDeleteReport]);

    useEffect(() => {
        setSelectedIds(prev => {
            const next = new Set<string>();
            reports.forEach(r => {
                if (prev.has(r.id) || prev.size === 0) {
                    next.add(r.id);
                }
            });
            // If all previously selected were deleted, select remaining reports cleanly
            if (next.size === 0 && reports.length > 0) {
                reports.forEach(r => next.add(r.id));
            }
            return next;
        });
    }, [reports]);

    if (reports.length === 0) {
        return (
            <div className="text-center bg-white dark:bg-slate-900 p-8 md:p-16 rounded-2xl border border-slate-200 dark:border-slate-800">
                <h2 className="text-2xl font-bold text-slate-900 dark:text-slate-100">{t('noReportsTitle', lang)}</h2>
                <p className="mt-3 text-slate-600 dark:text-slate-300 text-sm">
                    {t('noReportsDesc', lang)}
                </p>
                <div className="mt-8 flex flex-col sm:flex-row justify-center items-center gap-3">
                    <button
                        onClick={onNewCalculation}
                        className="bg-emerald-600 text-white font-semibold py-2.5 px-6 rounded-lg hover:bg-emerald-700 transition text-sm"
                    >
                        {t('startNewCalculation', lang)}
                    </button>
                    <button
                        onClick={onLoadReport}
                        className="bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 border border-slate-300 dark:border-slate-700 font-semibold py-2.5 px-6 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800/70 transition text-sm"
                    >
                        {t('loadReport', lang)}
                    </button>
                </div>
            </div>
        );
    }

    if (showConsolidated) {
        return (
            <ConsolidatedReportView
                reports={reports}
                initialSelectedIds={selectedIds}
                farmId={farmId}
                farmName={farmName}
                onBack={() => setShowConsolidated(false)}
                lang={lang}
            />
        );
    }

    const toggleSelect = (id: string) => {
        setSelectedIds(prev => {
            const next = new Set(prev);
            if (next.has(id)) next.delete(id);
            else next.add(id);
            return next;
        });
    };

    const allSelected = selectedIds.size === reports.length && reports.length > 0;

    return (
        <div className="bg-white dark:bg-slate-900 p-5 md:p-8 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-5">
            <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center border-b border-slate-200 dark:border-slate-800 pb-4 gap-4">
                <div>
                    <h2 className="text-2xl font-bold text-slate-900 dark:text-slate-100 tracking-tight">
                        {t('myReports', lang)}
                        {farmName && (
                            <span className="text-base font-semibold text-emerald-700 dark:text-emerald-400 ml-2">
                                · {farmName}
                            </span>
                        )}
                    </h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        {t('consolidatedDocButtonHint', lang)}
                    </p>
                </div>
                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 w-full sm:w-auto shrink-0">
                    <button
                        type="button"
                        onClick={() => setShowConsolidated(true)}
                        className="w-full sm:w-auto bg-emerald-600 text-white font-semibold py-2 px-4 rounded-lg hover:bg-emerald-700 transition-colors flex items-center justify-center gap-2 text-sm whitespace-nowrap"
                        title={t('consolidatedDocButtonHint', lang)}
                    >
                        <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                            <path strokeLinecap="round" strokeLinejoin="round" d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                        </svg>
                        <span>
                            {t('consolidatedDocButton', lang)}
                            {reports.length > 1 && selectedIds.size > 0
                                ? ` (${selectedIds.size})`
                                : ''}
                        </span>
                    </button>
                    <button
                        type="button"
                        onClick={onLoadReport}
                        className="w-full sm:w-auto bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800/70 font-semibold py-2 px-4 rounded-lg hover:bg-emerald-100 dark:hover:bg-emerald-900/60 transition-colors flex items-center justify-center gap-2 text-sm whitespace-nowrap"
                        title={t('loadReport', lang)}
                    >
                        <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                            <path strokeLinecap="round" strokeLinejoin="round" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12" />
                        </svg>
                        <span>{t('loadButton', lang)}</span>
                    </button>
                </div>
            </div>

            {reports.length > 1 && (
                <div className="flex flex-wrap items-center justify-between gap-3 px-3.5 py-2.5 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800 rounded-xl text-xs">
                    <label className="flex items-center gap-2 cursor-pointer font-semibold text-slate-700 dark:text-slate-200">
                        <input
                            type="checkbox"
                            checked={allSelected}
                            onChange={() =>
                                setSelectedIds(
                                    allSelected
                                        ? new Set()
                                        : new Set(reports.map(r => r.id))
                                )
                            }
                            className="h-4 w-4 rounded border-slate-300 dark:border-slate-700 text-emerald-600 dark:text-emerald-400 focus:ring-emerald-500"
                        />
                        <span>
                            {allSelected
                                ? t('consolidatedDeselectAll', lang)
                                : t('consolidatedSelectAll', lang)}
                        </span>
                    </label>
                    <span className="text-slate-500 dark:text-slate-400 tabular-nums">
                        {t('consolidatedSelectedCount', lang, {
                            count: selectedIds.size,
                            total: reports.length,
                        })}
                    </span>
                </div>
            )}

            <div className="space-y-3">
                {reports.map(report => {
                    const cultureName = getCultureDisplayName(report.formData.culture, lang);
                    const title = report.formData.fieldName
                        ? `${report.formData.fieldName} (${cultureName})`
                        : cultureName;
                    const isChecked = selectedIds.has(report.id);

                    return (
                        <div
                            key={report.id}
                            className={`p-4 border rounded-xl flex flex-col md:flex-row justify-between items-start md:items-center gap-4 transition-colors ${
                                isChecked
                                    ? 'border-emerald-200 dark:border-emerald-800/70 bg-emerald-50/20 dark:bg-emerald-950/40 hover:bg-emerald-50/40 dark:hover:bg-emerald-950/60'
                                    : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50/70 dark:hover:bg-slate-800/70'
                            }`}
                        >
                            <div className="flex items-start gap-3 flex-grow">
                                {reports.length > 1 && (
                                    <input
                                        type="checkbox"
                                        checked={isChecked}
                                        onChange={() => toggleSelect(report.id)}
                                        aria-label={title}
                                        className="mt-1 h-4 w-4 rounded border-slate-300 dark:border-slate-700 text-emerald-600 dark:text-emerald-400 focus:ring-emerald-500 shrink-0 cursor-pointer"
                                    />
                                )}
                                <div className="flex-grow">
                                    <h3 className="font-bold text-base text-slate-900 dark:text-slate-100">
                                        {title}
                                    </h3>
                                    <p className="text-sm text-slate-600 dark:text-slate-300 tabular-nums mt-0.5">
                                        {report.formData.hybridName && (
                                            <>
                                                <span className="font-medium text-slate-800 dark:text-slate-100">
                                                    {t('hybridNameLabel', lang)}: {report.formData.hybridName}
                                                </span>{' '}
                                                ·{' '}
                                            </>
                                        )}
                                        {t('yieldLabel', lang)}: {report.formData.plannedYield} t/ha ·{' '}
                                        {t('areaLabel', lang)}: {report.formData.fieldArea || 1} ha
                                    </p>
                                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 tabular-nums">
                                        {t('savedOn', lang)}: {formatDate(report.timestamp, lang)}
                                    </p>
                                </div>
                            </div>
                            <div className="flex items-center gap-2 flex-shrink-0 w-full md:w-auto">
                                <button
                                    type="button"
                                    onClick={() => onEdit(report)}
                                    className="w-full md:w-auto flex-1 bg-emerald-600 text-white font-semibold py-2 px-4 rounded-lg hover:bg-emerald-700 transition-colors text-sm whitespace-nowrap inline-flex items-center justify-center gap-1.5"
                                >
                                    <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                        <path strokeLinecap="round" strokeLinejoin="round" d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z" />
                                    </svg>
                                    <span>{t('editButton', lang)}</span>
                                </button>
                                <button
                                    type="button"
                                    onClick={() => onView(report)}
                                    className="w-full md:w-auto flex-1 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800/70 font-semibold py-2 px-4 rounded-lg hover:bg-emerald-100 dark:hover:bg-emerald-900/60 transition-colors text-sm whitespace-nowrap"
                                >
                                    {t('viewButton', lang)}
                                </button>
                                <button
                                    type="button"
                                    onClick={() =>
                                        setPendingDeleteReport({
                                            id: report.id,
                                            title,
                                            meta: `${t('yieldLabel', lang)}: ${report.formData.plannedYield} t/ha · ${t('areaLabel', lang)}: ${report.formData.fieldArea || 1} ha · ${formatDate(report.timestamp, lang)}`,
                                        })
                                    }
                                    className="w-auto text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/60 p-2 rounded-lg transition-colors cursor-pointer"
                                    aria-label={t('deleteButton', lang)}
                                >
                                    <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                        <path strokeLinecap="round" strokeLinejoin="round" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                                    </svg>
                                </button>
                            </div>
                        </div>
                    );
                })}
            </div>

            {pendingDeleteReport && (
                <div
                    className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-[2px] p-4"
                    role="dialog"
                    aria-modal="true"
                    aria-labelledby="delete-report-confirm-title"
                    onClick={() => setPendingDeleteReport(null)}
                >
                    <div
                        className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-2xl p-6 space-y-5"
                        onClick={e => e.stopPropagation()}
                    >
                        <div className="flex items-start gap-3.5">
                            <div className="h-10 w-10 rounded-xl bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800/70 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0">
                                <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                    <path strokeLinecap="round" strokeLinejoin="round" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                                </svg>
                            </div>
                            <div className="min-w-0 space-y-1">
                                <h3
                                    id="delete-report-confirm-title"
                                    className="text-base font-bold text-slate-900 dark:text-slate-100"
                                >
                                    {lang === 'uk'
                                        ? 'Видалити збережений розрахунок?'
                                        : lang === 'es'
                                          ? '¿Eliminar el cálculo guardado?'
                                          : 'Delete saved calculation?'}
                                </h3>
                                <p className="text-sm font-semibold text-slate-800 dark:text-slate-200 break-words">
                                    «{pendingDeleteReport.title}»
                                </p>
                                <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                                    {pendingDeleteReport.meta}
                                </p>
                                <p className="text-xs text-rose-700 dark:text-rose-300 pt-1">
                                    {lang === 'uk'
                                        ? 'Цю дію неможливо скасувати — розрахунок буде видалено з господарства та хмари.'
                                        : lang === 'es'
                                          ? 'Esta acción no se puede deshacer: el cálculo se eliminará permanentemente.'
                                          : 'This action cannot be undone — the calculation will be permanently removed.'}
                                </p>
                            </div>
                        </div>
                        <div className="flex items-center justify-end gap-2.5 pt-1">
                            <button
                                type="button"
                                onClick={() => setPendingDeleteReport(null)}
                                className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 text-sm font-semibold transition-colors cursor-pointer"
                            >
                                {lang === 'uk' ? 'Скасувати' : lang === 'es' ? 'Cancelar' : 'Cancel'}
                            </button>
                            <button
                                type="button"
                                onClick={() => {
                                    const idToDelete = pendingDeleteReport.id;
                                    setPendingDeleteReport(null);
                                    onDelete(idToDelete);
                                }}
                                className="px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-sm font-semibold transition-colors cursor-pointer"
                            >
                                {lang === 'uk' ? 'Видалити' : lang === 'es' ? 'Eliminar' : 'Delete'}
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};