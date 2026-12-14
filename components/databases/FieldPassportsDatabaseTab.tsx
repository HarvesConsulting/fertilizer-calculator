import React, { useMemo, useState } from 'react';
import type {
  FieldCropRecord,
  SavedReport,
  SavedSoilAnalysis,
  SoilHistoryEntry,
} from '../../types';
import type { Language } from '../../i18n';
import {
  getCultureDisplayName,
  getEffectiveCultures,
} from '../../utils/cropReferenceStorage';
import {
  SOIL_TYPE_DEFINITIONS,
  getSoilTypeDefinition,
  isValidSoilTypeId,
} from '../../utils/soilMineralization';
import { SearchableCultureSelect } from '../SearchableCultureSelect';

export type SoilPassportDraft = Omit<SavedSoilAnalysis, 'id' | 'updatedAt'> & {
  analysisYear?: number;
};

interface FieldPassportsDatabaseTabProps {
  soilAnalyses: SavedSoilAnalysis[];
  reports: SavedReport[];
  onCreatePassport: (draft: SoilPassportDraft) => void;
  onUpdatePassport: (id: string, draft: SoilPassportDraft) => void;
  onDeletePassport: (id: string) => void;
  onImportFromReports: (drafts: SoilPassportDraft[]) => void;
  onUseInCalculator?: (passport: SavedSoilAnalysis) => void;
  lang: Language;
}

const CURRENT_YEAR = new Date().getFullYear();

const EMPTY_DRAFT: SoilPassportDraft = {
  fieldName: '',
  fieldArea: '',
  currentCulture: '',
  hybridName: '',
  sowingDate: '',
  soilType: 'sod_podzolic_drained_peat',
  organicMatter: '',
  analysisYear: CURRENT_YEAR,
  ph: '6.8',
  cec: '18',
  nitrogenAnalysis: '25',
  phosphorus: '60',
  potassium: '140',
  calcium: '2400',
  magnesium: '220',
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

function draftFromPassport(p: SavedSoilAnalysis): SoilPassportDraft {
  const latestYear =
    p.soilHistory && p.soilHistory.length > 0
      ? Math.max(...p.soilHistory.map((h) => h.year))
      : CURRENT_YEAR;
  return {
    fieldName: p.fieldName || '',
    fieldArea: p.fieldArea || '',
    currentCulture: p.currentCulture || '',
    hybridName: p.hybridName || '',
    sowingDate: p.sowingDate || '',
    soilType: p.soilType,
    organicMatter: p.organicMatter || '',
    weatherLocation: p.weatherLocation || '',
    weatherLat: p.weatherLat || '',
    weatherLon: p.weatherLon || '',
    analysisYear: latestYear,
    ph: p.ph || '',
    cec: p.cec || '',
    nitrogenAnalysis: p.nitrogenAnalysis || '',
    phosphorus: p.phosphorus || '',
    potassium: p.potassium || '',
    calcium: p.calcium || '',
    magnesium: p.magnesium || '',
    boron: p.boron || '',
    zinc: p.zinc || '',
    manganese: p.manganese || '',
    copper: p.copper || '',
    iron: p.iron || '',
    sulfur: p.sulfur || '',
    molybdenum: p.molybdenum || '',
    baseSatK: p.baseSatK || '',
    baseSatCa: p.baseSatCa || '',
    baseSatMg: p.baseSatMg || '',
    soilHistory: p.soilHistory,
    cropHistory: p.cropHistory,
  };
}

function getPhBadge(phStr: string, loc: 'uk' | 'en' | 'es') {
  const val = parseFloat(phStr);
  if (isNaN(val)) {
    return {
      label: 'pH —',
      cls: 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-800',
      category: 'unknown' as const,
    };
  }
  if (val <= 6.5) {
    return {
      label: loc === 'uk' ? `Кислий · pH ${val}` : loc === 'es' ? `Ácido · pH ${val}` : `Acidic · pH ${val}`,
      cls: 'bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800/70',
      category: 'acidic' as const,
    };
  }
  if (val <= 7.5) {
    return {
      label: loc === 'uk' ? `Оптимальний · pH ${val}` : loc === 'es' ? `Óptimo · pH ${val}` : `Optimal · pH ${val}`,
      cls: 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800/70',
      category: 'optimal' as const,
    };
  }
  return {
    label: loc === 'uk' ? `Лужний · pH ${val}` : loc === 'es' ? `Alcalino · pH ${val}` : `Alkaline · pH ${val}`,
    cls: 'bg-sky-50 dark:bg-sky-950/40 text-sky-800 dark:text-sky-300 border-sky-200 dark:border-sky-800/70',
    category: 'alkaline' as const,
  };
}

function formatDateShort(dateStr: string | undefined, loc: 'uk' | 'en' | 'es'): string {
  if (!dateStr) return '—';
  const d = new Date(dateStr);
  if (isNaN(d.getTime())) return dateStr.slice(0, 10);
  return d.toLocaleDateString(loc === 'uk' ? 'uk-UA' : loc === 'es' ? 'es-ES' : 'en-US', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
}

function resolveYearFromStr(dateStr?: string): number {
  if (dateStr) {
    const d = new Date(dateStr);
    if (!isNaN(d.getTime())) {
      const y = d.getFullYear();
      if (y >= 1990 && y <= 2100) return y;
    }
  }
  return CURRENT_YEAR;
}

type CoreSoilKey =
  | 'ph'
  | 'cec'
  | 'nitrogenAnalysis'
  | 'phosphorus'
  | 'potassium'
  | 'calcium'
  | 'magnesium';

const CORE_FIELDS: {
  key: CoreSoilKey;
  symbol: string;
  label: { uk: string; en: string; es: string };
  unit: { uk: string; en: string; es: string };
  step?: string;
  stroke: string;
}[] = [
  { key: 'ph', symbol: 'pH', label: { uk: 'Кислотність', en: 'Acidity', es: 'Acidez' }, unit: { uk: 'од.', en: 'pH', es: 'pH' }, step: 'any', stroke: '#059669' },
  { key: 'cec', symbol: 'ЄКО', label: { uk: 'Ємність катіон. обміну', en: 'CEC', es: 'CIC' }, unit: { uk: 'ммоль/100 г', en: 'meq/100g', es: 'meq/100g' }, step: 'any', stroke: '#0284c7' },
  { key: 'nitrogenAnalysis', symbol: 'N', label: { uk: 'Азот мінеральний', en: 'Mineral N', es: 'N mineral' }, unit: { uk: 'мг/кг', en: 'mg/kg', es: 'mg/kg' }, step: 'any', stroke: '#4f46e5' },
  { key: 'phosphorus', symbol: 'P₂O₅', label: { uk: 'Фосфор доступний', en: 'Phosphorus', es: 'Fósforo' }, unit: { uk: 'мг/кг', en: 'mg/kg', es: 'mg/kg' }, step: 'any', stroke: '#d97706' },
  { key: 'potassium', symbol: 'K₂O', label: { uk: 'Калій обмінний', en: 'Potassium', es: 'Potasio' }, unit: { uk: 'мг/кг', en: 'mg/kg', es: 'mg/kg' }, step: 'any', stroke: '#7c3aed' },
  { key: 'calcium', symbol: 'CaO', label: { uk: 'Кальцій обмінний', en: 'Calcium', es: 'Calcio' }, unit: { uk: 'мг/кг', en: 'mg/kg', es: 'mg/kg' }, step: 'any', stroke: '#0891b2' },
  { key: 'magnesium', symbol: 'MgO', label: { uk: 'Магній обмінний', en: 'Magnesium', es: 'Magnesio' }, unit: { uk: 'мг/кг', en: 'mg/kg', es: 'mg/kg' }, step: 'any', stroke: '#0d9488' },
];

type MicroKey = 'boron' | 'zinc' | 'manganese' | 'copper' | 'iron' | 'sulfur' | 'molybdenum';
const MICRO_FIELDS: {
  key: MicroKey;
  symbol: string;
  label: { uk: string; en: string; es: string };
}[] = [
  { key: 'boron', symbol: 'B', label: { uk: 'Бор', en: 'Boron', es: 'Boro' } },
  { key: 'zinc', symbol: 'Zn', label: { uk: 'Цинк', en: 'Zinc', es: 'Zinc' } },
  { key: 'manganese', symbol: 'Mn', label: { uk: 'Марганець', en: 'Manganese', es: 'Manganeso' } },
  { key: 'copper', symbol: 'Cu', label: { uk: 'Мідь', en: 'Copper', es: 'Cobre' } },
  { key: 'iron', symbol: 'Fe', label: { uk: 'Залізо', en: 'Iron', es: 'Hierro' } },
  { key: 'sulfur', symbol: 'S', label: { uk: 'Сірка', en: 'Sulfur', es: 'Azufre' } },
  { key: 'molybdenum', symbol: 'Mo', label: { uk: 'Молібден', en: 'Molybdenum', es: 'Molibdeno' } },
];

type BaseSatKey = 'baseSatK' | 'baseSatCa' | 'baseSatMg';
const BASE_SAT_FIELDS: {
  key: BaseSatKey;
  label: { uk: string; en: string; es: string };
}[] = [
  { key: 'baseSatK', label: { uk: 'Насичення K (%)', en: 'Base Sat. K (%)', es: 'Sat. K (%)' } },
  { key: 'baseSatCa', label: { uk: 'Насичення Ca (%)', en: 'Base Sat. Ca (%)', es: 'Sat. Ca (%)' } },
  { key: 'baseSatMg', label: { uk: 'Насичення Mg (%)', en: 'Base Sat. Mg (%)', es: 'Sat. Mg (%)' } },
];

interface SoilTrendChartProps {
  entries: SoilHistoryEntry[];
  metricKey: CoreSoilKey;
  loc: 'uk' | 'en' | 'es';
}

const SoilTrendChart: React.FC<SoilTrendChartProps> = ({ entries, metricKey, loc }) => {
  const metric = CORE_FIELDS.find((f) => f.key === metricKey) || CORE_FIELDS[0];
  const points = entries
    .map((e) => ({ year: e.year, val: parseFloat(e[metricKey]) }))
    .filter((p) => Number.isFinite(p.val))
    .sort((a, b) => a.year - b.year);

  if (points.length < 2) {
    return (
      <div className="rounded-xl border border-dashed border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/45 px-4 py-4 text-xs text-slate-500 dark:text-slate-400">
        {loc === 'uk'
          ? 'Додайте щонайменше 2 роки аналізів ґрунту, щоб побачити графік динаміки родючості.'
          : 'Add at least 2 years of soil analyses to visualize fertility dynamics.'}
      </div>
    );
  }

  const W = 540;
  const H = 128;
  const padX = 36;
  const padTop = 24;
  const padBottom = 26;
  const innerW = W - padX * 2;
  const innerH = H - padTop - padBottom;

  const vals = points.map((p) => p.val);
  const minVal = Math.min(...vals);
  const maxVal = Math.max(...vals);
  const span = maxVal - minVal || Math.max(1, Math.abs(maxVal) * 0.15);
  const yMin = minVal - span * 0.15;
  const yMax = maxVal + span * 0.15;

  const coords = points.map((p, idx) => {
    const x = padX + (points.length === 1 ? innerW / 2 : (idx / (points.length - 1)) * innerW);
    const y = padTop + innerH - ((p.val - yMin) / Math.max(0.0001, yMax - yMin)) * innerH;
    return { ...p, x, y };
  });

  const polylinePts = coords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(' ');
  const areaPts = `${coords[0].x.toFixed(1)},${(H - padBottom).toFixed(1)} ${polylinePts} ${coords[coords.length - 1].x.toFixed(1)},${(H - padBottom).toFixed(1)}`;

  const first = points[0];
  const last = points[points.length - 1];
  const delta = Math.round((last.val - first.val) * 10) / 10;
  const deltaStr = delta > 0 ? `+${delta}` : `${delta}`;

  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5 text-xs tabular-nums">
        <span className="font-bold text-slate-800 dark:text-slate-100">
          {metric.symbol} · {metric.label[loc]}{' '}
          <span className="font-normal text-slate-400">({metric.unit[loc]})</span>
        </span>
        <span
          className={`inline-flex items-center px-2 py-0.5 rounded-md border text-[11px] font-bold ${
            delta > 0
              ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800/70 text-emerald-700 dark:text-emerald-400'
              : delta < 0
                ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800/70 text-amber-800 dark:text-amber-300'
                : 'bg-slate-50 dark:bg-slate-800/60 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300'
          }`}
        >
          {first.year} → {last.year}: {deltaStr} {metric.unit[loc]}
        </span>
      </div>

      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="w-full h-32 overflow-visible"
        role="img"
        aria-label={`${metric.symbol} trend`}
      >
        <line
          x1={padX}
          y1={H - padBottom}
          x2={W - padX}
          y2={H - padBottom}
          className="stroke-slate-200 dark:stroke-slate-700"
          strokeWidth="1"
        />
        <polygon points={areaPts} fill={metric.stroke} fillOpacity="0.12" />
        <polyline
          fill="none"
          stroke={metric.stroke}
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
          points={polylinePts}
        />
        {coords.map((c) => (
          <g key={c.year}>
            <circle cx={c.x} cy={c.y} r="4.5" className="fill-white dark:fill-slate-900" stroke={metric.stroke} strokeWidth="2.5" />
            <text
              x={c.x}
              y={c.y - 10}
              textAnchor="middle"
              className="fill-slate-800 dark:fill-slate-100 text-[11px] font-bold"
            >
              {c.val}
            </text>
            <text
              x={c.x}
              y={H - 8}
              textAnchor="middle"
              className="fill-slate-500 dark:fill-slate-400 text-[11px] font-semibold"
            >
              {c.year}
            </text>
          </g>
        ))}
      </svg>
    </div>
  );
};

interface PassportEditorFormProps {
  draft: SoilPassportDraft;
  onChange: (next: SoilPassportDraft) => void;
  onSubmit: (e: React.FormEvent) => void;
  onCancel: () => void;
  submitLabel: string;
  title: string;
  errorText: string | null;
  loc: 'uk' | 'en' | 'es';
  lang: Language;
  cropOptions: { id: string; label: string }[];
}

const PassportEditorForm: React.FC<PassportEditorFormProps> = ({
  draft,
  onChange,
  onSubmit,
  onCancel,
  submitLabel,
  title,
  errorText,
  loc,
  cropOptions,
}) => {
  const hasAnyOptional =
    MICRO_FIELDS.some((f) => Boolean(draft[f.key])) ||
    BASE_SAT_FIELDS.some((f) => Boolean(draft[f.key]));
  const [showOptional, setShowOptional] = useState(hasAnyOptional);

  const setStrField = (key: keyof SoilPassportDraft, value: string) => {
    onChange({ ...draft, [key]: value });
  };

  const hasCustomCulture =
    Boolean(draft.currentCulture?.trim()) &&
    !cropOptions.some((c) => c.id === draft.currentCulture);

  return (
    <form
      onSubmit={onSubmit}
      className="rounded-2xl border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50/30 dark:bg-emerald-950/40 p-5 space-y-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-emerald-200/70 dark:border-emerald-800/70">
        <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100">{title}</h4>
        <button
          type="button"
          onClick={onCancel}
          className="text-xs font-semibold text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-100 cursor-pointer"
        >
          {loc === 'uk' ? 'Скасувати' : loc === 'es' ? 'Cancelar' : 'Cancel'}
        </button>
      </div>

      {errorText && (
        <div className="rounded-xl border border-rose-200 dark:border-rose-800/70 bg-rose-50 dark:bg-rose-950/40 px-3.5 py-2 text-xs font-semibold text-rose-700 dark:text-rose-400">
          {errorText}
        </div>
      )}

      {/* Field Identity & Crop Metadata */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
        <div>
          <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
            {loc === 'uk' ? 'Назва / номер поля' : loc === 'es' ? 'Nombre de parcela' : 'Field name / number'} *
          </label>
          <input
            type="text"
            value={draft.fieldName}
            onChange={(e) => setStrField('fieldName', e.target.value)}
            maxLength={120}
            placeholder={loc === 'uk' ? 'Наприклад: Поле №3 (Південне)' : 'e.g., Field #3 (South)'}
            className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm font-medium text-slate-900 dark:text-slate-100 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
          />
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
            {loc === 'uk' ? 'Площа поля (га)' : loc === 'es' ? 'Superficie (ha)' : 'Field area (ha)'}
          </label>
          <input
            type="number"
            step="any"
            min="0"
            value={draft.fieldArea ?? ''}
            onChange={(e) => setStrField('fieldArea', e.target.value)}
            placeholder="10"
            className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm font-medium text-slate-900 dark:text-slate-100 tabular-nums focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
          />
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
            {loc === 'uk' ? 'Рік аналізу ґрунту' : loc === 'es' ? 'Año del análisis' : 'Soil analysis year'}
          </label>
          <input
            type="number"
            min={1990}
            max={2100}
            value={draft.analysisYear ?? CURRENT_YEAR}
            onChange={(e) => {
              const yr = parseInt(e.target.value, 10);
              onChange({
                ...draft,
                analysisYear: Number.isFinite(yr) ? yr : CURRENT_YEAR,
              });
            }}
            className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm font-semibold text-slate-900 dark:text-slate-100 tabular-nums focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
          />
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
            {loc === 'uk' ? 'Культура (поточний сезон)' : loc === 'es' ? 'Cultivo actual' : 'Crop (current season)'}
          </label>
          <SearchableCultureSelect
            variant="compact"
            value={draft.currentCulture ?? ''}
            onChange={(val) => setStrField('currentCulture', val)}
            options={[
              ...(hasCustomCulture && draft.currentCulture
                ? [{ value: draft.currentCulture, label: draft.currentCulture }]
                : []),
              ...cropOptions.map((c) => ({ value: c.id, label: c.label })),
            ]}
            placeholder={
              loc === 'uk'
                ? 'Пошук або вибір культури...'
                : loc === 'es'
                  ? 'Buscar o elegir cultivo...'
                  : 'Type or select crop...'
            }
            emptyOptionLabel={
              loc === 'uk' ? '— Не вказано —' : loc === 'es' ? '— Sin especificar —' : '— Not specified —'
            }
            noResultsLabel={
              loc === 'uk'
                ? 'Культуру не знайдено'
                : loc === 'es'
                  ? 'No se encontraron cultivos'
                  : 'No matching crops found'
            }
          />
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
            {loc === 'uk' ? 'Гібрид / сорт' : loc === 'es' ? 'Híbrido / variedad' : 'Hybrid / variety'}
          </label>
          <input
            type="text"
            value={draft.hybridName ?? ''}
            onChange={(e) => setStrField('hybridName', e.target.value)}
            maxLength={120}
            placeholder={loc === 'uk' ? 'Наприклад: Агресор F1, Бобкат F1' : 'e.g., Hybrid F1'}
            className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm font-medium text-slate-900 dark:text-slate-100 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
          />
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
            {loc === 'uk' ? 'Дата висадки / посіву' : loc === 'es' ? 'Fecha de plantación' : 'Planting / sowing date'}
          </label>
          <input
            type="date"
            value={draft.sowingDate ?? ''}
            onChange={(e) => setStrField('sowingDate', e.target.value)}
            className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm font-medium text-slate-900 dark:text-slate-100 tabular-nums focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
          />
        </div>

        <div className="sm:col-span-2">
          <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
            {loc === 'uk' ? 'Тип ґрунту' : loc === 'es' ? 'Tipo de suelo' : 'Soil type'}
          </label>
          <select
            value={draft.soilType ?? ''}
            onChange={(e) =>
              onChange({
                ...draft,
                soilType: isValidSoilTypeId(e.target.value) ? e.target.value : undefined,
              })
            }
            className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm font-medium text-slate-900 dark:text-slate-100 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
          >
            <option value="">
              {loc === 'uk' ? '— Не вказано —' : loc === 'es' ? '— Sin especificar —' : '— Not specified —'}
            </option>
            {SOIL_TYPE_DEFINITIONS.map((st) => (
              <option key={st.id} value={st.id}>
                {st.label[loc]} (K_soil {st.kSoil.toFixed(2)})
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
            {loc === 'uk' ? 'Органічна речовина SOM (%)' : loc === 'es' ? 'Materia orgánica (%)' : 'Organic matter SOM (%)'}
          </label>
          <input
            type="number"
            step="any"
            min="0"
            max="100"
            value={draft.organicMatter ?? ''}
            onChange={(e) => setStrField('organicMatter', e.target.value)}
            placeholder="6.0"
            className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm font-medium text-slate-900 dark:text-slate-100 tabular-nums focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
          />
        </div>
      </div>

      {/* Core soil metrics */}
      <div>
        <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-2.5">
          {loc === 'uk'
            ? 'Основні показники аналізу ґрунту'
            : loc === 'es'
              ? 'Indicadores principales del suelo'
              : 'Core Soil Analysis Metrics'}
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3">
          {CORE_FIELDS.map((field) => (
            <div key={field.key} className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-2.5">
              <label className="block text-[11px] font-bold text-slate-800 dark:text-slate-100">
                {field.symbol}
                <span className="block text-[10px] font-normal text-slate-400 truncate">
                  {field.unit[loc]}
                </span>
              </label>
              <input
                type="number"
                step={field.step || 'any'}
                min="0"
                value={draft[field.key] ?? ''}
                onChange={(e) => setStrField(field.key, e.target.value)}
                className="mt-1.5 w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/45 px-2.5 py-1.5 text-sm font-semibold text-slate-900 dark:text-slate-100 tabular-nums focus:bg-white dark:focus:bg-slate-900 focus:border-emerald-500 focus:outline-none"
              />
            </div>
          ))}
        </div>
      </div>

      {/* Optional micronutrients & base saturation */}
      <div>
        <button
          type="button"
          onClick={() => setShowOptional((prev) => !prev)}
          className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:text-emerald-800 dark:hover:text-emerald-300 transition-colors cursor-pointer"
        >
          {showOptional
            ? loc === 'uk'
              ? 'Сховати мікроелементи та насичення основами ▲'
              : 'Hide micronutrients & base saturation ▲'
            : loc === 'uk'
              ? 'Мікроелементи (B, Zn, Mn, Cu, Fe, S, Mo) та насичення основами ▼'
              : 'Micronutrients (B, Zn, Mn, Cu, Fe, S, Mo) & base saturation ▼'}
        </button>

        {showOptional && (
          <div className="mt-3 space-y-4">
            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5">
              {MICRO_FIELDS.map((field) => (
                <div key={field.key} className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-2.5">
                  <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-200">
                    {field.symbol}{' '}
                    <span className="font-normal text-slate-400">{field.label[loc]}</span>
                  </label>
                  <input
                    type="number"
                    step="any"
                    min="0"
                    placeholder="мг/кг"
                    value={draft[field.key] ?? ''}
                    onChange={(e) => setStrField(field.key, e.target.value)}
                    className="mt-1.5 w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/45 px-2 py-1 text-xs font-semibold text-slate-900 dark:text-slate-100 tabular-nums focus:bg-white dark:focus:bg-slate-900 focus:border-emerald-500 focus:outline-none"
                  />
                </div>
              ))}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              {BASE_SAT_FIELDS.map((field) => (
                <div key={field.key} className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-2.5">
                  <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                    {field.label[loc]}
                  </label>
                  <input
                    type="number"
                    step="any"
                    min="0"
                    max="100"
                    placeholder="%"
                    value={draft[field.key] ?? ''}
                    onChange={(e) => setStrField(field.key, e.target.value)}
                    className="mt-1.5 w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/45 px-2.5 py-1 text-xs font-semibold text-slate-900 dark:text-slate-100 tabular-nums focus:bg-white dark:focus:bg-slate-900 focus:border-emerald-500 focus:outline-none"
                  />
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-emerald-200/70 dark:border-emerald-800/70">
        <button
          type="button"
          onClick={onCancel}
          className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800/70 text-xs font-semibold text-slate-700 dark:text-slate-200 transition-colors cursor-pointer"
        >
          {loc === 'uk' ? 'Скасувати' : loc === 'es' ? 'Cancelar' : 'Cancel'}
        </button>
        <button
          type="submit"
          className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-xs font-semibold text-white shadow-xs transition-colors cursor-pointer"
        >
          {submitLabel}
        </button>
      </div>
    </form>
  );
};

export const FieldPassportsDatabaseTab: React.FC<FieldPassportsDatabaseTabProps> = ({
  soilAnalyses,
  reports,
  onCreatePassport,
  onUpdatePassport,
  onDeletePassport,
  onImportFromReports,
  onUseInCalculator,
  lang,
}) => {
  const loc: 'uk' | 'en' | 'es' = lang === 'uk' ? 'uk' : lang === 'es' ? 'es' : 'en';
  const [search, setSearch] = useState('');
  const [phFilter, setPhFilter] = useState<'all' | 'acidic' | 'optimal' | 'alkaline'>('all');
  const [isCreating, setIsCreating] = useState(false);
  const [createDraft, setCreateDraft] = useState<SoilPassportDraft>(EMPTY_DRAFT);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState<SoilPassportDraft>(EMPTY_DRAFT);
  const [formError, setFormError] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Per-card expanded details & chart metric state
  const [expandedCards, setExpandedCards] = useState<Record<string, boolean>>({});
  const [selectedChartMetric, setSelectedChartMetric] = useState<Record<string, CoreSoilKey>>({});

  // Inline "+ Add soil analysis for year" form state per passport id
  const [addingSoilYearForId, setAddingSoilYearForId] = useState<string | null>(null);
  const [soilYearForm, setSoilYearForm] = useState({
    year: String(CURRENT_YEAR - 1),
    ph: '',
    cec: '',
    nitrogenAnalysis: '',
    phosphorus: '',
    potassium: '',
    calcium: '',
    magnesium: '',
  });

  // Inline "+ Add crop rotation entry" form state per passport id
  const [addingCropForId, setAddingCropForId] = useState<string | null>(null);
  const [cropForm, setCropForm] = useState({
    year: String(CURRENT_YEAR),
    culture: '',
    hybridName: '',
    fieldArea: '',
    sowingDate: '',
  });

  const cropOptions = useMemo(() => {
    return getEffectiveCultures().map((c) => ({
      id: c.key,
      label: getCultureDisplayName(c.key, lang),
    }));
  }, [lang]);

  // Map fieldName (lowercase) -> report count & latest metadata for rich context
  const fieldReportsMeta = useMemo(() => {
    const map = new Map<
      string,
      { count: number; area?: string; lastCulture?: string; hybrid?: string; sowingDate?: string }
    >();
    reports.forEach((rep) => {
      const key = (rep.formData?.fieldName || '').trim().toLowerCase();
      if (!key) return;
      const existing = map.get(key);
      if (!existing) {
        map.set(key, {
          count: 1,
          area: rep.formData?.fieldArea,
          lastCulture: rep.formData?.culture,
          hybrid: rep.formData?.hybridName,
          sowingDate: rep.formData?.sowingDate,
        });
      } else {
        existing.count += 1;
      }
    });
    return map;
  }, [reports]);

  // Saved reports whose fieldName is not yet in soilAnalyses (one-click import including crops, hybrids, dates & areas)
  const importableReportDrafts = useMemo<SoilPassportDraft[]>(() => {
    const existingNames = new Set(
      soilAnalyses.map((s) => s.fieldName.trim().toLowerCase())
    );
    const grouped = new Map<string, SavedReport[]>();
    reports.forEach((rep) => {
      const trimmed = (rep.formData?.fieldName || '').trim();
      const key = trimmed.toLowerCase();
      if (!trimmed || existingNames.has(key)) return;
      const list = grouped.get(key) || [];
      list.push(rep);
      grouped.set(key, list);
    });

    const drafts: SoilPassportDraft[] = [];
    grouped.forEach((fieldReports) => {
      const latest = fieldReports[0];
      const fd = latest.formData;
      const trimmed = (fd?.fieldName || '').trim();

      const cropHistory: FieldCropRecord[] = [];
      const soilHistory: SoilHistoryEntry[] = [];

      fieldReports.forEach((r, idx) => {
        const rfd = r.formData;
        const yr = resolveYearFromStr(rfd.sowingDate || r.timestamp);
        if (rfd.culture?.trim()) {
          const existsCrop = cropHistory.some(
            (c) =>
              c.year === yr &&
              c.culture.toLowerCase() === rfd.culture.trim().toLowerCase() &&
              (c.sowingDate || '') === (rfd.sowingDate || '')
          );
          if (!existsCrop) {
            cropHistory.push({
              id: `ch-imp-${yr}-${idx}`,
              year: yr,
              culture: rfd.culture.trim(),
              hybridName: rfd.hybridName?.trim() || undefined,
              fieldArea: rfd.fieldArea?.trim() || undefined,
              sowingDate: rfd.sowingDate?.trim() || undefined,
              plannedYield: rfd.plannedYield?.trim() || undefined,
              recordedAt: r.timestamp || new Date().toISOString(),
            });
          }
        }
        if (!soilHistory.some((h) => h.year === yr)) {
          soilHistory.push({
            id: `sh-imp-${yr}-${idx}`,
            year: yr,
            recordedAt: r.timestamp || new Date().toISOString(),
            ph: rfd.ph || '',
            cec: rfd.cec || '',
            nitrogenAnalysis: rfd.nitrogenAnalysis || '',
            phosphorus: rfd.phosphorus || '',
            potassium: rfd.potassium || '',
            calcium: rfd.calcium || '',
            magnesium: rfd.magnesium || '',
          });
        }
      });

      drafts.push({
        fieldName: trimmed,
        fieldArea: fd.fieldArea || '',
        currentCulture: fd.culture || '',
        hybridName: fd.hybridName || '',
        sowingDate: fd.sowingDate || '',
        nitrogenAnalysis: fd.nitrogenAnalysis || '',
        phosphorus: fd.phosphorus || '',
        potassium: fd.potassium || '',
        calcium: fd.calcium || '',
        magnesium: fd.magnesium || '',
        ph: fd.ph || '',
        cec: fd.cec || '',
        boron: fd.boron || '',
        zinc: fd.zinc || '',
        manganese: fd.manganese || '',
        copper: fd.copper || '',
        iron: fd.iron || '',
        sulfur: fd.sulfur || '',
        molybdenum: fd.molybdenum || '',
        baseSatK: fd.baseSatK || '',
        baseSatCa: fd.baseSatCa || '',
        baseSatMg: fd.baseSatMg || '',
        soilHistory: soilHistory.sort((a, b) => a.year - b.year),
        cropHistory: cropHistory.sort((a, b) => b.year - a.year),
      });
    });

    return drafts;
  }, [reports, soilAnalyses]);

  const stats = useMemo(() => {
    let acidic = 0;
    let optimal = 0;
    let phSum = 0;
    let phCount = 0;
    let totalArea = 0;
    soilAnalyses.forEach((item) => {
      const v = parseFloat(item.ph);
      if (!isNaN(v)) {
        phSum += v;
        phCount += 1;
        if (v <= 6.5) acidic += 1;
        else if (v <= 7.5) optimal += 1;
      }
      const area = parseFloat(item.fieldArea || '');
      if (!isNaN(area) && area > 0) totalArea += area;
    });
    return {
      total: soilAnalyses.length,
      acidic,
      optimal,
      avgPh: phCount > 0 ? (phSum / phCount).toFixed(1) : '—',
      totalArea: Math.round(totalArea * 10) / 10,
    };
  }, [soilAnalyses]);

  const filteredPassports = useMemo(() => {
    const q = search.trim().toLowerCase();
    return soilAnalyses.filter((item) => {
      if (q) {
        const cropLabel = item.currentCulture
          ? getCultureDisplayName(item.currentCulture, lang).toLowerCase()
          : '';
        const matches =
          item.fieldName.toLowerCase().includes(q) ||
          (item.hybridName || '').toLowerCase().includes(q) ||
          cropLabel.includes(q);
        if (!matches) return false;
      }
      if (phFilter !== 'all') {
        const badge = getPhBadge(item.ph, loc);
        if (badge.category !== phFilter) return false;
      }
      return true;
    });
  }, [soilAnalyses, search, phFilter, loc, lang]);

  const validateDraft = (draft: SoilPassportDraft): string | null => {
    if (!draft.fieldName.trim()) {
      return loc === 'uk'
        ? 'Вкажіть назву або номер поля.'
        : loc === 'es'
          ? 'Indique el nombre de la parcela.'
          : 'Please enter a field name or number.';
    }
    const phVal = parseFloat(draft.ph);
    if (draft.ph.trim() && (isNaN(phVal) || phVal < 3 || phVal > 11)) {
      return loc === 'uk'
        ? 'Показник pH має бути в межах 3.0 – 11.0.'
        : 'pH must be between 3.0 and 11.0.';
    }
    return null;
  };

  const handleOpenCreate = () => {
    setEditingId(null);
    setFormError(null);
    setCreateDraft(EMPTY_DRAFT);
    setIsCreating(true);
  };

  const handleCreateSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const err = validateDraft(createDraft);
    if (err) {
      setFormError(err);
      return;
    }
    onCreatePassport(createDraft);
    setIsCreating(false);
    setFormError(null);
    setCreateDraft(EMPTY_DRAFT);
  };

  const handleStartEdit = (passport: SavedSoilAnalysis) => {
    setIsCreating(false);
    setFormError(null);
    setConfirmDeleteId(null);
    setEditingId(passport.id);
    setEditDraft(draftFromPassport(passport));
  };

  const handleEditSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingId) return;
    const err = validateDraft(editDraft);
    if (err) {
      setFormError(err);
      return;
    }
    // Let farmProfiles merge the edited year & crop cleanly into soilHistory/cropHistory
    const { soilHistory: _sh, cropHistory: _ch, ...rest } = editDraft;
    onUpdatePassport(editingId, rest);
    setEditingId(null);
    setFormError(null);
  };

  const openAddSoilYearForm = (passport: SavedSoilAnalysis) => {
    const existingYears = (passport.soilHistory || []).map((h) => h.year);
    const suggestedYear =
      existingYears.length > 0 ? Math.min(...existingYears) - 1 : CURRENT_YEAR - 1;
    setAddingSoilYearForId(passport.id);
    setSoilYearForm({
      year: String(suggestedYear),
      ph: passport.ph || '6.8',
      cec: passport.cec || '18',
      nitrogenAnalysis: passport.nitrogenAnalysis || '25',
      phosphorus: passport.phosphorus || '55',
      potassium: passport.potassium || '130',
      calcium: passport.calcium || '2300',
      magnesium: passport.magnesium || '210',
    });
  };

  const handleSaveSoilYear = (e: React.FormEvent, passport: SavedSoilAnalysis) => {
    e.preventDefault();
    const yr = parseInt(soilYearForm.year, 10);
    if (!Number.isFinite(yr) || yr < 1990 || yr > 2100) return;

    const baseHistory: SoilHistoryEntry[] =
      passport.soilHistory && passport.soilHistory.length > 0
        ? [...passport.soilHistory]
        : [
            {
              id: `sh-base-${resolveYearFromStr(passport.updatedAt)}`,
              year: resolveYearFromStr(passport.updatedAt),
              recordedAt: passport.updatedAt,
              ph: passport.ph,
              cec: passport.cec,
              nitrogenAnalysis: passport.nitrogenAnalysis,
              phosphorus: passport.phosphorus,
              potassium: passport.potassium,
              calcium: passport.calcium,
              magnesium: passport.magnesium,
            },
          ];

    const newEntry: SoilHistoryEntry = {
      id: `sh-${yr}-${Date.now().toString(36).slice(-4)}`,
      year: yr,
      recordedAt: new Date().toISOString(),
      ph: soilYearForm.ph.trim(),
      cec: soilYearForm.cec.trim(),
      nitrogenAnalysis: soilYearForm.nitrogenAnalysis.trim(),
      phosphorus: soilYearForm.phosphorus.trim(),
      potassium: soilYearForm.potassium.trim(),
      calcium: soilYearForm.calcium.trim(),
      magnesium: soilYearForm.magnesium.trim(),
    };

    const idx = baseHistory.findIndex((h) => h.year === yr);
    if (idx !== -1) baseHistory[idx] = { ...newEntry, id: baseHistory[idx].id };
    else baseHistory.push(newEntry);

    const sorted = baseHistory.sort((a, b) => a.year - b.year).slice(-30);
    const latest = sorted[sorted.length - 1];

    onUpdatePassport(passport.id, {
      ...draftFromPassport(passport),
      ph: latest.ph,
      cec: latest.cec,
      nitrogenAnalysis: latest.nitrogenAnalysis,
      phosphorus: latest.phosphorus,
      potassium: latest.potassium,
      calcium: latest.calcium,
      magnesium: latest.magnesium,
      soilHistory: sorted,
    });
    setAddingSoilYearForId(null);
  };

  const handleDeleteSoilYear = (passport: SavedSoilAnalysis, entryId: string) => {
    const remaining = (passport.soilHistory || []).filter((h) => h.id !== entryId);
    if (remaining.length === 0) return;
    const latest = remaining[remaining.length - 1];
    onUpdatePassport(passport.id, {
      ...draftFromPassport(passport),
      ph: latest.ph,
      cec: latest.cec,
      nitrogenAnalysis: latest.nitrogenAnalysis,
      phosphorus: latest.phosphorus,
      potassium: latest.potassium,
      calcium: latest.calcium,
      magnesium: latest.magnesium,
      soilHistory: remaining,
    });
  };

  const openAddCropForm = (passport: SavedSoilAnalysis) => {
    setAddingCropForId(passport.id);
    setCropForm({
      year: String(CURRENT_YEAR),
      culture: passport.currentCulture || '',
      hybridName: '',
      fieldArea: passport.fieldArea || '',
      sowingDate: '',
    });
  };

  const handleSaveCropEntry = (e: React.FormEvent, passport: SavedSoilAnalysis) => {
    e.preventDefault();
    const yr = parseInt(cropForm.year, 10);
    const culture = cropForm.culture.trim();
    if (!culture || !Number.isFinite(yr) || yr < 1990 || yr > 2100) return;

    const existing = Array.isArray(passport.cropHistory) ? [...passport.cropHistory] : [];
    const newRec: FieldCropRecord = {
      id: `ch-${yr}-${Date.now().toString(36).slice(-4)}`,
      year: yr,
      culture,
      hybridName: cropForm.hybridName.trim() || undefined,
      fieldArea: cropForm.fieldArea.trim() || undefined,
      sowingDate: cropForm.sowingDate.trim() || undefined,
      recordedAt: new Date().toISOString(),
    };
    const nextCrops = [newRec, ...existing]
      .sort(
        (a, b) =>
          b.year - a.year || String(b.sowingDate || '').localeCompare(String(a.sowingDate || ''))
      )
      .slice(0, 50);

    const latest = nextCrops[0];
    onUpdatePassport(passport.id, {
      ...draftFromPassport(passport),
      currentCulture: latest.culture,
      hybridName: latest.hybridName || passport.hybridName || '',
      fieldArea: latest.fieldArea || passport.fieldArea || '',
      sowingDate: latest.sowingDate || passport.sowingDate || '',
      cropHistory: nextCrops,
    });
    setAddingCropForId(null);
  };

  const handleDeleteCropEntry = (passport: SavedSoilAnalysis, cropId: string) => {
    const remaining = (passport.cropHistory || []).filter((c) => c.id !== cropId);
    const latest = remaining[0];
    onUpdatePassport(passport.id, {
      ...draftFromPassport(passport),
      currentCulture: latest ? latest.culture : '',
      hybridName: latest ? latest.hybridName || '' : '',
      sowingDate: latest ? latest.sowingDate || '' : '',
      cropHistory: remaining,
    });
  };

  return (
    <div className="space-y-6">
      {/* Top KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 tabular-nums">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/45 p-4">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            {loc === 'uk' ? 'Паспортів полів' : loc === 'es' ? 'Parcelas' : 'Field Passports'}
          </div>
          <div className="flex items-baseline gap-2 mt-1">
            <span className="text-2xl font-extrabold text-slate-900 dark:text-slate-100">{stats.total}</span>
            {stats.totalArea > 0 && (
              <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                · {stats.totalArea} {loc === 'uk' ? 'га' : 'ha'}
              </span>
            )}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/45 p-4">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            {loc === 'uk' ? 'Середній pH' : loc === 'es' ? 'pH promedio' : 'Average pH'}
          </div>
          <div className="text-2xl font-extrabold text-slate-900 dark:text-slate-100 mt-1">{stats.avgPh}</div>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/45 p-4">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            {loc === 'uk' ? 'Оптимальний pH' : loc === 'es' ? 'pH óptimo' : 'Optimal pH'}
          </div>
          <div className="text-2xl font-extrabold text-emerald-700 dark:text-emerald-400 mt-1">{stats.optimal}</div>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/45 p-4">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            {loc === 'uk' ? 'Потребують вапнування' : loc === 'es' ? 'Requieren cal' : 'Acidic (pH ≤ 6.5)'}
          </div>
          <div className="text-2xl font-extrabold text-amber-700 dark:text-amber-400 mt-1">{stats.acidic}</div>
        </div>
      </div>

      {/* Import Banner when saved reports contain fields not yet in Passports */}
      {importableReportDrafts.length > 0 && (
        <div className="rounded-xl border border-sky-200 dark:border-sky-800/70 bg-sky-50/70 dark:bg-sky-950/40 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs text-sky-900 dark:text-sky-200">
            <strong className="font-bold">
              {loc === 'uk'
                ? `Знайдено ${importableReportDrafts.length} полів у збережених звітах`
                : `Found ${importableReportDrafts.length} field(s) in saved reports`}
            </strong>{' '}
            <span className="text-sky-700 dark:text-sky-400">
              {loc === 'uk'
                ? '— можна імпортувати аналізи ґрунту, культури, гібриди, площі та дати висадки в один клік.'
                : '— import soil analyses, crops, hybrids, areas, and planting dates in one click.'}
            </span>
          </div>
          <button
            type="button"
            onClick={() => onImportFromReports(importableReportDrafts)}
            className="px-3.5 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-700 text-xs font-semibold text-white transition-colors whitespace-nowrap cursor-pointer"
          >
            {loc === 'uk'
              ? `Імпортувати (${importableReportDrafts.length})`
              : `Import (${importableReportDrafts.length})`}
          </button>
        </div>
      )}

      {/* Search, Filter & Add Toolbar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 flex-1">
          <div className="relative flex-1 min-w-[200px] max-w-sm">
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={
                loc === 'uk'
                  ? 'Пошук за полем, культурою або гібридом...'
                  : loc === 'es'
                    ? 'Buscar por parcela, cultivo o híbrido...'
                    : 'Search by field, crop, or hybrid...'
              }
              className="w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/45 pl-9 pr-3 py-2 text-xs font-medium text-slate-900 dark:text-slate-100 focus:bg-white dark:focus:bg-slate-900 focus:border-emerald-500 focus:outline-none"
            />
            <svg
              xmlns="http://www.w3.org/2000/svg"
              className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
              strokeWidth={2}
            >
              <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
            </svg>
          </div>

          <div className="inline-flex items-center p-1 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-semibold">
            {(
              [
                { id: 'all', label: loc === 'uk' ? 'Усі' : 'All' },
                { id: 'acidic', label: loc === 'uk' ? 'Кислі' : 'Acidic' },
                { id: 'optimal', label: loc === 'uk' ? 'Оптимальні' : 'Optimal' },
                { id: 'alkaline', label: loc === 'uk' ? 'Лужні' : 'Alkaline' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setPhFilter(opt.id)}
                className={`px-2.5 py-1 rounded-lg transition-colors cursor-pointer ${
                  phFilter === opt.id
                    ? 'bg-white dark:bg-slate-900 text-emerald-700 dark:text-emerald-400 shadow-xs'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <button
          type="button"
          onClick={handleOpenCreate}
          className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-xs font-semibold text-white shadow-xs transition-colors whitespace-nowrap cursor-pointer"
        >
          <span>+</span>
          <span>
            {loc === 'uk'
              ? 'Додати паспорт поля'
              : loc === 'es'
                ? 'Añadir parcela'
                : 'Add Field Passport'}
          </span>
        </button>
      </div>

      {/* Create New Field Passport Form */}
      {isCreating && (
        <PassportEditorForm
          draft={createDraft}
          onChange={setCreateDraft}
          onSubmit={handleCreateSubmit}
          onCancel={() => {
            setIsCreating(false);
            setFormError(null);
          }}
          title={loc === 'uk' ? 'Новий паспорт поля (ґрунт + культура)' : 'New Field Passport (Soil + Crop)'}
          submitLabel={loc === 'uk' ? 'Зберегти паспорт поля' : 'Save Field Passport'}
          errorText={formError}
          loc={loc}
          lang={lang}
          cropOptions={cropOptions}
        />
      )}

      {/* List of Field Passports */}
      {filteredPassports.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-800/45 py-12 px-6 text-center space-y-3">
          <div className="text-sm font-bold text-slate-700 dark:text-slate-200">
            {soilAnalyses.length === 0
              ? loc === 'uk'
                ? 'Паспорти полів ще не додані'
                : 'No field passports saved yet'
              : loc === 'uk'
                ? 'За вашим запитом полів не знайдено'
                : 'No fields match your filter'}
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
            {loc === 'uk'
              ? 'Додайте паспорт вручну або введіть назву поля на кроці 1 конструктора — його аналіз ґрунту, культура, гібрид, площа та дата висадки автоматично збережуться тут.'
              : 'Add a passport manually or enter a field name in Step 1 — its soil analysis, crop, hybrid, area, and planting date will automatically appear here.'}
          </p>
          {soilAnalyses.length === 0 && (
            <button
              type="button"
              onClick={handleOpenCreate}
              className="mt-1 inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-xs font-semibold text-white transition-colors cursor-pointer"
            >
              + {loc === 'uk' ? 'Додати перший паспорт поля' : 'Add first field passport'}
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          {filteredPassports.map((passport) => {
            const isEditingThis = editingId === passport.id;
            const phBadge = getPhBadge(passport.ph, loc);
            const reportMeta = fieldReportsMeta.get(passport.fieldName.trim().toLowerCase());
            const filledMicros = MICRO_FIELDS.filter((f) => Boolean(passport[f.key]));
            const filledBaseSat = BASE_SAT_FIELDS.filter((f) => Boolean(passport[f.key]));

            const resolvedArea = passport.fieldArea?.trim() || reportMeta?.area || '';
            const resolvedCultureKey = passport.currentCulture?.trim() || reportMeta?.lastCulture || '';
            const resolvedCultureLabel = resolvedCultureKey
              ? getCultureDisplayName(resolvedCultureKey, lang)
              : '';
            const resolvedHybrid = passport.hybridName?.trim() || reportMeta?.hybrid || '';
            const resolvedSowingDate = passport.sowingDate?.trim() || reportMeta?.sowingDate || '';

            const soilHistoryList: SoilHistoryEntry[] =
              passport.soilHistory && passport.soilHistory.length > 0
                ? [...passport.soilHistory].sort((a, b) => a.year - b.year)
                : [
                    {
                      id: `current-${passport.id}`,
                      year: resolveYearFromStr(passport.updatedAt),
                      recordedAt: passport.updatedAt,
                      ph: passport.ph,
                      cec: passport.cec,
                      nitrogenAnalysis: passport.nitrogenAnalysis,
                      phosphorus: passport.phosphorus,
                      potassium: passport.potassium,
                      calcium: passport.calcium,
                      magnesium: passport.magnesium,
                    },
                  ];

            const cropHistoryList: FieldCropRecord[] = Array.isArray(passport.cropHistory)
              ? passport.cropHistory
              : [];

            const isExpanded = Boolean(expandedCards[passport.id]);
            const activeChartMetric: CoreSoilKey = selectedChartMetric[passport.id] || 'ph';

            if (isEditingThis) {
              return (
                <PassportEditorForm
                  key={passport.id}
                  draft={editDraft}
                  onChange={setEditDraft}
                  onSubmit={handleEditSubmit}
                  onCancel={() => {
                    setEditingId(null);
                    setFormError(null);
                  }}
                  title={
                    loc === 'uk'
                      ? `Редагування паспорта поля · ${passport.fieldName}`
                      : `Editing Field Passport · ${passport.fieldName}`
                  }
                  submitLabel={loc === 'uk' ? 'Зберегти зміни' : 'Save changes'}
                  errorText={formError}
                  loc={loc}
                  lang={lang}
                  cropOptions={cropOptions}
                />
              );
            }

            return (
              <article
                key={passport.id}
                className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden hover:border-slate-300 dark:hover:border-slate-600 transition-colors"
              >
                {/* Passport Header */}
                <div className="px-5 py-3.5 bg-slate-50/70 dark:bg-slate-800/45 border-b border-slate-200/80 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h4 className="text-base font-bold text-slate-900 dark:text-slate-100 truncate">
                        {passport.fieldName}
                      </h4>
                      <span
                        className={`inline-flex items-center px-2 py-0.5 rounded-md border text-[11px] font-semibold tabular-nums ${phBadge.cls}`}
                      >
                        {phBadge.label}
                      </span>
                      {passport.soilType && getSoilTypeDefinition(passport.soilType) && (
                        <span className="inline-flex items-center px-2 py-0.5 rounded-md border border-teal-200 dark:border-teal-800/70 bg-teal-50 dark:bg-teal-950/40 text-[11px] font-semibold text-teal-800 dark:text-teal-300">
                          {getSoilTypeDefinition(passport.soilType)!.shortLabel[loc]}
                          {passport.organicMatter ? ` · SOM ${passport.organicMatter}%` : ''}
                        </span>
                      )}
                      {!passport.soilType && passport.organicMatter && (
                        <span className="inline-flex items-center px-2 py-0.5 rounded-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-[11px] font-semibold text-slate-700 dark:text-slate-200 tabular-nums">
                          SOM {passport.organicMatter}%
                        </span>
                      )}
                      {resolvedCultureLabel && (
                        <span className="inline-flex items-center px-2 py-0.5 rounded-md border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50 dark:bg-emerald-950/40 text-[11px] font-semibold text-emerald-800 dark:text-emerald-300">
                          {resolvedCultureLabel}
                          {resolvedHybrid ? ` · ${resolvedHybrid}` : ''}
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] text-slate-500 dark:text-slate-400 mt-1.5 tabular-nums">
                      {resolvedArea && (
                        <span>
                          {loc === 'uk' ? 'Площа:' : 'Area:'}{' '}
                          <strong className="text-slate-700 dark:text-slate-200">
                            {resolvedArea} {loc === 'uk' ? 'га' : 'ha'}
                          </strong>
                        </span>
                      )}
                      {resolvedSowingDate && (
                        <>
                          {resolvedArea && <span aria-hidden="true">·</span>}
                          <span>
                            {loc === 'uk' ? 'Висадка:' : 'Planted:'}{' '}
                            <strong className="text-slate-700 dark:text-slate-200">
                              {formatDateShort(resolvedSowingDate, loc)}
                            </strong>
                          </span>
                        </>
                      )}
                      {(resolvedArea || resolvedSowingDate) && <span aria-hidden="true">·</span>}
                      <span>
                        {loc === 'uk' ? 'Оновлено:' : 'Updated:'}{' '}
                        <strong className="text-slate-700 dark:text-slate-200">
                          {formatDateShort(passport.updatedAt, loc)}
                        </strong>
                      </span>
                      {reportMeta && reportMeta.count > 0 && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>
                            {loc === 'uk' ? 'Звітів:' : 'Reports:'}{' '}
                            <strong className="text-slate-700 dark:text-slate-200">{reportMeta.count}</strong>
                          </span>
                        </>
                      )}
                    </div>
                  </div>

                  {/* Passport Actions */}
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {onUseInCalculator && (
                      <button
                        type="button"
                        onClick={() => onUseInCalculator(passport)}
                        className="px-3 py-1.5 rounded-lg border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50 dark:bg-emerald-950/40 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 text-xs font-semibold text-emerald-800 dark:text-emerald-300 transition-colors cursor-pointer"
                      >
                        {loc === 'uk' ? 'У розрахунок →' : 'Use in calculator →'}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleStartEdit(passport)}
                      className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800/70 text-xs font-semibold text-slate-700 dark:text-slate-200 transition-colors cursor-pointer"
                    >
                      {loc === 'uk' ? '✎ Редагувати' : loc === 'es' ? '✎ Editar' : '✎ Edit'}
                    </button>

                    {confirmDeleteId === passport.id ? (
                      <div className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 dark:border-rose-800/70 bg-rose-50 dark:bg-rose-950/40 px-2 py-1 text-xs">
                        <span className="font-semibold text-rose-800 dark:text-rose-300">
                          {loc === 'uk' ? 'Видалити?' : 'Delete?'}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            onDeletePassport(passport.id);
                            setConfirmDeleteId(null);
                          }}
                          className="px-2 py-0.5 rounded bg-rose-600 text-white font-semibold hover:bg-rose-700 cursor-pointer"
                        >
                          {loc === 'uk' ? 'Так' : 'Yes'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="px-2 py-0.5 rounded bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/70 font-semibold cursor-pointer"
                        >
                          {loc === 'uk' ? 'Ні' : 'No'}
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(passport.id)}
                        title={loc === 'uk' ? 'Видалити паспорт поля' : 'Delete field passport'}
                        className="px-2.5 py-1.5 rounded-lg border border-rose-200 dark:border-rose-800/70 bg-white dark:bg-slate-900 hover:bg-rose-50 dark:hover:bg-rose-950/60 text-xs font-semibold text-rose-700 dark:text-rose-400 transition-colors cursor-pointer"
                      >
                        {loc === 'uk' ? 'Видалити' : 'Delete'}
                      </button>
                    )}
                  </div>
                </div>

                {/* Core 7 Soil Analysis Metrics */}
                <div className="p-4 sm:p-5 space-y-3">
                  <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5 tabular-nums">
                    {CORE_FIELDS.map((field) => {
                      const raw = passport[field.key];
                      const val = raw && String(raw).trim() !== '' ? String(raw) : '—';
                      return (
                        <div
                          key={field.key}
                          className="rounded-xl border border-slate-100 dark:border-slate-800/80 bg-slate-50/70 dark:bg-slate-800/45 px-3 py-2"
                        >
                          <div className="flex items-baseline justify-between gap-1">
                            <span className="text-xs font-extrabold text-slate-800 dark:text-slate-100">
                              {field.symbol}
                            </span>
                            <span className="text-[10px] text-slate-400 truncate">
                              {field.unit[loc]}
                            </span>
                          </div>
                          <div className="text-sm font-bold text-slate-900 dark:text-slate-100 mt-1">{val}</div>
                          <div className="text-[10px] text-slate-400 truncate">
                            {field.label[loc]}
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Secondary Strip for Micronutrients & Base Saturation */}
                  {(filledMicros.length > 0 || filledBaseSat.length > 0) && (
                    <div className="pt-2.5 border-t border-slate-100 dark:border-slate-800/80 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs tabular-nums">
                      {filledMicros.length > 0 && (
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                          <span className="text-[11px] font-semibold text-slate-400">
                            {loc === 'uk' ? 'Мікроелементи (мг/кг):' : 'Micronutrients (mg/kg):'}
                          </span>
                          {filledMicros.map((f) => (
                            <span key={f.key} className="text-slate-700 dark:text-slate-200">
                              <strong className="text-slate-900 dark:text-slate-100">{f.symbol}</strong> {passport[f.key]}
                            </span>
                          ))}
                        </div>
                      )}
                      {filledBaseSat.length > 0 && (
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                          <span className="text-[11px] font-semibold text-slate-400">
                            {loc === 'uk' ? 'Насичення основами:' : 'Base saturation:'}
                          </span>
                          {filledBaseSat.map((f) => (
                            <span key={f.key} className="text-slate-700 dark:text-slate-200">
                              <strong className="text-slate-900 dark:text-slate-100">
                                {f.key === 'baseSatK' ? 'K' : f.key === 'baseSatCa' ? 'Ca' : 'Mg'}
                              </strong>{' '}
                              {passport[f.key]}%
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Toggle Bar for Yearly Fertility Dynamics & Crop Rotation History */}
                  <div className="pt-2.5 border-t border-slate-100 dark:border-slate-800/80 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                      <span>
                        {loc === 'uk' ? 'Аналізів ґрунту по роках:' : 'Soil analysis years:'}{' '}
                        <strong className="text-slate-800 dark:text-slate-100">{soilHistoryList.length}</strong>
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {loc === 'uk' ? 'Історія культур:' : 'Crop records:'}{' '}
                        <strong className="text-slate-800 dark:text-slate-100">{cropHistoryList.length}</strong>
                      </span>
                    </div>

                    <button
                      type="button"
                      onClick={() =>
                        setExpandedCards((prev) => ({ ...prev, [passport.id]: !prev[passport.id] }))
                      }
                      className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:text-emerald-900 dark:hover:text-emerald-200 transition-colors cursor-pointer"
                    >
                      {isExpanded
                        ? loc === 'uk'
                          ? 'Згорнути динаміку та сівозміну ▲'
                          : 'Hide dynamics & crop history ▲'
                        : loc === 'uk'
                          ? 'Динаміка родючості та історія культур ▼'
                          : 'Fertility dynamics & crop history ▼'}
                    </button>
                  </div>

                  {/* Expanded Panel: 1) Yearly Fertility Dynamics  2) Crop Rotation History */}
                  {isExpanded && (
                    <div className="pt-3 border-t border-slate-200/80 dark:border-slate-800 space-y-5">
                      {/* Section A: Yearly Soil Analysis History & Trend Chart */}
                      <div className="space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <h5 className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-200">
                              {loc === 'uk'
                                ? 'Динаміка родючості ґрунту по роках'
                                : 'Yearly Soil Fertility Dynamics'}
                            </h5>
                          </div>
                          <div className="flex flex-wrap items-center gap-2">
                            <div className="inline-flex items-center p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-[11px] font-semibold">
                              {CORE_FIELDS.map((f) => (
                                <button
                                  key={f.key}
                                  type="button"
                                  onClick={() =>
                                    setSelectedChartMetric((prev) => ({
                                      ...prev,
                                      [passport.id]: f.key,
                                    }))
                                  }
                                  className={`px-2 py-0.5 rounded-md transition-colors cursor-pointer ${
                                    activeChartMetric === f.key
                                      ? 'bg-white dark:bg-slate-900 text-emerald-700 dark:text-emerald-400 shadow-xs'
                                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                                  }`}
                                >
                                  {f.symbol}
                                </button>
                              ))}
                            </div>

                            <button
                              type="button"
                              onClick={() =>
                                addingSoilYearForId === passport.id
                                  ? setAddingSoilYearForId(null)
                                  : openAddSoilYearForm(passport)
                              }
                              className="px-2.5 py-1 rounded-lg border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50 dark:bg-emerald-950/40 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 text-[11px] font-semibold text-emerald-800 dark:text-emerald-300 transition-colors cursor-pointer"
                            >
                              + {loc === 'uk' ? 'Додати аналіз за рік' : 'Add year analysis'}
                            </button>
                          </div>
                        </div>

                        {/* Trend SVG Chart */}
                        <SoilTrendChart
                          entries={soilHistoryList}
                          metricKey={activeChartMetric}
                          loc={loc}
                        />

                        {/* Inline Add Soil Year Form */}
                        {addingSoilYearForId === passport.id && (
                          <form
                            onSubmit={(e) => handleSaveSoilYear(e, passport)}
                            className="rounded-xl border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50/40 dark:bg-emerald-950/40 p-3.5 space-y-3"
                          >
                            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2">
                              <div>
                                <label className="block text-[10px] font-bold text-slate-700 dark:text-slate-200 mb-0.5">
                                  {loc === 'uk' ? 'Рік' : 'Year'}
                                </label>
                                <input
                                  type="number"
                                  min={1990}
                                  max={2100}
                                  required
                                  value={soilYearForm.year}
                                  onChange={(e) =>
                                    setSoilYearForm((p) => ({ ...p, year: e.target.value }))
                                  }
                                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1 text-xs font-bold tabular-nums"
                                />
                              </div>
                              {CORE_FIELDS.map((f) => (
                                <div key={f.key}>
                                  <label className="block text-[10px] font-bold text-slate-700 dark:text-slate-200 mb-0.5">
                                    {f.symbol}
                                  </label>
                                  <input
                                    type="number"
                                    step={f.step || 'any'}
                                    min="0"
                                    value={soilYearForm[f.key]}
                                    onChange={(e) =>
                                      setSoilYearForm((p) => ({
                                        ...p,
                                        [f.key]: e.target.value,
                                      }))
                                    }
                                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1 text-xs font-semibold tabular-nums"
                                  />
                                </div>
                              ))}
                            </div>
                            <div className="flex items-center justify-end gap-2">
                              <button
                                type="button"
                                onClick={() => setAddingSoilYearForId(null)}
                                className="px-3 py-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/70 cursor-pointer"
                              >
                                {loc === 'uk' ? 'Скасувати' : 'Cancel'}
                              </button>
                              <button
                                type="submit"
                                className="px-3 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-xs font-semibold text-white cursor-pointer"
                              >
                                {loc === 'uk' ? 'Зберегти рік' : 'Save year'}
                              </button>
                            </div>
                          </form>
                        )}

                        {/* Yearly Comparison Table */}
                        <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
                          <table className="w-full text-xs text-right border-collapse tabular-nums">
                            <thead>
                              <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                                <th className="py-2 px-3 text-left">{loc === 'uk' ? 'Рік' : 'Year'}</th>
                                {CORE_FIELDS.map((f) => (
                                  <th key={f.key} className="py-2 px-2.5">
                                    {f.symbol}
                                  </th>
                                ))}
                                <th className="py-2 pr-3 w-8" />
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 bg-white dark:bg-slate-900">
                              {[...soilHistoryList].reverse().map((row) => (
                                <tr key={row.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/70">
                                  <td className="py-2 px-3 text-left font-bold text-slate-900 dark:text-slate-100">
                                    {row.year}
                                  </td>
                                  {CORE_FIELDS.map((f) => (
                                    <td key={f.key} className="py-2 px-2.5 text-slate-700 dark:text-slate-200 font-medium">
                                      {row[f.key] || '—'}
                                    </td>
                                  ))}
                                  <td className="py-2 pr-3 text-right">
                                    {soilHistoryList.length > 1 && (
                                      <button
                                        type="button"
                                        onClick={() => handleDeleteSoilYear(passport, row.id)}
                                        title={loc === 'uk' ? 'Видалити запис року' : 'Remove year'}
                                        className="text-slate-400 hover:text-rose-600 dark:hover:text-rose-300 font-bold px-1 cursor-pointer"
                                      >
                                        ×
                                      </button>
                                    )}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </div>

                      {/* Section B: Crop Rotation, Hybrids, Planting Dates & Areas */}
                      <div className="space-y-3 pt-2 border-t border-slate-100 dark:border-slate-800/80">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <h5 className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-200">
                            {loc === 'uk'
                              ? 'Історія культур, гібридів, площ та дат висадки'
                              : 'Crop History, Hybrids, Areas & Planting Dates'}
                          </h5>
                          <button
                            type="button"
                            onClick={() =>
                              addingCropForId === passport.id
                                ? setAddingCropForId(null)
                                : openAddCropForm(passport)
                            }
                            className="px-2.5 py-1 rounded-lg border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50 dark:bg-emerald-950/40 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 text-[11px] font-semibold text-emerald-800 dark:text-emerald-300 transition-colors cursor-pointer"
                          >
                            + {loc === 'uk' ? 'Додати культуру' : 'Add crop record'}
                          </button>
                        </div>

                        {addingCropForId === passport.id && (
                          <form
                            onSubmit={(e) => handleSaveCropEntry(e, passport)}
                            className="rounded-xl border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50/40 dark:bg-emerald-950/40 p-3.5 space-y-3"
                          >
                            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
                              <div>
                                <label className="block text-[10px] font-bold text-slate-700 dark:text-slate-200 mb-0.5">
                                  {loc === 'uk' ? 'Рік' : 'Year'}
                                </label>
                                <input
                                  type="number"
                                  min={1990}
                                  max={2100}
                                  required
                                  value={cropForm.year}
                                  onChange={(e) =>
                                    setCropForm((p) => ({ ...p, year: e.target.value }))
                                  }
                                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-bold tabular-nums"
                                />
                              </div>
                              <div>
                                <label className="block text-[10px] font-bold text-slate-700 dark:text-slate-200 mb-0.5">
                                  {loc === 'uk' ? 'Культура' : 'Crop'} *
                                </label>
                                <select
                                  required
                                  value={cropForm.culture}
                                  onChange={(e) =>
                                    setCropForm((p) => ({ ...p, culture: e.target.value }))
                                  }
                                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-medium"
                                >
                                  <option value="">
                                    {loc === 'uk' ? '— Оберіть —' : '— Select —'}
                                  </option>
                                  {cropOptions.map((c) => (
                                    <option key={c.id} value={c.id}>
                                      {c.label}
                                    </option>
                                  ))}
                                </select>
                              </div>
                              <div>
                                <label className="block text-[10px] font-bold text-slate-700 dark:text-slate-200 mb-0.5">
                                  {loc === 'uk' ? 'Гібрид / сорт' : 'Hybrid / variety'}
                                </label>
                                <input
                                  type="text"
                                  maxLength={120}
                                  value={cropForm.hybridName}
                                  onChange={(e) =>
                                    setCropForm((p) => ({ ...p, hybridName: e.target.value }))
                                  }
                                  placeholder="F1..."
                                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-medium"
                                />
                              </div>
                              <div>
                                <label className="block text-[10px] font-bold text-slate-700 dark:text-slate-200 mb-0.5">
                                  {loc === 'uk' ? 'Дата висадки' : 'Planting date'}
                                </label>
                                <input
                                  type="date"
                                  value={cropForm.sowingDate}
                                  onChange={(e) =>
                                    setCropForm((p) => ({ ...p, sowingDate: e.target.value }))
                                  }
                                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-medium tabular-nums"
                                />
                              </div>
                              <div>
                                <label className="block text-[10px] font-bold text-slate-700 dark:text-slate-200 mb-0.5">
                                  {loc === 'uk' ? 'Площа (га)' : 'Area (ha)'}
                                </label>
                                <input
                                  type="number"
                                  step="any"
                                  min="0"
                                  value={cropForm.fieldArea}
                                  onChange={(e) =>
                                    setCropForm((p) => ({ ...p, fieldArea: e.target.value }))
                                  }
                                  placeholder="10"
                                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-medium tabular-nums"
                                />
                              </div>
                            </div>
                            <div className="flex items-center justify-end gap-2">
                              <button
                                type="button"
                                onClick={() => setAddingCropForId(null)}
                                className="px-3 py-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/70 cursor-pointer"
                              >
                                {loc === 'uk' ? 'Скасувати' : 'Cancel'}
                              </button>
                              <button
                                type="submit"
                                className="px-3 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-xs font-semibold text-white cursor-pointer"
                              >
                                {loc === 'uk' ? 'Зберегти культуру' : 'Save crop'}
                              </button>
                            </div>
                          </form>
                        )}

                        {cropHistoryList.length === 0 ? (
                          <div className="rounded-xl border border-dashed border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/45 px-4 py-3 text-xs text-slate-500 dark:text-slate-400">
                            {loc === 'uk'
                              ? 'Історія культур для цього поля ще порожня. Записи додаються автоматично з конструктора або кнопкою «+ Додати культуру».'
                              : 'No crop records yet. Entries are saved automatically from the calculator or via "+ Add crop record".'}
                          </div>
                        ) : (
                          <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
                            <table className="w-full text-xs text-left border-collapse tabular-nums">
                              <thead>
                                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                                  <th className="py-2 px-3">{loc === 'uk' ? 'Рік' : 'Year'}</th>
                                  <th className="py-2 px-3">{loc === 'uk' ? 'Культура' : 'Crop'}</th>
                                  <th className="py-2 px-3">{loc === 'uk' ? 'Гібрид / сорт' : 'Hybrid'}</th>
                                  <th className="py-2 px-3">{loc === 'uk' ? 'Дата висадки' : 'Planting date'}</th>
                                  <th className="py-2 px-3 text-right">{loc === 'uk' ? 'Площа' : 'Area'}</th>
                                  <th className="py-2 pr-3 w-8" />
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 bg-white dark:bg-slate-900">
                                {cropHistoryList.map((rec) => (
                                  <tr key={rec.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/70">
                                    <td className="py-2 px-3 font-bold text-slate-900 dark:text-slate-100">{rec.year}</td>
                                    <td className="py-2 px-3 font-semibold text-emerald-800 dark:text-emerald-300">
                                      {getCultureDisplayName(rec.culture, lang)}
                                    </td>
                                    <td className="py-2 px-3 text-slate-700 dark:text-slate-200">
                                      {rec.hybridName || '—'}
                                    </td>
                                    <td className="py-2 px-3 text-slate-600 dark:text-slate-300">
                                      {rec.sowingDate ? formatDateShort(rec.sowingDate, loc) : '—'}
                                    </td>
                                    <td className="py-2 px-3 text-right font-semibold text-slate-800 dark:text-slate-100">
                                      {rec.fieldArea
                                        ? `${rec.fieldArea} ${loc === 'uk' ? 'га' : 'ha'}`
                                        : '—'}
                                    </td>
                                    <td className="py-2 pr-3 text-right">
                                      <button
                                        type="button"
                                        onClick={() => handleDeleteCropEntry(passport, rec.id)}
                                        title={loc === 'uk' ? 'Видалити запис' : 'Remove entry'}
                                        className="text-slate-400 hover:text-rose-600 dark:hover:text-rose-300 font-bold px-1 cursor-pointer"
                                      >
                                        ×
                                      </button>
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
};
