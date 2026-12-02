import React, { useMemo, useState } from 'react';
import type {
  CalculationResults,
  FormData,
  SavedReport,
  SpringFertilizer,
} from '../types';
import { CULTURES, CULTURE_PARAMS, FERTIGATION_CULTURES } from '../constants';
import { calculateFertigationPlan } from '../utils/fertigationCalculator';
import { calculateNutrientNeeds } from '../utils/nutrientCalculations';
import { FertigationChart } from './FertigationChart';
import { Language, t } from '../i18n';

interface ActiveScheduleSystem {
  label: string;
  formData: FormData;
  results: CalculationResults;
  springFertilizer: SpringFertilizer;
  nitrogenFertilizer: string;
  springFertilizerRate: number | null;
}

interface WeeklySchedulesViewProps {
  lang: Language;
  activeSystems: ActiveScheduleSystem[];
  reports: SavedReport[];
  onBack: () => void;
  onOpenConstructor: () => void;
  onOpenAnalysis: () => void;
}

export const WeeklySchedulesView: React.FC<WeeklySchedulesViewProps> = ({
  lang,
  activeSystems,
  reports,
  onBack,
  onOpenConstructor,
  onOpenAnalysis,
}) => {
  const loc = lang === 'uk' ? 'uk' : lang === 'es' ? 'es' : 'en';

  const options = useMemo(() => {
    const list: { id: string; label: string; sys: ActiveScheduleSystem }[] = [];
    activeSystems.forEach((sys, i) => {
      list.push({ id: `active-${i}`, label: sys.label, sys });
    });
    reports.forEach((rep) => {
      const cropName =
        CULTURES.find((c) => c.key === rep.formData.culture)?.name[lang] || rep.formData.culture;
      const title = rep.formData.fieldName
        ? `${rep.formData.fieldName} (${cropName})`
        : cropName;
      list.push({
        id: `rep-${rep.id}`,
        label: `${loc === 'uk' ? 'Збережено:' : 'Saved:'} ${title}`,
        sys: {
          label: title,
          formData: rep.formData,
          results: rep.results || calculateNutrientNeeds(rep.formData),
          springFertilizer: rep.springFertilizer || {
            n: '',
            p: '',
            k: '',
            ca: '',
            mg: '',
            enabled: false,
            kCompensation: 50,
          },
          nitrogenFertilizer: rep.nitrogenFertilizer || 'ammonium-nitrate',
          springFertilizerRate: rep.springFertilizerRate ?? null,
        },
      });
    });
    return list;
  }, [activeSystems, reports, lang, loc]);

  const [selectedId, setSelectedId] = useState<string>(() => options[0]?.id || '');
  const selected = useMemo(
    () => options.find((o) => o.id === selectedId) || options[0] || null,
    [options, selectedId]
  );

  const schedulePlan = useMemo(() => {
    if (!selected) return null;
    const { formData, results, springFertilizer, nitrogenFertilizer, springFertilizerRate } =
      selected.sys;
    const cultureParams = CULTURE_PARAMS[formData.culture];
    const cultureKey = Object.keys(FERTIGATION_CULTURES).find((key) =>
      FERTIGATION_CULTURES[key as keyof typeof FERTIGATION_CULTURES].startsWith(formData.culture)
    );
    if (!cultureParams || !cultureKey) return null;

    let effectiveStarterRate = springFertilizerRate;
    if (springFertilizer.enabled && !effectiveStarterRate) {
      const kPct = parseFloat(springFertilizer.k || '0');
      const initK = results.fertigation.find((n) => n.element === 'K2O')?.norm ?? 0;
      const comp = springFertilizer.kCompensation ?? 50;
      if (kPct > 0 && initK > 0) {
        effectiveStarterRate = Math.round(((initK * (comp / 100)) / kPct) * 100);
      }
    }

    const plan = calculateFertigationPlan({
      initialNeeds: results.fertigation,
      cultureKey,
      cultureParams,
      springFertilizer,
      nitrogenFertilizer,
      manualRate: effectiveStarterRate ?? null,
    });

    const area = Math.max(0.01, parseFloat(formData.fieldArea || '1') || 1);
    const nLabel =
      nitrogenFertilizer === 'urea' ? t('urea', lang) : t('ammoniumNitrate', lang);
    const labels = [
      nLabel,
      t('phosphoricAcid', lang),
      t('potassiumSulfate', lang),
      t('calciumNitrate', lang),
      t('magnesiumSulfate', lang),
    ];

    return { plan, area, labels, formData };
  }, [selected, lang]);

  return (
    <main className="bg-white rounded-2xl border border-slate-200 p-5 md:p-8 space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-slate-200 pb-5">
        <div className="space-y-1 max-w-3xl">
          <h2 className="text-2xl font-bold text-slate-900 tracking-tight">
            {loc === 'uk' ? 'Тижневі графіки фертигації' : 'Weekly Fertigation Schedules'}
          </h2>
          <p className="text-sm text-slate-600">
            {loc === 'uk'
              ? 'Оперативний потижневий календар внесення водорозчинних добрив на площу та контроль розділення по баках.'
              : 'Operational weekly fertigation schedule and seasonal quantities per hectare and field area.'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onOpenAnalysis}
            className="px-4 py-2 text-sm font-semibold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-lg transition-colors whitespace-nowrap"
          >
            {t('analysisTitle', lang)}
          </button>
          <button
            type="button"
            onClick={onOpenConstructor}
            className="px-4 py-2 text-sm font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg transition-colors whitespace-nowrap"
          >
            {loc === 'uk' ? 'Редагувати в Конструкторі' : 'Open Builder'}
          </button>
          <button
            type="button"
            onClick={onBack}
            className="px-4 py-2 text-sm font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap"
          >
            {t('navHome', lang)}
          </button>
        </div>
      </div>

      {/* Selector */}
      {options.length > 0 && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 rounded-xl bg-slate-50 border border-slate-200">
          <div className="flex flex-col sm:flex-row sm:items-center gap-3">
            <label className="text-xs font-semibold text-slate-600 whitespace-nowrap">
              {loc === 'uk' ? 'Обране поле / розрахунок:' : 'Selected field / plan:'}
            </label>
            <select
              value={selected?.id || ''}
              onChange={(e) => setSelectedId(e.target.value)}
              className="px-3 py-2 bg-white border border-slate-300 rounded-lg text-sm font-semibold text-slate-900"
            >
              {options.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
          {schedulePlan && (
            <div className="text-xs text-slate-600 tabular-nums">
              {loc === 'uk' ? 'Площа:' : 'Area:'}{' '}
              <strong className="text-slate-900">{schedulePlan.area} га</strong>
              {schedulePlan.formData.sowingDate && (
                <>
                  {' · '}
                  {loc === 'uk' ? 'Дата посадки:' : 'Sowing:'}{' '}
                  <strong className="text-slate-900">{schedulePlan.formData.sowingDate}</strong>
                </>
              )}
            </div>
          )}
        </div>
      )}

      {schedulePlan && schedulePlan.plan.weeklyPlan.length > 0 ? (
        <div className="space-y-6">
          <FertigationChart
            data={schedulePlan.plan.weeklyPlan as any}
            labels={schedulePlan.labels}
            fieldArea={schedulePlan.area}
            lang={lang}
            sowingDate={schedulePlan.formData.sowingDate}
          />

          {/* Weekly numeric table */}
          <div className="overflow-x-auto border border-slate-200 rounded-xl">
            <table className="min-w-full text-xs">
              <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                <tr>
                  <th className="py-2.5 px-3 text-left font-semibold">{t('week', lang)}</th>
                  {schedulePlan.labels.map((lbl) => (
                    <th key={lbl} className="py-2.5 px-3 text-right font-semibold">
                      {lbl} (кг/га)
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 tabular-nums">
                {schedulePlan.plan.weeklyPlan.map((w: any) => (
                  <tr key={w.week} className="hover:bg-slate-50">
                    <td className="py-2 px-3 font-semibold text-slate-900">
                      {t('chartWeekLabel', lang)} {w.week}
                    </td>
                    <td className="py-2 px-3 text-right">{w.nitrogen.toFixed(1)}</td>
                    <td className="py-2 px-3 text-right">{w.phosphorus.toFixed(1)}</td>
                    <td className="py-2 px-3 text-right">{w.potassium.toFixed(1)}</td>
                    <td className="py-2 px-3 text-right">{w.calcium.toFixed(1)}</td>
                    <td className="py-2 px-3 text-right">{w.magnesium.toFixed(1)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="bg-slate-50 border-t border-slate-200 font-bold text-slate-900 tabular-nums">
                <tr>
                  <td className="py-2.5 px-3">
                    {loc === 'uk' ? `Всього на ${schedulePlan.area} га (кг)` : `Total (${schedulePlan.area} ha)`}
                  </td>
                  <td className="py-2.5 px-3 text-right">
                    {(schedulePlan.plan.totals.nitrogen * schedulePlan.area).toFixed(1)} кг
                  </td>
                  <td className="py-2.5 px-3 text-right">
                    {(schedulePlan.plan.totals.phosphorus * schedulePlan.area).toFixed(1)} кг
                  </td>
                  <td className="py-2.5 px-3 text-right">
                    {(schedulePlan.plan.totals.potassium * schedulePlan.area).toFixed(1)} кг
                  </td>
                  <td className="py-2.5 px-3 text-right">
                    {(schedulePlan.plan.totals.calcium * schedulePlan.area).toFixed(1)} кг
                  </td>
                  <td className="py-2.5 px-3 text-right">
                    {(schedulePlan.plan.totals.magnesium * schedulePlan.area).toFixed(1)} кг
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
      ) : (
        <div className="border border-dashed border-slate-300 rounded-xl p-10 text-center text-slate-500 text-sm">
          {loc === 'uk'
            ? 'Для обраної культури або поточного аналізу ґрунту тижневий графік фертигації не сформований. Оберіть культуру з графіком у Конструкторі.'
            : 'No weekly fertigation schedule is available for this selection.'}
        </div>
      )}
    </main>
  );
};
