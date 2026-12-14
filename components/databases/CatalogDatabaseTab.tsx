import React, { useMemo, useState } from 'react';
import type {
  CurrencyCode,
  FertilizerApplicationMethod,
  FertilizerCatalogItem,
  FertilizerCategory,
  FertilizerForm,
  FertilizerPriceItem,
} from '../../types';
import { Language } from '../../i18n';
import { isChlorideFertilizer } from '../../data/fertilizerDatabases';

declare const XLSX: any;

const CURRENCY_SYMBOLS: Record<CurrencyCode, string> = {
  UAH: '₴',
  USD: '$',
  EUR: '€',
};

interface CatalogDatabaseTabProps {
  catalog: FertilizerCatalogItem[];
  prices?: FertilizerPriceItem[];
  onAdd: (item: Omit<FertilizerCatalogItem, 'id'>) => string | void;
  onUpdate: (item: FertilizerCatalogItem) => void;
  onDelete: (id: string) => void;
  onQuickSavePrice?: (
    fertilizerId: string,
    pricePerTon: number,
    currency: CurrencyCode,
    supplier?: string
  ) => void;
  onResetDefaults: () => void;
  lang: Language;
}

const CATEGORY_LABELS: Record<FertilizerCategory, { uk: string; en: string; es: string }> = {
  nitrogen: { uk: 'Азотні', en: 'Nitrogen', es: 'Nitrogenados' },
  phosphorus: { uk: 'Фосфорні', en: 'Phosphorus', es: 'Fosforados' },
  potassium: { uk: 'Калійні', en: 'Potassium', es: 'Potásicos' },
  calcium_magnesium: { uk: 'Кальцій / Магній', en: 'Calcium / Magnesium', es: 'Calcio / Magnesio' },
  complex: { uk: 'Комплексні NPK', en: 'Complex NPK', es: 'Complejos NPK' },
  water_soluble: { uk: 'Водорозчинні', en: 'Water-Soluble', es: 'Solubles' },
  amendment: { uk: 'Меліоранти', en: 'Amendments', es: 'Enmiendas' },
};

const FORM_LABELS: Record<FertilizerForm, { uk: string; en: string; es: string }> = {
  granular: { uk: 'Гранульоване', en: 'Granular', es: 'Granular' },
  crystalline: { uk: 'Кристалічне', en: 'Crystalline', es: 'Cristalino' },
  liquid: { uk: 'Рідке', en: 'Liquid', es: 'Líquido' },
  powder: { uk: 'Порошок / Мелений', en: 'Powder', es: 'Polvo' },
};

const METHOD_LABELS: Record<FertilizerApplicationMethod, { uk: string; en: string; es: string }> = {
  basic: { uk: 'Основне', en: 'Basic', es: 'Fondo' },
  fertigation: { uk: 'Фертигація', en: 'Fertigation', es: 'Fertirrigación' },
  both: { uk: 'Універсальне', en: 'Both', es: 'Ambos' },
};

const EMPTY_FORM: Omit<FertilizerCatalogItem, 'id'> = {
  name: '',
  category: 'complex',
  form: 'granular',
  applicationMethod: 'both',
  manufacturer: '',
  composition: { n: 0, p2o5: 0, k2o: 0, cao: 0, mgo: 0, s: 0 },
  containsChloride: false,
  solubility: '',
  notes: '',
  isCustom: true,
};

export const CatalogDatabaseTab: React.FC<CatalogDatabaseTabProps> = ({
  catalog,
  prices = [],
  onAdd,
  onUpdate,
  onDelete,
  onQuickSavePrice,
  onResetDefaults,
  lang,
}) => {
  const loc = lang === 'uk' ? 'uk' : lang === 'es' ? 'es' : 'en';
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [methodFilter, setMethodFilter] = useState<string>('all');
  const [chlorideFilter, setChlorideFilter] = useState<'all' | 'chloride_free' | 'with_chloride'>('all');
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formState, setFormState] = useState<Omit<FertilizerCatalogItem, 'id'>>(EMPTY_FORM);
  const [formPrice, setFormPrice] = useState('');
  const [formCurrency, setFormCurrency] = useState<CurrencyCode>('UAH');
  const [confirmReset, setConfirmReset] = useState(false);

  // Quick inline price edit in table row
  const [inlinePriceFertId, setInlinePriceFertId] = useState<string | null>(null);
  const [inlinePriceValue, setInlinePriceValue] = useState('');
  const [inlinePriceCurrency, setInlinePriceCurrency] = useState<CurrencyCode>('UAH');
  const [priceSavedNotice, setPriceSavedNotice] = useState<string | null>(null);

  const priceByFertId = useMemo(() => {
    const map = new Map<string, FertilizerPriceItem>();
    for (const p of prices) {
      const prev = map.get(p.fertilizerId);
      if (!prev || p.updatedAt.localeCompare(prev.updatedAt) >= 0) {
        map.set(p.fertilizerId, p);
      }
    }
    return map;
  }, [prices]);

  const filteredCatalog = useMemo(() => {
    const q = search.trim().toLowerCase();
    return catalog.filter((item) => {
      if (categoryFilter !== 'all' && item.category !== categoryFilter) return false;
      if (methodFilter !== 'all' && item.applicationMethod !== methodFilter) return false;
      const hasCl = isChlorideFertilizer(item);
      if (chlorideFilter === 'chloride_free' && hasCl) return false;
      if (chlorideFilter === 'with_chloride' && !hasCl) return false;
      if (!q) return true;
      return (
        item.name.toLowerCase().includes(q) ||
        item.manufacturer.toLowerCase().includes(q) ||
        (item.notes || '').toLowerCase().includes(q)
      );
    });
  }, [catalog, search, categoryFilter, methodFilter, chlorideFilter]);

  const openCreateForm = () => {
    setEditingId(null);
    setFormState(EMPTY_FORM);
    setFormPrice('');
    setFormCurrency('UAH');
    setIsFormOpen(true);
  };

  const openEditForm = (item: FertilizerCatalogItem) => {
    const existingPrice = priceByFertId.get(item.id);
    setEditingId(item.id);
    setFormState({
      name: item.name,
      category: item.category,
      form: item.form,
      applicationMethod: item.applicationMethod,
      manufacturer: item.manufacturer,
      composition: { ...item.composition },
      containsChloride: isChlorideFertilizer(item),
      solubility: item.solubility || '',
      notes: item.notes || '',
      isCustom: item.isCustom,
    });
    setFormPrice(existingPrice ? String(existingPrice.currentPricePerTon) : '');
    setFormCurrency(existingPrice ? existingPrice.currency : 'UAH');
    setIsFormOpen(true);
  };

  const startInlinePriceEdit = (item: FertilizerCatalogItem) => {
    const existingPrice = priceByFertId.get(item.id);
    setInlinePriceFertId(item.id);
    setInlinePriceValue(existingPrice ? String(existingPrice.currentPricePerTon) : '');
    setInlinePriceCurrency(existingPrice ? existingPrice.currency : 'UAH');
  };

  const saveInlinePriceEdit = (item: FertilizerCatalogItem) => {
    if (!onQuickSavePrice) return;
    const num = parseFloat(inlinePriceValue);
    if (!Number.isFinite(num) || num <= 0 || num > 100000000) return;
    onQuickSavePrice(item.id, Math.round(num), inlinePriceCurrency);
    setInlinePriceFertId(null);
    setPriceSavedNotice(
      loc === 'uk'
        ? `Ціну для «${item.name}» оновлено: ${Math.round(num).toLocaleString('uk-UA')} ${CURRENCY_SYMBOLS[inlinePriceCurrency]}/т`
        : `Price updated for "${item.name}": ${Math.round(num).toLocaleString('uk-UA')} ${CURRENCY_SYMBOLS[inlinePriceCurrency]}/t`
    );
    window.setTimeout(() => setPriceSavedNotice(null), 4000);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!formState.name.trim()) return;
    const parsedPrice = parseFloat(formPrice);
    const hasValidPrice =
      formPrice.trim() !== '' && Number.isFinite(parsedPrice) && parsedPrice > 0 && parsedPrice <= 100000000;

    if (editingId) {
      onUpdate({ ...formState, id: editingId, name: formState.name.trim() });
      if (hasValidPrice && onQuickSavePrice) {
        onQuickSavePrice(editingId, Math.round(parsedPrice), formCurrency);
      }
    } else {
      const createdId = onAdd({ ...formState, name: formState.name.trim(), isCustom: true });
      if (hasValidPrice && onQuickSavePrice && typeof createdId === 'string') {
        onQuickSavePrice(createdId, Math.round(parsedPrice), formCurrency);
      }
    }
    setIsFormOpen(false);
    setEditingId(null);
  };

  const handleExportXlsx = () => {
    if (typeof XLSX === 'undefined') return;
    const rows = filteredCatalog.map((item) => {
      const priceRec = priceByFertId.get(item.id);
      return {
        'Назва добрива': item.name,
        'Категорія': CATEGORY_LABELS[item.category][loc],
        'Форма': FORM_LABELS[item.form][loc],
        'Застосування': METHOD_LABELS[item.applicationMethod][loc],
        'Виробник': item.manufacturer,
        'N (%)': item.composition.n,
        'P2O5 (%)': item.composition.p2o5,
        'K2O (%)': item.composition.k2o,
        'CaO (%)': item.composition.cao,
        'MgO (%)': item.composition.mgo,
        'S (%)': item.composition.s,
        'Хлор (Cl)': isChlorideFertilizer(item)
          ? loc === 'uk'
            ? 'Містить хлор (Cl)'
            : 'Contains Cl'
          : loc === 'uk'
            ? 'Безхлорне'
            : 'Chloride-free',
        'Ціна за 1 т': priceRec ? priceRec.currentPricePerTon : '',
        'Валюта': priceRec ? priceRec.currency : '',
        'Розчинність': item.solubility || '',
        'Примітка': item.notes || '',
      };
    });
    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'База добрив');
    XLSX.writeFile(wb, 'baza_dobryv.xlsx');
  };

  const updateComp = (key: keyof FertilizerCatalogItem['composition'], val: string) => {
    const num = parseFloat(val);
    setFormState((prev) => ({
      ...prev,
      composition: {
        ...prev.composition,
        [key]: Number.isNaN(num) ? 0 : Math.max(0, Math.min(100, num)),
      },
    }));
  };

  const labels = {
    title: loc === 'uk' ? 'База всіх добрив' : loc === 'es' ? 'Catálogo de Fertilizantes' : 'All Fertilizers Database',
    subtitle:
      loc === 'uk'
        ? 'Повний каталог добрив і меліорантів із хімічним складом, розчинністю та способом внесення.'
        : loc === 'es'
          ? 'Catálogo maestro de fertilizantes y enmiendas con composición química y solubilidad.'
          : 'Master catalog of fertilizers and amendments with chemical composition and application details.',
    addBtn: loc === 'uk' ? 'Додати добриво' : loc === 'es' ? 'Añadir fertilizante' : 'Add Fertilizer',
    exportBtn: loc === 'uk' ? 'Експорт XLSX' : loc === 'es' ? 'Exportar XLSX' : 'Export XLSX',
    resetBtn: loc === 'uk' ? 'Скинути базові' : loc === 'es' ? 'Restablecer' : 'Reset Defaults',
    confirmResetText: loc === 'uk' ? 'Відновити стандартний список?' : loc === 'es' ? '¿Restaurar catálogo inicial?' : 'Restore default catalog?',
    searchPlaceholder: loc === 'uk' ? 'Пошук за назвою або виробником...' : loc === 'es' ? 'Buscar por nombre o fabricante...' : 'Search by name or manufacturer...',
    allCategories: loc === 'uk' ? 'Всі категорії' : loc === 'es' ? 'Todas las categorías' : 'All categories',
    allMethods: loc === 'uk' ? 'Будь-яке внесення' : loc === 'es' ? 'Cualquier aplicación' : 'All methods',
  };

  return (
    <div className="space-y-5">
      {/* Header & actions */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h3 className="text-lg font-bold text-slate-900 dark:text-slate-100">{labels.title}</h3>
          <p className="text-sm text-slate-600 dark:text-slate-300 mt-0.5">{labels.subtitle}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={openCreateForm}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M12 4v16m8-8H4" />
            </svg>
            <span>{labels.addBtn}</span>
          </button>
          <button
            type="button"
            onClick={handleExportXlsx}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-sm font-semibold text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/40 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 border border-emerald-200 dark:border-emerald-800/70 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <span>{labels.exportBtn}</span>
          </button>
          {!confirmReset ? (
            <button
              type="button"
              onClick={() => setConfirmReset(true)}
              className="px-3 py-2 text-xs font-medium text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              {labels.resetBtn}
            </button>
          ) : (
            <div className="inline-flex items-center gap-2 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/70 px-3 py-1.5 rounded-lg text-xs">
              <span className="font-medium text-amber-900 dark:text-amber-200">{labels.confirmResetText}</span>
              <button
                type="button"
                onClick={() => {
                  onResetDefaults();
                  setConfirmReset(false);
                }}
                className="font-semibold text-rose-700 dark:text-rose-400 hover:underline"
              >
                {loc === 'uk' ? 'Так' : loc === 'es' ? 'Sí' : 'Yes'}
              </button>
              <button
                type="button"
                onClick={() => setConfirmReset(false)}
                className="font-semibold text-slate-600 dark:text-slate-300 hover:underline"
              >
                {loc === 'uk' ? 'Ні' : 'No'}
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Add / Edit Form */}
      {isFormOpen && (
        <form onSubmit={handleSubmit} className="p-4 md:p-5 border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50/40 dark:bg-emerald-950/40 rounded-xl space-y-4">
          <div className="flex items-center justify-between">
            <h4 className="font-bold text-slate-900 dark:text-slate-100 text-sm">
              {editingId
                ? loc === 'uk'
                  ? 'Редагувати добриво'
                  : 'Edit Fertilizer'
                : loc === 'uk'
                  ? 'Нове добриво в каталозі'
                  : 'New Fertilizer'}
            </h4>
            <button
              type="button"
              onClick={() => setIsFormOpen(false)}
              className="text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-100 text-sm font-medium"
            >
              {loc === 'uk' ? 'Закрити' : 'Close'}
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-200 sm:col-span-2">
              <span className="block mb-1">{loc === 'uk' ? 'Назва добрива *' : 'Name *'}</span>
              <input
                type="text"
                required
                value={formState.name}
                onChange={(e) => setFormState((prev) => ({ ...prev, name: e.target.value }))}
                placeholder="Наприклад: Мастер NPK 18-18-18"
                className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-sm focus:outline-none focus:border-emerald-600"
              />
            </label>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">
              <span className="block mb-1">{loc === 'uk' ? 'Категорія' : 'Category'}</span>
              <select
                value={formState.category}
                onChange={(e) => setFormState((prev) => ({ ...prev, category: e.target.value as FertilizerCategory }))}
                className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-sm focus:outline-none focus:border-emerald-600"
              >
                {Object.entries(CATEGORY_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v[loc]}
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">
              <span className="block mb-1">{loc === 'uk' ? 'Спосіб внесення' : 'Method'}</span>
              <select
                value={formState.applicationMethod}
                onChange={(e) =>
                  setFormState((prev) => ({ ...prev, applicationMethod: e.target.value as FertilizerApplicationMethod }))
                }
                className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-sm focus:outline-none focus:border-emerald-600"
              >
                {Object.entries(METHOD_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v[loc]}
                  </option>
                ))}
              </select>
            </label>

            <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">
              <span className="block mb-1">{loc === 'uk' ? 'Форма' : 'Form'}</span>
              <select
                value={formState.form}
                onChange={(e) => setFormState((prev) => ({ ...prev, form: e.target.value as FertilizerForm }))}
                className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-sm focus:outline-none focus:border-emerald-600"
              >
                {Object.entries(FORM_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v[loc]}
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">
              <span className="block mb-1">{loc === 'uk' ? 'Виробник / Бренд' : 'Manufacturer'}</span>
              <input
                type="text"
                value={formState.manufacturer}
                onChange={(e) => setFormState((prev) => ({ ...prev, manufacturer: e.target.value }))}
                placeholder="Yara / Haifa / Ostchem"
                className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-sm focus:outline-none focus:border-emerald-600"
              />
            </label>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">
              <span className="block mb-1">{loc === 'uk' ? 'Вміст хлору (Cl)' : loc === 'es' ? 'Contenido de cloro (Cl)' : 'Chloride (Cl)'}</span>
              <select
                value={formState.containsChloride ? 'yes' : 'no'}
                onChange={(e) => setFormState((prev) => ({ ...prev, containsChloride: e.target.value === 'yes' }))}
                className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-sm focus:outline-none focus:border-emerald-600"
              >
                <option value="no">{loc === 'uk' ? 'Безхлорне (без Cl)' : loc === 'es' ? 'Libre de cloro (sin Cl)' : 'Chloride-free (no Cl)'}</option>
                <option value="yes">{loc === 'uk' ? 'Хлорвмісне (містить Cl)' : loc === 'es' ? 'Con cloro (contiene Cl)' : 'Contains chloride (Cl)'}</option>
              </select>
            </label>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">
              <span className="block mb-1">{loc === 'uk' ? 'Розчинність' : 'Solubility'}</span>
              <input
                type="text"
                value={formState.solubility || ''}
                onChange={(e) => setFormState((prev) => ({ ...prev, solubility: e.target.value }))}
                placeholder="Наприклад: 350 г/л (20°C)"
                className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-sm focus:outline-none focus:border-emerald-600"
              />
            </label>
          </div>

          <div className="grid grid-cols-3 sm:grid-cols-6 gap-2.5">
            {(
              [
                ['n', 'N (%)'],
                ['p2o5', 'P₂O₅ (%)'],
                ['k2o', 'K₂O (%)'],
                ['cao', 'CaO (%)'],
                ['mgo', 'MgO (%)'],
                ['s', 'S (%)'],
              ] as const
            ).map(([key, label]) => (
              <label key={key} className="block text-xs font-medium text-slate-700 dark:text-slate-200">
                <span className="block mb-1">{label}</span>
                <input
                  type="number"
                  min="0"
                  max="100"
                  step="any"
                  value={formState.composition[key]}
                  onChange={(e) => updateComp(key, e.target.value)}
                  className="w-full px-2.5 py-1.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-sm tabular-nums focus:outline-none focus:border-emerald-600"
                />
              </label>
            ))}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-200 sm:col-span-2">
              <span className="block mb-1">{loc === 'uk' ? 'Примітка / Агрономічна особливість' : 'Notes'}</span>
              <input
                type="text"
                value={formState.notes || ''}
                onChange={(e) => setFormState((prev) => ({ ...prev, notes: e.target.value }))}
                className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-sm focus:outline-none focus:border-emerald-600"
              />
            </label>
            {onQuickSavePrice && (
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-200">
                <span className="block mb-1">{loc === 'uk' ? 'Ціна за 1 т' : 'Price per 1 t'}</span>
                <div className="flex gap-1.5">
                  <input
                    type="number"
                    min="0.01"
                    max="100000000"
                    step="any"
                    value={formPrice}
                    onChange={(e) => setFormPrice(e.target.value)}
                    placeholder={loc === 'uk' ? 'Необовʼязково' : 'Optional'}
                    className="flex-1 min-w-0 px-2.5 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-sm tabular-nums focus:outline-none focus:border-emerald-600"
                  />
                  <select
                    value={formCurrency}
                    onChange={(e) => setFormCurrency(e.target.value as CurrencyCode)}
                    className="px-2 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-xs font-semibold focus:outline-none focus:border-emerald-600"
                  >
                    <option value="UAH">₴</option>
                    <option value="USD">$</option>
                    <option value="EUR">€</option>
                  </select>
                </div>
              </label>
            )}
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setIsFormOpen(false)}
              className="px-4 py-2 text-sm font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800/70"
            >
              {loc === 'uk' ? 'Скасувати' : 'Cancel'}
            </button>
            <button
              type="submit"
              className="px-5 py-2 text-sm font-semibold text-white bg-emerald-600 rounded-lg hover:bg-emerald-700 transition-colors"
            >
              {loc === 'uk' ? 'Зберегти в базу' : 'Save'}
            </button>
          </div>
        </form>
      )}

      {/* Filter toolbar */}
      <div className="flex flex-col sm:flex-row gap-3">
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder={labels.searchPlaceholder}
          className="flex-1 px-3.5 py-2 text-sm bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800 rounded-lg focus:outline-none focus:border-emerald-600"
        />
        <select
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
          className="px-3 py-2 text-sm bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800 rounded-lg focus:outline-none focus:border-emerald-600"
        >
          <option value="all">{labels.allCategories}</option>
          {Object.entries(CATEGORY_LABELS).map(([k, v]) => (
            <option key={k} value={k}>
              {v[loc]}
            </option>
          ))}
        </select>
        <select
          value={methodFilter}
          onChange={(e) => setMethodFilter(e.target.value)}
          className="px-3 py-2 text-sm bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800 rounded-lg focus:outline-none focus:border-emerald-600"
        >
          <option value="all">{labels.allMethods}</option>
          {Object.entries(METHOD_LABELS).map(([k, v]) => (
            <option key={k} value={k}>
              {v[loc]}
            </option>
          ))}
        </select>
        <select
          value={chlorideFilter}
          onChange={(e) => setChlorideFilter(e.target.value as 'all' | 'chloride_free' | 'with_chloride')}
          className="px-3 py-2 text-sm bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800 rounded-lg focus:outline-none focus:border-emerald-600"
        >
          <option value="all">{loc === 'uk' ? 'Хлор: усі' : loc === 'es' ? 'Cloro: todos' : 'Chloride: all'}</option>
          <option value="chloride_free">{loc === 'uk' ? 'Лише безхлорні' : loc === 'es' ? 'Solo sin cloro' : 'Chloride-free only'}</option>
          <option value="with_chloride">{loc === 'uk' ? 'Лише хлорвмісні' : loc === 'es' ? 'Solo con cloro' : 'With chloride only'}</option>
        </select>
      </div>

      {priceSavedNotice && (
        <div className="px-3.5 py-2.5 text-xs font-semibold text-emerald-800 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/70 rounded-lg">
          {priceSavedNotice}
        </div>
      )}

      {/* Table */}
      <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-xl">
        <table className="min-w-full text-sm">
          <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-800">
            <tr>
              <th className="py-3 px-4 text-left font-semibold">{loc === 'uk' ? 'Добриво' : 'Fertilizer'}</th>
              <th className="py-3 px-3 text-left font-semibold">{loc === 'uk' ? 'Категорія / Внесення' : 'Type'}</th>
              <th className="py-3 px-2.5 text-right font-semibold">N</th>
              <th className="py-3 px-2.5 text-right font-semibold">P₂O₅</th>
              <th className="py-3 px-2.5 text-right font-semibold">K₂O</th>
              <th className="py-3 px-2.5 text-right font-semibold">CaO</th>
              <th className="py-3 px-2.5 text-right font-semibold">MgO</th>
              <th className="py-3 px-2.5 text-right font-semibold">S</th>
              <th className="py-3 px-3 text-center font-semibold">{loc === 'uk' ? 'Хлор (Cl)' : 'Cl'}</th>
              <th className="py-3 px-3 text-right font-semibold">{loc === 'uk' ? 'Ціна / т' : 'Price / t'}</th>
              <th className="py-3 px-3 text-left font-semibold">{loc === 'uk' ? 'Розчинність' : 'Solubility'}</th>
              <th className="py-3 px-3 text-right font-semibold">{loc === 'uk' ? 'Дії' : 'Actions'}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200 dark:divide-slate-800 tabular-nums">
            {filteredCatalog.length === 0 ? (
              <tr>
                <td colSpan={12} className="py-10 text-center text-slate-500 dark:text-slate-400">
                  {loc === 'uk' ? 'За вашим фільтром добрив не знайдено.' : 'No fertilizers found.'}
                </td>
              </tr>
            ) : (
              filteredCatalog.map((item) => {
                const priceRec = priceByFertId.get(item.id);
                const isEditingInlinePrice = inlinePriceFertId === item.id;
                return (
                  <tr key={item.id} className="hover:bg-slate-50/90 dark:hover:bg-slate-800/70">
                    <td className="py-3 px-4">
                      <div className="font-semibold text-slate-900 dark:text-slate-100">{item.name}</div>
                      <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        {item.manufacturer || '—'}
                        {item.notes ? ` · ${item.notes}` : ''}
                      </div>
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap">
                      <div className="text-slate-800 dark:text-slate-100 font-medium">{CATEGORY_LABELS[item.category][loc]}</div>
                      <div className="text-xs text-slate-500 dark:text-slate-400">
                        {FORM_LABELS[item.form][loc]} · {METHOD_LABELS[item.applicationMethod][loc]}
                      </div>
                    </td>
                    <td className="py-3 px-2.5 text-right font-medium text-slate-800 dark:text-slate-100">{item.composition.n || '—'}</td>
                    <td className="py-3 px-2.5 text-right font-medium text-slate-800 dark:text-slate-100">{item.composition.p2o5 || '—'}</td>
                    <td className="py-3 px-2.5 text-right font-medium text-slate-800 dark:text-slate-100">{item.composition.k2o || '—'}</td>
                    <td className="py-3 px-2.5 text-right font-medium text-slate-800 dark:text-slate-100">{item.composition.cao || '—'}</td>
                    <td className="py-3 px-2.5 text-right font-medium text-slate-800 dark:text-slate-100">{item.composition.mgo || '—'}</td>
                    <td className="py-3 px-2.5 text-right font-medium text-slate-800 dark:text-slate-100">{item.composition.s || '—'}</td>
                    <td className="py-3 px-3 text-center whitespace-nowrap">
                      {isChlorideFertilizer(item) ? (
                        <span className="inline-flex items-center px-2 py-0.5 rounded-md border border-amber-200 dark:border-amber-800/70 bg-amber-50 dark:bg-amber-950/40 text-[11px] font-semibold text-amber-800 dark:text-amber-300">
                          {loc === 'uk' ? 'Містить Cl' : loc === 'es' ? 'Con Cl' : 'Has Cl'}
                        </span>
                      ) : (
                        <span className="inline-flex items-center px-2 py-0.5 rounded-md border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50 dark:bg-emerald-950/40 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                          {loc === 'uk' ? 'Безхлорне' : loc === 'es' ? 'Sin Cl' : 'Cl-free'}
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-3 text-right whitespace-nowrap">
                      {isEditingInlinePrice ? (
                        <div
                          className="inline-flex items-center gap-1"
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              saveInlinePriceEdit(item);
                            } else if (e.key === 'Escape') {
                              e.preventDefault();
                              setInlinePriceFertId(null);
                            }
                          }}
                        >
                          <input
                            type="number"
                            min="0.01"
                            max="100000000"
                            step="any"
                            autoFocus
                            value={inlinePriceValue}
                            onChange={(e) => setInlinePriceValue(e.target.value)}
                            className="w-24 px-2 py-1 text-xs font-semibold text-right bg-white dark:bg-slate-900 border border-emerald-500 rounded focus:outline-none tabular-nums"
                          />
                          <select
                            value={inlinePriceCurrency}
                            onChange={(e) => setInlinePriceCurrency(e.target.value as CurrencyCode)}
                            className="px-1 py-1 text-xs bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded focus:outline-none"
                          >
                            <option value="UAH">₴</option>
                            <option value="USD">$</option>
                            <option value="EUR">€</option>
                          </select>
                          <button
                            type="button"
                            onClick={() => saveInlinePriceEdit(item)}
                            title={loc === 'uk' ? 'Зберегти ціну' : 'Save price'}
                            className="px-2 py-1 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded"
                          >
                            ✓
                          </button>
                          <button
                            type="button"
                            onClick={() => setInlinePriceFertId(null)}
                            title={loc === 'uk' ? 'Скасувати' : 'Cancel'}
                            className="px-1.5 py-1 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700 rounded"
                          >
                            ✕
                          </button>
                        </div>
                      ) : onQuickSavePrice ? (
                        <button
                          type="button"
                          onClick={() => startInlinePriceEdit(item)}
                          title={loc === 'uk' ? 'Натисніть, щоб змінити ціну' : 'Click to edit price'}
                          className="inline-flex items-center gap-1 px-2 py-1 text-xs font-semibold rounded hover:bg-emerald-50 dark:hover:bg-emerald-950/60 transition-colors group"
                        >
                          {priceRec ? (
                            <span className="text-slate-900 dark:text-slate-100 group-hover:text-emerald-700 dark:group-hover:text-emerald-300">
                              {priceRec.currentPricePerTon.toLocaleString('uk-UA')} {CURRENCY_SYMBOLS[priceRec.currency]}
                            </span>
                          ) : (
                            <span className="text-emerald-700 dark:text-emerald-400 font-medium">
                              {loc === 'uk' ? '+ Ціна' : '+ Price'}
                            </span>
                          )}
                        </button>
                      ) : priceRec ? (
                        <span className="font-semibold text-slate-900 dark:text-slate-100">
                          {priceRec.currentPricePerTon.toLocaleString('uk-UA')} {CURRENCY_SYMBOLS[priceRec.currency]}
                        </span>
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </td>
                    <td className="py-3 px-3 text-xs text-slate-600 dark:text-slate-300 max-w-[180px]">{item.solubility || '—'}</td>
                    <td className="py-3 px-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => openEditForm(item)}
                          className="px-2.5 py-1 text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/60 rounded"
                        >
                          {loc === 'uk' ? 'Редагувати' : 'Edit'}
                        </button>
                        <button
                          type="button"
                          onClick={() => onDelete(item.id)}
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
    </div>
  );
};
