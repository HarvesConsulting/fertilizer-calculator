import React, { useEffect, useMemo, useRef, useState } from 'react';
import { auth } from '../firebase';
import { CLOUD_SYNC_EVENT, pushStockItemToCloud } from '../utils/cloudSync';
import type {
  CompatibilityRule,
  CurrencyCode,
  FertilizerCatalogItem,
  FertilizerPriceItem,
  FertilizerStockItem,
  PriceParseTarget,
  SavedReport,
} from '../types';
import { getCultureDisplayName } from '../utils/cropReferenceStorage';
import {
  DB_STORAGE_KEYS,
  getCompatibilityStatus,
  INITIAL_COMPATIBILITY_RULES,
  INITIAL_PRICE_ITEMS,
  loadCatalogFromStorage,
  loadFromDbStorage,
} from '../data/fertilizerDatabases';
import {
  DEFAULT_FARM_ID,
  loadFarmProfiles,
  loadFarmStock,
  saveFarmStock,
} from '../utils/farmProfiles';
import {
  isManualTopdressingMode,
  isNonIrrigatedTopdressingCrop,
} from '../utils/fertigationCalculator';
import { t } from '../i18n';
import {
  assessCoverageStatus,
  ConsolidatedComparisonTable,
  CoverageLegend,
  type SummaryFieldAnalysis,
} from './ConsolidatedComparisonTable';
import {
  assessSoilParam,
  CURRENCY_SYMBOLS,
  extractSystemBreakdown,
  normalizeFertNameKey,
  savedReportToAnalysisSystem,
  type ExtractedSystemEntry,
  type NomenclatureLine,
  type NutritionAnalysisViewProps,
  type StageKey,
} from './NutritionAnalysisView';
import { CURRENCY_TO_UAH } from '../utils/autoSystemOptimizer';
import {
  addCalendarDays,
  buildMonthlyDeliverySchedule,
  DELIVERY_LEAD_TIME_DAYS,
  getFertilizerTypeLabel,
  parseApplicationAnchorDate,
  type DeliveryApplicationEvent,
  type DeliveryCategoryKey,
} from '../utils/deliverySchedule';

declare const XLSX: any;

function inferDeliveryCategory(
  fertId: string | null,
  stage: StageKey,
  catalogItem: FertilizerCatalogItem | undefined
): DeliveryCategoryKey {
  if (catalogItem) return catalogItem.category;
  if (stage === 'amendment') return 'amendment';
  if (stage === 'starter') return 'complex';
  if (fertId === 'ammonium-nitrate' || fertId === 'urea' || fertId === 'kas-32') return 'nitrogen';
  if (
    fertId === 'phosphoric-acid' ||
    fertId === 'superphosphate' ||
    fertId === 'double-superphosphate' ||
    fertId === 'ammophos'
  ) {
    return 'phosphorus';
  }
  if (fertId === 'potassium-sulfate' || fertId === 'potassium-chloride' || fertId === 'potassium-nitrate') {
    return 'potassium';
  }
  if (fertId === 'calcium-nitrate' || fertId === 'magnesium-sulfate' || fertId === 'gypsum') {
    return 'calcium_magnesium';
  }
  return 'other';
}

function toUah(amount: number, currency: CurrencyCode): number {
  return amount * (CURRENCY_TO_UAH[currency] || 1);
}

function formatMoneyUah(val: number, decimals = 0): string {
  return `${val.toLocaleString('uk-UA', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })} ₴`;
}

function formatMassKg(kg: number, loc: 'uk' | 'en' | 'es'): string {
  const unitKg = loc === 'uk' ? 'кг' : 'kg';
  const unitT = loc === 'uk' ? 'т' : 't';
  if (kg >= 1000) {
    return `${(kg / 1000).toLocaleString('uk-UA', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })} ${unitT}`;
  }
  return `${kg.toLocaleString('uk-UA', {
    minimumFractionDigits: kg > 0 && kg < 10 ? 1 : 0,
    maximumFractionDigits: 1,
  })} ${unitKg}`;
}

function formatAreaHa(area: number, loc: 'uk' | 'en' | 'es'): string {
  const unit = loc === 'uk' ? 'га' : 'ha';
  return `${area.toLocaleString('uk-UA', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  })} ${unit}`;
}

function estimatePackaging(
  deficitKg: number,
  catalogItem: FertilizerCatalogItem | undefined,
  stage: StageKey,
  loc: 'uk' | 'en' | 'es'
): { primary: string; detail: string } {
  if (deficitKg <= 0.01) {
    return { primary: '—', detail: '' };
  }
  const unitKg = loc === 'uk' ? 'кг' : 'kg';
  const form = catalogItem?.form;
  const cat = catalogItem?.category;

  let packSize = 50;
  let packLabel = loc === 'uk' ? 'міш.' : loc === 'es' ? 'sacos' : 'bags';

  if (form === 'liquid') {
    packSize = deficitKg >= 1000 ? 1000 : 20;
    packLabel =
      packSize === 1000
        ? loc === 'uk'
          ? 'єврокуб.'
          : 'IBC'
        : loc === 'uk'
          ? 'кан.'
          : loc === 'es'
            ? 'bid.'
            : 'cans';
  } else if (stage === 'amendment' || cat === 'amendment') {
    packSize = 1000;
    packLabel = loc === 'uk' ? 'біг-бег.' : 'big-bags';
  } else if (stage === 'fertigation' || cat === 'water_soluble' || form === 'crystalline') {
    packSize = 25;
    packLabel = loc === 'uk' ? 'міш.' : loc === 'es' ? 'sacos' : 'bags';
  } else if (deficitKg >= 2000) {
    packSize = 500;
    packLabel = loc === 'uk' ? 'біг-бег.' : 'big-bags';
  }

  const exactUnits = deficitKg / packSize;
  const roundedUnits = Math.ceil(exactUnits);
  const exactStr = exactUnits.toLocaleString('uk-UA', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  });

  return {
    primary: `${roundedUnits.toLocaleString('uk-UA')} ${packLabel}`,
    detail: `(${exactStr} × ${packSize} ${unitKg})`,
  };
}

function formatCatalogComposition(
  item: FertilizerCatalogItem | undefined,
  loc: 'uk' | 'en' | 'es'
): string {
  if (!item) return '';
  const c = item.composition;
  const parts: string[] = [];
  if (c?.n) parts.push(`N ${c.n}%`);
  if (c?.p2o5) parts.push(`P₂O₅ ${c.p2o5}%`);
  if (c?.k2o) parts.push(`K₂O ${c.k2o}%`);
  if (c?.cao) parts.push(`CaO ${c.cao}%`);
  if (c?.mgo) parts.push(`MgO ${c.mgo}%`);
  if (c?.s) parts.push(`S ${c.s}%`);
  const comp = parts.join(' · ');
  const formLabel =
    item.form === 'liquid'
      ? loc === 'uk'
        ? 'рідке'
        : 'liquid'
      : item.form === 'crystalline'
        ? loc === 'uk'
          ? 'водорозчинне'
          : 'soluble'
        : item.form === 'powder'
          ? loc === 'uk'
            ? 'порошок'
            : 'powder'
          : loc === 'uk'
            ? 'гранульоване'
            : 'granular';
  const mfg = item.manufacturer ? ` · ${item.manufacturer}` : '';
  return comp ? `${comp} · ${formLabel}${mfg}` : `${formLabel}${mfg}`;
}

function getStageBadgeMeta(
  stage: StageKey,
  loc: 'uk' | 'en' | 'es'
): { label: string; cls: string } {
  if (stage === 'fertigation') {
    return {
      label: loc === 'uk' ? 'Фертигація' : loc === 'es' ? 'Fertirriego' : 'Fertigation',
      cls: 'bg-sky-50 dark:bg-sky-950/40 text-sky-700 dark:text-sky-400 border-sky-200/80 dark:border-sky-800/70',
    };
  }
  if (stage === 'starter') {
    return {
      label: loc === 'uk' ? 'Стартове' : loc === 'es' ? 'Arranque' : 'Starter',
      cls: 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 border-emerald-200/80 dark:border-emerald-800/70',
    };
  }
  if (stage === 'amendment') {
    return {
      label: loc === 'uk' ? 'Меліорація' : loc === 'es' ? 'Enmienda' : 'Amendment',
      cls: 'bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-400 border-amber-200/80 dark:border-amber-800/70',
    };
  }
  return {
    label: loc === 'uk' ? 'Основне' : loc === 'es' ? 'Fondo' : 'Basic',
    cls: 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200/80 dark:border-slate-700',
  };
}

function getSoilLevelBadgeClass(level: 'low' | 'medium' | 'optimal' | 'high'): string {
  if (level === 'low') return 'bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-400 border-rose-200 dark:border-rose-800/70';
  if (level === 'medium') return 'bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-400 border-amber-200 dark:border-amber-800/70';
  if (level === 'high') return 'bg-sky-50 dark:bg-sky-950/40 text-sky-700 dark:text-sky-400 border-sky-200 dark:border-sky-800/70';
  return 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 border-emerald-200 dark:border-emerald-800/70';
}

function escapeCsvCell(val: string | number | null | undefined): string {
  const s = val === null || val === undefined ? '' : String(val);
  if (/[",;\n\r]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

function escapeHtmlText(str: string): string {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function triggerFileDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

interface AggregatedFertilizerRow {
  groupKey: string;
  fertilizerId: string | null;
  name: string;
  catalogItem?: FertilizerCatalogItem;
  primaryStage: StageKey;
  stages: StageKey[];
  stageLabel: string;
  systemsCount: number;
  applicationsCount: number;
  totalKg: number;
  totalTons: number;
  stockAvailableKg: number;
  deficitKg: number;
  bestPrice: FertilizerPriceItem | null;
  currency: CurrencyCode;
  grossCostUah: number | null;
  netBuyCostUah: number | null;
  stockSavingsUah: number;
  usages: {
    optionId: string;
    report: SavedReport;
    fieldLabel: string;
    cultureLabel: string;
    area: number;
    stage: StageKey;
    stageLabel: string;
    rateKgPerHa: number;
    totalKg: number;
    costUah: number | null;
  }[];
}

export const NutritionAnalysisDashboard: React.FC<NutritionAnalysisViewProps> = ({
  lang,
  farmId = DEFAULT_FARM_ID,
  farmName,
  reports,
  onOpenConstructor,
  onEditReport,
  onParsePrices,
  onOpenStockDb,
}) => {
  const loc = lang === 'uk' ? 'uk' : lang === 'es' ? 'es' : 'en';

  const [catalog, setCatalog] = useState<FertilizerCatalogItem[]>(() => loadCatalogFromStorage());
  const [stockItems, setStockItems] = useState<FertilizerStockItem[]>(() => loadFarmStock(farmId));
  const [priceItems, setPriceItems] = useState<FertilizerPriceItem[]>(() =>
    loadFromDbStorage(DB_STORAGE_KEYS.PRICES, INITIAL_PRICE_ITEMS)
  );
  const [compatRules, setCompatRules] = useState<CompatibilityRule[]>(() =>
    loadFromDbStorage(DB_STORAGE_KEYS.COMPATIBILITY, INITIAL_COMPATIBILITY_RULES)
  );

  // Two-tab view + unified filter toolbar
  const [activeTab, setActiveTab] = useState<'fertilizers' | 'fields'>('fertilizers');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [cultureFilter, setCultureFilter] = useState<string>('all');
  const [irrigationFilter, setIrrigationFilter] = useState<'all' | 'irrigated' | 'rainfed'>('all');
  const [stageFilter, setStageFilter] = useState<'all' | StageKey>('all');

  // Column sorting
  const [fertSortDir, setFertSortDir] = useState<'desc' | 'asc'>('desc');
  const [fieldSortDir, setFieldSortDir] = useState<'desc' | 'asc'>('desc');

  // Expandable rows, notes drawer, summary view, report menu
  const [expandedFertKeys, setExpandedFertKeys] = useState<Record<string, boolean>>({});
  const [expandedFieldIds, setExpandedFieldIds] = useState<Record<string, boolean>>({});
  const [showNotesDrawer, setShowNotesDrawer] = useState<boolean>(false);
  const [showSummaryTable, setShowSummaryTable] = useState<boolean>(false);
  const [showReportMenu, setShowReportMenu] = useState<boolean>(false);
  const reportMenuRef = useRef<HTMLDivElement | null>(null);

  // Inline quick stock entry
  const [editingStockKey, setEditingStockKey] = useState<string | null>(null);
  const [editingStockValue, setEditingStockValue] = useState<string>('');

  useEffect(() => {
    const reload = () => {
      setCatalog(loadCatalogFromStorage());
      setStockItems(loadFarmStock(farmId));
      setPriceItems(loadFromDbStorage(DB_STORAGE_KEYS.PRICES, INITIAL_PRICE_ITEMS));
      setCompatRules(loadFromDbStorage(DB_STORAGE_KEYS.COMPATIBILITY, INITIAL_COMPATIBILITY_RULES));
    };
    reload();
    window.addEventListener(CLOUD_SYNC_EVENT, reload);
    return () => window.removeEventListener(CLOUD_SYNC_EVENT, reload);
  }, [farmId]);

  useEffect(() => {
    if (!showReportMenu) return;
    const handleOutside = (e: MouseEvent) => {
      if (reportMenuRef.current && !reportMenuRef.current.contains(e.target as Node)) {
        setShowReportMenu(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [showReportMenu]);

  const sourceOptions = useMemo(() => {
    return reports.map((rep) => {
      const sys = savedReportToAnalysisSystem(rep, lang);
      const dateStr = new Date(rep.timestamp).toLocaleDateString(
        loc === 'uk' ? 'uk-UA' : loc === 'es' ? 'es-ES' : 'en-US',
        { day: '2-digit', month: '2-digit', year: 'numeric' }
      );
      return {
        id: `report-${rep.id}`,
        report: rep,
        dateStr,
        label: `${sys.label} (${dateStr})`,
        shortLabel: sys.label,
        system: sys,
      };
    });
  }, [reports, lang, loc]);

  const catalogMap = useMemo(() => {
    const map = new Map<string, FertilizerCatalogItem>();
    catalog.forEach((c) => map.set(c.id, c));
    return map;
  }, [catalog]);

  const catalogNameById = useMemo(() => {
    const map = new Map<string, string>();
    catalog.forEach((c) => map.set(c.id, c.name));
    return map;
  }, [catalog]);

  const { stockByFertId, stockByNormName } = useMemo(() => {
    const byId = new Map<string, number>();
    const byName = new Map<string, number>();
    stockItems.forEach((s) => {
      byId.set(s.fertilizerId, (byId.get(s.fertilizerId) || 0) + s.quantityKg);
      const fertName =
        catalogMap.get(s.fertilizerId)?.name ||
        (s.fertilizerId.startsWith('custom:') ? s.fertilizerId.slice(7) : '');
      if (fertName) {
        const key = normalizeFertNameKey(fertName);
        byName.set(key, (byName.get(key) || 0) + s.quantityKg);
      }
    });
    return { stockByFertId: byId, stockByNormName: byName };
  }, [stockItems, catalogMap]);

  const { priceByFertId, priceByNormName } = useMemo(() => {
    const pickBetter = (existing: FertilizerPriceItem | undefined, next: FertilizerPriceItem) => {
      if (!existing) return next;
      if (existing.currency !== 'UAH' && next.currency === 'UAH') return next;
      if (existing.currency === next.currency && next.currentPricePerTon < existing.currentPricePerTon) {
        return next;
      }
      return existing;
    };
    const byId = new Map<string, FertilizerPriceItem>();
    const byName = new Map<string, FertilizerPriceItem>();
    priceItems.forEach((p) => {
      byId.set(p.fertilizerId, pickBetter(byId.get(p.fertilizerId), p));
      const fertName =
        catalogMap.get(p.fertilizerId)?.name ||
        (p.fertilizerId.startsWith('custom:') ? p.fertilizerId.slice(7) : '');
      if (fertName) {
        const key = normalizeFertNameKey(fertName);
        byName.set(key, pickBetter(byName.get(key), p));
      }
    });
    return { priceByFertId: byId, priceByNormName: byName };
  }, [priceItems, catalogMap]);

  // Compute full breakdown for every saved calculation
  const allSystemAnalyses = useMemo(() => {
    return sourceOptions.map((opt) => {
      const sys = opt.system;
      const { formData } = sys;
      const area = Math.max(0.01, parseFloat(formData.fieldArea || '1') || 1);
      const yieldVal = parseFloat(formData.plannedYield || '0') || 0;
      const cultureKey = formData.culture || '';
      const cultureName = getCultureDisplayName(cultureKey, lang);
      const isRainfed =
        isManualTopdressingMode(formData) || sys.calculationType === 'basic';

      const breakdown = extractSystemBreakdown(sys, catalogNameById, lang, loc);
      const {
        entries,
        fertigationIdsForCompat,
        suppliedActive,
        effectiveFertigationNeeds,
        results,
        phVal,
        needsAmendment,
        effectiveAmendmentKey,
      } = breakdown;

      const makeLine = (entry: ExtractedSystemEntry): NomenclatureLine => {
        const totalKg = Math.round(entry.rateKgPerHa * area * 10) / 10;
        const totalTons = totalKg / 1000;
        const catalogName = entry.fertilizerId ? catalogMap.get(entry.fertilizerId)?.name : undefined;
        const displayName = catalogName || entry.fallbackName;
        const customKey = `custom:${displayName.trim()}`;
        const normNameKey = normalizeFertNameKey(displayName);

        const stockAvailableKg =
          (entry.fertilizerId ? stockByFertId.get(entry.fertilizerId) : undefined) ??
          stockByFertId.get(customKey) ??
          stockByNormName.get(normNameKey) ??
          0;
        const deficitKg = Math.max(0, totalKg - stockAvailableKg);
        const bestPrice =
          (entry.fertilizerId ? priceByFertId.get(entry.fertilizerId) : undefined) ??
          priceByFertId.get(customKey) ??
          priceByNormName.get(normNameKey) ??
          null;
        const currency: CurrencyCode = bestPrice?.currency || 'UAH';
        const costTotal = bestPrice ? totalTons * bestPrice.currentPricePerTon : null;
        const costPerHa = costTotal !== null ? costTotal / area : null;

        return {
          key: `${opt.id}-${entry.key}`,
          fertilizerId: entry.fertilizerId,
          name: displayName,
          stage: entry.stage,
          stageLabel: entry.stageLabel,
          sourceLabel: opt.shortLabel,
          rateKgPerHa: entry.rateKgPerHa,
          totalKg,
          totalTons,
          stockAvailableKg,
          deficitKg,
          bestPrice,
          costTotal,
          costPerHa,
          currency,
          note: entry.note,
        };
      };

      const lines: NomenclatureLine[] = entries.map(makeLine);

      const consolidatedMap = new Map<string, NomenclatureLine>();
      lines.forEach((line) => {
        const groupKey = line.fertilizerId || normalizeFertNameKey(line.name);
        const existing = consolidatedMap.get(groupKey);
        if (!existing) {
          consolidatedMap.set(groupKey, {
            ...line,
            key: `${opt.id}-cons-${groupKey}`,
            stageLabel: line.stageLabel,
          });
        } else {
          const nextTotalKg = Math.round((existing.totalKg + line.totalKg) * 10) / 10;
          const nextTotalTons = nextTotalKg / 1000;
          const nextRate = Math.round((existing.rateKgPerHa + line.rateKgPerHa) * 10) / 10;
          const nextDeficit = Math.max(0, nextTotalKg - existing.stockAvailableKg);
          const nextCostTotal = existing.bestPrice
            ? nextTotalTons * existing.bestPrice.currentPricePerTon
            : null;
          const nextCostPerHa = nextCostTotal !== null ? nextCostTotal / area : null;
          consolidatedMap.set(groupKey, {
            ...existing,
            rateKgPerHa: nextRate,
            totalKg: nextTotalKg,
            totalTons: nextTotalTons,
            deficitKg: nextDeficit,
            costTotal: nextCostTotal,
            costPerHa: nextCostPerHa,
            stageLabel: existing.stageLabel.includes(line.stageLabel)
              ? existing.stageLabel
              : `${existing.stageLabel} + ${line.stageLabel}`,
          });
        }
      });
      const consolidatedLines = Array.from(consolidatedMap.values());

      const compatConflicts: {
        sourceLabel: string;
        nameA: string;
        nameB: string;
        status: 'incompatible' | 'caution';
        reason: string;
      }[] = [];
      for (let i = 0; i < fertigationIdsForCompat.length; i += 1) {
        for (let j = i + 1; j < fertigationIdsForCompat.length; j += 1) {
          const idA = fertigationIdsForCompat[i];
          const idB = fertigationIdsForCompat[j];
          const res = getCompatibilityStatus(compatRules, idA, idB);
          if (res.status === 'incompatible' || res.status === 'caution') {
            compatConflicts.push({
              sourceLabel: opt.shortLabel,
              nameA: catalogMap.get(idA)?.name || idA,
              nameB: catalogMap.get(idB)?.name || idB,
              status: res.status,
              reason: res.reason || '',
            });
          }
        }
      }

      const totalPhysicalKg = consolidatedLines.reduce((acc, l) => acc + l.totalKg, 0);
      const totalDeficitKg = consolidatedLines.reduce((acc, l) => acc + l.deficitKg, 0);
      const pricedLines = consolidatedLines.filter((l) => l.costTotal !== null);
      const missingPriceLines = consolidatedLines.filter((l) => l.costTotal === null);
      const totalCostUah = consolidatedLines.reduce(
        (acc, l) => (l.costTotal !== null ? acc + toUah(l.costTotal, l.currency) : acc),
        0
      );
      const costPerHaUah = area > 0 ? totalCostUah / area : 0;
      const coveredByStockCount = consolidatedLines.filter(
        (l) => l.stockAvailableKg >= l.totalKg && l.totalKg > 0
      ).length;

      const stageBudget = {
        basic: lines
          .filter((l) => l.stage === 'basic' && l.costTotal !== null)
          .reduce((a, b) => a + toUah(b.costTotal || 0, b.currency), 0),
        amendment: lines
          .filter((l) => l.stage === 'amendment' && l.costTotal !== null)
          .reduce((a, b) => a + toUah(b.costTotal || 0, b.currency), 0),
        starter: lines
          .filter((l) => l.stage === 'starter' && l.costTotal !== null)
          .reduce((a, b) => a + toUah(b.costTotal || 0, b.currency), 0),
        fertigation: lines
          .filter((l) => l.stage === 'fertigation' && l.costTotal !== null)
          .reduce((a, b) => a + toUah(b.costTotal || 0, b.currency), 0),
      };

      const distinctStagesCount = new Set(lines.map((l) => l.stage)).size;

      const showBasicForSys = sys.calculationType === 'basic' || sys.calculationType === 'full';
      const showFertForSys = sys.calculationType === 'fertigation' || sys.calculationType === 'full';
      const isRainfedForSys = isNonIrrigatedTopdressingCrop(formData.culture);

      const elementMatrix = ['N', 'P2O5', 'K2O', 'CaO', 'MgO'].map((el) => {
        const basicNeed = showBasicForSys
          ? (results.basic.find((b) => b.element === el)?.norm ?? 0)
          : 0;
        const rawFertNeed = showFertForSys
          ? isRainfedForSys
            ? el === 'N'
              ? 50
              : 0
            : (breakdown.adjustedBaseFertigation.find((f) => f.element === el)?.norm ?? 0)
          : 0;
        const fertNeed = showFertForSys
          ? isRainfedForSys
            ? el === 'N'
              ? 50
              : 0
            : (effectiveFertigationNeeds.find((f) => f.element === el)?.norm ?? 0)
          : 0;
        const totalDemand = Math.round((basicNeed + rawFertNeed) * 10) / 10;
        const supplied =
          el === 'N'
            ? suppliedActive.N
            : el === 'P2O5'
              ? suppliedActive.P2O5
              : el === 'K2O'
                ? suppliedActive.K2O
                : el === 'CaO'
                  ? suppliedActive.CaO
                  : suppliedActive.MgO;
        const soilKey =
          el === 'N'
            ? formData.nitrogenAnalysis
            : el === 'P2O5'
              ? formData.phosphorus
              : el === 'K2O'
                ? formData.potassium
                : el === 'CaO'
                  ? formData.calcium
                  : formData.magnesium;
        return {
          element: el,
          soilValue: soilKey,
          basicNeed,
          fertNeed,
          rawFertNeed,
          totalDemand,
          supplied: Math.round(supplied * 10) / 10,
        };
      });

      const fieldTitle = (formData.fieldName || '').trim() || cultureName || opt.shortLabel;
      const fieldSubtitle = formData.hybridName
        ? `${cultureName} (${formData.hybridName})`
        : cultureName;

      // Build application events for the -30 day delivery schedule
      const anchorDate = parseApplicationAnchorDate(
        formData.sowingDate,
        opt.report?.timestamp
      );
      const deliveryEvents: DeliveryApplicationEvent[] = [];

      const pushLineEvent = (line: NomenclatureLine, appDate: Date) => {
        if (line.totalKg <= 0.001) return;
        const cat = line.fertilizerId ? catalogMap.get(line.fertilizerId) : undefined;
        deliveryEvents.push({
          groupKey: line.fertilizerId || normalizeFertNameKey(line.name),
          name: line.name,
          categoryKey: inferDeliveryCategory(line.fertilizerId, line.stage, cat),
          applicationDate: appDate,
          quantityKg: line.totalKg,
          pricePerTon: line.bestPrice ? line.bestPrice.currentPricePerTon : null,
          currency: line.currency,
          stockKg: line.stockAvailableKg,
        });
      };

      lines
        .filter((l) => l.stage === 'amendment')
        .forEach((l) => pushLineEvent(l, addCalendarDays(anchorDate, -14)));
      lines
        .filter((l) => l.stage === 'basic')
        .forEach((l) => pushLineEvent(l, addCalendarDays(anchorDate, -7)));
      lines
        .filter((l) => l.stage === 'starter')
        .forEach((l) => pushLineEvent(l, anchorDate));

      if (breakdown.weeklyFertigation.length > 0) {
        breakdown.weeklyFertigation.forEach((wf) => {
          const weekDate = addCalendarDays(anchorDate, (wf.week - 1) * 7);
          wf.fertilizers.forEach((f) => {
            const totalKg = Math.round(f.rateKgPerHa * area * 10) / 10;
            if (totalKg <= 0.001) return;
            const cat = catalogMap.get(f.fertilizerId);
            const displayName = cat?.name || f.fallbackName;
            const customKey = `custom:${displayName.trim()}`;
            const normNameKey = normalizeFertNameKey(displayName);
            const bestPrice =
              priceByFertId.get(f.fertilizerId) ??
              priceByFertId.get(customKey) ??
              priceByNormName.get(normNameKey) ??
              null;
            const stockAvailableKg =
              stockByFertId.get(f.fertilizerId) ??
              stockByFertId.get(customKey) ??
              stockByNormName.get(normNameKey) ??
              0;
            deliveryEvents.push({
              groupKey: f.fertilizerId || normNameKey,
              name: displayName,
              categoryKey: inferDeliveryCategory(f.fertilizerId, 'fertigation', cat),
              applicationDate: weekDate,
              quantityKg: totalKg,
              pricePerTon: bestPrice ? bestPrice.currentPricePerTon : null,
              currency: bestPrice?.currency || 'UAH',
              stockKg: stockAvailableKg,
            });
          });
        });
      } else {
        lines
          .filter((l) => l.stage === 'fertigation')
          .forEach((l) => pushLineEvent(l, addCalendarDays(anchorDate, 21)));
      }

      return {
        option: opt,
        system: sys,
        cultureKey,
        cultureName,
        fieldTitle,
        fieldSubtitle,
        isRainfed,
        area,
        yieldVal,
        phVal,
        needsAmendment,
        effectiveAmendmentKey,
        lines,
        consolidatedLines,
        deliveryEvents,
        distinctStagesCount,
        totalPhysicalKg,
        totalDeficitKg,
        totalCostUah,
        costPerHaUah,
        pricedCount: pricedLines.length,
        missingPriceLines,
        coveredByStockCount,
        stageBudget,
        compatConflicts,
        elementMatrix,
      };
    });
  }, [
    sourceOptions,
    stockByFertId,
    stockByNormName,
    priceByFertId,
    priceByNormName,
    catalogMap,
    catalogNameById,
    compatRules,
    lang,
    loc,
  ]);

  // Distinct cultures for dropdown filter
  const cultureOptions = useMemo(() => {
    const map = new Map<string, string>();
    allSystemAnalyses.forEach((s) => {
      if (s.cultureKey) {
        map.set(s.cultureKey, s.cultureName);
      }
    });
    return Array.from(map.entries()).sort((a, b) => a[1].localeCompare(b[1], 'uk'));
  }, [allSystemAnalyses]);

  // Global stats across all saved systems
  const globalStats = useMemo(() => {
    const totalArea = allSystemAnalyses.reduce((sum, s) => sum + s.area, 0);
    const uniqueCultures = new Set(allSystemAnalyses.map((s) => s.cultureKey).filter(Boolean)).size;
    return {
      systemsCount: allSystemAnalyses.length,
      culturesCount: uniqueCultures,
      totalArea,
    };
  }, [allSystemAnalyses]);

  // Base filtered systems (culture + irrigation mode)
  const filteredSystemsBase = useMemo(() => {
    return allSystemAnalyses.filter((s) => {
      if (cultureFilter !== 'all' && s.cultureKey !== cultureFilter) return false;
      if (irrigationFilter === 'irrigated' && s.isRainfed) return false;
      if (irrigationFilter === 'rainfed' && !s.isRainfed) return false;
      return true;
    });
  }, [allSystemAnalyses, cultureFilter, irrigationFilter]);

  const normalizedSearch = searchQuery.trim().toLowerCase();

  // Systems filtered including search query
  const filteredSystems = useMemo(() => {
    if (!normalizedSearch) return filteredSystemsBase;
    return filteredSystemsBase.filter((s) => {
      if (s.fieldTitle.toLowerCase().includes(normalizedSearch)) return true;
      if (s.fieldSubtitle.toLowerCase().includes(normalizedSearch)) return true;
      if (s.cultureName.toLowerCase().includes(normalizedSearch)) return true;
      if ((s.system.formData.hybridName || '').toLowerCase().includes(normalizedSearch)) return true;
      return s.consolidatedLines.some((l) => {
        if (l.name.toLowerCase().includes(normalizedSearch)) return true;
        const cat = l.fertilizerId ? catalogMap.get(l.fertilizerId) : undefined;
        if (cat && formatCatalogComposition(cat, loc).toLowerCase().includes(normalizedSearch)) {
          return true;
        }
        return false;
      });
    });
  }, [filteredSystemsBase, normalizedSearch, catalogMap, loc]);

  // Aggregate fertilizers across filtered systems
  const aggregatedFertilizers = useMemo(() => {
    const map = new Map<
      string,
      AggregatedFertilizerRow & { systemIds: Set<string>; stageSet: Set<StageKey> }
    >();

    filteredSystems.forEach((sysItem) => {
      sysItem.lines.forEach((line) => {
        const groupKey = line.fertilizerId || normalizeFertNameKey(line.name);
        const cat = line.fertilizerId ? catalogMap.get(line.fertilizerId) : undefined;
        const lineCostUah = line.costTotal !== null ? toUah(line.costTotal, line.currency) : null;

        const existing = map.get(groupKey);
        if (!existing) {
          const systemIds = new Set<string>([sysItem.option.id]);
          const stageSet = new Set<StageKey>([line.stage]);
          map.set(groupKey, {
            groupKey,
            fertilizerId: line.fertilizerId,
            name: line.name,
            catalogItem: cat,
            primaryStage: line.stage,
            stages: [line.stage],
            stageLabel: line.stageLabel,
            systemsCount: 1,
            applicationsCount: 1,
            totalKg: line.totalKg,
            totalTons: line.totalKg / 1000,
            stockAvailableKg: line.stockAvailableKg,
            deficitKg: Math.max(0, line.totalKg - line.stockAvailableKg),
            bestPrice: line.bestPrice,
            currency: line.currency,
            grossCostUah: null,
            netBuyCostUah: null,
            stockSavingsUah: 0,
            systemIds,
            stageSet,
            usages: [
              {
                optionId: sysItem.option.id,
                report: sysItem.option.report,
                fieldLabel: sysItem.fieldTitle,
                cultureLabel: sysItem.fieldSubtitle,
                area: sysItem.area,
                stage: line.stage,
                stageLabel: line.stageLabel,
                rateKgPerHa: line.rateKgPerHa,
                totalKg: line.totalKg,
                costUah: lineCostUah,
              },
            ],
          });
        } else {
          existing.systemIds.add(sysItem.option.id);
          existing.stageSet.add(line.stage);
          existing.systemsCount = existing.systemIds.size;
          existing.applicationsCount += 1;
          existing.totalKg = Math.round((existing.totalKg + line.totalKg) * 10) / 10;
          existing.totalTons = existing.totalKg / 1000;
          existing.deficitKg = Math.max(0, existing.totalKg - existing.stockAvailableKg);
          if (!existing.stageLabel.includes(line.stageLabel)) {
            existing.stageLabel = `${existing.stageLabel} + ${line.stageLabel}`;
          }
          existing.stages = Array.from(existing.stageSet);
          existing.usages.push({
            optionId: sysItem.option.id,
            report: sysItem.option.report,
            fieldLabel: sysItem.fieldTitle,
            cultureLabel: sysItem.fieldSubtitle,
            area: sysItem.area,
            stage: line.stage,
            stageLabel: line.stageLabel,
            rateKgPerHa: line.rateKgPerHa,
            totalKg: line.totalKg,
            costUah: lineCostUah,
          });
        }
      });
    });

    const rows: AggregatedFertilizerRow[] = Array.from(map.values()).map((row) => {
      const priceUahPerTon = row.bestPrice
        ? toUah(row.bestPrice.currentPricePerTon, row.currency)
        : null;
      const grossCostUah = priceUahPerTon !== null ? (row.totalKg / 1000) * priceUahPerTon : null;
      const netBuyCostUah = priceUahPerTon !== null ? (row.deficitKg / 1000) * priceUahPerTon : null;
      const stockSavingsUah =
        grossCostUah !== null && netBuyCostUah !== null
          ? Math.max(0, grossCostUah - netBuyCostUah)
          : 0;

      const primaryStage: StageKey = row.stageSet.has('fertigation')
        ? 'fertigation'
        : row.stageSet.has('starter')
          ? 'starter'
          : row.stageSet.has('amendment')
            ? 'amendment'
            : 'basic';

      return {
        groupKey: row.groupKey,
        fertilizerId: row.fertilizerId,
        name: row.name,
        catalogItem: row.catalogItem,
        primaryStage,
        stages: Array.from(row.stageSet),
        stageLabel: row.stageLabel,
        systemsCount: row.systemsCount,
        applicationsCount: row.applicationsCount,
        totalKg: row.totalKg,
        totalTons: row.totalTons,
        stockAvailableKg: row.stockAvailableKg,
        deficitKg: row.deficitKg,
        bestPrice: row.bestPrice,
        currency: row.currency,
        grossCostUah,
        netBuyCostUah,
        stockSavingsUah,
        usages: row.usages.sort((a, b) => b.totalKg - a.totalKg),
      };
    });

    return rows;
  }, [filteredSystems, catalogMap]);

  // Apply stage chip & fertilizer-level search filter on Tab 1
  const displayedFertilizers = useMemo(() => {
    const filtered = aggregatedFertilizers.filter((row) => {
      if (stageFilter !== 'all' && !row.stages.includes(stageFilter)) return false;
      if (normalizedSearch) {
        const matchesFert =
          row.name.toLowerCase().includes(normalizedSearch) ||
          formatCatalogComposition(row.catalogItem, loc).toLowerCase().includes(normalizedSearch) ||
          row.stageLabel.toLowerCase().includes(normalizedSearch) ||
          row.usages.some(
            (u) =>
              u.fieldLabel.toLowerCase().includes(normalizedSearch) ||
              u.cultureLabel.toLowerCase().includes(normalizedSearch)
          );
        if (!matchesFert) return false;
      }
      return true;
    });

    return [...filtered].sort((a, b) => {
      const costA = a.netBuyCostUah ?? a.grossCostUah ?? -1;
      const costB = b.netBuyCostUah ?? b.grossCostUah ?? -1;
      if (costA !== costB) {
        return fertSortDir === 'desc' ? costB - costA : costA - costB;
      }
      return fertSortDir === 'desc' ? b.totalKg - a.totalKg : a.totalKg - b.totalKg;
    });
  }, [aggregatedFertilizers, stageFilter, normalizedSearch, fertSortDir, loc]);

  // Sorted fields for Tab 2
  const displayedFields = useMemo(() => {
    return [...filteredSystems].sort((a, b) => {
      return fieldSortDir === 'desc'
        ? b.totalCostUah - a.totalCostUah
        : a.totalCostUah - b.totalCostUah;
    });
  }, [filteredSystems, fieldSortDir]);

  // KPIs across filtered scope
  const kpiSummary = useMemo(() => {
    const totalArea = filteredSystems.reduce((sum, s) => sum + s.area, 0);
    const totalApplications = aggregatedFertilizers.reduce(
      (sum, f) => sum + f.applicationsCount,
      0
    );
    const totalPhysicalKg = aggregatedFertilizers.reduce((sum, f) => sum + f.totalKg, 0);
    const grossTotalUah = aggregatedFertilizers.reduce(
      (sum, f) => sum + (f.grossCostUah || 0),
      0
    );
    const netBuyTotalUah = aggregatedFertilizers.reduce(
      (sum, f) => sum + (f.netBuyCostUah || 0),
      0
    );
    const stockSavingsUah = Math.max(0, grossTotalUah - netBuyTotalUah);
    const fullyCoveredCount = aggregatedFertilizers.filter(
      (f) => f.stockAvailableKg >= f.totalKg && f.totalKg > 0
    ).length;
    const missingPriceFerts = aggregatedFertilizers.filter((f) => f.bestPrice === null);

    const fieldsWithCost = filteredSystems.filter((s) => s.totalCostUah > 0);
    let maxField: (typeof filteredSystems)[number] | null = null;
    let minField: (typeof filteredSystems)[number] | null = null;
    fieldsWithCost.forEach((f) => {
      if (!maxField || f.costPerHaUah > maxField.costPerHaUah) maxField = f;
      if (!minField || f.costPerHaUah < minField.costPerHaUah) minField = f;
    });

    const stageTotals = {
      basicAndAmendment: filteredSystems.reduce(
        (sum, s) => sum + s.stageBudget.basic + s.stageBudget.amendment,
        0
      ),
      starter: filteredSystems.reduce((sum, s) => sum + s.stageBudget.starter, 0),
      fertigation: filteredSystems.reduce((sum, s) => sum + s.stageBudget.fertigation, 0),
      totalApplications: filteredSystems.reduce((sum, s) => sum + s.lines.length, 0),
    };

    const phWarnings = filteredSystems
      .filter((s) => s.needsAmendment && !s.effectiveAmendmentKey)
      .map((s) => ({
        id: s.option.id,
        label: s.fieldTitle,
        phVal: s.phVal,
      }));
    const compatConflicts = filteredSystems.flatMap((s) => s.compatConflicts);

    return {
      totalArea,
      totalApplications,
      totalPhysicalKg,
      grossTotalUah,
      grossCostPerHa: totalArea > 0 ? grossTotalUah / totalArea : 0,
      netBuyTotalUah,
      stockSavingsUah,
      fullyCoveredCount,
      missingPriceFerts,
      maxField,
      minField,
      stageTotals,
      phWarnings,
      compatConflicts,
    };
  }, [filteredSystems, aggregatedFertilizers]);

  const maxFertNetCost = useMemo(() => {
    return displayedFertilizers.reduce(
      (max, f) => Math.max(max, f.netBuyCostUah ?? f.grossCostUah ?? 0),
      0
    );
  }, [displayedFertilizers]);

  const maxFieldCost = useMemo(() => {
    return displayedFields.reduce((max, f) => Math.max(max, f.totalCostUah), 0);
  }, [displayedFields]);

  // Inline quick stock save handler (local + cloud sync when signed in)
  const handleSaveQuickStock = (row: AggregatedFertilizerRow) => {
    const qty = Math.max(0, parseFloat(editingStockValue.replace(',', '.')) || 0);
    const targetFertId = row.fertilizerId || `custom:${row.name.trim()}`;
    const existingList = loadFarmStock(farmId);
    const existingIdx = existingList.findIndex(
      (s) =>
        s.fertilizerId === targetFertId ||
        normalizeFertNameKey(
          catalogMap.get(s.fertilizerId)?.name ||
            (s.fertilizerId.startsWith('custom:') ? s.fertilizerId.slice(7) : '')
        ) === normalizeFertNameKey(row.name)
    );

    let updatedItem: FertilizerStockItem;
    let nextList: FertilizerStockItem[];
    const nowIso = new Date().toISOString();

    if (existingIdx !== -1) {
      updatedItem = {
        ...existingList[existingIdx],
        quantityKg: Math.round(qty * 10) / 10,
        updatedAt: nowIso,
      };
      nextList = existingList.map((item, idx) => (idx === existingIdx ? updatedItem : item));
    } else {
      updatedItem = {
        id: `stock-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        fertilizerId: targetFertId,
        quantityKg: Math.round(qty * 10) / 10,
        minThresholdKg: 0,
        warehouse: loc === 'uk' ? 'Основний склад' : 'Main Warehouse',
        updatedAt: nowIso,
      };
      nextList = [updatedItem, ...existingList];
    }

    saveFarmStock(farmId, nextList);
    setStockItems(nextList);
    setEditingStockKey(null);
    setEditingStockValue('');
    window.dispatchEvent(new Event(CLOUD_SYNC_EVENT));

    const uid = auth?.currentUser?.uid;
    if (uid) {
      const profiles = loadFarmProfiles(lang);
      const activeFarm = profiles.find((p) => p.id === farmId) || {
        id: farmId,
        name: farmName || 'Основне господарство',
        createdAt: nowIso,
      };
      void pushStockItemToCloud(uid, activeFarm, updatedItem);
    }
  };

  const handleParseMissingPrices = (subset?: AggregatedFertilizerRow[]) => {
    const list = subset && subset.length > 0 ? subset : kpiSummary.missingPriceFerts;
    if (list.length === 0) return;
    const targets: PriceParseTarget[] = list.map((f) => ({
      fertilizerId: f.fertilizerId,
      name: f.name,
    }));
    onParsePrices(
      targets,
      loc === 'uk'
        ? `Аналіз систем живлення (${targets.length} добрив)`
        : `Nutrition Analysis (${targets.length} fertilizers)`
    );
  };

  const filteredDeliverySchedule = useMemo(() => {
    const allowedGroupKeys = new Set(displayedFertilizers.map((f) => f.groupKey));
    const events = filteredSystems
      .flatMap((s) => s.deliveryEvents)
      .filter((ev) => allowedGroupKeys.size === 0 || allowedGroupKeys.has(ev.groupKey));
    return buildMonthlyDeliverySchedule(events, loc, {
      deductStock: true,
      leadDays: DELIVERY_LEAD_TIME_DAYS,
    });
  }, [filteredSystems, displayedFertilizers, loc]);

  const handleExportCsv = () => {
    const BOM = '\uFEFF';
    if (activeTab === 'fertilizers') {
      const headers = [
        'Місяць поставки',
        'Строк поставки (-30 дн.)',
        'Вид добрива',
        'Добриво',
        'Кількість (кг)',
        'Кількість (т)',
        'До закупівлі (кг)',
        'Ціна за т',
        'Валюта',
        'Орієнтовна вартість (₴)',
        'До закупівлі (₴)',
        'Планова дата внесення',
      ];
      const rows: (string | number)[][] = [];
      filteredDeliverySchedule.months.forEach((mGroup) => {
        let monthGrossUah = 0;
        let monthBuyUah = 0;
        mGroup.items.forEach((item) => {
          const grossUah =
            item.estimatedCost !== null ? Math.round(toUah(item.estimatedCost, item.currency)) : '';
          const buyUah =
            item.toBuyEstimatedCost !== null
              ? Math.round(toUah(item.toBuyEstimatedCost, item.currency))
              : '';
          if (typeof grossUah === 'number') monthGrossUah += grossUah;
          if (typeof buyUah === 'number') monthBuyUah += buyUah;
          rows.push([
            mGroup.monthLabel,
            item.deliveryDeadlineLabel,
            item.categoryLabel,
            item.name,
            item.quantityKg,
            item.quantityTons,
            item.toBuyKg,
            item.pricePerTon !== null ? item.pricePerTon : '',
            item.currency,
            grossUah,
            buyUah,
            item.applicationPeriodLabel,
          ]);
        });
        rows.push([
          `Разом за ${mGroup.monthLabel}`,
          '',
          '',
          '',
          mGroup.totalKg,
          mGroup.totalTons,
          mGroup.toBuyKg,
          '',
          'UAH',
          monthGrossUah > 0 ? monthGrossUah : '',
          monthBuyUah > 0 ? monthBuyUah : '',
          '',
        ]);
      });
      const csv =
        BOM +
        [headers, ...rows].map((row) => row.map(escapeCsvCell).join(';')).join('\r\n');
      triggerFileDownload(
        new Blob([csv], { type: 'text/csv;charset=utf-8;' }),
        `grafik_postavok_dobryv_${filteredDeliverySchedule.months.length}m.csv`
      );
    } else {
      const headers = [
        'Поле',
        'Культура / Гібрид',
        'Площа (га)',
        'Етапів',
        'Добрив',
        'Основне + меліорація (₴)',
        'Стартове (₴)',
        'Фертигація (₴)',
        'Загальна вартість (₴)',
        'Вартість / га (₴)',
      ];
      const rows = displayedFields.map((f) => [
        f.fieldTitle,
        f.fieldSubtitle,
        Number(f.area.toFixed(2)),
        f.distinctStagesCount,
        f.consolidatedLines.length,
        Math.round(f.stageBudget.basic + f.stageBudget.amendment),
        Math.round(f.stageBudget.starter),
        Math.round(f.stageBudget.fertigation),
        Math.round(f.totalCostUah),
        Math.round(f.costPerHaUah),
      ]);
      const csv =
        BOM +
        [headers, ...rows].map((row) => row.map(escapeCsvCell).join(';')).join('\r\n');
      triggerFileDownload(
        new Blob([csv], { type: 'text/csv;charset=utf-8;' }),
        `analiz_po_polyah_${displayedFields.length}.csv`
      );
    }
  };

  const handleExportXlsx = () => {
    setShowReportMenu(false);
    if (typeof XLSX === 'undefined') return;

    const deliveryRows: Record<string, string | number>[] = [];
    let grandGrossUah = 0;
    let grandBuyUah = 0;
    filteredDeliverySchedule.months.forEach((mGroup) => {
      let monthGrossUah = 0;
      let monthBuyUah = 0;
      mGroup.items.forEach((item) => {
        const grossUah =
          item.estimatedCost !== null ? Math.round(toUah(item.estimatedCost, item.currency)) : null;
        const buyUah =
          item.toBuyEstimatedCost !== null
            ? Math.round(toUah(item.toBuyEstimatedCost, item.currency))
            : null;
        if (grossUah !== null) monthGrossUah += grossUah;
        if (buyUah !== null) monthBuyUah += buyUah;
        deliveryRows.push({
          'Місяць поставки': mGroup.monthLabel,
          'Строк поставки (-30 дн.)': item.deliveryDeadlineLabel,
          'Вид добрива': item.categoryLabel,
          'Добриво': item.name,
          'Кількість, кг': item.quantityKg,
          'Кількість, т': item.quantityTons,
          'До закупівлі, кг': item.toBuyKg,
          'Ціна за 1 т': item.pricePerTon !== null ? item.pricePerTon : 'Немає ціни',
          'Валюта': item.currency,
          'Орієнтовна вартість, ₴': grossUah !== null ? grossUah : '',
          'Вартість закупівлі, ₴': buyUah !== null ? buyUah : '',
          'Планова дата внесення': item.applicationPeriodLabel,
        });
      });
      grandGrossUah += monthGrossUah;
      grandBuyUah += monthBuyUah;
      deliveryRows.push({
        'Місяць поставки': `Разом за ${mGroup.monthLabel}`,
        'Строк поставки (-30 дн.)': '',
        'Вид добрива': '',
        'Добриво': '',
        'Кількість, кг': mGroup.totalKg,
        'Кількість, т': mGroup.totalTons,
        'До закупівлі, кг': mGroup.toBuyKg,
        'Ціна за 1 т': '',
        'Валюта': 'UAH',
        'Орієнтовна вартість, ₴': monthGrossUah > 0 ? monthGrossUah : '',
        'Вартість закупівлі, ₴': monthBuyUah > 0 ? monthBuyUah : '',
        'Планова дата внесення': '',
      });
    });
    if (filteredDeliverySchedule.months.length > 0) {
      deliveryRows.push({
        'Місяць поставки': 'УСЬОГО ЗА СЕЗОН',
        'Строк поставки (-30 дн.)': '',
        'Вид добрива': '',
        'Добриво': '',
        'Кількість, кг': filteredDeliverySchedule.grandTotalKg,
        'Кількість, т': Math.round((filteredDeliverySchedule.grandTotalKg / 1000) * 1000) / 1000,
        'До закупівлі, кг': filteredDeliverySchedule.grandTotalToBuyKg,
        'Ціна за 1 т': '',
        'Валюта': 'UAH',
        'Орієнтовна вартість, ₴': grandGrossUah > 0 ? grandGrossUah : '',
        'Вартість закупівлі, ₴': grandBuyUah > 0 ? grandBuyUah : '',
        'Планова дата внесення': '',
      });
    }

    const fertRows = displayedFertilizers.map((r) => {
      const pack = estimatePackaging(r.deficitKg, r.catalogItem, r.primaryStage, loc);
      const delivSummary = filteredDeliverySchedule.summaryByFertilizer.get(r.groupKey);
      const fertType = getFertilizerTypeLabel(
        inferDeliveryCategory(r.fertilizerId, r.primaryStage, r.catalogItem),
        loc
      );
      return {
        'Вид добрива': fertType,
        'Добриво': r.name,
        'Етапи': r.stageLabel,
        'Строки поставки (-30 дн.)': delivSummary
          ? `${delivSummary.earliestDeliveryLabel} (${delivSummary.deliveryMonthsLabel})`
          : '—',
        'Систем': r.systemsCount,
        'Внесень': r.applicationsCount,
        'Кількість, кг': Number(r.totalKg.toFixed(1)),
        'Кількість, т': Number(r.totalTons.toFixed(3)),
        'На складі, кг': Number(r.stockAvailableKg.toFixed(1)),
        'Потреба до закупівлі, кг': Number(r.deficitKg.toFixed(1)),
        'Фасування (орієнт.)': pack.detail ? `${pack.primary} ${pack.detail}` : pack.primary,
        'Ціна за 1 т': r.bestPrice ? r.bestPrice.currentPricePerTon : 'Немає ціни',
        'Валюта': r.currency,
        'Орієнтовна вартість, ₴': r.grossCostUah !== null ? Math.round(r.grossCostUah) : '',
        'Вартість закупівлі (чиста), ₴': r.netBuyCostUah !== null ? Math.round(r.netBuyCostUah) : '',
        'Економія зі складу, ₴': Math.round(r.stockSavingsUah),
      };
    });

    const fieldRows = displayedFields.map((f) => ({
      'Поле': f.fieldTitle,
      'Культура / Гібрид': f.fieldSubtitle,
      'Дата розрахунку': f.option.dateStr,
      'Площа, га': Number(f.area.toFixed(2)),
      'Врожайність, т/га': f.yieldVal,
      'Етапів': f.distinctStagesCount,
      'Добрив': f.consolidatedLines.length,
      'Основне + меліорація, ₴': Math.round(f.stageBudget.basic + f.stageBudget.amendment),
      'Стартове, ₴': Math.round(f.stageBudget.starter),
      'Фертигація, ₴': Math.round(f.stageBudget.fertigation),
      'Загальна вартість, ₴': Math.round(f.totalCostUah),
      'Вартість / га, ₴': Math.round(f.costPerHaUah),
    }));

    const wb = XLSX.utils.book_new();
    const wsDeliv = XLSX.utils.json_to_sheet(deliveryRows);
    wsDeliv['!cols'] = [
      { wch: 22 },
      { wch: 24 },
      { wch: 22 },
      { wch: 32 },
      { wch: 15 },
      { wch: 13 },
      { wch: 16 },
      { wch: 15 },
      { wch: 9 },
      { wch: 22 },
      { wch: 22 },
      { wch: 24 },
    ];
    XLSX.utils.book_append_sheet(wb, wsDeliv, 'Графік поставок (-30 дн.)');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(fertRows), 'Аналіз по добривах');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(fieldRows), 'Аналіз по полях');
    XLSX.writeFile(wb, `analiz_system_zhyvlennia_${displayedFields.length}.xlsx`);
  };

  const handleExportHtml = () => {
    setShowReportMenu(false);
    const dateNow = new Date().toLocaleDateString('uk-UA');

    const deliverySectionsHtml = filteredDeliverySchedule.months
      .map((mGroup) => {
        let monthGrossUah = 0;
        let monthBuyUah = 0;
        const rowsHtml = mGroup.items
          .map((item) => {
            const grossUah =
              item.estimatedCost !== null ? Math.round(toUah(item.estimatedCost, item.currency)) : null;
            const buyUah =
              item.toBuyEstimatedCost !== null
                ? Math.round(toUah(item.toBuyEstimatedCost, item.currency))
                : null;
            if (grossUah !== null) monthGrossUah += grossUah;
            if (buyUah !== null) monthBuyUah += buyUah;
            return `<tr>
              <td><strong>${escapeHtmlText(item.name)}</strong><div class="sub">${escapeHtmlText(item.categoryLabel)}</div></td>
              <td class="num"><strong>${escapeHtmlText(item.deliveryDeadlineLabel)}</strong><div class="sub">внесення: ${escapeHtmlText(item.applicationPeriodLabel)}</div></td>
              <td class="num">${escapeHtmlText(formatMassKg(item.quantityKg, loc))}</td>
              <td class="num em">${escapeHtmlText(formatMassKg(item.toBuyKg, loc))}</td>
              <td class="num"><strong>${grossUah !== null ? escapeHtmlText(formatMoneyUah(grossUah)) : '—'}</strong>${buyUah !== null && item.toBuyKg < item.quantityKg ? `<div class="sub">до закупівлі: ${escapeHtmlText(formatMoneyUah(buyUah))}</div>` : ''}</td>
            </tr>`;
          })
          .join('');
        return `<tr class="month-row">
          <td colspan="2"><strong>${escapeHtmlText(mGroup.monthLabel.toUpperCase())}</strong></td>
          <td class="num"><strong>${escapeHtmlText(formatMassKg(mGroup.totalKg, loc))}</strong></td>
          <td class="num em"><strong>${escapeHtmlText(formatMassKg(mGroup.toBuyKg, loc))}</strong></td>
          <td class="num"><strong>${monthGrossUah > 0 ? escapeHtmlText(formatMoneyUah(monthGrossUah)) : '—'}</strong></td>
        </tr>${rowsHtml}`;
      })
      .join('');

    const fertTrs = displayedFertilizers
      .map((r) => {
        const pack = estimatePackaging(r.deficitKg, r.catalogItem, r.primaryStage, loc);
        const delivSummary = filteredDeliverySchedule.summaryByFertilizer.get(r.groupKey);
        const fertType = getFertilizerTypeLabel(
          inferDeliveryCategory(r.fertilizerId, r.primaryStage, r.catalogItem),
          loc
        );
        return `<tr>
          <td><strong>${escapeHtmlText(r.name)}</strong><div class="sub">${escapeHtmlText(fertType)} · ${escapeHtmlText(r.stageLabel)}</div></td>
          <td class="num">${delivSummary ? escapeHtmlText(`${delivSummary.earliestDeliveryLabel} (${delivSummary.deliveryMonthsLabel})`) : '—'}</td>
          <td class="num">${escapeHtmlText(formatMassKg(r.totalKg, loc))}</td>
          <td class="num">${r.stockAvailableKg > 0 ? escapeHtmlText(formatMassKg(r.stockAvailableKg, loc)) : '—'}</td>
          <td class="num em">${escapeHtmlText(formatMassKg(r.deficitKg, loc))}</td>
          <td class="num">${escapeHtmlText(pack.primary)} ${escapeHtmlText(pack.detail)}</td>
          <td class="num">${r.bestPrice ? `${r.bestPrice.currentPricePerTon.toLocaleString('uk-UA')} ${CURRENCY_SYMBOLS[r.currency]}/т` : '—'}</td>
          <td class="num"><strong>${r.netBuyCostUah !== null ? escapeHtmlText(formatMoneyUah(Math.round(r.netBuyCostUah))) : '—'}</strong></td>
        </tr>`;
      })
      .join('');

    const fieldTrs = displayedFields
      .map((f) => {
        const basicAmend = f.stageBudget.basic + f.stageBudget.amendment;
        return `<tr>
          <td><strong>${escapeHtmlText(f.fieldTitle)}</strong><div class="sub">${escapeHtmlText(f.fieldSubtitle)}</div></td>
          <td class="num">${escapeHtmlText(formatAreaHa(f.area, loc))}</td>
          <td class="num">${f.distinctStagesCount} / ${f.consolidatedLines.length}</td>
          <td class="num">${basicAmend > 0 ? escapeHtmlText(formatMoneyUah(Math.round(basicAmend))) : '—'}</td>
          <td class="num">${f.stageBudget.starter > 0 ? escapeHtmlText(formatMoneyUah(Math.round(f.stageBudget.starter))) : '—'}</td>
          <td class="num">${f.stageBudget.fertigation > 0 ? escapeHtmlText(formatMoneyUah(Math.round(f.stageBudget.fertigation))) : '—'}</td>
          <td class="num"><strong>${escapeHtmlText(formatMoneyUah(Math.round(f.totalCostUah)))}</strong></td>
          <td class="num">${escapeHtmlText(formatMoneyUah(Math.round(f.costPerHaUah)))}/га</td>
        </tr>`;
      })
      .join('');

    const html = `<!DOCTYPE html>
<html lang="uk">
<head>
<meta charset="UTF-8" />
<title>Аналіз систем живлення — ${escapeHtmlText(farmName || 'Господарство')}</title>
<style>
  body { font-family: system-ui, -apple-system, sans-serif; color: #0f172a; margin: 28px; background: #fff; }
  h1 { font-size: 20px; margin: 0 0 4px; }
  h2 { font-size: 15px; margin: 24px 0 8px; }
  .meta { font-size: 12px; color: #64748b; margin-bottom: 18px; }
  .kpis { display: grid; grid-template-columns: repeat(4, 1fr); gap: 12px; margin-bottom: 20px; }
  .kpi { border: 1px solid #e2e8f0; border-radius: 10px; padding: 12px; }
  .kpi .lbl { font-size: 10px; text-transform: uppercase; letter-spacing: .05em; color: #64748b; }
  .kpi .val { font-size: 18px; font-weight: 700; margin-top: 4px; font-variant-numeric: tabular-nums; }
  .kpi .em { color: #047857; }
  table { width: 100%; border-collapse: collapse; font-size: 12px; margin-bottom: 24px; }
  th, td { padding: 8px 10px; border-bottom: 1px solid #e2e8f0; text-align: left; }
  th { font-size: 10px; text-transform: uppercase; color: #64748b; background: #f8fafc; }
  .month-row td { background: #fef3c7; color: #92400e; border-top: 2px solid #f59e0b; }
  .num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
  .em { color: #047857; font-weight: 600; }
  .sub { font-size: 11px; color: #64748b; }
  @media print { body { margin: 12px; } }
</style>
</head>
<body>
  <h1>Аналіз систем живлення${farmName ? ` — ${escapeHtmlText(farmName)}` : ''}</h1>
  <div class="meta">Дата звіту: ${dateNow} · Систем: ${filteredSystems.length} · Площа: ${escapeHtmlText(formatAreaHa(kpiSummary.totalArea, loc))}</div>
  <div class="kpis">
    <div class="kpi"><div class="lbl">Системи та площа</div><div class="val">${filteredSystems.length} (${escapeHtmlText(formatAreaHa(kpiSummary.totalArea, loc))})</div></div>
    <div class="kpi"><div class="lbl">Загальна вартість</div><div class="val">${escapeHtmlText(formatMoneyUah(Math.round(kpiSummary.grossTotalUah)))}</div></div>
    <div class="kpi"><div class="lbl">До закупівлі (чиста)</div><div class="val em">${escapeHtmlText(formatMoneyUah(Math.round(kpiSummary.netBuyTotalUah)))}</div></div>
    <div class="kpi"><div class="lbl">Економія зі складу</div><div class="val">${escapeHtmlText(formatMoneyUah(Math.round(kpiSummary.stockSavingsUah)))}</div></div>
  </div>
  <h2>Графік поставок добрив по місяцях (−30 днів до внесення)</h2>
  <table>
    <thead><tr><th>Вид та назва добрива</th><th class="num">Строк поставки (−30 дн.)</th><th class="num">Кількість</th><th class="num">До закупівлі</th><th class="num">Орієнтовна вартість</th></tr></thead>
    <tbody>${deliverySectionsHtml}</tbody>
  </table>
  <h2>Аналіз по добривах (${displayedFertilizers.length})</h2>
  <table>
    <thead><tr><th>Вид та назва добрива</th><th class="num">Строки поставки (−30 дн.)</th><th class="num">Кількість</th><th class="num">На складі</th><th class="num">До закупівлі</th><th class="num">Фасування</th><th class="num">Ціна за т</th><th class="num">Вартість</th></tr></thead>
    <tbody>${fertTrs}</tbody>
  </table>
  <h2>Аналіз по полях (${displayedFields.length})</h2>
  <table>
    <thead><tr><th>Поле / Культура</th><th class="num">Площа</th><th class="num">Етапів / Добр.</th><th class="num">Основне + меліор.</th><th class="num">Стартове</th><th class="num">Фертигація</th><th class="num">Вартість</th><th class="num">Вартість / га</th></tr></thead>
    <tbody>${fieldTrs}</tbody>
  </table>
</body>
</html>`;
    triggerFileDownload(
      new Blob([html], { type: 'text/html;charset=utf-8;' }),
      `zvit_analizu_zhyvlennia_${displayedFields.length}.html`
    );
  };

  if (allSystemAnalyses.length === 0) {
    return (
      <main className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-8 md:p-12 text-center space-y-4">
        <h2 className="text-2xl font-bold text-slate-900 dark:text-slate-100">{t('analysisTitle', lang)}</h2>
        <p className="text-sm text-slate-600 dark:text-slate-300 max-w-xl mx-auto">
          {loc === 'uk'
            ? 'Немає збережених систем живлення для аналізу. Виконайте розрахунок у Конструкторі та натисніть «Зберегти в історію» або завантажте збережений звіт.'
            : 'No saved nutrition systems yet. Run a calculation in the Builder and click "Save to History", or load a saved report.'}
        </p>
        <button
          type="button"
          onClick={onOpenConstructor}
          className="px-5 py-2.5 text-sm font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg transition-colors"
        >
          {loc === 'uk' ? 'Перейти в Конструктор' : 'Open Builder'}
        </button>
      </main>
    );
  }

  if (showSummaryTable && allSystemAnalyses.length > 0) {
    const summaryFields: SummaryFieldAnalysis[] = filteredSystems.map((item) => ({
      option: {
        id: item.option.id,
        report: item.option.report,
        dateStr: item.option.dateStr,
        shortLabel: item.option.shortLabel,
      },
      cultureKey: item.system.formData.culture,
      fieldName: item.system.formData.fieldName,
      hybridName: item.system.formData.hybridName,
      calculationType: item.system.calculationType,
      area: item.area,
      yieldVal: item.yieldVal,
      lines: item.lines,
      consolidatedLines: item.consolidatedLines,
      totalPhysicalKg: item.totalPhysicalKg,
      totalCostUah: item.totalCostUah,
      pricedCount: item.pricedCount,
      elementMatrix: item.elementMatrix,
    }));

    return (
      <ConsolidatedComparisonTable
        lang={lang}
        loc={loc}
        farmName={farmName}
        fields={summaryFields}
        onBack={() => setShowSummaryTable(false)}
        onSelectField={(optionId) => {
          setShowSummaryTable(false);
          setActiveTab('fields');
          setExpandedFieldIds((prev) => ({ ...prev, [optionId]: true }));
        }}
        onEditReport={onEditReport}
      />
    );
  }

  const totalAlertsCount =
    kpiSummary.phWarnings.length +
    kpiSummary.compatConflicts.length +
    (kpiSummary.missingPriceFerts.length > 0 ? 1 : 0);

  return (
    <main className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 md:p-6 space-y-4">
      {/* Top Header Bar */}
      <div className="flex flex-col md:flex-row md:items-start justify-between gap-3">
        <div className="space-y-0.5 min-w-0">
          <h2 className="text-xl md:text-2xl font-bold text-slate-900 dark:text-slate-100 tracking-tight">
            {t('analysisTitle', lang)}
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            {loc === 'uk'
              ? `${globalStats.systemsCount} систем · ${globalStats.culturesCount} культур · ${formatAreaHa(globalStats.totalArea, loc)}`
              : `${globalStats.systemsCount} systems · ${globalStats.culturesCount} crops · ${formatAreaHa(globalStats.totalArea, loc)}`}
            {farmName ? ` · ${farmName}` : ''}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setShowSummaryTable(true)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800/80 hover:bg-slate-50 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg transition-colors whitespace-nowrap"
          >
            <svg xmlns="http://www.w3.org/2000/svg" className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M3 10h18M3 14h18M10 3v18M4 5a1 1 0 011-1h14a1 1 0 011 1v14a1 1 0 01-1 1H5a1 1 0 01-1-1V5z" />
            </svg>
            <span>{loc === 'uk' ? 'Зведена таблиця' : loc === 'es' ? 'Tabla resumen' : 'Summary Table'}</span>
          </button>

          <button
            type="button"
            onClick={handleExportCsv}
            className="px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800/80 hover:bg-slate-50 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg transition-colors whitespace-nowrap"
          >
            {loc === 'uk' ? 'Експорт CSV' : 'Export CSV'}
          </button>

          <div className="relative" ref={reportMenuRef}>
            <button
              type="button"
              onClick={() => setShowReportMenu((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-slate-900 dark:bg-emerald-600 hover:bg-slate-800 dark:hover:bg-emerald-500 rounded-lg transition-colors whitespace-nowrap"
            >
              <span>{loc === 'uk' ? 'Звіт HTML / Excel' : 'HTML / Excel Report'}</span>
              <svg xmlns="http://www.w3.org/2000/svg" className="h-3.5 w-3.5 opacity-80" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
              </svg>
            </button>
            {showReportMenu && (
              <div className="absolute right-0 mt-1.5 w-48 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700 shadow-lg py-1 z-30">
                <button
                  type="button"
                  onClick={handleExportXlsx}
                  className="w-full text-left px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800/70 flex items-center justify-between"
                >
                  <span>{loc === 'uk' ? 'Експорт Excel (.xlsx)' : 'Export Excel (.xlsx)'}</span>
                  <span className="text-[10px] font-semibold text-emerald-700 dark:text-emerald-400">XLSX</span>
                </button>
                <button
                  type="button"
                  onClick={handleExportHtml}
                  className="w-full text-left px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800/70 flex items-center justify-between"
                >
                  <span>{loc === 'uk' ? 'Звіт HTML (друк)' : 'HTML Report (Print)'}</span>
                  <span className="text-[10px] font-semibold text-slate-500 dark:text-slate-400">HTML</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Primary Two-Tab Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          role="tablist"
          className="inline-flex items-center bg-slate-100/90 dark:bg-slate-800 p-1 rounded-xl border border-slate-200/80 dark:border-slate-700/80"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'fertilizers'}
            onClick={() => setActiveTab('fertilizers')}
            className={`inline-flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all ${
              activeTab === 'fertilizers'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm border border-slate-200/70 dark:border-slate-700'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <span>{loc === 'uk' ? 'Аналіз по добривах' : loc === 'es' ? 'Por fertilizantes' : 'By Fertilizer'}</span>
            <span
              className={`px-1.5 py-0.5 rounded-md text-[11px] font-semibold tabular-nums ${
                activeTab === 'fertilizers'
                  ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400'
                  : 'bg-slate-200/70 dark:bg-slate-700 text-slate-600 dark:text-slate-300'
              }`}
            >
              {displayedFertilizers.length}
            </span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'fields'}
            onClick={() => setActiveTab('fields')}
            className={`inline-flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all ${
              activeTab === 'fields'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm border border-slate-200/70 dark:border-slate-700'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <span>{loc === 'uk' ? 'Аналіз по полях' : loc === 'es' ? 'Por campos' : 'By Field'}</span>
            <span
              className={`px-1.5 py-0.5 rounded-md text-[11px] font-semibold tabular-nums ${
                activeTab === 'fields'
                  ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400'
                  : 'bg-slate-200/70 dark:bg-slate-700 text-slate-600 dark:text-slate-300'
              }`}
            >
              {displayedFields.length}
            </span>
          </button>
        </div>

        <button
          type="button"
          onClick={onOpenStockDb}
          className="text-xs font-medium text-slate-500 dark:text-slate-400 hover:text-emerald-700 dark:hover:text-emerald-300 transition-colors"
        >
          {loc === 'uk' ? 'Управління складом і цінами →' : 'Manage stock & prices →'}
        </button>
      </div>

      {/* Unified Filter Toolbar */}
      <div className="flex flex-col lg:flex-row lg:items-center gap-2.5">
        {/* Search Input */}
        <div className="relative flex-1 min-w-[220px]">
          <svg
            xmlns="http://www.w3.org/2000/svg"
            className="h-4 w-4 text-slate-400 dark:text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
            strokeWidth={2}
          >
            <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
          </svg>
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={
              loc === 'uk'
                ? 'Пошук за добривом, формулою NPK, культурою чи полем...'
                : 'Search by fertilizer, NPK formula, crop or field...'
            }
            className="w-full pl-9 pr-8 py-1.5 text-xs text-slate-800 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 bg-white dark:bg-slate-950/70 border border-slate-200 dark:border-slate-700/80 rounded-lg focus:outline-none focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500/30"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="Clear search"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 text-xs"
            >
              ✕
            </button>
          )}
        </div>

        {/* Culture Select */}
        <select
          value={cultureFilter}
          onChange={(e) => setCultureFilter(e.target.value)}
          className="px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-950/70 border border-slate-200 dark:border-slate-700/80 rounded-lg focus:outline-none focus:border-emerald-500 min-w-[180px]"
        >
          <option value="all">{loc === 'uk' ? 'Усі культури' : 'All crops'}</option>
          {cultureOptions.map(([key, label]) => (
            <option key={key} value={key}>
              {label}
            </option>
          ))}
        </select>

        {/* Segmented Irrigation Mode Filter */}
        <div className="inline-flex items-center bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700/80 rounded-lg p-0.5 shrink-0">
          {(
            [
              { id: 'all', label: loc === 'uk' ? 'Усі' : 'All' },
              { id: 'irrigated', label: loc === 'uk' ? 'Зрошення' : 'Irrigated' },
              { id: 'rainfed', label: loc === 'uk' ? 'Без поливу' : 'Rainfed' },
            ] as const
          ).map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setIrrigationFilter(opt.id)}
              className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                irrigationFilter === opt.id
                  ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 shadow-xs border border-slate-200/80 dark:border-slate-700'
                  : 'text-slate-500 dark:text-slate-300 hover:text-slate-800 dark:hover:text-white'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        {/* Systems Counter */}
        <div className="px-3 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-200 bg-slate-50/70 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700/80 rounded-lg tabular-nums whitespace-nowrap text-center shrink-0">
          {loc === 'uk'
            ? `Системи: ${filteredSystems.length} з ${allSystemAnalyses.length}`
            : `Systems: ${filteredSystems.length} of ${allSystemAnalyses.length}`}
        </div>
      </div>

      {/* KPI Strip — Adapts cleanly to Active Tab */}
      {activeTab === 'fertilizers' ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950/60 px-4 py-3">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              {loc === 'uk' ? 'Системи та площа' : 'Systems & Area'}
            </div>
            <div className="text-lg font-bold text-slate-900 dark:text-slate-100 tabular-nums mt-1">
              {filteredSystems.length}
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums mt-0.5">
              {formatAreaHa(kpiSummary.totalArea, loc)}
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950/60 px-4 py-3">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              {loc === 'uk' ? 'Добрива та внесення' : 'Fertilizers & Apps'}
            </div>
            <div className="text-lg font-bold text-slate-900 dark:text-slate-100 tabular-nums mt-1">
              {aggregatedFertilizers.length}
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums mt-0.5">
              {loc === 'uk'
                ? `${kpiSummary.totalApplications} внесень · ${formatMassKg(kpiSummary.totalPhysicalKg, loc)}`
                : `${kpiSummary.totalApplications} apps · ${formatMassKg(kpiSummary.totalPhysicalKg, loc)}`}
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950/60 px-4 py-3">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              {loc === 'uk' ? 'Загальна вартість' : 'Total Cost (Gross)'}
            </div>
            <div className="text-lg font-bold text-slate-900 dark:text-slate-100 tabular-nums mt-1">
              {kpiSummary.grossTotalUah > 0 ? formatMoneyUah(kpiSummary.grossTotalUah, 2) : '—'}
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums mt-0.5">
              {kpiSummary.grossTotalUah > 0
                ? `~ ${formatMoneyUah(kpiSummary.grossCostPerHa, 2)}/${loc === 'uk' ? 'га' : 'ha'}`
                : loc === 'uk'
                  ? 'Ціни ще не вказано'
                  : 'No prices yet'}
            </div>
          </div>

          <div className="rounded-xl border border-emerald-200/80 dark:border-emerald-800/70 bg-emerald-50/50 dark:bg-emerald-950/45 px-4 py-3">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-emerald-700 dark:text-emerald-300">
              {loc === 'uk' ? 'До закупівлі (чиста)' : 'Net Purchase Cost'}
            </div>
            <div className="text-lg font-bold text-emerald-700 dark:text-emerald-300 tabular-nums mt-1">
              {kpiSummary.grossTotalUah > 0 ? formatMoneyUah(kpiSummary.netBuyTotalUah, 2) : '—'}
            </div>
            <div className="text-[11px] text-emerald-700/80 dark:text-emerald-400/90 tabular-nums mt-0.5">
              {loc === 'uk'
                ? `Економія за рахунок складу: ${formatMoneyUah(kpiSummary.stockSavingsUah, 2)}`
                : `Stock savings: ${formatMoneyUah(kpiSummary.stockSavingsUah, 2)}`}
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950/60 px-4 py-3">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              {loc === 'uk' ? 'Закрито залишками' : 'Covered by Stock'}
            </div>
            <div className="text-lg font-bold text-slate-900 dark:text-slate-100 tabular-nums mt-1">
              {kpiSummary.fullyCoveredCount}/{aggregatedFertilizers.length}
            </div>
            <div className="text-[11px] mt-0.5">
              {kpiSummary.missingPriceFerts.length === 0 ? (
                <span className="text-emerald-700 dark:text-emerald-400 font-medium">
                  {loc === 'uk' ? 'Усі добрива оцінено' : 'All fertilizers priced'}
                </span>
              ) : (
                <button
                  type="button"
                  onClick={() => handleParseMissingPrices()}
                  className="text-amber-700 dark:text-amber-400 hover:text-amber-800 dark:hover:text-amber-300 font-medium underline underline-offset-2"
                >
                  {loc === 'uk'
                    ? `Без ціни: ${kpiSummary.missingPriceFerts.length} · Спарсити`
                    : `Unpriced: ${kpiSummary.missingPriceFerts.length} · Parse`}
                </button>
              )}
            </div>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950/60 px-4 py-3">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              {loc === 'uk' ? 'Полів в аналізі' : 'Fields in Analysis'}
            </div>
            <div className="text-lg font-bold text-slate-900 dark:text-slate-100 tabular-nums mt-1">
              {filteredSystems.length}
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums mt-0.5">
              {formatAreaHa(kpiSummary.totalArea, loc)}
            </div>
          </div>

          <div className="rounded-xl border border-emerald-200/80 dark:border-emerald-800/70 bg-emerald-50/50 dark:bg-emerald-950/45 px-4 py-3">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-emerald-700 dark:text-emerald-300">
              {loc === 'uk' ? 'Загальна вартість живлення' : 'Total Nutrition Cost'}
            </div>
            <div className="text-lg font-bold text-emerald-700 dark:text-emerald-300 tabular-nums mt-1">
              {kpiSummary.grossTotalUah > 0 ? formatMoneyUah(kpiSummary.grossTotalUah, 2) : '—'}
            </div>
            <div className="text-[11px] text-emerald-700/80 dark:text-emerald-400/90 tabular-nums mt-0.5">
              {kpiSummary.grossTotalUah > 0
                ? `${loc === 'uk' ? 'Середня:' : 'Average:'} ${formatMoneyUah(kpiSummary.grossCostPerHa, 2)}/${loc === 'uk' ? 'га' : 'ha'}`
                : '—'}
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950/60 px-4 py-3">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              {loc === 'uk' ? 'Найвища вартість / га' : 'Highest Cost / ha'}
            </div>
            <div className="text-lg font-bold text-slate-900 dark:text-slate-100 tabular-nums mt-1">
              {kpiSummary.maxField
                ? `${formatMoneyUah(kpiSummary.maxField.costPerHaUah, 2)}/${loc === 'uk' ? 'га' : 'ha'}`
                : '—'}
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
              {kpiSummary.maxField
                ? `${kpiSummary.maxField.fieldTitle} · ${kpiSummary.maxField.cultureName}`
                : '—'}
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950/60 px-4 py-3">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              {loc === 'uk' ? 'Найнижча вартість / га' : 'Lowest Cost / ha'}
            </div>
            <div className="text-lg font-bold text-slate-900 dark:text-slate-100 tabular-nums mt-1">
              {kpiSummary.minField
                ? `${formatMoneyUah(kpiSummary.minField.costPerHaUah, 2)}/${loc === 'uk' ? 'га' : 'ha'}`
                : '—'}
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
              {kpiSummary.minField
                ? `${kpiSummary.minField.fieldTitle} · ${kpiSummary.minField.cultureName}`
                : '—'}
            </div>
          </div>
        </div>
      )}

      {/* Collapsible «Додаткова інформація та примітки» Bar */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950/60 overflow-hidden">
        <button
          type="button"
          onClick={() => setShowNotesDrawer((v) => !v)}
          className="w-full px-4 py-2.5 flex items-center justify-between gap-3 text-left hover:bg-slate-50/70 dark:hover:bg-slate-800/70 transition-colors"
        >
          <div className="flex items-center gap-2 min-w-0">
            <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
              {loc === 'uk' ? 'Додаткова інформація та примітки' : 'Additional notes & diagnostics'}
            </span>
            {totalAlertsCount > 0 && (
              <span className="text-[11px] font-medium text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/50 border border-amber-200/80 dark:border-amber-800/70 px-2 py-0.5 rounded-md tabular-nums">
                {loc === 'uk' ? `Зауважень: ${totalAlertsCount}` : `Alerts: ${totalAlertsCount}`}
              </span>
            )}
          </div>
          <svg
            xmlns="http://www.w3.org/2000/svg"
            className={`h-4 w-4 text-slate-400 dark:text-slate-400 transition-transform shrink-0 ${
              showNotesDrawer ? 'rotate-180' : ''
            }`}
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
            strokeWidth={2}
          >
            <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
          </svg>
        </button>

        {showNotesDrawer && (
          <div className="border-t border-slate-200 dark:border-slate-800 px-4 py-3.5 bg-slate-50/40 dark:bg-slate-900/70 space-y-3 text-xs text-slate-600 dark:text-slate-300">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p>
                {loc === 'uk'
                  ? 'Ціни беруться з бази даних «Ціни» (мінімальна актуальна ціна за тонну в грн), залишки — зі складу поточного господарства. Натисніть «+ Залишок» у таблиці, щоб оновити склад миттєво.'
                  : 'Prices are sourced from the Prices DB (lowest active price per ton), stock quantities from the active farm warehouse.'}
              </p>
              {kpiSummary.missingPriceFerts.length > 0 && (
                <button
                  type="button"
                  onClick={() => handleParseMissingPrices()}
                  className="px-3 py-1.5 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg transition-colors whitespace-nowrap"
                >
                  {loc === 'uk'
                    ? `Спарсити ціни (${kpiSummary.missingPriceFerts.length})`
                    : `Parse prices (${kpiSummary.missingPriceFerts.length})`}
                </button>
              )}
            </div>

            {kpiSummary.phWarnings.length > 0 && (
              <div className="rounded-lg border border-amber-200 dark:border-amber-800/70 bg-amber-50/70 dark:bg-amber-950/40 px-3 py-2 text-amber-900 dark:text-amber-200 space-y-1">
                <div className="font-semibold">
                  {loc === 'uk'
                    ? `Корекція pH рекомендована для ${kpiSummary.phWarnings.length} полів (меліорант ще не обрано):`
                    : `pH amendment recommended for ${kpiSummary.phWarnings.length} fields:`}
                </div>
                <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px]">
                  {kpiSummary.phWarnings.map((w) => (
                    <span key={w.id}>
                      {w.label} (pH {w.phVal})
                    </span>
                  ))}
                </div>
              </div>
            )}

            {kpiSummary.compatConflicts.length > 0 ? (
              <div className="rounded-lg border border-rose-200 dark:border-rose-800/70 bg-rose-50/70 dark:bg-rose-950/40 px-3 py-2 text-rose-900 dark:text-rose-200 space-y-1">
                <div className="font-semibold">
                  {loc === 'uk'
                    ? 'Увага до сумісності у фертигації (розділити в баки A та B):'
                    : 'Fertigation compatibility notes (separate into Tank A & B):'}
                </div>
                {kpiSummary.compatConflicts.slice(0, 6).map((c, idx) => (
                  <div key={idx} className="text-[11px]">
                    <span className="font-semibold">
                      {c.nameA} + {c.nameB}
                    </span>
                    {c.sourceLabel ? ` (${c.sourceLabel})` : ''}
                    {c.reason ? ` — ${c.reason}` : ''}
                  </div>
                ))}
              </div>
            ) : (
              <div className="text-emerald-700 dark:text-emerald-400 font-medium">
                {loc === 'uk'
                  ? '✓ Критичних конфліктів сумісності у бакових розчинах фертигації не виявлено.'
                  : '✓ No critical tank-mix compatibility conflicts detected.'}
              </div>
            )}
          </div>
        )}
      </div>

      {/* MAIN TABLE CARD */}
      {activeTab === 'fertilizers' ? (
        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950/60 overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-col md:flex-row md:items-center justify-between gap-2.5">
            <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
              {loc === 'uk'
                ? `Аналіз по добривах (${displayedFertilizers.length})`
                : `Fertilizer Analysis (${displayedFertilizers.length})`}
            </h3>

            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex flex-wrap items-center gap-1">
                {(
                  [
                    { id: 'all', label: loc === 'uk' ? 'Усі' : 'All' },
                    { id: 'basic', label: loc === 'uk' ? 'Основне' : 'Basic' },
                    { id: 'starter', label: loc === 'uk' ? 'Стартове' : 'Starter' },
                    { id: 'fertigation', label: loc === 'uk' ? 'Фертигація' : 'Fertigation' },
                    { id: 'amendment', label: loc === 'uk' ? 'Меліорація' : 'Amendment' },
                  ] as const
                ).map((chip) => (
                  <button
                    key={chip.id}
                    type="button"
                    onClick={() => setStageFilter(chip.id)}
                    className={`px-2.5 py-1 text-[11px] font-semibold rounded-md border transition-colors ${
                      stageFilter === chip.id
                        ? 'bg-emerald-600 text-white border-emerald-600'
                        : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'
                    }`}
                  >
                    {chip.label}
                  </button>
                ))}
              </div>
              <span className="text-[11px] text-slate-500 dark:text-slate-400 hidden xl:inline">
                {loc === 'uk'
                  ? 'Потреба до закупівлі (з урахуванням залишків на складі)'
                  : 'Net purchase requirement after warehouse stock'}
              </span>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/90 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  <th className="py-2.5 pl-4 pr-3 font-medium">
                    {loc === 'uk' ? 'Добриво' : 'Fertilizer'}
                  </th>
                  <th className="py-2.5 px-2.5 text-right font-medium whitespace-nowrap">
                    {loc === 'uk' ? 'Систем' : 'Systems'}
                  </th>
                  <th className="py-2.5 px-2.5 text-right font-medium whitespace-nowrap">
                    {loc === 'uk' ? 'Внесень' : 'Apps'}
                  </th>
                  <th className="py-2.5 px-3 text-right font-medium whitespace-nowrap">
                    {loc === 'uk' ? 'Кількість' : 'Total Qty'}
                  </th>
                  <th className="py-2.5 px-3 text-right font-medium whitespace-nowrap">
                    {loc === 'uk' ? 'На складі' : 'In Stock'}
                  </th>
                  <th className="py-2.5 px-3 text-right font-medium whitespace-nowrap">
                    {loc === 'uk' ? 'Потреба до закупівлі' : 'To Purchase'}
                  </th>
                  <th className="py-2.5 px-3 text-right font-medium whitespace-nowrap">
                    {loc === 'uk' ? 'Фасування (орієнт.)' : 'Packaging (est.)'}
                  </th>
                  <th className="py-2.5 px-3 text-right font-medium whitespace-nowrap">
                    {loc === 'uk' ? 'Ціна за т' : 'Price / t'}
                  </th>
                  <th className="py-2.5 pl-3 pr-4 text-right font-medium whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => setFertSortDir((d) => (d === 'desc' ? 'asc' : 'desc'))}
                      className="inline-flex items-center gap-1 hover:text-slate-700 dark:hover:text-slate-200 transition-colors"
                    >
                      <span>{loc === 'uk' ? 'Вартість закупівлі' : 'Purchase Cost'}</span>
                      <span>{fertSortDir === 'desc' ? '↓' : '↑'}</span>
                    </button>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
                {displayedFertilizers.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="py-10 text-center text-slate-500 dark:text-slate-400">
                      {loc === 'uk'
                        ? 'За обраними фільтрами добрив не знайдено.'
                        : 'No fertilizers match the active filters.'}
                    </td>
                  </tr>
                ) : (
                  displayedFertilizers.map((row) => {
                    const isExpanded = Boolean(expandedFertKeys[row.groupKey]);
                    const stageBadge = getStageBadgeMeta(row.primaryStage, loc);
                    const compText = formatCatalogComposition(row.catalogItem, loc);
                    const pack = estimatePackaging(
                      row.deficitKg,
                      row.catalogItem,
                      row.primaryStage,
                      loc
                    );
                    const costValueForBar = row.netBuyCostUah ?? row.grossCostUah ?? 0;
                    const barPct =
                      maxFertNetCost > 0
                        ? Math.max(4, Math.min(100, (costValueForBar / maxFertNetCost) * 100))
                        : 0;
                    const isEditingStock = editingStockKey === row.groupKey;

                    return (
                      <React.Fragment key={row.groupKey}>
                        <tr
                          onClick={() =>
                            setExpandedFertKeys((prev) => ({
                              ...prev,
                              [row.groupKey]: !prev[row.groupKey],
                            }))
                          }
                          className={`cursor-pointer transition-colors ${
                            isExpanded ? 'bg-slate-50/80 dark:bg-slate-800/50' : 'hover:bg-slate-50/60 dark:hover:bg-slate-800/60'
                          }`}
                        >
                          <td className="py-3 pl-4 pr-3 align-top">
                            <div className="flex items-start gap-2">
                              <svg
                                xmlns="http://www.w3.org/2000/svg"
                                className={`h-3.5 w-3.5 text-slate-400 mt-0.5 shrink-0 transition-transform ${
                                  isExpanded ? 'rotate-90 text-slate-700 dark:text-slate-200' : ''
                                }`}
                                fill="none"
                                viewBox="0 0 24 24"
                                stroke="currentColor"
                                strokeWidth={2}
                              >
                                <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
                              </svg>
                              <div className="min-w-0">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="font-semibold text-slate-900 dark:text-slate-100">
                                    {row.name}
                                  </span>
                                  <span
                                    className={`inline-block px-1.5 py-0.5 text-[10px] font-medium rounded border ${stageBadge.cls}`}
                                  >
                                    {stageBadge.label}
                                  </span>
                                </div>
                                <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 truncate max-w-[340px]">
                                  {compText || row.stageLabel}
                                  {compText && row.stages.length > 1 ? ` · ${row.stageLabel}` : ''}
                                </div>
                              </div>
                            </div>
                          </td>

                          <td className="py-3 px-2.5 text-right tabular-nums text-slate-700 dark:text-slate-200 align-top">
                            {row.systemsCount}
                          </td>

                          <td className="py-3 px-2.5 text-right tabular-nums text-slate-700 dark:text-slate-200 align-top">
                            {row.applicationsCount}
                          </td>

                          <td className="py-3 px-3 text-right tabular-nums font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap align-top">
                            {formatMassKg(row.totalKg, loc)}
                          </td>

                          <td
                            className="py-3 px-3 text-right tabular-nums whitespace-nowrap align-top"
                            onClick={(e) => e.stopPropagation()}
                          >
                            {isEditingStock ? (
                              <div className="inline-flex items-center gap-1 justify-end">
                                <input
                                  type="number"
                                  min="0"
                                  step="any"
                                  value={editingStockValue}
                                  onChange={(e) => setEditingStockValue(e.target.value)}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter') handleSaveQuickStock(row);
                                    if (e.key === 'Escape') setEditingStockKey(null);
                                  }}
                                  autoFocus
                                  placeholder="кг"
                                  className="w-20 px-1.5 py-0.5 text-xs text-right bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-emerald-400 dark:border-emerald-500 rounded focus:outline-none tabular-nums"
                                />
                                <button
                                  type="button"
                                  onClick={() => handleSaveQuickStock(row)}
                                  className="px-1.5 py-0.5 text-[11px] font-semibold bg-emerald-600 text-white rounded hover:bg-emerald-700"
                                >
                                  ✓
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setEditingStockKey(null)}
                                  className="px-1 py-0.5 text-[11px] text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                                >
                                  ✕
                                </button>
                              </div>
                            ) : row.stockAvailableKg > 0 ? (
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingStockKey(row.groupKey);
                                  setEditingStockValue(String(row.stockAvailableKg));
                                }}
                                title={loc === 'uk' ? 'Змінити залишок на складі' : 'Edit warehouse stock'}
                                className="font-medium text-slate-700 dark:text-slate-200 hover:text-emerald-700 dark:hover:text-emerald-300 hover:underline underline-offset-2"
                              >
                                {formatMassKg(row.stockAvailableKg, loc)}
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingStockKey(row.groupKey);
                                  setEditingStockValue('');
                                }}
                                className="text-[11px] font-medium text-slate-400 hover:text-emerald-700 dark:hover:text-emerald-300 transition-colors"
                              >
                                {loc === 'uk' ? '+ Залишок' : '+ Stock'}
                              </button>
                            )}
                          </td>

                          <td className="py-3 px-3 text-right tabular-nums whitespace-nowrap align-top">
                            {row.deficitKg > 0.05 ? (
                              <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                                {formatMassKg(row.deficitKg, loc)}
                              </span>
                            ) : (
                              <span className="text-[11px] font-medium text-emerald-600 dark:text-emerald-400">
                                {loc === 'uk' ? '✓ На складі' : '✓ Covered'}
                              </span>
                            )}
                          </td>

                          <td className="py-3 px-3 text-right tabular-nums whitespace-nowrap align-top">
                            <div className="font-medium text-slate-800 dark:text-slate-200">{pack.primary}</div>
                            {pack.detail && (
                              <div className="text-[10px] text-slate-500 dark:text-slate-400">{pack.detail}</div>
                            )}
                          </td>

                          <td
                            className="py-3 px-3 text-right tabular-nums whitespace-nowrap align-top"
                            onClick={(e) => {
                              if (!row.bestPrice) {
                                e.stopPropagation();
                                handleParseMissingPrices([row]);
                              }
                            }}
                          >
                            {row.bestPrice ? (
                              <span className="text-slate-700 dark:text-slate-200 font-medium">
                                {row.bestPrice.currentPricePerTon.toLocaleString('uk-UA')}{' '}
                                {CURRENCY_SYMBOLS[row.currency]}/{loc === 'uk' ? 'т' : 't'}
                              </span>
                            ) : (
                              <button
                                type="button"
                                className="text-[11px] font-medium text-amber-700 dark:text-amber-400 hover:text-amber-800 dark:hover:text-amber-300 underline underline-offset-2"
                              >
                                {loc === 'uk' ? 'Спарсити ціну' : 'Parse price'}
                              </button>
                            )}
                          </td>

                          <td className="py-3 pl-3 pr-4 text-right tabular-nums whitespace-nowrap align-top">
                            {row.netBuyCostUah !== null ? (
                              <div className="inline-flex flex-col items-end min-w-[96px]">
                                <span className="font-bold text-slate-900 dark:text-slate-100">
                                  {formatMoneyUah(Math.round(row.netBuyCostUah))}
                                </span>
                                {row.stockSavingsUah > 1 && row.grossCostUah !== null && (
                                  <span className="text-[10px] text-slate-400 line-through">
                                    {formatMoneyUah(Math.round(row.grossCostUah))}
                                  </span>
                                )}
                                {barPct > 0 && (
                                  <div className="w-20 h-1 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden mt-1">
                                    <div
                                      className="h-full bg-emerald-600 dark:bg-emerald-500 rounded-full"
                                      style={{ width: `${barPct}%` }}
                                    />
                                  </div>
                                )}
                              </div>
                            ) : (
                              <span className="text-slate-400">—</span>
                            )}
                          </td>
                        </tr>

                        {isExpanded && (
                          <tr className="bg-slate-50/70 dark:bg-slate-900/80">
                            <td colSpan={9} className="px-6 py-3">
                              <div className="rounded-lg border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-950/70 overflow-hidden">
                                <div className="px-3 py-2 bg-slate-50/80 dark:bg-slate-900/80 border-b border-slate-100 dark:border-slate-800/80 flex items-center justify-between text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                                  <span>
                                    {loc === 'uk'
                                      ? `Де використовується «${row.name}» (${row.usages.length} внесень)`
                                      : `Usage of "${row.name}" (${row.usages.length} applications)`}
                                  </span>
                                  <span className="tabular-nums text-slate-500 dark:text-slate-400">
                                    {loc === 'uk'
                                      ? `Разом: ${formatMassKg(row.totalKg, loc)}`
                                      : `Total: ${formatMassKg(row.totalKg, loc)}`}
                                  </span>
                                </div>
                                <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
                                  {row.usages.map((u, idx) => (
                                    <div
                                      key={`${u.optionId}-${u.stage}-${idx}`}
                                      className="px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs"
                                    >
                                      <div className="flex items-center gap-2 min-w-0">
                                        <span className="font-semibold text-slate-800 dark:text-slate-100">
                                          {u.fieldLabel}
                                        </span>
                                        <span className="text-slate-400">·</span>
                                        <span className="text-slate-600 dark:text-slate-300 truncate">
                                          {u.cultureLabel}
                                        </span>
                                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                                          {u.stageLabel}
                                        </span>
                                      </div>
                                      <div className="flex items-center gap-4 tabular-nums text-slate-600 dark:text-slate-300">
                                        <span>{formatAreaHa(u.area, loc)}</span>
                                        <span>
                                          {u.rateKgPerHa.toLocaleString('uk-UA', {
                                            maximumFractionDigits: 1,
                                          })}{' '}
                                          {loc === 'uk' ? 'кг/га' : 'kg/ha'}
                                        </span>
                                        <span className="font-semibold text-slate-900 dark:text-slate-100">
                                          {formatMassKg(u.totalKg, loc)}
                                        </span>
                                        {u.costUah !== null && (
                                          <span className="text-emerald-700 dark:text-emerald-400 font-medium">
                                            {formatMoneyUah(Math.round(u.costUah))}
                                          </span>
                                        )}
                                        {onEditReport && (
                                          <button
                                            type="button"
                                            onClick={() => onEditReport(u.report)}
                                            className="text-[11px] font-medium text-blue-600 dark:text-blue-400 hover:text-blue-700 dark:hover:text-blue-300 hover:underline"
                                          >
                                            {loc === 'uk' ? 'Відкрити →' : 'Open →'}
                                          </button>
                                        )}
                                      </div>
                                    </div>
                                  ))}
                                </div>
                              </div>
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </section>
      ) : (
        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950/60 overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-col md:flex-row md:items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
              {loc === 'uk'
                ? `Вартість живлення кожного збереженого поля (${displayedFields.length})`
                : `Nutrition Cost per Saved Field (${displayedFields.length})`}
            </h3>
            <span className="text-[11px] text-slate-500 dark:text-slate-400">
              {loc === 'uk'
                ? 'Повна сезонна вартість живлення кожного поля (брутто). Натисніть на рядок для розкладки по добривах і балансу NPK'
                : 'Full seasonal nutrition cost per field (gross). Click any row for fertilizer & NPK balance breakdown'}
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/90 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  <th className="py-2.5 pl-4 pr-3 font-medium">
                    {loc === 'uk' ? 'Поле / Культура' : 'Field / Crop'}
                  </th>
                  <th className="py-2.5 px-3 text-right font-medium whitespace-nowrap">
                    {loc === 'uk' ? 'Площа' : 'Area'}
                  </th>
                  <th className="py-2.5 px-3 text-center font-medium whitespace-nowrap">
                    {loc === 'uk' ? 'Етапів / Добр.' : 'Stages / Ferts'}
                  </th>
                  <th className="py-2.5 px-3 text-right font-medium whitespace-nowrap">
                    {loc === 'uk' ? 'Основне + меліор.' : 'Basic + Amend.'}
                  </th>
                  <th className="py-2.5 px-3 text-right font-medium whitespace-nowrap">
                    {loc === 'uk' ? 'Стартове' : 'Starter'}
                  </th>
                  <th className="py-2.5 px-3 text-right font-medium whitespace-nowrap">
                    {loc === 'uk' ? 'Фертигація' : 'Fertigation'}
                  </th>
                  <th className="py-2.5 px-3 text-right font-medium whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => setFieldSortDir((d) => (d === 'desc' ? 'asc' : 'desc'))}
                      className="inline-flex items-center gap-1 hover:text-slate-700 dark:hover:text-slate-200 transition-colors"
                    >
                      <span>{loc === 'uk' ? 'Вартість' : 'Cost'}</span>
                      <span>{fieldSortDir === 'desc' ? '↓' : '↑'}</span>
                    </button>
                  </th>
                  <th className="py-2.5 px-3 text-right font-medium whitespace-nowrap">
                    {loc === 'uk' ? 'Вартість / га' : 'Cost / ha'}
                  </th>
                  <th className="py-2.5 pl-2 pr-4 text-right font-medium whitespace-nowrap" />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
                {displayedFields.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="py-10 text-center text-slate-500 dark:text-slate-400">
                      {loc === 'uk'
                        ? 'За обраними фільтрами полів не знайдено.'
                        : 'No fields match the active filters.'}
                    </td>
                  </tr>
                ) : (
                  displayedFields.map((item) => {
                    const isExpanded = Boolean(expandedFieldIds[item.option.id]);
                    const basicAndAmendCost = item.stageBudget.basic + item.stageBudget.amendment;
                    const barPct =
                      maxFieldCost > 0
                        ? Math.max(4, Math.min(100, (item.totalCostUah / maxFieldCost) * 100))
                        : 0;
                    const soilCards = [
                      {
                        label: 'N',
                        val: `${item.system.formData.nitrogenAnalysis} мг/кг`,
                        assess: assessSoilParam('n', item.system.formData.nitrogenAnalysis, loc),
                      },
                      {
                        label: 'P₂O₅',
                        val: `${item.system.formData.phosphorus} мг/кг`,
                        assess: assessSoilParam('p', item.system.formData.phosphorus, loc),
                      },
                      {
                        label: 'K₂O',
                        val: `${item.system.formData.potassium} мг/кг`,
                        assess: assessSoilParam('k', item.system.formData.potassium, loc),
                      },
                      {
                        label: 'CaO',
                        val: `${item.system.formData.calcium} мг/кг`,
                        assess: assessSoilParam('ca', item.system.formData.calcium, loc),
                      },
                      {
                        label: 'MgO',
                        val: `${item.system.formData.magnesium} мг/кг`,
                        assess: assessSoilParam('mg', item.system.formData.magnesium, loc),
                      },
                      {
                        label: 'pH',
                        val: item.system.formData.ph || '—',
                        assess: assessSoilParam('ph', item.system.formData.ph, loc),
                      },
                      {
                        label: 'ЄКО',
                        val: `${item.system.formData.cec} мг-екв`,
                        assess: assessSoilParam('cec', item.system.formData.cec, loc),
                      },
                    ];

                    return (
                      <React.Fragment key={item.option.id}>
                        <tr
                          onClick={() =>
                            setExpandedFieldIds((prev) => ({
                              ...prev,
                              [item.option.id]: !prev[item.option.id],
                            }))
                          }
                          className={`cursor-pointer transition-colors ${
                            isExpanded ? 'bg-slate-50/80 dark:bg-slate-800/50' : 'hover:bg-slate-50/60 dark:hover:bg-slate-800/60'
                          }`}
                        >
                          <td className="py-3 pl-4 pr-3 align-top">
                            <div className="flex items-start gap-2">
                              <svg
                                xmlns="http://www.w3.org/2000/svg"
                                className={`h-3.5 w-3.5 text-slate-400 mt-0.5 shrink-0 transition-transform ${
                                  isExpanded ? 'rotate-90 text-slate-700 dark:text-slate-200' : ''
                                }`}
                                fill="none"
                                viewBox="0 0 24 24"
                                stroke="currentColor"
                                strokeWidth={2}
                              >
                                <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
                              </svg>
                              <div className="min-w-0">
                                <div className="font-semibold text-slate-900 dark:text-slate-100">
                                  {item.fieldTitle}
                                </div>
                                <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 truncate max-w-[280px]">
                                  {item.fieldSubtitle}
                                </div>
                              </div>
                            </div>
                          </td>

                          <td className="py-3 px-3 text-right tabular-nums text-slate-700 dark:text-slate-200 whitespace-nowrap align-top">
                            {formatAreaHa(item.area, loc)}
                          </td>

                          <td className="py-3 px-3 text-center tabular-nums text-slate-600 dark:text-slate-300 whitespace-nowrap align-top">
                            {item.distinctStagesCount} / {item.consolidatedLines.length}
                          </td>

                          <td className="py-3 px-3 text-right tabular-nums text-slate-700 dark:text-slate-200 whitespace-nowrap align-top">
                            {basicAndAmendCost > 0
                              ? formatMoneyUah(basicAndAmendCost, 2)
                              : '—'}
                          </td>

                          <td className="py-3 px-3 text-right tabular-nums text-slate-700 dark:text-slate-200 whitespace-nowrap align-top">
                            {item.stageBudget.starter > 0
                              ? formatMoneyUah(item.stageBudget.starter, 2)
                              : '—'}
                          </td>

                          <td className="py-3 px-3 text-right tabular-nums text-slate-700 dark:text-slate-200 whitespace-nowrap align-top">
                            {item.stageBudget.fertigation > 0
                              ? formatMoneyUah(item.stageBudget.fertigation, 2)
                              : '—'}
                          </td>

                          <td className="py-3 px-3 text-right tabular-nums whitespace-nowrap align-top">
                            {item.totalCostUah > 0 ? (
                              <div className="inline-flex flex-col items-end min-w-[100px]">
                                <span className="font-bold text-slate-900 dark:text-slate-100">
                                  {formatMoneyUah(item.totalCostUah, 2)}
                                </span>
                                <div className="w-20 h-1 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden mt-1">
                                  <div
                                    className="h-full bg-emerald-600 dark:bg-emerald-500 rounded-full"
                                    style={{ width: `${barPct}%` }}
                                  />
                                </div>
                              </div>
                            ) : (
                              <span className="text-slate-400">—</span>
                            )}
                          </td>

                          <td className="py-3 px-3 text-right tabular-nums text-slate-700 dark:text-slate-200 font-medium whitespace-nowrap align-top">
                            {item.totalCostUah > 0
                              ? `${formatMoneyUah(item.costPerHaUah, 2)}/${loc === 'uk' ? 'га' : 'ha'}`
                              : '—'}
                          </td>

                          <td
                            className="py-3 pl-2 pr-4 text-right whitespace-nowrap align-top"
                            onClick={(e) => e.stopPropagation()}
                          >
                            {onEditReport && (
                              <button
                                type="button"
                                onClick={() => onEditReport(item.option.report)}
                                className="px-2.5 py-1 text-[11px] font-medium text-blue-700 dark:text-blue-400 bg-blue-50/70 dark:bg-blue-950/40 hover:bg-blue-100 dark:hover:bg-blue-900/60 border border-blue-200/80 dark:border-blue-800/70 rounded-md transition-colors"
                              >
                                {loc === 'uk' ? 'Відкрити в конструкторі' : 'Open in Builder'}
                              </button>
                            )}
                          </td>
                        </tr>

                        {isExpanded && (
                          <tr className="bg-slate-50/70 dark:bg-slate-900/80">
                            <td colSpan={9} className="px-6 py-4 space-y-4">
                              <div className="rounded-lg border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-950/70 overflow-hidden">
                                <div className="px-3.5 py-2 bg-slate-50/80 dark:bg-slate-900/80 border-b border-slate-100 dark:border-slate-800/80 flex flex-wrap items-center justify-between gap-2 text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                                  <span>
                                    {loc === 'uk'
                                      ? `Обрані добрива для поля «${item.fieldTitle}» (${item.lines.length} внесень)`
                                      : `Selected Fertilizers for "${item.fieldTitle}" (${item.lines.length})`}
                                  </span>
                                  <span className="tabular-nums text-slate-500 dark:text-slate-400">
                                    {loc === 'uk'
                                      ? `Загальна маса: ${formatMassKg(item.totalPhysicalKg, loc)} · План: ${item.yieldVal} т/га`
                                      : `Total mass: ${formatMassKg(item.totalPhysicalKg, loc)} · Yield: ${item.yieldVal} t/ha`}
                                  </span>
                                </div>
                                <div className="overflow-x-auto">
                                  <table className="w-full text-left border-collapse text-xs">
                                    <thead>
                                      <tr className="border-b border-slate-100 dark:border-slate-800/80 text-[10px] uppercase tracking-wider text-slate-500 dark:text-slate-400">
                                        <th className="py-2 px-3.5">{loc === 'uk' ? 'Етап' : 'Stage'}</th>
                                        <th className="py-2 px-3">{loc === 'uk' ? 'Добриво' : 'Fertilizer'}</th>
                                        <th className="py-2 px-3 text-right">{loc === 'uk' ? 'Норма' : 'Rate'}</th>
                                        <th className="py-2 px-3 text-right">{loc === 'uk' ? 'Кількість' : 'Qty'}</th>
                                        <th className="py-2 px-3 text-right">{loc === 'uk' ? 'Ціна / т' : 'Price / t'}</th>
                                        <th className="py-2 px-3.5 text-right">{loc === 'uk' ? 'Вартість' : 'Cost'}</th>
                                      </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                                      {item.lines.map((l) => {
                                        const badge = getStageBadgeMeta(l.stage, loc);
                                        return (
                                          <tr key={l.key}>
                                            <td className="py-2 px-3.5 whitespace-nowrap">
                                              <span
                                                className={`inline-block px-1.5 py-0.5 text-[10px] font-medium rounded border ${badge.cls}`}
                                              >
                                                {l.stageLabel}
                                              </span>
                                            </td>
                                            <td className="py-2 px-3 font-medium text-slate-800 dark:text-slate-100">
                                              {l.name}
                                            </td>
                                            <td className="py-2 px-3 text-right tabular-nums text-slate-600 dark:text-slate-300">
                                              {l.rateKgPerHa.toLocaleString('uk-UA', {
                                                maximumFractionDigits: 1,
                                              })}{' '}
                                              {loc === 'uk' ? 'кг/га' : 'kg/ha'}
                                            </td>
                                            <td className="py-2 px-3 text-right tabular-nums font-semibold text-slate-800 dark:text-slate-100">
                                              {formatMassKg(l.totalKg, loc)}
                                            </td>
                                            <td className="py-2 px-3 text-right tabular-nums text-slate-600 dark:text-slate-300">
                                              {l.bestPrice
                                                ? `${l.bestPrice.currentPricePerTon.toLocaleString('uk-UA')} ${CURRENCY_SYMBOLS[l.currency]}`
                                                : '—'}
                                            </td>
                                            <td className="py-2 px-3.5 text-right tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                                              {l.costTotal !== null
                                                ? formatMoneyUah(Math.round(toUah(l.costTotal, l.currency)))
                                                : '—'}
                                            </td>
                                          </tr>
                                        );
                                      })}
                                    </tbody>
                                  </table>
                                </div>
                              </div>

                              <div className="rounded-lg border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-950/70 p-3.5 space-y-3">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                                    {loc === 'uk'
                                      ? 'Показники ґрунту та баланс елементів (д.р. кг/га)'
                                      : 'Soil Indicators & Nutrient Balance (a.i. kg/ha)'}
                                  </span>
                                  <CoverageLegend loc={loc} />
                                </div>

                                <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2">
                                  {soilCards.map((sc) => (
                                    <div
                                      key={sc.label}
                                      className="rounded-lg border border-slate-200/80 dark:border-slate-800 px-2.5 py-1.5 bg-slate-50/40 dark:bg-slate-900/70"
                                    >
                                      <div className="flex items-center justify-between gap-1">
                                        <span className="text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                                          {sc.label}
                                        </span>
                                        <span
                                          className={`text-[9px] font-semibold px-1 py-0.5 rounded border truncate max-w-[90px] ${getSoilLevelBadgeClass(sc.assess.level)}`}
                                          title={sc.assess.label}
                                        >
                                          {sc.assess.label}
                                        </span>
                                      </div>
                                      <div className="text-xs font-bold text-slate-900 dark:text-slate-100 tabular-nums mt-0.5">
                                        {sc.val}
                                      </div>
                                    </div>
                                  ))}
                                </div>

                                <div className="overflow-x-auto">
                                  <table className="w-full text-left border-collapse text-xs">
                                    <thead>
                                      <tr className="border-b border-slate-100 dark:border-slate-800/80 text-[10px] uppercase tracking-wider text-slate-500 dark:text-slate-400">
                                        <th className="py-1.5 px-2.5">{loc === 'uk' ? 'Елемент' : 'Element'}</th>
                                        <th className="py-1.5 px-2.5 text-right">{loc === 'uk' ? 'Основне' : 'Basic'}</th>
                                        <th className="py-1.5 px-2.5 text-right">{loc === 'uk' ? 'Фертигація' : 'Fertigation'}</th>
                                        <th className="py-1.5 px-2.5 text-right">{loc === 'uk' ? 'Потреба' : 'Demand'}</th>
                                        <th className="py-1.5 px-2.5 text-right">{loc === 'uk' ? 'Внесено' : 'Supplied'}</th>
                                        <th className="py-1.5 px-2.5 text-right">{loc === 'uk' ? 'Баланс' : 'Balance'}</th>
                                      </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                                      {item.elementMatrix.map((m) => {
                                        const cov = assessCoverageStatus(m.totalDemand, m.supplied, loc);
                                        return (
                                          <tr key={m.element}>
                                            <td className="py-1.5 px-2.5 font-semibold text-slate-800 dark:text-slate-100">
                                              {m.element}
                                            </td>
                                            <td className="py-1.5 px-2.5 text-right tabular-nums text-slate-600 dark:text-slate-300">
                                              {m.basicNeed}
                                            </td>
                                            <td className="py-1.5 px-2.5 text-right tabular-nums text-slate-600 dark:text-slate-300">
                                              {m.fertNeed}
                                            </td>
                                            <td className="py-1.5 px-2.5 text-right tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                                              {m.totalDemand}
                                            </td>
                                            <td className="py-1.5 px-2.5 text-right tabular-nums font-semibold text-emerald-700 dark:text-emerald-400">
                                              {m.supplied}
                                            </td>
                                            <td className="py-1.5 px-2.5 text-right whitespace-nowrap">
                                              <span
                                                className={`inline-block text-[10px] font-semibold px-1.5 py-0.5 rounded tabular-nums ${cov.cellClass}`}
                                              >
                                                {cov.diff > 0 ? `+${cov.diff}` : cov.diff} · {cov.label}
                                              </span>
                                            </td>
                                          </tr>
                                        );
                                      })}
                                    </tbody>
                                  </table>
                                </div>
                              </div>
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })
                )}
              </tbody>

              {displayedFields.length > 0 && (
                <tfoot>
                  <tr className="border-t-2 border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900/90 text-xs font-bold text-slate-900 dark:text-slate-100">
                    <td className="py-3 pl-4 pr-3">
                      {loc === 'uk'
                        ? `Разом (${displayedFields.length} полів)`
                        : `Total (${displayedFields.length} fields)`}
                    </td>
                    <td className="py-3 px-3 text-right tabular-nums whitespace-nowrap">
                      {formatAreaHa(kpiSummary.totalArea, loc)}
                    </td>
                    <td className="py-3 px-3 text-center tabular-nums">
                      {kpiSummary.stageTotals.totalApplications}
                    </td>
                    <td className="py-3 px-3 text-right tabular-nums whitespace-nowrap">
                      {kpiSummary.stageTotals.basicAndAmendment > 0
                        ? formatMoneyUah(kpiSummary.stageTotals.basicAndAmendment, 2)
                        : '—'}
                    </td>
                    <td className="py-3 px-3 text-right tabular-nums whitespace-nowrap">
                      {kpiSummary.stageTotals.starter > 0
                        ? formatMoneyUah(kpiSummary.stageTotals.starter, 2)
                        : '—'}
                    </td>
                    <td className="py-3 px-3 text-right tabular-nums whitespace-nowrap">
                      {kpiSummary.stageTotals.fertigation > 0
                        ? formatMoneyUah(kpiSummary.stageTotals.fertigation, 2)
                        : '—'}
                    </td>
                    <td className="py-3 px-3 text-right tabular-nums whitespace-nowrap text-emerald-700 dark:text-emerald-400">
                      {kpiSummary.grossTotalUah > 0
                        ? formatMoneyUah(kpiSummary.grossTotalUah, 2)
                        : '—'}
                    </td>
                    <td className="py-3 px-3 text-right tabular-nums whitespace-nowrap">
                      {kpiSummary.grossTotalUah > 0
                        ? `${formatMoneyUah(kpiSummary.grossCostPerHa, 2)}/${loc === 'uk' ? 'га' : 'ha'}`
                        : '—'}
                    </td>
                    <td className="py-3 pl-2 pr-4" />
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        </section>
      )}
    </main>
  );
};
