import { getEffectiveBaseCultureParams } from './cropReferenceStorage';
import type { CultureParams } from '../types';

export interface CropRatioOverride {
  calciumFactor: number;
  magnesiumFactor: number;
}

export interface SoilUtilizationSettings {
  N: number;
  P2O5: number;
  K2O: number;
  CaO: number;
  MgO: number;
}

export interface FertigationRatioSettings {
  mode: 'global' | 'per_crop';
  globalCalciumFactor: number;
  globalMagnesiumFactor: number;
  perCrop: Record<string, CropRatioOverride>;
  soilUtilization?: SoilUtilizationSettings;
}

export const FERTIGATION_RATIOS_STORAGE_KEY = 'agro-fertigation-ratios';
export const DEFAULT_CALCIUM_FACTOR = 0.5;
export const DEFAULT_MAGNESIUM_FACTOR = 0.2;

export const DEFAULT_SOIL_UTILIZATION: SoilUtilizationSettings = {
  N: 1,
  P2O5: 0.15,
  K2O: 0.3,
  CaO: 0.02,
  MgO: 0.1,
};

export const DEFAULT_FERTIGATION_RATIO_SETTINGS: FertigationRatioSettings = {
  mode: 'per_crop',
  globalCalciumFactor: DEFAULT_CALCIUM_FACTOR,
  globalMagnesiumFactor: DEFAULT_MAGNESIUM_FACTOR,
  perCrop: {},
  soilUtilization: { ...DEFAULT_SOIL_UTILIZATION },
};

function sanitizeFactor(value: unknown, fallback: number): number {
  const num = typeof value === 'number' ? value : parseFloat(String(value));
  if (!Number.isFinite(num) || num < 0) return fallback;
  return Math.round(num * 1000) / 1000;
}

function sanitizeUtilization(value: unknown, fallback: number): number {
  const num = typeof value === 'number' ? value : parseFloat(String(value));
  if (!Number.isFinite(num) || num < 0) return fallback;
  const clamped = Math.min(1, Math.max(0, num));
  return Math.round(clamped * 10000) / 10000;
}

export function getEffectiveSoilUtilization(
  settings?: FertigationRatioSettings
): SoilUtilizationSettings {
  const active = settings ?? loadFertigationRatioSettings();
  const src = active.soilUtilization;
  if (!src) return { ...DEFAULT_SOIL_UTILIZATION };
  return {
    N: sanitizeUtilization(src.N, DEFAULT_SOIL_UTILIZATION.N),
    P2O5: sanitizeUtilization(src.P2O5, DEFAULT_SOIL_UTILIZATION.P2O5),
    K2O: sanitizeUtilization(src.K2O, DEFAULT_SOIL_UTILIZATION.K2O),
    CaO: sanitizeUtilization(src.CaO, DEFAULT_SOIL_UTILIZATION.CaO),
    MgO: sanitizeUtilization(src.MgO, DEFAULT_SOIL_UTILIZATION.MgO),
  };
}

export function loadFertigationRatioSettings(): FertigationRatioSettings {
  try {
    const raw = localStorage.getItem(FERTIGATION_RATIOS_STORAGE_KEY);
    if (!raw) {
      return {
        ...DEFAULT_FERTIGATION_RATIO_SETTINGS,
        perCrop: {},
        soilUtilization: { ...DEFAULT_SOIL_UTILIZATION },
      };
    }
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') {
      return {
        ...DEFAULT_FERTIGATION_RATIO_SETTINGS,
        perCrop: {},
        soilUtilization: { ...DEFAULT_SOIL_UTILIZATION },
      };
    }
    const mode = parsed.mode === 'global' ? 'global' : 'per_crop';
    const globalCalciumFactor = sanitizeFactor(parsed.globalCalciumFactor, DEFAULT_CALCIUM_FACTOR);
    const globalMagnesiumFactor = sanitizeFactor(parsed.globalMagnesiumFactor, DEFAULT_MAGNESIUM_FACTOR);
    const perCrop: Record<string, CropRatioOverride> = {};

    if (parsed.perCrop && typeof parsed.perCrop === 'object') {
      Object.entries(parsed.perCrop).forEach(([cropKey, val]) => {
        if (!val || typeof val !== 'object') return;
        const base = getEffectiveBaseCultureParams(cropKey);
        const v = val as Partial<CropRatioOverride>;
        perCrop[cropKey] = {
          calciumFactor: sanitizeFactor(v.calciumFactor, base?.calciumFactor ?? DEFAULT_CALCIUM_FACTOR),
          magnesiumFactor: sanitizeFactor(v.magnesiumFactor, base?.magnesiumFactor ?? DEFAULT_MAGNESIUM_FACTOR),
        };
      });
    }

    const rawUtil =
      parsed.soilUtilization && typeof parsed.soilUtilization === 'object'
        ? (parsed.soilUtilization as Partial<SoilUtilizationSettings>)
        : {};
    const soilUtilization: SoilUtilizationSettings = {
      N: sanitizeUtilization(rawUtil.N, DEFAULT_SOIL_UTILIZATION.N),
      P2O5: sanitizeUtilization(rawUtil.P2O5, DEFAULT_SOIL_UTILIZATION.P2O5),
      K2O: sanitizeUtilization(rawUtil.K2O, DEFAULT_SOIL_UTILIZATION.K2O),
      CaO: sanitizeUtilization(rawUtil.CaO, DEFAULT_SOIL_UTILIZATION.CaO),
      MgO: sanitizeUtilization(rawUtil.MgO, DEFAULT_SOIL_UTILIZATION.MgO),
    };

    return {
      mode,
      globalCalciumFactor,
      globalMagnesiumFactor,
      perCrop,
      soilUtilization,
    };
  } catch {
    return {
      ...DEFAULT_FERTIGATION_RATIO_SETTINGS,
      perCrop: {},
      soilUtilization: { ...DEFAULT_SOIL_UTILIZATION },
    };
  }
}

export function saveFertigationRatioSettings(settings: FertigationRatioSettings): void {
  try {
    localStorage.setItem(FERTIGATION_RATIOS_STORAGE_KEY, JSON.stringify(settings));
  } catch (error) {
    console.error('Failed to save fertigation ratio settings:', error);
  }
}

export function clearCropRatioOverride(
  settings: FertigationRatioSettings,
  cropKey: string
): FertigationRatioSettings {
  if (!settings.perCrop[cropKey]) return settings;
  const nextPerCrop = { ...settings.perCrop };
  delete nextPerCrop[cropKey];
  const next: FertigationRatioSettings = {
    ...settings,
    perCrop: nextPerCrop,
  };
  saveFertigationRatioSettings(next);
  return next;
}

export function getEffectiveCultureParams(
  cultureKey: string,
  settings?: FertigationRatioSettings
): CultureParams | undefined {
  const base = getEffectiveBaseCultureParams(cultureKey);
  if (!base) return undefined;

  const activeSettings = settings ?? loadFertigationRatioSettings();
  if (activeSettings.mode === 'global') {
    return {
      ...base,
      calciumFactor: activeSettings.globalCalciumFactor,
      magnesiumFactor: activeSettings.globalMagnesiumFactor,
    };
  }

  const override = activeSettings.perCrop[cultureKey];
  if (!override) return base;

  return {
    ...base,
    calciumFactor: override.calciumFactor,
    magnesiumFactor: override.magnesiumFactor,
  };
}
