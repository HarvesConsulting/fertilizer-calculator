import React, { useEffect, useMemo, useState } from 'react';
import { CLOUD_SYNC_EVENT } from '../utils/cloudSync';
import type {
  BasicFertilizerSelections,
  CalculationResults,
  CompatibilityRule,
  ComplexFertilizer,
  CurrencyCode,
  FertilizerCatalogItem,
  FertilizerPriceItem,
  FertilizerStockItem,
  FertigationManualRates,
  FormData,
  NutrientNeeds,
  PriceParseTarget,
  SavedReport,
  SpringFertilizer,
} from '../types';
import {
  AMENDMENTS,
  SIMPLE_FERTILIZERS,
} from '../constants';
import {
  findScheduleKeyForCulture,
  getCultureDisplayName,
} from '../utils/cropReferenceStorage';
import {
  getEffectiveCultureParams,
  getEffectiveSoilUtilization,
} from '../utils/fertigationSettings';
import {
  DB_STORAGE_KEYS,
  getCompatibilityStatus,
  INITIAL_COMPATIBILITY_RULES,
  INITIAL_PRICE_ITEMS,
  loadCatalogFromStorage,
  loadFromDbStorage,
} from '../data/fertilizerDatabases';
import { DEFAULT_FARM_ID, loadFarmStock } from '../utils/farmProfiles';
import { calculateNutrientNeeds } from '../utils/nutrientCalculations';
import {
  calculateAmendmentSuppliedNutrients,
  calculateBasicCarryoverToStarter,
  calculateBasicComplexAutoRate,
  calculateBasicSurplus,
  calculateFertigationPlan,
  calculateNonIrrigatedNitrogenPlan,
  calculateStarterFertilizerAutoRate,
  getAdjustedFertigationNeedsForFullMode,
  getEffectiveAmendmentRateTons,
  isManualTopdressingMode,
  isNonIrrigatedTopdressingCrop,
  subtractBasicSuppliedFromFertigationNeeds,
  type SuppliedNutrients,
} from '../utils/fertigationCalculator';
import { Language, t } from '../i18n';
import {
  assessCoverageStatus,
  ConsolidatedComparisonTable,
  CoverageLegend,
  type SummaryFieldAnalysis,
} from './ConsolidatedComparisonTable';

declare const XLSX: any;

export interface ActiveAnalysisSystem {
  label: string;
  formData: FormData;
  results: CalculationResults;
  calculationType: 'basic' | 'fertigation' | 'full';
  basicFertilizers: BasicFertilizerSelections;
  selectedAmendment: string;
  complexFertilizer: ComplexFertilizer;
  springFertilizer: SpringFertilizer;
  nitrogenFertilizer: string;
  potassiumFertilizer?: string;
  springFertilizerRate: number | null;
  fertigationRates?: FertigationManualRates;
  manualMode?: boolean;
  fertigationRatios?: {
    calciumFactor: number;
    magnesiumFactor: number;
  };
}

export interface NutritionAnalysisViewProps {
  lang: Language;
  farmId?: string;
  farmName?: string;
  reports: SavedReport[];
  onOpenConstructor: () => void;
  onEditReport?: (report: SavedReport) => void;
  onParsePrices: (targets: PriceParseTarget[], label?: string) => void;
  onOpenStockDb: () => void;
}

export type StageKey = 'basic' | 'amendment' | 'starter' | 'fertigation';

export interface NomenclatureLine {
  key: string;
  fertilizerId: string | null;
  name: string;
  stage: StageKey;
  stageLabel: string;
  sourceLabel?: string;
  rateKgPerHa: number;
  totalKg: number;
  totalTons: number;
  stockAvailableKg: number;
  deficitKg: number;
  bestPrice: FertilizerPriceItem | null;
  costTotal: number | null;
  costPerHa: number | null;
  currency: CurrencyCode;
  note?: string;
}

const DEFAULT_SIMPLE_FERTILIZERS: Record<string, string> = {
  N: '34.4',
  P2O5: '19',
  K2O: '60',
  CaO: '35',
  MgO: '16',
};

export const CURRENCY_SYMBOLS: Record<CurrencyCode, string> = {
  UAH: '₴',
  USD: '$',
  EUR: '€',
};

function mapSimpleFertilizerId(element: string, pctVal: string): string | null {
  if (element === 'N') {
    if (pctVal === '34.4') return 'ammonium-nitrate';
    if (pctVal === '46') return 'urea';
    if (pctVal === '32') return 'kas-32';
    if (pctVal === '21') return 'ammonium-sulfate';
  }
  if (element === 'P2O5') {
    if (pctVal === '19') return 'superphosphate';
    if (pctVal === '46') return 'double-superphosphate';
    if (pctVal === '52') return 'ammophos';
  }
  if (element === 'K2O') {
    if (pctVal === '60') return 'potassium-chloride';
    if (pctVal === '52') return 'potassium-sulfate';
  }
  if (element === 'CaO') {
    if (pctVal === '26' || pctVal === '26.3') return 'calcium-nitrate';
    if (pctVal === '35') return 'gypsum';
  }
  if (element === 'MgO') {
    if (pctVal === '16') return 'magnesium-sulfate';
  }
  return null;
}

function mapAmendmentId(val: string): string | null {
  const normalized = (val || '').trim().toLowerCase();
  if (normalized === 'дефекат') return 'defecate';
  if (normalized === 'вапно') return 'lime';
  if (normalized === 'доломітове борошно') return 'dolomite';
  return null;
}

function approxEq(a: number, b: number): boolean {
  return Math.abs(a - b) < 0.15;
}

function matchComplexCatalogId(n: string, p: string, k: string): string | null {
  const nn = parseFloat(n || '0') || 0;
  const pp = parseFloat(p || '0') || 0;
  const kk = parseFloat(k || '0') || 0;
  if (approxEq(nn, 16) && approxEq(pp, 16) && approxEq(kk, 16)) return 'nitroammophoska-16';
  if (approxEq(nn, 9) && approxEq(pp, 25) && approxEq(kk, 25)) return 'diammophoska-9';
  if (approxEq(nn, 11) && approxEq(pp, 11) && approxEq(kk, 21)) return 'yaramila-cropcare';
  if (approxEq(nn, 12) && approxEq(pp, 12) && approxEq(kk, 17)) return 'rosafert-12';
  if (approxEq(nn, 20) && approxEq(pp, 20) && approxEq(kk, 20)) return 'npk-20-20-20';
  if (approxEq(nn, 2) && approxEq(pp, 2) && approxEq(kk, 1)) return 'chicken-manure';
  if (approxEq(nn, 12) && approxEq(pp, 52) && approxEq(kk, 0)) return 'ammophos';
  if (approxEq(nn, 12) && approxEq(pp, 61) && approxEq(kk, 0)) return 'map-soluble';
  if (approxEq(nn, 0) && approxEq(pp, 52) && approxEq(kk, 34)) return 'mkp-soluble';
  if (approxEq(nn, 13.5) && approxEq(pp, 0) && approxEq(kk, 46)) return 'potassium-nitrate';
  return null;
}

function getComplexDisplayName(
  n: string,
  p: string,
  k: string,
  kind: 'basic' | 'starter',
  matchedCatalogId: string | null,
  catalogNameById: Map<string, string>,
  loc: 'uk' | 'en' | 'es'
): string {
  if (matchedCatalogId) {
    const found = catalogNameById.get(matchedCatalogId);
    if (found) return found;
  }
  const nn = parseFloat(n || '0') || 0;
  const pp = parseFloat(p || '0') || 0;
  const kk = parseFloat(k || '0') || 0;
  if (approxEq(nn, 2) && approxEq(pp, 2) && approxEq(kk, 1)) {
    return loc === 'uk' ? 'Курячий послід (NPK 2-2-1)' : 'Chicken Manure (2-2-1)';
  }
  if (approxEq(nn, 16) && approxEq(pp, 16) && approxEq(kk, 16)) {
    return loc === 'uk' ? 'Нітроамофоска NPK 16-16-16' : 'Nitroammophoska 16-16-16';
  }
  if (approxEq(nn, 9) && approxEq(pp, 25) && approxEq(kk, 25)) {
    return loc === 'uk' ? 'Діамофоска NPK 9-25-25' : 'Diammophoska 9-25-25';
  }
  if (approxEq(nn, 11) && approxEq(pp, 11) && approxEq(kk, 21)) {
    return 'YaraMila CROPCARE 11-11-21';
  }
  if (approxEq(nn, 12) && approxEq(pp, 12) && approxEq(kk, 17)) {
    return 'ROSAFERT 12-12-17';
  }
  const formula = `${n || 0}-${p || 0}-${k || 0}`;
  if (kind === 'starter') {
    return loc === 'uk' ? `Стартове весняне (${formula})` : `Starter Fertilizer (${formula})`;
  }
  return loc === 'uk' ? `Комплексне осіннє (${formula})` : `Basic Complex (${formula})`;
}

function computeEffectiveComplexRate(
  complex: ComplexFertilizer | undefined,
  displayNeeds: NutrientNeeds[],
  manualMode = false
): number {
  if (!complex?.enabled) return 0;
  const savedRate = parseFloat(complex.rate || '0');
  if (manualMode || complex.isManualRate) return savedRate > 0 ? savedRate : 0;
  if (savedRate > 0) return savedRate;
  return calculateBasicComplexAutoRate(complex, displayNeeds);
}

export function normalizeFertNameKey(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, ' ');
}

export function assessSoilParam(
  param: 'n' | 'p' | 'k' | 'ca' | 'mg' | 'ph' | 'cec',
  rawValue: string,
  loc: 'uk' | 'en' | 'es'
): { level: 'low' | 'medium' | 'optimal' | 'high'; label: string } {
  const v = parseFloat(rawValue || '0') || 0;
  if (param === 'ph') {
    if (v <= 5.5) return { level: 'low', label: loc === 'uk' ? 'Сильнокислий (потрібне вапнування)' : 'Strongly acidic' };
    if (v <= 6.8) return { level: 'medium', label: loc === 'uk' ? 'Слабокислий (рекомендовано меліорант)' : 'Slightly acidic' };
    if (v <= 7.5) return { level: 'optimal', label: loc === 'uk' ? 'Нейтральний (оптимум)' : 'Neutral optimal' };
    return { level: 'high', label: loc === 'uk' ? 'Лужний' : 'Alkaline' };
  }
  if (param === 'n') {
    if (v < 15) return { level: 'low', label: loc === 'uk' ? 'Низький запас' : 'Low' };
    if (v <= 35) return { level: 'medium', label: loc === 'uk' ? 'Середній запас' : 'Medium' };
    return { level: 'optimal', label: loc === 'uk' ? 'Високий запас' : 'High' };
  }
  if (param === 'p') {
    if (v < 30) return { level: 'low', label: loc === 'uk' ? 'Дефіцит' : 'Deficit' };
    if (v < 50) return { level: 'medium', label: loc === 'uk' ? 'Помірний' : 'Moderate' };
    return { level: 'optimal', label: loc === 'uk' ? 'Достатній' : 'Sufficient' };
  }
  if (param === 'k') {
    if (v < 120) return { level: 'low', label: loc === 'uk' ? 'Дефіцит' : 'Deficit' };
    if (v <= 200) return { level: 'medium', label: loc === 'uk' ? 'Середній' : 'Medium' };
    return { level: 'optimal', label: loc === 'uk' ? 'Підвищений / достатній' : 'Sufficient' };
  }
  if (param === 'ca') {
    if (v < 1200) return { level: 'low', label: loc === 'uk' ? 'Низький' : 'Low' };
    if (v < 2000) return { level: 'medium', label: loc === 'uk' ? 'Помірний' : 'Moderate' };
    return { level: 'optimal', label: loc === 'uk' ? 'Достатній' : 'Sufficient' };
  }
  if (param === 'mg') {
    if (v < 80) return { level: 'low', label: loc === 'uk' ? 'Низький' : 'Low' };
    if (v < 150) return { level: 'medium', label: loc === 'uk' ? 'Помірний' : 'Moderate' };
    return { level: 'optimal', label: loc === 'uk' ? 'Оптимальний' : 'Optimal' };
  }
  // cec
  if (v < 10) return { level: 'low', label: loc === 'uk' ? 'Легкий ґрунт (дробне внесення)' : 'Low CEC' };
  if (v <= 20) return { level: 'optimal', label: loc === 'uk' ? 'Середня буферність' : 'Moderate CEC' };
  return { level: 'optimal', label: loc === 'uk' ? 'Висока буферність' : 'High CEC' };
}

export interface ExtractedSystemEntry {
  key: string;
  fertilizerId: string | null;
  fallbackName: string;
  stage: StageKey;
  stageLabel: string;
  rateKgPerHa: number;
  note?: string;
}

export interface WeeklyFertigationFertilizerItem {
  key: string;
  fertilizerId: string;
  fallbackName: string;
  activeInfo: string;
  rateKgPerHa: number;
}

export interface WeeklyFertigationBreakdownItem {
  week: number;
  fertilizers: WeeklyFertigationFertilizerItem[];
}

export interface ExtractedSystemBreakdown {
  entries: ExtractedSystemEntry[];
  weeklyFertigation: WeeklyFertigationBreakdownItem[];
  fertigationIdsForCompat: string[];
  suppliedActive: { N: number; P2O5: number; K2O: number; CaO: number; MgO: number };
  adjustedBaseFertigation: NutrientNeeds[];
  effectiveFertigationNeeds: NutrientNeeds[];
  results: CalculationResults;
  phVal: number;
  needsAmendment: boolean;
  effectiveAmendmentKey: string;
}

export function extractSystemBreakdown(
  sys: ActiveAnalysisSystem,
  catalogNameById: Map<string, string>,
  lang: Language,
  loc: 'uk' | 'en' | 'es'
): ExtractedSystemBreakdown {
  const { formData, calculationType } = sys;
  const phVal = parseFloat(formData.ph || '7.0') || 7.0;
  const needsAmendment = phVal <= 6.8;
  const baseCultureParams = getEffectiveCultureParams(formData.culture);
  const cultureParams =
    baseCultureParams && sys.fertigationRatios
      ? { ...baseCultureParams, ...sys.fertigationRatios }
      : baseCultureParams;
  const results = sys.results || calculateNutrientNeeds(formData);
  const showBasic = calculationType === 'basic' || calculationType === 'full';
  const showFertigation = calculationType === 'fertigation' || calculationType === 'full';
  const effectiveAmendmentKey = (sys.selectedAmendment || formData.amendment || '').trim();

  const entries: ExtractedSystemEntry[] = [];
  const weeklyFertigation: WeeklyFertigationBreakdownItem[] = [];
  const fertigationIdsForCompat: string[] = [];
  const suppliedActive = { N: 0, P2O5: 0, K2O: 0, CaO: 0, MgO: 0 };
  const basicSuppliedActive: SuppliedNutrients = { N: 0, P2O5: 0, K2O: 0, CaO: 0, MgO: 0 };

  // 1. Soil Amendment + Basic Application
  let displayNeeds = results.basic.map((n) => ({ ...n }));
  const appliedAmendSupplied = { CaO: 0, MgO: 0 };
  if ((showBasic || Boolean(effectiveAmendmentKey)) && effectiveAmendmentKey && needsAmendment) {
    const amendRateTons = getEffectiveAmendmentRateTons(formData);
    const amendSupplied = calculateAmendmentSuppliedNutrients(effectiveAmendmentKey, amendRateTons);
    const amendRateKg = Math.round(amendRateTons * 1000);
    const amendLabel =
      AMENDMENTS.find((a) => a.value === effectiveAmendmentKey)?.label[lang] ||
      effectiveAmendmentKey;
    if (amendRateKg > 0) {
      entries.push({
        key: `amendment-${effectiveAmendmentKey}`,
        fertilizerId: mapAmendmentId(effectiveAmendmentKey),
        fallbackName: amendLabel,
        stage: 'amendment',
        stageLabel: loc === 'uk' ? 'Меліорація ґрунту' : 'Soil Amendment',
        rateKgPerHa: amendRateKg,
        note: `pH ${phVal.toFixed(1)} → норма ${amendRateTons} т/га`,
      });
      if (amendSupplied.CaO > 0 || amendSupplied.MgO > 0) {
        suppliedActive.CaO += amendSupplied.CaO;
        suppliedActive.MgO += amendSupplied.MgO;
        basicSuppliedActive.CaO += amendSupplied.CaO;
        basicSuppliedActive.MgO += amendSupplied.MgO;
        appliedAmendSupplied.CaO += amendSupplied.CaO;
        appliedAmendSupplied.MgO += amendSupplied.MgO;
      }
    }
    if (showBasic && (amendSupplied.CaO > 0 || amendSupplied.MgO > 0)) {
      displayNeeds = displayNeeds.map((need) => {
        if (need.element === 'CaO') {
          return { ...need, norm: Math.round(Math.max(0, need.norm - amendSupplied.CaO)) };
        }
        if (need.element === 'MgO') {
          return { ...need, norm: Math.round(Math.max(0, need.norm - amendSupplied.MgO)) };
        }
        return need;
      });
    }
  }

  const isManualMode = Boolean(sys.manualMode);

  if (showBasic) {
    let finalNeeds = displayNeeds;
    const complexRate = computeEffectiveComplexRate(sys.complexFertilizer, displayNeeds, isManualMode);
    if (sys.complexFertilizer?.enabled && complexRate > 0) {
      const { n, p2o5, k2o, cao, mg, catalogId, name } = sys.complexFertilizer;
      const complexId = catalogId || matchComplexCatalogId(n, p2o5, k2o);
      const label =
        (complexId ? catalogNameById.get(complexId) : undefined) ||
        name ||
        getComplexDisplayName(n, p2o5, k2o, 'basic', complexId, catalogNameById, loc);
      entries.push({
        key: 'basic-complex',
        fertilizerId: complexId,
        fallbackName: label,
        stage: 'basic',
        stageLabel: loc === 'uk' ? 'Основне (комплексне)' : 'Basic (Complex)',
        rateKgPerHa: complexRate,
        note: `NPK ${n || 0}-${p2o5 || 0}-${k2o || 0}`,
      });
      const supN = complexRate * (parseFloat(n || '0') / 100);
      const supP = complexRate * (parseFloat(p2o5 || '0') / 100);
      const supK = complexRate * (parseFloat(k2o || '0') / 100);
      const supCa = complexRate * (parseFloat(cao || '0') / 100);
      const supMg = complexRate * (parseFloat(mg || '0') / 100);
      suppliedActive.N += supN;
      suppliedActive.P2O5 += supP;
      suppliedActive.K2O += supK;
      suppliedActive.CaO += supCa;
      suppliedActive.MgO += supMg;

      basicSuppliedActive.N += supN;
      basicSuppliedActive.P2O5 += supP;
      basicSuppliedActive.K2O += supK;
      basicSuppliedActive.CaO += supCa;
      basicSuppliedActive.MgO += supMg;

      finalNeeds = displayNeeds.map((need) => {
        if (need.element === 'N') return { ...need, norm: Math.round(Math.max(0, need.norm - supN)) };
        if (need.element === 'P2O5') return { ...need, norm: Math.round(Math.max(0, need.norm - supP)) };
        if (need.element === 'K2O') return { ...need, norm: Math.round(Math.max(0, need.norm - supK)) };
        if (need.element === 'CaO') return { ...need, norm: Math.round(Math.max(0, need.norm - supCa)) };
        if (need.element === 'MgO') return { ...need, norm: Math.round(Math.max(0, need.norm - supMg)) };
        return need;
      });
    }

    const simpleElements: ('P2O5' | 'K2O' | 'CaO' | 'MgO' | 'N')[] = ['P2O5', 'K2O', 'CaO', 'MgO', 'N'];
    simpleElements.forEach((element) => {
      const needObj = finalNeeds.find((n) => n.element === element);
      const needNorm = needObj?.norm ?? 0;
      const hasExplicitSelection =
        sys.basicFertilizers && Object.prototype.hasOwnProperty.call(sys.basicFertilizers, element);
      const selectionObj = hasExplicitSelection ? sys.basicFertilizers[element] : undefined;
      if (selectionObj?.skipBasic) return;

      let selectedPct = '';
      let fertRate = 0;
      let targetSupplied = 0;
      let isDefaultUsed = false;

      if (isManualMode) {
        selectedPct = selectionObj?.selectedFertilizer || '';
        const pctNum = parseFloat(selectedPct);
        fertRate = Math.max(0, selectionObj?.manualRate ?? 0);
        if (!pctNum || pctNum <= 0 || fertRate <= 0) return;
        targetSupplied = fertRate * (pctNum / 100);
      } else {
        if (needNorm <= 0) return;
        selectedPct = hasExplicitSelection
          ? selectionObj?.selectedFertilizer || ''
          : DEFAULT_SIMPLE_FERTILIZERS[element] || '';
        const pctNum = parseFloat(selectedPct);
        if (!pctNum || pctNum <= 0) return;
        const hasManualRate = Boolean(selectionObj && selectionObj.manualRate !== undefined);
        fertRate = hasManualRate
          ? Math.max(0, selectionObj?.manualRate ?? 0)
          : Math.round((needNorm / pctNum) * 100);
        if (fertRate <= 0) return;
        targetSupplied = hasManualRate ? fertRate * (pctNum / 100) : needNorm;
        isDefaultUsed = !hasExplicitSelection;
      }

      const fertId = selectionObj?.catalogId || mapSimpleFertilizerId(element, selectedPct);
      const simpleObj = (SIMPLE_FERTILIZERS[element] || []).find(
        (f) => String(f.value) === selectedPct
      );
      const catalogMatchedName = fertId ? catalogNameById.get(fertId) : undefined;
      const fallbackLabel =
        catalogMatchedName ||
        (selectionObj?.fertilizerName ? `${selectionObj.fertilizerName} (${selectedPct}%)` : undefined) ||
        (simpleObj
          ? `${simpleObj.label[lang]} (${selectedPct}%)`
          : `${element} (${selectedPct}%)`);
      entries.push({
        key: `basic-${element}`,
        fertilizerId: fertId,
        fallbackName: fallbackLabel,
        stage: 'basic',
        stageLabel: loc === 'uk' ? 'Основне внесення' : 'Basic Application',
        rateKgPerHa: fertRate,
        note: isDefaultUsed
          ? `${element} · автовибір за замовчуванням`
          : `${element} (${Math.round(targetSupplied * 10) / 10} кг д.р./га)`,
      });
      if (element === 'N') {
        suppliedActive.N += targetSupplied;
        basicSuppliedActive.N += targetSupplied;
      }
      if (element === 'P2O5') {
        suppliedActive.P2O5 += targetSupplied;
        basicSuppliedActive.P2O5 += targetSupplied;
      }
      if (element === 'K2O') {
        suppliedActive.K2O += targetSupplied;
        basicSuppliedActive.K2O += targetSupplied;
      }
      if (element === 'CaO') {
        suppliedActive.CaO += targetSupplied;
        basicSuppliedActive.CaO += targetSupplied;
      }
      if (element === 'MgO') {
        suppliedActive.MgO += targetSupplied;
        basicSuppliedActive.MgO += targetSupplied;
      }

      let sideAddedN = 0;
      if (selectionObj?.catalogId) {
        const catItem = loadCatalogFromStorage().find((c) => c.id === selectionObj.catalogId);
        if (catItem) {
          if (element !== 'N' && catItem.composition.n > 0) {
            const addN = fertRate * (catItem.composition.n / 100);
            suppliedActive.N += addN;
            basicSuppliedActive.N += addN;
            sideAddedN += addN;
          }
          if (element !== 'P2O5' && catItem.composition.p2o5 > 0) {
            const addP = fertRate * (catItem.composition.p2o5 / 100);
            suppliedActive.P2O5 += addP;
            basicSuppliedActive.P2O5 += addP;
          }
          if (element !== 'K2O' && catItem.composition.k2o > 0) {
            const addK = fertRate * (catItem.composition.k2o / 100);
            suppliedActive.K2O += addK;
            basicSuppliedActive.K2O += addK;
          }
          if (element !== 'CaO' && catItem.composition.cao > 0) {
            const addCa = fertRate * (catItem.composition.cao / 100);
            suppliedActive.CaO += addCa;
            basicSuppliedActive.CaO += addCa;
          }
          if (element !== 'MgO' && catItem.composition.mgo > 0) {
            const addMg = fertRate * (catItem.composition.mgo / 100);
            suppliedActive.MgO += addMg;
            basicSuppliedActive.MgO += addMg;
          }
        }
      } else if (element === 'P2O5' && selectedPct === '52') {
        const addN = fertRate * 0.12;
        suppliedActive.N += addN;
        basicSuppliedActive.N += addN;
        sideAddedN += addN;
      } else if (element === 'P2O5' && selectedPct === '19') {
        const addCa = fertRate * 0.12;
        suppliedActive.CaO += addCa;
        basicSuppliedActive.CaO += addCa;
      } else if (element === 'P2O5' && selectedPct === '46') {
        const addCa = fertRate * 0.10;
        suppliedActive.CaO += addCa;
        basicSuppliedActive.CaO += addCa;
      } else if (element === 'CaO' && (selectedPct === '26' || selectedPct === '26.3')) {
        const addN = fertRate * 0.155;
        suppliedActive.N += addN;
        basicSuppliedActive.N += addN;
        sideAddedN += addN;
      }

      if (!isManualMode && sideAddedN > 0) {
        finalNeeds = finalNeeds.map((need) =>
          need.element === 'N'
            ? { ...need, norm: Math.round(Math.max(0, need.norm - sideAddedN)) }
            : need
        );
      }
    });
  }

  const isLegacyRainfedCarrot = isNonIrrigatedTopdressingCrop(formData.culture);
  const isNonIrrigated = isManualTopdressingMode(formData);

  // In full mode, avoid double-counting soil enrichment already planned in basic
  const soilUtil = getEffectiveSoilUtilization();
  const adjustedBaseFertigation =
    showBasic && showFertigation && !isLegacyRainfedCarrot
      ? getAdjustedFertigationNeedsForFullMode(
          results.fertigation,
          results.basic,
          soilUtil,
          undefined,
          formData.soilType
        )
      : results.fertigation;

  // Dynamic fertigation demand credits soil enrichment only for basic fertilizers actually applied
  const dynamicBaseFertigation =
    showBasic && showFertigation && !isLegacyRainfedCarrot
      ? getAdjustedFertigationNeedsForFullMode(
          results.fertigation,
          results.basic,
          soilUtil,
          basicSuppliedActive,
          formData.soilType
        )
      : results.fertigation;

  // Only surplus above basic soil-correction needs (plus all basic N) offsets fertigation needs
  const basicSurplus: SuppliedNutrients = showBasic
    ? calculateBasicSurplus(results.basic, basicSuppliedActive, appliedAmendSupplied)
    : { N: 0, P2O5: 0, K2O: 0, CaO: 0, MgO: 0 };

  const effectiveFertigationNeeds = showBasic
    ? subtractBasicSuppliedFromFertigationNeeds(dynamicBaseFertigation, basicSurplus)
    : dynamicBaseFertigation;

  const basicCarryover = showBasic
    ? calculateBasicCarryoverToStarter({
        basicNeeds: results.basic,
        formData,
        selectedAmendment: effectiveAmendmentKey,
        complexFertilizer: sys.complexFertilizer,
        basicFertilizers: sys.basicFertilizers || {},
      })
    : { K2O: 0, CaO: 0, MgO: 0 };

  const hasBasicCarryover = basicCarryover.K2O > 0 || basicCarryover.CaO > 0 || basicCarryover.MgO > 0;

  // 2a. Starter Fertilizer (for full/fertigation modes, or basic-only mode)
  let effectiveStarterRate = sys.springFertilizerRate;
  const shouldProcessStarter =
    Boolean(sys.springFertilizer?.enabled) &&
    (isManualMode
      ? (sys.springFertilizerRate ?? 0) > 0
      : showFertigation || hasBasicCarryover || (sys.springFertilizerRate ?? 0) > 0);

  if (!isManualMode && shouldProcessStarter && !effectiveStarterRate) {
    const remK = effectiveFertigationNeeds.find((n) => n.element === 'K2O')?.norm ?? 0;
    const fallbackK = isLegacyRainfedCarrot
      ? (results.fertigation.find((n) => n.element === 'K2O')?.norm ?? 0)
      : 0;
    const autoCalc = calculateStarterFertilizerAutoRate({
      springFertilizer: sys.springFertilizer,
      remainingFertigationK2O: remK,
      fallbackBaseFertigationK2O: fallbackK,
      isNonIrrigated: isLegacyRainfedCarrot,
      basicCarryover,
      includeFertigationCompensation: showFertigation,
    });
    effectiveStarterRate = autoCalc.rate;
  }

  if (shouldProcessStarter && effectiveStarterRate && effectiveStarterRate > 0) {
    const { n, p, k, ca, mg, catalogId, name } = sys.springFertilizer;
    const starterId = catalogId || matchComplexCatalogId(n, p, k);
    const starterName =
      (starterId ? catalogNameById.get(starterId) : undefined) ||
      name ||
      getComplexDisplayName(n, p, k, 'starter', starterId, catalogNameById, loc);
    const baseNote = `NPK ${n || 0}-${p || 0}-${k || 0}`;
    entries.push({
      key: 'starter-spring',
      fertilizerId: starterId,
      fallbackName: starterName,
      stage: 'starter',
      stageLabel: loc === 'uk' ? 'Стартове внесення' : 'Starter Application',
      rateKgPerHa: effectiveStarterRate,
      note: baseNote,
    });
    suppliedActive.N += effectiveStarterRate * (parseFloat(n || '0') / 100);
    suppliedActive.P2O5 += effectiveStarterRate * (parseFloat(p || '0') / 100);
    suppliedActive.K2O += effectiveStarterRate * (parseFloat(k || '0') / 100);
    suppliedActive.CaO += effectiveStarterRate * (parseFloat(ca || '0') / 100);
    suppliedActive.MgO += effectiveStarterRate * (parseFloat(mg || '0') / 100);
  }

  // 2b. Fertigation (or Nitrogen Topdressing for rainfed carrot)
  if (showFertigation) {
    const cultureKey = isNonIrrigated ? undefined : findScheduleKeyForCulture(formData.culture);

    if (isNonIrrigated) {
      if (sys.fertigationRates?.topdressingItems !== undefined) {
        const tdStageLabel =
          loc === 'uk'
            ? 'Підживлення'
            : loc === 'es'
              ? 'Abonado de cobertera'
              : 'Topdressing';
        sys.fertigationRates.topdressingItems.forEach((item, idx) => {
          const rate = Math.max(0, Number(item.rateKgPerHa ?? 0) || 0);
          if (rate <= 0.05) return;
          const comp = item.composition || { n: 0, p2o5: 0, k2o: 0, cao: 0, mgo: 0 };
          const parts: string[] = [];
          if (comp.n > 0) parts.push(`N ${comp.n}%`);
          if (comp.p2o5 > 0) parts.push(`P₂O₅ ${comp.p2o5}%`);
          if (comp.k2o > 0) parts.push(`K₂O ${comp.k2o}%`);
          if (comp.cao > 0) parts.push(`CaO ${comp.cao}%`);
          if (comp.mgo > 0) parts.push(`MgO ${comp.mgo}%`);

          entries.push({
            key: `topdress-${item.id || idx}`,
            fertilizerId: item.catalogId,
            fallbackName: catalogNameById.get(item.catalogId) || item.fertilizerName,
            stage: 'fertigation',
            stageLabel: tdStageLabel,
            rateKgPerHa: rate,
            note: parts.join(' · ') || tdStageLabel,
          });
          suppliedActive.N += (rate * (comp.n || 0)) / 100;
          suppliedActive.P2O5 += (rate * (comp.p2o5 || 0)) / 100;
          suppliedActive.K2O += (rate * (comp.k2o || 0)) / 100;
          suppliedActive.CaO += (rate * (comp.cao || 0)) / 100;
          suppliedActive.MgO += (rate * (comp.mgo || 0)) / 100;
        });
      } else if (isLegacyRainfedCarrot) {
        const useManualTopdress = isManualMode || sys.fertigationRates !== undefined;
        const nPlan = calculateNonIrrigatedNitrogenPlan(
          sys.nitrogenFertilizer,
          useManualTopdress ? (sys.fertigationRates?.nitrogen ?? 0) : undefined
        );
        if (nPlan.physicalRateKgPerHa > 0.05) {
          entries.push({
            key: 'topdress-n',
            fertilizerId: nPlan.fertilizerId,
            fallbackName: nPlan.fertilizerId === 'urea' ? t('urea', lang) : t('ammoniumNitrate', lang),
            stage: 'fertigation',
            stageLabel:
              loc === 'uk'
                ? 'Підживлення'
                : loc === 'es'
                  ? 'Abonado de cobertera'
                  : 'Topdressing',
            rateKgPerHa: nPlan.physicalRateKgPerHa,
            note: `${nPlan.activeNitrogenKgPerHa} кг/га д.р. N (${nPlan.contentPct}%)`,
          });
          suppliedActive.N += nPlan.activeNitrogenKgPerHa;
        }
      }
    } else if (cultureParams) {
      const kId = sys.potassiumFertilizer === 'potassium-nitrate' ? 'potassium-nitrate' : 'potassium-sulfate';
      const kFallback = kId === 'potassium-nitrate' ? t('potassiumNitrate', lang) : t('potassiumSulfate', lang);
      const kPctInfo = kId === 'potassium-nitrate' ? 'K₂O 46% · N 13.5%' : 'K₂O 52%';
      const plan = calculateFertigationPlan({
        initialNeeds: effectiveFertigationNeeds,
        cultureKey,
        cultureParams,
        springFertilizer: sys.springFertilizer,
        nitrogenFertilizer: sys.nitrogenFertilizer,
        potassiumFertilizer: kId,
        manualRate: effectiveStarterRate ?? null,
        basicCarryover,
        manualFertigationRates: isManualMode ? (sys.fertigationRates || {}) : sys.fertigationRates,
        manualMode: isManualMode,
      });

      const nId = sys.nitrogenFertilizer === 'urea' ? 'urea' : 'ammonium-nitrate';
      const fertigationEntries: { key: string; id: string; fallback: string; rate: number }[] = [
        {
          key: 'fert-n',
          id: nId,
          fallback: nId === 'urea' ? t('urea', lang) : t('ammoniumNitrate', lang),
          rate: plan.totals.nitrogen,
        },
        {
          key: 'fert-p',
          id: 'phosphoric-acid',
          fallback: t('phosphoricAcid', lang),
          rate: plan.totals.phosphorus,
        },
        {
          key: 'fert-k',
          id: kId,
          fallback: kFallback,
          rate: plan.totals.potassium,
        },
        {
          key: 'fert-ca',
          id: 'calcium-nitrate',
          fallback: t('calciumNitrate', lang),
          rate: plan.totals.calcium,
        },
        {
          key: 'fert-mg',
          id: 'magnesium-sulfate',
          fallback: t('magnesiumSulfate', lang),
          rate: plan.totals.magnesium,
        },
      ];

      fertigationEntries.forEach((fe) => {
        if (fe.rate > 0.05) {
          fertigationIdsForCompat.push(fe.id);
          entries.push({
            key: fe.key,
            fertilizerId: fe.id,
            fallbackName: fe.fallback,
            stage: 'fertigation',
            stageLabel: loc === 'uk' ? 'Фертигація (за сезон)' : 'Fertigation (Season)',
            rateKgPerHa: Math.round(fe.rate * 10) / 10,
          });
        }
      });

      if (isManualMode || sys.fertigationRates !== undefined) {
        suppliedActive.N += plan.suppliedActive.N;
        suppliedActive.P2O5 += plan.suppliedActive.P2O5;
        suppliedActive.K2O += plan.suppliedActive.K2O;
        suppliedActive.CaO += plan.suppliedActive.CaO;
        suppliedActive.MgO += plan.suppliedActive.MgO;
      } else {
        plan.adjustedNeeds.forEach((n) => {
          if (n.element === 'N') suppliedActive.N += n.norm;
          if (n.element === 'P2O5') suppliedActive.P2O5 += n.norm;
          if (n.element === 'K2O') suppliedActive.K2O += n.norm;
          if (n.element === 'CaO') suppliedActive.CaO += n.norm;
          if (n.element === 'MgO') suppliedActive.MgO += n.norm;
        });
      }

      plan.weeklyPlan.forEach((w: any) => {
        if (!w) return;
        const nPctInfo = nId === 'urea' ? 'N 46.2%' : 'N 34.4%';
        const weekFerts: WeeklyFertigationFertilizerItem[] = [
          {
            key: `fert-n`,
            fertilizerId: nId,
            fallbackName: nId === 'urea' ? t('urea', lang) : t('ammoniumNitrate', lang),
            activeInfo: nPctInfo,
            rateKgPerHa: Math.round((w.nitrogen || 0) * 10) / 10,
          },
          {
            key: `fert-p`,
            fertilizerId: 'phosphoric-acid',
            fallbackName: t('phosphoricAcid', lang),
            activeInfo: 'P₂O₅ 61.6%',
            rateKgPerHa: Math.round((w.phosphorus || 0) * 10) / 10,
          },
          {
            key: `fert-k`,
            fertilizerId: kId,
            fallbackName: kFallback,
            activeInfo: kPctInfo,
            rateKgPerHa: Math.round((w.potassium || 0) * 10) / 10,
          },
          {
            key: `fert-ca`,
            fertilizerId: 'calcium-nitrate',
            fallbackName: t('calciumNitrate', lang),
            activeInfo: 'CaO 26.3% · N 15.5%',
            rateKgPerHa: Math.round((w.calcium || 0) * 10) / 10,
          },
          {
            key: `fert-mg`,
            fertilizerId: 'magnesium-sulfate',
            fallbackName: t('magnesiumSulfate', lang),
            activeInfo: 'MgO 16%',
            rateKgPerHa: Math.round((w.magnesium || 0) * 10) / 10,
          },
        ].filter((f) => f.rateKgPerHa > 0.05);

        if (weekFerts.length > 0) {
          weeklyFertigation.push({
            week: w.week,
            fertilizers: weekFerts,
          });
        }
      });
    }
  }

  return {
    entries,
    weeklyFertigation,
    fertigationIdsForCompat,
    suppliedActive,
    adjustedBaseFertigation,
    effectiveFertigationNeeds,
    results,
    phVal,
    needsAmendment,
    effectiveAmendmentKey,
  };
}

export function extractSystemFertilizerTargets(
  systems: ActiveAnalysisSystem[],
  catalog: FertilizerCatalogItem[],
  lang: Language
): PriceParseTarget[] {
  const loc: 'uk' | 'en' | 'es' = lang === 'uk' ? 'uk' : lang === 'es' ? 'es' : 'en';
  const catalogNameById = new Map<string, string>();
  catalog.forEach((c) => catalogNameById.set(c.id, c.name));

  const seen = new Set<string>();
  const targets: PriceParseTarget[] = [];

  systems.forEach((sys) => {
    const breakdown = extractSystemBreakdown(sys, catalogNameById, lang, loc);
    breakdown.entries.forEach((entry) => {
      const resolvedName =
        (entry.fertilizerId ? catalogNameById.get(entry.fertilizerId) : undefined) ||
        entry.fallbackName;
      const key = entry.fertilizerId || normalizeFertNameKey(resolvedName);
      if (!resolvedName || seen.has(key)) return;
      seen.add(key);
      targets.push({ fertilizerId: entry.fertilizerId, name: resolvedName });
    });
  });

  return targets;
}

export function savedReportToAnalysisSystem(
  rep: SavedReport,
  lang: Language
): ActiveAnalysisSystem {
  const cropName = getCultureDisplayName(rep.formData.culture, lang);
  const baseTitle = rep.formData.fieldName
    ? `${rep.formData.fieldName} (${cropName})`
    : cropName;
  const title = rep.formData.hybridName?.trim()
    ? `${baseTitle} · ${rep.formData.hybridName.trim()}`
    : baseTitle;
  return {
    label: title,
    formData: rep.formData,
    results: rep.results || calculateNutrientNeeds(rep.formData),
    calculationType: rep.calculationType,
    basicFertilizers: rep.basicFertilizers || {},
    selectedAmendment: rep.selectedAmendment || '',
    complexFertilizer: rep.complexFertilizer || {
      n: '',
      p2o5: '',
      k2o: '',
      cao: '',
      mg: '',
      rate: '',
      enabled: false,
    },
    springFertilizer: rep.springFertilizer || {
      n: '',
      p: '',
      k: '',
      ca: '',
      mg: '',
      enabled: false,
      kCompensation: 50,
    },
    nitrogenFertilizer: rep.manualMode ? (rep.nitrogenFertilizer ?? '') : (rep.nitrogenFertilizer || 'ammonium-nitrate'),
    potassiumFertilizer: rep.manualMode ? (rep.potassiumFertilizer ?? '') : (rep.potassiumFertilizer || 'potassium-sulfate'),
    springFertilizerRate: rep.springFertilizerRate ?? null,
    fertigationRates: rep.fertigationRates,
    manualMode: rep.manualMode,
    fertigationRatios: rep.fertigationRatios,
  };
}

export const NutritionAnalysisView: React.FC<NutritionAnalysisViewProps> = ({
  lang,
  farmId = DEFAULT_FARM_ID,
  farmName,
  reports,
  onOpenConstructor,
  onEditReport,
  onParsePrices,
  onOpenStockDb,
}) => {
  const loc = lang === 'uk' ? 'uk' : lang === 'es' ? 'es' : 'en';

  const [catalog, setCatalog] = useState<FertilizerCatalogItem[]>(() => loadCatalogFromStorage());
  const [stockItems, setStockItems] = useState<FertilizerStockItem[]>(() => loadFarmStock(farmId));
  const [priceItems, setPriceItems] = useState<FertilizerPriceItem[]>(() =>
    loadFromDbStorage(DB_STORAGE_KEYS.PRICES, INITIAL_PRICE_ITEMS)
  );
  const [compatRules, setCompatRules] = useState<CompatibilityRule[]>(() =>
    loadFromDbStorage(DB_STORAGE_KEYS.COMPATIBILITY, INITIAL_COMPATIBILITY_RULES)
  );

  useEffect(() => {
    const reload = () => {
      setCatalog(loadCatalogFromStorage());
      setStockItems(loadFarmStock(farmId));
      setPriceItems(loadFromDbStorage(DB_STORAGE_KEYS.PRICES, INITIAL_PRICE_ITEMS));
      setCompatRules(loadFromDbStorage(DB_STORAGE_KEYS.COMPATIBILITY, INITIAL_COMPATIBILITY_RULES));
    };
    reload();
    window.addEventListener(CLOUD_SYNC_EVENT, reload);
    return () => window.removeEventListener(CLOUD_SYNC_EVENT, reload);
  }, [farmId]);

  const sourceOptions = useMemo(() => {
    return reports.map((rep) => {
      const sys = savedReportToAnalysisSystem(rep, lang);
      const dateStr = new Date(rep.timestamp).toLocaleDateString(
        loc === 'uk' ? 'uk-UA' : loc === 'es' ? 'es-ES' : 'en-US',
        { day: '2-digit', month: '2-digit', year: 'numeric' }
      );
      return {
        id: `report-${rep.id}`,
        report: rep,
        dateStr,
        label: `${sys.label} (${dateStr})`,
        shortLabel: sys.label,
        system: sys,
      };
    });
  }, [reports, lang, loc]);

  const [selectedSourceId, setSelectedSourceId] = useState<string>(() =>
    sourceOptions.length > 1 ? 'all' : sourceOptions[0]?.id || ''
  );
  const [viewMode, setViewMode] = useState<'stages' | 'consolidated'>('consolidated');
  const [showSummaryTable, setShowSummaryTable] = useState<boolean>(false);

  useEffect(() => {
    if (sourceOptions.length === 0) {
      if (selectedSourceId !== '') setSelectedSourceId('');
      return;
    }
    if (sourceOptions.length === 1) {
      if (selectedSourceId !== sourceOptions[0].id) {
        setSelectedSourceId(sourceOptions[0].id);
      }
      return;
    }
    if (selectedSourceId !== 'all' && !sourceOptions.some((o) => o.id === selectedSourceId)) {
      setSelectedSourceId('all');
    }
  }, [sourceOptions, selectedSourceId]);

  const isAllMode = sourceOptions.length > 1 && selectedSourceId === 'all';

  const selectedEntry = useMemo(
    () =>
      isAllMode
        ? null
        : sourceOptions.find((o) => o.id === selectedSourceId) || sourceOptions[0] || null,
    [sourceOptions, selectedSourceId, isAllMode]
  );

  const catalogMap = useMemo(() => {
    const map = new Map<string, FertilizerCatalogItem>();
    catalog.forEach((c) => map.set(c.id, c));
    return map;
  }, [catalog]);

  const catalogNameById = useMemo(() => {
    const map = new Map<string, string>();
    catalog.forEach((c) => map.set(c.id, c.name));
    return map;
  }, [catalog]);

  // Stock maps: by fertilizerId and by normalized name
  const { stockByFertId, stockByNormName } = useMemo(() => {
    const byId = new Map<string, number>();
    const byName = new Map<string, number>();
    stockItems.forEach((s) => {
      byId.set(s.fertilizerId, (byId.get(s.fertilizerId) || 0) + s.quantityKg);
      const fertName =
        catalogMap.get(s.fertilizerId)?.name ||
        (s.fertilizerId.startsWith('custom:') ? s.fertilizerId.slice(7) : '');
      if (fertName) {
        const key = normalizeFertNameKey(fertName);
        byName.set(key, (byName.get(key) || 0) + s.quantityKg);
      }
    });
    return { stockByFertId: byId, stockByNormName: byName };
  }, [stockItems, catalogMap]);

  // Price maps: prefer UAH and lowest real price per ton, indexed by fertilizerId and normalized name
  const { priceByFertId, priceByNormName } = useMemo(() => {
    const pickBetter = (existing: FertilizerPriceItem | undefined, next: FertilizerPriceItem) => {
      if (!existing) return next;
      if (existing.currency !== 'UAH' && next.currency === 'UAH') return next;
      if (existing.currency === next.currency && next.currentPricePerTon < existing.currentPricePerTon) {
        return next;
      }
      return existing;
    };
    const byId = new Map<string, FertilizerPriceItem>();
    const byName = new Map<string, FertilizerPriceItem>();
    priceItems.forEach((p) => {
      byId.set(p.fertilizerId, pickBetter(byId.get(p.fertilizerId), p));
      const fertName =
        catalogMap.get(p.fertilizerId)?.name ||
        (p.fertilizerId.startsWith('custom:') ? p.fertilizerId.slice(7) : '');
      if (fertName) {
        const key = normalizeFertNameKey(fertName);
        byName.set(key, pickBetter(byName.get(key), p));
      }
    });
    return { priceByFertId: byId, priceByNormName: byName };
  }, [priceItems, catalogMap]);

  // Compute engineering breakdown for EVERY saved calculation
  const allSystemAnalyses = useMemo(() => {
    return sourceOptions.map((opt) => {
      const sys = opt.system;
      const { formData } = sys;
      const area = Math.max(0.01, parseFloat(formData.fieldArea || '1') || 1);
      const yieldVal = parseFloat(formData.plannedYield || '0') || 0;

      const breakdown = extractSystemBreakdown(sys, catalogNameById, lang, loc);
      const {
        entries,
        fertigationIdsForCompat,
        suppliedActive,
        effectiveFertigationNeeds,
        results,
        phVal,
        needsAmendment,
        effectiveAmendmentKey,
      } = breakdown;

      const makeLine = (entry: ExtractedSystemEntry): NomenclatureLine => {
        const totalKg = Math.round(entry.rateKgPerHa * area * 10) / 10;
        const totalTons = totalKg / 1000;
        const catalogName = entry.fertilizerId ? catalogMap.get(entry.fertilizerId)?.name : undefined;
        const displayName = catalogName || entry.fallbackName;
        const customKey = `custom:${displayName.trim()}`;
        const normNameKey = normalizeFertNameKey(displayName);

        const stockAvailableKg =
          (entry.fertilizerId ? stockByFertId.get(entry.fertilizerId) : undefined) ??
          stockByFertId.get(customKey) ??
          stockByNormName.get(normNameKey) ??
          0;
        const deficitKg = Math.max(0, totalKg - stockAvailableKg);
        const bestPrice =
          (entry.fertilizerId ? priceByFertId.get(entry.fertilizerId) : undefined) ??
          priceByFertId.get(customKey) ??
          priceByNormName.get(normNameKey) ??
          null;
        const currency: CurrencyCode = bestPrice?.currency || 'UAH';
        const costTotal = bestPrice ? totalTons * bestPrice.currentPricePerTon : null;
        const costPerHa = costTotal !== null ? costTotal / area : null;

        return {
          key: `${opt.id}-${entry.key}`,
          fertilizerId: entry.fertilizerId,
          name: displayName,
          stage: entry.stage,
          stageLabel: entry.stageLabel,
          sourceLabel: opt.shortLabel,
          rateKgPerHa: entry.rateKgPerHa,
          totalKg,
          totalTons,
          stockAvailableKg,
          deficitKg,
          bestPrice,
          costTotal,
          costPerHa,
          currency,
          note: entry.note,
        };
      };

      const lines: NomenclatureLine[] = entries.map(makeLine);

      const consolidatedMap = new Map<string, NomenclatureLine>();
      lines.forEach((line) => {
        const groupKey = line.fertilizerId || line.name.toLowerCase();
        const existing = consolidatedMap.get(groupKey);
        if (!existing) {
          consolidatedMap.set(groupKey, {
            ...line,
            key: `${opt.id}-cons-${groupKey}`,
            stageLabel: line.stageLabel,
          });
        } else {
          const nextTotalKg = Math.round((existing.totalKg + line.totalKg) * 10) / 10;
          const nextTotalTons = nextTotalKg / 1000;
          const nextRate = Math.round((existing.rateKgPerHa + line.rateKgPerHa) * 10) / 10;
          const nextDeficit = Math.max(0, nextTotalKg - existing.stockAvailableKg);
          const nextCostTotal = existing.bestPrice
            ? nextTotalTons * existing.bestPrice.currentPricePerTon
            : null;
          const nextCostPerHa = nextCostTotal !== null ? nextCostTotal / area : null;
          consolidatedMap.set(groupKey, {
            ...existing,
            rateKgPerHa: nextRate,
            totalKg: nextTotalKg,
            totalTons: nextTotalTons,
            deficitKg: nextDeficit,
            costTotal: nextCostTotal,
            costPerHa: nextCostPerHa,
            stageLabel: existing.stageLabel.includes(line.stageLabel)
              ? existing.stageLabel
              : `${existing.stageLabel} + ${line.stageLabel}`,
          });
        }
      });
      const consolidatedLines = Array.from(consolidatedMap.values());

      const compatConflicts: {
        sourceLabel: string;
        nameA: string;
        nameB: string;
        status: 'incompatible' | 'caution';
        reason: string;
      }[] = [];
      for (let i = 0; i < fertigationIdsForCompat.length; i += 1) {
        for (let j = i + 1; j < fertigationIdsForCompat.length; j += 1) {
          const idA = fertigationIdsForCompat[i];
          const idB = fertigationIdsForCompat[j];
          const res = getCompatibilityStatus(compatRules, idA, idB);
          if (res.status === 'incompatible' || res.status === 'caution') {
            compatConflicts.push({
              sourceLabel: opt.shortLabel,
              nameA: catalogMap.get(idA)?.name || idA,
              nameB: catalogMap.get(idB)?.name || idB,
              status: res.status,
              reason: res.reason || '',
            });
          }
        }
      }

      const totalPhysicalKg = consolidatedLines.reduce((acc, l) => acc + l.totalKg, 0);
      const totalDeficitKg = consolidatedLines.reduce((acc, l) => acc + l.deficitKg, 0);
      const pricedLines = consolidatedLines.filter((l) => l.costTotal !== null);
      const missingPriceLines = consolidatedLines.filter((l) => l.costTotal === null);
      const totalCostUah = consolidatedLines.reduce(
        (acc, l) => (l.costTotal !== null && l.currency === 'UAH' ? acc + l.costTotal : acc),
        0
      );
      const coveredByStockCount = consolidatedLines.filter(
        (l) => l.stockAvailableKg >= l.totalKg && l.totalKg > 0
      ).length;

      const stageBudget = {
        basic: lines
          .filter((l) => l.stage === 'basic' && l.costTotal !== null && l.currency === 'UAH')
          .reduce((a, b) => a + (b.costTotal || 0), 0),
        amendment: lines
          .filter((l) => l.stage === 'amendment' && l.costTotal !== null && l.currency === 'UAH')
          .reduce((a, b) => a + (b.costTotal || 0), 0),
        starter: lines
          .filter((l) => l.stage === 'starter' && l.costTotal !== null && l.currency === 'UAH')
          .reduce((a, b) => a + (b.costTotal || 0), 0),
        fertigation: lines
          .filter((l) => l.stage === 'fertigation' && l.costTotal !== null && l.currency === 'UAH')
          .reduce((a, b) => a + (b.costTotal || 0), 0),
      };

      const showBasicForSys = sys.calculationType === 'basic' || sys.calculationType === 'full';
      const showFertForSys = sys.calculationType === 'fertigation' || sys.calculationType === 'full';
      const isRainfedForSys = isNonIrrigatedTopdressingCrop(formData.culture);

      const elementMatrix = ['N', 'P2O5', 'K2O', 'CaO', 'MgO'].map((el) => {
        const basicNeed = showBasicForSys
          ? (results.basic.find((b) => b.element === el)?.norm ?? 0)
          : 0;
        const rawFertNeed = showFertForSys
          ? isRainfedForSys
            ? el === 'N'
              ? 50
              : 0
            : (breakdown.adjustedBaseFertigation.find((f) => f.element === el)?.norm ?? 0)
          : 0;
        const fertNeed = showFertForSys
          ? isRainfedForSys
            ? el === 'N'
              ? 50
              : 0
            : (effectiveFertigationNeeds.find((f) => f.element === el)?.norm ?? 0)
          : 0;
        const totalDemand = Math.round((basicNeed + rawFertNeed) * 10) / 10;
        const supplied =
          el === 'N'
            ? suppliedActive.N
            : el === 'P2O5'
              ? suppliedActive.P2O5
              : el === 'K2O'
                ? suppliedActive.K2O
                : el === 'CaO'
                  ? suppliedActive.CaO
                  : suppliedActive.MgO;
        const soilKey =
          el === 'N'
            ? formData.nitrogenAnalysis
            : el === 'P2O5'
              ? formData.phosphorus
              : el === 'K2O'
                ? formData.potassium
                : el === 'CaO'
                  ? formData.calcium
                  : formData.magnesium;
        return {
          element: el,
          soilValue: soilKey,
          basicNeed,
          fertNeed,
          rawFertNeed,
          totalDemand,
          supplied: Math.round(supplied * 10) / 10,
        };
      });

      return {
        option: opt,
        system: sys,
        area,
        yieldVal,
        phVal,
        needsAmendment,
        effectiveAmendmentKey,
        lines,
        consolidatedLines,
        totalPhysicalKg,
        totalDeficitKg,
        totalCostUah,
        pricedCount: pricedLines.length,
        missingPriceLines,
        coveredByStockCount,
        stageBudget,
        compatConflicts,
        elementMatrix,
      };
    });
  }, [sourceOptions, stockByFertId, stockByNormName, priceByFertId, priceByNormName, catalogMap, catalogNameById, compatRules, lang, loc]);

  // Combined analysis across ALL saved calculations
  const combinedAnalysis = useMemo(() => {
    if (allSystemAnalyses.length === 0) return null;

    const totalArea = allSystemAnalyses.reduce((sum, s) => sum + s.area, 0);
    const allLines = allSystemAnalyses.flatMap((s) => s.lines);

    const consolidatedMap = new Map<string, NomenclatureLine>();
    allLines.forEach((line) => {
      const groupKey = line.fertilizerId || line.name.toLowerCase();
      const existing = consolidatedMap.get(groupKey);
      if (!existing) {
        consolidatedMap.set(groupKey, {
          ...line,
          key: `all-cons-${groupKey}`,
          rateKgPerHa: totalArea > 0 ? Math.round((line.totalKg / totalArea) * 10) / 10 : line.rateKgPerHa,
          costPerHa:
            line.costTotal !== null && totalArea > 0 ? line.costTotal / totalArea : null,
          stageLabel: line.stageLabel,
          note: undefined,
        });
      } else {
        const nextTotalKg = Math.round((existing.totalKg + line.totalKg) * 10) / 10;
        const nextTotalTons = nextTotalKg / 1000;
        const nextDeficit = Math.max(0, nextTotalKg - existing.stockAvailableKg);
        const nextCostTotal = existing.bestPrice
          ? nextTotalTons * existing.bestPrice.currentPricePerTon
          : null;
        const nextCostPerHa =
          nextCostTotal !== null && totalArea > 0 ? nextCostTotal / totalArea : null;
        consolidatedMap.set(groupKey, {
          ...existing,
          rateKgPerHa: totalArea > 0 ? Math.round((nextTotalKg / totalArea) * 10) / 10 : 0,
          totalKg: nextTotalKg,
          totalTons: nextTotalTons,
          deficitKg: nextDeficit,
          costTotal: nextCostTotal,
          costPerHa: nextCostPerHa,
          stageLabel: existing.stageLabel.includes(line.stageLabel)
            ? existing.stageLabel
            : `${existing.stageLabel} + ${line.stageLabel}`,
        });
      }
    });

    const consolidatedLines = Array.from(consolidatedMap.values());
    const totalPhysicalKg = consolidatedLines.reduce((acc, l) => acc + l.totalKg, 0);
    const totalDeficitKg = consolidatedLines.reduce((acc, l) => acc + l.deficitKg, 0);
    const pricedLines = consolidatedLines.filter((l) => l.costTotal !== null);
    const missingPriceLines = consolidatedLines.filter((l) => l.costTotal === null);
    const totalCostUah = consolidatedLines.reduce(
      (acc, l) => (l.costTotal !== null && l.currency === 'UAH' ? acc + l.costTotal : acc),
      0
    );
    const coveredByStockCount = consolidatedLines.filter(
      (l) => l.stockAvailableKg >= l.totalKg && l.totalKg > 0
    ).length;

    const stageBudget = {
      basic: allSystemAnalyses.reduce((a, s) => a + s.stageBudget.basic, 0),
      amendment: allSystemAnalyses.reduce((a, s) => a + s.stageBudget.amendment, 0),
      starter: allSystemAnalyses.reduce((a, s) => a + s.stageBudget.starter, 0),
      fertigation: allSystemAnalyses.reduce((a, s) => a + s.stageBudget.fertigation, 0),
    };

    const phWarnings = allSystemAnalyses
      .filter((s) => s.needsAmendment && !s.effectiveAmendmentKey)
      .map((s) => ({
        id: s.option.id,
        label: s.option.shortLabel,
        phVal: s.phVal,
      }));

    const compatConflicts = allSystemAnalyses.flatMap((s) => s.compatConflicts);

    return {
      totalArea,
      lines: allLines,
      consolidatedLines,
      totalPhysicalKg,
      totalDeficitKg,
      totalCostUah,
      pricedCount: pricedLines.length,
      missingPriceLines,
      coveredByStockCount,
      stageBudget,
      phWarnings,
      compatConflicts,
    };
  }, [allSystemAnalyses]);

  const singleAnalysis = useMemo(() => {
    if (isAllMode) return null;
    if (!selectedEntry) return allSystemAnalyses[0] || null;
    return allSystemAnalyses.find((s) => s.option.id === selectedEntry.id) || allSystemAnalyses[0] || null;
  }, [allSystemAnalyses, selectedEntry, isAllMode]);

  const activeTotals = isAllMode ? combinedAnalysis : singleAnalysis;
  const activeArea = isAllMode ? combinedAnalysis?.totalArea || 1 : singleAnalysis?.area || 1;

  const handleExportXlsx = () => {
    if (!activeTotals || typeof XLSX === 'undefined') return;
    const rows = (viewMode === 'stages' ? activeTotals.lines : activeTotals.consolidatedLines).map((l) => ({
      ...(isAllMode && viewMode === 'stages' ? { 'Розрахунок / Поле': l.sourceLabel || '' } : {}),
      'Номенклатура (Добриво)': l.name,
      'Етап живлення': l.stageLabel,
      [isAllMode && viewMode === 'consolidated' ? 'Середня норма, кг/га' : 'Норма, кг/га']: Number(
        l.rateKgPerHa.toFixed(1)
      ),
      [`Кількість на ${Number(activeArea.toFixed(2))} га, кг`]: Number(l.totalKg.toFixed(1)),
      'Кількість, т': Number(l.totalTons.toFixed(3)),
      'Залишок на складі, кг': Number(l.stockAvailableKg.toFixed(1)),
      'Докупити, кг': Number(l.deficitKg.toFixed(1)),
      'Ціна за 1 т': l.bestPrice ? l.bestPrice.currentPricePerTon : 'Немає ціни',
      'Валюта': l.currency,
      'Джерело ціни': l.bestPrice
        ? l.bestPrice.sourceType === 'web_parsed'
          ? `Веб (${l.bestPrice.supplier})`
          : `Вручну (${l.bestPrice.supplier})`
        : '',
      'Вартість на площу': l.costTotal !== null ? Math.round(l.costTotal) : '',
      'Вартість на 1 га': l.costPerHa !== null ? Math.round(l.costPerHa) : '',
    }));

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows), 'Номенклатура і ціни');

    if (isAllMode) {
      const systemsSummaryRows = allSystemAnalyses.map((s) => ({
        'Поле / Культура': s.option.shortLabel,
        'Дата': s.option.dateStr,
        'Площа, га': s.area,
        'Врожайність, т/га': s.yieldVal,
        'Позицій добрив': s.consolidatedLines.length,
        'Маса добрив, кг': Number(s.totalPhysicalKg.toFixed(1)),
        'Маса добрив, т': Number((s.totalPhysicalKg / 1000).toFixed(3)),
        'Бюджет, ₴': s.pricedCount > 0 ? Math.round(s.totalCostUah) : '',
        'Бюджет на 1 га, ₴': s.pricedCount > 0 ? Math.round(s.totalCostUah / s.area) : '',
      }));
      XLSX.utils.book_append_sheet(
        wb,
        XLSX.utils.json_to_sheet(systemsSummaryRows),
        'Усі розрахунки'
      );
      XLSX.writeFile(wb, `analiz_usih_system_zhyvlennia_${allSystemAnalyses.length}.xlsx`);
    } else if (singleAnalysis) {
      const elementRows = singleAnalysis.elementMatrix.map((m) => {
        const cov = assessCoverageStatus(m.totalDemand, m.supplied, loc);
        return {
          'Елемент': m.element,
          'Вміст у ґрунті (мг/кг)': m.soilValue,
          'Основне внесення (д.р. кг/га)': m.basicNeed,
          'Фертигація (д.р. кг/га)': m.fertNeed,
          'Загальна потреба (д.р. кг/га)': m.totalDemand,
          'Покрито добривами (д.р. кг/га)': m.supplied,
          'Дефіцит / Профіцит (кг/га)': cov.diff,
          'Статус покриття': cov.label,
        };
      });
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(elementRows), 'Баланс по ґрунту');
      XLSX.writeFile(
        wb,
        `analiz_systemy_zhyvlennia_${singleAnalysis.system.formData.culture || 'plan'}.xlsx`
      );
    }
  };

  if (!activeTotals) {
    return (
      <main className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-8 md:p-12 text-center space-y-4">
        <h2 className="text-2xl font-bold text-slate-900 dark:text-slate-100">{t('analysisTitle', lang)}</h2>
        <p className="text-sm text-slate-600 dark:text-slate-300 max-w-xl mx-auto">
          {loc === 'uk'
            ? 'Немає збережених систем живлення для аналізу. Виконайте розрахунок у Конструкторі та натисніть «Зберегти в історію» або завантажте збережений звіт.'
            : 'No saved nutrition systems yet. Run a calculation in the Builder and click "Save to History", or load a saved report.'}
        </p>
        <button
          type="button"
          onClick={onOpenConstructor}
          className="px-5 py-2.5 text-sm font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg transition-colors"
        >
          {loc === 'uk' ? 'Перейти в Конструктор' : 'Open Builder'}
        </button>
      </main>
    );
  }

  const displayedLines =
    viewMode === 'stages' ? activeTotals.lines : activeTotals.consolidatedLines;

  const topCostDriver = [...activeTotals.consolidatedLines]
    .filter((l) => l.costTotal !== null && l.currency === 'UAH')
    .sort((a, b) => (b.costTotal || 0) - (a.costTotal || 0))[0];

  const soilCards = singleAnalysis
    ? [
        { label: 'N (нітратний)', val: `${singleAnalysis.system.formData.nitrogenAnalysis} мг/кг`, assess: assessSoilParam('n', singleAnalysis.system.formData.nitrogenAnalysis, loc) },
        { label: 'P₂O₅', val: `${singleAnalysis.system.formData.phosphorus} мг/кг`, assess: assessSoilParam('p', singleAnalysis.system.formData.phosphorus, loc) },
        { label: 'K₂O', val: `${singleAnalysis.system.formData.potassium} мг/кг`, assess: assessSoilParam('k', singleAnalysis.system.formData.potassium, loc) },
        { label: 'CaO', val: `${singleAnalysis.system.formData.calcium} мг/кг`, assess: assessSoilParam('ca', singleAnalysis.system.formData.calcium, loc) },
        { label: 'MgO', val: `${singleAnalysis.system.formData.magnesium} мг/кг`, assess: assessSoilParam('mg', singleAnalysis.system.formData.magnesium, loc) },
        { label: 'pH', val: singleAnalysis.system.formData.ph || '—', assess: assessSoilParam('ph', singleAnalysis.system.formData.ph, loc) },
        { label: 'ЄКО', val: `${singleAnalysis.system.formData.cec} мг-екв`, assess: assessSoilParam('cec', singleAnalysis.system.formData.cec, loc) },
      ]
    : [];

  if (showSummaryTable && allSystemAnalyses.length > 0) {
    const summaryFields: SummaryFieldAnalysis[] = allSystemAnalyses.map((item) => ({
      option: {
        id: item.option.id,
        report: item.option.report,
        dateStr: item.option.dateStr,
        shortLabel: item.option.shortLabel,
      },
      cultureKey: item.system.formData.culture,
      fieldName: item.system.formData.fieldName,
      hybridName: item.system.formData.hybridName,
      calculationType: item.system.calculationType,
      area: item.area,
      yieldVal: item.yieldVal,
      lines: item.lines,
      consolidatedLines: item.consolidatedLines,
      totalPhysicalKg: item.totalPhysicalKg,
      totalCostUah: item.totalCostUah,
      pricedCount: item.pricedCount,
      elementMatrix: item.elementMatrix,
    }));

    return (
      <ConsolidatedComparisonTable
        lang={lang}
        loc={loc}
        farmName={farmName}
        fields={summaryFields}
        onBack={() => setShowSummaryTable(false)}
        onSelectField={(optionId) => {
          setSelectedSourceId(optionId);
          setShowSummaryTable(false);
        }}
        onEditReport={onEditReport}
      />
    );
  }

  return (
    <main className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 md:p-8 space-y-8">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-5">
        <div className="space-y-1 max-w-3xl">
          <h2 className="text-2xl font-bold text-slate-900 dark:text-slate-100 tracking-tight">
            {t('analysisTitle', lang)}
            {farmName && (
              <span className="text-base font-semibold text-emerald-700 dark:text-emerald-400 ml-2">
                · {farmName}
              </span>
            )}
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-300">{t('analysisSubtitle', lang)}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setShowSummaryTable(true)}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-semibold text-indigo-700 dark:text-indigo-400 bg-indigo-50 dark:bg-indigo-950/40 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 border border-indigo-200 dark:border-indigo-800/70 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M3 10h18M3 14h18M10 3v18M4 5a1 1 0 011-1h14a1 1 0 011 1v14a1 1 0 01-1 1H5a1 1 0 01-1-1V5z" />
            </svg>
            <span>
              {loc === 'uk'
                ? 'Зведена таблиця'
                : loc === 'es'
                  ? 'Tabla resumen'
                  : 'Summary Table'}
            </span>
          </button>
          <button
            type="button"
            onClick={handleExportXlsx}
            className="px-4 py-2 text-sm font-semibold text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/40 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 border border-emerald-200 dark:border-emerald-800/70 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            {loc === 'uk' ? 'Експорт аналізу XLSX' : 'Export Analysis XLSX'}
          </button>
          <button
            type="button"
            onClick={() => {
              if (!isAllMode && singleAnalysis && onEditReport) {
                onEditReport(singleAnalysis.option.report);
              } else {
                onOpenConstructor();
              }
            }}
            className="px-4 py-2 text-sm font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            {!isAllMode && singleAnalysis && onEditReport
              ? loc === 'uk'
                ? 'Редагувати цей розрахунок'
                : 'Edit This Calculation'
              : loc === 'uk'
                ? 'Відкрити Конструктор'
                : 'Open Builder'}
          </button>
        </div>
      </div>

      {/* All Saved Calculations Selector Strip */}
      <section className="space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            {loc === 'uk'
              ? `Збережені розрахунки для аналізу (${allSystemAnalyses.length})`
              : `Saved Calculations for Analysis (${allSystemAnalyses.length})`}
          </div>
          {allSystemAnalyses.length > 1 && (
            <div className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              {loc === 'uk'
                ? `Загальна площа: ${Number((combinedAnalysis?.totalArea || 0).toFixed(2))} га`
                : `Total area: ${Number((combinedAnalysis?.totalArea || 0).toFixed(2))} ha`}
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {allSystemAnalyses.length > 1 && combinedAnalysis && (
            <button
              type="button"
              onClick={() => setSelectedSourceId('all')}
              className={`text-left p-3.5 rounded-xl border transition-all flex flex-col justify-between gap-2 ${
                isAllMode
                  ? 'border-emerald-600 bg-emerald-50/70 dark:bg-emerald-950/40 ring-2 ring-emerald-200 dark:ring-emerald-800'
                  : 'border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/45 hover:border-emerald-300 dark:hover:border-emerald-700/80 hover:bg-white dark:hover:bg-slate-800'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 uppercase tracking-wide">
                    {loc === 'uk' ? 'Зведений аналіз' : 'Combined Overview'}
                  </div>
                  <div className="font-bold text-sm text-slate-900 dark:text-slate-100 mt-0.5">
                    {loc === 'uk'
                      ? `Усі збережені розрахунки (${allSystemAnalyses.length})`
                      : `All Saved Calculations (${allSystemAnalyses.length})`}
                  </div>
                </div>
                <span className="text-xs font-bold px-2 py-0.5 rounded-md bg-emerald-600 text-white shrink-0 tabular-nums">
                  {Number(combinedAnalysis.totalArea.toFixed(1))} га
                </span>
              </div>
              <div className="flex items-center justify-between gap-2 text-xs text-slate-600 dark:text-slate-300 tabular-nums pt-1 border-t border-slate-200/70 dark:border-slate-800">
                <span>
                  {combinedAnalysis.totalPhysicalKg >= 1000
                    ? `${(combinedAnalysis.totalPhysicalKg / 1000).toFixed(2)} т`
                    : `${combinedAnalysis.totalPhysicalKg.toFixed(0)} кг`}
                </span>
                <span className="font-bold text-emerald-700 dark:text-emerald-400">
                  {combinedAnalysis.pricedCount > 0
                    ? `${Math.round(combinedAnalysis.totalCostUah).toLocaleString('uk-UA')} ₴`
                    : '—'}
                </span>
              </div>
            </button>
          )}

          {allSystemAnalyses.map((item) => {
            const isSelected = !isAllMode && singleAnalysis?.option.id === item.option.id;
            const cropLabel = getCultureDisplayName(item.system.formData.culture, lang);
            return (
              <button
                key={item.option.id}
                type="button"
                onClick={() => setSelectedSourceId(item.option.id)}
                className={`text-left p-3.5 rounded-xl border transition-all flex flex-col justify-between gap-2 ${
                  isSelected
                    ? 'border-emerald-600 bg-emerald-50/70 dark:bg-emerald-950/40 ring-2 ring-emerald-200 dark:ring-emerald-800'
                    : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-emerald-300 dark:hover:border-emerald-700/80 hover:bg-slate-50/50 dark:hover:bg-slate-800/70'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-bold text-sm text-slate-900 dark:text-slate-100 truncate">
                      {item.system.formData.fieldName
                        ? `${item.system.formData.fieldName} (${cropLabel})`
                        : cropLabel}
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5 tabular-nums">
                      {item.system.formData.hybridName ? `${item.system.formData.hybridName} · ` : ''}
                      {item.yieldVal} т/га · {item.option.dateStr}
                    </div>
                  </div>
                  <span className="text-xs font-semibold px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 shrink-0 tabular-nums">
                    {item.area} га
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2 text-xs text-slate-600 dark:text-slate-300 tabular-nums pt-1 border-t border-slate-100 dark:border-slate-800/80">
                  <span>
                    {item.totalPhysicalKg >= 1000
                      ? `${(item.totalPhysicalKg / 1000).toFixed(2)} т`
                      : `${item.totalPhysicalKg.toFixed(0)} кг`}{' '}
                    · {item.consolidatedLines.length} поз.
                  </span>
                  <span className="font-bold text-emerald-700 dark:text-emerald-400">
                    {item.pricedCount > 0
                      ? `${Math.round(item.totalCostUah).toLocaleString('uk-UA')} ₴`
                      : '—'}
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Active Context Summary Bar */}
      {!isAllMode && singleAnalysis && (
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-300 tabular-nums">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <strong className="text-slate-900 dark:text-slate-100 text-sm">{singleAnalysis.option.shortLabel}</strong>
            <span aria-hidden="true">·</span>
            <span>
              {loc === 'uk' ? 'Врожайність:' : 'Yield:'}{' '}
              <strong className="text-slate-900 dark:text-slate-100">{singleAnalysis.yieldVal} т/га</strong>
            </span>
            <span aria-hidden="true">·</span>
            <span>
              {loc === 'uk' ? 'Площа:' : 'Area:'}{' '}
              <strong className="text-slate-900 dark:text-slate-100">{singleAnalysis.area} га</strong>
            </span>
            <span aria-hidden="true">·</span>
            <span>
              {singleAnalysis.system.calculationType === 'basic'
                ? loc === 'uk' ? 'Основне внесення' : 'Basic only'
                : singleAnalysis.system.calculationType === 'fertigation'
                  ? loc === 'uk' ? 'Фертигація' : 'Fertigation only'
                  : loc === 'uk' ? 'Комплексна (Основне + Фертигація)' : 'Full Program'}
            </span>
          </div>
          {allSystemAnalyses.length > 1 && (
            <button
              type="button"
              onClick={() => setSelectedSourceId('all')}
              className="text-emerald-700 dark:text-emerald-400 hover:underline font-semibold whitespace-nowrap"
            >
              ← {loc === 'uk' ? `Показати всі (${allSystemAnalyses.length})` : `Show all (${allSystemAnalyses.length})`}
            </button>
          )}
        </div>
      )}

      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 tabular-nums">
        <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
          <div className="text-xs text-slate-500 dark:text-slate-400">
            {loc === 'uk' ? 'Номенклатура добрив' : 'Nomenclature Items'}
          </div>
          <div className="text-2xl font-bold text-slate-900 dark:text-slate-100 mt-1">
            {activeTotals.consolidatedLines.length}{' '}
            <span className="text-sm font-medium text-slate-500 dark:text-slate-400">поз.</span>
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            {isAllMode
              ? loc === 'uk'
                ? `${allSystemAnalyses.length} розрахунків · ${Number(activeArea.toFixed(1))} га`
                : `${allSystemAnalyses.length} systems · ${Number(activeArea.toFixed(1))} ha`
              : loc === 'uk'
                ? `${activeTotals.lines.length} застосувань за етапами`
                : `${activeTotals.lines.length} stage applications`}
          </div>
        </div>

        <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
          <div className="text-xs text-slate-500 dark:text-slate-400">
            {loc === 'uk' ? 'Загальна кількість (фіз. вага)' : 'Total Fertilizer Mass'}
          </div>
          <div className="text-2xl font-bold text-slate-900 dark:text-slate-100 mt-1">
            {activeTotals.totalPhysicalKg >= 1000
              ? `${(activeTotals.totalPhysicalKg / 1000).toFixed(2)} т`
              : `${activeTotals.totalPhysicalKg.toFixed(1)} кг`}
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            {(activeTotals.totalPhysicalKg / activeArea).toFixed(1)} кг/га (
            {activeTotals.totalPhysicalKg.toFixed(0)} кг всього)
          </div>
        </div>

        <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
          <div className="text-xs text-slate-500 dark:text-slate-400">
            {loc === 'uk' ? 'Загальна вартість (за реальними цінами)' : 'Total Estimated Cost'}
          </div>
          <div className="text-2xl font-bold text-emerald-700 dark:text-emerald-400 mt-1">
            {activeTotals.pricedCount > 0
              ? `${Math.round(activeTotals.totalCostUah).toLocaleString('uk-UA')} ₴`
              : '—'}
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400 mt-1 flex items-center justify-between gap-2">
            <span>
              {activeTotals.pricedCount > 0
                ? `${Math.round(activeTotals.totalCostUah / activeArea).toLocaleString('uk-UA')} ₴/га`
                : loc === 'uk'
                  ? 'Ціни ще не вказані'
                  : 'No prices yet'}
            </span>
            {activeTotals.missingPriceLines.length > 0 && (
              <button
                type="button"
                onClick={() =>
                  onParsePrices(
                    activeTotals.missingPriceLines.map((l) => ({
                      fertilizerId: l.fertilizerId,
                      name: l.name,
                    })),
                    loc === 'uk'
                      ? `Добрива без ціни (${activeTotals.missingPriceLines.length})`
                      : `Missing price items (${activeTotals.missingPriceLines.length})`
                  )
                }
                className="text-emerald-700 dark:text-emerald-400 hover:underline font-semibold"
              >
                {loc === 'uk'
                  ? `Без ціни: ${activeTotals.missingPriceLines.length}`
                  : `Missing: ${activeTotals.missingPriceLines.length}`}
              </button>
            )}
          </div>
        </div>

        <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
          <div className="text-xs text-slate-500 dark:text-slate-400">
            {loc === 'uk' ? 'Забезпеченість зі складу' : 'Warehouse Coverage'}
          </div>
          <div className="text-2xl font-bold text-slate-900 dark:text-slate-100 mt-1">
            {activeTotals.coveredByStockCount} / {activeTotals.consolidatedLines.length}
          </div>
          <div className="text-xs mt-1 flex items-center justify-between gap-2">
            <span
              className={
                activeTotals.totalDeficitKg > 0
                  ? 'text-amber-700 dark:text-amber-400 font-semibold'
                  : 'text-emerald-700 dark:text-emerald-400 font-semibold'
              }
            >
              {activeTotals.totalDeficitKg > 0
                ? loc === 'uk'
                  ? `Докупити: ${activeTotals.totalDeficitKg.toFixed(0)} кг`
                  : `Buy: ${activeTotals.totalDeficitKg.toFixed(0)} kg`
                : loc === 'uk'
                  ? 'Повністю на складі'
                  : 'Fully in stock'}
            </span>
            <button
              type="button"
              onClick={onOpenStockDb}
              className="text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white underline"
            >
              {loc === 'uk' ? 'Склад' : 'Stock'}
            </button>
          </div>
        </div>
      </div>

      {/* Section 1: Either All Saved Systems Comparison Table OR Single System Soil + NPK Balance */}
      {isAllMode ? (
        <section className="space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
              {loc === 'uk'
                ? `1. Порівняльна таблиця всіх збережених розрахунків (${allSystemAnalyses.length})`
                : `1. All Saved Nutrition Systems Comparison (${allSystemAnalyses.length})`}
            </h3>
            <span className="text-xs text-slate-500 dark:text-slate-400">
              {loc === 'uk'
                ? 'Натисніть «Детально» для перегляду аналізу ґрунту та балансу NPK по конкретному полю'
                : 'Click "Details" to inspect soil evaluation & NPK balance for any field'}
            </span>
          </div>

          <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-xl">
            <table className="min-w-full text-sm">
              <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-800 text-xs">
                <tr>
                  <th className="py-2.5 px-4 text-left font-semibold">
                    {loc === 'uk' ? 'Поле / Культура / Гібрид' : 'Field / Crop / Hybrid'}
                  </th>
                  <th className="py-2.5 px-3 text-right font-semibold">
                    {loc === 'uk' ? 'Площа' : 'Area'}
                  </th>
                  <th className="py-2.5 px-3 text-right font-semibold">
                    {loc === 'uk' ? 'Врожайність' : 'Yield'}
                  </th>
                  <th className="py-2.5 px-3 text-right font-semibold">
                    {loc === 'uk' ? 'Добрива (всього)' : 'Total Fertilizers'}
                  </th>
                  <th className="py-2.5 px-3 text-right font-semibold">
                    {loc === 'uk' ? 'Бюджет (всього / 1 га)' : 'Budget (total / ha)'}
                  </th>
                  <th className="py-2.5 px-4 text-right font-semibold">
                    {loc === 'uk' ? 'Дії' : 'Actions'}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800 tabular-nums">
                {allSystemAnalyses.map((item) => {
                  const cropName = getCultureDisplayName(item.system.formData.culture, lang);
                  return (
                    <tr key={item.option.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/70">
                      <td className="py-3 px-4">
                        <div className="font-bold text-slate-900 dark:text-slate-100">
                          {item.system.formData.fieldName
                            ? `${item.system.formData.fieldName} (${cropName})`
                            : cropName}
                        </div>
                        <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                          {item.system.formData.hybridName
                            ? `${t('hybridNameLabel', lang)}: ${item.system.formData.hybridName} · `
                            : ''}
                          {item.system.calculationType === 'basic'
                            ? loc === 'uk' ? 'Основне' : 'Basic'
                            : item.system.calculationType === 'fertigation'
                              ? loc === 'uk' ? 'Фертигація' : 'Fertigation'
                              : loc === 'uk' ? 'Комплексна' : 'Full'}{' '}
                          · {item.option.dateStr}
                        </div>
                      </td>
                      <td className="py-3 px-3 text-right font-semibold text-slate-800 dark:text-slate-100 whitespace-nowrap">
                        {item.area} га
                      </td>
                      <td className="py-3 px-3 text-right text-slate-700 dark:text-slate-200 whitespace-nowrap">
                        {item.yieldVal} т/га
                      </td>
                      <td className="py-3 px-3 text-right whitespace-nowrap">
                        <div className="font-semibold text-slate-900 dark:text-slate-100">
                          {item.totalPhysicalKg >= 1000
                            ? `${(item.totalPhysicalKg / 1000).toFixed(2)} т`
                            : `${item.totalPhysicalKg.toFixed(0)} кг`}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          {item.consolidatedLines.length} поз. · {(item.totalPhysicalKg / item.area).toFixed(0)} кг/га
                        </div>
                      </td>
                      <td className="py-3 px-3 text-right whitespace-nowrap">
                        {item.pricedCount > 0 ? (
                          <div>
                            <div className="font-bold text-emerald-700 dark:text-emerald-400">
                              {Math.round(item.totalCostUah).toLocaleString('uk-UA')} ₴
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400">
                              {Math.round(item.totalCostUah / item.area).toLocaleString('uk-UA')} ₴/га
                              {item.missingPriceLines.length > 0
                                ? ` · без ціни: ${item.missingPriceLines.length}`
                                : ''}
                            </div>
                          </div>
                        ) : (
                          <span className="text-xs text-slate-400">
                            {loc === 'uk' ? 'Немає цін' : 'No prices'}
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setSelectedSourceId(item.option.id)}
                            className="px-2.5 py-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/40 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 border border-emerald-200 dark:border-emerald-800/70 rounded-lg transition-colors"
                          >
                            {loc === 'uk' ? 'Детально' : 'Details'}
                          </button>
                          {onEditReport && (
                            <button
                              type="button"
                              onClick={() => onEditReport(item.option.report)}
                              className="px-2.5 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg transition-colors"
                            >
                              {t('editButton', lang)}
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      ) : singleAnalysis ? (
        <section className="space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
              {loc === 'uk'
                ? '1. Оцінка аналізу ґрунту та баланс елементів живлення'
                : '1. Soil Analysis & Nutrient Balance'}
            </h3>
            <span className="text-xs text-slate-500 dark:text-slate-400">
              {loc === 'uk' ? 'Розрахунок на 1 га (діюча речовина)' : 'Per 1 ha (active ingredient)'}
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5 tabular-nums">
            {soilCards.map((sc) => (
              <div key={sc.label} className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/45">
                <div className="text-xs text-slate-500 dark:text-slate-400">{sc.label}</div>
                <div className="text-base font-bold text-slate-900 dark:text-slate-100 mt-0.5">{sc.val}</div>
                <div
                  className={`text-[11px] font-medium mt-1 ${
                    sc.assess.level === 'low'
                      ? 'text-rose-700 dark:text-rose-400'
                      : sc.assess.level === 'medium'
                        ? 'text-amber-700 dark:text-amber-400'
                        : 'text-emerald-700 dark:text-emerald-400'
                  }`}
                >
                  {sc.assess.label}
                </div>
              </div>
            ))}
          </div>

          <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-xl">
            <table className="min-w-full text-sm">
              <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-800 text-xs">
                <tr>
                  <th className="py-2.5 px-4 text-left font-semibold">{loc === 'uk' ? 'Елемент' : 'Element'}</th>
                  <th className="py-2.5 px-3 text-right font-semibold">{loc === 'uk' ? 'У ґрунті (мг/кг)' : 'Soil (mg/kg)'}</th>
                  <th className="py-2.5 px-3 text-right font-semibold">{loc === 'uk' ? 'Основне (кг/га д.р.)' : 'Basic (kg/ha)'}</th>
                  <th className="py-2.5 px-3 text-right font-semibold">{loc === 'uk' ? 'Фертигація (кг/га д.р.)' : 'Fertigation (kg/ha)'}</th>
                  <th className="py-2.5 px-3 text-right font-semibold">{loc === 'uk' ? 'Потреба разом (кг/га)' : 'Total Need'}</th>
                  <th className="py-2.5 px-4 text-right font-semibold">{loc === 'uk' ? 'Покрито добривами (кг/га)' : 'Supplied'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800 tabular-nums">
                {singleAnalysis.elementMatrix.map((row) => {
                  const cov = assessCoverageStatus(row.totalDemand, row.supplied, loc);
                  const signedDiff =
                    Math.abs(cov.diff) < 0.05
                      ? '0'
                      : cov.diff > 0
                        ? `+${cov.diff}`
                        : `${cov.diff}`;
                  return (
                    <tr key={row.element} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/70">
                      <td className="py-2.5 px-4 font-bold text-slate-900 dark:text-slate-100">{row.element}</td>
                      <td className="py-2.5 px-3 text-right text-slate-600 dark:text-slate-300">{row.soilValue}</td>
                      <td className="py-2.5 px-3 text-right text-slate-700 dark:text-slate-200">{row.basicNeed}</td>
                      <td className="py-2.5 px-3 text-right text-slate-700 dark:text-slate-200">{row.fertNeed}</td>
                      <td className="py-2.5 px-3 text-right font-semibold text-slate-900 dark:text-slate-100">{row.totalDemand}</td>
                      <td
                        className={`py-2 px-4 text-right border-l border-white/80 ${cov.cellClass}`}
                        title={`${row.element}: ${cov.label} (${row.supplied} / ${row.totalDemand} кг/га)`}
                      >
                        <div className="font-bold text-sm leading-tight">{row.supplied}</div>
                        <div className={`text-[11px] font-medium mt-0.5 leading-tight ${cov.subtextClass}`}>
                          {row.totalDemand <= 0 && row.supplied <= 0
                            ? cov.label
                            : `${signedDiff} кг/га${cov.pct !== null ? ` · ${cov.pct}%` : ''} · ${cov.label}`}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <CoverageLegend loc={loc} />
        </section>
      ) : null}

      {/* Section 2: Nomenclature, Quantities, Stock & Prices */}
      <section className="space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
              {isAllMode
                ? loc === 'uk'
                  ? `2. Зведена номенклатура, кількість добрив та ціни по всіх розрахунках (${allSystemAnalyses.length})`
                  : `2. Combined Nomenclature, Quantities & Costs (${allSystemAnalyses.length} Systems)`
                : loc === 'uk'
                  ? '2. Аналіз номенклатури, кількості добрив та ціни'
                  : '2. Nomenclature, Quantity & Cost Analysis'}
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {loc === 'uk'
                ? 'Ціни беруться безпосередньо з «Бази цін та моніторингу», а наявність — із «Бази залишків».'
                : 'Linked directly to your real Price Monitoring and Warehouse Stock databases.'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {activeTotals.consolidatedLines.length > 0 && (
              <button
                type="button"
                onClick={() =>
                  onParsePrices(
                    activeTotals.consolidatedLines.map((l) => ({
                      fertilizerId: l.fertilizerId,
                      name: l.name,
                    })),
                    loc === 'uk'
                      ? `Усі добрива з аналізу (${activeTotals.consolidatedLines.length})`
                      : `All analysis fertilizers (${activeTotals.consolidatedLines.length})`
                  )
                }
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <svg xmlns="http://www.w3.org/2000/svg" className="h-3.5 w-3.5 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M21 12a9 9 0 01-9 9m9-9a9 9 0 00-9-9m9 9H3m9 9a9 9 0 01-9-9m9 9c1.657 0 3-4.03 3-9s-1.343-9-3-9m0 18c-1.657 0-3-4.03-3-9s1.343-9 3-9" />
                </svg>
                <span>
                  {loc === 'uk'
                    ? `Спарсити ціни всіх добрив (${activeTotals.consolidatedLines.length})`
                    : `Parse All Fertilizers (${activeTotals.consolidatedLines.length})`}
                </span>
              </button>
            )}
            <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg w-fit shrink-0">
              <button
                type="button"
                onClick={() => setViewMode('consolidated')}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                  viewMode === 'consolidated' ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm' : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {loc === 'uk' ? 'Зведена закупівля' : 'Consolidated'}
              </button>
              <button
                type="button"
                onClick={() => setViewMode('stages')}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                  viewMode === 'stages' ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm' : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {isAllMode
                  ? loc === 'uk'
                    ? 'По полях і етапах'
                    : 'By Field & Stage'
                  : loc === 'uk'
                    ? 'По етапах'
                    : 'By Stage'}
              </button>
            </div>
          </div>
        </div>

        <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-xl">
          <table className="min-w-full text-sm">
            <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-800 text-xs">
              <tr>
                <th className="py-3 px-4 text-left font-semibold">{loc === 'uk' ? 'Номенклатура (Добриво)' : 'Fertilizer'}</th>
                <th className="py-3 px-3 text-left font-semibold">
                  {isAllMode && viewMode === 'stages'
                    ? loc === 'uk'
                      ? 'Поле / Етап'
                      : 'Field / Stage'
                    : loc === 'uk'
                      ? 'Етап'
                      : 'Stage'}
                </th>
                <th className="py-3 px-3 text-right font-semibold">
                  {isAllMode && viewMode === 'consolidated'
                    ? loc === 'uk'
                      ? 'Сер. норма, кг/га'
                      : 'Avg Rate, kg/ha'
                    : loc === 'uk'
                      ? 'Норма, кг/га'
                      : 'Rate, kg/ha'}
                </th>
                <th className="py-3 px-3 text-right font-semibold">
                  {loc === 'uk'
                    ? `На ${Number(activeArea.toFixed(1))} га`
                    : `For ${Number(activeArea.toFixed(1))} ha`}
                </th>
                <th className="py-3 px-3 text-right font-semibold">{loc === 'uk' ? 'Склад / Докупити' : 'Stock / Need'}</th>
                <th className="py-3 px-3 text-right font-semibold">{loc === 'uk' ? 'Ціна / т (реальна)' : 'Real Price / t'}</th>
                <th className="py-3 px-4 text-right font-semibold">{loc === 'uk' ? 'Вартість' : 'Cost'}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800 tabular-nums">
              {displayedLines.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-slate-500 dark:text-slate-400">
                    {loc === 'uk'
                      ? 'За поточними даними аналізу ґрунту добрива не потрібні.'
                      : 'No fertilizers required for these soil parameters.'}
                  </td>
                </tr>
              ) : (
                displayedLines.map((line) => {
                  const sharePct =
                    activeTotals.totalCostUah > 0 && line.costTotal !== null && line.currency === 'UAH'
                      ? (line.costTotal / activeTotals.totalCostUah) * 100
                      : null;
                  return (
                    <tr key={line.key} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/70">
                      <td className="py-3 px-4">
                        <div className="font-semibold text-slate-900 dark:text-slate-100">{line.name}</div>
                        {line.note && <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{line.note}</div>}
                      </td>
                      <td className="py-3 px-3 text-xs text-slate-600 dark:text-slate-300">
                        {isAllMode && viewMode === 'stages' && line.sourceLabel && (
                          <div className="font-semibold text-slate-800 dark:text-slate-100">{line.sourceLabel}</div>
                        )}
                        <div>{line.stageLabel}</div>
                      </td>
                      <td className="py-3 px-3 text-right font-medium text-slate-800 dark:text-slate-100 whitespace-nowrap">
                        {line.rateKgPerHa.toFixed(1)} кг
                      </td>
                      <td className="py-3 px-3 text-right whitespace-nowrap">
                        <div className="font-bold text-slate-900 dark:text-slate-100">{line.totalKg.toLocaleString('uk-UA')} кг</div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">{line.totalTons.toFixed(2)} т</div>
                      </td>
                      <td className="py-3 px-3 text-right whitespace-nowrap">
                        <div className="text-xs text-slate-600 dark:text-slate-300">
                          {loc === 'uk' ? 'Склад:' : 'Stock:'} {line.stockAvailableKg.toLocaleString('uk-UA')} кг
                        </div>
                        {line.deficitKg > 0 ? (
                          <div className="text-xs font-semibold text-amber-700 dark:text-amber-400">
                            +{line.deficitKg.toLocaleString('uk-UA')} кг докупити
                          </div>
                        ) : (
                          <div className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">✓ Достатньо</div>
                        )}
                      </td>
                      <td className="py-3 px-3 text-right whitespace-nowrap">
                        {line.bestPrice ? (
                          <div>
                            <div className="font-semibold text-slate-900 dark:text-slate-100">
                              {line.bestPrice.currentPricePerTon.toLocaleString('uk-UA')} {CURRENCY_SYMBOLS[line.currency]}
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center justify-end gap-1.5">
                              <span>{line.bestPrice.sourceType === 'web_parsed' ? 'Веб' : 'Вручну'} · {line.bestPrice.supplier}</span>
                              <button
                                type="button"
                                onClick={() =>
                                  onParsePrices(
                                    [{ fertilizerId: line.fertilizerId, name: line.name }],
                                    line.name
                                  )
                                }
                                title={loc === 'uk' ? 'Спарсити актуальну ціну для цього добрива' : 'Re-parse price'}
                                className="text-emerald-700 dark:text-emerald-400 hover:underline font-semibold"
                              >
                                ↻
                              </button>
                            </div>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() =>
                              onParsePrices(
                                [{ fertilizerId: line.fertilizerId, name: line.name }],
                                line.name
                              )
                            }
                            className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:underline"
                          >
                            {loc === 'uk' ? '+ Вказати ціну' : '+ Set price'}
                          </button>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        {line.costTotal !== null ? (
                          <div>
                            <div className="font-bold text-slate-900 dark:text-slate-100">
                              {Math.round(line.costTotal).toLocaleString('uk-UA')} {CURRENCY_SYMBOLS[line.currency]}
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400">
                              {Math.round(line.costPerHa || 0).toLocaleString('uk-UA')} {CURRENCY_SYMBOLS[line.currency]}/га
                              {sharePct !== null ? ` (${sharePct.toFixed(0)}%)` : ''}
                            </div>
                          </div>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
            {displayedLines.length > 0 && (
              <tfoot className="bg-slate-50 dark:bg-slate-800/60 border-t-2 border-slate-200 dark:border-slate-800 font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                <tr>
                  <td colSpan={3} className="py-3 px-4 text-right">
                    {isAllMode
                      ? loc === 'uk'
                        ? `Разом по всіх системах (${allSystemAnalyses.length}):`
                        : `All Systems Total (${allSystemAnalyses.length}):`
                      : loc === 'uk'
                        ? 'Разом по системі:'
                        : 'System Total:'}
                  </td>
                  <td className="py-3 px-3 text-right whitespace-nowrap">
                    {activeTotals.totalPhysicalKg.toLocaleString('uk-UA')} кг ({(activeTotals.totalPhysicalKg / 1000).toFixed(2)} т)
                  </td>
                  <td className="py-3 px-3 text-right whitespace-nowrap text-amber-700 dark:text-amber-400">
                    {activeTotals.totalDeficitKg > 0
                      ? `+${activeTotals.totalDeficitKg.toLocaleString('uk-UA')} кг`
                      : '0 кг'}
                  </td>
                  <td className="py-3 px-3 text-right text-xs font-normal text-slate-500 dark:text-slate-400">
                    {activeTotals.pricedCount}/{activeTotals.consolidatedLines.length} з ціною
                  </td>
                  <td className="py-3 px-4 text-right text-emerald-700 dark:text-emerald-400 whitespace-nowrap">
                    {activeTotals.pricedCount > 0
                      ? `${Math.round(activeTotals.totalCostUah).toLocaleString('uk-UA')} ₴`
                      : '—'}
                  </td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </section>

      {/* Section 3: Stage Budget, Compatibility & Agronomic Findings */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Cost Breakdown by Stage */}
        <div className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/45 space-y-4">
          <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
            {loc === 'uk' ? '3. Структура витрат і цінові драйвери' : '3. Budget Breakdown & Cost Drivers'}
          </h3>
          <div className="space-y-2.5 tabular-nums text-sm">
            {[
              { label: loc === 'uk' ? 'Основне внесення' : 'Basic Application', val: activeTotals.stageBudget.basic },
              { label: loc === 'uk' ? 'Меліорація ґрунту' : 'Soil Amendment', val: activeTotals.stageBudget.amendment },
              { label: loc === 'uk' ? 'Стартове весняне' : 'Starter Fertilizer', val: activeTotals.stageBudget.starter },
              {
                label: (() => {
                  const hasNonIrrigated = isAllMode
                    ? allSystemAnalyses.some((s) => isManualTopdressingMode(s.option.system.formData))
                    : Boolean(singleAnalysis && isManualTopdressingMode(singleAnalysis.option.system.formData));
                  const hasIrrigated = isAllMode
                    ? allSystemAnalyses.some((s) => !isManualTopdressingMode(s.option.system.formData))
                    : !hasNonIrrigated;
                  if (hasNonIrrigated && !hasIrrigated) {
                    return loc === 'uk'
                      ? 'Підживлення (без поливу)'
                      : loc === 'es'
                        ? 'Cobertera (sin riego)'
                        : 'Topdressing (Non-irrigated)';
                  }
                  if (hasNonIrrigated && hasIrrigated) {
                    return loc === 'uk'
                      ? 'Фертигація / Підживлення'
                      : loc === 'es'
                        ? 'Fertirrigación / Cobertera'
                        : 'Fertigation / Topdressing';
                  }
                  return loc === 'uk' ? 'Фертигація (сезон)' : 'Fertigation';
                })(),
                val: activeTotals.stageBudget.fertigation,
              },
            ].map((st) => {
              const pct = activeTotals.totalCostUah > 0 ? (st.val / activeTotals.totalCostUah) * 100 : 0;
              return (
                <div key={st.label} className="space-y-1">
                  <div className="flex justify-between text-xs">
                    <span className="font-medium text-slate-700 dark:text-slate-200">{st.label}</span>
                    <span className="font-semibold text-slate-900 dark:text-slate-100">
                      {Math.round(st.val).toLocaleString('uk-UA')} ₴ ({pct.toFixed(0)}%)
                    </span>
                  </div>
                  <div className="h-2 bg-slate-200 dark:bg-slate-700 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-emerald-600 rounded-full"
                      style={{ width: `${Math.min(100, pct)}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>

          {topCostDriver && activeTotals.totalCostUah > 0 && (
            <div className="p-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg text-xs text-slate-700 dark:text-slate-200 leading-relaxed">
              <strong className="text-slate-900 dark:text-slate-100">{loc === 'uk' ? 'Основна стаття витрат:' : 'Top cost driver:'}</strong>{' '}
              {topCostDriver.name} —{' '}
              <strong className="text-emerald-700 dark:text-emerald-400">
                {Math.round(topCostDriver.costTotal || 0).toLocaleString('uk-UA')} ₴
              </strong>{' '}
              ({(((topCostDriver.costTotal || 0) / activeTotals.totalCostUah) * 100).toFixed(1)}% бюджету добрив).
            </div>
          )}

          {activeTotals.missingPriceLines.length > 0 && (
            <div className="p-3 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/70 rounded-lg text-xs text-amber-900 dark:text-amber-200 flex items-center justify-between gap-3">
              <span>
                {loc === 'uk'
                  ? `Для ${activeTotals.missingPriceLines.length} позицій немає реальної ціни в Базі цін — загальний бюджет пораховано частково.`
                  : `${activeTotals.missingPriceLines.length} item(s) have no price in the Price DB.`}
              </span>
              <button
                type="button"
                onClick={() =>
                  onParsePrices(
                    activeTotals.missingPriceLines.map((l) => ({
                      fertilizerId: l.fertilizerId,
                      name: l.name,
                    })),
                    loc === 'uk'
                      ? `Добрива без ціни (${activeTotals.missingPriceLines.length})`
                      : `Missing price items (${activeTotals.missingPriceLines.length})`
                  )
                }
                className="px-3 py-1.5 font-semibold text-amber-950 dark:text-amber-200 bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-700/80 rounded-md hover:bg-amber-100 dark:hover:bg-amber-900/60 whitespace-nowrap shrink-0"
              >
                {loc === 'uk' ? 'Спарсити / заповнити' : 'Parse / Add Prices'}
              </button>
            </div>
          )}
        </div>

        {/* Compatibility & Agronomic Diagnostics */}
        <div className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/45 space-y-4">
          <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
            {loc === 'uk' ? '4. Агрохімічний контроль і сумісність' : '4. Agronomic & Compatibility Audit'}
          </h3>

          <div className="space-y-2.5 text-xs">
            {isAllMode && combinedAnalysis
              ? combinedAnalysis.phWarnings.map((w) => (
                  <div key={w.id} className="p-3 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/70 text-amber-900 dark:text-amber-200">
                    <strong>{loc === 'uk' ? `Рекомендація по pH (${w.label}):` : `pH Warning (${w.label}):`}</strong>{' '}
                    {loc === 'uk'
                      ? `Кислотність ґрунту pH ${w.phVal.toFixed(1)} (≤ 6.8), але меліорант у розрахунку не обрано.`
                      : `Soil pH is ${w.phVal.toFixed(1)} without an amendment selected.`}
                  </div>
                ))
              : singleAnalysis &&
                singleAnalysis.needsAmendment &&
                !singleAnalysis.effectiveAmendmentKey && (
                  <div className="p-3 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/70 text-amber-900 dark:text-amber-200">
                    <strong>{loc === 'uk' ? 'Рекомендація по pH:' : 'pH Warning:'}</strong>{' '}
                    {loc === 'uk'
                      ? `Кислотність ґрунту pH ${singleAnalysis.phVal.toFixed(1)} (≤ 6.8), але меліорант у розрахунку не обрано. Розкислення підвищить доступність фосфору та кальцію.`
                      : `Soil pH is ${singleAnalysis.phVal.toFixed(1)} without an amendment selected.`}
                  </div>
                )}

            {activeTotals.compatConflicts.length > 0 ? (
              <div className="space-y-2">
                <div className="font-semibold text-slate-800 dark:text-slate-100">
                  {loc === 'uk'
                    ? 'Перевірка бакових сумішей для фертигації:'
                    : 'Fertigation Tank-Mix Check:'}
                </div>
                {activeTotals.compatConflicts.map((c, idx) => (
                  <div
                    key={idx}
                    className={`p-3 rounded-lg border ${
                      c.status === 'incompatible'
                        ? 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800/70 text-rose-900 dark:text-rose-200'
                        : 'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800/70 text-amber-900 dark:text-amber-200'
                    }`}
                  >
                    <div className="font-bold">
                      {c.status === 'incompatible' ? '✕ Несумісні в одному баку:' : '⚠ Змішувати обережно:'}{' '}
                      {c.nameA} + {c.nameB}
                      {isAllMode && c.sourceLabel ? (
                        <span className="font-normal opacity-80"> ({c.sourceLabel})</span>
                      ) : null}
                    </div>
                    {c.reason && <div className="mt-1 opacity-90">{c.reason}</div>}
                  </div>
                ))}
              </div>
            ) : (
              <div className="p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/70 text-emerald-900 dark:text-emerald-200">
                ✓{' '}
                {isAllMode
                  ? loc === 'uk'
                    ? 'Конфліктів сумісності у збережених схемах не виявлено.'
                    : 'No compatibility conflicts detected across saved systems.'
                  : loc === 'uk'
                    ? 'Конфліктів сумісності в обраній схемі не виявлено.'
                    : 'No compatibility conflicts detected.'}
              </div>
            )}
          </div>
        </div>
      </section>
    </main>
  );
};
