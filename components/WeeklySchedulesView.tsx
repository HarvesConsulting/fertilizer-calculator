import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { FertilizerCatalogItem, SavedReport } from '../types';
import { getCultureDisplayName } from '../utils/cropReferenceStorage';
import { loadCatalogFromStorage } from '../data/fertilizerDatabases';
import {
  extractSystemBreakdown,
  savedReportToAnalysisSystem,
} from './NutritionAnalysisView';
import { Language } from '../i18n';
import {
  DEFAULT_FARM_ID,
  getFarmScheduleOverridesStorageKey,
} from '../utils/farmProfiles';

interface WeeklySchedulesViewProps {
  lang: Language;
  farmId?: string;
  farmName?: string;
  reports: SavedReport[];
  onOpenConstructor: () => void;
  onOpenAnalysis: () => void;
}

type OperationStatus = 'planned' | 'completed' | 'modified' | 'cancelled';

interface ScheduleOverride {
  date?: string; // YYYY-MM-DD
  status?: OperationStatus;
  rates?: Record<string, number>; // fertilizerKey -> rateKgPerHa
}

interface ScheduledFertilizerRow {
  key: string;
  fertilizerId: string | null;
  name: string;
  activeInfo: string;
  rateKgPerHa: number;
  totalKg: number;
}

interface ScheduledOperation {
  opId: string;
  reportId: string;
  fieldTitle: string;
  cultureKey: string;
  cultureLabel: string;
  areaHa: number;
  stage: 'amendment' | 'basic' | 'starter' | 'fertigation';
  stageLabel: string;
  dateStr: string; // YYYY-MM-DD
  dateObj: Date;
  status: OperationStatus;
  hasCustomSchedule: boolean;
  fertilizers: ScheduledFertilizerRow[];
}

interface IsoWeekBucket {
  weekKey: string; // e.g. 2027-W14
  isoYear: number;
  isoWeek: number;
  weekStart: Date;
  weekEnd: Date;
  operations: ScheduledOperation[];
  uniqueFieldCount: number;
  activeOperationCount: number;
  totalsByFertilizer: {
    groupKey: string;
    name: string;
    activeInfo: string;
    totalKg: number;
  }[];
}

const UK_WEEKDAYS = ['нд', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб'];
const EN_WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const ES_WEEKDAYS = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];

const UK_MONTHS = [
  'Січень',
  'Лютий',
  'Березень',
  'Квітень',
  'Травень',
  'Червень',
  'Липень',
  'Серпень',
  'Вересень',
  'Жовтень',
  'Листопад',
  'Грудень',
];
const EN_MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];
const ES_MONTHS = [
  'Enero',
  'Febrero',
  'Marzo',
  'Abril',
  'Mayo',
  'Junio',
  'Julio',
  'Agosto',
  'Septiembre',
  'Octubre',
  'Noviembre',
  'Diciembre',
];

function parseDateInput(dateStr?: string): Date | null {
  if (!dateStr) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(dateStr.trim());
  if (match) {
    const y = Number(match[1]);
    const m = Number(match[2]) - 1;
    const d = Number(match[3]);
    const dt = new Date(y, m, d);
    if (!Number.isNaN(dt.getTime())) return dt;
  }
  const parsed = new Date(dateStr);
  if (Number.isNaN(parsed.getTime())) return null;
  return new Date(parsed.getFullYear(), parsed.getMonth(), parsed.getDate());
}

function toYmd(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function addDays(d: Date, days: number): Date {
  const copy = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  copy.setDate(copy.getDate() + days);
  return copy;
}

function formatDmy(d: Date): string {
  const day = String(d.getDate()).padStart(2, '0');
  const m = String(d.getMonth() + 1).padStart(2, '0');
  return `${day}.${m}.${d.getFullYear()}`;
}

function getIsoWeekInfo(date: Date): {
  isoYear: number;
  isoWeek: number;
  weekStart: Date;
  weekEnd: Date;
  weekKey: string;
} {
  const target = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const dayNr = (target.getDay() + 6) % 7; // Monday = 0, Sunday = 6
  const weekStart = addDays(target, -dayNr);
  const weekEnd = addDays(weekStart, 6);

  // Thursday in current week decides the ISO year
  const thursday = addDays(weekStart, 3);
  const isoYear = thursday.getFullYear();
  const jan4 = new Date(isoYear, 0, 4);
  const jan4DayNr = (jan4.getDay() + 6) % 7;
  const firstMonday = addDays(jan4, -jan4DayNr);
  const diffDays = Math.round((weekStart.getTime() - firstMonday.getTime()) / 86400000);
  const isoWeek = 1 + Math.floor(diffDays / 7);
  const weekKey = `${isoYear}-W${String(isoWeek).padStart(2, '0')}`;

  return { isoYear, isoWeek, weekStart, weekEnd, weekKey };
}

function formatNumber(val: number, decimals = 1, loc: 'uk' | 'en' | 'es' = 'uk'): string {
  return val.toLocaleString(loc === 'uk' ? 'uk-UA' : loc === 'es' ? 'es-ES' : 'en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

function formatQuantity(kg: number, loc: 'uk' | 'en' | 'es'): string {
  if (kg >= 1000) {
    const unit = loc === 'uk' ? 'т' : 't';
    return `${formatNumber(kg / 1000, 2, loc)} ${unit}`;
  }
  const unit = loc === 'uk' ? 'кг' : 'kg';
  return `${formatNumber(kg, 1, loc)} ${unit}`;
}

function formatRate(kgPerHa: number, loc: 'uk' | 'en' | 'es'): string {
  if (kgPerHa >= 1000) {
    const unit = loc === 'uk' ? 'т/га' : 't/ha';
    return `${formatNumber(kgPerHa / 1000, 2, loc)} ${unit}`;
  }
  const unit = loc === 'uk' ? 'кг/га' : 'kg/ha';
  return `${formatNumber(kgPerHa, 1, loc)} ${unit}`;
}

function formatCatalogComposition(item: FertilizerCatalogItem | undefined): string {
  if (!item) return '';
  const { n, p2o5, k2o, cao, mgo, s } = item.composition;
  const parts: string[] = [];
  if (n > 0) parts.push(`N ${n}%`);
  if (p2o5 > 0) parts.push(`P₂O₅ ${p2o5}%`);
  if (k2o > 0) parts.push(`K₂O ${k2o}%`);
  if (cao > 0) parts.push(`CaO ${cao}%`);
  if (mgo > 0) parts.push(`MgO ${mgo}%`);
  if (s > 0) parts.push(`S ${s}%`);
  return parts.join(' · ');
}

function loadOverrides(storageKey: string): Record<string, ScheduleOverride> {
  try {
    const raw = localStorage.getItem(storageKey);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export const WeeklySchedulesView: React.FC<WeeklySchedulesViewProps> = ({
  lang,
  farmId = DEFAULT_FARM_ID,
  farmName,
  reports,
  onOpenConstructor,
  onOpenAnalysis,
}) => {
  const loc: 'uk' | 'en' | 'es' = lang === 'uk' ? 'uk' : lang === 'es' ? 'es' : 'en';
  const overridesStorageKey = getFarmScheduleOverridesStorageKey(farmId);

  const [catalog] = useState<FertilizerCatalogItem[]>(() => loadCatalogFromStorage());
  const [overrides, setOverrides] = useState<Record<string, ScheduleOverride>>(() =>
    loadOverrides(overridesStorageKey)
  );

  useEffect(() => {
    try {
      localStorage.setItem(overridesStorageKey, JSON.stringify(overrides));
    } catch (err) {
      console.error('Failed to persist schedule overrides', err);
    }
  }, [overridesStorageKey, overrides]);

  // Filters & search
  const [fieldFilter, setFieldFilter] = useState<string>('all');
  const [cultureFilter, setCultureFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [weekFilter, setWeekFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');

  // Collapsed week tracking (empty set => all expanded by default)
  const [collapsedWeeks, setCollapsedWeeks] = useState<Set<string>>(() => new Set());

  // Inline editor state for an operation
  const [editingOpId, setEditingOpId] = useState<string | null>(null);
  const [editMode, setEditMode] = useState<'schedule' | 'modified'>('schedule');
  const [draftDate, setDraftDate] = useState<string>('');
  const [draftRates, setDraftRates] = useState<Record<string, string>>({});

  // Printable ref for PDF export
  const printContainerRef = useRef<HTMLDivElement>(null);
  const [isExportingPdf, setIsExportingPdf] = useState(false);

  const catalogMaps = useMemo(() => {
    const byId = new Map<string, FertilizerCatalogItem>();
    const nameById = new Map<string, string>();
    catalog.forEach((item) => {
      byId.set(item.id, item);
      nameById.set(item.id, item.name);
    });
    return { byId, nameById };
  }, [catalog]);

  // 1. Build ALL operations from ALL saved nutrition systems (reports)
  const allOperations = useMemo<ScheduledOperation[]>(() => {
    const ops: ScheduledOperation[] = [];

    reports.forEach((rep) => {
      const sys = savedReportToAnalysisSystem(rep, lang);
      const breakdown = extractSystemBreakdown(sys, catalogMaps.nameById, lang, loc);
      const areaHa = Math.max(0.01, parseFloat(rep.formData.fieldArea || '1') || 1);
      const cultureLabel =
        getCultureDisplayName(rep.formData.culture, lang) || '—';
      const fieldTitle =
        rep.formData.fieldName?.trim() ||
        (loc === 'uk' ? `${cultureLabel} (поле)` : `${cultureLabel}`);

      const anchorDate =
        parseDateInput(rep.formData.sowingDate) ||
        parseDateInput(rep.timestamp) ||
        new Date();

      const buildRowsFromEntries = (
        filtered: typeof breakdown.entries
      ): ScheduledFertilizerRow[] =>
        filtered.map((entry) => {
          const cat = entry.fertilizerId ? catalogMaps.byId.get(entry.fertilizerId) : undefined;
          const resolvedName = cat?.name || entry.fallbackName;
          const activeInfo = formatCatalogComposition(cat) || entry.note || '';
          return {
            key: entry.key,
            fertilizerId: entry.fertilizerId,
            name: resolvedName,
            activeInfo,
            rateKgPerHa: entry.rateKgPerHa,
            totalKg: entry.rateKgPerHa * areaHa,
          };
        });

      const applyOverride = (
        opId: string,
        defaultDate: Date,
        stage: ScheduledOperation['stage'],
        stageLabel: string,
        rows: ScheduledFertilizerRow[]
      ) => {
        if (rows.length === 0) return;
        const ov = overrides[opId];
        const effectiveDateObj = parseDateInput(ov?.date) || defaultDate;
        const effectiveDateStr = toYmd(effectiveDateObj);
        const status: OperationStatus = ov?.status || 'planned';
        const effectiveRows = rows.map((r) => {
          const overrideRate = ov?.rates?.[r.key];
          const finalRate =
            typeof overrideRate === 'number' && !Number.isNaN(overrideRate) && overrideRate >= 0
              ? overrideRate
              : r.rateKgPerHa;
          return {
            ...r,
            rateKgPerHa: finalRate,
            totalKg: finalRate * areaHa,
          };
        });

        ops.push({
          opId,
          reportId: rep.id,
          fieldTitle,
          cultureKey: rep.formData.culture,
          cultureLabel,
          areaHa,
          stage,
          stageLabel,
          dateStr: effectiveDateStr,
          dateObj: effectiveDateObj,
          status,
          hasCustomSchedule: Boolean(ov?.date || ov?.rates),
          fertilizers: effectiveRows,
        });
      };

      // Stage 1: Soil Amendment (default: 14 days before planting/sowing)
      const amendEntries = breakdown.entries.filter((e) => e.stage === 'amendment');
      if (amendEntries.length > 0) {
        applyOverride(
          `${rep.id}::amendment`,
          addDays(anchorDate, -14),
          'amendment',
          loc === 'uk' ? 'Меліорація ґрунту' : loc === 'es' ? 'Enmienda del suelo' : 'Soil Amendment',
          buildRowsFromEntries(amendEntries)
        );
      }

      // Stage 2: Basic Application (default: 7 days before planting/sowing)
      const basicEntries = breakdown.entries.filter((e) => e.stage === 'basic');
      if (basicEntries.length > 0) {
        applyOverride(
          `${rep.id}::basic`,
          addDays(anchorDate, -7),
          'basic',
          loc === 'uk' ? 'Основне внесення' : loc === 'es' ? 'Aplicación de fondo' : 'Basic Application',
          buildRowsFromEntries(basicEntries)
        );
      }

      // Stage 3: Starter Application (default: planting/sowing day)
      const starterEntries = breakdown.entries.filter((e) => e.stage === 'starter');
      if (starterEntries.length > 0) {
        applyOverride(
          `${rep.id}::starter`,
          anchorDate,
          'starter',
          loc === 'uk' ? 'Стартове внесення' : loc === 'es' ? 'Fertilizante de arranque' : 'Starter Application',
          buildRowsFromEntries(starterEntries)
        );
      }

      // Stage 4: Weekly Fertigation applications OR Non-irrigated Nitrogen Topdressing
      if (breakdown.weeklyFertigation.length > 0) {
        breakdown.weeklyFertigation.forEach((wf) => {
          const fertRows: ScheduledFertilizerRow[] = wf.fertilizers.map((f) => {
            const cat = catalogMaps.byId.get(f.fertilizerId);
            return {
              key: f.key,
              fertilizerId: f.fertilizerId,
              name: cat?.name || f.fallbackName,
              activeInfo: formatCatalogComposition(cat) || f.activeInfo,
              rateKgPerHa: f.rateKgPerHa,
              totalKg: f.rateKgPerHa * areaHa,
            };
          });
          applyOverride(
            `${rep.id}::fert-w${wf.week}`,
            addDays(anchorDate, (wf.week - 1) * 7),
            'fertigation',
            loc === 'uk'
              ? `Фертигація · Тиждень ${wf.week}`
              : loc === 'es'
                ? `Fertirrigación · Semana ${wf.week}`
                : `Fertigation · Week ${wf.week}`,
            fertRows
          );
        });
      } else {
        const topdressEntries = breakdown.entries.filter((e) => e.stage === 'fertigation');
        if (topdressEntries.length > 0) {
          const isLegacyOnly =
            rep.formData.irrigationMode !== 'non-irrigated' &&
            rep.fertigationRates?.topdressingItems === undefined;
          applyOverride(
            `${rep.id}::topdress`,
            addDays(anchorDate, 21),
            'fertigation',
            isLegacyOnly
              ? loc === 'uk'
                ? 'Азотне підживлення (50 кг/га д.р.)'
                : loc === 'es'
                  ? 'Cobertera de nitrógeno (50 kg/ha N)'
                  : 'Nitrogen Topdressing (50 kg/ha N)'
              : loc === 'uk'
                ? 'Підживлення (без поливу)'
                : loc === 'es'
                  ? 'Abonado de cobertera (sin riego)'
                  : 'Topdressing (Non-irrigated)',
            buildRowsFromEntries(topdressEntries)
          );
        }
      }
    });

    return ops.sort((a, b) => {
      const diff = a.dateObj.getTime() - b.dateObj.getTime();
      if (diff !== 0) return diff;
      return a.fieldTitle.localeCompare(b.fieldTitle);
    });
  }, [reports, catalogMaps, overrides, lang, loc]);

  // Filter options
  const fieldOptions = useMemo(() => {
    const map = new Map<string, string>();
    allOperations.forEach((op) => {
      if (!map.has(op.reportId)) map.set(op.reportId, op.fieldTitle);
    });
    return Array.from(map.entries()).map(([id, title]) => ({ id, title }));
  }, [allOperations]);

  const cultureOptions = useMemo(() => {
    const map = new Map<string, string>();
    allOperations.forEach((op) => {
      if (!map.has(op.cultureKey)) map.set(op.cultureKey, op.cultureLabel);
    });
    return Array.from(map.entries()).map(([key, label]) => ({ key, label }));
  }, [allOperations]);

  const allWeekOptions = useMemo(() => {
    const map = new Map<string, { weekKey: string; isoWeek: number; label: string; sortTs: number }>();
    allOperations.forEach((op) => {
      const info = getIsoWeekInfo(op.dateObj);
      if (!map.has(info.weekKey)) {
        map.set(info.weekKey, {
          weekKey: info.weekKey,
          isoWeek: info.isoWeek,
          label:
            loc === 'uk'
              ? `Тиждень ${info.isoWeek} (${formatDmy(info.weekStart).slice(0, 5)} – ${formatDmy(info.weekEnd)})`
              : `Week ${info.isoWeek} (${formatDmy(info.weekStart).slice(0, 5)} – ${formatDmy(info.weekEnd)})`,
          sortTs: info.weekStart.getTime(),
        });
      }
    });
    return Array.from(map.values()).sort((a, b) => a.sortTs - b.sortTs);
  }, [allOperations, loc]);

  // Filtered operations
  const filteredOperations = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allOperations.filter((op) => {
      if (fieldFilter !== 'all' && op.reportId !== fieldFilter) return false;
      if (cultureFilter !== 'all' && op.cultureKey !== cultureFilter) return false;
      if (statusFilter !== 'all' && op.status !== statusFilter) return false;
      if (weekFilter !== 'all') {
        const info = getIsoWeekInfo(op.dateObj);
        if (info.weekKey !== weekFilter) return false;
      }
      if (q) {
        const matchesMeta =
          op.fieldTitle.toLowerCase().includes(q) ||
          op.cultureLabel.toLowerCase().includes(q) ||
          op.stageLabel.toLowerCase().includes(q);
        const matchesFert = op.fertilizers.some(
          (f) =>
            f.name.toLowerCase().includes(q) ||
            f.activeInfo.toLowerCase().includes(q)
        );
        if (!matchesMeta && !matchesFert) return false;
      }
      return true;
    });
  }, [allOperations, fieldFilter, cultureFilter, statusFilter, weekFilter, searchQuery]);

  // Group filtered operations into ISO week buckets
  const weekBuckets = useMemo<IsoWeekBucket[]>(() => {
    const map = new Map<string, IsoWeekBucket>();

    filteredOperations.forEach((op) => {
      const info = getIsoWeekInfo(op.dateObj);
      let bucket = map.get(info.weekKey);
      if (!bucket) {
        bucket = {
          weekKey: info.weekKey,
          isoYear: info.isoYear,
          isoWeek: info.isoWeek,
          weekStart: info.weekStart,
          weekEnd: info.weekEnd,
          operations: [],
          uniqueFieldCount: 0,
          activeOperationCount: 0,
          totalsByFertilizer: [],
        };
        map.set(info.weekKey, bucket);
      }
      bucket.operations.push(op);
    });

    const buckets = Array.from(map.values()).sort(
      (a, b) => a.weekStart.getTime() - b.weekStart.getTime()
    );

    buckets.forEach((bucket) => {
      const fieldIds = new Set<string>();
      const fertMap = new Map<
        string,
        { groupKey: string; name: string; activeInfo: string; totalKg: number }
      >();

      let activeOps = 0;
      bucket.operations.forEach((op) => {
        fieldIds.add(op.reportId);
        if (op.status === 'cancelled') return;
        activeOps += 1;
        op.fertilizers.forEach((f) => {
          const gKey = f.fertilizerId || f.name.trim().toLowerCase();
          const prev = fertMap.get(gKey);
          if (prev) {
            prev.totalKg += f.totalKg;
          } else {
            fertMap.set(gKey, {
              groupKey: gKey,
              name: f.name,
              activeInfo: f.activeInfo,
              totalKg: f.totalKg,
            });
          }
        });
      });

      bucket.uniqueFieldCount = fieldIds.size;
      bucket.activeOperationCount = activeOps;
      bucket.totalsByFertilizer = Array.from(fertMap.values()).sort(
        (a, b) => b.totalKg - a.totalKg
      );
    });

    return buckets;
  }, [filteredOperations]);

  const toggleWeekCollapsed = (weekKey: string) => {
    setCollapsedWeeks((prev) => {
      const next = new Set(prev);
      if (next.has(weekKey)) next.delete(weekKey);
      else next.add(weekKey);
      return next;
    });
  };

  const expandAllWeeks = () => setCollapsedWeeks(new Set());
  const collapseAllWeeks = () =>
    setCollapsedWeeks(new Set(weekBuckets.map((b) => b.weekKey)));

  const setOperationStatus = (opId: string, status: OperationStatus) => {
    setOverrides((prev) => ({
      ...prev,
      [opId]: {
        ...(prev[opId] || {}),
        status,
      },
    }));
    if (editingOpId === opId) setEditingOpId(null);
  };

  const openEditor = (op: ScheduledOperation, mode: 'schedule' | 'modified') => {
    setEditingOpId(op.opId);
    setEditMode(mode);
    setDraftDate(op.dateStr);
    const rateMap: Record<string, string> = {};
    op.fertilizers.forEach((f) => {
      rateMap[f.key] = String(f.rateKgPerHa);
    });
    setDraftRates(rateMap);
  };

  const saveEditor = (op: ScheduledOperation) => {
    const parsedRates: Record<string, number> = {};
    op.fertilizers.forEach((f) => {
      const val = parseFloat(draftRates[f.key] || '');
      if (!Number.isNaN(val) && val >= 0) {
        parsedRates[f.key] = val;
      }
    });
    setOverrides((prev) => ({
      ...prev,
      [op.opId]: {
        ...(prev[op.opId] || {}),
        date: draftDate || op.dateStr,
        rates: parsedRates,
        status: editMode === 'modified' ? 'modified' : (prev[op.opId]?.status || 'planned'),
      },
    }));
    setEditingOpId(null);
  };

  const resetOperationOverride = (opId: string) => {
    setOverrides((prev) => {
      const next = { ...prev };
      delete next[opId];
      return next;
    });
    if (editingOpId === opId) setEditingOpId(null);
  };

  const exportElementToPdf = async (element: HTMLElement | null, filename: string) => {
    const html2pdf = (window as any).html2pdf;
    if (!element || !html2pdf) {
      window.print();
      return;
    }
    setIsExportingPdf(true);
    try {
      const rect = element.getBoundingClientRect();
      const rawHeight = Math.max(element.scrollHeight || 0, rect.height || 0, 1);
      // Prevent exceeding browser canvas height limits (causes blank PDFs on long schedules)
      const safeScale = rawHeight > 7000 ? 1 : rawHeight > 4000 ? 1.5 : 2;
      await html2pdf()
        .set({
          margin: [10, 10, 10, 10],
          filename,
          image: { type: 'jpeg', quality: 0.96 },
          html2canvas: {
            scale: safeScale,
            useCORS: true,
            logging: false,
            scrollX: 0,
            scrollY: 0,
            backgroundColor: '#ffffff',
            onclone: (clonedDoc: Document) => {
              clonedDoc.documentElement.classList.remove('dark');
              clonedDoc.body.style.backgroundColor = '#ffffff';
            },
          },
          jsPDF: { unit: 'mm', format: 'a4', orientation: 'portrait' },
          pagebreak: { mode: ['css', 'legacy'] },
        })
        .from(element)
        .save();
    } catch (err) {
      console.error('PDF export failed, falling back to print', err);
      window.print();
    } finally {
      setIsExportingPdf(false);
    }
  };

  const exportAllPdf = () => {
    // Expand all weeks temporarily or export current visible container
    setCollapsedWeeks(new Set());
    setTimeout(() => {
      exportElementToPdf(
        printContainerRef.current,
        `grafik_dobryv_${toYmd(new Date())}.pdf`
      );
    }, 60);
  };

  const exportWeekPdf = (weekKey: string, isoWeek: number) => {
    const el = document.getElementById(`week-card-${weekKey}`);
    if (collapsedWeeks.has(weekKey)) {
      setCollapsedWeeks((prev) => {
        const next = new Set(prev);
        next.delete(weekKey);
        return next;
      });
      setTimeout(() => {
        exportElementToPdf(el, `grafik_tyzhden_${isoWeek}_${weekKey}.pdf`);
      }, 60);
    } else {
      exportElementToPdf(el, `grafik_tyzhden_${isoWeek}_${weekKey}.pdf`);
    }
  };

  const getWeekdayShort = (d: Date) => {
    const idx = d.getDay();
    if (loc === 'uk') return UK_WEEKDAYS[idx];
    if (loc === 'es') return ES_WEEKDAYS[idx];
    return EN_WEEKDAYS[idx];
  };

  const getMonthYearLabel = (d: Date) => {
    const m = d.getMonth();
    const y = d.getFullYear();
    if (loc === 'uk') return `${UK_MONTHS[m]} ${y} р.`;
    if (loc === 'es') return `${ES_MONTHS[m]} ${y}`;
    return `${EN_MONTHS[m]} ${y}`;
  };

  const getStatusMeta = (status: OperationStatus) => {
    if (status === 'completed') {
      return {
        label:
          loc === 'uk'
            ? '✓ Виконано по плану'
            : loc === 'es'
              ? '✓ Realizado según plan'
              : '✓ Completed as planned',
        badgeClass: 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800/70',
      };
    }
    if (status === 'modified') {
      return {
        label:
          loc === 'uk'
            ? '✎ Виконано зі змінами'
            : loc === 'es'
              ? '✎ Realizado con cambios'
              : '✎ Completed with changes',
        badgeClass: 'bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800/70',
      };
    }
    if (status === 'cancelled') {
      return {
        label:
          loc === 'uk'
            ? '✕ Скасовано'
            : loc === 'es'
              ? '✕ Cancelado'
              : '✕ Cancelled',
        badgeClass: 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 border border-slate-200 dark:border-slate-800',
      };
    }
    return {
      label:
        loc === 'uk'
          ? 'Заплановано'
          : loc === 'es'
            ? 'Planificado'
            : 'Planned',
      badgeClass: 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-800',
    };
  };

  const getStageBadgeClass = (stage: ScheduledOperation['stage']) => {
    if (stage === 'amendment') return 'bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800/70';
    if (stage === 'basic') return 'bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-400 border border-indigo-200 dark:border-indigo-800/70';
    if (stage === 'starter') return 'bg-teal-50 dark:bg-teal-950/40 text-teal-700 dark:text-teal-400 border border-teal-200 dark:border-teal-800/70';
    return 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800/70';
  };

  // Empty state when no saved systems exist
  if (reports.length === 0) {
    return (
      <main className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-8 md:p-12 text-center space-y-4">
        <h2 className="text-2xl font-bold text-slate-900 dark:text-slate-100">
          {loc === 'uk'
            ? 'Календарний графік внесення добрив'
            : 'Weekly Fertilizer Application Schedule'}
          {farmName && (
            <span className="text-base font-semibold text-emerald-700 dark:text-emerald-400 ml-2">
              · {farmName}
            </span>
          )}
        </h2>
        <p className="text-sm text-slate-600 dark:text-slate-300 max-w-xl mx-auto">
          {loc === 'uk'
            ? 'Немає збережених систем живлення для побудови тижневих графіків. Розрахуйте систему в Конструкторі та натисніть «Зберегти в історію», або завантажте збережений звіт.'
            : 'No saved nutrition systems yet. Calculate a system in the Builder and click "Save to History" to generate weekly schedules.'}
        </p>
        <div className="flex flex-wrap justify-center gap-3 pt-2">
          <button
            type="button"
            onClick={onOpenConstructor}
            className="px-5 py-2.5 text-sm font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg transition-colors"
          >
            {loc === 'uk' ? 'Перейти в Конструктор' : 'Open Builder'}
          </button>
          <button
            type="button"
            onClick={onOpenAnalysis}
            className="px-5 py-2.5 text-sm font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg transition-colors"
          >
            {loc === 'uk' ? 'Аналіз системи живлення' : 'Nutrition Analysis'}
          </button>
        </div>
      </main>
    );
  }

  return (
    <main className="space-y-5">
      {/* Top Filter & Actions Toolbar */}
      <section className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 md:p-5 space-y-3">
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 flex-1">
            <select
              value={fieldFilter}
              onChange={(e) => setFieldFilter(e.target.value)}
              aria-label={loc === 'uk' ? 'Фільтр по полях' : 'Filter by field'}
              className="px-3 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-sm font-medium text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500"
            >
              <option value="all">{loc === 'uk' ? 'Усі поля' : 'All fields'}</option>
              {fieldOptions.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.title}
                </option>
              ))}
            </select>

            <select
              value={cultureFilter}
              onChange={(e) => setCultureFilter(e.target.value)}
              aria-label={loc === 'uk' ? 'Фільтр по культурах' : 'Filter by crop'}
              className="px-3 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-sm font-medium text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500"
            >
              <option value="all">{loc === 'uk' ? 'Усі культури' : 'All crops'}</option>
              {cultureOptions.map((c) => (
                <option key={c.key} value={c.key}>
                  {c.label}
                </option>
              ))}
            </select>

            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              aria-label={loc === 'uk' ? 'Фільтр по статусах' : 'Filter by status'}
              className="px-3 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-sm font-medium text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500"
            >
              <option value="all">{loc === 'uk' ? 'Усі статуси' : 'All statuses'}</option>
              <option value="planned">{loc === 'uk' ? 'Заплановано' : 'Planned'}</option>
              <option value="completed">{loc === 'uk' ? 'Виконано по плану' : 'Completed as planned'}</option>
              <option value="modified">{loc === 'uk' ? 'Виконано зі змінами' : 'Completed with changes'}</option>
              <option value="cancelled">{loc === 'uk' ? 'Скасовано' : 'Cancelled'}</option>
            </select>

            <select
              value={weekFilter}
              onChange={(e) => setWeekFilter(e.target.value)}
              aria-label={loc === 'uk' ? 'Фільтр по тижнях' : 'Filter by week'}
              className="px-3 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-sm font-medium text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500"
            >
              <option value="all">{loc === 'uk' ? 'Усі тижні' : 'All weeks'}</option>
              {allWeekOptions.map((w) => (
                <option key={w.weekKey} value={w.weekKey}>
                  {w.label}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={exportAllPdf}
              disabled={isExportingPdf || weekBuckets.length === 0}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <svg
                xmlns="http://www.w3.org/2000/svg"
                className="h-4 w-4 shrink-0"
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
                  ? loc === 'uk' ? 'Формування PDF...' : 'Exporting...'
                  : loc === 'uk' ? 'Зберегти в PDF' : 'Save PDF'}
              </span>
            </button>
            <button
              type="button"
              onClick={expandAllWeeks}
              className="px-3.5 py-2 text-sm font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800/70 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              {loc === 'uk' ? 'Розгорнути всі' : 'Expand all'}
            </button>
            <button
              type="button"
              onClick={collapseAllWeeks}
              className="px-3.5 py-2 text-sm font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800/70 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              {loc === 'uk' ? 'Згорнути всі' : 'Collapse all'}
            </button>
          </div>
        </div>

        {/* Search row */}
        <div className="flex flex-col sm:flex-row sm:items-center gap-3">
          <div className="relative flex-1">
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={
                loc === 'uk'
                  ? 'Пошук за назвою добрива, культурою, полем або діючою речовиною...'
                  : 'Search by fertilizer name, crop, field, or active nutrient...'
              }
              className="w-full pl-9 pr-3 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500"
            />
            <svg
              xmlns="http://www.w3.org/2000/svg"
              className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
              strokeWidth={2}
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"
              />
            </svg>
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap tabular-nums">
            {loc === 'uk'
              ? `Збережених систем: ${reports.length} · Тижнів у плані: ${weekBuckets.length}`
              : `Saved systems: ${reports.length} · Weeks: ${weekBuckets.length}`}
          </div>
        </div>
      </section>

      {/* Week Cards Container */}
      <div ref={printContainerRef} className="space-y-5">
        {weekBuckets.length === 0 ? (
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 p-10 text-center space-y-3">
            <p className="text-sm text-slate-600 dark:text-slate-300">
              {loc === 'uk'
                ? 'За обраними фільтрами або пошуковим запитом внесень добрив не знайдено.'
                : 'No scheduled fertilizer applications match your filters.'}
            </p>
            <button
              type="button"
              onClick={() => {
                setFieldFilter('all');
                setCultureFilter('all');
                setStatusFilter('all');
                setWeekFilter('all');
                setSearchQuery('');
              }}
              className="px-4 py-2 text-sm font-semibold text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/70 rounded-lg hover:bg-emerald-100 dark:hover:bg-emerald-900/60 transition-colors"
            >
              {loc === 'uk' ? 'Скинути фільтри' : 'Reset filters'}
            </button>
          </div>
        ) : (
          weekBuckets.map((bucket) => {
            const isCollapsed = collapsedWeeks.has(bucket.weekKey);
            return (
              <section
                key={bucket.weekKey}
                id={`week-card-${bucket.weekKey}`}
                className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden"
              >
                {/* Week Header */}
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 px-5 py-4 bg-slate-50/70 dark:bg-slate-800/45 border-b border-slate-200 dark:border-slate-800">
                  <div className="flex flex-wrap items-center gap-3.5">
                    <span className="inline-flex items-center px-3.5 py-1.5 rounded-lg bg-emerald-700 text-white text-sm font-bold tabular-nums whitespace-nowrap shrink-0">
                      {loc === 'uk' ? `Тиждень ${bucket.isoWeek}` : `Week ${bucket.isoWeek}`}
                    </span>
                    <div>
                      <div className="text-base font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                        {formatDmy(bucket.weekStart)} – {formatDmy(bucket.weekEnd)}
                      </div>
                      <div className="text-xs text-slate-500 dark:text-slate-400">
                        {getMonthYearLabel(bucket.weekStart)}
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                    <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 tabular-nums mr-1">
                      <span>
                        {loc === 'uk' ? 'Полів:' : 'Fields:'}{' '}
                        <strong className="text-slate-900 dark:text-slate-100">{bucket.uniqueFieldCount}</strong>
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {loc === 'uk' ? 'Внесень:' : 'Applications:'}{' '}
                        <strong className="text-emerald-700 dark:text-emerald-400">{bucket.activeOperationCount}</strong>
                      </span>
                    </div>

                    <button
                      type="button"
                      onClick={() => exportWeekPdf(bucket.weekKey, bucket.isoWeek)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-emerald-800 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 border border-emerald-200 dark:border-emerald-800/70 rounded-lg transition-colors whitespace-nowrap shrink-0"
                    >
                      <svg
                        xmlns="http://www.w3.org/2000/svg"
                        className="h-3.5 w-3.5 shrink-0"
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
                      <span>{loc === 'uk' ? 'Зберегти тиждень у PDF' : 'Save week PDF'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => toggleWeekCollapsed(bucket.weekKey)}
                      aria-expanded={!isCollapsed}
                      aria-label={isCollapsed ? 'Розгорнути тиждень' : 'Згорнути тиждень'}
                      className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                    >
                      <svg
                        xmlns="http://www.w3.org/2000/svg"
                        className={`h-4 w-4 transition-transform ${isCollapsed ? 'rotate-180' : ''}`}
                        fill="none"
                        viewBox="0 0 24 24"
                        stroke="currentColor"
                        strokeWidth={2}
                      >
                        <path strokeLinecap="round" strokeLinejoin="round" d="M5 15l7-7 7 7" />
                      </svg>
                    </button>
                  </div>
                </div>

                {!isCollapsed && (
                  <div className="p-5 space-y-5">
                    {/* Weekly Aggregate Totals Box */}
                    {bucket.totalsByFertilizer.length > 0 && (
                      <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800 space-y-3">
                        <div className="text-xs font-bold tracking-wide text-slate-600 dark:text-slate-300">
                          {loc === 'uk'
                            ? 'Загальна потреба добрив на цей тиждень'
                            : 'Total fertilizer requirement for this week'}
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                          {bucket.totalsByFertilizer.map((tot) => (
                            <div
                              key={tot.groupKey}
                              className="flex items-center justify-between gap-3 px-3.5 py-2.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl"
                            >
                              <div className="min-w-0">
                                <div className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                                  {tot.name}
                                </div>
                                {tot.activeInfo && (
                                  <div className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                                    {tot.activeInfo}
                                  </div>
                                )}
                              </div>
                              <div className="text-sm font-bold text-emerald-700 dark:text-emerald-400 tabular-nums whitespace-nowrap shrink-0">
                                {formatQuantity(tot.totalKg, loc)}
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Operations inside this week */}
                    <div className="space-y-4">
                      {bucket.operations.map((op) => {
                        const statusMeta = getStatusMeta(op.status);
                        const isEditing = editingOpId === op.opId;
                        const isCancelled = op.status === 'cancelled';

                        return (
                          <div
                            key={op.opId}
                            className={`rounded-xl border transition-colors ${
                              isCancelled
                                ? 'border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/45 opacity-75'
                                : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900'
                            }`}
                          >
                            {/* Operation Header */}
                            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 px-4 py-3 border-b border-slate-100 dark:border-slate-800/80">
                              <div className="flex flex-wrap items-center gap-2.5 min-w-0">
                                <span className="inline-flex items-center px-2.5 py-1 rounded-md bg-slate-900 dark:bg-slate-700 text-white text-xs font-bold tabular-nums whitespace-nowrap shrink-0">
                                  {getWeekdayShort(op.dateObj)}, {formatDmy(op.dateObj)}
                                </span>
                                <span
                                  className={`inline-flex items-center px-2.5 py-1 rounded-md text-xs font-semibold whitespace-nowrap shrink-0 ${getStageBadgeClass(
                                    op.stage
                                  )}`}
                                >
                                  {op.stageLabel}
                                </span>
                                <span
                                  className={`inline-flex items-center px-2.5 py-1 rounded-md text-xs font-medium whitespace-nowrap shrink-0 ${statusMeta.badgeClass}`}
                                >
                                  {statusMeta.label}
                                </span>
                                <div className="flex flex-wrap items-center gap-1.5 text-sm text-slate-700 dark:text-slate-200 min-w-0">
                                  <strong className="font-bold text-slate-900 dark:text-slate-100 truncate max-w-[240px]">
                                    {op.fieldTitle}
                                  </strong>
                                  <span className="text-slate-400" aria-hidden="true">·</span>
                                  <span className="text-slate-600 dark:text-slate-300">{op.cultureLabel}</span>
                                  <span className="text-slate-400" aria-hidden="true">·</span>
                                  <span className="text-slate-600 dark:text-slate-300 tabular-nums">
                                    {formatNumber(op.areaHa, 1, loc)} {loc === 'uk' ? 'га' : 'ha'}
                                  </span>
                                </div>
                              </div>

                              {/* Action buttons */}
                              <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => openEditor(op, 'schedule')}
                                  className="px-2.5 py-1.5 text-xs font-semibold text-indigo-700 dark:text-indigo-400 bg-indigo-50 dark:bg-indigo-950/40 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 border border-indigo-200 dark:border-indigo-800/70 rounded-lg transition-colors whitespace-nowrap shrink-0"
                                >
                                  {loc === 'uk' ? 'Змінити в графіку' : 'Reschedule'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setOperationStatus(op.opId, 'completed')}
                                  className={`px-2.5 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                                    op.status === 'completed'
                                      ? 'bg-emerald-700 text-white ring-2 ring-emerald-200 dark:ring-emerald-800'
                                      : 'bg-emerald-600 text-white hover:bg-emerald-700'
                                  }`}
                                >
                                  {loc === 'uk' ? 'Виконано по плану' : 'Done as planned'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => openEditor(op, 'modified')}
                                  className={`px-2.5 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                                    op.status === 'modified'
                                      ? 'bg-amber-600 text-white ring-2 ring-amber-200 dark:ring-amber-800'
                                      : 'bg-amber-500 text-white hover:bg-amber-600'
                                  }`}
                                >
                                  {loc === 'uk' ? 'Виконано зі змінами' : 'Done w/ changes'}
                                </button>
                                {isCancelled ? (
                                  <button
                                    type="button"
                                    onClick={() => setOperationStatus(op.opId, 'planned')}
                                    className="px-2.5 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800/70 rounded-lg transition-colors whitespace-nowrap shrink-0"
                                  >
                                    {loc === 'uk' ? 'Повернути в план' : 'Restore'}
                                  </button>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => setOperationStatus(op.opId, 'cancelled')}
                                    className="px-2.5 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
                                  >
                                    {loc === 'uk' ? 'Скасувати внесення' : 'Cancel'}
                                  </button>
                                )}
                              </div>
                            </div>

                            {/* Inline Editor when rescheduling or recording changes */}
                            {isEditing && (
                              <div className="p-4 bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 space-y-3">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <div className="text-xs font-bold text-slate-800 dark:text-slate-100">
                                    {editMode === 'modified'
                                      ? loc === 'uk'
                                        ? 'Фактична дата та норми внесення (зі змінами)'
                                        : 'Actual date & rates (with changes)'
                                      : loc === 'uk'
                                        ? 'Перенесення дати або коригування норми в графіку'
                                        : 'Reschedule date or adjust planned rates'}
                                  </div>
                                  {op.hasCustomSchedule && (
                                    <button
                                      type="button"
                                      onClick={() => resetOperationOverride(op.opId)}
                                      className="text-xs font-medium text-rose-600 dark:text-rose-400 hover:underline"
                                    >
                                      {loc === 'uk' ? 'Скинути до розрахункового' : 'Reset to default'}
                                    </button>
                                  )}
                                </div>

                                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                                  <div>
                                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                                      {loc === 'uk' ? 'Дата внесення' : 'Application Date'}
                                    </label>
                                    <input
                                      type="date"
                                      value={draftDate}
                                      onChange={(e) => setDraftDate(e.target.value)}
                                      className="w-full px-3 py-1.5 text-sm bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg"
                                    />
                                  </div>
                                  {op.fertilizers.map((f) => (
                                    <div key={f.key}>
                                      <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1 truncate">
                                        {f.name} ({loc === 'uk' ? 'кг/га' : 'kg/ha'})
                                      </label>
                                      <input
                                        type="number"
                                        min="0"
                                        step="0.1"
                                        value={draftRates[f.key] ?? ''}
                                        onChange={(e) =>
                                          setDraftRates((prev) => ({
                                            ...prev,
                                            [f.key]: e.target.value,
                                          }))
                                        }
                                        className="w-full px-3 py-1.5 text-sm bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg tabular-nums"
                                      />
                                    </div>
                                  ))}
                                </div>

                                <div className="flex items-center justify-end gap-2">
                                  <button
                                    type="button"
                                    onClick={() => setEditingOpId(null)}
                                    className="px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
                                  >
                                    {loc === 'uk' ? 'Скасувати' : 'Cancel'}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => saveEditor(op)}
                                    className="px-3.5 py-1.5 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg"
                                  >
                                    {loc === 'uk' ? 'Зберегти зміни' : 'Save changes'}
                                  </button>
                                </div>
                              </div>
                            )}

                            {/* Fertilizers Table inside Operation */}
                            <div className="overflow-x-auto">
                              <table className="min-w-full text-sm">
                                <thead>
                                  <tr className="text-xs text-slate-500 dark:text-slate-400 border-b border-slate-100 dark:border-slate-800/80">
                                    <th className="py-2 px-4 text-left font-medium">
                                      {loc === 'uk' ? 'Добриво' : 'Fertilizer'}
                                    </th>
                                    <th className="py-2 px-4 text-right font-medium w-36">
                                      {loc === 'uk' ? 'Норма' : 'Rate'}
                                    </th>
                                    <th className="py-2 px-4 text-right font-medium w-40">
                                      {loc === 'uk' ? 'К-сть на площу' : 'Total for area'}
                                    </th>
                                  </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                                  {op.fertilizers.map((f) => (
                                    <tr key={f.key} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/70">
                                      <td className="py-2.5 px-4">
                                        <div
                                          className={`font-semibold text-slate-900 dark:text-slate-100 ${
                                            isCancelled ? 'line-through' : ''
                                          }`}
                                        >
                                          {f.name}
                                        </div>
                                        {f.activeInfo && (
                                          <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                                            {f.activeInfo}
                                          </div>
                                        )}
                                      </td>
                                      <td className="py-2.5 px-4 text-right text-slate-700 dark:text-slate-200 tabular-nums whitespace-nowrap">
                                        {formatRate(f.rateKgPerHa, loc)}
                                      </td>
                                      <td className="py-2.5 px-4 text-right font-bold text-emerald-700 dark:text-emerald-400 tabular-nums whitespace-nowrap">
                                        {formatQuantity(f.totalKg, loc)}
                                      </td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </section>
            );
          })
        )}
      </div>
    </main>
  );
};
