import React, { useEffect, useMemo, useRef, useState } from 'react';
import { CLOUD_SYNC_EVENT } from '../utils/cloudSync';
import type { CurrencyCode, SavedReport } from '../types';
import { Language, t } from '../i18n';
import { getCultureDisplayName } from '../utils/cropReferenceStorage';
import {
  buildConsolidatedReport,
  exportConsolidatedXlsx,
  formatCurrencyMapSummary,
  formatKgValue,
  formatMoneyValue,
  savePriceOverridesToDatabase,
  type PriceOverrideEntry,
} from '../utils/consolidatedReport';

interface ConsolidatedReportViewProps {
  reports: SavedReport[];
  initialSelectedIds: Set<string>;
  farmId?: string;
  farmName?: string;
  onBack: () => void;
  lang: Language;
}

export const ConsolidatedReportView: React.FC<ConsolidatedReportViewProps> = ({
  reports,
  initialSelectedIds,
  farmId,
  farmName,
  onBack,
  lang,
}) => {
  const loc: 'uk' | 'en' | 'es' = lang === 'uk' ? 'uk' : lang === 'es' ? 'es' : 'en';
  const documentRef = useRef<HTMLDivElement>(null);

  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => {
    const valid = new Set(reports.map((r) => r.id));
    const filtered = new Set(Array.from(initialSelectedIds).filter((id) => valid.has(id)));
    return filtered.size > 0 ? filtered : valid;
  });
  const [deductStock, setDeductStock] = useState<boolean>(true);
  const [showCoveredByStock, setShowCoveredByStock] = useState<boolean>(true);
  const [showPriceEditor, setShowPriceEditor] = useState<boolean>(false);
  const [priceOverrides, setPriceOverrides] = useState<Record<string, PriceOverrideEntry>>({});
  const [pricesSavedNotice, setPricesSavedNotice] = useState<boolean>(false);
  const [isExportingPdf, setIsExportingPdf] = useState<boolean>(false);
  const [dbVersion, setDbVersion] = useState<number>(0);

  useEffect(() => {
    const handleCloudSync = () => setDbVersion((v) => v + 1);
    window.addEventListener(CLOUD_SYNC_EVENT, handleCloudSync);
    return () => window.removeEventListener(CLOUD_SYNC_EVENT, handleCloudSync);
  }, []);

  const selectedReports = useMemo(
    () => reports.filter((r) => selectedIds.has(r.id)),
    [reports, selectedIds]
  );

  const docData = useMemo(() => {
    void dbVersion;
    return buildConsolidatedReport(selectedReports, lang, {
      deductStock,
      priceOverrides,
      farmId,
      farmName,
    });
  }, [selectedReports, lang, deductStock, priceOverrides, dbVersion, farmId, farmName]);

  const toggleReport = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const selectAllReports = () => {
    setSelectedIds(new Set(reports.map((r) => r.id)));
  };

  const clearAllReports = () => {
    setSelectedIds(new Set());
  };

  const handlePriceInputChange = (
    groupKey: string,
    rawVal: string,
    defaultCurrency: CurrencyCode
  ) => {
    setPricesSavedNotice(false);
    const trimmed = rawVal.trim();
    const parsed = trimmed === '' ? null : parseFloat(trimmed);
    setPriceOverrides((prev) => {
      const prevCurr = prev[groupKey]?.currency || defaultCurrency;
      if (parsed === null || Number.isNaN(parsed) || parsed < 0) {
        const next = { ...prev };
        delete next[groupKey];
        return next;
      }
      return {
        ...prev,
        [groupKey]: {
          pricePerTon: parsed,
          currency: prevCurr,
        },
      };
    });
  };

  const handleCurrencyChange = (
    groupKey: string,
    currency: CurrencyCode,
    fallbackPrice: number | null
  ) => {
    setPricesSavedNotice(false);
    setPriceOverrides((prev) => ({
      ...prev,
      [groupKey]: {
        pricePerTon: prev[groupKey]?.pricePerTon ?? fallbackPrice,
        currency,
      },
    }));
  };

  const handleSavePricesToDb = () => {
    const savedCount = savePriceOverridesToDatabase(
      priceOverrides,
      docData.allProcurementItems,
      loc
    );
    if (savedCount > 0) {
      setDbVersion((v) => v + 1);
    }
    setPricesSavedNotice(true);
    setTimeout(() => setPricesSavedNotice(false), 3500);
  };

  const handleDownloadPdf = async () => {
    const element = documentRef.current;
    const html2pdf = (window as any).html2pdf;
    if (!element || !html2pdf) {
      window.print();
      return;
    }
    setIsExportingPdf(true);
    const dateSlug = new Date().toISOString().slice(0, 10);
    const filename = `HarvestConsulting_Zvedenyi_Zvit_${dateSlug}.pdf`;
    try {
      const worker = html2pdf()
        .set({
          margin: [8, 8, 12, 8],
          filename,
          image: { type: 'jpeg', quality: 0.96 },
          html2canvas: { scale: 2, useCORS: true, logging: false },
          jsPDF: { unit: 'mm', format: 'a4', orientation: 'portrait' },
          pagebreak: { mode: ['css', 'legacy'], avoid: ['tr', '.pdf-avoid-break'] },
        })
        .from(element)
        .toPdf();

      await worker.get('pdf').then((pdf: any) => {
        const totalPages = pdf.internal.getNumberOfPages();
        const pageWidth = pdf.internal.pageSize.getWidth();
        const pageHeight = pdf.internal.pageSize.getHeight();
        for (let i = 1; i <= totalPages; i += 1) {
          pdf.setPage(i);
          pdf.setFontSize(8.5);
          pdf.setTextColor(120, 130, 145);
          pdf.text(`${i} / ${totalPages}`, pageWidth - 18, pageHeight - 5, {
            align: 'right',
          });
        }
      });

      await worker.save();
    } catch (err) {
      console.error('Consolidated PDF export failed, falling back to print', err);
      window.print();
    } finally {
      setIsExportingPdf(false);
    }
  };

  const handleExportXlsx = () => {
    exportConsolidatedXlsx(docData, lang);
  };

  const visibleProcurementGroups = useMemo(() => {
    if (showCoveredByStock) return docData.procurementGroups;
    return docData.procurementGroups
      .map((g) => ({
        ...g,
        items: g.items.filter((item) => item.toBuyKg > 0.05),
      }))
      .filter((g) => g.items.length > 0);
  }, [docData.procurementGroups, showCoveredByStock]);

  const hasAnyOverriddenPrice = Object.values(priceOverrides).some(
    (v) => v.pricePerTon !== null && v.pricePerTon > 0
  );

  const hasStockSavings =
    deductStock && docData.totals.totalStockUsedKg > 0.05;

  return (
    <div className="space-y-6">
      {/* Control Toolbar (hidden when printing) */}
      <div className="bg-white dark:bg-slate-900 p-5 md:p-6 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-5 print:hidden">
        <div className="flex flex-col lg:flex-row justify-between items-start lg:items-center gap-4 border-b border-slate-200 dark:border-slate-800 pb-4">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onBack}
              className="bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-semibold py-2 px-3.5 rounded-lg hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors flex items-center gap-1.5 text-sm whitespace-nowrap"
            >
              <svg
                xmlns="http://www.w3.org/2000/svg"
                className="h-4 w-4"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
                strokeWidth={2}
              >
                <path strokeLinecap="round" strokeLinejoin="round" d="M10 19l-7-7m0 0l7-7m-7 7h18" />
              </svg>
              <span>{t('consolidatedBackToReports', lang)}</span>
            </button>
            <div>
              <h2 className="text-xl md:text-2xl font-bold text-slate-900 dark:text-slate-100 tracking-tight">
                {t('consolidatedDocTitle', lang)}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums mt-0.5">
                {t('consolidatedSelectedCount', lang, {
                  count: selectedReports.length,
                  total: reports.length,
                })}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 w-full lg:w-auto">
            <button
              type="button"
              onClick={() => setShowPriceEditor((v) => !v)}
              disabled={selectedReports.length === 0}
              className="bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-700 font-semibold py-2 px-3.5 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800/70 transition-colors text-sm flex items-center gap-1.5 disabled:opacity-50"
            >
              <svg
                xmlns="http://www.w3.org/2000/svg"
                className="h-4 w-4 text-emerald-600 dark:text-emerald-400"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
                strokeWidth={2}
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M12 8c-1.657 0-3 .895-3 2s1.343 2 3 2 3 .895 3 2-1.343 2-3 2m0-8c1.11 0 2.08.402 2.599 1M12 8V7m0 1v8m0 0v1m0-1c-1.11 0-2.08-.402-2.599-1M21 12a9 9 0 11-18 0 9 9 0 0118 0z"
                />
              </svg>
              <span>
                {showPriceEditor
                  ? t('consolidatedHidePrices', lang)
                  : t('consolidatedEditPrices', lang)}
              </span>
            </button>

            <button
              type="button"
              onClick={handleExportXlsx}
              disabled={selectedReports.length === 0}
              className="bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800/70 font-semibold py-2 px-3.5 rounded-lg hover:bg-emerald-100 dark:hover:bg-emerald-900/60 transition-colors text-sm flex items-center gap-1.5 disabled:opacity-50"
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
                  d="M9 17v-2m3 2v-4m3 2v-6m-8-4h5l5 5v11a2 2 0 01-2 2H6a2 2 0 01-2-2V7a2 2 0 012-2z"
                />
              </svg>
              <span>{t('consolidatedExportXlsx', lang)}</span>
            </button>

            <button
              type="button"
              onClick={() => window.print()}
              disabled={selectedReports.length === 0}
              className="bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-700 font-semibold py-2 px-3.5 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800/70 transition-colors text-sm flex items-center gap-1.5 disabled:opacity-50"
            >
              <svg
                xmlns="http://www.w3.org/2000/svg"
                className="h-4 w-4 text-slate-500 dark:text-slate-400"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
                strokeWidth={2}
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M17 17h2a2 2 0 002-2v-4a2 2 0 00-2-2H5a2 2 0 00-2 2v4a2 2 0 002 2h2m2 4h6a2 2 0 002-2v-4a2 2 0 00-2-2H9a2 2 0 00-2 2v4a2 2 0 002 2zm8-12V5a2 2 0 00-2-2H9a2 2 0 00-2 2v4h10z"
                />
              </svg>
              <span>{t('consolidatedPrint', lang)}</span>
            </button>

            <button
              type="button"
              onClick={handleDownloadPdf}
              disabled={selectedReports.length === 0 || isExportingPdf}
              className="bg-emerald-600 text-white font-semibold py-2 px-4 rounded-lg hover:bg-emerald-700 transition-colors text-sm flex items-center gap-1.5 disabled:opacity-50"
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
                  d="M12 10v6m0 0l-3-3m3 3l3-3m2 8H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"
                />
              </svg>
              <span>
                {isExportingPdf
                  ? t('consolidatedExportingPdf', lang)
                  : t('consolidatedDownloadPdf', lang)}
              </span>
            </button>
          </div>
        </div>

        {/* Report Selection + Options */}
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              {t('consolidatedIncludedReportsTitle', lang)}
            </span>
            <div className="flex items-center gap-3 text-xs font-semibold">
              <button
                type="button"
                onClick={selectAllReports}
                className="text-emerald-700 dark:text-emerald-400 hover:underline"
              >
                {t('consolidatedSelectAll', lang)}
              </button>
              <span className="text-slate-300 dark:text-slate-600">|</span>
              <button
                type="button"
                onClick={clearAllReports}
                className="text-slate-600 dark:text-slate-300 hover:underline"
              >
                {t('consolidatedDeselectAll', lang)}
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {reports.map((rep, idx) => {
              const checked = selectedIds.has(rep.id);
              const cultureLabel = getCultureDisplayName(rep.formData.culture, lang);
              const fieldLabel =
                rep.formData.fieldName?.trim() ||
                (loc === 'uk' ? `Поле ${idx + 1}` : `Field ${idx + 1}`);
              return (
                <label
                  key={rep.id}
                  className={`flex items-start gap-2.5 p-3 rounded-xl border cursor-pointer transition-colors ${
                    checked
                      ? 'bg-emerald-50/50 dark:bg-emerald-950/40 border-emerald-300 dark:border-emerald-700/80'
                      : 'bg-slate-50/60 dark:bg-slate-800/45 border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/70'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleReport(rep.id)}
                    className="mt-0.5 h-4 w-4 rounded border-slate-300 dark:border-slate-700 text-emerald-600 dark:text-emerald-400 focus:ring-emerald-500"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                      {fieldLabel} ({cultureLabel})
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                      {rep.formData.fieldArea || 1} {loc === 'uk' ? 'га' : 'ha'} ·{' '}
                      {rep.formData.plannedYield} t/ha
                    </p>
                  </div>
                </label>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-6 pt-2 border-t border-slate-100 dark:border-slate-800/80">
            <label className="flex items-center gap-2 text-sm text-slate-700 dark:text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={deductStock}
                onChange={(e) => setDeductStock(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 dark:border-slate-700 text-emerald-600 dark:text-emerald-400 focus:ring-emerald-500"
              />
              <span className="font-medium">{t('consolidatedDeductStockToggle', lang)}</span>
            </label>

            {deductStock && (
              <label className="flex items-center gap-2 text-sm text-slate-700 dark:text-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={showCoveredByStock}
                  onChange={(e) => setShowCoveredByStock(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 dark:border-slate-700 text-emerald-600 dark:text-emerald-400 focus:ring-emerald-500"
                />
                <span className="font-medium">{t('consolidatedShowCoveredToggle', lang)}</span>
              </label>
            )}
          </div>
        </div>

        {/* Inline Price Editor Drawer */}
        {showPriceEditor && selectedReports.length > 0 && (
          <div className="border border-slate-200 dark:border-slate-800 rounded-xl bg-slate-50/70 dark:bg-slate-800/45 p-4 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  {t('consolidatedEditPrices', lang)}
                </h3>
                <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">
                  {t('consolidatedPriceEditorHint', lang)}
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {pricesSavedNotice && (
                  <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                    ✓ {t('consolidatedPricesSaved', lang)}
                  </span>
                )}
                <button
                  type="button"
                  onClick={handleSavePricesToDb}
                  disabled={!hasAnyOverriddenPrice}
                  className="bg-emerald-600 text-white font-semibold py-1.5 px-3 rounded-lg hover:bg-emerald-700 transition-colors text-xs disabled:opacity-45"
                >
                  {t('consolidatedSavePrices', lang)}
                </button>
              </div>
            </div>

            <div className="overflow-x-auto bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 dark:bg-slate-800/60 text-xs text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-800">
                  <tr>
                    <th className="py-2 px-3 text-left font-semibold">
                      {t('fertilizerNameHeader', lang)}
                    </th>
                    <th className="py-2 px-3 text-right font-semibold">
                      {t('consolidatedToBuyCol', lang)}
                    </th>
                    <th className="py-2 px-3 text-right font-semibold">
                      {t('consolidatedPricePerTonCol', lang)}
                    </th>
                    <th className="py-2 px-3 text-left font-semibold">
                      {loc === 'uk' ? 'Валюта' : 'Currency'}
                    </th>
                    <th className="py-2 px-3 text-right font-semibold">
                      {t('consolidatedSumCol', lang)}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                  {docData.allProcurementItems.map((item) => {
                    const ov = priceOverrides[item.groupKey];
                    const inputVal =
                      ov !== undefined
                        ? ov.pricePerTon !== null
                          ? String(ov.pricePerTon)
                          : ''
                        : item.pricePerTon !== null
                          ? String(item.pricePerTon)
                          : '';
                    return (
                      <tr key={item.groupKey}>
                        <td className="py-2 px-3 font-medium text-slate-900 dark:text-slate-100">
                          {item.name}
                          {item.compositionLabel && (
                            <span className="block text-xs text-slate-500 dark:text-slate-400 font-normal">
                              {item.compositionLabel}
                            </span>
                          )}
                        </td>
                        <td className="py-2 px-3 text-right tabular-nums text-slate-700 dark:text-slate-200 whitespace-nowrap">
                          {formatKgValue(item.toBuyKg, loc)}
                        </td>
                        <td className="py-2 px-3 text-right">
                          <input
                            type="number"
                            min="0"
                            step="10"
                            placeholder="0"
                            value={inputVal}
                            onChange={(e) =>
                              handlePriceInputChange(
                                item.groupKey,
                                e.target.value,
                                item.currency
                              )
                            }
                            className="w-28 text-right px-2.5 py-1 border border-slate-300 dark:border-slate-700 rounded-md text-sm tabular-nums focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500"
                          />
                        </td>
                        <td className="py-2 px-3">
                          <select
                            value={ov?.currency || item.currency}
                            onChange={(e) =>
                              handleCurrencyChange(
                                item.groupKey,
                                e.target.value as CurrencyCode,
                                item.pricePerTon
                              )
                            }
                            className="px-2 py-1 border border-slate-300 dark:border-slate-700 rounded-md text-xs bg-white dark:bg-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                          >
                            <option value="UAH">UAH (₴)</option>
                            <option value="USD">USD ($)</option>
                            <option value="EUR">EUR (€)</option>
                          </select>
                        </td>
                        <td className="py-2 px-3 text-right tabular-nums font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                          {item.toBuyCost !== null
                            ? formatMoneyValue(item.toBuyCost, item.currency, loc)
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

      {/* Empty selection guard */}
      {selectedReports.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 p-10 rounded-2xl border border-slate-200 dark:border-slate-800 text-center text-slate-600 dark:text-slate-300 text-sm">
          {t('consolidatedNoReportsSelected', lang)}
        </div>
      ) : (
        /* Document Sheet (PDF + Print Target) */
        <div
          ref={documentRef}
          id="consolidated-document-sheet"
          className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden print:border-0 print:rounded-none text-slate-900 dark:text-slate-100"
        >
          {/* Corporate Green Header Banner matching PDF reference */}
          <div className="bg-emerald-700 text-white px-6 py-4 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2">
            <div>
              <div className="text-xl font-extrabold tracking-tight">HarvestConsulting</div>
              <div className="text-xs text-emerald-100 mt-0.5">
                {t('consolidatedBannerSubtitle', lang)}
              </div>
            </div>
            <div className="text-xs text-emerald-50 font-medium tabular-nums text-left sm:text-right">
              {farmName && <div className="font-bold text-white">{farmName}</div>}
              <div>
                {t('consolidatedGeneratedOn', lang)}: {docData.generatedAtLabel}
              </div>
            </div>
          </div>

          <div className="p-6 md:p-8 space-y-8">
            <h1 className="text-xl md:text-2xl font-bold text-slate-900 dark:text-slate-100 tracking-tight">
              {t('consolidatedDocTitle', lang)}
            </h1>

            {/* Section 1: Objects & Areas */}
            <section className="space-y-2.5">
              <h2 className="text-base font-bold text-emerald-800 dark:text-emerald-300">
                {t('consolidatedSec1Title', lang)}
              </h2>
              <div className="overflow-x-auto border border-slate-300 dark:border-slate-700 rounded-sm">
                <table className="w-full text-xs md:text-sm border-collapse">
                  <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-700 dark:text-slate-200 border-b border-slate-300 dark:border-slate-700">
                    <tr>
                      <th className="py-2 px-3 text-left font-semibold border-r border-slate-200 dark:border-slate-800">
                        {t('cultureLabel', lang)}
                      </th>
                      <th className="py-2 px-3 text-left font-semibold border-r border-slate-200 dark:border-slate-800">
                        {t('fieldNameLabel', lang)}
                      </th>
                      <th className="py-2 px-3 text-left font-semibold border-r border-slate-200 dark:border-slate-800">
                        {t('plannedYieldLabel', lang)}
                      </th>
                      <th className="py-2 px-3 text-left font-semibold border-r border-slate-200 dark:border-slate-800">
                        {t('sowingDateLabel', lang)}
                      </th>
                      <th className="py-2 px-3 text-right font-semibold border-r border-slate-200 dark:border-slate-800">
                        {t('fieldAreaLabel', lang)}
                      </th>
                      <th className="py-2 px-3 text-right font-semibold">
                        {t('consolidatedCostCol', lang)}
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                    {docData.objects.map((obj) => (
                      <tr key={obj.reportId}>
                        <td className="py-2 px-3 text-slate-900 dark:text-slate-100 border-r border-slate-200 dark:border-slate-800">
                          {obj.cultureName}
                        </td>
                        <td className="py-2 px-3 text-slate-800 dark:text-slate-100 border-r border-slate-200 dark:border-slate-800">
                          {obj.fieldName}
                        </td>
                        <td className="py-2 px-3 text-slate-700 dark:text-slate-200 tabular-nums border-r border-slate-200 dark:border-slate-800">
                          {obj.plannedYield} t/ha
                        </td>
                        <td className="py-2 px-3 text-slate-700 dark:text-slate-200 tabular-nums border-r border-slate-200 dark:border-slate-800">
                          {obj.sowingDateLabel}
                        </td>
                        <td className="py-2 px-3 text-right text-slate-900 dark:text-slate-100 font-medium tabular-nums border-r border-slate-200 dark:border-slate-800 whitespace-nowrap">
                          {obj.areaHa} {loc === 'uk' ? 'га' : 'ha'}
                        </td>
                        <td className="py-2 px-3 text-right text-slate-900 dark:text-slate-100 font-medium tabular-nums whitespace-nowrap">
                          {formatCurrencyMapSummary(obj.demandCostByCurrency, loc)}
                        </td>
                      </tr>
                    ))}
                    {docData.objects.length > 1 && (
                      <tr className="bg-slate-50 dark:bg-slate-800/60 font-bold border-t border-slate-300 dark:border-slate-700">
                        <td
                          colSpan={4}
                          className="py-2 px-3 text-slate-900 dark:text-slate-100 border-r border-slate-200 dark:border-slate-800"
                        >
                          {t('consolidatedTotalRow', lang)} ({docData.objects.length})
                        </td>
                        <td className="py-2 px-3 text-right text-slate-900 dark:text-slate-100 tabular-nums border-r border-slate-200 dark:border-slate-800 whitespace-nowrap">
                          {docData.totalAreaHa} {loc === 'uk' ? 'га' : 'ha'}
                        </td>
                        <td className="py-2 px-3 text-right text-emerald-800 dark:text-emerald-300 tabular-nums whitespace-nowrap">
                          {formatCurrencyMapSummary(
                            docData.totals.demandCostByCurrency,
                            loc
                          )}
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </section>

            {/* Section 2: Consolidated Fertilizers, Stock, Prices & Sums */}
            <section className="space-y-2.5">
              <h2 className="text-base font-bold text-emerald-800 dark:text-emerald-300">
                {t('consolidatedSec2Title', lang)}{' '}
                <span className="font-bold">
                  {deductStock
                    ? t('consolidatedSec2WithStock', lang)
                    : t('consolidatedSec2WithoutStock', lang)}
                </span>
              </h2>

              <div className="overflow-x-auto border border-slate-300 dark:border-slate-700 rounded-sm">
                <table className="w-full text-xs md:text-sm border-collapse">
                  <thead className="bg-emerald-50 dark:bg-emerald-950/40 text-emerald-950 dark:text-emerald-200 border-b border-emerald-200 dark:border-emerald-800/70">
                    <tr>
                      <th className="py-2.5 px-3 text-left font-semibold border-r border-emerald-100 dark:border-emerald-800/70">
                        {t('consolidatedFertilizersCol', lang)}
                      </th>
                      <th className="py-2.5 px-3 text-right font-semibold border-r border-emerald-100 dark:border-emerald-800/70 whitespace-nowrap">
                        {t('consolidatedTotalNeedCol', lang)}
                      </th>
                      <th className="py-2.5 px-3 text-right font-semibold border-r border-emerald-100 dark:border-emerald-800/70 whitespace-nowrap">
                        {t('consolidatedInStockCol', lang)}
                      </th>
                      <th className="py-2.5 px-3 text-right font-semibold border-r border-emerald-100 dark:border-emerald-800/70 whitespace-nowrap">
                        {t('consolidatedToBuyCol', lang)}
                      </th>
                      <th className="py-2.5 px-3 text-right font-semibold border-r border-emerald-100 dark:border-emerald-800/70 whitespace-nowrap">
                        {t('consolidatedPricePerTonCol', lang)}
                      </th>
                      <th className="py-2.5 px-3 text-right font-semibold whitespace-nowrap">
                        {t('consolidatedSumCol', lang)}
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                    {visibleProcurementGroups.map((group) => (
                      <React.Fragment key={group.categoryKey}>
                        <tr className="bg-slate-100/80 dark:bg-slate-800 pdf-avoid-break">
                          <td
                            colSpan={6}
                            className="py-1.5 px-3 text-xs font-bold tracking-wide text-sky-900 dark:text-sky-200 uppercase"
                          >
                            {group.categoryLabel}
                          </td>
                        </tr>
                        {group.items.map((item) => (
                          <tr key={item.groupKey} className="pdf-avoid-break">
                            <td className="py-2.5 px-3 border-r border-slate-200 dark:border-slate-800 align-top">
                              <div className="font-semibold text-slate-900 dark:text-slate-100">
                                {item.name}
                              </div>
                              {(item.compositionLabel || item.manufacturer) && (
                                <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                                  ({[item.compositionLabel, item.manufacturer]
                                    .filter(Boolean)
                                    .join(' • ')})
                                </div>
                              )}
                            </td>
                            <td className="py-2.5 px-3 text-right tabular-nums text-slate-800 dark:text-slate-100 border-r border-slate-200 dark:border-slate-800 whitespace-nowrap align-top">
                              {formatKgValue(item.totalNeedKg, loc)}
                            </td>
                            <td className="py-2.5 px-3 text-right tabular-nums text-slate-600 dark:text-slate-300 border-r border-slate-200 dark:border-slate-800 whitespace-nowrap align-top">
                              {!deductStock ? (
                                <span className="text-slate-400">
                                  {t('consolidatedStockIgnored', lang)}
                                </span>
                              ) : item.stockKg > 0 ? (
                                formatKgValue(item.stockKg, loc)
                              ) : (
                                <span className="text-slate-400">
                                  {t('consolidatedNotInStock', lang)}
                                </span>
                              )}
                            </td>
                            <td
                              className={`py-2.5 px-3 text-right tabular-nums font-semibold border-r border-slate-200 dark:border-slate-800 whitespace-nowrap align-top ${
                                item.toBuyKg > 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-slate-400'
                              }`}
                            >
                              {formatKgValue(item.toBuyKg, loc)}
                            </td>
                            <td className="py-2.5 px-3 text-right tabular-nums text-slate-700 dark:text-slate-200 border-r border-slate-200 dark:border-slate-800 whitespace-nowrap align-top">
                              {item.pricePerTon !== null ? (
                                <div>
                                  <div>
                                    {formatMoneyValue(
                                      item.pricePerTon,
                                      item.currency,
                                      loc
                                    )}
                                  </div>
                                  {item.packagingInfo && (
                                    <div className="text-[11px] text-slate-400">
                                      {item.packagingInfo}
                                    </div>
                                  )}
                                </div>
                              ) : (
                                <span className="text-slate-400">
                                  {t('consolidatedNoPrice', lang)}
                                </span>
                              )}
                            </td>
                            <td className="py-2.5 px-3 text-right tabular-nums whitespace-nowrap align-top">
                              {item.toBuyCost !== null ? (
                                <div>
                                  <div className="font-semibold text-slate-900 dark:text-slate-100">
                                    ~ {formatMoneyValue(item.toBuyCost, item.currency, loc)}
                                  </div>
                                  {hasStockSavings &&
                                    item.demandCost !== null &&
                                    item.toBuyKg < item.totalNeedKg && (
                                      <div className="text-[11px] text-slate-400">
                                        {loc === 'uk' ? 'повна' : 'full'}:{' '}
                                        {formatMoneyValue(
                                          item.demandCost,
                                          item.currency,
                                          loc
                                        )}
                                      </div>
                                    )}
                                </div>
                              ) : (
                                <span className="text-slate-400">—</span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </React.Fragment>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="flex flex-col items-end gap-1 pt-1 text-right">
                {hasStockSavings &&
                  Object.keys(docData.totals.demandCostByCurrency).length > 0 && (
                    <div className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                      {t('consolidatedTotalDemandSum', lang)}:{' '}
                      <span className="font-medium text-slate-700 dark:text-slate-200">
                        {formatCurrencyMapSummary(
                          docData.totals.demandCostByCurrency,
                          loc
                        )}
                      </span>
                    </div>
                  )}
                <div className="text-sm md:text-base font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                  {t('consolidatedEstimatedSum', lang)}:{' '}
                  <span className="text-emerald-800 dark:text-emerald-300">
                    {formatCurrencyMapSummary(docData.totals.toBuyCostByCurrency, loc)}
                  </span>
                </div>
              </div>
            </section>

            {/* Section 3: Monthly Delivery Schedule (-30 days before application) */}
            {docData.deliverySchedule.months.length > 0 && (
              <section className="space-y-3 pt-2">
                <div>
                  <h2 className="text-base font-bold text-emerald-800 dark:text-emerald-300">
                    {loc === 'uk'
                      ? '3. Графік поставок добрив по місяцях (−30 днів до внесення)'
                      : loc === 'es'
                        ? '3. Cronograma de entregas por mes (−30 días antes de la aplicación)'
                        : '3. Monthly Fertilizer Delivery Schedule (−30 days before application)'}{' '}
                    <span>
                      {deductStock
                        ? t('consolidatedSec3WithStock', lang)
                        : t('consolidatedSec3WithoutStock', lang)}
                    </span>
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    {loc === 'uk'
                      ? 'Строки поставки розраховано автоматично як дата планового внесення мінус 30 днів та згруповано за місяцями поставки.'
                      : loc === 'es'
                        ? 'Los plazos de entrega se calculan automáticamente como 30 días antes de la fecha de aplicación y se agrupan por mes.'
                        : 'Delivery deadlines are calculated automatically as 30 days prior to planned application and grouped by delivery month.'}
                  </p>
                </div>

                <div className="overflow-x-auto border border-slate-300 dark:border-slate-700 rounded-sm">
                  <table className="w-full text-xs md:text-sm border-collapse">
                    <thead className="bg-amber-50/90 dark:bg-amber-950/40 text-slate-900 dark:text-slate-100 border-b border-amber-200 dark:border-amber-800/70">
                      <tr>
                        <th className="py-2 px-3 text-left font-semibold border-r border-amber-100 dark:border-amber-800/70">
                          {loc === 'uk' ? 'Вид та назва добрива' : loc === 'es' ? 'Tipo y fertilizante' : 'Fertilizer Type & Name'}
                        </th>
                        <th className="py-2 px-3 text-left font-semibold border-r border-amber-100 dark:border-amber-800/70 whitespace-nowrap">
                          {loc === 'uk' ? 'Строк поставки (−30 дн.)' : loc === 'es' ? 'Plazo entrega (−30 d.)' : 'Delivery Deadline (−30d)'}
                        </th>
                        <th className="py-2 px-3 text-right font-semibold border-r border-amber-100 dark:border-amber-800/70 whitespace-nowrap">
                          {deductStock
                            ? loc === 'uk'
                              ? 'До закупівлі'
                              : 'To Buy'
                            : loc === 'uk'
                              ? 'Кількість'
                              : 'Quantity'}
                        </th>
                        <th className="py-2 px-3 text-right font-semibold whitespace-nowrap">
                          {loc === 'uk' ? 'Орієнтовна вартість' : loc === 'es' ? 'Costo estimado' : 'Estimated Cost'}
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                      {docData.deliverySchedule.months.map((mGroup) => {
                        const visibleItems = deductStock
                          ? mGroup.items.filter((it) => it.toBuyKg > 0.05 || showCoveredByStock)
                          : mGroup.items;
                        if (visibleItems.length === 0) return null;
                        const monthQty = deductStock ? mGroup.toBuyKg : mGroup.totalKg;
                        const monthCostMap = deductStock
                          ? mGroup.toBuyCostByCurrency
                          : mGroup.costByCurrency;
                        return (
                          <React.Fragment key={mGroup.monthKey}>
                            <tr className="bg-slate-100/90 dark:bg-slate-800/90 pdf-avoid-break">
                              <td
                                colSpan={2}
                                className="py-1.5 px-3 text-xs font-bold tracking-wide text-amber-900 dark:text-amber-300 uppercase"
                              >
                                {mGroup.monthLabel}
                              </td>
                              <td className="py-1.5 px-3 text-right text-xs font-bold tabular-nums text-slate-800 dark:text-slate-100 whitespace-nowrap">
                                {formatKgValue(monthQty, loc)}
                              </td>
                              <td className="py-1.5 px-3 text-right text-xs font-bold tabular-nums text-emerald-800 dark:text-emerald-300 whitespace-nowrap">
                                {formatCurrencyMapSummary(monthCostMap, loc)}
                              </td>
                            </tr>
                            {visibleItems.map((item) => {
                              const qtyVal = deductStock ? item.toBuyKg : item.quantityKg;
                              const costVal = deductStock
                                ? item.toBuyEstimatedCost
                                : item.estimatedCost;
                              return (
                                <tr
                                  key={`${mGroup.monthKey}-${item.groupKey}`}
                                  className="pdf-avoid-break"
                                >
                                  <td className="py-2 px-3 border-r border-slate-200 dark:border-slate-800 align-top">
                                    <div className="font-medium text-slate-900 dark:text-slate-100">
                                      {item.name}
                                    </div>
                                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                                      {item.categoryLabel}
                                    </div>
                                  </td>
                                  <td className="py-2 px-3 border-r border-slate-200 dark:border-slate-800 align-top whitespace-nowrap tabular-nums">
                                    <div className="font-semibold text-amber-800 dark:text-amber-300">
                                      {item.deliveryDeadlineLabel}
                                    </div>
                                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                                      {loc === 'uk' ? 'внесення' : 'appl.'}: {item.applicationPeriodLabel}
                                    </div>
                                  </td>
                                  <td className="py-2 px-3 text-right tabular-nums text-slate-800 dark:text-slate-100 border-r border-slate-200 dark:border-slate-800 whitespace-nowrap align-top">
                                    <div className="font-semibold">{formatKgValue(qtyVal, loc)}</div>
                                    {deductStock && item.toBuyKg < item.quantityKg && (
                                      <div className="text-[11px] text-slate-400">
                                        {loc === 'uk' ? 'потреба' : 'need'}: {formatKgValue(item.quantityKg, loc)}
                                      </div>
                                    )}
                                  </td>
                                  <td className="py-2 px-3 text-right tabular-nums whitespace-nowrap align-top">
                                    {costVal !== null ? (
                                      <span className="font-semibold text-slate-900 dark:text-slate-100">
                                        ~ {formatMoneyValue(costVal, item.currency, loc)}
                                      </span>
                                    ) : (
                                      <span className="text-slate-400">—</span>
                                    )}
                                  </td>
                                </tr>
                              );
                            })}
                          </React.Fragment>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </section>
            )}

            {/* Section 4: Detailed Field Programs */}
            {docData.detailedPrograms.length > 0 && (
              <section className="space-y-6 pt-2">
                <h2 className="text-base font-bold text-emerald-800 dark:text-emerald-300">
                  {t('consolidatedSec4Title', lang)}
                </h2>

                {docData.detailedPrograms.map((prog) => (
                  <div key={prog.reportId} className="space-y-2">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <h3 className="text-sm md:text-base font-bold text-slate-900 dark:text-slate-100">
                        {prog.title}
                      </h3>
                      {Object.keys(prog.totalCostByCurrency).length > 0 && (
                        <span className="text-xs font-semibold text-slate-600 dark:text-slate-300 tabular-nums">
                          {t('consolidatedCostCol', lang)}:{' '}
                          <span className="text-emerald-800 dark:text-emerald-300">
                            {formatCurrencyMapSummary(prog.totalCostByCurrency, loc)}
                          </span>
                        </span>
                      )}
                    </div>

                    <div className="overflow-x-auto border border-slate-300 dark:border-slate-700 rounded-sm">
                      <table className="w-full text-xs md:text-sm border-collapse">
                        <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-700 dark:text-slate-200 border-b border-slate-300 dark:border-slate-700">
                          <tr>
                            <th className="py-2 px-3 text-left font-semibold border-r border-slate-200 dark:border-slate-800">
                              {t('consolidatedStageCol', lang)}
                            </th>
                            <th className="py-2 px-3 text-left font-semibold border-r border-slate-200 dark:border-slate-800 whitespace-nowrap">
                              {t('consolidatedDateCol', lang)}
                            </th>
                            <th className="py-2 px-3 text-left font-semibold border-r border-slate-200 dark:border-slate-800">
                              {t('consolidatedFertilizersCol', lang)}
                            </th>
                            <th className="py-2 px-3 text-right font-semibold border-r border-slate-200 dark:border-slate-800 whitespace-nowrap">
                              {t('consolidatedRateCol', lang)}
                            </th>
                            <th className="py-2 px-3 text-right font-semibold border-r border-slate-200 dark:border-slate-800 whitespace-nowrap">
                              {t('consolidatedFieldQtyCol', lang)}
                            </th>
                            <th className="py-2 px-3 text-right font-semibold whitespace-nowrap">
                              {t('consolidatedCostCol', lang)}
                            </th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                          {prog.stages.map((st, sIdx) =>
                            st.fertilizers.map((fert, fIdx) => (
                              <tr
                                key={`${prog.reportId}-${sIdx}-${fIdx}`}
                                className="pdf-avoid-break"
                              >
                                {fIdx === 0 && (
                                  <>
                                    <td
                                      rowSpan={st.fertilizers.length}
                                      className="py-2 px-3 text-slate-700 dark:text-slate-200 font-medium border-r border-slate-200 dark:border-slate-800 align-top"
                                    >
                                      {st.stageNo}
                                    </td>
                                    <td
                                      rowSpan={st.fertilizers.length}
                                      className="py-2 px-3 text-slate-700 dark:text-slate-200 tabular-nums border-r border-slate-200 dark:border-slate-800 align-top whitespace-nowrap"
                                    >
                                      {st.dateLabel}
                                    </td>
                                  </>
                                )}
                                <td className="py-2 px-3 border-r border-slate-200 dark:border-slate-800 align-top">
                                  <div className="font-medium text-slate-900 dark:text-slate-100">
                                    {fert.name}
                                  </div>
                                  {(fert.compositionLabel || fert.manufacturer) && (
                                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                                      ({[fert.compositionLabel, fert.manufacturer]
                                        .filter(Boolean)
                                        .join(' • ')})
                                    </div>
                                  )}
                                </td>
                                <td className="py-2 px-3 text-right tabular-nums text-slate-800 dark:text-slate-100 border-r border-slate-200 dark:border-slate-800 whitespace-nowrap align-top">
                                  {fert.rateKgPerHa} {loc === 'uk' ? 'кг/га' : 'kg/ha'}
                                </td>
                                <td className="py-2 px-3 text-right tabular-nums font-semibold text-emerald-700 dark:text-emerald-400 border-r border-slate-200 dark:border-slate-800 whitespace-nowrap align-top">
                                  {formatKgValue(fert.totalKg, loc)}
                                </td>
                                <td className="py-2 px-3 text-right tabular-nums text-slate-800 dark:text-slate-100 whitespace-nowrap align-top">
                                  {fert.cost !== null
                                    ? formatMoneyValue(fert.cost, fert.currency, loc)
                                    : '—'}
                                </td>
                              </tr>
                            ))
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>
                ))}
              </section>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
