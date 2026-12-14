import React, { useMemo, useState } from 'react';
import type { CurrencyCode, SavedReport } from '../types';
import { getCultureDisplayName } from '../utils/cropReferenceStorage';
import type { Language } from '../i18n';

declare const XLSX: any;

export type CoverageStatus = 'significant_deficit' | 'minor_deficit' | 'covered' | 'surplus';

export interface CoverageAssessment {
  status: CoverageStatus;
  diff: number;
  pct: number | null;
  label: string;
  cellClass: string;
  subtextClass: string;
  swatchClass: string;
}

export function assessCoverageStatus(
  totalDemand: number,
  supplied: number,
  loc: 'uk' | 'en' | 'es'
): CoverageAssessment {
  const demand = Math.max(0, Math.round(totalDemand * 10) / 10);
  const sup = Math.max(0, Math.round(supplied * 10) / 10);
  const diff = Math.round((sup - demand) * 10) / 10;

  let status: CoverageStatus;
  let pct: number | null = null;

  if (demand <= 0) {
    if (sup > 15) {
      status = 'surplus';
    } else {
      status = 'covered';
    }
  } else {
    const ratio = sup / demand;
    pct = Math.round(ratio * 100);
    if (ratio > 1.15 && diff > 10) {
      status = 'surplus';
    } else if (ratio < 0.8 && diff <= -5) {
      status = 'significant_deficit';
    } else if (ratio < 0.95 && diff <= -2) {
      status = 'minor_deficit';
    } else {
      status = 'covered';
    }
  }

  if (status === 'significant_deficit') {
    return {
      status,
      diff,
      pct,
      label:
        loc === 'uk'
          ? 'Значний дефіцит'
          : loc === 'es'
            ? 'Déficit significativo'
            : 'Major deficit',
      cellClass: 'bg-rose-100 dark:bg-rose-900/45 text-rose-950 dark:text-rose-200',
      subtextClass: 'text-rose-800 dark:text-rose-300',
      swatchClass: 'bg-rose-200 dark:bg-rose-900/60 border-rose-400',
    };
  }

  if (status === 'minor_deficit') {
    return {
      status,
      diff,
      pct,
      label:
        loc === 'uk'
          ? 'Незначний дефіцит'
          : loc === 'es'
            ? 'Déficit leve'
            : 'Minor deficit',
      cellClass: 'bg-amber-100 dark:bg-amber-900/45 text-amber-950 dark:text-amber-200',
      subtextClass: 'text-amber-800 dark:text-amber-300',
      swatchClass: 'bg-amber-200 dark:bg-amber-900/60 border-amber-400',
    };
  }

  if (status === 'surplus') {
    return {
      status,
      diff,
      pct,
      label:
        loc === 'uk'
          ? 'Значний профіцит'
          : loc === 'es'
            ? 'Exceso significativo'
            : 'Major surplus',
      cellClass: 'bg-sky-100 dark:bg-sky-900/45 text-sky-950 dark:text-sky-200',
      subtextClass: 'text-sky-800 dark:text-sky-300',
      swatchClass: 'bg-sky-200 dark:bg-sky-900/60 border-sky-400',
    };
  }

  return {
    status: 'covered',
    diff,
    pct,
    label:
      demand <= 0
        ? loc === 'uk'
          ? 'Дефіциту немає'
          : loc === 'es'
            ? 'Sin déficit'
            : 'No deficit'
        : loc === 'uk'
          ? 'Дефіцит покрито'
          : loc === 'es'
            ? 'Déficit cubierto'
            : 'Covered',
    cellClass: 'bg-emerald-100 dark:bg-emerald-900/45 text-emerald-950 dark:text-emerald-200',
    subtextClass: 'text-emerald-800 dark:text-emerald-300',
    swatchClass: 'bg-emerald-200 dark:bg-emerald-900/60 border-emerald-400',
  };
}

export const CoverageLegend: React.FC<{ loc: 'uk' | 'en' | 'es' }> = ({ loc }) => {
  const items = [
    {
      swatch: 'bg-rose-200 dark:bg-rose-900/60 border-rose-400',
      text:
        loc === 'uk'
          ? 'Червоний — значний дефіцит (<80%)'
          : loc === 'es'
            ? 'Rojo — déficit alto (<80%)'
            : 'Red — major deficit (<80%)',
    },
    {
      swatch: 'bg-amber-200 dark:bg-amber-900/60 border-amber-400',
      text:
        loc === 'uk'
          ? 'Жовтий — незначний дефіцит (80–94%)'
          : loc === 'es'
            ? 'Amarillo — déficit leve (80–94%)'
            : 'Yellow — minor deficit (80–94%)',
    },
    {
      swatch: 'bg-emerald-200 dark:bg-emerald-900/60 border-emerald-400',
      text:
        loc === 'uk'
          ? 'Зелений — дефіцит покрито (95–115%)'
          : loc === 'es'
            ? 'Verde — cubierto (95–115%)'
            : 'Green — covered (95–115%)',
    },
    {
      swatch: 'bg-sky-200 dark:bg-sky-900/60 border-sky-400',
      text:
        loc === 'uk'
          ? 'Синій — значний профіцит (>115%)'
          : loc === 'es'
            ? 'Azul — exceso alto (>115%)'
            : 'Blue — major surplus (>115%)',
    },
  ];

  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-slate-600 dark:text-slate-300">
      {items.map((item) => (
        <span key={item.text} className="inline-flex items-center gap-1.5">
          <span className={`inline-block w-3.5 h-3.5 rounded border ${item.swatch} shrink-0`} />
          <span>{item.text}</span>
        </span>
      ))}
    </div>
  );
};

export interface SummaryFieldLine {
  key: string;
  fertilizerId: string | null;
  name: string;
  stage: 'basic' | 'amendment' | 'starter' | 'fertigation';
  stageLabel: string;
  rateKgPerHa: number;
  totalKg: number;
  totalTons: number;
  costTotal: number | null;
  currency: CurrencyCode;
}

export interface SummaryElementRow {
  element: string;
  soilValue: string;
  basicNeed: number;
  fertNeed: number;
  rawFertNeed: number;
  totalDemand: number;
  supplied: number;
}

export interface SummaryFieldAnalysis {
  option: {
    id: string;
    report: SavedReport;
    dateStr: string;
    shortLabel: string;
  };
  cultureKey: string;
  fieldName?: string;
  hybridName?: string;
  calculationType: 'basic' | 'fertigation' | 'full';
  area: number;
  yieldVal: number;
  lines: SummaryFieldLine[];
  consolidatedLines: SummaryFieldLine[];
  totalPhysicalKg: number;
  totalCostUah: number;
  pricedCount: number;
  elementMatrix: SummaryElementRow[];
}

interface ConsolidatedComparisonTableProps {
  lang: Language;
  loc: 'uk' | 'en' | 'es';
  farmName?: string;
  fields: SummaryFieldAnalysis[];
  onBack: () => void;
  onSelectField: (optionId: string) => void;
  onEditReport?: (report: SavedReport) => void;
}

const ELEMENTS = ['N', 'P2O5', 'K2O', 'CaO', 'MgO'] as const;

const ELEMENT_DISPLAY: Record<string, string> = {
  N: 'N',
  P2O5: 'P₂O₅',
  K2O: 'K₂O',
  CaO: 'CaO',
  MgO: 'MgO',
};

const STAGE_ORDER: Record<string, number> = {
  amendment: 0,
  basic: 1,
  starter: 2,
  fertigation: 3,
};

function formatSignedDelta(diff: number): string {
  const rounded = Math.round(diff * 10) / 10;
  if (Math.abs(rounded) < 0.05) return '0';
  return rounded > 0 ? `+${rounded}` : `${rounded}`;
}

export const ConsolidatedComparisonTable: React.FC<ConsolidatedComparisonTableProps> = ({
  lang,
  loc,
  farmName,
  fields,
  onBack,
  onSelectField,
  onEditReport,
}) => {
  const [stageFilter, setStageFilter] = useState<'all' | 'basic' | 'amendment' | 'starter' | 'fertigation'>('all');
  const [rateDisplayMode, setRateDisplayMode] = useState<'perHa' | 'total'>('perHa');

  const totalArea = useMemo(
    () => fields.reduce((sum, f) => sum + f.area, 0),
    [fields]
  );

  const grandTotalKg = useMemo(
    () => fields.reduce((sum, f) => sum + f.totalPhysicalKg, 0),
    [fields]
  );

  const grandTotalCostUah = useMemo(
    () => fields.reduce((sum, f) => sum + (f.pricedCount > 0 ? f.totalCostUah : 0), 0),
    [fields]
  );

  // Build fertilizer matrix: rows = unique fertilizers (filtered by stage), columns = fields
  const fertilizerMatrix = useMemo(() => {
    interface RowAcc {
      groupKey: string;
      name: string;
      primaryStage: 'basic' | 'amendment' | 'starter' | 'fertigation';
      stages: Set<string>;
      stageLabels: Set<string>;
      byField: Map<string, { rateKgPerHa: number; totalKg: number }>;
      totalKg: number;
      fieldsCount: number;
    }

    const map = new Map<string, RowAcc>();

    fields.forEach((field) => {
      const relevantLines =
        stageFilter === 'all'
          ? field.lines
          : field.lines.filter((l) => l.stage === stageFilter);

      relevantLines.forEach((line) => {
        const groupKey = line.fertilizerId || line.name.trim().toLowerCase();
        let acc = map.get(groupKey);
        if (!acc) {
          acc = {
            groupKey,
            name: line.name,
            primaryStage: line.stage,
            stages: new Set<string>(),
            stageLabels: new Set<string>(),
            byField: new Map(),
            totalKg: 0,
            fieldsCount: 0,
          };
          map.set(groupKey, acc);
        }
        acc.stages.add(line.stage);
        acc.stageLabels.add(line.stageLabel);
        if ((STAGE_ORDER[line.stage] ?? 9) < (STAGE_ORDER[acc.primaryStage] ?? 9)) {
          acc.primaryStage = line.stage;
        }
        const prev = acc.byField.get(field.option.id);
        if (!prev) {
          acc.byField.set(field.option.id, {
            rateKgPerHa: Math.round(line.rateKgPerHa * 10) / 10,
            totalKg: Math.round(line.totalKg * 10) / 10,
          });
          acc.fieldsCount += 1;
        } else {
          acc.byField.set(field.option.id, {
            rateKgPerHa: Math.round((prev.rateKgPerHa + line.rateKgPerHa) * 10) / 10,
            totalKg: Math.round((prev.totalKg + line.totalKg) * 10) / 10,
          });
        }
        acc.totalKg = Math.round((acc.totalKg + line.totalKg) * 10) / 10;
      });
    });

    return Array.from(map.values()).sort((a, b) => {
      const stageDiff = (STAGE_ORDER[a.primaryStage] ?? 9) - (STAGE_ORDER[b.primaryStage] ?? 9);
      if (stageDiff !== 0) return stageDiff;
      return b.totalKg - a.totalKg;
    });
  }, [fields, stageFilter]);

  // Field totals for the currently selected stage filter
  const fieldTotalsByFilter = useMemo(() => {
    const totals = new Map<string, { rateKgPerHa: number; totalKg: number }>();
    fields.forEach((field) => {
      const relevantLines =
        stageFilter === 'all'
          ? field.lines
          : field.lines.filter((l) => l.stage === stageFilter);
      const totalKg = relevantLines.reduce((sum, l) => sum + l.totalKg, 0);
      const rateKgPerHa = field.area > 0 ? totalKg / field.area : 0;
      totals.set(field.option.id, {
        rateKgPerHa: Math.round(rateKgPerHa * 10) / 10,
        totalKg: Math.round(totalKg * 10) / 10,
      });
    });
    return totals;
  }, [fields, stageFilter]);

  const filteredGrandTotalKg = useMemo(
    () => fertilizerMatrix.reduce((sum, row) => sum + row.totalKg, 0),
    [fertilizerMatrix]
  );

  // Weighted average nutrient balance across all fields
  const weightedElementAverages = useMemo(() => {
    return ELEMENTS.map((el) => {
      let sumDemandWeighted = 0;
      let sumSuppliedWeighted = 0;
      let deficitFields = 0;
      let surplusFields = 0;

      fields.forEach((f) => {
        const row = f.elementMatrix.find((m) => m.element === el);
        const demand = row?.totalDemand ?? 0;
        const supplied = row?.supplied ?? 0;
        sumDemandWeighted += demand * f.area;
        sumSuppliedWeighted += supplied * f.area;
        const assessment = assessCoverageStatus(demand, supplied, loc);
        if (assessment.status === 'significant_deficit' || assessment.status === 'minor_deficit') {
          deficitFields += 1;
        } else if (assessment.status === 'surplus') {
          surplusFields += 1;
        }
      });

      const avgDemand = totalArea > 0 ? Math.round((sumDemandWeighted / totalArea) * 10) / 10 : 0;
      const avgSupplied = totalArea > 0 ? Math.round((sumSuppliedWeighted / totalArea) * 10) / 10 : 0;
      return {
        element: el,
        avgDemand,
        avgSupplied,
        assessment: assessCoverageStatus(avgDemand, avgSupplied, loc),
        deficitFields,
        surplusFields,
      };
    });
  }, [fields, totalArea, loc]);

  // Overall status counts across all field-element cells
  const statusCounters = useMemo(() => {
    const counts = {
      significant_deficit: 0,
      minor_deficit: 0,
      covered: 0,
      surplus: 0,
    };
    fields.forEach((f) => {
      f.elementMatrix.forEach((m) => {
        const a = assessCoverageStatus(m.totalDemand, m.supplied, loc);
        counts[a.status] += 1;
      });
    });
    return counts;
  }, [fields, loc]);

  const handleExportSummaryXlsx = () => {
    if (typeof XLSX === 'undefined' || fields.length === 0) return;

    const wb = XLSX.utils.book_new();

    // Sheet 1: Nutrient balance (deficits / surpluses) across all fields
    const balanceRows = fields.map((f) => {
      const cropName = getCultureDisplayName(f.cultureKey, lang);
      const row: Record<string, string | number> = {
        'Поле': f.fieldName || cropName,
        'Культура': cropName,
        'Гібрид': f.hybridName || '',
        'Площа, га': f.area,
        'Врожайність, т/га': f.yieldVal,
      };
      ELEMENTS.forEach((el) => {
        const m = f.elementMatrix.find((x) => x.element === el);
        const demand = m?.totalDemand ?? 0;
        const supplied = m?.supplied ?? 0;
        const assessment = assessCoverageStatus(demand, supplied, loc);
        const labelEl = ELEMENT_DISPLAY[el];
        row[`${labelEl} потреба (кг/га)`] = demand;
        row[`${labelEl} покрито (кг/га)`] = supplied;
        row[`${labelEl} дефіцит/профіцит (кг/га)`] = assessment.diff;
        row[`${labelEl} статус`] = assessment.label;
      });
      row['Всього добрив (кг/га)'] = Number((f.totalPhysicalKg / f.area).toFixed(1));
      row['Всього добрив (т)'] = Number((f.totalPhysicalKg / 1000).toFixed(3));
      return row;
    });
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(balanceRows), 'Дефіцити і профіцити');

    // Sheet 2: Fertilizer rates comparison across all fields
    const fertRows = fertilizerMatrix.map((row) => {
      const obj: Record<string, string | number> = {
        'Добриво': row.name,
        'Етап': Array.from(row.stageLabels).join(' + '),
      };
      fields.forEach((f) => {
        const cropName = getCultureDisplayName(f.cultureKey, lang);
        const colTitle = f.fieldName ? `${f.fieldName} (${cropName}), кг/га` : `${cropName}, кг/га`;
        const cell = row.byField.get(f.option.id);
        obj[colTitle] = cell ? cell.rateKgPerHa : 0;
      });
      obj['Разом на всі поля, кг'] = row.totalKg;
      obj['Разом на всі поля, т'] = Number((row.totalKg / 1000).toFixed(3));
      return obj;
    });
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(fertRows), 'Порівняння норм добрив');

    XLSX.writeFile(wb, `zvedena_tablytsia_poliv_${fields.length}.xlsx`);
  };

  const getFieldShortTitle = (f: SummaryFieldAnalysis) => {
    const cropName = getCultureDisplayName(f.cultureKey, lang);
    return f.fieldName ? `${f.fieldName}` : cropName;
  };

  return (
    <main className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 md:p-8 space-y-7">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-5">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onBack}
              className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:text-emerald-800 dark:hover:text-emerald-300 hover:underline"
            >
              ← {loc === 'uk' ? 'Назад до аналізу' : loc === 'es' ? 'Volver al análisis' : 'Back to Analysis'}
            </button>
          </div>
          <h2 className="text-2xl font-bold text-slate-900 dark:text-slate-100 tracking-tight">
            {loc === 'uk'
              ? 'Зведена таблиця по всіх полях'
              : loc === 'es'
                ? 'Tabla resumen de todos los campos'
                : 'Consolidated Field Comparison Table'}
            {farmName && (
              <span className="text-base font-semibold text-emerald-700 dark:text-emerald-400 ml-2">
                · {farmName}
              </span>
            )}
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-300">
            {loc === 'uk'
              ? `Порівняння норм розрахованих добрив та балансу елементів (дефіцити й профіцити) по ${fields.length} полях (${Number(totalArea.toFixed(2))} га).`
              : `Comparison of calculated fertilizer rates and nutrient balance (deficits & surpluses) across ${fields.length} fields (${Number(totalArea.toFixed(2))} ha).`}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleExportSummaryXlsx}
            className="px-4 py-2 text-sm font-semibold text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/40 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 border border-emerald-200 dark:border-emerald-800/70 rounded-lg transition-colors whitespace-nowrap"
          >
            {loc === 'uk' ? 'Експорт зведеної XLSX' : 'Export Summary XLSX'}
          </button>
          <button
            type="button"
            onClick={onBack}
            className="px-4 py-2 text-sm font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg transition-colors whitespace-nowrap"
          >
            {loc === 'uk' ? 'Закрити зведену' : 'Close Summary'}
          </button>
        </div>
      </div>

      {/* Quick KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 tabular-nums">
        <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/45">
          <div className="text-xs text-slate-500 dark:text-slate-400">
            {loc === 'uk' ? 'Полів у порівнянні' : 'Fields Compared'}
          </div>
          <div className="text-xl font-bold text-slate-900 dark:text-slate-100 mt-0.5">
            {fields.length}{' '}
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
              · {Number(totalArea.toFixed(2))} га
            </span>
          </div>
        </div>
        <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/45">
          <div className="text-xs text-slate-500 dark:text-slate-400">
            {loc === 'uk' ? 'Загальний обсяг добрив' : 'Total Fertilizer Volume'}
          </div>
          <div className="text-xl font-bold text-slate-900 dark:text-slate-100 mt-0.5">
            {grandTotalKg >= 1000
              ? `${(grandTotalKg / 1000).toFixed(2)} т`
              : `${grandTotalKg.toFixed(0)} кг`}
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400 ml-1.5">
              ({totalArea > 0 ? Math.round(grandTotalKg / totalArea) : 0} кг/га)
            </span>
          </div>
        </div>
        <div className="p-3.5 rounded-xl border border-rose-200 dark:border-rose-800/70 bg-rose-50/60 dark:bg-rose-950/40">
          <div className="text-xs text-rose-800 dark:text-rose-300 font-medium">
            {loc === 'uk' ? 'Комірки з дефіцитом' : 'Deficit Cells'}
          </div>
          <div className="text-xl font-bold text-rose-900 dark:text-rose-200 mt-0.5">
            {statusCounters.significant_deficit + statusCounters.minor_deficit}
            <span className="text-xs font-normal text-rose-700 dark:text-rose-400 ml-1.5">
              ({statusCounters.significant_deficit} {loc === 'uk' ? 'знач.' : 'major'}, {statusCounters.minor_deficit}{' '}
              {loc === 'uk' ? 'незнач.' : 'minor'})
            </span>
          </div>
        </div>
        <div className="p-3.5 rounded-xl border border-sky-200 dark:border-sky-800/70 bg-sky-50/60 dark:bg-sky-950/40">
          <div className="text-xs text-sky-800 dark:text-sky-300 font-medium">
            {loc === 'uk' ? 'Покрито / Значний профіцит' : 'Covered / Major Surplus'}
          </div>
          <div className="text-xl font-bold text-sky-900 dark:text-sky-200 mt-0.5">
            <span className="text-emerald-700 dark:text-emerald-400">{statusCounters.covered}</span>
            <span className="text-slate-400 mx-1">/</span>
            <span className="text-sky-700 dark:text-sky-400">{statusCounters.surplus}</span>
          </div>
        </div>
      </div>

      {/* SECTION A: Deficits & Surpluses across all fields */}
      <section className="space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
          <div>
            <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
              {loc === 'uk'
                ? '1. Порівняння балансу елементів (дефіцити та профіцити, кг/га д.р.)'
                : '1. Nutrient Balance Comparison (Deficits & Surpluses, kg/ha active)'}
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {loc === 'uk'
                ? 'У кожній комірці: покрито / потреба (кг/га д.р.) та різниця (дефіцит «−» або профіцит «+»).'
                : 'Each cell shows supplied / demand (kg/ha) and balance delta (deficit "−" or surplus "+").'}
            </p>
          </div>
        </div>

        <CoverageLegend loc={loc} />

        <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-xl">
          <table className="min-w-full text-xs sm:text-sm border-collapse">
            <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-800 text-xs">
              <tr>
                <th className="py-3 px-4 text-left font-semibold sticky left-0 bg-slate-50 dark:bg-slate-800 z-10 border-r border-slate-200 dark:border-slate-800 min-w-[200px]">
                  {loc === 'uk' ? 'Поле / Культура' : 'Field / Crop'}
                </th>
                <th className="py-3 px-2.5 text-right font-semibold whitespace-nowrap">
                  {loc === 'uk' ? 'Площа' : 'Area'}
                </th>
                {ELEMENTS.map((el) => (
                  <th key={el} className="py-3 px-3 text-center font-semibold border-l border-slate-200 dark:border-slate-800 min-w-[125px]">
                    {ELEMENT_DISPLAY[el]}
                    <div className="text-[10px] font-normal text-slate-400">
                      {loc === 'uk' ? 'покрито / потреба' : 'supplied / need'}
                    </div>
                  </th>
                ))}
                <th className="py-3 px-3 text-right font-semibold border-l border-slate-200 dark:border-slate-800 whitespace-nowrap">
                  {loc === 'uk' ? 'Добрива (фіз.)' : 'Fertilizers'}
                </th>
                <th className="py-3 px-3 text-right font-semibold whitespace-nowrap">
                  {loc === 'uk' ? 'Дії' : 'Actions'}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800 tabular-nums">
              {fields.map((field) => {
                const cropName = getCultureDisplayName(field.cultureKey, lang);
                return (
                  <tr key={field.option.id} className="hover:bg-slate-50/40 dark:hover:bg-slate-800/70">
                    <td className="py-2.5 px-4 sticky left-0 bg-white dark:bg-slate-900 z-10 border-r border-slate-200 dark:border-slate-800">
                      <div className="font-bold text-slate-900 dark:text-slate-100">
                        {field.fieldName ? `${field.fieldName} (${cropName})` : cropName}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                        {field.hybridName ? `${field.hybridName} · ` : ''}
                        {field.yieldVal} т/га · {field.option.dateStr}
                      </div>
                    </td>
                    <td className="py-2.5 px-2.5 text-right font-semibold text-slate-700 dark:text-slate-200 whitespace-nowrap">
                      {field.area} га
                    </td>
                    {ELEMENTS.map((el) => {
                      const row = field.elementMatrix.find((m) => m.element === el);
                      const demand = row?.totalDemand ?? 0;
                      const supplied = row?.supplied ?? 0;
                      const assessment = assessCoverageStatus(demand, supplied, loc);
                      return (
                        <td
                          key={el}
                          className={`py-2 px-2.5 text-center border-l border-white/80 dark:border-slate-800/80 ${assessment.cellClass}`}
                          title={`${ELEMENT_DISPLAY[el]}: ${assessment.label} (${supplied} / ${demand} кг/га)`}
                        >
                          <div className="font-bold text-sm leading-tight">
                            {supplied}
                            <span className="font-normal opacity-65 text-xs"> / {demand}</span>
                          </div>
                          <div className={`text-[11px] font-semibold mt-0.5 leading-tight ${assessment.subtextClass}`}>
                            {demand <= 0 && supplied <= 0
                              ? '—'
                              : `${formatSignedDelta(assessment.diff)} кг${
                                  assessment.pct !== null ? ` (${assessment.pct}%)` : ''
                                }`}
                          </div>
                        </td>
                      );
                    })}
                    <td className="py-2.5 px-3 text-right border-l border-slate-200 dark:border-slate-800 whitespace-nowrap">
                      <div className="font-bold text-slate-900 dark:text-slate-100">
                        {Math.round(field.totalPhysicalKg / field.area)} кг/га
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        {field.totalPhysicalKg >= 1000
                          ? `${(field.totalPhysicalKg / 1000).toFixed(2)} т`
                          : `${field.totalPhysicalKg.toFixed(0)} кг`}
                      </div>
                    </td>
                    <td className="py-2.5 px-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => onSelectField(field.option.id)}
                          className="px-2 py-1 text-xs font-semibold text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/40 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 border border-emerald-200 dark:border-emerald-800/70 rounded-md transition-colors"
                        >
                          {loc === 'uk' ? 'Аналіз' : 'Inspect'}
                        </button>
                        {onEditReport && (
                          <button
                            type="button"
                            onClick={() => onEditReport(field.option.report)}
                            className="px-2 py-1 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-800 rounded-md transition-colors"
                          >
                            {loc === 'uk' ? 'Ред.' : 'Edit'}
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot className="bg-slate-50 dark:bg-slate-800/60 border-t-2 border-slate-300 dark:border-slate-700 tabular-nums">
              <tr>
                <td className="py-3 px-4 font-bold text-slate-900 dark:text-slate-100 sticky left-0 bg-slate-50 dark:bg-slate-800 z-10 border-r border-slate-200 dark:border-slate-800">
                  {loc === 'uk' ? 'Середньозважено по площі' : 'Area-Weighted Average'}
                </td>
                <td className="py-3 px-2.5 text-right font-bold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                  {Number(totalArea.toFixed(1))} га
                </td>
                {weightedElementAverages.map((avg) => (
                  <td
                    key={avg.element}
                    className={`py-2.5 px-2.5 text-center border-l border-white/80 dark:border-slate-800/80 ${avg.assessment.cellClass}`}
                  >
                    <div className="font-bold text-xs sm:text-sm">
                      {avg.avgSupplied}
                      <span className="font-normal opacity-70 text-xs"> / {avg.avgDemand}</span>
                    </div>
                    <div className={`text-[11px] font-semibold mt-0.5 ${avg.assessment.subtextClass}`}>
                      {formatSignedDelta(avg.assessment.diff)} кг
                      {avg.assessment.pct !== null ? ` (${avg.assessment.pct}%)` : ''}
                    </div>
                  </td>
                ))}
                <td className="py-3 px-3 text-right font-bold text-slate-900 dark:text-slate-100 border-l border-slate-200 dark:border-slate-800 whitespace-nowrap">
                  <div>{totalArea > 0 ? Math.round(grandTotalKg / totalArea) : 0} кг/га</div>
                  <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                    {(grandTotalKg / 1000).toFixed(2)} т
                  </div>
                </td>
                <td className="py-3 px-3 text-right text-xs text-slate-500 dark:text-slate-400">
                  {grandTotalCostUah > 0 ? `${Math.round(grandTotalCostUah).toLocaleString('uk-UA')} ₴` : '—'}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      </section>

      {/* SECTION B: Fertilizer Rates Comparison across all fields */}
      <section className="space-y-3">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
              {loc === 'uk'
                ? `2. Порівняння норм розрахованих добрив по полях (${fertilizerMatrix.length} поз.)`
                : `2. Calculated Fertilizer Rates by Field (${fertilizerMatrix.length} items)`}
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {loc === 'uk'
                ? 'Порівнюйте норму внесення (кг/га) та загальну потребу кожного добрива по кожному полю.'
                : 'Compare application rate (kg/ha) and total field volume for every fertilizer across fields.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg text-xs">
              {(
                [
                  { id: 'all', label: loc === 'uk' ? 'Усі етапи' : 'All Stages' },
                  { id: 'basic', label: loc === 'uk' ? 'Основне' : 'Basic' },
                  { id: 'starter', label: loc === 'uk' ? 'Стартове' : 'Starter' },
                  { id: 'fertigation', label: loc === 'uk' ? 'Фертигація' : 'Fertigation' },
                  { id: 'amendment', label: loc === 'uk' ? 'Меліорант' : 'Amendment' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setStageFilter(tab.id)}
                  className={`px-2.5 py-1 font-semibold rounded-md transition-colors whitespace-nowrap ${
                    stageFilter === tab.id
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg text-xs">
              <button
                type="button"
                onClick={() => setRateDisplayMode('perHa')}
                className={`px-2.5 py-1 font-semibold rounded-md transition-colors whitespace-nowrap ${
                  rateDisplayMode === 'perHa'
                    ? 'bg-white dark:bg-slate-900 text-emerald-700 dark:text-emerald-400 shadow-sm'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {loc === 'uk' ? 'кг/га' : 'kg/ha'}
              </button>
              <button
                type="button"
                onClick={() => setRateDisplayMode('total')}
                className={`px-2.5 py-1 font-semibold rounded-md transition-colors whitespace-nowrap ${
                  rateDisplayMode === 'total'
                    ? 'bg-white dark:bg-slate-900 text-emerald-700 dark:text-emerald-400 shadow-sm'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {loc === 'uk' ? 'На площу (кг)' : 'Total (kg)'}
              </button>
            </div>
          </div>
        </div>

        <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-xl">
          <table className="min-w-full text-xs sm:text-sm border-collapse">
            <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-800 text-xs">
              <tr>
                <th className="py-3 px-4 text-left font-semibold sticky left-0 bg-slate-50 dark:bg-slate-800 z-10 border-r border-slate-200 dark:border-slate-800 min-w-[220px]">
                  {loc === 'uk' ? 'Добриво / Етап' : 'Fertilizer / Stage'}
                </th>
                {fields.map((field) => {
                  const cropName = getCultureDisplayName(field.cultureKey, lang);
                  return (
                    <th
                      key={field.option.id}
                      className="py-2.5 px-3 text-right font-semibold border-l border-slate-200 dark:border-slate-800 min-w-[130px]"
                    >
                      <button
                        type="button"
                        onClick={() => onSelectField(field.option.id)}
                        className="text-right hover:text-emerald-700 dark:hover:text-emerald-300 transition-colors block w-full"
                      >
                        <div className="font-bold text-slate-900 dark:text-slate-100 truncate max-w-[160px] ml-auto">
                          {getFieldShortTitle(field)}
                        </div>
                        <div className="text-[10px] font-normal text-slate-500 dark:text-slate-400 truncate max-w-[160px] ml-auto">
                          {field.fieldName ? `${cropName} · ` : ''}
                          {field.area} га
                        </div>
                      </button>
                    </th>
                  );
                })}
                <th className="py-3 px-4 text-right font-semibold border-l-2 border-slate-300 dark:border-slate-700 bg-emerald-50/60 dark:bg-emerald-950/40 text-emerald-900 dark:text-emerald-200 whitespace-nowrap min-w-[130px]">
                  {loc === 'uk' ? 'Разом (всі поля)' : 'All Fields Total'}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800 tabular-nums">
              {fertilizerMatrix.length === 0 ? (
                <tr>
                  <td colSpan={fields.length + 2} className="py-8 text-center text-slate-500 dark:text-slate-400">
                    {loc === 'uk'
                      ? 'Для обраного етапу добрив у розрахунках немає.'
                      : 'No fertilizers found for the selected stage.'}
                  </td>
                </tr>
              ) : (
                fertilizerMatrix.map((row) => {
                  const avgRateAll = totalArea > 0 ? Math.round((row.totalKg / totalArea) * 10) / 10 : 0;
                  return (
                    <tr key={row.groupKey} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/70">
                      <td className="py-2.5 px-4 sticky left-0 bg-white dark:bg-slate-900 z-10 border-r border-slate-200 dark:border-slate-800">
                        <div className="font-semibold text-slate-900 dark:text-slate-100">{row.name}</div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                          {Array.from(row.stageLabels).join(' + ')}
                        </div>
                      </td>
                      {fields.map((field) => {
                        const cell = row.byField.get(field.option.id);
                        return (
                          <td
                            key={field.option.id}
                            className="py-2.5 px-3 text-right border-l border-slate-100 dark:border-slate-800/80 whitespace-nowrap"
                          >
                            {cell ? (
                              rateDisplayMode === 'perHa' ? (
                                <div>
                                  <div className="font-bold text-slate-900 dark:text-slate-100">
                                    {cell.rateKgPerHa.toLocaleString('uk-UA')} кг/га
                                  </div>
                                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                                    {cell.totalKg.toLocaleString('uk-UA')} кг
                                  </div>
                                </div>
                              ) : (
                                <div>
                                  <div className="font-bold text-slate-900 dark:text-slate-100">
                                    {cell.totalKg.toLocaleString('uk-UA')} кг
                                  </div>
                                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                                    {cell.rateKgPerHa.toLocaleString('uk-UA')} кг/га
                                  </div>
                                </div>
                              )
                            ) : (
                              <span className="text-slate-300 dark:text-slate-600">—</span>
                            )}
                          </td>
                        );
                      })}
                      <td className="py-2.5 px-4 text-right border-l-2 border-slate-300 dark:border-slate-700 bg-emerald-50/30 dark:bg-emerald-950/40 whitespace-nowrap">
                        <div className="font-bold text-emerald-900 dark:text-emerald-200">
                          {row.totalKg >= 1000
                            ? `${(row.totalKg / 1000).toFixed(2)} т`
                            : `${row.totalKg.toLocaleString('uk-UA')} кг`}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          {loc === 'uk' ? 'сер.' : 'avg'} {avgRateAll} кг/га
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
            {fertilizerMatrix.length > 0 && (
              <tfoot className="bg-slate-50 dark:bg-slate-800/60 border-t-2 border-slate-300 dark:border-slate-700 font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                <tr>
                  <td className="py-3 px-4 sticky left-0 bg-slate-50 dark:bg-slate-800 z-10 border-r border-slate-200 dark:border-slate-800">
                    {loc === 'uk' ? 'Разом по полю (фіз. вага)' : 'Field Total (Physical)'}
                  </td>
                  {fields.map((field) => {
                    const tot = fieldTotalsByFilter.get(field.option.id) || { rateKgPerHa: 0, totalKg: 0 };
                    return (
                      <td
                        key={field.option.id}
                        className="py-3 px-3 text-right border-l border-slate-200 dark:border-slate-800 whitespace-nowrap"
                      >
                        <div>{tot.rateKgPerHa.toLocaleString('uk-UA')} кг/га</div>
                        <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                          {tot.totalKg >= 1000
                            ? `${(tot.totalKg / 1000).toFixed(2)} т`
                            : `${tot.totalKg.toLocaleString('uk-UA')} кг`}
                        </div>
                      </td>
                    );
                  })}
                  <td className="py-3 px-4 text-right border-l-2 border-slate-300 dark:border-slate-700 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-900 dark:text-emerald-200 whitespace-nowrap">
                    <div>
                      {filteredGrandTotalKg >= 1000
                        ? `${(filteredGrandTotalKg / 1000).toFixed(2)} т`
                        : `${filteredGrandTotalKg.toLocaleString('uk-UA')} кг`}
                    </div>
                    <div className="text-[11px] font-semibold text-emerald-800 dark:text-emerald-300">
                      {totalArea > 0 ? Math.round(filteredGrandTotalKg / totalArea) : 0} кг/га
                    </div>
                  </td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </section>
    </main>
  );
};
