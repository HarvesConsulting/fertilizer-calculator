import React, { useMemo, useState } from 'react';
import type { CompatibilityRule, CompatibilityStatus, FertilizerCatalogItem } from '../../types';
import {
  COMPATIBILITY_MATRIX_FERTILIZER_IDS,
  getCompatibilityStatus,
} from '../../data/fertilizerDatabases';
import { Language } from '../../i18n';

declare const XLSX: any;

interface CompatibilityDatabaseTabProps {
  catalog: FertilizerCatalogItem[];
  rules: CompatibilityRule[];
  onSaveRule: (fertAId: string, fertBId: string, status: CompatibilityStatus, reason: string) => void;
  onDeleteRule: (id: string) => void;
  onResetDefaults: () => void;
  lang: Language;
}

export const CompatibilityDatabaseTab: React.FC<CompatibilityDatabaseTabProps> = ({
  catalog,
  rules,
  onSaveRule,
  onDeleteRule,
  onResetDefaults,
  lang,
}) => {
  const loc = lang === 'uk' ? 'uk' : lang === 'es' ? 'es' : 'en';

  const matrixFertilizers = useMemo(() => {
    const idSet = new Set(COMPATIBILITY_MATRIX_FERTILIZER_IDS);
    rules.forEach((r) => {
      idSet.add(r.fertAId);
      idSet.add(r.fertBId);
    });
    return catalog.filter(
      (c) => idSet.has(c.id) || c.applicationMethod === 'fertigation' || c.category === 'water_soluble'
    );
  }, [catalog, rules]);

  const catalogMap = useMemo(() => {
    const map = new Map<string, FertilizerCatalogItem>();
    catalog.forEach((c) => map.set(c.id, c));
    return map;
  }, [catalog]);

  // Tank-mix multi-checker state
  const [selectedMixIds, setSelectedMixIds] = useState<string[]>([
    'ammonium-nitrate',
    'potassium-sulfate',
    'calcium-nitrate',
  ]);

  // Selected cell or rule editor state
  const [selectedPair, setSelectedPair] = useState<{ a: string; b: string } | null>({
    a: 'calcium-nitrate',
    b: 'potassium-sulfate',
  });
  const [isEditorOpen, setIsEditorOpen] = useState(false);
  const [editA, setEditA] = useState(matrixFertilizers[0]?.id || '');
  const [editB, setEditB] = useState(matrixFertilizers[1]?.id || '');
  const [editStatus, setEditStatus] = useState<CompatibilityStatus>('incompatible');
  const [editReason, setEditReason] = useState('');

  const toggleMixFert = (id: string) => {
    setSelectedMixIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  // Evaluate selected tank mix
  const mixEvaluation = useMemo(() => {
    const conflicts: { a: string; b: string; status: CompatibilityStatus; reason: string }[] = [];
    for (let i = 0; i < selectedMixIds.length; i++) {
      for (let j = i + 1; j < selectedMixIds.length; j++) {
        const res = getCompatibilityStatus(rules, selectedMixIds[i], selectedMixIds[j]);
        if (res.status !== 'compatible') {
          conflicts.push({
            a: selectedMixIds[i],
            b: selectedMixIds[j],
            status: res.status,
            reason:
              res.reason ||
              (res.status === 'incompatible'
                ? 'Утворення нерозчинного осаду.'
                : 'Потрібен контроль pH та концентрації.'),
          });
        }
      }
    }

    const hasIncompatible = conflicts.some((c) => c.status === 'incompatible');
    const hasCaution = conflicts.some((c) => c.status === 'caution');

    // Simple Tank A / Tank B separation helper when incompatible
    const tankA: string[] = [];
    const tankB: string[] = [];
    selectedMixIds.forEach((id) => {
      const fert = catalogMap.get(id);
      if (fert && fert.composition.cao > 0) {
        tankA.push(id);
      } else {
        tankB.push(id);
      }
    });

    return { conflicts, hasIncompatible, hasCaution, tankA, tankB };
  }, [selectedMixIds, rules, catalogMap]);

  const activePairDetails = useMemo(() => {
    if (!selectedPair) return null;
    const res = getCompatibilityStatus(rules, selectedPair.a, selectedPair.b);
    return {
      fertA: catalogMap.get(selectedPair.a),
      fertB: catalogMap.get(selectedPair.b),
      ...res,
    };
  }, [selectedPair, rules, catalogMap]);

  const openEditorForPair = (aId: string, bId: string) => {
    const existing = getCompatibilityStatus(rules, aId, bId);
    setEditA(aId);
    setEditB(bId);
    setEditStatus(existing.status);
    setEditReason(existing.reason || '');
    setIsEditorOpen(true);
  };

  const handleSaveRule = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editA || !editB || editA === editB) return;
    onSaveRule(editA, editB, editStatus, editReason.trim());
    setSelectedPair({ a: editA, b: editB });
    setIsEditorOpen(false);
  };

  const handleExportXlsx = () => {
    if (typeof XLSX === 'undefined') return;
    const rows = rules.map((r) => ({
      'Добриво 1': catalogMap.get(r.fertAId)?.name || r.fertAId,
      'Добриво 2': catalogMap.get(r.fertBId)?.name || r.fertBId,
      'Статус':
        r.status === 'compatible'
          ? 'Сумісні'
          : r.status === 'caution'
            ? 'Умовно сумісні'
            : 'Несумісні',
      'Пояснення': r.reason,
    }));
    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Сумісність добрив');
    XLSX.writeFile(wb, 'baza_sumisnosti.xlsx');
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h3 className="text-lg font-bold text-slate-900 dark:text-slate-100">
            {loc === 'uk' ? 'База сумісності добрив' : 'Fertilizer Compatibility Database'}
          </h3>
          <p className="text-sm text-slate-600 dark:text-slate-300 mt-0.5">
            {loc === 'uk'
              ? 'Матриця сумісності водорозчинних добрив, перевірка бакових сумішей та рекомендації щодо розділення на Бак A і Бак B.'
              : 'Tank-mix compatibility matrix, multi-fertilizer checker, and Tank A/B separation rules.'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => {
              if (matrixFertilizers.length >= 2) {
                openEditorForPair(matrixFertilizers[0].id, matrixFertilizers[1].id);
              }
            }}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <span>{loc === 'uk' ? 'Додати / Змінити правило' : 'Add / Edit Rule'}</span>
          </button>
          <button
            type="button"
            onClick={handleExportXlsx}
            className="px-3.5 py-2 text-sm font-semibold text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/40 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 border border-emerald-200 dark:border-emerald-800/70 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            {loc === 'uk' ? 'Експорт XLSX' : 'Export XLSX'}
          </button>
          <button
            type="button"
            onClick={onResetDefaults}
            className="px-3 py-2 text-xs font-medium text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            {loc === 'uk' ? 'Скинути базові' : 'Reset'}
          </button>
        </div>
      </div>

      {/* Rule Editor */}
      {isEditorOpen && (
        <form onSubmit={handleSaveRule} className="p-4 border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50/40 dark:bg-emerald-950/40 rounded-xl space-y-3">
          <div className="flex items-center justify-between">
            <h4 className="font-bold text-sm text-slate-900 dark:text-slate-100">
              {loc === 'uk' ? 'Правило сумісності пари добрив' : 'Compatibility Rule'}
            </h4>
            <button type="button" onClick={() => setIsEditorOpen(false)} className="text-xs font-medium text-slate-500 dark:text-slate-400">
              {loc === 'uk' ? 'Закрити' : 'Close'}
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">
              <span className="block mb-1">{loc === 'uk' ? 'Добриво 1' : 'Fertilizer A'}</span>
              <select
                value={editA}
                onChange={(e) => setEditA(e.target.value)}
                className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-sm"
              >
                {catalog.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">
              <span className="block mb-1">{loc === 'uk' ? 'Добриво 2' : 'Fertilizer B'}</span>
              <select
                value={editB}
                onChange={(e) => setEditB(e.target.value)}
                className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-sm"
              >
                {catalog.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">
              <span className="block mb-1">{loc === 'uk' ? 'Статус сумісності' : 'Status'}</span>
              <select
                value={editStatus}
                onChange={(e) => setEditStatus(e.target.value as CompatibilityStatus)}
                className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-sm"
              >
                <option value="compatible">{loc === 'uk' ? 'Сумісні' : 'Compatible'}</option>
                <option value="caution">{loc === 'uk' ? 'Умовно сумісні (обережно)' : 'Caution'}</option>
                <option value="incompatible">{loc === 'uk' ? 'Несумісні (осад)' : 'Incompatible'}</option>
              </select>
            </label>
          </div>
          <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">
            <span className="block mb-1">{loc === 'uk' ? 'Хімічне пояснення / Причина' : 'Chemical Reason'}</span>
            <input
              type="text"
              value={editReason}
              onChange={(e) => setEditReason(e.target.value)}
              placeholder={loc === 'uk' ? 'Наприклад: Утворення осаду гіпсу CaSO₄' : 'Reason...'}
              className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-sm"
            />
          </label>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setIsEditorOpen(false)}
              className="px-4 py-2 text-sm font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg"
            >
              {loc === 'uk' ? 'Скасувати' : 'Cancel'}
            </button>
            <button
              type="submit"
              disabled={editA === editB}
              className="px-4 py-2 text-sm font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg disabled:opacity-50"
            >
              {loc === 'uk' ? 'Зберегти правило' : 'Save Rule'}
            </button>
          </div>
        </form>
      )}

      {/* Tank-Mix Multi-Checker */}
      <section className="p-4 md:p-5 border border-slate-200 dark:border-slate-800 rounded-xl bg-slate-50/70 dark:bg-slate-800/45 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100">
              {loc === 'uk' ? 'Перевірка бакової суміші (виберіть 2+ добрива)' : 'Tank-Mix Compatibility Checker'}
            </h4>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {loc === 'uk'
                ? 'Позначте добрива, які плануєте змішувати в одному маточному баку.'
                : 'Select fertilizers you plan to mix in one tank.'}
            </p>
          </div>
          {selectedMixIds.length > 0 && (
            <button
              type="button"
              onClick={() => setSelectedMixIds([])}
              className="text-xs font-semibold text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white self-start"
            >
              {loc === 'uk' ? 'Очистити вибір' : 'Clear selection'}
            </button>
          )}
        </div>

        <div className="flex flex-wrap gap-2">
          {matrixFertilizers.map((fert) => {
            const active = selectedMixIds.includes(fert.id);
            return (
              <button
                key={fert.id}
                type="button"
                onClick={() => toggleMixFert(fert.id)}
                className={`px-3 py-1.5 text-xs font-semibold rounded-lg border transition-colors ${
                  active
                    ? 'bg-emerald-600 text-white border-emerald-600'
                    : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-800 hover:border-emerald-300 dark:hover:border-emerald-700/80'
                }`}
              >
                {fert.name}
              </button>
            );
          })}
        </div>

        {selectedMixIds.length >= 2 && (
          <div
            className={`p-4 rounded-lg border text-sm space-y-3 ${
              mixEvaluation.hasIncompatible
                ? 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800/70 text-rose-900 dark:text-rose-200'
                : mixEvaluation.hasCaution
                  ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800/70 text-amber-900 dark:text-amber-200'
                  : 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800/70 text-emerald-900 dark:text-emerald-200'
            }`}
          >
            <div className="font-bold flex items-center gap-2">
              {mixEvaluation.hasIncompatible ? (
                <>
                  <span>✕</span>
                  <span>
                    {loc === 'uk'
                      ? 'Суміш несумісна в одному баку — можливе випадіння осаду!'
                      : 'Incompatible tank mix — precipitation risk!'}
                  </span>
                </>
              ) : mixEvaluation.hasCaution ? (
                <>
                  <span>!</span>
                  <span>
                    {loc === 'uk'
                      ? 'Умовно сумісна суміш — дотримуйтесь порядку розчинення та pH.'
                      : 'Caution required — check pH and concentration.'}
                  </span>
                </>
              ) : (
                <>
                  <span>✓</span>
                  <span>
                    {loc === 'uk'
                      ? 'Обрані добрива повністю сумісні для змішування в одному баку.'
                      : 'All selected fertilizers are compatible in one tank.'}
                  </span>
                </>
              )}
            </div>

            {mixEvaluation.conflicts.length > 0 && (
              <ul className="space-y-1.5 text-xs">
                {mixEvaluation.conflicts.map((c, idx) => (
                  <li key={idx}>
                    <span className="font-semibold">
                      {catalogMap.get(c.a)?.name} + {catalogMap.get(c.b)?.name}:
                    </span>{' '}
                    {c.reason}
                  </li>
                ))}
              </ul>
            )}

            {mixEvaluation.hasIncompatible && mixEvaluation.tankA.length > 0 && mixEvaluation.tankB.length > 0 && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-rose-200/80 dark:border-rose-800/70 text-xs">
                <div className="bg-white/90 dark:bg-slate-900/90 p-3 rounded-lg border border-rose-200 dark:border-rose-800/70">
                  <div className="font-bold text-slate-900 dark:text-slate-100 mb-1">
                    {loc === 'uk' ? 'Рекомендовано у Бак A (кальцієві / нейтральні):' : 'Tank A:'}
                  </div>
                  <div className="text-slate-700 dark:text-slate-200">
                    {mixEvaluation.tankA.map((id) => catalogMap.get(id)?.name).join(', ')}
                  </div>
                </div>
                <div className="bg-white/90 dark:bg-slate-900/90 p-3 rounded-lg border border-rose-200 dark:border-rose-800/70">
                  <div className="font-bold text-slate-900 dark:text-slate-100 mb-1">
                    {loc === 'uk' ? 'Рекомендовано у Бак B (фосфорні / сульфатні):' : 'Tank B:'}
                  </div>
                  <div className="text-slate-700 dark:text-slate-200">
                    {mixEvaluation.tankB.map((id) => catalogMap.get(id)?.name).join(', ')}
                  </div>
                </div>
              </div>
            )}
          </div>
        )}
      </section>

      {/* Matrix + Inspector */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="text-sm font-bold text-slate-800 dark:text-slate-100">
            {loc === 'uk'
              ? 'Інтерактивна матриця сумісності (натисніть клітинку для деталей або редагування)'
              : 'Interactive Compatibility Matrix'}
          </h4>
          <div className="flex items-center gap-4 text-xs text-slate-600 dark:text-slate-300">
            <span className="inline-flex items-center gap-1 font-medium text-emerald-700 dark:text-emerald-400">✓ {loc === 'uk' ? 'Сумісні' : 'Compatible'}</span>
            <span className="inline-flex items-center gap-1 font-medium text-amber-700 dark:text-amber-400">! {loc === 'uk' ? 'Обережно' : 'Caution'}</span>
            <span className="inline-flex items-center gap-1 font-medium text-rose-700 dark:text-rose-400">✕ {loc === 'uk' ? 'Несумісні' : 'Incompatible'}</span>
          </div>
        </div>

        <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-xl">
          <table className="min-w-full text-xs">
            <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800">
              <tr>
                <th className="sticky left-0 z-20 bg-slate-50 dark:bg-slate-800/60 p-2.5 text-left font-semibold text-slate-600 dark:text-slate-300 min-w-[190px]">
                  {loc === 'uk' ? 'Добриво' : 'Fertilizer'}
                </th>
                {matrixFertilizers.map((col) => (
                  <th
                    key={col.id}
                    className="p-2 text-center font-semibold text-slate-600 dark:text-slate-300 min-w-[78px] max-w-[96px] align-bottom"
                  >
                    <div className="leading-tight break-words">{col.name.split('(')[0].trim()}</div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {matrixFertilizers.map((row) => (
                <tr key={row.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/70">
                  <td className="sticky left-0 z-10 bg-white dark:bg-slate-900 p-2.5 font-semibold text-slate-800 dark:text-slate-100 border-r border-slate-200 dark:border-slate-800 whitespace-nowrap">
                    {row.name.split('(')[0].trim()}
                  </td>
                  {matrixFertilizers.map((col) => {
                    if (row.id === col.id) {
                      return (
                        <td key={col.id} className="p-2 text-center bg-slate-100 dark:bg-slate-800 text-slate-400">
                          —
                        </td>
                      );
                    }
                    const res = getCompatibilityStatus(rules, row.id, col.id);
                    const isSelected =
                      selectedPair &&
                      ((selectedPair.a === row.id && selectedPair.b === col.id) ||
                        (selectedPair.a === col.id && selectedPair.b === row.id));
                    return (
                      <td key={col.id} className="p-1 text-center">
                        <button
                          type="button"
                          onClick={() => setSelectedPair({ a: row.id, b: col.id })}
                          className={`w-full py-1.5 rounded font-bold transition-colors ${
                            res.status === 'incompatible'
                              ? 'bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-400 hover:bg-rose-100 dark:hover:bg-rose-900/60'
                              : res.status === 'caution'
                                ? 'bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-400 hover:bg-amber-100 dark:hover:bg-amber-900/60'
                                : 'bg-emerald-50/60 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-100 dark:hover:bg-emerald-900/60'
                          } ${isSelected ? 'ring-2 ring-emerald-600' : ''}`}
                          title={res.reason || (res.status === 'compatible' ? 'Сумісні' : '')}
                        >
                          {res.status === 'incompatible' ? '✕' : res.status === 'caution' ? '!' : '✓'}
                        </button>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Selected Pair Details */}
        {activePairDetails && activePairDetails.fertA && activePairDetails.fertB && (
          <div className="p-4 border border-slate-200 dark:border-slate-800 rounded-xl bg-slate-50 dark:bg-slate-800/60 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-1">
              <div className="text-sm font-bold text-slate-900 dark:text-slate-100">
                {activePairDetails.fertA.name} + {activePairDetails.fertB.name}
              </div>
              <div className="text-xs text-slate-600 dark:text-slate-300">
                <span
                  className={`font-semibold mr-2 ${
                    activePairDetails.status === 'incompatible'
                      ? 'text-rose-700 dark:text-rose-400'
                      : activePairDetails.status === 'caution'
                        ? 'text-amber-700 dark:text-amber-400'
                        : 'text-emerald-700 dark:text-emerald-400'
                  }`}
                >
                  {activePairDetails.status === 'incompatible'
                    ? '✕ Несумісні'
                    : activePairDetails.status === 'caution'
                      ? '! Умовно сумісні'
                      : '✓ Сумісні'}
                </span>
                <span>
                  {activePairDetails.reason ||
                    (loc === 'uk'
                      ? 'Хімічної реакції осадження не зафіксовано за стандартних концентрацій.'
                      : 'No precipitation reaction under standard concentrations.')}
                </span>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => openEditorForPair(activePairDetails.fertA!.id, activePairDetails.fertB!.id)}
                className="px-3 py-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/40 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 rounded-lg"
              >
                {loc === 'uk' ? 'Змінити правило' : 'Edit rule'}
              </button>
              {activePairDetails.rule && (
                <button
                  type="button"
                  onClick={() => onDeleteRule(activePairDetails.rule!.id)}
                  className="px-3 py-1.5 text-xs font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/60 rounded-lg"
                >
                  {loc === 'uk' ? 'Видалити правило' : 'Remove rule'}
                </button>
              )}
            </div>
          </div>
        )}
      </section>
    </div>
  );
};
