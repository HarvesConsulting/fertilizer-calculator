import {
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import type {
  CompatibilityRule,
  CurrencyCode,
  FarmProfile,
  FertilizerCatalogItem,
  FertilizerPriceItem,
  FertilizerStockItem,
  PriceSourceType,
  SavedReport,
  SavedSoilAnalysis,
  StockMovement,
} from '../types';
import {
  DB_STORAGE_KEYS,
  INITIAL_COMPATIBILITY_RULES,
  INITIAL_FERTILIZER_CATALOG,
  INITIAL_PRICE_ITEMS,
  loadFromDbStorage,
  saveToDbStorage,
} from '../data/fertilizerDatabases';
import { isValidSoilTypeId } from './soilMineralization';
import {
  DEFAULT_FARM_ID,
  getFarmMovementsStorageKey,
  getFarmReportsStorageKey,
  getFarmSoilAnalysesStorageKey,
  getFarmStockStorageKey,
  loadActiveFarmId,
  loadFarmMovements,
  loadFarmProfiles,
  loadFarmReports,
  ensureDefaultSoilAnalysesSeeded,
  loadFarmSoilAnalyses,
  loadFarmStock,
  saveActiveFarmId,
  saveFarmMovements,
  saveFarmProfiles,
  saveFarmReports,
  saveFarmSoilAnalyses,
  saveFarmStock,
} from './farmProfiles';
import {
  CROP_REFERENCE_STORAGE_KEY,
  loadCropReferenceStorage,
  saveCropReferenceStorage,
  type CropReferenceStorageData,
} from './cropReferenceStorage';
import type { Language } from '../i18n';

export const CLOUD_SYNC_EVENT = 'agro-cloud-sync-updated';

const VALID_LANGUAGES = new Set<Language>(['en', 'uk', 'es', 'pt', 'fr', 'kk', 'sw']);
const VALID_CURRENCIES = new Set<CurrencyCode>(['UAH', 'USD', 'EUR']);
const VALID_CATEGORIES = new Set<FertilizerCatalogItem['category']>([
  'nitrogen',
  'phosphorus',
  'potassium',
  'complex',
  'calcium_magnesium',
  'water_soluble',
  'amendment',
]);
const VALID_APP_METHODS = new Set<FertilizerCatalogItem['applicationMethod']>([
  'basic',
  'fertigation',
  'both',
]);
const VALID_FORMS = new Set<FertilizerCatalogItem['form']>([
  'granular',
  'crystalline',
  'liquid',
  'powder',
]);
const VALID_COMPAT_STATUS = new Set<CompatibilityRule['status']>([
  'compatible',
  'caution',
  'incompatible',
]);

// Track known existing Firestore document paths so updates preserve createdAt cleanly
const knownDocPaths = new Set<string>();

// Serialize writes targeting the exact same document path to prevent create/create races
const pathWriteQueues = new Map<string, Promise<void>>();

async function runSerializedForPath(
  fullPath: string,
  task: () => Promise<void>
): Promise<void> {
  const prev = pathWriteQueues.get(fullPath) || Promise.resolve();
  const next = prev.catch(() => undefined).then(task);
  pathWriteQueues.set(fullPath, next);
  try {
    await next;
  } finally {
    if (pathWriteQueues.get(fullPath) === next) {
      pathWriteQueues.delete(fullPath);
    }
  }
}

export function clearCloudSyncCache(): void {
  knownDocPaths.clear();
}

export function sanitizeDocId(rawId: string, prefix = 'doc'): string {
  const cleaned = String(rawId || '')
    .trim()
    .replace(/[^a-zA-Z0-9_\-]/g, '_')
    .replace(/_+/g, '_')
    .slice(0, 120);
  if (cleaned.length > 0 && /^[a-zA-Z0-9_\-]+$/.test(cleaned)) {
    return cleaned;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function clampString(value: unknown, maxLen: number, fallback = ''): string {
  const str = typeof value === 'string' ? value.trim() : fallback;
  return str.slice(0, maxLen);
}

function clampNumber(value: unknown, min: number, max: number, fallback: number): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, num));
}

function stripUndefinedDeep<T>(value: T): T {
  if (value === null || value === undefined) return value;
  if (typeof value === 'number') {
    return (Number.isFinite(value) ? value : 0) as unknown as T;
  }
  if (Array.isArray(value)) {
    return value
      .filter((item) => item !== undefined)
      .map((item) => stripUndefinedDeep(item)) as unknown as T;
  }
  if (typeof value === 'object') {
    const proto = Object.getPrototypeOf(value);
    if (proto !== Object.prototype && proto !== null) {
      return value;
    }
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined) {
        out[k] = stripUndefinedDeep(v);
      }
    }
    return out as T;
  }
  return value;
}

function notifyCloudSyncUpdated(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(CLOUD_SYNC_EVENT));
  }
}

async function upsertDoc(
  pathSegments: string[],
  createFields: Record<string, unknown>,
  updateFields: Record<string, unknown>
): Promise<void> {
  if (!db) return;
  const fullPath = pathSegments.join('/');

  await runSerializedForPath(fullPath, async () => {
    if (!db) return;
    const ref = doc(db, fullPath);
    const existsLocally = knownDocPaths.has(fullPath);

    if (existsLocally) {
      try {
        await updateDoc(ref, {
          ...stripUndefinedDeep(updateFields),
          updatedAt: serverTimestamp(),
        });
        return;
      } catch (err: any) {
        const code = String(err?.code || '');
        if (code === 'not-found') {
          knownDocPaths.delete(fullPath);
        } else if (code === 'permission-denied') {
          // If the doc was deleted remotely while cached locally, updateDoc evaluates
          // resource.data == null and returns permission-denied instead of not-found.
          let stillExists = true;
          try {
            const snap = await getDoc(ref);
            stillExists = snap.exists();
          } catch {
            stillExists = true;
          }
          if (!stillExists) {
            knownDocPaths.delete(fullPath);
          } else {
            handleFirestoreError(err, OperationType.UPDATE, fullPath);
          }
        } else {
          handleFirestoreError(err, OperationType.UPDATE, fullPath);
        }
      }
    }

    let existsRemotely = false;
    try {
      const snap = await getDoc(ref);
      existsRemotely = snap.exists();
    } catch (err) {
      handleFirestoreError(err, OperationType.GET, fullPath);
    }

    if (existsRemotely) {
      knownDocPaths.add(fullPath);
      try {
        await updateDoc(ref, {
          ...stripUndefinedDeep(updateFields),
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, fullPath);
      }
    } else {
      try {
        await setDoc(ref, {
          ...stripUndefinedDeep(createFields),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        knownDocPaths.add(fullPath);
      } catch (err: any) {
        // If another tab or rapid write already created this doc, Firestore evaluates
        // setDoc as an update and denies createdAt mutation; recover via updateDoc.
        const code = String(err?.code || '');
        if (code === 'permission-denied') {
          try {
            const recheck = await getDoc(ref);
            if (recheck.exists()) {
              knownDocPaths.add(fullPath);
              await updateDoc(ref, {
                ...stripUndefinedDeep(updateFields),
                updatedAt: serverTimestamp(),
              });
              return;
            }
          } catch {
            // Fall through to structured error reporting below
          }
        }
        handleFirestoreError(err, OperationType.CREATE, fullPath);
      }
    }
  });
}

// --- Serializers & Deserializers aligned with firebase-blueprint.json & firestore.rules ---

function buildFarmPayloads(uid: string, farm: FarmProfile) {
  const farmId = sanitizeDocId(farm.id, 'farm');
  const name = clampString(farm.name, 120, 'Основне господарство') || 'Основне господарство';
  const createdIso = clampString(farm.createdAt, 40, new Date().toISOString()) || new Date().toISOString();

  const updateFields: Record<string, unknown> = { name };
  if (farm.region && farm.region.trim()) {
    updateFields.region = clampString(farm.region, 120);
  }
  if (farm.notes && farm.notes.trim()) {
    updateFields.notes = clampString(farm.notes, 500);
  }

  const createFields: Record<string, unknown> = {
    ownerId: uid,
    id: farmId,
    createdIso,
    ...updateFields,
  };

  return { farmId, createFields, updateFields };
}

function docToFarmProfile(data: Record<string, any>, fallbackId: string): FarmProfile {
  return {
    id: typeof data.id === 'string' && data.id ? data.id : fallbackId,
    name: typeof data.name === 'string' && data.name ? data.name : 'Основне господарство',
    region: typeof data.region === 'string' && data.region ? data.region : undefined,
    notes: typeof data.notes === 'string' && data.notes ? data.notes : undefined,
    createdAt: typeof data.createdIso === 'string' && data.createdIso ? data.createdIso : new Date().toISOString(),
  };
}

function buildReportPayloads(uid: string, farmIdRaw: string, report: SavedReport) {
  const farmId = sanitizeDocId(farmIdRaw, 'farm');
  const reportId = sanitizeDocId(report.id, 'rep');
  const calcType =
    report.calculationType === 'fertigation' || report.calculationType === 'full'
      ? report.calculationType
      : 'basic';
  const derivedTitle = [report.formData?.fieldName, report.formData?.culture]
    .filter((s) => typeof s === 'string' && s.trim())
    .join(' — ');
  const updateFields: Record<string, unknown> = {
    savedAt: clampString(report.timestamp, 60, new Date().toISOString()) || new Date().toISOString(),
    title: clampString(derivedTitle || 'Розрахунок', 200, 'Розрахунок') || 'Розрахунок',
    calculationType: calcType,
    formData: stripUndefinedDeep(report.formData || {}),
    results: stripUndefinedDeep(report.results || {}),
    fertilizerSelections: stripUndefinedDeep({
      springFertilizer: report.springFertilizer,
      nitrogenFertilizer: report.nitrogenFertilizer,
      potassiumFertilizer: report.potassiumFertilizer,
      basicFertilizers: report.basicFertilizers || {},
      selectedAmendment: report.selectedAmendment || '',
      complexFertilizer: report.complexFertilizer,
      springFertilizerRate: report.springFertilizerRate ?? null,
      fertigationRates: report.fertigationRates,
      manualMode: report.manualMode,
      fertigationRatios: report.fertigationRatios,
    }),
  };
  const createFields: Record<string, unknown> = {
    ownerId: uid,
    farmId,
    id: reportId,
    ...updateFields,
  };
  return { farmId, reportId, createFields, updateFields };
}

function docToSavedReport(data: Record<string, any>, fallbackId: string): SavedReport {
  const sel = (data.fertilizerSelections || {}) as Record<string, any>;
  const calcType: SavedReport['calculationType'] =
    data.calculationType === 'fertigation' || data.calculationType === 'full'
      ? data.calculationType
      : 'basic';
  return {
    id: typeof data.id === 'string' && data.id ? data.id : fallbackId,
    timestamp: typeof data.savedAt === 'string' && data.savedAt ? data.savedAt : new Date().toISOString(),
    formData: (data.formData || {}) as SavedReport['formData'],
    results: (data.results || {}) as SavedReport['results'],
    calculationType: calcType,
    springFertilizer: (sel.springFertilizer || {
      n: '',
      p: '',
      k: '',
      ca: '',
      mg: '',
      enabled: false,
    }) as SavedReport['springFertilizer'],
    nitrogenFertilizer:
      typeof sel.nitrogenFertilizer === 'string' ? sel.nitrogenFertilizer : 'ammonium-nitrate',
    potassiumFertilizer:
      typeof sel.potassiumFertilizer === 'string' ? sel.potassiumFertilizer : undefined,
    basicFertilizers: (sel.basicFertilizers || {}) as SavedReport['basicFertilizers'],
    selectedAmendment: typeof sel.selectedAmendment === 'string' ? sel.selectedAmendment : '',
    complexFertilizer: sel.complexFertilizer as SavedReport['complexFertilizer'],
    springFertilizerRate:
      typeof sel.springFertilizerRate === 'number' ? sel.springFertilizerRate : null,
    fertigationRates: sel.fertigationRates as SavedReport['fertigationRates'],
    manualMode: typeof sel.manualMode === 'boolean' ? sel.manualMode : undefined,
    fertigationRatios: sel.fertigationRatios as SavedReport['fertigationRatios'],
  };
}

function buildStockPayloads(uid: string, farmIdRaw: string, item: FertilizerStockItem) {
  const farmId = sanitizeDocId(farmIdRaw, 'farm');
  const stockId = sanitizeDocId(item.id, 'stock');
  const updateFields: Record<string, unknown> = {
    fertilizerId: clampString(item.fertilizerId, 120, 'urea') || 'urea',
    warehouse: clampString(item.warehouse, 120, 'Склад') || 'Склад',
    quantityKg: clampNumber(item.quantityKg, 0, 100000000, 0),
    minThresholdKg: clampNumber(item.minThresholdKg, 0, 100000000, 0),
    updatedIso: clampString(item.updatedAt, 40, new Date().toISOString()) || new Date().toISOString(),
  };
  if (item.batchNumber?.trim()) updateFields.batchNumber = clampString(item.batchNumber, 80);
  if (item.notes?.trim()) updateFields.notes = clampString(item.notes, 400);

  const createFields: Record<string, unknown> = {
    ownerId: uid,
    farmId,
    id: stockId,
    ...updateFields,
  };
  return { farmId, stockId, createFields, updateFields };
}

function docToStockItem(data: Record<string, any>, fallbackId: string): FertilizerStockItem {
  return {
    id: typeof data.id === 'string' && data.id ? data.id : fallbackId,
    fertilizerId: String(data.fertilizerId || ''),
    warehouse: String(data.warehouse || ''),
    quantityKg: Number(data.quantityKg) || 0,
    minThresholdKg: Number(data.minThresholdKg) || 0,
    batchNumber: typeof data.batchNumber === 'string' ? data.batchNumber : undefined,
    notes: typeof data.notes === 'string' ? data.notes : undefined,
    updatedAt: typeof data.updatedIso === 'string' ? data.updatedIso : new Date().toISOString(),
  };
}

function buildMovementPayload(uid: string, farmIdRaw: string, movement: StockMovement) {
  const farmId = sanitizeDocId(farmIdRaw, 'farm');
  const movementId = sanitizeDocId(movement.id, 'mov');
  const movType: StockMovement['type'] =
    movement.type === 'out' || movement.type === 'adjustment' ? movement.type : 'in';
  const createFields: Record<string, unknown> = {
    ownerId: uid,
    farmId,
    id: movementId,
    stockId: clampString(movement.stockId, 128, 'stock') || 'stock',
    fertilizerName: clampString(movement.fertilizerName, 160, 'Добриво') || 'Добриво',
    warehouse: clampString(movement.warehouse, 120, 'Склад') || 'Склад',
    type: movType,
    amountKg: clampNumber(movement.amountKg, 0.001, 100000000, 1),
    date: clampString(movement.date, 40, new Date().toISOString()) || new Date().toISOString(),
  };
  if (movement.comment?.trim()) {
    createFields.comment = clampString(movement.comment, 400);
  }
  return { farmId, movementId, createFields };
}

function docToStockMovement(data: Record<string, any>, fallbackId: string): StockMovement {
  const movType: StockMovement['type'] =
    data.type === 'out' || data.type === 'adjustment' ? data.type : 'in';
  return {
    id: typeof data.id === 'string' && data.id ? data.id : fallbackId,
    stockId: String(data.stockId || ''),
    fertilizerName: String(data.fertilizerName || ''),
    warehouse: String(data.warehouse || ''),
    type: movType,
    amountKg: Number(data.amountKg) || 0,
    date: typeof data.date === 'string' ? data.date : new Date().toISOString(),
    comment: typeof data.comment === 'string' ? data.comment : undefined,
  };
}

function buildSoilAnalysisPayloads(uid: string, farmIdRaw: string, item: SavedSoilAnalysis) {
  const farmId = sanitizeDocId(farmIdRaw, 'farm');
  const soilId = sanitizeDocId(item.id, 'soil');
  const asCleanString = (val: unknown, maxLen: number, fallback = ''): string => {
    if (typeof val === 'string') return val.trim().slice(0, maxLen);
    if (typeof val === 'number' && Number.isFinite(val)) return String(val).slice(0, maxLen);
    return fallback.slice(0, maxLen);
  };

  const soilHistory = Array.isArray(item.soilHistory)
    ? item.soilHistory
        .filter((h): h is NonNullable<typeof h> => Boolean(h && typeof h === 'object'))
        .slice(0, 30)
        .map((h, i) => ({
          id: asCleanString(h.id || `sh-${i}`, 80, `sh-${i}`) || `sh-${i}`,
          year: Math.max(1990, Math.min(2100, Math.round(Number(h.year) || new Date().getFullYear()))),
          recordedAt: asCleanString(h.recordedAt, 40, new Date().toISOString()) || new Date().toISOString(),
          ph: asCleanString(h.ph, 24, ''),
          cec: asCleanString(h.cec, 24, ''),
          nitrogenAnalysis: asCleanString(h.nitrogenAnalysis, 24, ''),
          phosphorus: asCleanString(h.phosphorus, 24, ''),
          potassium: asCleanString(h.potassium, 24, ''),
          calcium: asCleanString(h.calcium, 24, ''),
          magnesium: asCleanString(h.magnesium, 24, ''),
          ...(h.notes ? { notes: asCleanString(h.notes, 200, '') } : {}),
        }))
    : [];
  const cropHistory = Array.isArray(item.cropHistory)
    ? item.cropHistory
        .filter((c): c is NonNullable<typeof c> => Boolean(c && typeof c === 'object'))
        .slice(0, 50)
        .map((c, i) => ({
          id: asCleanString(c.id || `ch-${i}`, 80, `ch-${i}`) || `ch-${i}`,
          year: Math.max(1990, Math.min(2100, Math.round(Number(c.year) || new Date().getFullYear()))),
          culture: asCleanString(c.culture, 120, ''),
          ...(c.hybridName ? { hybridName: asCleanString(c.hybridName, 120, '') } : {}),
          ...(c.fieldArea ? { fieldArea: asCleanString(c.fieldArea, 24, '') } : {}),
          ...(c.sowingDate ? { sowingDate: asCleanString(c.sowingDate, 40, '') } : {}),
          ...(c.plannedYield ? { plannedYield: asCleanString(c.plannedYield, 24, '') } : {}),
          recordedAt: asCleanString(c.recordedAt, 40, new Date().toISOString()) || new Date().toISOString(),
        }))
    : [];

  const optionalStrings: Record<string, string> = {
    fieldArea: asCleanString(item.fieldArea, 24, ''),
    currentCulture: asCleanString(item.currentCulture, 120, ''),
    hybridName: asCleanString(item.hybridName, 120, ''),
    sowingDate: asCleanString(item.sowingDate, 40, ''),
    organicMatter: asCleanString(item.organicMatter, 24, ''),
    weatherLocation: asCleanString(item.weatherLocation, 160, ''),
    weatherLat: asCleanString(item.weatherLat, 24, ''),
    weatherLon: asCleanString(item.weatherLon, 24, ''),
    boron: asCleanString(item.boron, 24, ''),
    zinc: asCleanString(item.zinc, 24, ''),
    manganese: asCleanString(item.manganese, 24, ''),
    copper: asCleanString(item.copper, 24, ''),
    iron: asCleanString(item.iron, 24, ''),
    sulfur: asCleanString(item.sulfur, 24, ''),
    molybdenum: asCleanString(item.molybdenum, 24, ''),
    baseSatK: asCleanString(item.baseSatK, 24, ''),
    baseSatCa: asCleanString(item.baseSatCa, 24, ''),
    baseSatMg: asCleanString(item.baseSatMg, 24, ''),
  };

  const requiredCoreFields: Record<string, unknown> = {
    fieldName: asCleanString(item.fieldName, 120, 'Поле') || 'Поле',
    ...(isValidSoilTypeId(item.soilType) ? { soilType: item.soilType } : {}),
    nitrogenAnalysis: asCleanString(item.nitrogenAnalysis, 24, '0') || '0',
    phosphorus: asCleanString(item.phosphorus, 24, '0') || '0',
    potassium: asCleanString(item.potassium, 24, '0') || '0',
    calcium: asCleanString(item.calcium, 24, '0') || '0',
    magnesium: asCleanString(item.magnesium, 24, '0') || '0',
    ph: asCleanString(item.ph, 24, '7.0') || '7.0',
    cec: asCleanString(item.cec, 24, '15') || '15',
    soilHistory,
    cropHistory,
    updatedIso: asCleanString(item.updatedAt, 40, new Date().toISOString()) || new Date().toISOString(),
  };

  const compactOptionalCreateFields: Record<string, string> = {};
  const compactOptionalUpdateFields: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(optionalStrings)) {
    if (val !== '') {
      compactOptionalCreateFields[key] = val;
      compactOptionalUpdateFields[key] = val;
    } else {
      compactOptionalUpdateFields[key] = deleteField();
    }
  }

  const updateFields: Record<string, unknown> = {
    ...requiredCoreFields,
    ...compactOptionalUpdateFields,
  };

  const createFields: Record<string, unknown> = {
    ownerId: uid,
    farmId,
    id: soilId,
    ...requiredCoreFields,
    ...compactOptionalCreateFields,
  };
  return { farmId, soilId, createFields, updateFields };
}

function docToSoilAnalysis(data: Record<string, any>, fallbackId: string): SavedSoilAnalysis {
  return {
    id: typeof data.id === 'string' && data.id ? data.id : fallbackId,
    fieldName: String(data.fieldName || ''),
    fieldArea: typeof data.fieldArea === 'string' ? data.fieldArea : '',
    currentCulture: typeof data.currentCulture === 'string' ? data.currentCulture : '',
    hybridName: typeof data.hybridName === 'string' ? data.hybridName : '',
    sowingDate: typeof data.sowingDate === 'string' ? data.sowingDate : '',
    soilType: isValidSoilTypeId(data.soilType) ? data.soilType : undefined,
    organicMatter: typeof data.organicMatter === 'string' ? data.organicMatter : '',
    weatherLocation: typeof data.weatherLocation === 'string' ? data.weatherLocation : '',
    weatherLat: typeof data.weatherLat === 'string' ? data.weatherLat : '',
    weatherLon: typeof data.weatherLon === 'string' ? data.weatherLon : '',
    nitrogenAnalysis: String(data.nitrogenAnalysis ?? ''),
    phosphorus: String(data.phosphorus ?? ''),
    potassium: String(data.potassium ?? ''),
    calcium: String(data.calcium ?? ''),
    magnesium: String(data.magnesium ?? ''),
    ph: String(data.ph ?? ''),
    cec: String(data.cec ?? ''),
    boron: typeof data.boron === 'string' ? data.boron : '',
    zinc: typeof data.zinc === 'string' ? data.zinc : '',
    manganese: typeof data.manganese === 'string' ? data.manganese : '',
    copper: typeof data.copper === 'string' ? data.copper : '',
    iron: typeof data.iron === 'string' ? data.iron : '',
    sulfur: typeof data.sulfur === 'string' ? data.sulfur : '',
    molybdenum: typeof data.molybdenum === 'string' ? data.molybdenum : '',
    baseSatK: typeof data.baseSatK === 'string' ? data.baseSatK : '',
    baseSatCa: typeof data.baseSatCa === 'string' ? data.baseSatCa : '',
    baseSatMg: typeof data.baseSatMg === 'string' ? data.baseSatMg : '',
    soilHistory: Array.isArray(data.soilHistory) ? data.soilHistory : [],
    cropHistory: Array.isArray(data.cropHistory) ? data.cropHistory : [],
    updatedAt: typeof data.updatedIso === 'string' && data.updatedIso ? data.updatedIso : new Date().toISOString(),
  };
}

function buildPricePayloads(uid: string, item: FertilizerPriceItem) {
  const priceId = sanitizeDocId(item.id, 'price');
  const currency: CurrencyCode = VALID_CURRENCIES.has(item.currency) ? item.currency : 'UAH';
  const sourceType: PriceSourceType = item.sourceType === 'web_parsed' ? 'web_parsed' : 'manual';
  const priceDate = clampString(item.updatedAt, 40, new Date().toISOString().slice(0, 10)) || new Date().toISOString().slice(0, 10);
  const currentPricePerTon = clampNumber(item.currentPricePerTon, 0.01, 100000000, 1);

  const history = (Array.isArray(item.history) ? item.history : [])
    .slice(-100)
    .map((pt) =>
      stripUndefinedDeep({
        date: clampString(pt.date, 40, priceDate) || priceDate,
        price: clampNumber(pt.price, 0.01, 100000000, currentPricePerTon),
        supplier: pt.supplier ? clampString(pt.supplier, 160) : undefined,
        sourceType: pt.sourceType === 'web_parsed' ? 'web_parsed' : 'manual',
        sourceUrl: pt.sourceUrl ? clampString(pt.sourceUrl, 2048) : undefined,
        packagingInfo: pt.packagingInfo ? clampString(pt.packagingInfo, 200) : undefined,
      })
    );

  const updateFields: Record<string, unknown> = {
    fertilizerId: clampString(item.fertilizerId, 120, 'urea') || 'urea',
    supplier: clampString(item.supplier, 160, 'Постачальник') || 'Постачальник',
    currency,
    currentPricePerTon,
    priceDate,
    sourceType,
    history,
  };
  if (item.sourceUrl?.trim()) updateFields.sourceUrl = clampString(item.sourceUrl, 2048);
  if (item.sourceTitle?.trim()) updateFields.sourceTitle = clampString(item.sourceTitle, 240);
  if (item.packagingInfo?.trim()) updateFields.packagingInfo = clampString(item.packagingInfo, 200);
  if (item.lastParsedAt?.trim()) updateFields.lastParsedAt = clampString(item.lastParsedAt, 60);
  if (item.notes?.trim()) updateFields.notes = clampString(item.notes, 500);

  const createFields: Record<string, unknown> = {
    ownerId: uid,
    id: priceId,
    ...updateFields,
  };
  return { priceId, createFields, updateFields };
}

function docToPriceItem(data: Record<string, any>, fallbackId: string): FertilizerPriceItem {
  const currency: CurrencyCode = VALID_CURRENCIES.has(data.currency) ? data.currency : 'UAH';
  const sourceType: PriceSourceType = data.sourceType === 'web_parsed' ? 'web_parsed' : 'manual';
  return {
    id: typeof data.id === 'string' && data.id ? data.id : fallbackId,
    fertilizerId: String(data.fertilizerId || ''),
    supplier: String(data.supplier || ''),
    currency,
    currentPricePerTon: Number(data.currentPricePerTon) || 0,
    updatedAt: typeof data.priceDate === 'string' ? data.priceDate : new Date().toISOString().slice(0, 10),
    sourceType,
    sourceUrl: typeof data.sourceUrl === 'string' ? data.sourceUrl : undefined,
    sourceTitle: typeof data.sourceTitle === 'string' ? data.sourceTitle : undefined,
    packagingInfo: typeof data.packagingInfo === 'string' ? data.packagingInfo : undefined,
    lastParsedAt: typeof data.lastParsedAt === 'string' ? data.lastParsedAt : undefined,
    notes: typeof data.notes === 'string' ? data.notes : undefined,
    history: Array.isArray(data.history) ? data.history : [],
  };
}

function buildCatalogPayloads(uid: string, item: FertilizerCatalogItem) {
  const fertId = sanitizeDocId(item.id, 'fert');
  const category = VALID_CATEGORIES.has(item.category) ? item.category : 'complex';
  const form = VALID_FORMS.has(item.form) ? item.form : 'granular';
  const applicationMethod = VALID_APP_METHODS.has(item.applicationMethod)
    ? item.applicationMethod
    : 'both';
  const updateFields: Record<string, unknown> = {
    name: clampString(item.name, 160, 'Добриво') || 'Добриво',
    category,
    form,
    applicationMethod,
    manufacturer: clampString(item.manufacturer, 120, ''),
    composition: stripUndefinedDeep(item.composition || { n: 0, p2o5: 0, k2o: 0, cao: 0, mgo: 0, s: 0 }),
  };
  if (typeof item.containsChloride === 'boolean') updateFields.containsChloride = item.containsChloride;
  if (item.solubility?.trim()) updateFields.solubility = clampString(item.solubility, 120);
  if (item.notes?.trim()) updateFields.notes = clampString(item.notes, 500);
  if (typeof item.isCustom === 'boolean') updateFields.isCustom = item.isCustom;

  const createFields: Record<string, unknown> = {
    ownerId: uid,
    id: fertId,
    ...updateFields,
  };
  return { fertId, createFields, updateFields };
}

function docToCatalogItem(data: Record<string, any>, fallbackId: string): FertilizerCatalogItem {
  return {
    id: typeof data.id === 'string' && data.id ? data.id : fallbackId,
    name: String(data.name || ''),
    category: VALID_CATEGORIES.has(data.category) ? data.category : 'complex',
    form: VALID_FORMS.has(data.form) ? data.form : 'granular',
    applicationMethod: VALID_APP_METHODS.has(data.applicationMethod) ? data.applicationMethod : 'both',
    manufacturer: String(data.manufacturer || ''),
    composition: (data.composition || { n: 0, p2o5: 0, k2o: 0, cao: 0, mgo: 0, s: 0 }) as FertilizerCatalogItem['composition'],
    containsChloride: typeof data.containsChloride === 'boolean' ? data.containsChloride : undefined,
    solubility: typeof data.solubility === 'string' ? data.solubility : undefined,
    notes: typeof data.notes === 'string' ? data.notes : undefined,
    isCustom: typeof data.isCustom === 'boolean' ? data.isCustom : undefined,
  };
}

function buildCompatibilityPayloads(uid: string, rule: CompatibilityRule) {
  const ruleId = sanitizeDocId(rule.id, 'rule');
  const status = VALID_COMPAT_STATUS.has(rule.status) ? rule.status : 'caution';
  const updateFields: Record<string, unknown> = {
    fertAId: clampString(rule.fertAId, 120, 'urea') || 'urea',
    fertBId: clampString(rule.fertBId, 120, 'urea') || 'urea',
    status,
    reason: clampString(rule.reason, 500, ''),
  };
  const createFields: Record<string, unknown> = {
    ownerId: uid,
    id: ruleId,
    ...updateFields,
  };
  return { ruleId, createFields, updateFields };
}

function docToCompatibilityRule(data: Record<string, any>, fallbackId: string): CompatibilityRule {
  return {
    id: typeof data.id === 'string' && data.id ? data.id : fallbackId,
    fertAId: String(data.fertAId || ''),
    fertBId: String(data.fertBId || ''),
    status: VALID_COMPAT_STATUS.has(data.status) ? data.status : 'caution',
    reason: String(data.reason || ''),
  };
}

// --- Targeted Push Helpers (called on user mutations when authenticated) ---

export async function pushWorkspaceMetaToCloud(
  uid: string,
  activeFarmId: string,
  language: Language
): Promise<void> {
  const safeFarmId = sanitizeDocId(activeFarmId, 'default');
  const safeLang: Language = VALID_LANGUAGES.has(language) ? language : 'uk';
  await upsertDoc(
    ['users', uid, 'meta', 'workspace'],
    { ownerId: uid, activeFarmId: safeFarmId, language: safeLang },
    { activeFarmId: safeFarmId, language: safeLang }
  );
}

export async function ensureFarmExistsInCloud(uid: string, farm: FarmProfile): Promise<string> {
  const { farmId, createFields, updateFields } = buildFarmPayloads(uid, farm);
  const fullPath = `users/${uid}/farms/${farmId}`;
  if (!knownDocPaths.has(fullPath)) {
    await upsertDoc(['users', uid, 'farms', farmId], createFields, updateFields);
  }
  return farmId;
}

export async function pushFarmToCloud(uid: string, farm: FarmProfile): Promise<void> {
  const { farmId, createFields, updateFields } = buildFarmPayloads(uid, farm);
  await upsertDoc(['users', uid, 'farms', farmId], createFields, updateFields);
}

export async function deleteFarmFromCloud(uid: string, farmIdRaw: string): Promise<void> {
  if (!db) return;
  const farmId = sanitizeDocId(farmIdRaw, 'farm');
  // Delete subcollection docs first before deleting parent farm
  for (const sub of ['reports', 'stock', 'movements', 'soilAnalyses'] as const) {
    const subPath = `users/${uid}/farms/${farmId}/${sub}`;
    try {
      const snap = await getDocs(
        query(
          collection(db, subPath),
          where('ownerId', '==', uid),
          where('farmId', '==', farmId),
          limit(200)
        )
      );
      for (const d of snap.docs) {
        await deleteDoc(d.ref);
        knownDocPaths.delete(`${subPath}/${d.id}`);
      }
    } catch {
      // Farm may not exist in cloud yet
    }
  }
  const farmPath = `users/${uid}/farms/${farmId}`;
  try {
    await deleteDoc(doc(db, farmPath));
    knownDocPaths.delete(farmPath);
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, farmPath);
  }
}

export async function pushReportToCloud(
  uid: string,
  farm: FarmProfile,
  report: SavedReport
): Promise<void> {
  const farmId = await ensureFarmExistsInCloud(uid, farm);
  const { reportId, createFields, updateFields } = buildReportPayloads(uid, farmId, report);
  await upsertDoc(['users', uid, 'farms', farmId, 'reports', reportId], createFields, updateFields);
}

export async function deleteReportFromCloud(
  uid: string,
  farmIdRaw: string,
  reportIdRaw: string
): Promise<void> {
  if (!db) return;
  const farmId = sanitizeDocId(farmIdRaw, 'farm');
  const reportId = sanitizeDocId(reportIdRaw, 'rep');
  const fullPath = `users/${uid}/farms/${farmId}/reports/${reportId}`;
  try {
    await deleteDoc(doc(db, fullPath));
    knownDocPaths.delete(fullPath);
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, fullPath);
  }
}

export async function pushStockItemToCloud(
  uid: string,
  farm: FarmProfile,
  item: FertilizerStockItem
): Promise<void> {
  const farmId = await ensureFarmExistsInCloud(uid, farm);
  const { stockId, createFields, updateFields } = buildStockPayloads(uid, farmId, item);
  await upsertDoc(['users', uid, 'farms', farmId, 'stock', stockId], createFields, updateFields);
}

export async function deleteStockItemFromCloud(
  uid: string,
  farmIdRaw: string,
  stockIdRaw: string
): Promise<void> {
  if (!db) return;
  const farmId = sanitizeDocId(farmIdRaw, 'farm');
  const stockId = sanitizeDocId(stockIdRaw, 'stock');
  const fullPath = `users/${uid}/farms/${farmId}/stock/${stockId}`;
  try {
    await deleteDoc(doc(db, fullPath));
    knownDocPaths.delete(fullPath);
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, fullPath);
  }
}

export async function pushStockMovementToCloud(
  uid: string,
  farm: FarmProfile,
  movement: StockMovement
): Promise<void> {
  if (!db) return;
  const farmId = await ensureFarmExistsInCloud(uid, farm);
  const { movementId, createFields } = buildMovementPayload(uid, farmId, movement);
  const fullPath = `users/${uid}/farms/${farmId}/movements/${movementId}`;
  await runSerializedForPath(fullPath, async () => {
    if (!db || knownDocPaths.has(fullPath)) return; // Movements are immutable
    try {
      const ref = doc(db, fullPath);
      const snap = await getDoc(ref);
      if (!snap.exists()) {
        await setDoc(ref, {
          ...stripUndefinedDeep(createFields),
          createdAt: serverTimestamp(),
        });
      }
      knownDocPaths.add(fullPath);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, fullPath);
    }
  });
}

export async function pushSoilAnalysisToCloud(
  uid: string,
  farm: FarmProfile,
  item: SavedSoilAnalysis
): Promise<void> {
  const farmId = await ensureFarmExistsInCloud(uid, farm);
  const { soilId, createFields, updateFields } = buildSoilAnalysisPayloads(uid, farmId, item);
  await upsertDoc(
    ['users', uid, 'farms', farmId, 'soilAnalyses', soilId],
    createFields,
    updateFields
  );
}

export async function deleteSoilAnalysisFromCloud(
  uid: string,
  farmIdRaw: string,
  soilIdRaw: string
): Promise<void> {
  if (!db) return;
  const farmId = sanitizeDocId(farmIdRaw, 'farm');
  const soilId = sanitizeDocId(soilIdRaw, 'soil');
  const fullPath = `users/${uid}/farms/${farmId}/soilAnalyses/${soilId}`;
  try {
    await deleteDoc(doc(db, fullPath));
    knownDocPaths.delete(fullPath);
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, fullPath);
  }
}

export async function pushPriceItemToCloud(uid: string, item: FertilizerPriceItem): Promise<void> {
  const { priceId, createFields, updateFields } = buildPricePayloads(uid, item);
  await upsertDoc(['users', uid, 'prices', priceId], createFields, updateFields);
}

export async function deletePriceItemFromCloud(uid: string, priceIdRaw: string): Promise<void> {
  if (!db) return;
  const priceId = sanitizeDocId(priceIdRaw, 'price');
  const fullPath = `users/${uid}/prices/${priceId}`;
  try {
    await deleteDoc(doc(db, fullPath));
    knownDocPaths.delete(fullPath);
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, fullPath);
  }
}

export async function pushCatalogItemToCloud(uid: string, item: FertilizerCatalogItem): Promise<void> {
  const { fertId, createFields, updateFields } = buildCatalogPayloads(uid, item);
  await upsertDoc(['users', uid, 'catalog', fertId], createFields, updateFields);
}

export async function deleteCatalogItemFromCloud(uid: string, fertIdRaw: string): Promise<void> {
  if (!db) return;
  const fertId = sanitizeDocId(fertIdRaw, 'fert');
  const fullPath = `users/${uid}/catalog/${fertId}`;
  try {
    await deleteDoc(doc(db, fullPath));
    knownDocPaths.delete(fullPath);
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, fullPath);
  }
}

export async function pushCompatibilityRuleToCloud(
  uid: string,
  rule: CompatibilityRule
): Promise<void> {
  const { ruleId, createFields, updateFields } = buildCompatibilityPayloads(uid, rule);
  await upsertDoc(['users', uid, 'compatibility', ruleId], createFields, updateFields);
}

export async function deleteCompatibilityRuleFromCloud(
  uid: string,
  ruleIdRaw: string
): Promise<void> {
  if (!db) return;
  const ruleId = sanitizeDocId(ruleIdRaw, 'rule');
  const fullPath = `users/${uid}/compatibility/${ruleId}`;
  try {
    await deleteDoc(doc(db, fullPath));
    knownDocPaths.delete(fullPath);
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, fullPath);
  }
}

export async function pushCropReferenceToCloud(
  uid: string,
  data: CropReferenceStorageData
): Promise<void> {
  const updateFields: Record<string, unknown> = {
    overrides: stripUndefinedDeep(data.overrides || {}),
    customCrops: stripUndefinedDeep((data.customCrops || []).slice(0, 100)),
    scheduleOverrides: stripUndefinedDeep(data.scheduleOverrides || {}),
    customScheduleMappings: stripUndefinedDeep(data.customScheduleMappings || {}),
    updatedIso: clampString(data.updatedAt, 40, new Date().toISOString()) || new Date().toISOString(),
  };
  await upsertDoc(
    ['users', uid, 'settings', 'cropReference'],
    { ownerId: uid, ...updateFields },
    updateFields
  );
}

// --- Price Merging Helper ---
function mergePriceLists(
  cloudPrices: FertilizerPriceItem[],
  localPrices: FertilizerPriceItem[]
): { merged: FertilizerPriceItem[]; toPushToCloud: FertilizerPriceItem[] } {
  const merged = [...cloudPrices];
  const toPushToCloud: FertilizerPriceItem[] = [];

  for (const local of localPrices) {
    const keyFert = local.fertilizerId;
    const keySup = local.supplier.trim().toLowerCase();
    const keyCur = local.currency;

    const existingIdx = merged.findIndex(
      (c) =>
        c.id === local.id ||
        (c.fertilizerId === keyFert &&
          c.supplier.trim().toLowerCase() === keySup &&
          c.currency === keyCur)
    );

    if (existingIdx === -1) {
      const normalizedLocal = { ...local, id: sanitizeDocId(local.id, 'price') };
      merged.unshift(normalizedLocal);
      toPushToCloud.push(normalizedLocal);
    } else {
      const existing = merged[existingIdx];
      const histMap = new Map<string, FertilizerPriceItem['history'][number]>();
      for (const pt of [...existing.history, ...local.history]) {
        histMap.set(`${pt.date}::${pt.price}`, pt);
      }
      if (histMap.size > existing.history.length) {
        const mergedHist = Array.from(histMap.values())
          .sort((a, b) => a.date.localeCompare(b.date))
          .slice(-100);
        const latest = mergedHist[mergedHist.length - 1];
        const updated: FertilizerPriceItem = {
          ...existing,
          currentPricePerTon: latest ? latest.price : existing.currentPricePerTon,
          updatedAt: latest ? latest.date : existing.updatedAt,
          history: mergedHist,
        };
        merged[existingIdx] = updated;
        toPushToCloud.push(updated);
      }
    }
  }

  return { merged, toPushToCloud };
}

// --- Full Initial Bidirectional Sync on Sign-In ---
export interface SyncSummary {
  farmsCount: number;
  reportsCount: number;
  pricesCount: number;
}

export async function syncAllUserDataOnSignIn(uid: string): Promise<SyncSummary> {
  if (!db) {
    return { farmsCount: 0, reportsCount: 0, pricesCount: 0 };
  }
  // 1. Sync Farm Profiles first (required for Master Gate on subcollections)
  const farmsPath = `users/${uid}/farms`;
  let cloudFarms: FarmProfile[] = [];
  try {
    const farmsSnap = await getDocs(
      query(collection(db, farmsPath), where('ownerId', '==', uid), limit(50))
    );
    cloudFarms = farmsSnap.docs.map((d) => {
      knownDocPaths.add(`${farmsPath}/${d.id}`);
      return docToFarmProfile(d.data(), d.id);
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, farmsPath);
  }

  const localLang = (localStorage.getItem('agro-calc-lang') as Language) || 'uk';
  const localFarms = loadFarmProfiles(localLang);
  const mergedFarmsMap = new Map<string, FarmProfile>();

  for (const cf of cloudFarms) {
    mergedFarmsMap.set(cf.id, cf);
  }
  const farmsToPush: FarmProfile[] = [];
  for (const lf of localFarms) {
    const cleanId = sanitizeDocId(lf.id, 'farm');
    if (!mergedFarmsMap.has(cleanId)) {
      const normalized = { ...lf, id: cleanId };
      mergedFarmsMap.set(cleanId, normalized);
      farmsToPush.push(normalized);
    }
  }

  // Ensure default farm exists if empty
  if (mergedFarmsMap.size === 0) {
    const fallback: FarmProfile = {
      id: DEFAULT_FARM_ID,
      name: 'Основне господарство',
      createdAt: new Date().toISOString(),
    };
    mergedFarmsMap.set(fallback.id, fallback);
    farmsToPush.push(fallback);
  }

  for (const f of farmsToPush) {
    await pushFarmToCloud(uid, f);
  }

  const mergedFarms = Array.from(mergedFarmsMap.values());
  saveFarmProfiles(mergedFarms);

  // Ensure activeFarmId is valid
  const currentActive = loadActiveFarmId(mergedFarms);
  saveActiveFarmId(currentActive);

  // Sync workspace metadata
  const metaPath = `users/${uid}/meta/workspace`;
  try {
    const metaSnap = await getDoc(doc(db, metaPath));
    if (metaSnap.exists()) {
      knownDocPaths.add(metaPath);
    } else {
      await pushWorkspaceMetaToCloud(uid, currentActive, VALID_LANGUAGES.has(localLang) ? localLang : 'uk');
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, metaPath);
  }

  // 2. Sync per-farm Reports, Stock, and Movements
  let totalReports = 0;
  for (const farm of mergedFarms) {
    // 2a. Reports
    const reportsPath = `users/${uid}/farms/${farm.id}/reports`;
    let cloudReports: SavedReport[] = [];
    try {
      const repSnap = await getDocs(
        query(
          collection(db, reportsPath),
          where('ownerId', '==', uid),
          where('farmId', '==', farm.id),
          limit(200)
        )
      );
      cloudReports = repSnap.docs.map((d) => {
        knownDocPaths.add(`${reportsPath}/${d.id}`);
        return docToSavedReport(d.data(), d.id);
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, reportsPath);
    }

    const localReports = loadFarmReports(farm.id);
    const reportsMap = new Map<string, SavedReport>();
    for (const cr of cloudReports) {
      reportsMap.set(cr.id, cr);
    }
    const reportsToPush: SavedReport[] = [];
    for (const lr of localReports) {
      const cleanId = sanitizeDocId(lr.id, 'rep');
      if (!reportsMap.has(cleanId)) {
        const normalized = { ...lr, id: cleanId };
        reportsMap.set(cleanId, normalized);
        reportsToPush.push(normalized);
      }
    }
    for (const r of reportsToPush) {
      await pushReportToCloud(uid, farm, r);
    }
    const mergedReports = Array.from(reportsMap.values());
    saveFarmReports(farm.id, mergedReports);
    totalReports += mergedReports.length;

    // 2b. Stock
    const stockPath = `users/${uid}/farms/${farm.id}/stock`;
    let cloudStock: FertilizerStockItem[] = [];
    try {
      const stockSnap = await getDocs(
        query(
          collection(db, stockPath),
          where('ownerId', '==', uid),
          where('farmId', '==', farm.id),
          limit(200)
        )
      );
      cloudStock = stockSnap.docs.map((d) => {
        knownDocPaths.add(`${stockPath}/${d.id}`);
        return docToStockItem(d.data(), d.id);
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, stockPath);
    }

    const hasExplicitLocalStock = localStorage.getItem(getFarmStockStorageKey(farm.id)) !== null;
    if (cloudStock.length > 0 || hasExplicitLocalStock) {
      const localStock = hasExplicitLocalStock ? loadFarmStock(farm.id) : [];
      const stockMap = new Map<string, FertilizerStockItem>();
      for (const cs of cloudStock) stockMap.set(cs.id, cs);
      const stockToPush: FertilizerStockItem[] = [];
      for (const ls of localStock) {
        const cleanId = sanitizeDocId(ls.id, 'stock');
        if (!stockMap.has(cleanId)) {
          const normalized = { ...ls, id: cleanId };
          stockMap.set(cleanId, normalized);
          stockToPush.push(normalized);
        }
      }
      for (const s of stockToPush) {
        await pushStockItemToCloud(uid, farm, s);
      }
      saveFarmStock(farm.id, Array.from(stockMap.values()));
    }

    // 2c. Movements
    const movPath = `users/${uid}/farms/${farm.id}/movements`;
    let cloudMovs: StockMovement[] = [];
    try {
      const movSnap = await getDocs(
        query(
          collection(db, movPath),
          where('ownerId', '==', uid),
          where('farmId', '==', farm.id),
          limit(200)
        )
      );
      cloudMovs = movSnap.docs.map((d) => {
        knownDocPaths.add(`${movPath}/${d.id}`);
        return docToStockMovement(d.data(), d.id);
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, movPath);
    }

    const hasExplicitLocalMovs = localStorage.getItem(getFarmMovementsStorageKey(farm.id)) !== null;
    if (cloudMovs.length > 0 || hasExplicitLocalMovs) {
      const localMovs = hasExplicitLocalMovs ? loadFarmMovements(farm.id) : [];
      const movMap = new Map<string, StockMovement>();
      for (const cm of cloudMovs) movMap.set(cm.id, cm);
      const movToPush: StockMovement[] = [];
      for (const lm of localMovs) {
        const cleanId = sanitizeDocId(lm.id, 'mov');
        if (!movMap.has(cleanId)) {
          const normalized = { ...lm, id: cleanId };
          movMap.set(cleanId, normalized);
          movToPush.push(normalized);
        }
      }
      for (const m of movToPush) {
        await pushStockMovementToCloud(uid, farm, m);
      }
      const sortedMovs = Array.from(movMap.values()).sort((a, b) => b.date.localeCompare(a.date));
      saveFarmMovements(farm.id, sortedMovs);
    }

    // 2d. Saved Soil Analyses per field
    const soilPath = `users/${uid}/farms/${farm.id}/soilAnalyses`;
    let cloudSoils: SavedSoilAnalysis[] = [];
    try {
      const soilSnap = await getDocs(
        query(
          collection(db, soilPath),
          where('ownerId', '==', uid),
          where('farmId', '==', farm.id),
          limit(200)
        )
      );
      cloudSoils = soilSnap.docs.map((d) => {
        knownDocPaths.add(`${soilPath}/${d.id}`);
        return docToSoilAnalysis(d.data(), d.id);
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, soilPath);
    }

    ensureDefaultSoilAnalysesSeeded(farm.id);
    const hasLocalSoils = localStorage.getItem(getFarmSoilAnalysesStorageKey(farm.id)) !== null;
    if (cloudSoils.length > 0 || hasLocalSoils) {
      const localSoils = hasLocalSoils ? loadFarmSoilAnalyses(farm.id) : [];
      const soilMap = new Map<string, SavedSoilAnalysis>();
      for (const cs of cloudSoils) soilMap.set(cs.id, cs);
      const soilsToPush: SavedSoilAnalysis[] = [];
      for (const ls of localSoils) {
        const cleanId = sanitizeDocId(ls.id, 'soil');
        const existingCloud = soilMap.get(cleanId);
        if (!existingCloud) {
          const normalized = { ...ls, id: cleanId };
          soilMap.set(cleanId, normalized);
          soilsToPush.push(normalized);
        } else if (
          String(ls.updatedAt || '') > String(existingCloud.updatedAt || '')
        ) {
          const normalized = { ...ls, id: cleanId };
          soilMap.set(cleanId, normalized);
          soilsToPush.push(normalized);
        }
      }
      for (const s of soilsToPush) {
        await pushSoilAnalysisToCloud(uid, farm, s);
      }
      saveFarmSoilAnalyses(farm.id, Array.from(soilMap.values()));
    }
  }

  // 3. Sync Shared Prices Database
  const pricesPath = `users/${uid}/prices`;
  let cloudPrices: FertilizerPriceItem[] = [];
  try {
    const pricesSnap = await getDocs(
      query(collection(db, pricesPath), where('ownerId', '==', uid), limit(300))
    );
    cloudPrices = pricesSnap.docs.map((d) => {
      knownDocPaths.add(`${pricesPath}/${d.id}`);
      return docToPriceItem(d.data(), d.id);
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, pricesPath);
  }

  const localPrices = loadFromDbStorage<FertilizerPriceItem[]>(DB_STORAGE_KEYS.PRICES, INITIAL_PRICE_ITEMS);
  const { merged: mergedPrices, toPushToCloud: pricesToPush } = mergePriceLists(cloudPrices, localPrices);
  for (const p of pricesToPush) {
    await pushPriceItemToCloud(uid, p);
  }
  saveToDbStorage(DB_STORAGE_KEYS.PRICES, mergedPrices);

  // 4. Sync Shared Fertilizer Catalog (merge custom/edited entries with built-ins)
  const catalogPath = `users/${uid}/catalog`;
  let cloudCatalog: FertilizerCatalogItem[] = [];
  try {
    const catSnap = await getDocs(
      query(collection(db, catalogPath), where('ownerId', '==', uid), limit(200))
    );
    cloudCatalog = catSnap.docs.map((d) => {
      knownDocPaths.add(`${catalogPath}/${d.id}`);
      return docToCatalogItem(d.data(), d.id);
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, catalogPath);
  }

  const builtInIds = new Set(INITIAL_FERTILIZER_CATALOG.map((c) => c.id));
  const hasLocalCatalog = localStorage.getItem(DB_STORAGE_KEYS.CATALOG) !== null;
  const localCatalog = hasLocalCatalog
    ? loadFromDbStorage<FertilizerCatalogItem[]>(DB_STORAGE_KEYS.CATALOG, INITIAL_FERTILIZER_CATALOG)
    : [];

  if (cloudCatalog.length > 0 || localCatalog.length > 0) {
    const cloudCatalogMap = new Map(cloudCatalog.map((c) => [c.id, c]));
    const customLocalToPush = localCatalog.filter(
      (item) => !builtInIds.has(item.id) && !cloudCatalogMap.has(sanitizeDocId(item.id, 'fert'))
    );
    for (const item of customLocalToPush) {
      const normalized = { ...item, id: sanitizeDocId(item.id, 'fert') };
      await pushCatalogItemToCloud(uid, normalized);
      cloudCatalogMap.set(normalized.id, normalized);
    }
    const mergedCatalog: FertilizerCatalogItem[] = [
      ...Array.from(cloudCatalogMap.values()).filter((c) => !builtInIds.has(c.id)),
      ...INITIAL_FERTILIZER_CATALOG.map((b) => {
        const cloudItem = cloudCatalogMap.get(b.id);
        if (!cloudItem) return b;
        return {
          ...cloudItem,
          containsChloride:
            typeof cloudItem.containsChloride === 'boolean'
              ? cloudItem.containsChloride
              : b.containsChloride,
        };
      }),
    ];
    saveToDbStorage(DB_STORAGE_KEYS.CATALOG, mergedCatalog);
  }

  // 5. Sync Shared Compatibility Rules
  const compatPath = `users/${uid}/compatibility`;
  let cloudCompat: CompatibilityRule[] = [];
  try {
    const compatSnap = await getDocs(
      query(collection(db, compatPath), where('ownerId', '==', uid), limit(200))
    );
    cloudCompat = compatSnap.docs.map((d) => {
      knownDocPaths.add(`${compatPath}/${d.id}`);
      return docToCompatibilityRule(d.data(), d.id);
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, compatPath);
  }

  if (cloudCompat.length > 0) {
    const builtInRuleIds = new Set(INITIAL_COMPATIBILITY_RULES.map((r) => r.id));
    const cloudRuleMap = new Map(cloudCompat.map((r) => [r.id, r]));
    const mergedRules: CompatibilityRule[] = [
      ...INITIAL_COMPATIBILITY_RULES.map((r) => cloudRuleMap.get(r.id) || r),
      ...cloudCompat.filter((r) => !builtInRuleIds.has(r.id)),
    ];
    saveToDbStorage(DB_STORAGE_KEYS.COMPATIBILITY, mergedRules);
  }

  // 6. Sync Crop Reference Overrides
  const cropRefPath = `users/${uid}/settings/cropReference`;
  try {
    const cropSnap = await getDoc(doc(db, cropRefPath));
    const localCrop = loadCropReferenceStorage();
    const hasLocalCropMods =
      localStorage.getItem(CROP_REFERENCE_STORAGE_KEY) !== null &&
      (Object.keys(localCrop.overrides).length > 0 ||
        localCrop.customCrops.length > 0 ||
        Object.keys(localCrop.scheduleOverrides).length > 0);

    if (cropSnap.exists()) {
      knownDocPaths.add(cropRefPath);
      const cData = cropSnap.data();
      const cloudCrop: CropReferenceStorageData = {
        overrides: (cData.overrides || {}) as CropReferenceStorageData['overrides'],
        customCrops: Array.isArray(cData.customCrops) ? cData.customCrops : [],
        scheduleOverrides: (cData.scheduleOverrides || {}) as CropReferenceStorageData['scheduleOverrides'],
        customScheduleMappings: (cData.customScheduleMappings || {}) as CropReferenceStorageData['customScheduleMappings'],
        updatedAt: typeof cData.updatedIso === 'string' ? cData.updatedIso : undefined,
      };
      // Merge custom crops & overrides without losing local-only custom crops
      const customCropMap = new Map(cloudCrop.customCrops.map((c) => [c.key, c]));
      for (const lc of localCrop.customCrops) {
        if (!customCropMap.has(lc.key)) customCropMap.set(lc.key, lc);
      }
      const mergedCrop: CropReferenceStorageData = {
        overrides: { ...localCrop.overrides, ...cloudCrop.overrides },
        customCrops: Array.from(customCropMap.values()),
        scheduleOverrides: { ...localCrop.scheduleOverrides, ...cloudCrop.scheduleOverrides },
        customScheduleMappings: { ...localCrop.customScheduleMappings, ...cloudCrop.customScheduleMappings },
        updatedAt: cloudCrop.updatedAt || localCrop.updatedAt,
      };
      saveCropReferenceStorage(mergedCrop);
    } else if (hasLocalCropMods) {
      await pushCropReferenceToCloud(uid, localCrop);
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, cropRefPath);
  }

  notifyCloudSyncUpdated();
  return {
    farmsCount: mergedFarms.length,
    reportsCount: totalReports,
    pricesCount: mergedPrices.length,
  };
}

// --- Real-Time Listeners (never write inside onSnapshot callbacks!) ---
export function subscribeToCloudSync(
  uid: string,
  activeFarmIdRaw: string,
  onSyncUpdate: () => void
): Unsubscribe {
  if (!db) return () => {};
  const activeFarmId = sanitizeDocId(activeFarmIdRaw, 'default');
  const unsubscribers: Unsubscribe[] = [];

  // 1. Live Farms
  const farmsPath = `users/${uid}/farms`;
  unsubscribers.push(
    onSnapshot(
      query(collection(db, farmsPath), where('ownerId', '==', uid), limit(50)),
      (snapshot) => {
        if (snapshot.metadata.hasPendingWrites || snapshot.empty) return;
        const farms = snapshot.docs.map((d) => {
          knownDocPaths.add(`${farmsPath}/${d.id}`);
          return docToFarmProfile(d.data(), d.id);
        });
        saveFarmProfiles(farms);
        onSyncUpdate();
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, farmsPath);
      }
    )
  );

  // 2. Live Active Farm Reports
  const reportsPath = `users/${uid}/farms/${activeFarmId}/reports`;
  unsubscribers.push(
    onSnapshot(
      query(
        collection(db, reportsPath),
        where('ownerId', '==', uid),
        where('farmId', '==', activeFarmId),
        limit(200)
      ),
      (snapshot) => {
        if (snapshot.metadata.hasPendingWrites) return;
        const reports = snapshot.docs.map((d) => {
          knownDocPaths.add(`${reportsPath}/${d.id}`);
          return docToSavedReport(d.data(), d.id);
        });
        saveFarmReports(activeFarmId, reports);
        onSyncUpdate();
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, reportsPath);
      }
    )
  );

  // 3. Live Active Farm Stock
  const stockPath = `users/${uid}/farms/${activeFarmId}/stock`;
  unsubscribers.push(
    onSnapshot(
      query(
        collection(db, stockPath),
        where('ownerId', '==', uid),
        where('farmId', '==', activeFarmId),
        limit(200)
      ),
      (snapshot) => {
        if (snapshot.metadata.hasPendingWrites) return;
        if (snapshot.empty && localStorage.getItem(getFarmStockStorageKey(activeFarmId)) === null) {
          return;
        }
        const items = snapshot.docs.map((d) => {
          knownDocPaths.add(`${stockPath}/${d.id}`);
          return docToStockItem(d.data(), d.id);
        });
        saveFarmStock(activeFarmId, items);
        onSyncUpdate();
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, stockPath);
      }
    )
  );

  // 3b. Live Active Farm Saved Soil Analyses
  const soilPath = `users/${uid}/farms/${activeFarmId}/soilAnalyses`;
  unsubscribers.push(
    onSnapshot(
      query(
        collection(db, soilPath),
        where('ownerId', '==', uid),
        where('farmId', '==', activeFarmId),
        limit(200)
      ),
      (snapshot) => {
        if (snapshot.metadata.hasPendingWrites) return;
        const items = snapshot.docs.map((d) => {
          knownDocPaths.add(`${soilPath}/${d.id}`);
          return docToSoilAnalysis(d.data(), d.id);
        });
        saveFarmSoilAnalyses(activeFarmId, items);
        onSyncUpdate();
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, soilPath);
      }
    )
  );

  // 4. Live Shared Prices
  const pricesPath = `users/${uid}/prices`;
  unsubscribers.push(
    onSnapshot(
      query(collection(db, pricesPath), where('ownerId', '==', uid), limit(300)),
      (snapshot) => {
        if (snapshot.metadata.hasPendingWrites) return;
        const prices = snapshot.docs.map((d) => {
          knownDocPaths.add(`${pricesPath}/${d.id}`);
          return docToPriceItem(d.data(), d.id);
        });
        saveToDbStorage(DB_STORAGE_KEYS.PRICES, prices);
        onSyncUpdate();
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, pricesPath);
      }
    )
  );

  // 5. Live Shared Crop References
  const cropPath = `users/${uid}/settings/cropReference`;
  unsubscribers.push(
    onSnapshot(
      doc(db, cropPath),
      (snap) => {
        if (snap.metadata.hasPendingWrites || !snap.exists()) return;
        knownDocPaths.add(cropPath);
        const cData = snap.data();
        saveCropReferenceStorage({
          overrides: (cData.overrides || {}) as CropReferenceStorageData['overrides'],
          customCrops: Array.isArray(cData.customCrops) ? cData.customCrops : [],
          scheduleOverrides: (cData.scheduleOverrides || {}) as CropReferenceStorageData['scheduleOverrides'],
          customScheduleMappings: (cData.customScheduleMappings || {}) as CropReferenceStorageData['customScheduleMappings'],
          updatedAt: typeof cData.updatedIso === 'string' ? cData.updatedIso : undefined,
        });
        onSyncUpdate();
      },
      (error) => {
        handleFirestoreError(error, OperationType.GET, cropPath);
      }
    )
  );

  return () => {
    unsubscribers.forEach((unsub) => unsub());
  };
}
