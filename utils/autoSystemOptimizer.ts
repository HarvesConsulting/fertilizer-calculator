import { AMENDMENT_EFFECTS } from '../constants';
import {
    DB_STORAGE_KEYS,
    INITIAL_PRICE_ITEMS,
    isChlorideFertilizer,
    loadCatalogFromStorage,
    loadFromDbStorage,
} from '../data/fertilizerDatabases';
import type {
    AutoCalculationMode,
    BasicFertilizerSelections,
    CalculationResults,
    ComplexFertilizer,
    CurrencyCode,
    FertigationManualRates,
    FertilizerCatalogItem,
    FertilizerPriceItem,
    FormData,
    SpringFertilizer,
    TopdressingItem,
} from '../types';
import {
    calculateAmendmentSuppliedNutrients,
    calculateAutoFertigationRates,
    calculateBasicComplexAutoRate,
    calculateBasicSuppliedNutrients,
    calculateBasicSurplus,
    calculateManualFertigationSupplied,
    calculateStarterSuppliedNutrients,
    calculateTopdressingSupplied,
    getAdjustedFertigationNeedsForFullMode,
    getAutoAmendmentRateTons,
    getEffectiveAmendmentRateTons,
    isManualTopdressingMode,
    isNonIrrigatedTopdressingCrop,
    type SuppliedNutrients,
} from './fertigationCalculator';
import {
    getEffectiveSoilUtilization,
    type FertigationRatioSettings,
} from './fertigationSettings';
import { DEFAULT_FARM_ID, loadFarmStock } from './farmProfiles';

/**
 * Fallback market reference prices (UAH / ton) used ONLY when a fertilizer
 * has no real user/web-parsed price in DB_STORAGE_KEYS.PRICES yet.
 */
export const REFERENCE_PRICES_UAH_PER_TON: Record<string, number> = {
    'ammonium-nitrate': 21500,
    urea: 23800,
    'kas-32': 18500,
    'ammonium-sulfate': 15500,
    'calcium-nitrate': 31000,
    'magnesium-nitrate': 36000,
    'phosphoric-acid': 68000,
    superphosphate: 15500,
    'double-superphosphate': 27500,
    ammophos: 34500,
    'map-soluble': 58000,
    'mkp-soluble': 72000,
    'potassium-chloride': 21500,
    'potassium-sulfate': 39500,
    'potassium-nitrate': 56000,
    'magnesium-sulfate': 22500,
    gypsum: 3800,
    'nitroammophoska-16': 27500,
    'diammophoska-9': 33500,
    'yaramila-cropcare': 45500,
    'rosafert-12': 43500,
    'npk-20-20-20': 64000,
    'chicken-manure': 9500,
    lime: 2200,
    dolomite: 2800,
    defecate: 1200,
};

export const CURRENCY_TO_UAH: Record<CurrencyCode, number> = {
    UAH: 1,
    USD: 41.5,
    EUR: 45.0,
};

const AMENDMENT_TO_CATALOG_ID: Record<string, string> = {
    'дефекат': 'defecate',
    'вапно': 'lime',
    'доломітове борошно': 'dolomite',
};

const SIMPLE_PCT_TO_CATALOG_ID: Record<string, Record<string, string>> = {
    N: {
        '34.4': 'ammonium-nitrate',
        '46': 'urea',
        '32': 'kas-32',
        '21': 'ammonium-sulfate',
    },
    P2O5: {
        '19': 'superphosphate',
        '46': 'double-superphosphate',
        '52': 'ammophos',
    },
    K2O: {
        '60': 'potassium-chloride',
        '52': 'potassium-sulfate',
    },
    CaO: {
        '26': 'calcium-nitrate',
        '26.3': 'calcium-nitrate',
        '35': 'gypsum',
    },
    MgO: {
        '16': 'magnesium-sulfate',
    },
};

export interface ResolvedPriceInfo {
    pricePerTonUah: number;
    isRealPrice: boolean;
}

export interface PriceLookupMap {
    byId: Map<string, ResolvedPriceInfo>;
    hasAnyRealPrices: boolean;
}

export function buildPriceLookupMap(): PriceLookupMap {
    const stored = loadFromDbStorage<FertilizerPriceItem[]>(
        DB_STORAGE_KEYS.PRICES,
        INITIAL_PRICE_ITEMS
    );
    const byId = new Map<string, ResolvedPriceInfo>();
    let hasAnyRealPrices = false;

    if (Array.isArray(stored)) {
        stored.forEach((item) => {
            if (!item?.fertilizerId || !(item.currentPricePerTon > 0)) return;
            const rate = CURRENCY_TO_UAH[item.currency] ?? 1;
            const uahPerTon = item.currentPricePerTon * rate;
            const existing = byId.get(item.fertilizerId);
            if (!existing || uahPerTon < existing.pricePerTonUah) {
                byId.set(item.fertilizerId, { pricePerTonUah: uahPerTon, isRealPrice: true });
                hasAnyRealPrices = true;
            }
        });
    }

    Object.entries(REFERENCE_PRICES_UAH_PER_TON).forEach(([id, refPrice]) => {
        if (!byId.has(id)) {
            byId.set(id, { pricePerTonUah: refPrice, isRealPrice: false });
        }
    });

    return { byId, hasAnyRealPrices };
}

export function getPricePerTonUah(
    catalogId: string | undefined,
    priceMap: PriceLookupMap,
    fallbackUahPerTon = 28000
): ResolvedPriceInfo {
    if (catalogId) {
        const hit = priceMap.byId.get(catalogId);
        if (hit) return hit;
    }
    return { pricePerTonUah: fallbackUahPerTon, isRealPrice: false };
}

export interface StageCostLine {
    stage: 'amendment' | 'basic' | 'starter' | 'fertigation';
    catalogId?: string;
    name: string;
    formula?: string;
    containsChloride?: boolean;
    rateKgPerHa: number;
    pricePerTonUah: number;
    costPerHaUah: number;
    isRealPrice: boolean;
}

export function buildStockLookupMap(farmId: string = DEFAULT_FARM_ID): Map<string, number> {
    const items = loadFarmStock(farmId);
    const byId = new Map<string, number>();
    items.forEach((item) => {
        if (!item?.fertilizerId) return;
        const qty = Math.max(0, Number(item.quantityKg) || 0);
        if (qty <= 0) return;
        byId.set(item.fertilizerId, (byId.get(item.fertilizerId) ?? 0) + qty);
    });
    return byId;
}

export interface LineStockCoverage {
    neededFieldKg: number;
    stockAvailableKg: number;
    coveredFromStockKg: number;
    toBuyKg: number;
    toBuyCostUah: number;
    status: 'covered' | 'partial' | 'buy_all';
}

export interface SystemStockCoverage {
    hasAnyWarehouseStock: boolean;
    byLine: LineStockCoverage[];
    totalNeededKg: number;
    totalCoveredKg: number;
    totalToBuyKg: number;
    coveredValueUah: number;
    purchaseBudgetUah: number;
    coveragePct: number;
    fullyCoveredLines: number;
    deficitLines: number;
}

/**
 * Allocates farm warehouse stock across the active field's selected fertilizer lines.
 * Shared catalogIds draw down from the same warehouse balance without double-counting.
 */
export function computeStockCoverageForLines(
    lines: StageCostLine[],
    fieldArea: number,
    farmId: string = DEFAULT_FARM_ID
): SystemStockCoverage {
    const safeArea = Math.max(0.01, fieldArea);
    const initialStock = buildStockLookupMap(farmId);
    const remainingStock = new Map(initialStock);

    let totalNeededKg = 0;
    let totalCoveredKg = 0;
    let totalToBuyKg = 0;
    let coveredValueUah = 0;
    let purchaseBudgetUah = 0;
    let fullyCoveredLines = 0;
    let deficitLines = 0;

    const byLine: LineStockCoverage[] = lines.map((line) => {
        const neededFieldKg = Math.max(0, line.rateKgPerHa * safeArea);
        const avail = line.catalogId ? (remainingStock.get(line.catalogId) ?? 0) : 0;
        const coveredFromStockKg = Math.min(neededFieldKg, avail);
        const toBuyKg = Math.max(0, neededFieldKg - coveredFromStockKg);

        if (line.catalogId && coveredFromStockKg > 0) {
            remainingStock.set(line.catalogId, Math.max(0, avail - coveredFromStockKg));
        }

        const toBuyCostUah = (toBuyKg / 1000) * line.pricePerTonUah;
        const lineCoveredValueUah = (coveredFromStockKg / 1000) * line.pricePerTonUah;

        totalNeededKg += neededFieldKg;
        totalCoveredKg += coveredFromStockKg;
        totalToBuyKg += toBuyKg;
        coveredValueUah += lineCoveredValueUah;
        purchaseBudgetUah += toBuyCostUah;

        const status: LineStockCoverage['status'] =
            toBuyKg <= 0.5
                ? 'covered'
                : coveredFromStockKg > 0.5
                  ? 'partial'
                  : 'buy_all';

        if (status === 'covered') fullyCoveredLines += 1;
        else deficitLines += 1;

        return {
            neededFieldKg,
            stockAvailableKg: avail,
            coveredFromStockKg,
            toBuyKg,
            toBuyCostUah,
            status,
        };
    });

    const coveragePct =
        totalNeededKg > 0.5 ? Math.min(100, Math.round((totalCoveredKg / totalNeededKg) * 100)) : 0;

    return {
        hasAnyWarehouseStock: initialStock.size > 0,
        byLine,
        totalNeededKg,
        totalCoveredKg,
        totalToBuyKg,
        coveredValueUah: Math.round(coveredValueUah),
        purchaseBudgetUah: Math.round(purchaseBudgetUah),
        coveragePct,
        fullyCoveredLines,
        deficitLines,
    };
}

/**
 * Computes effective cash outlay per hectare when "Stock First" mode is enabled:
 * kg already on warehouse incur only a small opportunity weight (12%),
 * while kg that must be bought pay full market/DB price.
 */
function computeEffectiveCostPerHa(
    catalogId: string | undefined,
    rateKgPerHa: number,
    fieldArea: number,
    pricePerTonUah: number,
    stockMap: Map<string, number>,
    prioritizeStock: boolean
): number {
    const fullCost = (rateKgPerHa / 1000) * pricePerTonUah;
    if (!prioritizeStock || !catalogId || rateKgPerHa <= 0) return fullCost;
    const availKg = stockMap.get(catalogId) ?? 0;
    if (availKg <= 0) return fullCost;
    const neededFieldKg = rateKgPerHa * Math.max(0.01, fieldArea);
    const coveredKg = Math.min(neededFieldKg, availKg);
    const toBuyKg = Math.max(0, neededFieldKg - coveredKg);
    const safeArea = Math.max(0.01, fieldArea);
    return (
        (toBuyKg / 1000 / safeArea) * pricePerTonUah +
        (coveredKg / 1000 / safeArea) * pricePerTonUah * 0.12
    );
}

function formatCompositionFormula(comp?: {
    n?: number;
    p2o5?: number;
    k2o?: number;
    cao?: number;
    mgo?: number;
}): string | undefined {
    if (!comp) return undefined;
    const parts: string[] = [];
    if (comp.n && comp.n > 0) parts.push(`N ${comp.n}%`);
    if (comp.p2o5 && comp.p2o5 > 0) parts.push(`P₂O₅ ${comp.p2o5}%`);
    if (comp.k2o && comp.k2o > 0) parts.push(`K₂O ${comp.k2o}%`);
    if (comp.cao && comp.cao > 0) parts.push(`CaO ${comp.cao}%`);
    if (comp.mgo && comp.mgo > 0) parts.push(`MgO ${comp.mgo}%`);
    return parts.length > 0 ? parts.join(' · ') : undefined;
}

export interface LiveSystemCostEstimate {
    amendmentPerHa: number;
    basicPerHa: number;
    starterPerHa: number;
    fertigationPerHa: number;
    totalPerHa: number;
    totalForField: number;
    realPriceLines: number;
    totalLines: number;
    lines: StageCostLine[];
}

export function estimateSystemCost({
    formData,
    fieldArea,
    showBasic,
    showFertigation,
    selectedAmendment,
    complexFertilizer,
    basicFertilizers,
    springFertilizer,
    springFertilizerRate,
    nitrogenFertilizer,
    potassiumFertilizer,
    fertigationRates,
    catalog,
    priceMap,
}: {
    formData: FormData;
    fieldArea: number;
    showBasic: boolean;
    showFertigation: boolean;
    selectedAmendment: string;
    complexFertilizer: ComplexFertilizer;
    basicFertilizers: BasicFertilizerSelections;
    springFertilizer: SpringFertilizer;
    springFertilizerRate: number | null;
    nitrogenFertilizer: string;
    potassiumFertilizer: string;
    fertigationRates: FertigationManualRates;
    catalog?: FertilizerCatalogItem[];
    priceMap?: PriceLookupMap;
}): LiveSystemCostEstimate {
    const resolvedCatalog = catalog || loadCatalogFromStorage();
    const resolvedPrices = priceMap || buildPriceLookupMap();
    const lines: StageCostLine[] = [];

    const addLine = (
        stage: StageCostLine['stage'],
        catalogId: string | undefined,
        fallbackName: string,
        rateKgPerHa: number,
        fallbackPrice = 28000,
        customFormula?: string
    ) => {
        if (!(rateKgPerHa > 0.05)) return;
        const cat = catalogId ? resolvedCatalog.find((c) => c.id === catalogId) : undefined;
        const pInfo = getPricePerTonUah(catalogId, resolvedPrices, fallbackPrice);
        const costPerHaUah = (rateKgPerHa / 1000) * pInfo.pricePerTonUah;
        lines.push({
            stage,
            catalogId,
            name: cat?.name || fallbackName,
            formula: customFormula || formatCompositionFormula(cat?.composition),
            containsChloride: cat ? isChlorideFertilizer(cat) : undefined,
            rateKgPerHa,
            pricePerTonUah: pInfo.pricePerTonUah,
            costPerHaUah,
            isRealPrice: pInfo.isRealPrice,
        });
    };

    if (showBasic) {
        const phVal = parseFloat(formData.ph || '7.0');
        if (selectedAmendment && !isNaN(phVal) && phVal <= 6.8) {
            const tons = getEffectiveAmendmentRateTons(formData);
            if (tons > 0) {
                const catId = AMENDMENT_TO_CATALOG_ID[selectedAmendment];
                const capitalized =
                    selectedAmendment.charAt(0).toUpperCase() + selectedAmendment.slice(1);
                const eff = AMENDMENT_EFFECTS[selectedAmendment];
                const amendFormula = eff
                    ? formatCompositionFormula({ cao: eff.calcium / 10, mgo: eff.magnesium / 10 })
                    : undefined;
                addLine('amendment', catId, capitalized, tons * 1000, 2200, amendFormula);
            }
        }

        if (complexFertilizer.enabled) {
            const r = parseFloat(complexFertilizer.rate || '0');
            if (r > 0) {
                const complexFormula = formatCompositionFormula({
                    n: parseFloat(complexFertilizer.n || '0'),
                    p2o5: parseFloat(complexFertilizer.p2o5 || '0'),
                    k2o: parseFloat(complexFertilizer.k2o || '0'),
                    cao: parseFloat(complexFertilizer.cao || '0'),
                    mgo: parseFloat(complexFertilizer.mg || '0'),
                });
                addLine(
                    'basic',
                    complexFertilizer.catalogId,
                    complexFertilizer.name || 'Комплексне NPK',
                    r,
                    31000,
                    complexFormula
                );
            }
        }

        (['N', 'P2O5', 'K2O', 'CaO', 'MgO'] as const).forEach((el) => {
            const sel = basicFertilizers[el];
            if (!sel || sel.skipBasic || !sel.selectedFertilizer) return;
            const rate = Math.max(0, Number(sel.manualRate ?? 0) || 0);
            if (rate <= 0) return;
            const catId =
                sel.catalogId || SIMPLE_PCT_TO_CATALOG_ID[el]?.[sel.selectedFertilizer];
            const elLabel =
                el === 'P2O5' ? 'P₂O₅' : el === 'K2O' ? 'K₂O' : el;
            addLine(
                'basic',
                catId,
                sel.fertilizerName || `${elLabel} (${sel.selectedFertilizer}%)`,
                rate,
                24000,
                undefined
            );
        });
    }

    if (springFertilizer.enabled && springFertilizerRate && springFertilizerRate > 0) {
        const starterFormula = formatCompositionFormula({
            n: parseFloat(springFertilizer.n || '0'),
            p2o5: parseFloat(springFertilizer.p || '0'),
            k2o: parseFloat(springFertilizer.k || '0'),
            cao: parseFloat(springFertilizer.ca || '0'),
            mgo: parseFloat(springFertilizer.mg || '0'),
        });
        addLine(
            'starter',
            springFertilizer.catalogId,
            springFertilizer.name || 'Стартове NPK',
            springFertilizerRate,
            36000,
            starterFormula
        );
    }

    if (showFertigation) {
        const isNonIrrigated = isManualTopdressingMode(formData);
        const isLegacyRainfed = isNonIrrigatedTopdressingCrop(formData.culture);
        if (isNonIrrigated) {
            const items = fertigationRates.topdressingItems;
            if (items !== undefined) {
                items.forEach((item) => {
                    const r = Math.max(0, Number(item.rateKgPerHa ?? 0) || 0);
                    if (r > 0) {
                        addLine(
                            'fertigation',
                            item.catalogId,
                            item.fertilizerName,
                            r,
                            22000,
                            formatCompositionFormula(item.composition)
                        );
                    }
                });
            } else if (isLegacyRainfed && nitrogenFertilizer && (fertigationRates.nitrogen ?? 0) > 0) {
                const nId = nitrogenFertilizer === 'urea' ? 'urea' : 'ammonium-nitrate';
                const nFallback = nitrogenFertilizer === 'urea' ? 'Карбамід (46% N)' : 'Аміачна селітра (34.4% N)';
                addLine('fertigation', nId, nFallback, fertigationRates.nitrogen ?? 0, 22000);
            }
        } else {
            const nId = nitrogenFertilizer === 'urea' ? 'urea' : 'ammonium-nitrate';
            const nFallback = nitrogenFertilizer === 'urea' ? 'Карбамід' : 'Аміачна селітра';
            const kId =
                potassiumFertilizer === 'potassium-nitrate'
                    ? 'potassium-nitrate'
                    : 'potassium-sulfate';
            const kFallback =
                potassiumFertilizer === 'potassium-nitrate' ? 'Нітрат калію (KNO₃)' : 'Сульфат калію (K₂SO₄)';
            if (nitrogenFertilizer && (fertigationRates.nitrogen ?? 0) > 0) {
                addLine('fertigation', nId, nFallback, fertigationRates.nitrogen ?? 0, 22000);
            }
            if ((fertigationRates.phosphorus ?? 0) > 0) {
                addLine('fertigation', 'phosphoric-acid', 'Ортофосфорна кислота', fertigationRates.phosphorus ?? 0, 68000);
            }
            if (potassiumFertilizer && (fertigationRates.potassium ?? 0) > 0) {
                addLine('fertigation', kId, kFallback, fertigationRates.potassium ?? 0, 42000);
            }
            if ((fertigationRates.calcium ?? 0) > 0) {
                addLine('fertigation', 'calcium-nitrate', 'Нітрат кальцію', fertigationRates.calcium ?? 0, 31000);
            }
            if ((fertigationRates.magnesium ?? 0) > 0) {
                addLine('fertigation', 'magnesium-sulfate', 'Сульфат магнію', fertigationRates.magnesium ?? 0, 22500);
            }
        }
    }

    const sumStage = (s: StageCostLine['stage']) =>
        lines.filter((l) => l.stage === s).reduce((acc, l) => acc + l.costPerHaUah, 0);

    const amendmentPerHa = Math.round(sumStage('amendment'));
    const basicPerHa = Math.round(sumStage('basic'));
    const starterPerHa = Math.round(sumStage('starter'));
    const fertigationPerHa = Math.round(sumStage('fertigation'));
    const totalPerHa = amendmentPerHa + basicPerHa + starterPerHa + fertigationPerHa;

    return {
        amendmentPerHa,
        basicPerHa,
        starterPerHa,
        fertigationPerHa,
        totalPerHa,
        totalForField: Math.round(totalPerHa * fieldArea),
        realPriceLines: lines.filter((l) => l.isRealPrice).length,
        totalLines: lines.length,
        lines,
    };
}

export interface OptimizedNutritionPlan {
    selectedAmendment: string;
    amendmentRate?: string;
    complexFertilizer: ComplexFertilizer;
    basicFertilizers: BasicFertilizerSelections;
    springFertilizer: SpringFertilizer;
    springFertilizerRate: number | null;
    nitrogenFertilizer: string;
    potassiumFertilizer: string;
    fertigationRates: FertigationManualRates;
    costEstimate: LiveSystemCostEstimate;
    balanceScorePct: number;
}

const ELEMENTS: (keyof SuppliedNutrients)[] = ['N', 'P2O5', 'K2O', 'CaO', 'MgO'];

export function computeBalanceScorePct(
    demand: SuppliedNutrients,
    supplied: SuppliedNutrients,
    amendmentExcess?: { CaO?: number; MgO?: number }
): number {
    let weightedSum = 0;
    let totalWeight = 0;
    ELEMENTS.forEach((el) => {
        const d = Math.max(0, demand[el]);
        const rawS = Math.max(0, supplied[el]);
        // Excess CaO/MgO coming solely from pH-correcting liming amendments is neutral for nutrient balance scoring
        const pHAmendExcess =
            el === 'CaO'
                ? Math.max(0, amendmentExcess?.CaO ?? 0)
                : el === 'MgO'
                  ? Math.max(0, amendmentExcess?.MgO ?? 0)
                  : 0;
        const s = rawS > d ? Math.max(d, rawS - pHAmendExcess) : rawS;

        if (d <= 0.5 && s <= 0.5) return;
        const weight = Math.max(20, d);
        totalWeight += weight;
        if (d <= 0.5) {
            // Unneeded surplus
            const penalty = Math.min(1, s / 80);
            weightedSum += weight * (1 - penalty * 0.6);
        } else {
            const ratio = s / d;
            // Ideal zone: 95%..108% -> 100 pts; smooth penalty outside
            let score = 1;
            if (ratio < 0.95) {
                score = Math.max(0, ratio / 0.95);
            } else if (ratio > 1.08) {
                score = Math.max(0, 1 - (ratio - 1.08) * 1.15);
            }
            weightedSum += weight * score;
        }
    });
    if (totalWeight === 0) return 100;
    return Math.round((weightedSum / totalWeight) * 100);
}

/**
 * Evaluates a candidate simple basic fertilizer for a single nutrient.
 * Balances lowest cost/ha with minimal unwanted side-nutrient excess.
 */
function pickBestSimpleBasic(
    element: 'N' | 'P2O5' | 'K2O' | 'CaO' | 'MgO',
    needKg: number,
    cropNHeadroom: number,
    remainingCaNeed: number,
    catalog: FertilizerCatalogItem[],
    priceMap: PriceLookupMap,
    stockMap: Map<string, number>,
    fieldArea: number,
    prioritizeStock: boolean
): {
    selectedFertilizer: string;
    catalogId: string;
    fertilizerName: string;
    manualRate: number;
    costUah: number;
} | null {
    if (needKg <= 1) return null;

    type OptionDef = { pct: string; catalogId: string; nSidePct?: number; caSidePct?: number };
    const optionsByElement: Record<'N' | 'P2O5' | 'K2O' | 'CaO' | 'MgO', OptionDef[]> = {
        N: [
            { pct: '34.4', catalogId: 'ammonium-nitrate' },
            { pct: '46', catalogId: 'urea' },
            { pct: '32', catalogId: 'kas-32' },
            { pct: '21', catalogId: 'ammonium-sulfate' },
        ],
        P2O5: [
            { pct: '19', catalogId: 'superphosphate', caSidePct: 12 },
            { pct: '46', catalogId: 'double-superphosphate', caSidePct: 10 },
            { pct: '52', catalogId: 'ammophos', nSidePct: 12 },
        ],
        K2O: [
            { pct: '60', catalogId: 'potassium-chloride' },
            { pct: '52', catalogId: 'potassium-sulfate' },
        ],
        CaO: [
            { pct: '35', catalogId: 'gypsum' },
            { pct: '26.3', catalogId: 'calcium-nitrate', nSidePct: 15.5 },
        ],
        MgO: [{ pct: '16', catalogId: 'magnesium-sulfate' }],
    };

    const gypsumCostPerKgCa = getPricePerTonUah('gypsum', priceMap).pricePerTonUah / 350;
    const options = optionsByElement[element];
    let best: {
        selectedFertilizer: string;
        catalogId: string;
        fertilizerName: string;
        manualRate: number;
        costUah: number;
        objective: number;
    } | null = null;

    options.forEach((opt) => {
        const pctNum = parseFloat(opt.pct);
        const rate = Math.round((needKg / pctNum) * 100);
        const pInfo = getPricePerTonUah(opt.catalogId, priceMap);
        const costUah = computeEffectiveCostPerHa(
            opt.catalogId,
            rate,
            fieldArea,
            pInfo.pricePerTonUah,
            stockMap,
            prioritizeStock
        );
        const cat = catalog.find((c) => c.id === opt.catalogId);
        const sideN = opt.nSidePct ? rate * (opt.nSidePct / 100) : 0;
        const sideCa = opt.caSidePct ? rate * (opt.caSidePct / 100) : 0;
        // Penalize side N that exceeds crop N headroom (protects soil balance)
        const nExcess = Math.max(0, sideN - cropNHeadroom);
        // Small credit for useful N that reduces later fertigation N cost (~45 UAH/kg N)
        const usefulNCredit = Math.min(sideN, cropNHeadroom) * 45;
        // Credit useful side CaO from superphosphate/double superphosphate that offsets gypsum cost
        const usefulCaCredit =
            element !== 'CaO' && remainingCaNeed > 0
                ? Math.min(sideCa, remainingCaNeed) * gypsumCostPerKgCa * 0.85
                : 0;
        // Slight penalty for Ca(NO3)2 in basic because nitrate leaches over winter
        const leachingPenalty = opt.catalogId === 'calcium-nitrate' ? 8000 : 0;
        const objective =
            costUah - usefulNCredit - usefulCaCredit + nExcess * 240 + leachingPenalty;

        if (!best || objective < best.objective) {
            best = {
                selectedFertilizer: opt.pct,
                catalogId: opt.catalogId,
                fertilizerName: cat?.name || opt.catalogId,
                manualRate: rate,
                costUah,
                objective,
            };
        }
    });

    if (!best) return null;
    const chosen = best as {
        selectedFertilizer: string;
        catalogId: string;
        fertilizerName: string;
        manualRate: number;
        costUah: number;
    };
    return chosen;
}

/**
 * Automatically builds the complete 3-stage nutrition system governed by:
 * 1) Optimal soil & crop nutrient balance (N, P2O5, K2O, CaO, MgO + pH)
 * 2) Lowest total cost per hectare (using real DB prices with market fallback,
 *    or prioritizing available farm warehouse stock when prioritizeStock = true)
 */
export function optimizeNutritionSystem({
    formData,
    results,
    calculationType = 'full',
    ratioSettings,
    prioritizeStock = false,
    farmId = DEFAULT_FARM_ID,
    autoCalcMode,
}: {
    formData: FormData;
    results: CalculationResults;
    calculationType?: 'basic' | 'fertigation' | 'full';
    ratioSettings?: FertigationRatioSettings;
    prioritizeStock?: boolean;
    farmId?: string;
    autoCalcMode?: AutoCalculationMode;
}): OptimizedNutritionPlan {
    const effectiveAutoCalcMode: AutoCalculationMode =
        autoCalcMode || formData.autoCalcMode || 'optimum';
    const allowChlorideStarter = effectiveAutoCalcMode === 'budget';
    const catalog = loadCatalogFromStorage();
    const priceMap = buildPriceLookupMap();
    const stockMap = prioritizeStock ? buildStockLookupMap(farmId) : new Map<string, number>();
    const showBasic = calculationType === 'basic' || calculationType === 'full';
    const showFertigation = calculationType === 'fertigation' || calculationType === 'full';
    const isNonIrrigated = isManualTopdressingMode(formData);
    const isLegacyRainfedCarrot = isNonIrrigatedTopdressingCrop(results.culture);
    const soilUtil = getEffectiveSoilUtilization(ratioSettings);
    const fieldArea = Math.max(0.01, parseFloat(formData.fieldArea || '1') || 1);

    const rawCropN = isLegacyRainfedCarrot
        ? 50
        : (results.basic.find((b) => b.element === 'N')?.norm ?? 0) +
          (results.fertigation.find((f) => f.element === 'N')?.norm ?? 0);

    // =========================================================================
    // STAGE 1: AMENDMENT (if pH <= 6.8) + BASIC APPLICATION
    // =========================================================================
    let selectedAmendment = '';
    const phVal = parseFloat(formData.ph || '7.0');
    const needsAmendment = showBasic && !isNaN(phVal) && phVal <= 6.8;
    const autoAmendTons = needsAmendment ? getAutoAmendmentRateTons(formData.ph) : 0;

    const getBasicNorm = (el: string) =>
        results.basic.find((b) => b.element === el)?.norm ?? 0;

    if (needsAmendment && autoAmendTons > 0) {
        const basicCaNeed = getBasicNorm('CaO');
        const basicMgNeed = getBasicNorm('MgO');
        const gypsumCostPerKgCa = getPricePerTonUah('gypsum', priceMap).pricePerTonUah / 350;
        const mgso4CostPerKgMg =
            getPricePerTonUah('magnesium-sulfate', priceMap).pricePerTonUah / 160;

        let bestAmend = 'дефекат';
        let bestObj = Infinity;

        Object.keys(AMENDMENT_EFFECTS).forEach((key) => {
            const sup = calculateAmendmentSuppliedNutrients(key, autoAmendTons);
            const catId = AMENDMENT_TO_CATALOG_ID[key];
            const amendCost = computeEffectiveCostPerHa(
                catId,
                autoAmendTons * 1000,
                fieldArea,
                getPricePerTonUah(catId, priceMap).pricePerTonUah,
                stockMap,
                prioritizeStock
            );
            const remCa = Math.max(0, basicCaNeed - sup.CaO);
            const remMg = Math.max(0, basicMgNeed - sup.MgO);
            const residualCost = remCa * gypsumCostPerKgCa + remMg * mgso4CostPerKgMg;
            const obj = amendCost + residualCost;
            if (obj < bestObj) {
                bestObj = obj;
                bestAmend = key;
            }
        });
        selectedAmendment = bestAmend;
    }

    // Remaining basic needs after amendment
    let basicNeedsAfterAmend = results.basic.map((n) => ({ ...n }));
    if (selectedAmendment && autoAmendTons > 0) {
        const amendSup = calculateAmendmentSuppliedNutrients(selectedAmendment, autoAmendTons);
        basicNeedsAfterAmend = basicNeedsAfterAmend.map((need) => {
            if (need.element === 'CaO') {
                return { ...need, norm: Math.round(Math.max(0, need.norm - amendSup.CaO)) };
            }
            if (need.element === 'MgO') {
                return { ...need, norm: Math.round(Math.max(0, need.norm - amendSup.MgO)) };
            }
            return need;
        });
    }

    const emptyComplex: ComplexFertilizer = {
        n: '',
        p2o5: '',
        k2o: '',
        cao: '',
        mg: '',
        rate: '',
        enabled: false,
        isManualRate: false,
    };

    let bestComplex: ComplexFertilizer = emptyComplex;
    let bestBasicSelections: BasicFertilizerSelections = {};

    if (showBasic) {
        // Candidate list: pure simple fertilizers + complex NPK candidates (diammophoska, nitroammophoska, etc.)
        const complexCandidates: (FertilizerCatalogItem | null)[] = [
            null,
            ...catalog.filter(
                (item) =>
                    item.applicationMethod !== 'fertigation' &&
                    item.category === 'complex' &&
                    item.id !== 'chicken-manure' &&
                    item.composition.p2o5 > 0 &&
                    item.composition.k2o > 0
            ),
        ];

        let bestBasicObjective = Infinity;

        complexCandidates.forEach((cand) => {
            let complexObj: ComplexFertilizer = emptyComplex;
            let complexCost = 0;
            let complexN = 0;
            let remNeeds = basicNeedsAfterAmend.map((n) => ({ ...n }));

            if (cand) {
                const draftComplex: ComplexFertilizer = {
                    enabled: true,
                    catalogId: cand.id,
                    name: cand.name,
                    n: String(cand.composition.n || 0),
                    p2o5: String(cand.composition.p2o5 || 0),
                    k2o: String(cand.composition.k2o || 0),
                    cao: String(cand.composition.cao || 0),
                    mg: String(cand.composition.mgo || 0),
                    rate: '',
                    isManualRate: false,
                };
                const autoRate = calculateBasicComplexAutoRate(draftComplex, remNeeds);
                if (autoRate <= 0) return;

                // Cap complex rate so its side-N never causes a nitrogen overdose
                const maxRateByN =
                    cand.composition.n > 0
                        ? Math.floor(((rawCropN * 0.75) / cand.composition.n) * 100)
                        : Infinity;
                const finalRate = Math.min(autoRate, Math.max(0, maxRateByN));
                if (finalRate < 30) return;

                const isCappedByN = finalRate < autoRate;
                complexObj = {
                    ...draftComplex,
                    rate: String(finalRate),
                    isManualRate: isCappedByN,
                };
                complexCost = computeEffectiveCostPerHa(
                    cand.id,
                    finalRate,
                    fieldArea,
                    getPricePerTonUah(cand.id, priceMap).pricePerTonUah,
                    stockMap,
                    prioritizeStock
                );
                complexN = finalRate * (cand.composition.n / 100);

                const supP = finalRate * (cand.composition.p2o5 / 100);
                const supK = finalRate * (cand.composition.k2o / 100);
                const supCa = finalRate * (cand.composition.cao / 100);
                const supMg = finalRate * (cand.composition.mgo / 100);

                remNeeds = remNeeds.map((n) => {
                    if (n.element === 'N') return { ...n, norm: Math.max(0, Math.round(n.norm - complexN)) };
                    if (n.element === 'P2O5') return { ...n, norm: Math.max(0, Math.round(n.norm - supP)) };
                    if (n.element === 'K2O') return { ...n, norm: Math.max(0, Math.round(n.norm - supK)) };
                    if (n.element === 'CaO') return { ...n, norm: Math.max(0, Math.round(n.norm - supCa)) };
                    if (n.element === 'MgO') return { ...n, norm: Math.max(0, Math.round(n.norm - supMg)) };
                    return n;
                });
            }

            const simpleSelections: BasicFertilizerSelections = {};
            let simpleCost = 0;
            let remainingNHeadroom = Math.max(0, rawCropN - complexN);

            (['P2O5', 'K2O', 'CaO', 'MgO', 'N'] as const).forEach((el) => {
                const need = remNeeds.find((n) => n.element === el)?.norm ?? 0;
                const remCaNeed = remNeeds.find((n) => n.element === 'CaO')?.norm ?? 0;
                const picked = pickBestSimpleBasic(
                    el,
                    need,
                    remainingNHeadroom,
                    remCaNeed,
                    catalog,
                    priceMap,
                    stockMap,
                    fieldArea,
                    prioritizeStock
                );
                if (picked) {
                    simpleSelections[el] = {
                        selectedFertilizer: picked.selectedFertilizer,
                        catalogId: picked.catalogId,
                        fertilizerName: picked.fertilizerName,
                        manualRate: picked.manualRate,
                        isManualRate: false,
                    };
                    simpleCost += picked.costUah;
                    const pickedCat = catalog.find((c) => c.id === picked.catalogId);
                    if (pickedCat) {
                        const sideN = el !== 'N' ? picked.manualRate * ((pickedCat.composition.n || 0) / 100) : 0;
                        if (pickedCat.composition.n > 0) {
                            remainingNHeadroom = Math.max(
                                0,
                                remainingNHeadroom - picked.manualRate * (pickedCat.composition.n / 100)
                            );
                        }
                        const sideP = el !== 'P2O5' ? picked.manualRate * ((pickedCat.composition.p2o5 || 0) / 100) : 0;
                        const sideK = el !== 'K2O' ? picked.manualRate * ((pickedCat.composition.k2o || 0) / 100) : 0;
                        const sideCa = el !== 'CaO' ? picked.manualRate * ((pickedCat.composition.cao || 0) / 100) : 0;
                        const sideMg = el !== 'MgO' ? picked.manualRate * ((pickedCat.composition.mgo || 0) / 100) : 0;
                        if (sideN > 0 || sideP > 0 || sideK > 0 || sideCa > 0 || sideMg > 0) {
                            remNeeds = remNeeds.map((n) => {
                                if (n.element === 'N' && sideN > 0) return { ...n, norm: Math.max(0, Math.round(n.norm - sideN)) };
                                if (n.element === 'P2O5' && sideP > 0) return { ...n, norm: Math.max(0, Math.round(n.norm - sideP)) };
                                if (n.element === 'K2O' && sideK > 0) return { ...n, norm: Math.max(0, Math.round(n.norm - sideK)) };
                                if (n.element === 'CaO' && sideCa > 0) return { ...n, norm: Math.max(0, Math.round(n.norm - sideCa)) };
                                if (n.element === 'MgO' && sideMg > 0) return { ...n, norm: Math.max(0, Math.round(n.norm - sideMg)) };
                                return n;
                            });
                        }
                    } else if (picked.catalogId === 'ammophos') {
                        const sideN = picked.manualRate * 0.12;
                        remainingNHeadroom = Math.max(0, remainingNHeadroom - sideN);
                        remNeeds = remNeeds.map((n) =>
                            n.element === 'N' ? { ...n, norm: Math.max(0, Math.round(n.norm - sideN)) } : n
                        );
                    }
                }
            });

            // Credit useful complex N (saves later N fertilizer cost)
            const usefulComplexNCredit = Math.min(complexN, rawCropN) * 45;
            const totalObj = complexCost + simpleCost - usefulComplexNCredit;

            if (totalObj < bestBasicObjective) {
                bestBasicObjective = totalObj;
                bestComplex = complexObj;
                bestBasicSelections = simpleSelections;
            }
        });
    }

    const amendSupplied =
        showBasic && selectedAmendment && autoAmendTons > 0
            ? calculateAmendmentSuppliedNutrients(selectedAmendment, autoAmendTons)
            : { CaO: 0, MgO: 0, totalCaO: 0, totalMgO: 0, caUtilizationPct: 0, mgUtilizationPct: 0 };

    const basicSupplied = showBasic
        ? calculateBasicSuppliedNutrients({
              basicNeeds: results.basic,
              formData,
              selectedAmendment,
              complexFertilizer: bestComplex,
              basicFertilizers: bestBasicSelections,
              catalog,
              manualMode: true,
          })
        : { N: 0, P2O5: 0, K2O: 0, CaO: 0, MgO: 0 };

    const basicSurplus = showBasic
        ? calculateBasicSurplus(results.basic, basicSupplied, amendSupplied)
        : { N: 0, P2O5: 0, K2O: 0, CaO: 0, MgO: 0 };

    const dynamicFertNeeds =
        showFertigation && showBasic && !isLegacyRainfedCarrot
            ? getAdjustedFertigationNeedsForFullMode(
                  results.fertigation,
                  results.basic,
                  soilUtil,
                  basicSupplied,
                  formData.soilType
              )
            : results.fertigation;

    const getDynFert = (el: string) => {
        if (!showFertigation) return 0;
        if (isLegacyRainfedCarrot) return el === 'N' ? 50 : 0;
        return dynamicFertNeeds.find((f) => f.element === el)?.norm ?? 0;
    };

    const remainingBeforeStarter: SuppliedNutrients = {
        N: Math.max(0, Math.round((getDynFert('N') - basicSurplus.N) * 10) / 10),
        P2O5: Math.max(0, Math.round((getDynFert('P2O5') - basicSurplus.P2O5) * 10) / 10),
        K2O: Math.max(0, Math.round((getDynFert('K2O') - basicSurplus.K2O) * 10) / 10),
        CaO: Math.max(0, Math.round((getDynFert('CaO') - basicSurplus.CaO) * 10) / 10),
        MgO: Math.max(0, Math.round((getDynFert('MgO') - basicSurplus.MgO) * 10) / 10),
    };

    // =========================================================================
    // STAGE 2 & STAGE 3 JOINT OPTIMIZATION (STARTER + FERTIGATION / TOPDRESSING)
    // =========================================================================
    const emptyStarter: SpringFertilizer = {
        n: '',
        p: '',
        k: '',
        ca: '',
        mg: '',
        enabled: false,
        kCompensation: 50,
        isManualRate: false,
    };

    const starterCatalogCandidates = catalog.filter(
        (item) =>
            item.applicationMethod !== 'fertigation' &&
            item.category === 'complex' &&
            item.id !== 'chicken-manure' &&
            item.composition.k2o > 0 &&
            (item.composition.n > 0 || item.composition.p2o5 > 0) &&
            (allowChlorideStarter || !isChlorideFertilizer(item))
    );

    const evaluateStage3Irrigated = (
        remAfterStarter: SuppliedNutrients
    ): {
        nFert: string;
        kFert: string;
        rates: FertigationManualRates;
        costUah: number;
        balancePenalty: number;
    } => {
        const hasUreaOnlyInStock =
            prioritizeStock &&
            (stockMap.get('urea') ?? 0) > 0 &&
            (stockMap.get('ammonium-nitrate') ?? 0) <= 0;
        const nOptions =
            remAfterStarter.N > 0.5 && hasUreaOnlyInStock
                ? ['ammonium-nitrate', 'urea']
                : ['ammonium-nitrate'];
        const kOptions = remAfterStarter.K2O > 0.5 ? ['potassium-sulfate', 'potassium-nitrate'] : [''];

        let best = {
            nFert: '',
            kFert: '',
            rates: {} as FertigationManualRates,
            costUah: Infinity,
            balancePenalty: Infinity,
            objective: Infinity,
        };

        nOptions.forEach((nChoice) => {
            kOptions.forEach((kChoice) => {
                const { nextRates } = calculateAutoFertigationRates({
                    remainingNeeds: remAfterStarter,
                    nitrogenFertilizer: nChoice,
                    potassiumFertilizer: kChoice,
                    currentRates: {},
                });

                const supplied = calculateManualFertigationSupplied(
                    nextRates,
                    nChoice || 'ammonium-nitrate',
                    kChoice || 'potassium-sulfate'
                );

                // Compute physical cost
                const nRate = Math.max(0, Number(nextRates.nitrogen ?? 0));
                const pRate = Math.max(0, Number(nextRates.phosphorus ?? 0));
                const kRate = Math.max(0, Number(nextRates.potassium ?? 0));
                const caRate = Math.max(0, Number(nextRates.calcium ?? 0));
                const mgRate = Math.max(0, Number(nextRates.magnesium ?? 0));

                const costUah =
                    (nChoice
                        ? computeEffectiveCostPerHa(
                              nChoice,
                              nRate,
                              fieldArea,
                              getPricePerTonUah(nChoice, priceMap).pricePerTonUah,
                              stockMap,
                              prioritizeStock
                          )
                        : 0) +
                    computeEffectiveCostPerHa(
                        'phosphoric-acid',
                        pRate,
                        fieldArea,
                        getPricePerTonUah('phosphoric-acid', priceMap).pricePerTonUah,
                        stockMap,
                        prioritizeStock
                    ) +
                    (kChoice
                        ? computeEffectiveCostPerHa(
                              kChoice,
                              kRate,
                              fieldArea,
                              getPricePerTonUah(kChoice, priceMap).pricePerTonUah,
                              stockMap,
                              prioritizeStock
                          )
                        : 0) +
                    computeEffectiveCostPerHa(
                        'calcium-nitrate',
                        caRate,
                        fieldArea,
                        getPricePerTonUah('calcium-nitrate', priceMap).pricePerTonUah,
                        stockMap,
                        prioritizeStock
                    ) +
                    computeEffectiveCostPerHa(
                        'magnesium-sulfate',
                        mgRate,
                        fieldArea,
                        getPricePerTonUah('magnesium-sulfate', priceMap).pricePerTonUah,
                        stockMap,
                        prioritizeStock
                    );

                // Penalize any excess/deficit vs remaining target (e.g. KNO3 causing N surplus)
                let balancePenalty = 0;
                ELEMENTS.forEach((el) => {
                    const diff = supplied[el] - remAfterStarter[el];
                    if (diff < -2) balancePenalty += Math.abs(diff) * 260;
                    if (diff > 5) balancePenalty += (diff - 5) * 220;
                });

                const objective = costUah + balancePenalty;
                if (objective < best.objective) {
                    best = {
                        nFert: nChoice,
                        kFert: kChoice,
                        rates: nextRates,
                        costUah,
                        balancePenalty,
                        objective,
                    };
                }
            });
        });

        return {
            nFert: best.nFert,
            kFert: best.kFert,
            rates: best.rates,
            costUah: best.costUah === Infinity ? 0 : best.costUah,
            balancePenalty: best.balancePenalty === Infinity ? 0 : best.balancePenalty,
        };
    };

    const evaluateStage3NonIrrigated = (
        remAfterStarter: SuppliedNutrients
    ): {
        topdressingItems: TopdressingItem[];
        costUah: number;
        balancePenalty: number;
    } => {
        if (remAfterStarter.N <= 1) {
            return { topdressingItems: [], costUah: 0, balancePenalty: 0 };
        }
        const nIds = ['ammonium-nitrate', 'urea', 'kas-32', 'ammonium-sulfate'];
        let bestItem: TopdressingItem | null = null;
        let bestCost = Infinity;

        nIds.forEach((id) => {
            const cat = catalog.find((c) => c.id === id);
            if (!cat || cat.composition.n <= 0) return;
            const rateKg = Math.round((remAfterStarter.N / cat.composition.n) * 100);
            const costUah = computeEffectiveCostPerHa(
                id,
                rateKg,
                fieldArea,
                getPricePerTonUah(id, priceMap).pricePerTonUah,
                stockMap,
                prioritizeStock
            );
            if (costUah < bestCost) {
                bestCost = costUah;
                bestItem = {
                    id: `auto-td-${id}`,
                    catalogId: cat.id,
                    fertilizerName: cat.name,
                    rateKgPerHa: rateKg,
                    isManualRate: false,
                    composition: {
                        n: cat.composition.n,
                        p2o5: cat.composition.p2o5,
                        k2o: cat.composition.k2o,
                        cao: cat.composition.cao,
                        mgo: cat.composition.mgo,
                    },
                };
            }
        });

        const items = bestItem ? [bestItem] : [];
        const sup = calculateTopdressingSupplied(items);
        let balancePenalty = 0;
        ELEMENTS.forEach((el) => {
            const diff = sup[el] - remAfterStarter[el];
            if (diff < -2) balancePenalty += Math.abs(diff) * 180;
            if (diff > 6) balancePenalty += (diff - 6) * 180;
        });

        return {
            topdressingItems: items,
            costUah: bestCost === Infinity ? 0 : bestCost,
            balancePenalty,
        };
    };

    interface Stage23Option {
        starter: SpringFertilizer;
        starterRate: number | null;
        nFert: string;
        kFert: string;
        fertRates: FertigationManualRates;
        objective: number;
    }

    const stage23Options: Stage23Option[] = [];

    // Option 0: No starter
    {
        if (isNonIrrigated) {
            const s3 = evaluateStage3NonIrrigated(remainingBeforeStarter);
            stage23Options.push({
                starter: emptyStarter,
                starterRate: null,
                nFert: '',
                kFert: '',
                fertRates: { topdressingItems: s3.topdressingItems },
                objective: s3.costUah + s3.balancePenalty,
            });
        } else {
            const s3 = evaluateStage3Irrigated(remainingBeforeStarter);
            stage23Options.push({
                starter: emptyStarter,
                starterRate: null,
                nFert: s3.nFert,
                kFert: s3.kFert,
                fertRates: s3.rates,
                objective: s3.costUah + s3.balancePenalty,
            });
        }
    }

    // Options 1..N: Each starter complex candidate capped strictly so NO nutrient is overdosed
    if (remainingBeforeStarter.K2O > 5 || remainingBeforeStarter.P2O5 > 5) {
        starterCatalogCandidates.forEach((cand) => {
            const compOptions = isNonIrrigated ? [50, 80, 100] : [30, 50];
            compOptions.forEach((kComp) => {
                // Compute safe maximum rate so starter never overshoots remaining N, P2O5, or K2O
                const kLimit =
                    cand.composition.k2o > 0 && remainingBeforeStarter.K2O > 0
                        ? ((remainingBeforeStarter.K2O * (kComp / 100)) / cand.composition.k2o) * 100
                        : undefined;
                const limits: number[] = [];
                if (kLimit !== undefined) {
                    limits.push(kLimit);
                }
                if (cand.composition.p2o5 > 0) {
                    if (remainingBeforeStarter.P2O5 <= 0.5) return; // avoid P overdose
                    limits.push(((remainingBeforeStarter.P2O5 * 1.05) / cand.composition.p2o5) * 100);
                }
                if (cand.composition.n > 0) {
                    if (remainingBeforeStarter.N <= 0.5) return; // avoid N overdose
                    // Keep starter N <= 50% of remaining N on irrigated, <= 75% on non-irrigated
                    const nCapRatio = isNonIrrigated ? 0.75 : 0.5;
                    limits.push(((remainingBeforeStarter.N * nCapRatio) / cand.composition.n) * 100);
                }
                if (limits.length === 0) return;

                const rawRate = Math.round(Math.min(...limits));
                if (rawRate < 40) return;

                // Keep starter auto-synced (isManualRate: false) whenever remaining K2O drives its rate,
                // so editing Basic K2O immediately recalculates both Starter and Fertigation.
                let rate = rawRate;
                let effectiveKComp = kComp;
                let isManualRate = true;

                if (kLimit !== undefined && remainingBeforeStarter.K2O > 0 && cand.composition.k2o > 0) {
                    const isKBinding = rawRate >= Math.round(kLimit) - 1;
                    if (isKBinding) {
                        rate = Math.round(kLimit);
                        effectiveKComp = kComp;
                        isManualRate = false;
                    } else {
                        const flooredComp = Math.min(
                            kComp,
                            Math.floor((rawRate * cand.composition.k2o) / remainingBeforeStarter.K2O)
                        );
                        if (flooredComp >= 1) {
                            const syncedRate = Math.round(
                                ((remainingBeforeStarter.K2O * (flooredComp / 100)) / cand.composition.k2o) * 100
                            );
                            if (syncedRate >= 40) {
                                rate = syncedRate;
                                effectiveKComp = flooredComp;
                                isManualRate = false;
                            }
                        }
                    }
                }

                const starterObj: SpringFertilizer = {
                    enabled: true,
                    catalogId: cand.id,
                    name: cand.name,
                    n: String(cand.composition.n || 0),
                    p: String(cand.composition.p2o5 || 0),
                    k: String(cand.composition.k2o || 0),
                    ca: String(cand.composition.cao || 0),
                    mg: String(cand.composition.mgo || 0),
                    kCompensation: effectiveKComp,
                    isManualRate,
                };

                const stSup = calculateStarterSuppliedNutrients(starterObj, rate);
                const starterCost = computeEffectiveCostPerHa(
                    cand.id,
                    rate,
                    fieldArea,
                    getPricePerTonUah(cand.id, priceMap).pricePerTonUah,
                    stockMap,
                    prioritizeStock
                );

                const remAfterStarter: SuppliedNutrients = {
                    N: Math.max(0, Math.round((remainingBeforeStarter.N - stSup.N) * 10) / 10),
                    P2O5: Math.max(0, Math.round((remainingBeforeStarter.P2O5 - stSup.P2O5) * 10) / 10),
                    K2O: Math.max(0, Math.round((remainingBeforeStarter.K2O - stSup.K2O) * 10) / 10),
                    CaO: Math.max(0, Math.round((remainingBeforeStarter.CaO - stSup.CaO) * 10) / 10),
                    MgO: Math.max(0, Math.round((remainingBeforeStarter.MgO - stSup.MgO) * 10) / 10),
                };

                // Penalize any starter macro overshoot directly; secondary CaO/MgO from complex starters has wider tolerance
                let starterOvershootPenalty = 0;
                ELEMENTS.forEach((el) => {
                    const over = stSup[el] - remainingBeforeStarter[el];
                    const threshold = el === 'CaO' || el === 'MgO' ? 15 : 4;
                    const weight = el === 'CaO' || el === 'MgO' ? 80 : 240;
                    if (over > threshold) starterOvershootPenalty += (over - threshold) * weight;
                });

                const macroOvershoot = Math.max(
                    0,
                    stSup.N - remainingBeforeStarter.N,
                    stSup.P2O5 - remainingBeforeStarter.P2O5,
                    stSup.K2O - remainingBeforeStarter.K2O
                );

                // In 'optimum' mode, value chloride-free root-zone starter establishment
                // when the crop genuinely needs starter P & K and there is no N/P/K overshoot.
                const starterEstablishmentCredit =
                    !allowChlorideStarter &&
                    !isChlorideFertilizer(cand) &&
                    macroOvershoot <= 4 &&
                    remainingBeforeStarter.P2O5 > 8 &&
                    remainingBeforeStarter.K2O > 15 &&
                    rate >= 60
                        ? 3800
                        : 0;

                if (isNonIrrigated) {
                    const s3 = evaluateStage3NonIrrigated(remAfterStarter);
                    stage23Options.push({
                        starter: starterObj,
                        starterRate: rate,
                        nFert: '',
                        kFert: '',
                        fertRates: { topdressingItems: s3.topdressingItems },
                        objective:
                            starterCost +
                            s3.costUah +
                            s3.balancePenalty +
                            starterOvershootPenalty -
                            starterEstablishmentCredit,
                    });
                } else {
                    const s3 = evaluateStage3Irrigated(remAfterStarter);
                    stage23Options.push({
                        starter: starterObj,
                        starterRate: rate,
                        nFert: s3.nFert,
                        kFert: s3.kFert,
                        fertRates: s3.rates,
                        objective:
                            starterCost +
                            s3.costUah +
                            s3.balancePenalty +
                            starterOvershootPenalty -
                            starterEstablishmentCredit,
                    });
                }
            });
        });
    }

    stage23Options.sort((a, b) => a.objective - b.objective);
    const winner = stage23Options[0];

    // Compute final demand & coverage score
    const plannedAdjFert =
        showFertigation && showBasic && !isLegacyRainfedCarrot
            ? getAdjustedFertigationNeedsForFullMode(
                  results.fertigation,
                  results.basic,
                  soilUtil,
                  undefined,
                  formData.soilType
              )
            : results.fertigation;

    const getPlannedFert = (el: string) => {
        if (!showFertigation) return 0;
        if (isLegacyRainfedCarrot) return el === 'N' ? 50 : 0;
        return plannedAdjFert.find((f) => f.element === el)?.norm ?? 0;
    };

    const totalDemand: SuppliedNutrients = {
        N: (showBasic ? getBasicNorm('N') : 0) + getPlannedFert('N'),
        P2O5: (showBasic ? getBasicNorm('P2O5') : 0) + getPlannedFert('P2O5'),
        K2O: (showBasic ? getBasicNorm('K2O') : 0) + getPlannedFert('K2O'),
        CaO: (showBasic ? getBasicNorm('CaO') : 0) + getPlannedFert('CaO'),
        MgO: (showBasic ? getBasicNorm('MgO') : 0) + getPlannedFert('MgO'),
    };

    const finalStarterSup = calculateStarterSuppliedNutrients(winner.starter, winner.starterRate);
    const finalFertSup = showFertigation
        ? isNonIrrigated
            ? calculateTopdressingSupplied(winner.fertRates.topdressingItems)
            : calculateManualFertigationSupplied(
                  winner.fertRates,
                  winner.nFert || 'ammonium-nitrate',
                  winner.kFert || 'potassium-sulfate'
              )
        : { N: 0, P2O5: 0, K2O: 0, CaO: 0, MgO: 0 };

    const totalSupplied: SuppliedNutrients = {
        N: basicSupplied.N + finalStarterSup.N + finalFertSup.N,
        P2O5: basicSupplied.P2O5 + finalStarterSup.P2O5 + finalFertSup.P2O5,
        K2O: basicSupplied.K2O + finalStarterSup.K2O + finalFertSup.K2O,
        CaO: basicSupplied.CaO + finalStarterSup.CaO + finalFertSup.CaO,
        MgO: basicSupplied.MgO + finalStarterSup.MgO + finalFertSup.MgO,
    };

    const costEstimate = estimateSystemCost({
        formData,
        fieldArea,
        showBasic,
        showFertigation,
        selectedAmendment,
        complexFertilizer: bestComplex,
        basicFertilizers: bestBasicSelections,
        springFertilizer: winner.starter,
        springFertilizerRate: winner.starterRate,
        nitrogenFertilizer: winner.nFert,
        potassiumFertilizer: winner.kFert,
        fertigationRates: winner.fertRates,
        catalog,
        priceMap,
    });

    const amendmentExcess = {
        CaO: Math.max(0, amendSupplied.CaO - (showBasic ? getBasicNorm('CaO') : 0)),
        MgO: Math.max(0, amendSupplied.MgO - (showBasic ? getBasicNorm('MgO') : 0)),
    };

    return {
        selectedAmendment,
        amendmentRate: undefined,
        complexFertilizer: bestComplex,
        basicFertilizers: bestBasicSelections,
        springFertilizer: winner.starter,
        springFertilizerRate: winner.starterRate,
        nitrogenFertilizer: winner.nFert,
        potassiumFertilizer: winner.kFert,
        fertigationRates: winner.fertRates,
        costEstimate,
        balanceScorePct: computeBalanceScorePct(totalDemand, totalSupplied, amendmentExcess),
    };
}
