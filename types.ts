
export interface NutrientNeeds {
    element: string;
    norm: number;
}

export interface CalculationResults {
    culture: string;
    basic: NutrientNeeds[];
    fertigation: NutrientNeeds[];
}

export interface CultureParams {
    nitrogenFactor: number;
    phosphorusFactor: number;
    potassiumFactor: number;
    calciumRemovalFactor: number;
    magnesiumRemovalFactor: number;
    nitrogenMineralization?: number;
    potassiumRanges: { min: number; max: number; value: number }[];
    calciumFactor: number;
    magnesiumFactor: number;
}

export type IrrigationMode = 'irrigated' | 'non-irrigated';

export type IrrigationMoistureType = 'drip' | 'sprinkler' | 'subsurface' | 'rainfed';

export type AutoCalculationMode = 'budget' | 'optimum';

export type SoilTypeId =
    | 'sod_podzolic_drained_peat'
    | 'chernozem_typical'
    | 'gray_forest'
    | 'dark_gray_podzolized'
    | 'meadow_chernozem'
    | 'chestnut'
    | 'sod_podzolic_sandy';

export interface FormData {
    culture: string;
    hybridName?: string;
    plannedYield: string;
    sowingDate: string;
    vegetationDays?: string;
    fieldArea: string;
    fieldName: string;
    soilType?: SoilTypeId;
    organicMatter?: string;
    weatherLocation?: string;
    weatherLat?: string;
    weatherLon?: string;
    temperatureSum?: string;
    avgDailyTemp?: string;
    weatherYearsSpan?: string;
    nitrogenAnalysis: string;
    ph: string;
    phosphorus: string;
    potassium: string;
    calcium: string;
    magnesium: string;
    cec: string;
    amendment: string;
    amendmentRate?: string;
    irrigationMode?: IrrigationMode;
    irrigationType?: IrrigationMoistureType;
    autoCalcMode?: AutoCalculationMode;
    // Optional soil micronutrients (mg/kg)
    boron?: string;
    zinc?: string;
    manganese?: string;
    copper?: string;
    iron?: string;
    sulfur?: string;
    molybdenum?: string;
    // Optional base saturation (% of CEC)
    baseSatK?: string;
    baseSatCa?: string;
    baseSatMg?: string;
}

export interface SoilHistoryEntry {
    id: string;
    year: number;
    recordedAt: string;
    ph: string;
    cec: string;
    nitrogenAnalysis: string;
    phosphorus: string;
    potassium: string;
    calcium: string;
    magnesium: string;
    notes?: string;
}

export interface FieldCropRecord {
    id: string;
    year: number;
    culture: string;
    hybridName?: string;
    fieldArea?: string;
    sowingDate?: string;
    plannedYield?: string;
    recordedAt: string;
}

export interface SavedSoilAnalysis {
    id: string;
    fieldName: string;
    fieldArea?: string;
    currentCulture?: string;
    hybridName?: string;
    sowingDate?: string;
    soilType?: SoilTypeId;
    organicMatter?: string;
    weatherLocation?: string;
    weatherLat?: string;
    weatherLon?: string;
    nitrogenAnalysis: string;
    phosphorus: string;
    potassium: string;
    calcium: string;
    magnesium: string;
    ph: string;
    cec: string;
    boron?: string;
    zinc?: string;
    manganese?: string;
    copper?: string;
    iron?: string;
    sulfur?: string;
    molybdenum?: string;
    baseSatK?: string;
    baseSatCa?: string;
    baseSatMg?: string;
    soilHistory?: SoilHistoryEntry[];
    cropHistory?: FieldCropRecord[];
    updatedAt: string;
}

export type BasicFertilizerSelections = {
    [element: string]: {
        selectedFertilizer: string;
        catalogId?: string;
        fertilizerName?: string;
        manualRate?: number | null;
        isManualRate?: boolean;
        skipBasic?: boolean;
    };
};

export interface ComplexFertilizer {
    n: string;
    p2o5: string;
    k2o: string;
    cao: string;
    mg: string;
    rate: string;
    enabled: boolean;
    catalogId?: string;
    name?: string;
    isManualRate?: boolean;
}

export interface SpringFertilizer {
    n: string;
    p: string;
    k: string;
    ca: string;
    mg: string;
    enabled: boolean;
    kCompensation?: number;
    catalogId?: string;
    name?: string;
    isManualRate?: boolean;
}

export interface TopdressingItem {
    id: string;
    catalogId: string;
    fertilizerName: string;
    rateKgPerHa: number | null;
    isManualRate?: boolean;
    composition: {
        n: number;
        p2o5: number;
        k2o: number;
        cao: number;
        mgo: number;
    };
}

export type GrowthStageKey =
    | 'vegetative'
    | 'flowering_fruiting'
    | 'head_formation'
    | 'bulb_formation'
    | 'root_formation'
    | 'tuber_formation'
    | 'rosette_formation'
    | 'ripening';

export interface WeeklyFertigationRow {
    week: number;
    phase?: GrowthStageKey;
    nitrogen: number;
    phosphorus: number;
    potassium: number;
    calcium: number;
    magnesium: number;
}

export interface FertigationManualRates {
    nitrogen?: number | null;
    phosphorus?: number | null;
    potassium?: number | null;
    calcium?: number | null;
    magnesium?: number | null;
    manualOverrides?: {
        nitrogen?: boolean;
        phosphorus?: boolean;
        potassium?: boolean;
        calcium?: boolean;
        magnesium?: boolean;
    };
    customWeeklyPlan?: WeeklyFertigationRow[];
    topdressingItems?: TopdressingItem[];
}

export interface SavedReport {
  id: string;
  timestamp: string;
  formData: FormData;
  results: CalculationResults;
  calculationType: 'basic' | 'fertigation' | 'full';
  springFertilizer: SpringFertilizer;
  nitrogenFertilizer: string;
  potassiumFertilizer?: string;
  basicFertilizers: BasicFertilizerSelections;
  selectedAmendment: string;
  complexFertilizer?: ComplexFertilizer;
  springFertilizerRate?: number | null;
  fertigationRates?: FertigationManualRates;
  manualMode?: boolean;
  fertigationRatios?: {
    calciumFactor: number;
    magnesiumFactor: number;
  };
}

export type FertilizerCategory =
  | 'nitrogen'
  | 'phosphorus'
  | 'potassium'
  | 'calcium_magnesium'
  | 'complex'
  | 'water_soluble'
  | 'amendment';

export type FertilizerForm = 'granular' | 'crystalline' | 'liquid' | 'powder';

export type FertilizerApplicationMethod = 'basic' | 'fertigation' | 'both';

export interface FertilizerComposition {
  n: number;
  p2o5: number;
  k2o: number;
  cao: number;
  mgo: number;
  s: number;
}

export interface FertilizerCatalogItem {
  id: string;
  name: string;
  category: FertilizerCategory;
  form: FertilizerForm;
  applicationMethod: FertilizerApplicationMethod;
  manufacturer: string;
  composition: FertilizerComposition;
  containsChloride?: boolean;
  solubility?: string;
  notes?: string;
  isCustom?: boolean;
}

export interface FertilizerStockItem {
  id: string;
  fertilizerId: string;
  warehouse: string;
  quantityKg: number;
  minThresholdKg: number;
  batchNumber?: string;
  updatedAt: string;
  notes?: string;
}

export interface StockMovement {
  id: string;
  stockId: string;
  fertilizerName: string;
  warehouse: string;
  type: 'in' | 'out' | 'adjustment';
  amountKg: number;
  date: string;
  comment?: string;
}

export type CompatibilityStatus = 'compatible' | 'caution' | 'incompatible';

export interface CompatibilityRule {
  id: string;
  fertAId: string;
  fertBId: string;
  status: CompatibilityStatus;
  reason: string;
}

export type PriceSourceType = 'manual' | 'web_parsed';

export interface PriceHistoryPoint {
  date: string;
  price: number;
  supplier?: string;
  sourceType?: PriceSourceType;
  sourceUrl?: string;
  packagingInfo?: string;
}

export type CurrencyCode = 'UAH' | 'USD' | 'EUR';

export interface FertilizerPriceItem {
  id: string;
  fertilizerId: string;
  supplier: string;
  currency: CurrencyCode;
  currentPricePerTon: number;
  updatedAt: string;
  history: PriceHistoryPoint[];
  notes?: string;
  sourceType: PriceSourceType;
  sourceUrl?: string;
  sourceTitle?: string;
  packagingInfo?: string;
  lastParsedAt?: string;
}

export interface ParsedWebOffer {
  productName: string;
  matchedFertilizerId: string | null;
  pricePerTon: number;
  rawPrice: number;
  unitLabel: string;
  unitWeightKg: number;
  currency: CurrencyCode;
  supplier: string;
  sourceUrl: string;
  sourceTitle?: string;
  inStock?: boolean | null;
  notes?: string;
}

export interface PriceParseTarget {
  fertilizerId: string | null;
  name: string;
}

export interface PriceParseRequest {
  targets: PriceParseTarget[];
  autoStart: boolean;
  label?: string;
  nonce: number;
}

export interface FarmProfile {
  id: string;
  name: string;
  region?: string;
  notes?: string;
  createdAt: string;
}


