import React, { useMemo, useState } from 'react';
import type {
  BasicFertilizerSelections,
  CalculationResults,
  CompatibilityRule,
  ComplexFertilizer,
  CurrencyCode,
  FertilizerCatalogItem,
  FertilizerPriceItem,
  FertilizerStockItem,
  FormData,
  SavedReport,
  SpringFertilizer,
} from '../types';
import {
  AMENDMENTS,
  AMENDMENT_EFFECTS,
  CULTURES,
  CULTURE_PARAMS,
  FERTIGATION_CULTURES,
  SIMPLE_FERTILIZERS,
} from '../constants';
import {
  DB_STORAGE_KEYS,
  getCompatibilityStatus,
  INITIAL_COMPATIBILITY_RULES,
  INITIAL_FERTILIZER_CATALOG,
  INITIAL_PRICE_ITEMS,
  INITIAL_STOCK_ITEMS,
  loadFromDbStorage,
} from '../data/fertilizerDatabases';
import { calculateNutrientNeeds } from '../utils/nutrientCalculations';
import { calculateFertigationPlan } from '../utils/fertigationCalculator';
import { Language, t } from '../i18n';

declare const XLSX: any;

interface ActiveAnalysisSystem {
  label: string;
  formData: FormData;
  results: CalculationResults;
  calculationType: 'basic' | 'fertigation' | 'full';
  basicFertilizers: BasicFertilizerSelections;
  selectedAmendment: string;
  complexFertilizer: ComplexFertilizer;
  springFertilizer: SpringFertilizer;
  nitrogenFertilizer: string;
  springFertilizerRate: number | null;
}

interface NutritionAnalysisViewProps {
  lang: Language;
  activeSystems: ActiveAnalysisSystem[];
  reports: SavedReport[];
  onBack: () => void;
  onOpenConstructor: () => void;
  onOpenPricesDb: () => void;
  onOpenStockDb: () => void;
}

type StageKey = 'basic' | 'amendment' | 'starter' | 'fertigation';

interface NomenclatureLine {
  key: string;
  fertilizerId: string | null;
  name: string;
  stage: StageKey;
  stageLabel: string;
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
  P2O5: '19',
  K2O: '60',
  CaO: '35',
  MgO: '16',
};

const CURRENCY_SYMBOLS: Record<CurrencyCode, string> = {
  UAH: '₴',
  USD: '$',
  EUR: '€',
};

function mapSimpleFertilizerId(element: string, pctVal: string): string | null {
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
    if (pctVal === '26') return 'calcium-nitrate';
    if (pctVal === '35') return 'gypsum';
  }
  if (element === 'MgO') {
    if (pctVal === '16') return 'magnesium-sulfate';
  }
  return null;
}

function mapAmendmentId(val: string): string | null {
  if (val === 'вапно') return 'lime';
  if (val === 'доломітове борошно') return 'dolomite';
  return null;
}

function matchComplexCatalogId(n: string, p: string, k: string): string | null {
  const nn = parseFloat(n || '0');
  const pp = parseFloat(p || '0');
  const kk = parseFloat(k || '0');
  if (nn === 16 && pp === 16 && kk === 16) return 'nitroammophoska-16';
  if (nn === 9 && pp === 25 && kk === 25) return 'diammophoska-9';
  if (nn === 11 && pp === 11 && kk === 21) return 'yaramila-cropcare';
  if (nn === 12 && pp === 12 && kk === 17) return 'rosafert-12';
  if (nn === 20 && pp === 20 && kk === 20) return 'npk-20-20-20';
  return null;
}

function assessSoilParam(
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

export const NutritionAnalysisView: React.FC<NutritionAnalysisViewProps> = ({
  lang,
  activeSystems,
  reports,
  onBack,
  onOpenConstructor,
  onOpenPricesDb,
  onOpenStockDb,
}) => {
  const loc = lang === 'uk' ? 'uk' : lang === 'es' ? 'es' : 'en';

  const [catalog] = useState<FertilizerCatalogItem[]>(() =>
    loadFromDbStorage(DB_STORAGE_KEYS.CATALOG, INITIAL_FERTILIZER_CATALOG)
  );
  const [stockItems] = useState<FertilizerStockItem[]>(() =>
    loadFromDbStorage(DB_STORAGE_KEYS.STOCK, INITIAL_STOCK_ITEMS)
  );
  const [priceItems] = useState<FertilizerPriceItem[]>(() =>
    loadFromDbStorage(DB_STORAGE_KEYS.PRICES, INITIAL_PRICE_ITEMS)
  );
  const [compatRules] = useState<CompatibilityRule[]>(() =>
    loadFromDbStorage(DB_STORAGE_KEYS.COMPATIBILITY, INITIAL_COMPATIBILITY_RULES)
  );

  const sourceOptions = useMemo(() => {
    const opts: { id: string; label: string; system: ActiveAnalysisSystem }[] = [];
    activeSystems.forEach((sys, idx) => {
      opts.push({
        id: `active-${idx}`,
        label: sys.label,
        system: sys,
      });
    });
    reports.forEach((rep) => {
      const cropName =
        CULTURES.find((c) => c.key === rep.formData.culture)?.name[lang] || rep.formData.culture;
      const title = rep.formData.fieldName
        ? `${rep.formData.fieldName} (${cropName})`
        : cropName;
      opts.push({
        id: `report-${rep.id}`,
        label: `${loc === 'uk' ? 'Звіт' : 'Saved'}: ${title}`,
        system: {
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
          nitrogenFertilizer: rep.nitrogenFertilizer || 'ammonium-nitrate',
          springFertilizerRate: rep.springFertilizerRate ?? null,
        },
      });
    });
    return opts;
  }, [activeSystems, reports, lang, loc]);

  const [selectedSourceId, setSelectedSourceId] = useState<string>(
    () => sourceOptions[0]?.id || ''
  );
  const [viewMode, setViewMode] = useState<'stages' | 'consolidated'>('stages');

  const selectedEntry = useMemo(
    () => sourceOptions.find((o) => o.id === selectedSourceId) || sourceOptions[0] || null,
    [sourceOptions, selectedSourceId]
  );

  // Stock map: sum kg across warehouses per fertilizerId
  const stockByFertId = useMemo(() => {
    const map = new Map<string, number>();
    stockItems.forEach((s) => {
      map.set(s.fertilizerId, (map.get(s.fertilizerId) || 0) + s.quantityKg);
    });
    return map;
  }, [stockItems]);

  // Price map: prefer UAH and lowest real price per ton for a fertilizerId
  const priceByFertId = useMemo(() => {
    const map = new Map<string, FertilizerPriceItem>();
    priceItems.forEach((p) => {
      const existing = map.get(p.fertilizerId);
      if (!existing) {
        map.set(p.fertilizerId, p);
        return;
      }
      if (existing.currency !== 'UAH' && p.currency === 'UAH') {
        map.set(p.fertilizerId, p);
        return;
      }
      if (existing.currency === p.currency && p.currentPricePerTon < existing.currentPricePerTon) {
        map.set(p.fertilizerId, p);
      }
    });
    return map;
  }, [priceItems]);

  const catalogMap = useMemo(() => {
    const map = new Map<string, FertilizerCatalogItem>();
    catalog.forEach((c) => map.set(c.id, c));
    return map;
  }, [catalog]);

  // Full engineering breakdown of the selected nutrition system
  const analysisData = useMemo(() => {
    if (!selectedEntry) return null;
    const sys = selectedEntry.system;
    const { formData, calculationType } = sys;
    const area = Math.max(0.01, parseFloat(formData.fieldArea || '1') || 1);
    const yieldVal = parseFloat(formData.plannedYield || '0') || 0;
    const phVal = parseFloat(formData.ph || '7.0') || 7.0;
    const needsAmendment = phVal <= 6.8;
    const cultureParams = CULTURE_PARAMS[formData.culture];
    const results = sys.results || calculateNutrientNeeds(formData);
    const showBasic = calculationType === 'basic' || calculationType === 'full';
    const showFertigation = calculationType === 'fertigation' || calculationType === 'full';

    const lines: NomenclatureLine[] = [];

    const makeLine = (
      key: string,
      fertilizerId: string | null,
      fallbackName: string,
      stage: StageKey,
      stageLabel: string,
      rateKgPerHa: number,
      note?: string
    ): NomenclatureLine => {
      const totalKg = Math.round(rateKgPerHa * area * 10) / 10;
      const totalTons = totalKg / 1000;
      const stockAvailableKg = fertilizerId ? stockByFertId.get(fertilizerId) || 0 : 0;
      const deficitKg = Math.max(0, totalKg - stockAvailableKg);
      const bestPrice = fertilizerId ? priceByFertId.get(fertilizerId) || null : null;
      const currency: CurrencyCode = bestPrice?.currency || 'UAH';
      const costTotal = bestPrice ? totalTons * bestPrice.currentPricePerTon : null;
      const costPerHa = costTotal !== null ? costTotal / area : null;
      const catalogName = fertilizerId ? catalogMap.get(fertilizerId)?.name : undefined;

      return {
        key,
        fertilizerId,
        name: catalogName || fallbackName,
        stage,
        stageLabel,
        rateKgPerHa,
        totalKg,
        totalTons,
        stockAvailableKg,
        deficitKg,
        bestPrice,
        costTotal,
        costPerHa,
        currency,
        note,
      };
    };

    // Track total supplied active ingredients (kg/ha)
    const suppliedActive = { N: 0, P2O5: 0, K2O: 0, CaO: 0, MgO: 0 };

    // 1. Basic Application
    if (showBasic) {
      let displayNeeds = results.basic.map((n) => ({ ...n }));
      if (sys.selectedAmendment && needsAmendment) {
        const eff = AMENDMENT_EFFECTS[sys.selectedAmendment as keyof typeof AMENDMENT_EFFECTS];
        const amendRateTons = Math.round((7 - phVal) * 5);
        const amendRateKg = amendRateTons * 1000;
        const amendLabel =
          AMENDMENTS.find((a) => a.value === sys.selectedAmendment)?.label[lang] ||
          sys.selectedAmendment;
        if (amendRateKg > 0) {
          lines.push(
            makeLine(
              `amendment-${sys.selectedAmendment}`,
              mapAmendmentId(sys.selectedAmendment),
              amendLabel,
              'amendment',
              loc === 'uk' ? 'Меліорація ґрунту' : 'Soil Amendment',
              amendRateKg,
              `pH ${phVal.toFixed(1)} → норма ${amendRateTons} т/га`
            )
          );
          if (eff) {
            suppliedActive.CaO += eff.calcium * amendRateTons;
            suppliedActive.MgO += eff.magnesium * amendRateTons;
          }
        }
        if (eff) {
          displayNeeds = displayNeeds.map((need) => {
            if (need.element === 'CaO') {
              return { ...need, norm: Math.round(Math.max(0, need.norm - eff.calcium * amendRateTons)) };
            }
            if (need.element === 'MgO') {
              return { ...need, norm: Math.round(Math.max(0, need.norm - eff.magnesium * amendRateTons)) };
            }
            return need;
          });
        }
      }

      // Complex basic fertilizer
      let finalNeeds = displayNeeds;
      const complexRate = parseFloat(sys.complexFertilizer?.rate || '0');
      if (sys.complexFertilizer?.enabled && complexRate > 0) {
        const { n, p2o5, k2o, cao, mg } = sys.complexFertilizer;
        const complexId = matchComplexCatalogId(n, p2o5, k2o);
        const label = `Комплексне осіннє (${n || 0}-${p2o5 || 0}-${k2o || 0})`;
        lines.push(
          makeLine(
            'basic-complex',
            complexId,
            label,
            'basic',
            loc === 'uk' ? 'Основне (комплексне)' : 'Basic (Complex)',
            complexRate
          )
        );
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

        finalNeeds = displayNeeds.map((need) => {
          if (need.element === 'P2O5') return { ...need, norm: Math.round(Math.max(0, need.norm - supP)) };
          if (need.element === 'K2O') return { ...need, norm: Math.round(Math.max(0, need.norm - supK)) };
          if (need.element === 'CaO') return { ...need, norm: Math.round(Math.max(0, need.norm - supCa)) };
          if (need.element === 'MgO') return { ...need, norm: Math.round(Math.max(0, need.norm - supMg)) };
          return need;
        });
      }

      // Simple basic fertilizers
      finalNeeds.forEach((need) => {
        if (need.element === 'Меліорант' || need.norm <= 0) return;
        const selectedPct =
          sys.basicFertilizers[need.element]?.selectedFertilizer ||
          DEFAULT_SIMPLE_FERTILIZERS[need.element] ||
          '';
        const pctNum = parseFloat(selectedPct);
        if (!pctNum || pctNum <= 0) return;
        const fertRate = Math.round((need.norm / pctNum) * 100);
        const fertId = mapSimpleFertilizerId(need.element, selectedPct);
        const simpleObj = (SIMPLE_FERTILIZERS[need.element] || []).find(
          (f) => String(f.value) === selectedPct
        );
        const fallbackLabel = simpleObj
          ? `${simpleObj.label[lang]} (${selectedPct}%)`
          : `${need.element} (${selectedPct}%)`;
        const isDefaultUsed = !sys.basicFertilizers[need.element]?.selectedFertilizer;
        lines.push(
          makeLine(
            `basic-${need.element}`,
            fertId,
            fallbackLabel,
            'basic',
            loc === 'uk' ? 'Основне внесення' : 'Basic Application',
            fertRate,
            isDefaultUsed
              ? `${need.element} · автовибір за замовчуванням`
              : `${need.element} (${need.norm} кг д.р./га)`
          )
        );
        if (need.element === 'P2O5') suppliedActive.P2O5 += need.norm;
        if (need.element === 'K2O') suppliedActive.K2O += need.norm;
        if (need.element === 'CaO') suppliedActive.CaO += need.norm;
        if (need.element === 'MgO') suppliedActive.MgO += need.norm;
      });
    }

    // 2. Fertigation & Starter
    const fertigationIdsForCompat: string[] = [];
    if (showFertigation && cultureParams) {
      const cultureKey = Object.keys(FERTIGATION_CULTURES).find((key) =>
        FERTIGATION_CULTURES[key as keyof typeof FERTIGATION_CULTURES].startsWith(formData.culture)
      );

      // Starter rate calculation
      let effectiveStarterRate = sys.springFertilizerRate;
      if (sys.springFertilizer?.enabled && !effectiveStarterRate) {
        const kPct = parseFloat(sys.springFertilizer.k || '0');
        const initK = results.fertigation.find((n) => n.element === 'K2O')?.norm ?? 0;
        const comp = sys.springFertilizer.kCompensation ?? 50;
        if (kPct > 0 && initK > 0) {
          effectiveStarterRate = Math.round(((initK * (comp / 100)) / kPct) * 100);
        }
      }

      if (sys.springFertilizer?.enabled && effectiveStarterRate && effectiveStarterRate > 0) {
        const { n, p, k, ca, mg } = sys.springFertilizer;
        const starterId = matchComplexCatalogId(n, p, k);
        lines.push(
          makeLine(
            'starter-spring',
            starterId,
            `Стартове весняне (${n || 0}-${p || 0}-${k || 0})`,
            'starter',
            loc === 'uk' ? 'Стартове внесення' : 'Starter Application',
            effectiveStarterRate,
            `Компенсація K₂O ${sys.springFertilizer.kCompensation ?? 50}%`
          )
        );
        suppliedActive.N += effectiveStarterRate * (parseFloat(n || '0') / 100);
        suppliedActive.P2O5 += effectiveStarterRate * (parseFloat(p || '0') / 100);
        suppliedActive.K2O += effectiveStarterRate * (parseFloat(k || '0') / 100);
        suppliedActive.CaO += effectiveStarterRate * (parseFloat(ca || '0') / 100);
        suppliedActive.MgO += effectiveStarterRate * (parseFloat(mg || '0') / 100);
      }

      if (cultureKey) {
        const plan = calculateFertigationPlan({
          initialNeeds: results.fertigation,
          cultureKey,
          cultureParams,
          springFertilizer: sys.springFertilizer,
          nitrogenFertilizer: sys.nitrogenFertilizer,
          manualRate: effectiveStarterRate ?? null,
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
            id: 'potassium-sulfate',
            fallback: t('potassiumSulfate', lang),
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
            lines.push(
              makeLine(
                fe.key,
                fe.id,
                fe.fallback,
                'fertigation',
                loc === 'uk' ? 'Фертигація (за сезон)' : 'Fertigation (Season)',
                Math.round(fe.rate * 10) / 10
              )
            );
          }
        });

        // Add fertigation active ingredients
        plan.adjustedNeeds.forEach((n) => {
          if (n.element === 'N') suppliedActive.N += n.norm;
          if (n.element === 'P2O5') suppliedActive.P2O5 += n.norm;
          if (n.element === 'K2O') suppliedActive.K2O += n.norm;
          if (n.element === 'CaO') suppliedActive.CaO += n.norm;
          if (n.element === 'MgO') suppliedActive.MgO += n.norm;
        });
      }
    }

    // Consolidated nomenclature (merge identical fertilizerId/name across stages)
    const consolidatedMap = new Map<string, NomenclatureLine>();
    lines.forEach((line) => {
      const groupKey = line.fertilizerId || line.name.toLowerCase();
      const existing = consolidatedMap.get(groupKey);
      if (!existing) {
        consolidatedMap.set(groupKey, {
          ...line,
          key: `cons-${groupKey}`,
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

    // Compatibility issues across fertigation fertilizers
    const compatConflicts: { nameA: string; nameB: string; status: 'incompatible' | 'caution'; reason: string }[] = [];
    for (let i = 0; i < fertigationIdsForCompat.length; i += 1) {
      for (let j = i + 1; j < fertigationIdsForCompat.length; j += 1) {
        const idA = fertigationIdsForCompat[i];
        const idB = fertigationIdsForCompat[j];
        const res = getCompatibilityStatus(compatRules, idA, idB);
        if (res.status === 'incompatible' || res.status === 'caution') {
          compatConflicts.push({
            nameA: catalogMap.get(idA)?.name || idA,
            nameB: catalogMap.get(idB)?.name || idB,
            status: res.status,
            reason: res.reason || '',
          });
        }
      }
    }

    // Aggregates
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

    const elementMatrix = ['N', 'P2O5', 'K2O', 'CaO', 'MgO'].map((el) => {
      const basicNeed = results.basic.find((b) => b.element === el)?.norm ?? 0;
      const fertNeed = results.fertigation.find((f) => f.element === el)?.norm ?? 0;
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
        totalDemand: basicNeed + fertNeed,
        supplied: Math.round(supplied * 10) / 10,
      };
    });

    return {
      system: sys,
      area,
      yieldVal,
      phVal,
      needsAmendment,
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
  }, [selectedEntry, stockByFertId, priceByFertId, catalogMap, compatRules, lang, loc]);

  const handleExportXlsx = () => {
    if (!analysisData || typeof XLSX === 'undefined') return;
    const rows = (viewMode === 'stages' ? analysisData.lines : analysisData.consolidatedLines).map((l) => ({
      'Номенклатура (Добриво)': l.name,
      'Етап живлення': l.stageLabel,
      'Норма, кг/га': Number(l.rateKgPerHa.toFixed(1)),
      [`Кількість на ${analysisData.area} га, кг`]: Number(l.totalKg.toFixed(1)),
      'Кількість, т': Number(l.totalTons.toFixed(3)),
      'Залишок на складі, кг': Number(l.stockAvailableKg.toFixed(1)),
      'Докупити, кг': Number(l.deficitKg.toFixed(1)),
      'Ціна за 1 т': l.bestPrice ? l.bestPrice.currentPricePerTon : 'Немає ціни',
      'Валюта': l.currency,
      'Джерело ціни': l.bestPrice ? (l.bestPrice.sourceType === 'web_parsed' ? `Веб (${l.bestPrice.supplier})` : `Вручну (${l.bestPrice.supplier})`) : '',
      'Вартість на площу': l.costTotal !== null ? Math.round(l.costTotal) : '',
      'Вартість на 1 га': l.costPerHa !== null ? Math.round(l.costPerHa) : '',
    }));

    const elementRows = analysisData.elementMatrix.map((m) => ({
      'Елемент': m.element,
      'Вміст у ґрунті (мг/кг)': m.soilValue,
      'Основне внесення (д.р. кг/га)': m.basicNeed,
      'Фертигація (д.р. кг/га)': m.fertNeed,
      'Загальна потреба (д.р. кг/га)': m.totalDemand,
      'Внесено добривами (д.р. кг/га)': m.supplied,
    }));

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows), 'Номенклатура і ціни');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(elementRows), 'Баланс по ґрунту');
    XLSX.writeFile(wb, `analiz_systemy_zhyvlennia_${analysisData.system.formData.culture || 'plan'}.xlsx`);
  };

  if (!analysisData) {
    return (
      <main className="bg-white rounded-2xl border border-slate-200 p-8 md:p-12 text-center space-y-4">
        <h2 className="text-2xl font-bold text-slate-900">{t('analysisTitle', lang)}</h2>
        <p className="text-sm text-slate-600 max-w-xl mx-auto">
          {loc === 'uk'
            ? 'Спочатку заповніть аналіз ґрунту та розрахуйте систему живлення в Конструкторі або завантажте збережений звіт.'
            : 'Complete a soil analysis and calculation in the Builder first.'}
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

  const displayedLines = viewMode === 'stages' ? analysisData.lines : analysisData.consolidatedLines;
  const { formData } = analysisData.system;
  const cultureLabel = CULTURES.find((c) => c.key === formData.culture)?.name[lang] || formData.culture || '—';

  const soilCards = [
    { label: 'N (нітратний)', val: `${formData.nitrogenAnalysis} мг/кг`, assess: assessSoilParam('n', formData.nitrogenAnalysis, loc) },
    { label: 'P₂O₅', val: `${formData.phosphorus} мг/кг`, assess: assessSoilParam('p', formData.phosphorus, loc) },
    { label: 'K₂O', val: `${formData.potassium} мг/кг`, assess: assessSoilParam('k', formData.potassium, loc) },
    { label: 'CaO', val: `${formData.calcium} мг/кг`, assess: assessSoilParam('ca', formData.calcium, loc) },
    { label: 'MgO', val: `${formData.magnesium} мг/кг`, assess: assessSoilParam('mg', formData.magnesium, loc) },
    { label: 'pH', val: formData.ph || '—', assess: assessSoilParam('ph', formData.ph, loc) },
    { label: 'ЄКО', val: `${formData.cec} мг-екв`, assess: assessSoilParam('cec', formData.cec, loc) },
  ];

  const topCostDriver = [...analysisData.consolidatedLines]
    .filter((l) => l.costTotal !== null && l.currency === 'UAH')
    .sort((a, b) => (b.costTotal || 0) - (a.costTotal || 0))[0];

  return (
    <main className="bg-white rounded-2xl border border-slate-200 p-5 md:p-8 space-y-8">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-slate-200 pb-5">
        <div className="space-y-1 max-w-3xl">
          <h2 className="text-2xl font-bold text-slate-900 tracking-tight">{t('analysisTitle', lang)}</h2>
          <p className="text-sm text-slate-600">{t('analysisSubtitle', lang)}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleExportXlsx}
            className="px-4 py-2 text-sm font-semibold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-lg transition-colors whitespace-nowrap"
          >
            {loc === 'uk' ? 'Експорт аналізу XLSX' : 'Export Analysis XLSX'}
          </button>
          <button
            type="button"
            onClick={onOpenConstructor}
            className="px-4 py-2 text-sm font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg transition-colors whitespace-nowrap"
          >
            {loc === 'uk' ? 'Змінити у Конструкторі' : 'Edit in Builder'}
          </button>
          <button
            type="button"
            onClick={onBack}
            className="px-4 py-2 text-sm font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap"
          >
            {loc === 'uk' ? 'На головну' : 'Home'}
          </button>
        </div>
      </div>

      {/* System Selector + Crop Context */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 p-4 rounded-xl bg-slate-50 border border-slate-200">
        <div className="flex flex-col sm:flex-row sm:items-center gap-3 flex-1 min-w-0">
          <label className="text-xs font-semibold text-slate-600 whitespace-nowrap">
            {loc === 'uk' ? 'Система для аналізу:' : 'System to analyze:'}
          </label>
          <select
            value={selectedEntry?.id || ''}
            onChange={(e) => setSelectedSourceId(e.target.value)}
            className="px-3 py-2 bg-white border border-slate-300 rounded-lg text-sm font-semibold text-slate-900 max-w-md"
          >
            {sourceOptions.map((opt) => (
              <option key={opt.id} value={opt.id}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600 tabular-nums">
          <span>
            <strong className="text-slate-900">{cultureLabel}</strong>
          </span>
          <span aria-hidden="true">·</span>
          <span>
            {loc === 'uk' ? 'Врожайність:' : 'Yield:'} <strong className="text-slate-900">{analysisData.yieldVal} т/га</strong>
          </span>
          <span aria-hidden="true">·</span>
          <span>
            {loc === 'uk' ? 'Площа:' : 'Area:'} <strong className="text-slate-900">{analysisData.area} га</strong>
          </span>
          <span aria-hidden="true">·</span>
          <span>
            {analysisData.system.calculationType === 'basic'
              ? loc === 'uk' ? 'Основне внесення' : 'Basic only'
              : analysisData.system.calculationType === 'fertigation'
                ? loc === 'uk' ? 'Фертигація' : 'Fertigation only'
                : loc === 'uk' ? 'Комплексна (Основне + Фертигація)' : 'Full Program'}
          </span>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 tabular-nums">
        <div className="p-4 rounded-xl border border-slate-200 bg-white">
          <div className="text-xs text-slate-500">{loc === 'uk' ? 'Номенклатура добрив' : 'Nomenclature Items'}</div>
          <div className="text-2xl font-bold text-slate-900 mt-1">
            {analysisData.consolidatedLines.length} <span className="text-sm font-medium text-slate-500">поз.</span>
          </div>
          <div className="text-xs text-slate-500 mt-1">
            {loc === 'uk' ? `${analysisData.lines.length} застосувань за етапами` : `${analysisData.lines.length} stage applications`}
          </div>
        </div>

        <div className="p-4 rounded-xl border border-slate-200 bg-white">
          <div className="text-xs text-slate-500">{loc === 'uk' ? 'Загальна кількість (фіз. вага)' : 'Total Fertilizer Mass'}</div>
          <div className="text-2xl font-bold text-slate-900 mt-1">
            {analysisData.totalPhysicalKg >= 1000
              ? `${(analysisData.totalPhysicalKg / 1000).toFixed(2)} т`
              : `${analysisData.totalPhysicalKg.toFixed(1)} кг`}
          </div>
          <div className="text-xs text-slate-500 mt-1">
            {(analysisData.totalPhysicalKg / analysisData.area).toFixed(1)} кг/га ({analysisData.totalPhysicalKg.toFixed(0)} кг всього)
          </div>
        </div>

        <div className="p-4 rounded-xl border border-slate-200 bg-white">
          <div className="text-xs text-slate-500">{loc === 'uk' ? 'Загальна вартість (за реальними цінами)' : 'Total Estimated Cost'}</div>
          <div className="text-2xl font-bold text-emerald-700 mt-1">
            {analysisData.pricedCount > 0
              ? `${Math.round(analysisData.totalCostUah).toLocaleString('uk-UA')} ₴`
              : '—'}
          </div>
          <div className="text-xs text-slate-500 mt-1 flex items-center justify-between gap-2">
            <span>
              {analysisData.pricedCount > 0
                ? `${Math.round(analysisData.totalCostUah / analysisData.area).toLocaleString('uk-UA')} ₴/га`
                : loc === 'uk' ? 'Ціни ще не вказані' : 'No prices yet'}
            </span>
            {analysisData.missingPriceLines.length > 0 && (
              <button
                type="button"
                onClick={onOpenPricesDb}
                className="text-indigo-600 hover:underline font-semibold"
              >
                {loc === 'uk'
                  ? `Без ціни: ${analysisData.missingPriceLines.length}`
                  : `Missing: ${analysisData.missingPriceLines.length}`}
              </button>
            )}
          </div>
        </div>

        <div className="p-4 rounded-xl border border-slate-200 bg-white">
          <div className="text-xs text-slate-500">{loc === 'uk' ? 'Забезпеченість зі складу' : 'Warehouse Coverage'}</div>
          <div className="text-2xl font-bold text-slate-900 mt-1">
            {analysisData.coveredByStockCount} / {analysisData.consolidatedLines.length}
          </div>
          <div className="text-xs mt-1 flex items-center justify-between gap-2">
            <span className={analysisData.totalDeficitKg > 0 ? 'text-amber-700 font-semibold' : 'text-emerald-700 font-semibold'}>
              {analysisData.totalDeficitKg > 0
                ? loc === 'uk'
                  ? `Докупити: ${analysisData.totalDeficitKg.toFixed(0)} кг`
                  : `Buy: ${analysisData.totalDeficitKg.toFixed(0)} kg`
                : loc === 'uk'
                  ? 'Повністю на складі'
                  : 'Fully in stock'}
            </span>
            <button type="button" onClick={onOpenStockDb} className="text-slate-500 hover:text-slate-900 underline">
              {loc === 'uk' ? 'Склад' : 'Stock'}
            </button>
          </div>
        </div>
      </div>

      {/* Section 1: Soil Analysis Evaluation & Nutrient Balance */}
      <section className="space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <h3 className="text-base font-bold text-slate-900">
            {loc === 'uk' ? '1. Оцінка аналізу ґрунту та баланс елементів живлення' : '1. Soil Analysis & Nutrient Balance'}
          </h3>
          <span className="text-xs text-slate-500">
            {loc === 'uk' ? 'Розрахунок на 1 га (діюча речовина)' : 'Per 1 ha (active ingredient)'}
          </span>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5 tabular-nums">
          {soilCards.map((sc) => (
            <div key={sc.label} className="p-3 rounded-xl border border-slate-200 bg-slate-50/70">
              <div className="text-xs text-slate-500">{sc.label}</div>
              <div className="text-base font-bold text-slate-900 mt-0.5">{sc.val}</div>
              <div
                className={`text-[11px] font-medium mt-1 ${
                  sc.assess.level === 'low'
                    ? 'text-rose-700'
                    : sc.assess.level === 'medium'
                      ? 'text-amber-700'
                      : 'text-emerald-700'
                }`}
              >
                {sc.assess.label}
              </div>
            </div>
          ))}
        </div>

        <div className="overflow-x-auto border border-slate-200 rounded-xl">
          <table className="min-w-full text-sm">
            <thead className="bg-slate-50 text-slate-600 border-b border-slate-200 text-xs">
              <tr>
                <th className="py-2.5 px-4 text-left font-semibold">{loc === 'uk' ? 'Елемент' : 'Element'}</th>
                <th className="py-2.5 px-3 text-right font-semibold">{loc === 'uk' ? 'У ґрунті (мг/кг)' : 'Soil (mg/kg)'}</th>
                <th className="py-2.5 px-3 text-right font-semibold">{loc === 'uk' ? 'Основне (кг/га д.р.)' : 'Basic (kg/ha)'}</th>
                <th className="py-2.5 px-3 text-right font-semibold">{loc === 'uk' ? 'Фертигація (кг/га д.р.)' : 'Fertigation (kg/ha)'}</th>
                <th className="py-2.5 px-3 text-right font-semibold">{loc === 'uk' ? 'Потреба разом (кг/га)' : 'Total Need'}</th>
                <th className="py-2.5 px-4 text-right font-semibold">{loc === 'uk' ? 'Покрито добривами (кг/га)' : 'Supplied'}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 tabular-nums">
              {analysisData.elementMatrix.map((row) => (
                <tr key={row.element} className="hover:bg-slate-50/60">
                  <td className="py-2.5 px-4 font-bold text-slate-900">{row.element}</td>
                  <td className="py-2.5 px-3 text-right text-slate-600">{row.soilValue}</td>
                  <td className="py-2.5 px-3 text-right text-slate-700">{row.basicNeed}</td>
                  <td className="py-2.5 px-3 text-right text-slate-700">{row.fertNeed}</td>
                  <td className="py-2.5 px-3 text-right font-semibold text-slate-900">{row.totalDemand}</td>
                  <td className="py-2.5 px-4 text-right font-semibold text-emerald-700">{row.supplied}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Section 2: Nomenclature, Quantities, Stock & Prices */}
      <section className="space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-bold text-slate-900">
              {loc === 'uk' ? '2. Аналіз номенклатури, кількості добрив та ціни' : '2. Nomenclature, Quantity & Cost Analysis'}
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              {loc === 'uk'
                ? 'Ціни беруться безпосередньо з «Бази цін та моніторингу», а наявність — із «Бази залишків».'
                : 'Linked directly to your real Price Monitoring and Warehouse Stock databases.'}
            </p>
          </div>
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg w-fit shrink-0">
            <button
              type="button"
              onClick={() => setViewMode('stages')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                viewMode === 'stages' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {loc === 'uk' ? 'По етапах' : 'By Stage'}
            </button>
            <button
              type="button"
              onClick={() => setViewMode('consolidated')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                viewMode === 'consolidated' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {loc === 'uk' ? 'Зведена закупівля' : 'Consolidated'}
            </button>
          </div>
        </div>

        <div className="overflow-x-auto border border-slate-200 rounded-xl">
          <table className="min-w-full text-sm">
            <thead className="bg-slate-50 text-slate-600 border-b border-slate-200 text-xs">
              <tr>
                <th className="py-3 px-4 text-left font-semibold">{loc === 'uk' ? 'Номенклатура (Добриво)' : 'Fertilizer'}</th>
                <th className="py-3 px-3 text-left font-semibold">{loc === 'uk' ? 'Етап' : 'Stage'}</th>
                <th className="py-3 px-3 text-right font-semibold">{loc === 'uk' ? 'Норма, кг/га' : 'Rate, kg/ha'}</th>
                <th className="py-3 px-3 text-right font-semibold">{loc === 'uk' ? `На ${analysisData.area} га` : `For ${analysisData.area} ha`}</th>
                <th className="py-3 px-3 text-right font-semibold">{loc === 'uk' ? 'Склад / Докупити' : 'Stock / Need'}</th>
                <th className="py-3 px-3 text-right font-semibold">{loc === 'uk' ? 'Ціна / т (реальна)' : 'Real Price / t'}</th>
                <th className="py-3 px-4 text-right font-semibold">{loc === 'uk' ? 'Вартість' : 'Cost'}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 tabular-nums">
              {displayedLines.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-slate-500">
                    {loc === 'uk'
                      ? 'За поточними даними аналізу ґрунту добрива не потрібні.'
                      : 'No fertilizers required for these soil parameters.'}
                  </td>
                </tr>
              ) : (
                displayedLines.map((line) => {
                  const sharePct =
                    analysisData.totalCostUah > 0 && line.costTotal !== null && line.currency === 'UAH'
                      ? (line.costTotal / analysisData.totalCostUah) * 100
                      : null;
                  return (
                    <tr key={line.key} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4">
                        <div className="font-semibold text-slate-900">{line.name}</div>
                        {line.note && <div className="text-xs text-slate-500 mt-0.5">{line.note}</div>}
                      </td>
                      <td className="py-3 px-3 text-xs text-slate-600">{line.stageLabel}</td>
                      <td className="py-3 px-3 text-right font-medium text-slate-800 whitespace-nowrap">
                        {line.rateKgPerHa.toFixed(1)} кг
                      </td>
                      <td className="py-3 px-3 text-right whitespace-nowrap">
                        <div className="font-bold text-slate-900">{line.totalKg.toLocaleString('uk-UA')} кг</div>
                        <div className="text-[11px] text-slate-500">{line.totalTons.toFixed(2)} т</div>
                      </td>
                      <td className="py-3 px-3 text-right whitespace-nowrap">
                        <div className="text-xs text-slate-600">
                          {loc === 'uk' ? 'Склад:' : 'Stock:'} {line.stockAvailableKg.toLocaleString('uk-UA')} кг
                        </div>
                        {line.deficitKg > 0 ? (
                          <div className="text-xs font-semibold text-amber-700">
                            +{line.deficitKg.toLocaleString('uk-UA')} кг докупити
                          </div>
                        ) : (
                          <div className="text-xs font-semibold text-emerald-700">✓ Достатньо</div>
                        )}
                      </td>
                      <td className="py-3 px-3 text-right whitespace-nowrap">
                        {line.bestPrice ? (
                          <div>
                            <div className="font-semibold text-slate-900">
                              {line.bestPrice.currentPricePerTon.toLocaleString('uk-UA')} {CURRENCY_SYMBOLS[line.currency]}
                            </div>
                            <div className="text-[11px] text-slate-500">
                              {line.bestPrice.sourceType === 'web_parsed' ? 'Веб' : 'Вручну'} · {line.bestPrice.supplier}
                            </div>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={onOpenPricesDb}
                            className="text-xs font-semibold text-indigo-600 hover:underline"
                          >
                            {loc === 'uk' ? '+ Вказати ціну' : '+ Set price'}
                          </button>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        {line.costTotal !== null ? (
                          <div>
                            <div className="font-bold text-slate-900">
                              {Math.round(line.costTotal).toLocaleString('uk-UA')} {CURRENCY_SYMBOLS[line.currency]}
                            </div>
                            <div className="text-[11px] text-slate-500">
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
              <tfoot className="bg-slate-50 border-t-2 border-slate-200 font-bold text-slate-900 tabular-nums">
                <tr>
                  <td colSpan={3} className="py-3 px-4 text-right">
                    {loc === 'uk' ? 'Разом по системі:' : 'System Total:'}
                  </td>
                  <td className="py-3 px-3 text-right whitespace-nowrap">
                    {analysisData.totalPhysicalKg.toLocaleString('uk-UA')} кг ({(analysisData.totalPhysicalKg / 1000).toFixed(2)} т)
                  </td>
                  <td className="py-3 px-3 text-right whitespace-nowrap text-amber-700">
                    {analysisData.totalDeficitKg > 0
                      ? `+${analysisData.totalDeficitKg.toLocaleString('uk-UA')} кг`
                      : '0 кг'}
                  </td>
                  <td className="py-3 px-3 text-right text-xs font-normal text-slate-500">
                    {analysisData.pricedCount}/{analysisData.consolidatedLines.length} з ціною
                  </td>
                  <td className="py-3 px-4 text-right text-emerald-700 whitespace-nowrap">
                    {analysisData.pricedCount > 0
                      ? `${Math.round(analysisData.totalCostUah).toLocaleString('uk-UA')} ₴`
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
        <div className="p-5 rounded-xl border border-slate-200 bg-slate-50/60 space-y-4">
          <h3 className="text-base font-bold text-slate-900">
            {loc === 'uk' ? '3. Структура витрат і цінові драйвери' : '3. Budget Breakdown & Cost Drivers'}
          </h3>
          <div className="space-y-2.5 tabular-nums text-sm">
            {[
              { label: loc === 'uk' ? 'Основне внесення' : 'Basic Application', val: analysisData.stageBudget.basic },
              { label: loc === 'uk' ? 'Меліорація ґрунту' : 'Soil Amendment', val: analysisData.stageBudget.amendment },
              { label: loc === 'uk' ? 'Стартове весняне' : 'Starter Fertilizer', val: analysisData.stageBudget.starter },
              { label: loc === 'uk' ? 'Фертигація (сезон)' : 'Fertigation', val: analysisData.stageBudget.fertigation },
            ].map((st) => {
              const pct = analysisData.totalCostUah > 0 ? (st.val / analysisData.totalCostUah) * 100 : 0;
              return (
                <div key={st.label} className="space-y-1">
                  <div className="flex justify-between text-xs">
                    <span className="font-medium text-slate-700">{st.label}</span>
                    <span className="font-semibold text-slate-900">
                      {Math.round(st.val).toLocaleString('uk-UA')} ₴ ({pct.toFixed(0)}%)
                    </span>
                  </div>
                  <div className="h-2 bg-slate-200 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-emerald-600 rounded-full"
                      style={{ width: `${Math.min(100, pct)}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>

          {topCostDriver && analysisData.totalCostUah > 0 && (
            <div className="p-3 bg-white border border-slate-200 rounded-lg text-xs text-slate-700 leading-relaxed">
              <strong className="text-slate-900">{loc === 'uk' ? 'Основна стаття витрат:' : 'Top cost driver:'}</strong>{' '}
              {topCostDriver.name} —{' '}
              <strong className="text-emerald-700">
                {Math.round(topCostDriver.costTotal || 0).toLocaleString('uk-UA')} ₴
              </strong>{' '}
              ({(((topCostDriver.costTotal || 0) / analysisData.totalCostUah) * 100).toFixed(1)}% бюджету добрив).
            </div>
          )}

          {analysisData.missingPriceLines.length > 0 && (
            <div className="p-3 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-900 flex items-center justify-between gap-3">
              <span>
                {loc === 'uk'
                  ? `Для ${analysisData.missingPriceLines.length} позицій немає реальної ціни в Базі цін — загальний бюджет пораховано частково.`
                  : `${analysisData.missingPriceLines.length} item(s) have no price in the Price DB.`}
              </span>
              <button
                type="button"
                onClick={onOpenPricesDb}
                className="px-3 py-1.5 font-semibold text-amber-950 bg-white border border-amber-300 rounded-md hover:bg-amber-100 whitespace-nowrap shrink-0"
              >
                {loc === 'uk' ? 'Заповнити ціни' : 'Add Prices'}
              </button>
            </div>
          )}
        </div>

        {/* Compatibility & Agronomic Diagnostics */}
        <div className="p-5 rounded-xl border border-slate-200 bg-slate-50/60 space-y-4">
          <h3 className="text-base font-bold text-slate-900">
            {loc === 'uk' ? '4. Агрохімічний контроль і сумісність' : '4. Agronomic & Compatibility Audit'}
          </h3>

          <div className="space-y-2.5 text-xs">
            {analysisData.needsAmendment && !analysisData.system.selectedAmendment && (
              <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-amber-900">
                <strong>{loc === 'uk' ? 'Рекомендація по pH:' : 'pH Warning:'}</strong>{' '}
                {loc === 'uk'
                  ? `Кислотність ґрунту pH ${analysisData.phVal.toFixed(1)} (≤ 6.8), але меліорант у розрахунку не обрано. Розкислення підвищить доступність фосфору та кальцію.`
                  : `Soil pH is ${analysisData.phVal.toFixed(1)} without an amendment selected.`}
              </div>
            )}

            {analysisData.compatConflicts.length > 0 ? (
              <div className="space-y-2">
                <div className="font-semibold text-slate-800">
                  {loc === 'uk'
                    ? 'Перевірка бакових сумішей для фертигації:'
                    : 'Fertigation Tank-Mix Check:'}
                </div>
                {analysisData.compatConflicts.map((c, idx) => (
                  <div
                    key={idx}
                    className={`p-3 rounded-lg border ${
                      c.status === 'incompatible'
                        ? 'bg-rose-50 border-rose-200 text-rose-900'
                        : 'bg-amber-50 border-amber-200 text-amber-900'
                    }`}
                  >
                    <div className="font-bold">
                      {c.status === 'incompatible' ? '✕ Несумісні в одному баку:' : '⚠ Змішувати обережно:'}{' '}
                      {c.nameA} + {c.nameB}
                    </div>
                    {c.reason && <div className="mt-1 opacity-90">{c.reason}</div>}
                  </div>
                ))}
              </div>
            ) : (
              <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-900">
                ✓ {loc === 'uk' ? 'Конфліктів сумісності в обраній схемі не виявлено.' : 'No compatibility conflicts detected.'}
              </div>
            )}
          </div>
        </div>
      </section>
    </main>
  );
};
