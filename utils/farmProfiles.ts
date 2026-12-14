import type {
  FarmProfile,
  FertilizerStockItem,
  SavedReport,
  SavedSoilAnalysis,
  StockMovement,
} from '../types';
import {
  DB_STORAGE_KEYS,
  INITIAL_STOCK_ITEMS,
  INITIAL_STOCK_MOVEMENTS,
  loadFromDbStorage,
  saveToDbStorage,
} from '../data/fertilizerDatabases';
import {
  INITIAL_LAB_SOIL_ANALYSES,
  LAB_SOIL_SEED_FLAG_KEY,
} from '../data/initialSoilPassports';
import type { Language } from '../i18n';

export const DEFAULT_FARM_ID = 'default';
export const FARM_PROFILES_LIST_KEY = 'agro-farm-profiles-v1';
export const ACTIVE_FARM_ID_KEY = 'agro-active-farm-id-v1';

const LEGACY_REPORTS_KEY = 'agro-reports';
const LEGACY_SCHEDULE_OVERRIDES_KEY = 'agro-schedule-overrides-v1';
const LEGACY_SOIL_DRAFT_KEY = 'savedSoilAnalysisData';
const LEGACY_SOIL_ANALYSES_KEY = 'agro-soil-analyses-v1';

export function getFarmReportsStorageKey(farmId: string): string {
  return farmId === DEFAULT_FARM_ID
    ? LEGACY_REPORTS_KEY
    : `agro-farm-${farmId}-reports`;
}

export function getFarmStockStorageKey(farmId: string): string {
  return farmId === DEFAULT_FARM_ID
    ? DB_STORAGE_KEYS.STOCK
    : `agro-farm-${farmId}-stock`;
}

export function getFarmMovementsStorageKey(farmId: string): string {
  return farmId === DEFAULT_FARM_ID
    ? DB_STORAGE_KEYS.MOVEMENTS
    : `agro-farm-${farmId}-stock-movements`;
}

export function getFarmScheduleOverridesStorageKey(farmId: string): string {
  return farmId === DEFAULT_FARM_ID
    ? LEGACY_SCHEDULE_OVERRIDES_KEY
    : `agro-farm-${farmId}-schedule-overrides`;
}

export function getFarmSoilDraftStorageKey(farmId: string): string {
  return farmId === DEFAULT_FARM_ID
    ? LEGACY_SOIL_DRAFT_KEY
    : `agro-farm-${farmId}-soil-analysis`;
}

export function getFarmSoilAnalysesStorageKey(farmId: string): string {
  return farmId === DEFAULT_FARM_ID
    ? LEGACY_SOIL_ANALYSES_KEY
    : `agro-farm-${farmId}-soil-analyses`;
}

function getDefaultFarmName(lang: Language): string {
  if (lang === 'en') return 'Primary Farm';
  if (lang === 'es') return 'Explotación Principal';
  return 'Основне господарство';
}

export function loadFarmProfiles(lang: Language = 'uk'): FarmProfile[] {
  try {
    const raw = localStorage.getItem(FARM_PROFILES_LIST_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) {
        const valid = parsed.filter(
          (item: any): item is FarmProfile =>
            item &&
            typeof item.id === 'string' &&
            item.id.trim().length > 0 &&
            typeof item.name === 'string' &&
            item.name.trim().length > 0
        );
        if (valid.length > 0) return valid;
      }
    }
  } catch (err) {
    console.error('Failed to load farm profiles', err);
  }

  const initial: FarmProfile[] = [
    {
      id: DEFAULT_FARM_ID,
      name: getDefaultFarmName(lang),
      createdAt: new Date().toISOString(),
    },
  ];
  saveFarmProfiles(initial);
  return initial;
}

export function saveFarmProfiles(profiles: FarmProfile[]): void {
  try {
    localStorage.setItem(FARM_PROFILES_LIST_KEY, JSON.stringify(profiles));
  } catch (err) {
    console.error('Failed to persist farm profiles', err);
  }
}

export function loadActiveFarmId(profiles: FarmProfile[]): string {
  try {
    const saved = localStorage.getItem(ACTIVE_FARM_ID_KEY);
    if (saved && profiles.some((p) => p.id === saved)) {
      return saved;
    }
  } catch {
    // ignore storage read error
  }
  const fallback = profiles[0]?.id || DEFAULT_FARM_ID;
  saveActiveFarmId(fallback);
  return fallback;
}

export function saveActiveFarmId(farmId: string): void {
  try {
    localStorage.setItem(ACTIVE_FARM_ID_KEY, farmId);
  } catch (err) {
    console.error('Failed to persist active farm ID', err);
  }
}

export function loadFarmReports(farmId: string): SavedReport[] {
  try {
    const raw = localStorage.getItem(getFarmReportsStorageKey(farmId));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveFarmReports(farmId: string, reports: SavedReport[]): void {
  try {
    localStorage.setItem(getFarmReportsStorageKey(farmId), JSON.stringify(reports));
  } catch (err) {
    console.error('Failed to persist farm reports', err);
  }
}

export function loadFarmStock(farmId: string): FertilizerStockItem[] {
  const key = getFarmStockStorageKey(farmId);
  const fallback = farmId === DEFAULT_FARM_ID ? INITIAL_STOCK_ITEMS : [];
  const loaded = loadFromDbStorage<FertilizerStockItem[]>(key, fallback);
  return Array.isArray(loaded) ? loaded : fallback;
}

export function saveFarmStock(farmId: string, stock: FertilizerStockItem[]): void {
  saveToDbStorage(getFarmStockStorageKey(farmId), stock);
}

export function loadFarmMovements(farmId: string): StockMovement[] {
  const key = getFarmMovementsStorageKey(farmId);
  const fallback = farmId === DEFAULT_FARM_ID ? INITIAL_STOCK_MOVEMENTS : [];
  const loaded = loadFromDbStorage<StockMovement[]>(key, fallback);
  return Array.isArray(loaded) ? loaded : fallback;
}

export function saveFarmMovements(farmId: string, movements: StockMovement[]): void {
  saveToDbStorage(getFarmMovementsStorageKey(farmId), movements);
}

export function ensureDefaultSoilAnalysesSeeded(farmId: string): void {
  if (farmId !== DEFAULT_FARM_ID) return;
  try {
    if (localStorage.getItem(LAB_SOIL_SEED_FLAG_KEY) === '1') return;
    const key = getFarmSoilAnalysesStorageKey(farmId);
    const raw = localStorage.getItem(key);
    let existing: SavedSoilAnalysis[] = [];
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        existing = parsed.filter(
          (item: any): item is SavedSoilAnalysis =>
            item &&
            typeof item.id === 'string' &&
            item.id.trim().length > 0 &&
            typeof item.fieldName === 'string' &&
            item.fieldName.trim().length > 0
        );
      }
    }
    const existingIds = new Set(existing.map((e) => e.id));
    const existingNames = new Set(existing.map((e) => e.fieldName.trim().toLowerCase()));
    const toAdd = INITIAL_LAB_SOIL_ANALYSES.filter(
      (seed) =>
        !existingIds.has(seed.id) &&
        !existingNames.has(seed.fieldName.trim().toLowerCase())
    );
    if (toAdd.length > 0) {
      saveFarmSoilAnalyses(farmId, [...existing, ...toAdd]);
    }
    localStorage.setItem(LAB_SOIL_SEED_FLAG_KEY, '1');
  } catch (err) {
    console.error('Failed to seed default soil analyses', err);
  }
}

export function loadFarmSoilAnalyses(farmId: string): SavedSoilAnalysis[] {
  ensureDefaultSoilAnalysesSeeded(farmId);
  try {
    const raw = localStorage.getItem(getFarmSoilAnalysesStorageKey(farmId));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item: any): item is SavedSoilAnalysis =>
          item &&
          typeof item.id === 'string' &&
          item.id.trim().length > 0 &&
          typeof item.fieldName === 'string' &&
          item.fieldName.trim().length > 0
      )
      .sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
  } catch {
    return [];
  }
}

export function saveFarmSoilAnalyses(farmId: string, items: SavedSoilAnalysis[]): void {
  try {
    const sorted = [...items].sort((a, b) =>
      String(b.updatedAt || '').localeCompare(String(a.updatedAt || ''))
    );
    localStorage.setItem(getFarmSoilAnalysesStorageKey(farmId), JSON.stringify(sorted));
  } catch (err) {
    console.error('Failed to persist farm soil analyses', err);
  }
}

function resolveYearFromDateOrNow(dateStr?: string): number {
  if (dateStr) {
    const parsed = new Date(dateStr);
    if (!isNaN(parsed.getTime())) {
      const yr = parsed.getFullYear();
      if (yr >= 1990 && yr <= 2100) return yr;
    }
  }
  return new Date().getFullYear();
}

function mergeSoilHistory(
  existingHistory: SavedSoilAnalysis['soilHistory'] | undefined,
  snapshot: {
    year: number;
    recordedAt: string;
    ph: string;
    cec: string;
    nitrogenAnalysis: string;
    phosphorus: string;
    potassium: string;
    calcium: string;
    magnesium: string;
  }
): NonNullable<SavedSoilAnalysis['soilHistory']> {
  const base = Array.isArray(existingHistory) ? [...existingHistory] : [];
  const idx = base.findIndex((h) => h.year === snapshot.year);
  const entry = {
    id: idx !== -1 ? base[idx].id : `sh-${snapshot.year}-${Date.now().toString(36).slice(-4)}`,
    ...snapshot,
    notes: idx !== -1 ? base[idx].notes : undefined,
  };
  if (idx !== -1) {
    base[idx] = entry;
  } else {
    base.push(entry);
  }
  return base.sort((a, b) => a.year - b.year).slice(-30);
}

function mergeCropHistory(
  existingCrops: SavedSoilAnalysis['cropHistory'] | undefined,
  record?: {
    year: number;
    culture?: string;
    hybridName?: string;
    fieldArea?: string;
    sowingDate?: string;
    recordedAt: string;
  }
): NonNullable<SavedSoilAnalysis['cropHistory']> {
  const base = Array.isArray(existingCrops) ? [...existingCrops] : [];
  const culture = (record?.culture || '').trim();
  if (!culture || !record) return base;
  const normCulture = culture.toLowerCase();
  const normDate = (record.sowingDate || '').trim();
  const idx = base.findIndex(
    (c) =>
      c.year === record.year &&
      c.culture.trim().toLowerCase() === normCulture &&
      ((!normDate && !c.sowingDate) || (c.sowingDate || '').trim() === normDate)
  );
  const nextRec = {
    id: idx !== -1 ? base[idx].id : `ch-${record.year}-${Date.now().toString(36).slice(-4)}`,
    year: record.year,
    culture,
    hybridName: (record.hybridName || '').trim() || (idx !== -1 ? base[idx].hybridName : undefined),
    fieldArea: (record.fieldArea || '').trim() || (idx !== -1 ? base[idx].fieldArea : undefined),
    sowingDate: normDate || (idx !== -1 ? base[idx].sowingDate : undefined),
    plannedYield: idx !== -1 ? base[idx].plannedYield : undefined,
    recordedAt: record.recordedAt,
  };
  if (idx !== -1) {
    base[idx] = nextRec;
  } else {
    base.push(nextRec);
  }
  return base
    .sort((a, b) => b.year - a.year || String(b.sowingDate || '').localeCompare(String(a.sowingDate || '')))
    .slice(0, 50);
}

export function upsertFarmSoilAnalysis(
  farmId: string,
  input: Omit<SavedSoilAnalysis, 'id' | 'updatedAt'> & { id?: string; analysisYear?: number }
): { item: SavedSoilAnalysis; all: SavedSoilAnalysis[]; isUpdate: boolean } {
  const existing = loadFarmSoilAnalyses(farmId);
  const trimmedName = input.fieldName.trim();
  const normalizedName = trimmedName.toLowerCase();
  const nowIso = new Date().toISOString();

  const matchByName = existing.find(
    (entry) => entry.fieldName.trim().toLowerCase() === normalizedName
  );
  const matchById =
    !matchByName && input.id
      ? existing.find((entry) => entry.id === input.id && entry.fieldName.trim().toLowerCase() === normalizedName)
      : undefined;
  const matched = matchByName || matchById;

  const resolvedYear =
    input.analysisYear && input.analysisYear >= 1990 && input.analysisYear <= 2100
      ? Math.round(input.analysisYear)
      : resolveYearFromDateOrNow(input.sowingDate);

  const nextFieldArea =
    input.fieldArea !== undefined && String(input.fieldArea).trim() !== ''
      ? String(input.fieldArea).trim()
      : matched?.fieldArea || '';
  const nextCulture =
    input.currentCulture !== undefined && String(input.currentCulture).trim() !== ''
      ? String(input.currentCulture).trim()
      : matched?.currentCulture || '';
  const nextHybrid =
    input.hybridName !== undefined && String(input.hybridName).trim() !== ''
      ? String(input.hybridName).trim()
      : matched?.hybridName || '';
  const nextSowingDate =
    input.sowingDate !== undefined && String(input.sowingDate).trim() !== ''
      ? String(input.sowingDate).trim()
      : matched?.sowingDate || '';
  const nextSoilType =
    input.soilType !== undefined ? input.soilType : matched?.soilType;
  const nextOrganicMatter =
    input.organicMatter !== undefined && String(input.organicMatter).trim() !== ''
      ? String(input.organicMatter).trim()
      : matched?.organicMatter || '';
  const nextWeatherLocation =
    input.weatherLocation !== undefined && String(input.weatherLocation).trim() !== ''
      ? String(input.weatherLocation).trim()
      : matched?.weatherLocation || '';
  const nextWeatherLat =
    input.weatherLat !== undefined && String(input.weatherLat).trim() !== ''
      ? String(input.weatherLat).trim()
      : matched?.weatherLat || '';
  const nextWeatherLon =
    input.weatherLon !== undefined && String(input.weatherLon).trim() !== ''
      ? String(input.weatherLon).trim()
      : matched?.weatherLon || '';

  const baseSoilHistory = input.soilHistory ?? matched?.soilHistory;
  const mergedSoilHistory = mergeSoilHistory(baseSoilHistory, {
    year: resolvedYear,
    recordedAt: nowIso,
    ph: String(input.ph ?? ''),
    cec: String(input.cec ?? ''),
    nitrogenAnalysis: String(input.nitrogenAnalysis ?? ''),
    phosphorus: String(input.phosphorus ?? ''),
    potassium: String(input.potassium ?? ''),
    calcium: String(input.calcium ?? ''),
    magnesium: String(input.magnesium ?? ''),
  });

  const baseCropHistory = input.cropHistory ?? matched?.cropHistory;
  const mergedCropHistory = mergeCropHistory(baseCropHistory, {
    year: resolveYearFromDateOrNow(nextSowingDate),
    culture: nextCulture,
    hybridName: nextHybrid,
    fieldArea: nextFieldArea,
    sowingDate: nextSowingDate,
    recordedAt: nowIso,
  });

  const item: SavedSoilAnalysis = {
    id: matched
      ? matched.id
      : `soil-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    fieldName: trimmedName,
    fieldArea: nextFieldArea,
    currentCulture: nextCulture,
    hybridName: nextHybrid,
    sowingDate: nextSowingDate,
    ...(nextSoilType ? { soilType: nextSoilType } : {}),
    organicMatter: nextOrganicMatter,
    weatherLocation: nextWeatherLocation,
    weatherLat: nextWeatherLat,
    weatherLon: nextWeatherLon,
    nitrogenAnalysis: String(input.nitrogenAnalysis ?? ''),
    phosphorus: String(input.phosphorus ?? ''),
    potassium: String(input.potassium ?? ''),
    calcium: String(input.calcium ?? ''),
    magnesium: String(input.magnesium ?? ''),
    ph: String(input.ph ?? ''),
    cec: String(input.cec ?? ''),
    boron: input.boron ? String(input.boron) : '',
    zinc: input.zinc ? String(input.zinc) : '',
    manganese: input.manganese ? String(input.manganese) : '',
    copper: input.copper ? String(input.copper) : '',
    iron: input.iron ? String(input.iron) : '',
    sulfur: input.sulfur ? String(input.sulfur) : '',
    molybdenum: input.molybdenum ? String(input.molybdenum) : '',
    baseSatK: input.baseSatK ? String(input.baseSatK) : '',
    baseSatCa: input.baseSatCa ? String(input.baseSatCa) : '',
    baseSatMg: input.baseSatMg ? String(input.baseSatMg) : '',
    soilHistory: mergedSoilHistory,
    cropHistory: mergedCropHistory,
    updatedAt: nowIso,
  };

  const next = matched
    ? existing.map((entry) => (entry.id === matched.id ? item : entry))
    : [item, ...existing];

  const sorted = [...next].sort((a, b) =>
    String(b.updatedAt || '').localeCompare(String(a.updatedAt || ''))
  );
  saveFarmSoilAnalyses(farmId, sorted);
  return { item, all: sorted, isUpdate: Boolean(matched) };
}

export function updateFarmSoilAnalysisById(
  farmId: string,
  id: string,
  input: Omit<SavedSoilAnalysis, 'id' | 'updatedAt'> & { analysisYear?: number }
): { item: SavedSoilAnalysis; all: SavedSoilAnalysis[] } | null {
  const existing = loadFarmSoilAnalyses(farmId);
  const found = existing.find((entry) => entry.id === id);
  if (!found) return null;

  const trimmedName = input.fieldName.trim() || found.fieldName;
  const nowIso = new Date().toISOString();
  const resolvedYear =
    input.analysisYear && input.analysisYear >= 1990 && input.analysisYear <= 2100
      ? Math.round(input.analysisYear)
      : new Date().getFullYear();

  const nextFieldArea =
    input.fieldArea !== undefined ? String(input.fieldArea).trim() : found.fieldArea || '';
  const nextCulture =
    input.currentCulture !== undefined ? String(input.currentCulture).trim() : found.currentCulture || '';
  const nextHybrid =
    input.hybridName !== undefined ? String(input.hybridName).trim() : found.hybridName || '';
  const nextSowingDate =
    input.sowingDate !== undefined ? String(input.sowingDate).trim() : found.sowingDate || '';
  const nextSoilType =
    input.soilType !== undefined ? input.soilType : found.soilType;
  const nextOrganicMatter =
    input.organicMatter !== undefined ? String(input.organicMatter).trim() : found.organicMatter || '';
  const nextWeatherLocation =
    input.weatherLocation !== undefined ? String(input.weatherLocation).trim() : found.weatherLocation || '';
  const nextWeatherLat =
    input.weatherLat !== undefined ? String(input.weatherLat).trim() : found.weatherLat || '';
  const nextWeatherLon =
    input.weatherLon !== undefined ? String(input.weatherLon).trim() : found.weatherLon || '';

  const soilHistory =
    input.soilHistory !== undefined
      ? input.soilHistory
      : mergeSoilHistory(found.soilHistory, {
          year: resolvedYear,
          recordedAt: nowIso,
          ph: String(input.ph ?? ''),
          cec: String(input.cec ?? ''),
          nitrogenAnalysis: String(input.nitrogenAnalysis ?? ''),
          phosphorus: String(input.phosphorus ?? ''),
          potassium: String(input.potassium ?? ''),
          calcium: String(input.calcium ?? ''),
          magnesium: String(input.magnesium ?? ''),
        });

  const cropHistory =
    input.cropHistory !== undefined
      ? input.cropHistory
      : mergeCropHistory(found.cropHistory, {
          year: resolveYearFromDateOrNow(nextSowingDate),
          culture: nextCulture,
          hybridName: nextHybrid,
          fieldArea: nextFieldArea,
          sowingDate: nextSowingDate,
          recordedAt: nowIso,
        });

  const item: SavedSoilAnalysis = {
    id: found.id,
    fieldName: trimmedName,
    fieldArea: nextFieldArea,
    currentCulture: nextCulture,
    hybridName: nextHybrid,
    sowingDate: nextSowingDate,
    ...(nextSoilType ? { soilType: nextSoilType } : {}),
    organicMatter: nextOrganicMatter,
    weatherLocation: nextWeatherLocation,
    weatherLat: nextWeatherLat,
    weatherLon: nextWeatherLon,
    nitrogenAnalysis: String(input.nitrogenAnalysis ?? ''),
    phosphorus: String(input.phosphorus ?? ''),
    potassium: String(input.potassium ?? ''),
    calcium: String(input.calcium ?? ''),
    magnesium: String(input.magnesium ?? ''),
    ph: String(input.ph ?? ''),
    cec: String(input.cec ?? ''),
    boron: input.boron ? String(input.boron) : '',
    zinc: input.zinc ? String(input.zinc) : '',
    manganese: input.manganese ? String(input.manganese) : '',
    copper: input.copper ? String(input.copper) : '',
    iron: input.iron ? String(input.iron) : '',
    sulfur: input.sulfur ? String(input.sulfur) : '',
    molybdenum: input.molybdenum ? String(input.molybdenum) : '',
    baseSatK: input.baseSatK ? String(input.baseSatK) : '',
    baseSatCa: input.baseSatCa ? String(input.baseSatCa) : '',
    baseSatMg: input.baseSatMg ? String(input.baseSatMg) : '',
    soilHistory,
    cropHistory,
    updatedAt: nowIso,
  };

  const next = existing.map((entry) => (entry.id === id ? item : entry));
  const sorted = [...next].sort((a, b) =>
    String(b.updatedAt || '').localeCompare(String(a.updatedAt || ''))
  );
  saveFarmSoilAnalyses(farmId, sorted);
  return { item, all: sorted };
}

export function deleteFarmSoilAnalysis(farmId: string, id: string): SavedSoilAnalysis[] {
  const remaining = loadFarmSoilAnalyses(farmId).filter((entry) => entry.id !== id);
  saveFarmSoilAnalyses(farmId, remaining);
  return remaining;
}

export function initializeEmptyFarmStorage(farmId: string): void {
  if (farmId === DEFAULT_FARM_ID) return;
  saveFarmReports(farmId, []);
  saveFarmStock(farmId, []);
  saveFarmMovements(farmId, []);
  saveFarmSoilAnalyses(farmId, []);
}

export function deleteFarmStorage(farmId: string): void {
  try {
    localStorage.removeItem(getFarmReportsStorageKey(farmId));
    localStorage.removeItem(getFarmStockStorageKey(farmId));
    localStorage.removeItem(getFarmMovementsStorageKey(farmId));
    localStorage.removeItem(getFarmScheduleOverridesStorageKey(farmId));
    localStorage.removeItem(getFarmSoilDraftStorageKey(farmId));
    localStorage.removeItem(getFarmSoilAnalysesStorageKey(farmId));
  } catch (err) {
    console.error('Failed to clean up farm storage', err);
  }
}

export interface FarmSummaryStats {
  reportsCount: number;
  totalAreaHa: number;
  stockItemsCount: number;
  totalStockKg: number;
}

export function getFarmSummaryStats(farmId: string): FarmSummaryStats {
  const reports = loadFarmReports(farmId);
  const stock = loadFarmStock(farmId);
  const totalAreaHa =
    Math.round(
      reports.reduce((acc, r) => acc + (parseFloat(r.formData?.fieldArea || '0') || 0), 0) * 100
    ) / 100;
  const totalStockKg =
    Math.round(stock.reduce((acc, s) => acc + (s.quantityKg || 0), 0) * 10) / 10;

  return {
    reportsCount: reports.length,
    totalAreaHa,
    stockItemsCount: stock.length,
    totalStockKg,
  };
}
