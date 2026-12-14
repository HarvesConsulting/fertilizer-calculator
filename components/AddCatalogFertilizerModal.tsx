import React, { useEffect, useState } from 'react';
import type {
  FertilizerApplicationMethod,
  FertilizerCatalogItem,
  FertilizerCategory,
  FertilizerForm,
} from '../types';
import { Language } from '../i18n';
import { addFertilizerToCatalog, inferFertilizerCategory } from '../utils/catalogStorage';

export interface AddCatalogFertilizerModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSaved: (item: FertilizerCatalogItem) => void;
  role: 'basic' | 'starter';
  initialComposition?: Partial<FertilizerCatalogItem['composition']>;
  initialName?: string;
  mandatoryReason?: string;
  lang: Language;
}

const CATEGORY_LABELS: Record<FertilizerCategory, { uk: string; en: string; es: string }> = {
  complex: { uk: 'Комплексні NPK', en: 'Complex NPK', es: 'Complejos NPK' },
  nitrogen: { uk: 'Азотні', en: 'Nitrogen', es: 'Nitrogenados' },
  phosphorus: { uk: 'Фосфорні', en: 'Phosphorus', es: 'Fosforados' },
  potassium: { uk: 'Калійні', en: 'Potassium', es: 'Potásicos' },
  calcium_magnesium: { uk: 'Кальцій / Магній', en: 'Calcium / Magnesium', es: 'Calcio / Magnesio' },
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

function sanitizePct(val: unknown): number {
  const n = Number(val);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.min(100, Math.round(n * 100) / 100);
}

export const AddCatalogFertilizerModal: React.FC<AddCatalogFertilizerModalProps> = ({
  isOpen,
  onClose,
  onSaved,
  role,
  initialComposition,
  initialName = '',
  mandatoryReason,
  lang,
}) => {
  const loc: 'uk' | 'en' | 'es' = lang === 'uk' ? 'uk' : lang === 'es' ? 'es' : 'en';

  const [name, setName] = useState('');
  const [manufacturer, setManufacturer] = useState('');
  const [category, setCategory] = useState<FertilizerCategory>('complex');
  const [form, setForm] = useState<FertilizerForm>('granular');
  const [applicationMethod, setApplicationMethod] = useState<FertilizerApplicationMethod>('basic');
  const [composition, setComposition] = useState<FertilizerCatalogItem['composition']>({
    n: 0,
    p2o5: 0,
    k2o: 0,
    cao: 0,
    mgo: 0,
    s: 0,
  });
  const [containsChloride, setContainsChloride] = useState(false);
  const [solubility, setSolubility] = useState('');
  const [notes, setNotes] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const comp: FertilizerCatalogItem['composition'] = {
      n: sanitizePct(initialComposition?.n),
      p2o5: sanitizePct(initialComposition?.p2o5),
      k2o: sanitizePct(initialComposition?.k2o),
      cao: sanitizePct(initialComposition?.cao),
      mgo: sanitizePct(initialComposition?.mgo),
      s: sanitizePct(initialComposition?.s),
    };
    setName(initialName || '');
    setManufacturer('');
    setComposition(comp);
    setCategory(inferFertilizerCategory(comp));
    setForm('granular');
    setApplicationMethod(role === 'basic' ? 'basic' : 'both');
    setContainsChloride(false);
    setSolubility('');
    setNotes('');
    setErrorMsg(null);
  }, [isOpen, role, initialName, initialComposition?.n, initialComposition?.p2o5, initialComposition?.k2o, initialComposition?.cao, initialComposition?.mgo, initialComposition?.s]);

  if (!isOpen) return null;

  const updateComp = (key: keyof FertilizerCatalogItem['composition'], raw: string) => {
    const num = parseFloat(raw);
    setComposition((prev) => ({
      ...prev,
      [key]: Number.isNaN(num) ? 0 : Math.max(0, Math.min(100, num)),
    }));
    setErrorMsg(null);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = name.trim();
    const cleanManufacturer = manufacturer.trim();
    const hasNutrient =
      composition.n > 0 ||
      composition.p2o5 > 0 ||
      composition.k2o > 0 ||
      composition.cao > 0 ||
      composition.mgo > 0 ||
      composition.s > 0;

    if (!cleanName) {
      setErrorMsg(
        loc === 'uk'
          ? 'Вкажіть обовʼязкову назву добрива.'
          : loc === 'es'
            ? 'Ingrese el nombre obligatorio del fertilizante.'
            : 'Please enter the fertilizer name.'
      );
      return;
    }
    if (!cleanManufacturer) {
      setErrorMsg(
        loc === 'uk'
          ? 'Вкажіть обовʼязкову фірму-виробника добрива.'
          : loc === 'es'
            ? 'Ingrese el fabricante obligatorio del fertilizante.'
            : 'Please enter the fertilizer manufacturer.'
      );
      return;
    }
    if (!hasNutrient) {
      setErrorMsg(
        loc === 'uk'
          ? 'Вкажіть вміст хоча б одного елемента живлення (%) більше 0.'
          : loc === 'es'
            ? 'Indique al menos un nutriente (%) mayor que 0.'
            : 'Please enter at least one nutrient percentage greater than 0.'
      );
      return;
    }

    const created = addFertilizerToCatalog({
      name: cleanName,
      manufacturer: cleanManufacturer,
      category,
      form,
      applicationMethod,
      composition,
      containsChloride,
      solubility: solubility.trim() || undefined,
      notes: notes.trim() || undefined,
      isCustom: true,
    });
    onSaved(created);
  };

  const roleTitle =
    role === 'basic'
      ? loc === 'uk'
        ? 'Нове основне добриво — внесення в базу'
        : loc === 'es'
          ? 'Nuevo fertilizante de fondo — guardar en catálogo'
          : 'New Basic Fertilizer — Add to Database'
      : loc === 'uk'
        ? 'Нове стартове добриво — внесення в базу'
        : loc === 'es'
          ? 'Nuevo fertilizante arrancador — guardar en catálogo'
          : 'New Starter Fertilizer — Add to Database';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="add-catalog-fert-title"
    >
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xl w-full max-w-2xl overflow-hidden my-auto">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-start justify-between gap-3 bg-slate-50/70 dark:bg-slate-800/45">
          <div>
            <h3 id="add-catalog-fert-title" className="text-base font-bold text-slate-900 dark:text-slate-100">
              {roleTitle}
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">
              {mandatoryReason ||
                (loc === 'uk'
                  ? 'Заповніть характеристики добрива — воно автоматично збережеться в базу всіх добрив і стане доступним для вибору в усіх господарствах.'
                  : loc === 'es'
                    ? 'Complete las características del fertilizante para guardarlo en el catálogo.'
                    : 'Fill in all fertilizer details to save it to the shared fertilizer database.')}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 text-lg leading-none px-1.5 py-0.5 rounded"
            aria-label={loc === 'uk' ? 'Закрити' : 'Close'}
          >
            ✕
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          {errorMsg && (
            <div className="p-3 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/70 text-xs font-medium text-rose-800 dark:text-rose-300">
              {errorMsg}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
              <span className="block mb-1">
                {loc === 'uk' ? 'Назва добрива' : loc === 'es' ? 'Nombre del fertilizante' : 'Fertilizer Name'}{' '}
                <span className="text-rose-600 dark:text-rose-400">*</span>
              </span>
              <input
                type="text"
                required
                autoFocus
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                  setErrorMsg(null);
                }}
                placeholder={loc === 'uk' ? 'Напр., Поліфоска 6, YaraMila Complex...' : 'e.g., Polifoska 6, YaraMila...'}
                className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-sm font-medium text-slate-900 dark:text-slate-100 focus:outline-none focus:border-emerald-600"
              />
            </label>

            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
              <span className="block mb-1">
                {loc === 'uk' ? 'Фірма-виробник' : loc === 'es' ? 'Fabricante' : 'Manufacturer'}{' '}
                <span className="text-rose-600 dark:text-rose-400">*</span>
              </span>
              <input
                type="text"
                required
                value={manufacturer}
                onChange={(e) => {
                  setManufacturer(e.target.value);
                  setErrorMsg(null);
                }}
                placeholder={loc === 'uk' ? 'Напр., Yara, Grupa Azoty, Ostchem...' : 'e.g., Yara, Haifa, EuroChem...'}
                className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-sm font-medium text-slate-900 dark:text-slate-100 focus:outline-none focus:border-emerald-600"
              />
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
              <span className="block mb-1">
                {loc === 'uk' ? 'Категорія' : loc === 'es' ? 'Categoría' : 'Category'} <span className="text-rose-600 dark:text-rose-400">*</span>
              </span>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as FertilizerCategory)}
                className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:border-emerald-600"
              >
                {(Object.keys(CATEGORY_LABELS) as FertilizerCategory[]).map((cat) => (
                  <option key={cat} value={cat}>
                    {CATEGORY_LABELS[cat][loc]}
                  </option>
                ))}
              </select>
            </label>

            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
              <span className="block mb-1">
                {loc === 'uk' ? 'Фізична форма' : loc === 'es' ? 'Forma física' : 'Physical Form'} <span className="text-rose-600 dark:text-rose-400">*</span>
              </span>
              <select
                value={form}
                onChange={(e) => setForm(e.target.value as FertilizerForm)}
                className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:border-emerald-600"
              >
                {(Object.keys(FORM_LABELS) as FertilizerForm[]).map((f) => (
                  <option key={f} value={f}>
                    {FORM_LABELS[f][loc]}
                  </option>
                ))}
              </select>
            </label>

            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
              <span className="block mb-1">
                {loc === 'uk' ? 'Спосіб внесення' : loc === 'es' ? 'Método de aplicación' : 'Application Method'}{' '}
                <span className="text-rose-600 dark:text-rose-400">*</span>
              </span>
              <select
                value={applicationMethod}
                onChange={(e) => setApplicationMethod(e.target.value as FertilizerApplicationMethod)}
                className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:border-emerald-600"
              >
                {(Object.keys(METHOD_LABELS) as FertilizerApplicationMethod[]).map((m) => (
                  <option key={m} value={m}>
                    {METHOD_LABELS[m][loc]}
                  </option>
                ))}
              </select>
            </label>

            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
              <span className="block mb-1">
                {loc === 'uk' ? 'Вміст хлору (Cl)' : loc === 'es' ? 'Cloro (Cl)' : 'Chloride (Cl)'}{' '}
                <span className="text-rose-600 dark:text-rose-400">*</span>
              </span>
              <select
                value={containsChloride ? 'yes' : 'no'}
                onChange={(e) => setContainsChloride(e.target.value === 'yes')}
                className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:border-emerald-600"
              >
                <option value="no">{loc === 'uk' ? 'Безхлорне (без Cl)' : loc === 'es' ? 'Sin cloro (Cl-free)' : 'Chloride-free (no Cl)'}</option>
                <option value="yes">{loc === 'uk' ? 'Хлорвмісне (містить Cl)' : loc === 'es' ? 'Con cloro (Cl)' : 'Contains chloride (Cl)'}</option>
              </select>
            </label>
          </div>

          <div>
            <span className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1.5">
              {loc === 'uk' ? 'Хімічний склад (% діючої речовини)' : loc === 'es' ? 'Composición química (%)' : 'Chemical Composition (%)'}{' '}
              <span className="text-rose-600 dark:text-rose-400">*</span>
            </span>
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
                <label key={key} className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 text-center">
                  <span className="block mb-1">{label}</span>
                  <input
                    type="number"
                    min="0"
                    max="100"
                    step="any"
                    value={composition[key]}
                    onChange={(e) => updateComp(key, e.target.value)}
                    className="w-full px-2 py-1.5 bg-slate-50 dark:bg-slate-800/60 border border-slate-300 dark:border-slate-700 rounded-lg text-center text-sm font-semibold tabular-nums focus:outline-none focus:bg-white dark:focus:bg-slate-900 focus:border-emerald-600"
                  />
                </label>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
              <span className="block mb-1">
                {loc === 'uk' ? 'Розчинність' : loc === 'es' ? 'Solubilidad' : 'Solubility'}
              </span>
              <input
                type="text"
                value={solubility}
                onChange={(e) => setSolubility(e.target.value)}
                placeholder={loc === 'uk' ? 'Напр., гранульоване / 350 г/л (20°C)' : 'e.g., granular / 350 g/L'}
                className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:border-emerald-600"
              />
            </label>

            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
              <span className="block mb-1">
                {loc === 'uk' ? 'Примітка / особливості' : loc === 'es' ? 'Notas' : 'Notes'}
              </span>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder={loc === 'uk' ? 'Безхлорне, з мікроелементами тощо' : 'Chloride-free, micronutrients, etc.'}
                className="w-full px-3 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:border-emerald-600"
              />
            </label>
          </div>

          <div className="flex justify-end gap-2.5 pt-3 border-t border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-sm font-semibold text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800/70 transition-colors"
            >
              {loc === 'uk' ? 'Скасувати' : loc === 'es' ? 'Cancelar' : 'Cancel'}
            </button>
            <button
              type="submit"
              className="px-5 py-2 text-sm font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg transition-colors"
            >
              {loc === 'uk'
                ? 'Зберегти в базу добрив'
                : loc === 'es'
                  ? 'Guardar en el catálogo'
                  : 'Save to Fertilizer Database'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
