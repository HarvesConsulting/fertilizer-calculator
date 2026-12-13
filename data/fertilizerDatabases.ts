import type {
  CompatibilityRule,
  CompatibilityStatus,
  FertilizerCatalogItem,
  FertilizerPriceItem,
  FertilizerStockItem,
  StockMovement,
} from '../types';

export const DB_STORAGE_KEYS = {
  CATALOG: 'agro-db-catalog-v1',
  STOCK: 'agro-db-stock-v1',
  MOVEMENTS: 'agro-db-stock-movements-v1',
  COMPATIBILITY: 'agro-db-compatibility-v1',
  PRICES: 'agro-db-prices-v2',
} as const;

export const INITIAL_FERTILIZER_CATALOG: FertilizerCatalogItem[] = [
  {
    id: 'ammonium-nitrate',
    name: 'Аміачна селітра',
    category: 'nitrogen',
    form: 'granular',
    applicationMethod: 'both',
    manufacturer: 'Ostchem / Черкаси Азот',
    composition: { n: 34.4, p2o5: 0, k2o: 0, cao: 0, mgo: 0, s: 0 },
    containsChloride: false,
    solubility: '1900 г/л (20°C)',
    notes: 'Універсальне азотне добриво (нітратна та амонійна форми 50/50).',
  },
  {
    id: 'urea',
    name: 'Карбамід (сечовина)',
    category: 'nitrogen',
    form: 'granular',
    applicationMethod: 'both',
    manufacturer: 'Ostchem / OPZ',
    composition: { n: 46.2, p2o5: 0, k2o: 0, cao: 0, mgo: 0, s: 0 },
    containsChloride: false,
    solubility: '1080 г/л (20°C)',
    notes: 'Найвища концентрація азоту в амідній формі; підходить для фертигації та позакореневого підживлення.',
  },
  {
    id: 'kas-32',
    name: 'КАС-32',
    category: 'nitrogen',
    form: 'liquid',
    applicationMethod: 'both',
    manufacturer: 'Grossdorf / Черкаси Азот',
    composition: { n: 32, p2o5: 0, k2o: 0, cao: 0, mgo: 0, s: 0 },
    containsChloride: false,
    solubility: 'Рідке добриво (готовий розчин)',
    notes: 'Містить три форми азоту: нітратну, амонійну та амідну.',
  },
  {
    id: 'ammonium-sulfate',
    name: 'Сульфат амонію кристалічний',
    category: 'nitrogen',
    form: 'crystalline',
    applicationMethod: 'both',
    manufacturer: 'Сумихімпром / Імпорт',
    composition: { n: 21, p2o5: 0, k2o: 0, cao: 0, mgo: 0, s: 24 },
    containsChloride: false,
    solubility: '754 г/л (20°C)',
    notes: 'Фізіологічно кисле добриво з високим вмістом сірки; підкислює ґрунтовий розчин.',
  },
  {
    id: 'calcium-nitrate',
    name: 'Нітрат кальцію (Кальцієва селітра)',
    category: 'calcium_magnesium',
    form: 'granular',
    applicationMethod: 'both',
    manufacturer: 'YaraLiva Calcinit / Ducanit',
    composition: { n: 15.5, p2o5: 0, k2o: 0, cao: 26.3, mgo: 0, s: 0 },
    containsChloride: false,
    solubility: '1200 г/л (20°C)',
    notes: 'Ключове джерело водорозчинного кальцію; у бакових сумішах вноситься окремо від фосфатів і сульфатів.',
  },
  {
    id: 'magnesium-nitrate',
    name: 'Нітрат магнію (Магнієва селітра)',
    category: 'calcium_magnesium',
    form: 'crystalline',
    applicationMethod: 'fertigation',
    manufacturer: 'Haifa / Yara',
    composition: { n: 11, p2o5: 0, k2o: 0, cao: 0, mgo: 15.5, s: 0 },
    containsChloride: false,
    solubility: '700 г/л (20°C)',
    notes: 'Сумісний з кальцієвою селітрою в баку A; не містить сірки.',
  },
  {
    id: 'phosphoric-acid',
    name: 'Ортофосфорна кислота (85% / 61.6% P₂O₅)',
    category: 'phosphorus',
    form: 'liquid',
    applicationMethod: 'fertigation',
    manufacturer: 'Імпорт (Харчова / Технічна)',
    composition: { n: 0, p2o5: 61.6, k2o: 0, cao: 0, mgo: 0, s: 0 },
    containsChloride: false,
    solubility: 'Рідке добриво (повністю розчинна)',
    notes: 'Джерело фосфору для фертигації; додатково знижує pH води та очищує крапельниці.',
  },
  {
    id: 'superphosphate',
    name: 'Суперфосфат простий',
    category: 'phosphorus',
    form: 'granular',
    applicationMethod: 'basic',
    manufacturer: 'Сумихімпром / ДЗМУ',
    composition: { n: 0, p2o5: 19, k2o: 0, cao: 12, mgo: 0, s: 8 },
    containsChloride: false,
    solubility: 'Малорозчинний у воді (основне внесення)',
    notes: 'Традиційне осіннє фосфорне добриво з вмістом сірки та кальцію.',
  },
  {
    id: 'double-superphosphate',
    name: 'Подвійний суперфосфат',
    category: 'phosphorus',
    form: 'granular',
    applicationMethod: 'basic',
    manufacturer: 'Polifoska / Імпорт',
    composition: { n: 0, p2o5: 46, k2o: 0, cao: 10, mgo: 0, s: 2 },
    containsChloride: false,
    solubility: 'Гранульоване для основного внесення',
    notes: 'Концентроване фосфорне добриво під оранку або культивацію.',
  },
  {
    id: 'ammophos',
    name: 'Амофос (NP 12:52)',
    category: 'phosphorus',
    form: 'granular',
    applicationMethod: 'basic',
    manufacturer: 'Kazphosphate / Марокко',
    composition: { n: 12, p2o5: 52, k2o: 0, cao: 0, mgo: 0, s: 0 },
    containsChloride: false,
    solubility: 'Гранульоване, висока засвоюваність',
    notes: 'Основне та припосівне добриво з високим вмістом фосфору.',
  },
  {
    id: 'map-soluble',
    name: 'Моноамонійфосфат (MAP 12-61)',
    category: 'water_soluble',
    form: 'crystalline',
    applicationMethod: 'fertigation',
    manufacturer: 'Haifa / ICL',
    composition: { n: 12, p2o5: 61, k2o: 0, cao: 0, mgo: 0, s: 0 },
    containsChloride: false,
    solubility: '370 г/л (20°C)',
    notes: 'Водорозчинне джерело фосфору для стартової фертигації; підкислює розчин.',
  },
  {
    id: 'mkp-soluble',
    name: 'Монокалійфосфат (MKP 0-52-34)',
    category: 'water_soluble',
    form: 'crystalline',
    applicationMethod: 'fertigation',
    manufacturer: 'Haifa / Yara / ICL',
    composition: { n: 0, p2o5: 52, k2o: 34, cao: 0, mgo: 0, s: 0 },
    containsChloride: false,
    solubility: '230 г/л (20°C)',
    notes: 'Безбаластне фосфорно-калійне добриво без азоту для цвітіння та дозрівання.',
  },
  {
    id: 'potassium-chloride',
    name: 'Калій хлористий (MOP 60%)',
    category: 'potassium',
    form: 'granular',
    applicationMethod: 'basic',
    manufacturer: 'Імпорт (Білорусь / Німеччина / Канада)',
    composition: { n: 0, p2o5: 0, k2o: 60, cao: 0, mgo: 0, s: 0 },
    containsChloride: true,
    solubility: 'Для осіннього основного внесення',
    notes: 'Вноситься восени під зяб для вимивання хлору; не застосовувати для фертигації чутливих овочів.',
  },
  {
    id: 'potassium-sulfate',
    name: 'Сульфат калію водорозчинний (SOP)',
    category: 'potassium',
    form: 'crystalline',
    applicationMethod: 'both',
    manufacturer: 'Tessenderlo SoluPotasse / K+S',
    composition: { n: 0, p2o5: 0, k2o: 52, cao: 0, mgo: 0, s: 18 },
    containsChloride: false,
    solubility: '110 г/л (20°C)',
    notes: 'Безхлорне калійне добриво №1 для овочів у фертигації та основного внесення.',
  },
  {
    id: 'potassium-nitrate',
    name: 'Калійна селітра (Нітрат калію)',
    category: 'water_soluble',
    form: 'crystalline',
    applicationMethod: 'fertigation',
    manufacturer: 'Haifa Multi-K / SQM',
    composition: { n: 13.5, p2o5: 0, k2o: 46, cao: 0, mgo: 0, s: 0 },
    containsChloride: false,
    solubility: '315 г/л (20°C)',
    notes: 'Добре сумісна майже з усіма водорозчинними добривами, включно з нітратом кальцію.',
  },
  {
    id: 'magnesium-sulfate',
    name: 'Сульфат магнію кристалічний (MgSO₄·7H₂O)',
    category: 'calcium_magnesium',
    form: 'crystalline',
    applicationMethod: 'both',
    manufacturer: 'K+S Esta Kieserit / Alventa',
    composition: { n: 0, p2o5: 0, k2o: 0, cao: 0, mgo: 16, s: 13 },
    containsChloride: false,
    solubility: '710 г/л (20°C)',
    notes: 'Джерело магнію та сірки; несумісний із кальцієвою селітрою в одному баку.',
  },
  {
    id: 'gypsum',
    name: 'Сульфат кальцію (гіпс аграрний)',
    category: 'calcium_magnesium',
    form: 'powder',
    applicationMethod: 'basic',
    manufacturer: 'Локальний карʼєр / Кнауф Агро',
    composition: { n: 0, p2o5: 0, k2o: 0, cao: 35, mgo: 0, s: 18 },
    containsChloride: false,
    solubility: 'Слаборозчинний (основне внесення)',
    notes: 'Джерело кальцію без зміни pH; використовується також для розсолонцювання ґрунтів.',
  },
  {
    id: 'nitroammophoska-16',
    name: 'Нітроамофоска NPK 16-16-16',
    category: 'complex',
    form: 'granular',
    applicationMethod: 'basic',
    manufacturer: 'Сумихімпром / Grupa Azoty',
    composition: { n: 16, p2o5: 16, k2o: 16, cao: 0, mgo: 0, s: 2 },
    containsChloride: true,
    solubility: 'Гранульоване комплексне добриво (хлорвмісне)',
    notes: 'Збалансоване комплексне добриво на основі KCl для основного внесення або бюджетного старту.',
  },
  {
    id: 'diammophoska-9',
    name: 'Діамофоска NPK 9-25-25',
    category: 'complex',
    form: 'granular',
    applicationMethod: 'basic',
    manufacturer: 'Polifoska / Імпорт',
    composition: { n: 9, p2o5: 25, k2o: 25, cao: 0, mgo: 0, s: 2 },
    containsChloride: true,
    solubility: 'Гранульоване комплексне добриво (хлорвмісне)',
    notes: 'Підвищений вміст фосфору та калію (на основі KCl); для осіннього внесення або бюджетного старту.',
  },
  {
    id: 'yaramila-cropcare',
    name: 'YaraMila CROPCARE 11-11-21',
    category: 'complex',
    form: 'granular',
    applicationMethod: 'basic',
    manufacturer: 'Yara',
    composition: { n: 11, p2o5: 11, k2o: 21, cao: 0, mgo: 2.6, s: 10 },
    containsChloride: false,
    solubility: 'Безхлорне комплексне з мікроелементами',
    notes: 'Стартове гранульоване добриво для овочів (B, Cu, Fe, Mn, Mo, Zn).',
  },
  {
    id: 'rosafert-12',
    name: 'ROSAFERT 12-12-17',
    category: 'complex',
    form: 'granular',
    applicationMethod: 'basic',
    manufacturer: 'Rosier',
    composition: { n: 12, p2o5: 12, k2o: 17, cao: 4.3, mgo: 2, s: 8 },
    containsChloride: false,
    solubility: 'Безхлорне гранульоване',
    notes: 'Стартове добриво з кальцієм, магнієм та мікроелементами.',
  },
  {
    id: 'npk-20-20-20',
    name: 'NPK 20-20-20 + ME (водорозчинне)',
    category: 'water_soluble',
    form: 'crystalline',
    applicationMethod: 'fertigation',
    manufacturer: 'Valagro Master / Haifa Poly-Feed',
    composition: { n: 20, p2o5: 20, k2o: 20, cao: 0, mgo: 0.5, s: 1 },
    containsChloride: false,
    solubility: '350 г/л (20°C)',
    notes: 'Універсальне водорозчинне добриво з хелатними мікроелементами; несумісне з кальцієм.',
  },
  {
    id: 'chicken-manure',
    name: 'Курячий послід гранульований (NPK 2-2-1)',
    category: 'complex',
    form: 'granular',
    applicationMethod: 'basic',
    manufacturer: 'Органічне добриво / Біопродукт',
    composition: { n: 2, p2o5: 2, k2o: 1, cao: 2.4, mgo: 0.2, s: 0.3 },
    containsChloride: false,
    solubility: 'Органо-мінеральне гранульоване для основного внесення',
    notes: 'Комплексне органічне добриво під основний обробіток ґрунту; містить кальцій, магній та гумінові сполуки.',
  },
  {
    id: 'lime',
    name: 'Вапно / Крейда меліоративна (CaCO₃)',
    category: 'amendment',
    form: 'powder',
    applicationMethod: 'basic',
    manufacturer: 'Локальні вапнякові карʼєри',
    composition: { n: 0, p2o5: 0, k2o: 0, cao: 60, mgo: 5, s: 0 },
    containsChloride: false,
    solubility: 'Меліорант для розкислення ґрунту',
    notes: 'Застосовується при pH ≤ 6.8; вміст 600 кг CaO та 50 кг MgO / т (Квик 30% → доступно +180 кг CaO і +15 кг MgO / т).',
  },
  {
    id: 'dolomite',
    name: 'Доломітове борошно',
    category: 'amendment',
    form: 'powder',
    applicationMethod: 'basic',
    manufacturer: 'Локальний виробник',
    composition: { n: 0, p2o5: 0, k2o: 0, cao: 30, mgo: 20, s: 0 },
    containsChloride: false,
    solubility: 'Меліорант з високим магнієм',
    notes: 'Застосовується при pH ≤ 6.8 на бідних магнієм ґрунтах; вміст 300 кг CaO та 200 кг MgO / т (Квик 15% CaO / 15% MgO → доступно +45 кг CaO і +30 кг MgO / т).',
  },
  {
    id: 'defecate',
    name: 'Дефекат цукрового виробництва',
    category: 'amendment',
    form: 'powder',
    applicationMethod: 'basic',
    manufacturer: 'Цукрові заводи (Україна)',
    composition: { n: 0.3, p2o5: 0.5, k2o: 0.3, cao: 50, mgo: 10, s: 0.5 },
    containsChloride: false,
    solubility: 'Меліорант для розкислення ґрунту',
    notes: 'Застосовується при pH ≤ 6.8; вміст 500 кг CaO та 100 кг MgO / т (Квик 30% → доступно +150 кг CaO і +30 кг MgO / т).',
  },
];

export const INITIAL_STOCK_ITEMS: FertilizerStockItem[] = [
  {
    id: 'stock-1',
    fertilizerId: 'ammonium-nitrate',
    warehouse: 'Центральний склад',
    quantityKg: 14500,
    minThresholdKg: 3000,
    batchNumber: 'AN-2026-04',
    updatedAt: '2026-11-24T09:30:00.000Z',
    notes: 'Біг-беги по 1000 кг, сухе зберігання.',
  },
  {
    id: 'stock-2',
    fertilizerId: 'urea',
    warehouse: 'Центральний склад',
    quantityKg: 6200,
    minThresholdKg: 2500,
    batchNumber: 'UR-2026-11',
    updatedAt: '2026-11-26T14:15:00.000Z',
    notes: 'Мішки по 50 кг на піддонах.',
  },
  {
    id: 'stock-3',
    fertilizerId: 'calcium-nitrate',
    warehouse: 'Фертигаційний вузол №1',
    quantityKg: 1850,
    minThresholdKg: 2000,
    batchNumber: 'CN-26-Y09',
    updatedAt: '2026-11-28T11:00:00.000Z',
    notes: 'Залишок нижче мінімального порогу — потрібне поповнення.',
  },
  {
    id: 'stock-4',
    fertilizerId: 'potassium-sulfate',
    warehouse: 'Фертигаційний вузол №1',
    quantityKg: 3400,
    minThresholdKg: 1500,
    batchNumber: 'SOP-2026-02',
    updatedAt: '2026-11-20T16:40:00.000Z',
    notes: 'Водорозчинна марка для крапельного зрошення.',
  },
  {
    id: 'stock-5',
    fertilizerId: 'magnesium-sulfate',
    warehouse: 'Фертигаційний вузол №1',
    quantityKg: 2200,
    minThresholdKg: 1000,
    batchNumber: 'MGS-7H2O-88',
    updatedAt: '2026-11-21T10:20:00.000Z',
  },
  {
    id: 'stock-6',
    fertilizerId: 'phosphoric-acid',
    warehouse: 'Фертигаційний вузол №1',
    quantityKg: 750,
    minThresholdKg: 800,
    batchNumber: 'H3PO4-68',
    updatedAt: '2026-11-29T08:10:00.000Z',
    notes: 'Каністри / IBC-куб (потрібне замовлення).',
  },
  {
    id: 'stock-7',
    fertilizerId: 'diammophoska-9',
    warehouse: 'Польовий склад №2',
    quantityKg: 9000,
    minThresholdKg: 4000,
    batchNumber: 'DAF-092525',
    updatedAt: '2026-11-15T13:00:00.000Z',
  },
  {
    id: 'stock-8',
    fertilizerId: 'yaramila-cropcare',
    warehouse: 'Польовий склад №2',
    quantityKg: 4250,
    minThresholdKg: 1500,
    batchNumber: 'YM-CC-1121',
    updatedAt: '2026-11-22T15:10:00.000Z',
  },
];

export const INITIAL_STOCK_MOVEMENTS: StockMovement[] = [
  {
    id: 'mov-1',
    stockId: 'stock-1',
    fertilizerName: 'Аміачна селітра',
    warehouse: 'Центральний склад',
    type: 'in',
    amountKg: 15000,
    date: '2026-11-20T09:00:00.000Z',
    comment: 'Планове постачання від дистрибʼютора',
  },
  {
    id: 'mov-2',
    stockId: 'stock-1',
    fertilizerName: 'Аміачна селітра',
    warehouse: 'Центральний склад',
    type: 'out',
    amountKg: 500,
    date: '2026-11-24T09:30:00.000Z',
    comment: 'Відпуск на теплицю №3',
  },
  {
    id: 'mov-3',
    stockId: 'stock-3',
    fertilizerName: 'Нітрат кальцію (Кальцієва селітра)',
    warehouse: 'Фертигаційний вузол №1',
    type: 'out',
    amountKg: 650,
    date: '2026-11-28T11:00:00.000Z',
    comment: 'Тижневе внесення на томат (ділянка Південь)',
  },
];

export const COMPATIBILITY_MATRIX_FERTILIZER_IDS: string[] = [
  'ammonium-nitrate',
  'urea',
  'ammonium-sulfate',
  'calcium-nitrate',
  'magnesium-nitrate',
  'phosphoric-acid',
  'map-soluble',
  'mkp-soluble',
  'potassium-sulfate',
  'potassium-nitrate',
  'magnesium-sulfate',
  'npk-20-20-20',
];

export const INITIAL_COMPATIBILITY_RULES: CompatibilityRule[] = [
  // Calcium nitrate incompatibilities (phosphates + sulfates)
  {
    id: 'rule-cn-pa',
    fertAId: 'calcium-nitrate',
    fertBId: 'phosphoric-acid',
    status: 'incompatible',
    reason: 'Іони Ca²⁺ реагують з фосфатами H₂PO₄⁻ з утворенням нерозчинного осаду фосфату кальцію — засмічує крапельниці.',
  },
  {
    id: 'rule-cn-map',
    fertAId: 'calcium-nitrate',
    fertBId: 'map-soluble',
    status: 'incompatible',
    reason: 'Утворення нерозчинного осаду CaHPO₄ / Ca₃(PO₄)₂ в маточному баку.',
  },
  {
    id: 'rule-cn-mkp',
    fertAId: 'calcium-nitrate',
    fertBId: 'mkp-soluble',
    status: 'incompatible',
    reason: 'Фосфат + Кальцій утворюють осад фосфату кальцію; розділити на Бак A та Бак B.',
  },
  {
    id: 'rule-cn-npk',
    fertAId: 'calcium-nitrate',
    fertBId: 'npk-20-20-20',
    status: 'incompatible',
    reason: 'Комплексні NPK містять фосфати та сульфати, що дають осад із кальцієм.',
  },
  {
    id: 'rule-cn-ks',
    fertAId: 'calcium-nitrate',
    fertBId: 'potassium-sulfate',
    status: 'incompatible',
    reason: 'Кальцій + Сульфат (SO₄²⁻) утворюють нерозчинний осад гіпсу (CaSO₄).',
  },
  {
    id: 'rule-cn-mgs',
    fertAId: 'calcium-nitrate',
    fertBId: 'magnesium-sulfate',
    status: 'incompatible',
    reason: 'Сульфат магнію + Нітрат кальцію дають осад гіпсу CaSO₄ у маточному розчині.',
  },
  {
    id: 'rule-cn-ams',
    fertAId: 'calcium-nitrate',
    fertBId: 'ammonium-sulfate',
    status: 'incompatible',
    reason: 'Сульфат-іони осідають з кальцієм у вигляді гіпсу CaSO₄.',
  },
  {
    id: 'rule-cn-urea',
    fertAId: 'calcium-nitrate',
    fertBId: 'urea',
    status: 'caution',
    reason: 'Можливе змішування в робочому розчині, але в концентрованих маточниках при тривалому стоянні випадає подвійна сіль.',
  },
  // Phosphoric acid cautions
  {
    id: 'rule-pa-mgs',
    fertAId: 'phosphoric-acid',
    fertBId: 'magnesium-sulfate',
    status: 'caution',
    reason: 'Сумісні в кислому середовищі (pH < 5.5); при нейтральному або лужному pH можливий осад фосфату магнію.',
  },
  {
    id: 'rule-pa-mn',
    fertAId: 'phosphoric-acid',
    fertBId: 'magnesium-nitrate',
    status: 'caution',
    reason: 'Потрібно контролювати pH розчину нижче 5.5, інакше можливе випадіння фосфатів магнію.',
  },
  {
    id: 'rule-map-mn',
    fertAId: 'map-soluble',
    fertBId: 'magnesium-nitrate',
    status: 'caution',
    reason: 'При високих концентраціях у маточному баку може утворюватись магній-амоній-фосфат; перевірте pH ≤ 5.5.',
  },
  {
    id: 'rule-mkp-mn',
    fertAId: 'mkp-soluble',
    fertBId: 'magnesium-nitrate',
    status: 'caution',
    reason: 'У концентрованому маточному розчині змішувати обережно, підтримуючи слабокисле середовище.',
  },
  {
    id: 'rule-ks-an',
    fertAId: 'potassium-sulfate',
    fertBId: 'ammonium-nitrate',
    status: 'caution',
    reason: 'Обмежена розчинність при холодній воді (< 10°C) у концентрованих маточних баках.',
  },
  {
    id: 'rule-ks-kn',
    fertAId: 'potassium-sulfate',
    fertBId: 'potassium-nitrate',
    status: 'caution',
    reason: 'Знижується спільна розчинність калію в холодній воді — розчиняйте послідовно при перемішуванні.',
  },
];

// Real prices are populated either by parsing web resources or by manual user entry.
export const INITIAL_PRICE_ITEMS: FertilizerPriceItem[] = [];

export function loadFromDbStorage<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return parsed as T;
  } catch {
    return fallback;
  }
}

const BUILT_IN_BY_ID = new Map(INITIAL_FERTILIZER_CATALOG.map((item) => [item.id, item]));

export function isChlorideFertilizer(item: FertilizerCatalogItem | undefined | null): boolean {
  if (!item) return false;
  if (typeof item.containsChloride === 'boolean') return item.containsChloride;
  const builtIn = BUILT_IN_BY_ID.get(item.id);
  if (builtIn && typeof builtIn.containsChloride === 'boolean') {
    return builtIn.containsChloride;
  }
  return false;
}

export function loadCatalogFromStorage(): FertilizerCatalogItem[] {
  const stored = loadFromDbStorage<FertilizerCatalogItem[]>(DB_STORAGE_KEYS.CATALOG, INITIAL_FERTILIZER_CATALOG);
  if (!Array.isArray(stored) || stored.length === 0) {
    return INITIAL_FERTILIZER_CATALOG;
  }
  const hydrated = stored.map((item) => {
    if (typeof item.containsChloride === 'boolean') return item;
    const builtIn = BUILT_IN_BY_ID.get(item.id);
    return {
      ...item,
      containsChloride: builtIn?.containsChloride ?? false,
    };
  });
  const existingIds = new Set(hydrated.map((c) => c.id));
  const missingBuiltIns = INITIAL_FERTILIZER_CATALOG.filter((c) => !existingIds.has(c.id));
  return missingBuiltIns.length > 0 ? [...hydrated, ...missingBuiltIns] : hydrated;
}

export function saveToDbStorage<T>(key: string, data: T): void {
  try {
    localStorage.setItem(key, JSON.stringify(data));
  } catch (error) {
    console.error(`Failed to persist database key ${key}:`, error);
  }
}

export function findCompatibilityRule(
  rules: CompatibilityRule[],
  fertAId: string,
  fertBId: string
): CompatibilityRule | undefined {
  return rules.find(
    (r) =>
      (r.fertAId === fertAId && r.fertBId === fertBId) ||
      (r.fertAId === fertBId && r.fertBId === fertAId)
  );
}

export function getCompatibilityStatus(
  rules: CompatibilityRule[],
  fertAId: string,
  fertBId: string
): { status: CompatibilityStatus; reason?: string; rule?: CompatibilityRule } {
  if (fertAId === fertBId) {
    return { status: 'compatible' };
  }
  const rule = findCompatibilityRule(rules, fertAId, fertBId);
  if (!rule) {
    return { status: 'compatible' };
  }
  return { status: rule.status, reason: rule.reason, rule };
}
