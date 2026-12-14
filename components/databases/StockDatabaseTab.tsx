import React, { useMemo, useState } from 'react';
import type { FertilizerCatalogItem, FertilizerStockItem, StockMovement } from '../../types';
import { Language } from '../../i18n';

declare const XLSX: any;

interface StockDatabaseTabProps {
  catalog: FertilizerCatalogItem[];
  stock: FertilizerStockItem[];
  movements: StockMovement[];
  onAddStock: (item: Omit<FertilizerStockItem, 'id' | 'updatedAt'>) => void;
  onAdjustStock: (stockId: string, type: 'in' | 'out', amountKg: number, comment: string) => void;
  onDeleteStock: (id: string) => void;
  lang: Language;
}

export const StockDatabaseTab: React.FC<StockDatabaseTabProps> = ({
  catalog,
  stock,
  movements,
  onAddStock,
  onAdjustStock,
  onDeleteStock,
  lang,
}) => {
  const loc = lang === 'uk' ? 'uk' : lang === 'es' ? 'es' : 'en';
  const [search, setSearch] = useState('');
  const [warehouseFilter, setWarehouseFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'low' | 'ok'>('all');
  const [isAddOpen, setIsAddOpen] = useState(false);

  const [newFertId, setNewFertId] = useState(catalog[0]?.id || '');
  const [newWarehouse, setNewWarehouse] = useState('Центральний склад');
  const [newQty, setNewQty] = useState('1000');
  const [newMin, setNewMin] = useState('500');
  const [newBatch, setNewBatch] = useState('');
  const [newNotes, setNewNotes] = useState('');

  // Quick movement state
  const [adjustingStockId, setAdjustingStockId] = useState<string | null>(null);
  const [adjustType, setAdjustType] = useState<'in' | 'out'>('out');
  const [adjustAmount, setAdjustAmount] = useState('100');
  const [adjustComment, setAdjustComment] = useState('');

  const catalogMap = useMemo(() => {
    const map = new Map<string, FertilizerCatalogItem>();
    catalog.forEach((c) => map.set(c.id, c));
    return map;
  }, [catalog]);

  const warehouses = useMemo(() => {
    return Array.from(new Set(stock.map((s) => s.warehouse).filter(Boolean)));
  }, [stock]);

  const stats = useMemo(() => {
    const totalKg = stock.reduce((acc, s) => acc + s.quantityKg, 0);
    const lowCount = stock.filter((s) => s.quantityKg <= s.minThresholdKg && s.quantityKg > 0).length;
    const emptyCount = stock.filter((s) => s.quantityKg <= 0).length;
    return {
      totalTons: totalKg / 1000,
      positions: stock.length,
      lowCount,
      emptyCount,
    };
  }, [stock]);

  const filteredStock = useMemo(() => {
    const q = search.trim().toLowerCase();
    return stock.filter((item) => {
      const fert = catalogMap.get(item.fertilizerId);
      const fertName = fert?.name || item.fertilizerId;
      if (warehouseFilter !== 'all' && item.warehouse !== warehouseFilter) return false;
      const isLow = item.quantityKg <= item.minThresholdKg;
      if (statusFilter === 'low' && !isLow) return false;
      if (statusFilter === 'ok' && isLow) return false;
      if (!q) return true;
      return (
        fertName.toLowerCase().includes(q) ||
        item.warehouse.toLowerCase().includes(q) ||
        (item.batchNumber || '').toLowerCase().includes(q)
      );
    });
  }, [stock, catalogMap, warehouseFilter, statusFilter, search]);

  const handleAddSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newFertId || !newWarehouse.trim()) return;
    onAddStock({
      fertilizerId: newFertId,
      warehouse: newWarehouse.trim(),
      quantityKg: Math.max(0, parseFloat(newQty) || 0),
      minThresholdKg: Math.max(0, parseFloat(newMin) || 0),
      batchNumber: newBatch.trim() || undefined,
      notes: newNotes.trim() || undefined,
    });
    setIsAddOpen(false);
    setNewBatch('');
    setNewNotes('');
  };

  const handleAdjustSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!adjustingStockId) return;
    const amt = parseFloat(adjustAmount);
    if (Number.isNaN(amt) || amt <= 0) return;
    onAdjustStock(adjustingStockId, adjustType, amt, adjustComment.trim());
    setAdjustingStockId(null);
    setAdjustComment('');
  };

  const handleExportXlsx = () => {
    if (typeof XLSX === 'undefined') return;
    const rows = filteredStock.map((item) => {
      const fert = catalogMap.get(item.fertilizerId);
      return {
        'Добриво': fert?.name || item.fertilizerId,
        'Склад': item.warehouse,
        'Залишок (кг)': item.quantityKg,
        'Залишок (т)': Number((item.quantityKg / 1000).toFixed(2)),
        'Мін. поріг (кг)': item.minThresholdKg,
        'Партія': item.batchNumber || '',
        'Статус':
          item.quantityKg <= 0
            ? 'Закінчилось'
            : item.quantityKg <= item.minThresholdKg
              ? 'Низький залишок'
              : 'В нормі',
        'Оновлено': new Date(item.updatedAt).toLocaleDateString('uk-UA'),
      };
    });
    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Залишки добрив');
    XLSX.writeFile(wb, 'baza_zalyshkiv.xlsx');
  };

  const formatDateTime = (iso: string) => {
    try {
      return new Date(iso).toLocaleString(loc === 'uk' ? 'uk-UA' : loc === 'es' ? 'es-ES' : 'en-US', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      });
    } catch {
      return iso;
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h3 className="text-lg font-bold text-slate-900 dark:text-slate-100">
            {loc === 'uk' ? 'База залишків добрив' : loc === 'es' ? 'Base de Inventario' : 'Fertilizer Stock Database'}
          </h3>
          <p className="text-sm text-slate-600 dark:text-slate-300 mt-0.5">
            {loc === 'uk'
              ? 'Складський облік залишків, контроль мінімального резерву, швидке списання на поле та оприбуткування.'
              : 'Warehouse stock balances, minimum reserve alerts, and stock inflows/outflows.'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setIsAddOpen((prev) => !prev)}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M12 4v16m8-8H4" />
            </svg>
            <span>{loc === 'uk' ? 'Додати позицію на склад' : 'Add Stock Item'}</span>
          </button>
          <button
            type="button"
            onClick={handleExportXlsx}
            className="px-3.5 py-2 text-sm font-semibold text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/40 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 border border-emerald-200 dark:border-emerald-800/70 rounded-lg transition-colors whitespace-nowrap"
          >
            {loc === 'uk' ? 'Експорт XLSX' : 'Export XLSX'}
          </button>
        </div>
      </div>

      {/* KPI summary */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 tabular-nums">
        <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/45">
          <div className="text-xs text-slate-500 dark:text-slate-400">{loc === 'uk' ? 'Загальний залишок' : 'Total Stock'}</div>
          <div className="text-2xl font-bold text-slate-900 dark:text-slate-100 mt-1">{stats.totalTons.toFixed(2)} т</div>
        </div>
        <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/45">
          <div className="text-xs text-slate-500 dark:text-slate-400">{loc === 'uk' ? 'Позицій на складах' : 'Positions'}</div>
          <div className="text-2xl font-bold text-slate-900 dark:text-slate-100 mt-1">{stats.positions}</div>
        </div>
        <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/45">
          <div className="text-xs text-slate-500 dark:text-slate-400">{loc === 'uk' ? 'Низький залишок' : 'Low Stock'}</div>
          <div className={`text-2xl font-bold mt-1 ${stats.lowCount > 0 ? 'text-amber-600 dark:text-amber-400' : 'text-slate-900 dark:text-slate-100'}`}>
            {stats.lowCount}
          </div>
        </div>
        <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/45">
          <div className="text-xs text-slate-500 dark:text-slate-400">{loc === 'uk' ? 'Закінчилось (0 кг)' : 'Out of Stock'}</div>
          <div className={`text-2xl font-bold mt-1 ${stats.emptyCount > 0 ? 'text-rose-600 dark:text-rose-400' : 'text-slate-900 dark:text-slate-100'}`}>
            {stats.emptyCount}
          </div>
        </div>
      </div>

      {/* Add Stock Form */}
      {isAddOpen && (
        <form onSubmit={handleAddSubmit} className="p-4 md:p-5 border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50/40 dark:bg-emerald-950/40 rounded-xl space-y-4">
          <div className="flex items-center justify-between">
            <h4 className="font-bold text-sm text-slate-900 dark:text-slate-100">
              {loc === 'uk' ? 'Оприбуткування нової позиції' : 'New Warehouse Position'}
            </h4>
            <button type="button" onClick={() => setIsAddOpen(false)} className="text-sm text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-100">
              {loc === 'uk' ? 'Закрити' : 'Close'}
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">
              <span className="block mb-1">{loc === 'uk' ? 'Добриво з бази *' : 'Fertilizer *'}</span>
              <select
                value={newFertId}
                onChange={(e) => setNewFertId(e.target.value)}
                className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-sm focus:outline-none focus:border-emerald-600"
              >
                {catalog.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">
              <span className="block mb-1">{loc === 'uk' ? 'Склад *' : 'Warehouse *'}</span>
              <input
                type="text"
                required
                list="warehouse-suggestions"
                value={newWarehouse}
                onChange={(e) => setNewWarehouse(e.target.value)}
                className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-sm focus:outline-none focus:border-emerald-600"
              />
              <datalist id="warehouse-suggestions">
                {warehouses.map((w) => (
                  <option key={w} value={w} />
                ))}
              </datalist>
            </label>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">
              <span className="block mb-1">{loc === 'uk' ? 'Номер партії' : 'Batch #'}</span>
              <input
                type="text"
                value={newBatch}
                onChange={(e) => setNewBatch(e.target.value)}
                placeholder="LOT-2026-01"
                className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-sm focus:outline-none focus:border-emerald-600"
              />
            </label>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">
              <span className="block mb-1">{loc === 'uk' ? 'Кількість (кг)' : 'Quantity (kg)'}</span>
              <input
                type="number"
                min="0"
                step="any"
                required
                value={newQty}
                onChange={(e) => setNewQty(e.target.value)}
                className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-sm tabular-nums focus:outline-none focus:border-emerald-600"
              />
            </label>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">
              <span className="block mb-1">{loc === 'uk' ? 'Мінімальний резерв (кг)' : 'Min Threshold (kg)'}</span>
              <input
                type="number"
                min="0"
                step="any"
                required
                value={newMin}
                onChange={(e) => setNewMin(e.target.value)}
                className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-sm tabular-nums focus:outline-none focus:border-emerald-600"
              />
            </label>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">
              <span className="block mb-1">{loc === 'uk' ? 'Примітка' : 'Notes'}</span>
              <input
                type="text"
                value={newNotes}
                onChange={(e) => setNewNotes(e.target.value)}
                className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-sm focus:outline-none focus:border-emerald-600"
              />
            </label>
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setIsAddOpen(false)}
              className="px-4 py-2 text-sm font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800/70"
            >
              {loc === 'uk' ? 'Скасувати' : 'Cancel'}
            </button>
            <button
              type="submit"
              className="px-5 py-2 text-sm font-semibold text-white bg-emerald-600 rounded-lg hover:bg-emerald-700 transition-colors"
            >
              {loc === 'uk' ? 'Додати на склад' : 'Add'}
            </button>
          </div>
        </form>
      )}

      {/* Quick Adjustment Panel */}
      {adjustingStockId && (
        <form onSubmit={handleAdjustSubmit} className="p-4 border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 rounded-xl space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="font-bold text-sm text-slate-900 dark:text-slate-100">
              {loc === 'uk' ? 'Рух по складу:' : 'Stock Movement:'}{' '}
              <span className="text-emerald-700 dark:text-emerald-400">
                {catalogMap.get(stock.find((s) => s.id === adjustingStockId)?.fertilizerId || '')?.name || ''}
              </span>
            </h4>
            <button type="button" onClick={() => setAdjustingStockId(null)} className="text-xs font-medium text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white">
              {loc === 'uk' ? 'Скасувати' : 'Cancel'}
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
            <div className="flex gap-1 p-1 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg">
              <button
                type="button"
                onClick={() => setAdjustType('in')}
                className={`flex-1 py-1.5 text-xs font-semibold rounded-md transition-colors ${
                  adjustType === 'in' ? 'bg-emerald-600 text-white' : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                {loc === 'uk' ? '+ Прихід' : '+ In'}
              </button>
              <button
                type="button"
                onClick={() => setAdjustType('out')}
                className={`flex-1 py-1.5 text-xs font-semibold rounded-md transition-colors ${
                  adjustType === 'out' ? 'bg-amber-600 text-white' : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                {loc === 'uk' ? '− Списання' : '− Out'}
              </button>
            </div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">
              <span className="block mb-1">{loc === 'uk' ? 'Кількість (кг)' : 'Amount (kg)'}</span>
              <input
                type="number"
                min="0"
                step="any"
                required
                value={adjustAmount}
                onChange={(e) => setAdjustAmount(e.target.value)}
                className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-sm tabular-nums focus:outline-none focus:border-emerald-600"
              />
            </label>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">
              <span className="block mb-1">{loc === 'uk' ? 'Коментар (поле / культура)' : 'Comment'}</span>
              <input
                type="text"
                value={adjustComment}
                onChange={(e) => setAdjustComment(e.target.value)}
                placeholder={loc === 'uk' ? 'Наприклад: Поле №4 Томат' : 'Field / Note'}
                className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-sm focus:outline-none focus:border-emerald-600"
              />
            </label>
            <button
              type="submit"
              className="px-4 py-2 text-sm font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg transition-colors"
            >
              {loc === 'uk' ? 'Провести операцію' : 'Apply'}
            </button>
          </div>
        </form>
      )}

      {/* Filters */}
      <div className="flex flex-col sm:flex-row gap-3">
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder={loc === 'uk' ? 'Пошук за добривом, складом або партією...' : 'Search stock...'}
          className="flex-1 px-3.5 py-2 text-sm bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800 rounded-lg focus:outline-none focus:border-emerald-600"
        />
        <select
          value={warehouseFilter}
          onChange={(e) => setWarehouseFilter(e.target.value)}
          className="px-3 py-2 text-sm bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800 rounded-lg focus:outline-none focus:border-emerald-600"
        >
          <option value="all">{loc === 'uk' ? 'Усі склади' : 'All warehouses'}</option>
          {warehouses.map((w) => (
            <option key={w} value={w}>
              {w}
            </option>
          ))}
        </select>
        <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg self-start">
          {(
            [
              { id: 'all', label: loc === 'uk' ? 'Всі' : 'All' },
              { id: 'low', label: loc === 'uk' ? 'Мало / 0' : 'Low' },
              { id: 'ok', label: loc === 'uk' ? 'В нормі' : 'OK' },
            ] as const
          ).map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setStatusFilter(f.id)}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                statusFilter === f.id ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm' : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      {/* Stock Table */}
      <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-xl">
        <table className="min-w-full text-sm">
          <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-800">
            <tr>
              <th className="py-3 px-4 text-left font-semibold">{loc === 'uk' ? 'Добриво' : 'Fertilizer'}</th>
              <th className="py-3 px-3 text-left font-semibold">{loc === 'uk' ? 'Склад / Партія' : 'Warehouse'}</th>
              <th className="py-3 px-3 text-right font-semibold">{loc === 'uk' ? 'Залишок' : 'Balance'}</th>
              <th className="py-3 px-3 text-right font-semibold">{loc === 'uk' ? 'Мін. поріг' : 'Min Reserve'}</th>
              <th className="py-3 px-3 text-left font-semibold">{loc === 'uk' ? 'Стан' : 'Status'}</th>
              <th className="py-3 px-3 text-right font-semibold">{loc === 'uk' ? 'Операції' : 'Actions'}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200 dark:divide-slate-800 tabular-nums">
            {filteredStock.length === 0 ? (
              <tr>
                <td colSpan={6} className="py-10 text-center text-slate-500 dark:text-slate-400">
                  {loc === 'uk' ? 'Позицій на складі не знайдено.' : 'No stock items found.'}
                </td>
              </tr>
            ) : (
              filteredStock.map((item) => {
                const fert = catalogMap.get(item.fertilizerId);
                const isEmpty = item.quantityKg <= 0;
                const isLow = !isEmpty && item.quantityKg <= item.minThresholdKg;
                return (
                  <tr key={item.id} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/70">
                    <td className="py-3 px-4">
                      <div className="font-semibold text-slate-900 dark:text-slate-100">{fert?.name || item.fertilizerId}</div>
                      {item.notes && <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{item.notes}</div>}
                    </td>
                    <td className="py-3 px-3">
                      <div className="text-slate-800 dark:text-slate-100 font-medium">{item.warehouse}</div>
                      <div className="text-xs text-slate-500 dark:text-slate-400">
                        {item.batchNumber ? `${item.batchNumber} · ` : ''}
                        {formatDateTime(item.updatedAt)}
                      </div>
                    </td>
                    <td className="py-3 px-3 text-right whitespace-nowrap">
                      <div className="font-bold text-slate-900 dark:text-slate-100">{item.quantityKg.toLocaleString('uk-UA')} кг</div>
                      <div className="text-xs text-slate-500 dark:text-slate-400">{(item.quantityKg / 1000).toFixed(2)} т</div>
                    </td>
                    <td className="py-3 px-3 text-right text-slate-600 dark:text-slate-300 whitespace-nowrap">
                      {item.minThresholdKg.toLocaleString('uk-UA')} кг
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap">
                      {isEmpty ? (
                        <span className="inline-flex items-center gap-1 text-xs font-semibold text-rose-700 dark:text-rose-400">
                          <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.2}>
                            <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                          </svg>
                          {loc === 'uk' ? 'Закінчилось' : 'Empty'}
                        </span>
                      ) : isLow ? (
                        <span className="inline-flex items-center gap-1 text-xs font-semibold text-amber-700 dark:text-amber-400">
                          <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.2}>
                            <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v2m0 4h.01M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z" />
                          </svg>
                          {loc === 'uk' ? 'Потребує замовлення' : 'Low'}
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                          <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.2}>
                            <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                          </svg>
                          {loc === 'uk' ? 'В нормі' : 'OK'}
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setAdjustingStockId(item.id);
                            setAdjustType('in');
                          }}
                          className="px-2.5 py-1 text-xs font-semibold text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/40 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 rounded"
                        >
                          + / −
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteStock(item.id)}
                          className="px-2 py-1 text-xs font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/60 rounded"
                        >
                          {loc === 'uk' ? 'Видалити' : 'Delete'}
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Recent Stock Movements */}
      {movements.length > 0 && (
        <div className="space-y-2.5 pt-2">
          <h4 className="text-sm font-bold text-slate-800 dark:text-slate-100">
            {loc === 'uk' ? 'Останні складські операції' : 'Recent Stock Movements'}
          </h4>
          <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-xl">
            <table className="min-w-full text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="py-2 px-3 text-left font-semibold">{loc === 'uk' ? 'Дата' : 'Date'}</th>
                  <th className="py-2 px-3 text-left font-semibold">{loc === 'uk' ? 'Добриво' : 'Fertilizer'}</th>
                  <th className="py-2 px-3 text-left font-semibold">{loc === 'uk' ? 'Склад' : 'Warehouse'}</th>
                  <th className="py-2 px-3 text-right font-semibold">{loc === 'uk' ? 'Зміна' : 'Change'}</th>
                  <th className="py-2 px-3 text-left font-semibold">{loc === 'uk' ? 'Коментар' : 'Comment'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800 tabular-nums">
                {movements.slice(0, 12).map((mov) => (
                  <tr key={mov.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/70">
                    <td className="py-2 px-3 text-slate-500 dark:text-slate-400 whitespace-nowrap">{formatDateTime(mov.date)}</td>
                    <td className="py-2 px-3 font-medium text-slate-800 dark:text-slate-100">{mov.fertilizerName}</td>
                    <td className="py-2 px-3 text-slate-600 dark:text-slate-300">{mov.warehouse}</td>
                    <td
                      className={`py-2 px-3 text-right font-semibold whitespace-nowrap ${
                        mov.type === 'in' ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-700 dark:text-amber-400'
                      }`}
                    >
                      {mov.type === 'in' ? '+' : '−'}
                      {mov.amountKg.toLocaleString('uk-UA')} кг
                    </td>
                    <td className="py-2 px-3 text-slate-600 dark:text-slate-300">{mov.comment || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
