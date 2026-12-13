import React from 'react';
import type { Language } from '../i18n';
import type { DatabaseTabId } from './DatabasesHub';

interface AboutProgramViewProps {
    lang: Language;
    culturesCount: number;
    savedReportsCount: number;
    onStartCalculation: () => void;
    onStartTour: () => void;
    onNavigate: (view: 'schedules' | 'analysis' | 'reference') => void;
    onOpenDatabase: (tab: DatabaseTabId) => void;
}

export const AboutProgramView: React.FC<AboutProgramViewProps> = ({
    lang,
    culturesCount,
    savedReportsCount,
    onStartCalculation,
    onStartTour,
    onNavigate,
    onOpenDatabase,
}) => {
    const loc: 'uk' | 'en' | 'es' = lang === 'uk' ? 'uk' : lang === 'es' ? 'es' : 'en';

    const copy = {
        uk: {
            kicker: 'Агрохімічна система планування живлення',
            title: 'Frai — точний розрахунок живлення овочевих культур від аналізу ґрунту до тижневого графіка',
            lead: 'Програма об’єднує агрохімічну діагностику ґрунту, корекцію за ЄКО, підбір стартових добрив та розрахунок фертигації або підживлення без поливу в єдиному робочому просторі.',
            primaryCta: 'Запустити інтерактивний гід',
            secondaryCta: 'Створити розрахунок',
            stats: [
                { value: '3 етапи', label: 'Основне, стартове та фертигація на одній сторінці' },
                { value: String(culturesCount), label: 'Культур у довіднику з коефіцієнтами виносу' },
                { value: '5 елементів', label: 'Баланс N, P₂O₅, K₂O, CaO та MgO у реальному часі' },
                { value: '2 режими', label: 'Зрошення (фертигація) та без поливу (підживлення)' },
            ],
            workflowTitle: 'Як побудовано роботу у Frai',
            workflowSubtitle: 'Повний цикл планування живлення займає три послідовні кроки без зайвих перемикань.',
            steps: [
                {
                    num: '01',
                    title: 'Аналіз ґрунту та паспорт поля',
                    desc: 'Введіть показники pH, ЄКО, N, P₂O₅, K₂O, CaO та MgO або завантажте збережений аналіз поля з бази господарства. Якщо pH ≤ 6.8, система автоматично розраховує потребу в меліоранті.',
                },
                {
                    num: '02',
                    title: 'Культура, врожайність і режим поливу',
                    desc: 'Оберіть режим вирощування («Зрошення» або «Без поливу»), культуру з відсортованого довідника, планову врожайність і площу поля.',
                },
                {
                    num: '03',
                    title: 'Усі 3 етапи живлення на одній сторінці',
                    desc: 'Налаштовуйте основне внесення, стартове добриво та фертигацію або підживлення на одному екрані за допомогою повзунків. Кожна зміна миттєво перераховує баланс діючих речовин і виключає подвійний рахунок.',
                },
                {
                    num: '04',
                    title: 'Аналіз, графіки та готові звіти',
                    desc: 'Отримуйте тижневий план внесення по датах, перевірку сумісності бакових сумішей, звірку зі складськими залишками, розрахунок вартості та експорт у PDF або Excel.',
                },
            ],
            modulesTitle: 'Основні модулі Frai',
            modulesSubtitle: 'Швидкий перехід до будь-якого розділу системи.',
            modules: [
                {
                    title: 'Конструктор системи живлення',
                    meta: '3 кроки · комплексний розрахунок',
                    desc: 'Розрахунок норм основного внесення (½ річної корекції ґрунту за ЄКО), стартового добрива та сезонної фертигації або ручного підживлення.',
                    actionLabel: 'Відкрити конструктор',
                    onClick: onStartCalculation,
                },
                {
                    title: 'Тижневі графіки фертигації',
                    meta: 'Потижневий розподіл · дати внесення',
                    desc: 'Готові тижневі схеми внесення водорозчинних добрив по фазах розвитку культур із можливістю прив’язки до дати посіву чи висадки.',
                    actionLabel: 'Переглянути графіки',
                    onClick: () => onNavigate('schedules'),
                },
                {
                    title: 'Аналіз системи живлення',
                    meta: `Збережених звітів: ${savedReportsCount}`,
                    desc: 'Зведена номенклатура добрив по одному полю або по всьому господарству, покриття зі складу, контроль сумісності та бюджет закупівель.',
                    actionLabel: 'Відкрити аналіз',
                    onClick: () => onNavigate('analysis'),
                },
                {
                    title: 'Бази даних господарства',
                    meta: 'Склад · Сумісність · Ціни · Каталог',
                    desc: 'Окремий облік залишків для кожного господарства, матриця сумісності розчинів, моніторинг ринкових цін та редагування каталогу добрив.',
                    actionLabel: 'Відкрити бази даних',
                    onClick: () => onOpenDatabase('catalog'),
                },
                {
                    title: 'Довідники та методика розрахунку',
                    meta: `${culturesCount} культур · прозорі формули`,
                    desc: 'Відкрита методика розрахунків, коефіцієнти виносу на тонну врожаю, коефіцієнти засвоєння з ґрунту та параметри кожного добрива.',
                    actionLabel: 'Відкрити довідник',
                    onClick: () => onNavigate('reference'),
                },
            ],
            principlesTitle: 'Агрономічні принципи розрахунку',
            principles: [
                {
                    title: 'Узгодженість одиниць виміру',
                    desc: 'Показники ґрунтового аналізу (мг/кг) переводяться у кг/га орного шару 0–30 см (коефіцієнт ×3), а основна корекція за ЄКО бере ½ річної норми, щоб уникнути завищених доз.',
                },
                {
                    title: 'Без подвійного рахунку між етапами',
                    desc: 'Фактично внесені в основне живлення P₂O₅, K₂O, CaO та MgO автоматично враховуються у фертигації через коефіцієнти засвоєння, а супутній азот із нітрату кальцію (15.5%) і калійної селітри (13.5%) віднімається від азотних добрив.',
                },
                {
                    title: 'Робота з кількома господарствами та хмарна синхронізація',
                    desc: 'Кожне господарство має власні аналізи ґрунту, склади й історію розрахунків. При вході через Google дані автоматично синхронізуються між пристроями.',
                },
            ],
            research: {
                kicker: 'Методика розрахунку для всіх типів ґрунтів',
                title: 'Практичний метод оцінки мінералізації азоту з органічної речовини («правило ~22 кг/га на 1% SOM» з адаптацією)',
                baseFormulaLabel: 'Базова лінійна оцінка до порогу',
                baseFormula: 'N_min_raw = SOM_pct × 22',
                adjFormulaLabel: 'Скоригована формула зі стелею та коефіцієнтами',
                adjFormula: 'N_min_adj = min(SOM_pct × 22, N_cap) × K_soil × K_irr × K_pH',
                intro: 'Базовий інженерний орієнтир у прикладній агрономії: кожен 1% органічної речовини (SOM) у верхньому шарі ґрунту (~15–20 см) орієнтовно вивільняє близько 22 кг N/га за теплий сезон (метрична адаптація класичного «правила 20 lb/acre на 1% OM»). Для ґрунтів із високим вмістом органіки (осушені болота, торфово-піщані ґрунти) лінійну оцінку обмежують «стелею» N_cap і множать на коефіцієнти типу ґрунту, зволоження та кислотності.',
                paramsTitle: 'Розшифровка параметрів і коефіцієнтів',
                params: [
                    {
                        symbol: '22 кг N/га',
                        name: 'Базове вивільнення на 1% SOM',
                        desc: 'Орієнтовний коефіцієнт вивільнення азоту на 1% органічної речовини за теплий сезон (у літературі для ярих культур типовий діапазон ~20–22.4 кг/га).',
                    },
                    {
                        symbol: 'N_cap = 100',
                        name: 'Верхній ліміт («стеля») кредиту',
                        desc: 'Обмеження базового розрахунку на рівні 100 кг N/га (робочий діапазон 90–110 кг N/га), щоб уникати завищення при високому SOM.',
                    },
                    {
                        symbol: 'K_soil',
                        name: 'Коефіцієнт типу ґрунту',
                        desc: 'Осушені болота / торфово-піщані — 0.85 (0.80–0.90); чорноземи, суглинки та піщані — 0.65–0.75; важкі глини — 0.55 (0.50–0.60).',
                    },
                    {
                        symbol: 'K_irr',
                        name: 'Коефіцієнт зрошення та зволоження',
                        desc: 'Крапельний полив — 0.55 (0.50–0.65); дощування — 0.85 (0.80–0.90); стабільне підґрунтове зволоження — 0.98 (0.95–1.00); богара / без поливу — 0.42 (0.35–0.50).',
                    },
                    {
                        symbol: 'K_pH',
                        name: 'Коефіцієнт кислотності ґрунту (pH)',
                        desc: 'pH 6.0–7.2 → 1.00; pH 5.5–5.9 → 0.88 (0.85–0.92); pH 5.0–5.4 → 0.75 (0.70–0.80); pH < 5.0 → 0.58 (0.50–0.65).',
                    },
                ],
                exampleTitle: 'Контрольний приклад розрахунку',
                exampleInput: 'SOM = 6.8% · Осушені болота (K_soil = 0.85) · Крапельний полив (K_irr = 0.55) · pH 6.0–7.2 (K_pH = 1.00) · N_cap = 100',
                exampleCalc: 'N_min_raw = 6.8 × 22 = 149.6 кг/га → обмеження стелею N_cap = 100.0 → N_min_adj = 100.0 × 0.85 × 0.55 × 1.00 = 46.75 кг N/га',
                cautionsTitle: 'Практичні застереження при використанні',
                cautions: [
                    'Оцінка є сезонною (а не помісячною): ранньою весною у холодному ґрунті мінералізація мінімальна, тому стартовий азот для овочевих культур обов’язково закладається окремо.',
                    'Формула не враховує свіже надходження азоту із сидератів, гною або значної маси рослинних решток — цей внесок слід додавати окремо.',
                    'Якщо є лабораторний аналіз стартового мінерального азоту (N-NO₃ + N-NH₄), він враховується окремо як доступний стартовий запас ґрунту.',
                ],
            },
        },
        en: {
            kicker: 'Agronomic Crop Nutrition Platform',
            title: 'Frai — Precision Vegetable Nutrition Planning from Soil Analysis to Weekly Schedule',
            lead: 'Frai brings soil chemistry diagnostics, CEC soil correction, starter fertilizer dosing, and irrigated fertigation or non-irrigated topdressing together in a single workspace.',
            primaryCta: 'Launch Interactive Guide',
            secondaryCta: 'New Calculation',
            stats: [
                { value: '3 stages', label: 'Basic, starter, and fertigation on one page' },
                { value: String(culturesCount), label: 'Crops in reference with removal coefficients' },
                { value: '5 nutrients', label: 'Real-time N, P₂O₅, K₂O, CaO, and MgO balance' },
                { value: '2 modes', label: 'Irrigated fertigation and non-irrigated topdressing' },
            ],
            workflowTitle: 'How Frai Works',
            workflowSubtitle: 'Complete a full crop fertilization plan in three direct steps.',
            steps: [
                {
                    num: '01',
                    title: 'Soil Analysis & Field Profile',
                    desc: 'Enter pH, CEC, N, P₂O₅, K₂O, CaO, and MgO values or pick a saved field soil profile. When pH ≤ 6.8, lime or amendment requirement is calculated automatically.',
                },
                {
                    num: '02',
                    title: 'Crop, Target Yield & Irrigation Mode',
                    desc: 'Choose Irrigated or Non-irrigated mode, select a crop from the sorted reference, and specify target yield and field area.',
                },
                {
                    num: '03',
                    title: 'All 3 Stages on a Single Page',
                    desc: 'Configure basic application, starter fertilizer, and fertigation or manual topdressing on one scrollable screen with rate sliders and live nutrient balance.',
                },
                {
                    num: '04',
                    title: 'Analysis, Schedules & Procurement',
                    desc: 'Review weekly schedules by calendar date, tank-mix compatibility checks, warehouse stock coverage, cost breakdown, and PDF/XLSX exports.',
                },
            ],
            modulesTitle: 'Core Frai Modules',
            modulesSubtitle: 'Jump directly to any tool in the workspace.',
            modules: [
                {
                    title: 'Nutrition System Builder',
                    meta: '3 steps · full comprehensive mode',
                    desc: 'Calculates basic soil correction (½ annual CEC share), starter dosing, and seasonal fertigation or manual topdressing.',
                    actionLabel: 'Open Builder',
                    onClick: onStartCalculation,
                },
                {
                    title: 'Weekly Fertigation Schedules',
                    meta: 'Weekly distribution · calendar dates',
                    desc: 'Phase-by-phase water-soluble fertilizer dosing plans aligned with sowing or transplanting dates.',
                    actionLabel: 'View Schedules',
                    onClick: () => onNavigate('schedules'),
                },
                {
                    title: 'Nutrition System Analysis',
                    meta: `Saved reports: ${savedReportsCount}`,
                    desc: 'Consolidated fertilizer procurement across single fields or entire farms, stock matching, compatibility audit, and cost estimates.',
                    actionLabel: 'Open Analysis',
                    onClick: () => onNavigate('analysis'),
                },
                {
                    title: 'Farm Databases',
                    meta: 'Stock · Compatibility · Prices · Catalog',
                    desc: 'Per-farm inventory tracking, tank-mix compatibility matrix, supplier price monitoring, and customizable fertilizer catalog.',
                    actionLabel: 'Open Databases',
                    onClick: () => onOpenDatabase('catalog'),
                },
                {
                    title: 'Reference Guides & Methodology',
                    meta: `${culturesCount} crops · transparent formulas`,
                    desc: 'Full calculation formulas, crop nutrient removal factors, soil utilization coefficients, and active ingredient specs.',
                    actionLabel: 'Open Reference',
                    onClick: () => onNavigate('reference'),
                },
            ],
            principlesTitle: 'Agronomic Calculation Principles',
            principles: [
                {
                    title: 'Consistent Agronomic Units',
                    desc: 'Soil test values (mg/kg) convert to kg/ha across the 0–30 cm topsoil layer (×3), and CEC correction uses a ½ annual share to keep basic rates balanced.',
                },
                {
                    title: 'Zero Double-Counting Across Stages',
                    desc: 'Applied basic P₂O₅, K₂O, CaO, and MgO credit crop availability via soil utilization factors, while companion nitrogen from calcium nitrate (15.5%) and potassium nitrate (13.5%) is deducted automatically.',
                },
                {
                    title: 'Multi-Farm Profiles & Cloud Sync',
                    desc: 'Each farm profile maintains isolated soil analyses, stock inventories, and calculation history with optional Google cloud sync.',
                },
            ],
            research: {
                kicker: 'Methodology Across All Soil Types',
                title: 'Practical Soil Organic Matter Nitrogen Mineralization Method (“~22 kg/ha per 1% SOM Rule” with Adaptation)',
                baseFormulaLabel: 'Base linear estimate (before cap)',
                baseFormula: 'N_min_raw = SOM_pct × 22',
                adjFormulaLabel: 'Adjusted formula with cap & field coefficients',
                adjFormula: 'N_min_adj = min(SOM_pct × 22, N_cap) × K_soil × K_irr × K_pH',
                intro: 'A widely used applied-agronomy benchmark: each 1% of soil organic matter (SOM) in the upper ~15–20 cm layer releases roughly 22 kg N/ha over the warm season (metric adaptation of the classic “20 lb/acre per 1% OM” rule). For high-organic soils (drained peatlands, sandy-peat), the linear estimate is capped at N_cap and scaled by soil type, moisture/irrigation, and pH coefficients.',
                paramsTitle: 'Parameters & Adjustment Coefficients',
                params: [
                    {
                        symbol: '22 kg N/ha',
                        name: 'Base release per 1% SOM',
                        desc: 'Approximate seasonal nitrogen release per 1% soil organic matter (typical literature range for spring crops is ~20–22.4 kg/ha).',
                    },
                    {
                        symbol: 'N_cap = 100',
                        name: 'Upper mineralization cap',
                        desc: 'Caps the linear base credit at 100 kg N/ha (typical working range 90–110 kg N/ha) to prevent overestimation on high-SOM soils.',
                    },
                    {
                        symbol: 'K_soil',
                        name: 'Soil type coefficient',
                        desc: 'Drained peat / sandy-peat: 0.85 (0.80–0.90); chernozems, loams & sandy soils: 0.65–0.75; heavy clays: 0.55 (0.50–0.60).',
                    },
                    {
                        symbol: 'K_irr',
                        name: 'Irrigation & moisture coefficient',
                        desc: 'Drip irrigation: 0.55 (0.50–0.65); sprinkler: 0.85 (0.80–0.90); stable subsurface moisture: 0.98 (0.95–1.00); rainfed: 0.42 (0.35–0.50).',
                    },
                    {
                        symbol: 'K_pH',
                        name: 'Soil acidity (pH) coefficient',
                        desc: 'pH 6.0–7.2 → 1.00; pH 5.5–5.9 → 0.88 (0.85–0.92); pH 5.0–5.4 → 0.75 (0.70–0.80); pH < 5.0 → 0.58 (0.50–0.65).',
                    },
                ],
                exampleTitle: 'Reference Worked Example',
                exampleInput: 'SOM = 6.8% · Drained peat (K_soil = 0.85) · Drip irrigation (K_irr = 0.55) · pH 6.0–7.2 (K_pH = 1.00) · N_cap = 100',
                exampleCalc: 'N_min_raw = 6.8 × 22 = 149.6 kg/ha → capped to N_cap = 100.0 → N_min_adj = 100.0 × 0.85 × 0.55 × 1.00 = 46.75 kg N/ha',
                cautionsTitle: 'Practical Field Cautions',
                cautions: [
                    'This is a seasonal total estimate (not monthly): cold early-spring soils release minimal N, so starter nitrogen for vegetable crops must still be planned separately.',
                    'Fresh nitrogen contributions from green manures, animal manure, or heavy crop residues are not included and should be credited separately.',
                    'When a lab test for starting mineral nitrogen (N-NO₃ + N-NH₄) is available, treat it separately as the available initial soil reserve.',
                ],
            },
        },
        es: {
            kicker: 'Plataforma Agronómica de Nutrición Vegetal',
            title: 'Frai — Planificación Precisa de Fertilización desde el Análisis de Suelo hasta el Calendario Semanal',
            lead: 'Frai integra diagnóstico de suelo, corrección por CIC, abonado de arranque y fertirrigación o cobertera sin riego en un único espacio de trabajo.',
            primaryCta: 'Iniciar Guía Interactiva',
            secondaryCta: 'Nuevo Cálculo',
            stats: [
                { value: '3 etapas', label: 'Fondo, arranque y fertirrigación en una página' },
                { value: String(culturesCount), label: 'Cultivos con coeficientes de extracción' },
                { value: '5 elementos', label: 'Balance en vivo de N, P₂O₅, K₂O, CaO y MgO' },
                { value: '2 modos', label: 'Con riego (fertirrigación) y sin riego (cobertera)' },
            ],
            workflowTitle: 'Cómo funciona Frai',
            workflowSubtitle: 'Completa el plan integral de nutrición en tres pasos directos.',
            steps: [
                {
                    num: '01',
                    title: 'Análisis de Suelo y Perfil de Parcela',
                    desc: 'Introduce pH, CIC, N, P₂O₅, K₂O, CaO y MgO o carga un análisis guardado de tu explotación. Si pH ≤ 6.8, la enmienda se calcula automáticamente.',
                },
                {
                    num: '02',
                    title: 'Cultivo, Rendimiento y Régimen de Riego',
                    desc: 'Elige Con riego o Sin riego, selecciona el cultivo ordenado alfabéticamente y define rendimiento objetivo y superficie.',
                },
                {
                    num: '03',
                    title: 'Las 3 Etapas en Una Sola Página',
                    desc: 'Ajusta fondo, arranque y fertirrigación o cobertera manual con deslizadores y balance en vivo sin doble conteo.',
                },
                {
                    num: '04',
                    title: 'Análisis, Calendarios y Exportación',
                    desc: 'Consulta el reparto semanal por fechas, compatibilidad de mezclas, cobertura de almacén, presupuesto y exportación a PDF/Excel.',
                },
            ],
            modulesTitle: 'Módulos Principales de Frai',
            modulesSubtitle: 'Acceso directo a cada herramienta del sistema.',
            modules: [
                {
                    title: 'Constructor de Nutrición',
                    meta: '3 pasos · cálculo integral',
                    desc: 'Calcula corrección de fondo (½ cuota anual por CIC), arranque y fertirrigación o cobertera manual.',
                    actionLabel: 'Abrir Constructor',
                    onClick: onStartCalculation,
                },
                {
                    title: 'Calendarios Semanales',
                    meta: 'Distribución semanal · fechas',
                    desc: 'Programas semanales de fertirrigación ajustados a la fecha de siembra o trasplante.',
                    actionLabel: 'Ver Calendarios',
                    onClick: () => onNavigate('schedules'),
                },
                {
                    title: 'Análisis del Sistema',
                    meta: `Informes guardados: ${savedReportsCount}`,
                    desc: 'Nomenclatura consolidada, cobertura de stock, auditoría de compatibilidad y presupuesto.',
                    actionLabel: 'Abrir Análisis',
                    onClick: () => onNavigate('analysis'),
                },
                {
                    title: 'Bases de Datos',
                    meta: 'Stock · Compatibilidad · Precios · Catálogo',
                    desc: 'Inventario por finca, matriz de compatibilidad, precios de proveedores y catálogo editable.',
                    actionLabel: 'Abrir Bases de Datos',
                    onClick: () => onOpenDatabase('catalog'),
                },
                {
                    title: 'Guías y Metodología',
                    meta: `${culturesCount} cultivos · fórmulas abiertas`,
                    desc: 'Fórmulas transparentes, coeficientes de extracción y aprovechamiento del suelo.',
                    actionLabel: 'Abrir Guías',
                    onClick: () => onNavigate('reference'),
                },
            ],
            principlesTitle: 'Principios Agronómicos',
            principles: [
                {
                    title: 'Unidades Agronómicas Coherentes',
                    desc: 'Los resultados del suelo (mg/kg) se convierten a kg/ha en la capa 0–30 cm (×3), aplicando ½ corrección anual por CIC.',
                },
                {
                    title: 'Sin Doble Conteo Entre Etapas',
                    desc: 'El fondo aplicado en P₂O₅, K₂O, CaO y MgO se acredita según el aprovechamiento del suelo y el N acompañante se descuenta automáticamente.',
                },
                {
                    title: 'Multi-Explotación y Sincronización en la Nube',
                    desc: 'Cada finca mantiene sus análisis, inventarios e historial con sincronización opcional mediante Google.',
                },
            ],
            research: {
                kicker: 'Metodología para Todos los Tipos de Suelo',
                title: 'Método Práctico de Mineralización de Nitrógeno desde la Materia Orgánica («Regla de ~22 kg/ha por 1% SOM» con Adaptación)',
                baseFormulaLabel: 'Estimación lineal base (antes del tope)',
                baseFormula: 'N_min_raw = SOM_pct × 22',
                adjFormulaLabel: 'Fórmula ajustada con tope y coeficientes',
                adjFormula: 'N_min_adj = min(SOM_pct × 22, N_cap) × K_soil × K_irr × K_pH',
                intro: 'Referencia práctica en agronomía aplicada: cada 1% de materia orgánica del suelo (SOM) en la capa superior (~15–20 cm) libera aproximadamente 22 kg N/ha durante la temporada cálida (adaptación métrica de la regla «20 lb/acre por 1% OM»). En suelos ricos en materia orgánica (turberas drenadas, suelos turbo-arenosos), el valor lineal se limita con un tope N_cap y se ajusta por tipo de suelo, riego y pH.',
                paramsTitle: 'Parámetros y Coeficientes de Ajuste',
                params: [
                    {
                        symbol: '22 kg N/ha',
                        name: 'Liberación base por 1% SOM',
                        desc: 'Coeficiente orientativo de liberación de nitrógeno por cada 1% de SOM en temporada cálida (rango habitual ~20–22.4 kg/ha).',
                    },
                    {
                        symbol: 'N_cap = 100',
                        name: 'Tope superior de crédito',
                        desc: 'Limita el cálculo base a 100 kg N/ha (rango habitual 90–110 kg N/ha) para evitar sobreestimar suelos con SOM elevado.',
                    },
                    {
                        symbol: 'K_soil',
                        name: 'Coeficiente por tipo de suelo',
                        desc: 'Turberas drenadas / turbo-arenosos: 0.85 (0.80–0.90); francos y arenosos: 0.65–0.75; arcillas pesadas: 0.55 (0.50–0.60).',
                    },
                    {
                        symbol: 'K_irr',
                        name: 'Coeficiente de riego y humedad',
                        desc: 'Goteo: 0.55 (0.50–0.65); aspersión: 0.85 (0.80–0.90); humedad subsuperficial estable: 0.98 (0.95–1.00); secano: 0.42 (0.35–0.50).',
                    },
                    {
                        symbol: 'K_pH',
                        name: 'Coeficiente de acidez del suelo (pH)',
                        desc: 'pH 6.0–7.2 → 1.00; pH 5.5–5.9 → 0.88 (0.85–0.92); pH 5.0–5.4 → 0.75 (0.70–0.80); pH < 5.0 → 0.58 (0.50–0.65).',
                    },
                ],
                exampleTitle: 'Ejemplo de Control',
                exampleInput: 'SOM = 6.8% · Turbera drenada (K_soil = 0.85) · Riego por goteo (K_irr = 0.55) · pH 6.0–7.2 (K_pH = 1.00) · N_cap = 100',
                exampleCalc: 'N_min_raw = 6.8 × 22 = 149.6 kg/ha → tope N_cap = 100.0 → N_min_adj = 100.0 × 0.85 × 0.55 × 1.00 = 46.75 kg N/ha',
                cautionsTitle: 'Precauciones Prácticas',
                cautions: [
                    'Es una estimación estacional total (no mensual): en primavera temprana con suelo frío la mineralización es mínima, por lo que el N de arranque en hortalizas debe planificarse aparte.',
                    'No incluye aportes frescos de abonos verdes, estiércol o restos abundantes de cosecha; estos deben sumarse por separado.',
                    'Si se dispone de análisis de laboratorio de N mineral inicial (N-NO₃ + N-NH₄), debe considerarse aparte como reserva inicial disponible.',
                ],
            },
        },
    }[loc];

    return (
        <main className="space-y-8">
            {/* Hero Intro Surface */}
            <section className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-6 sm:p-8 lg:p-10">
                <div className="max-w-3xl space-y-4">
                    <p className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 tracking-tight">
                        {copy.kicker}
                    </p>
                    <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 dark:text-slate-100 tracking-tight leading-tight text-balance">
                        {copy.title}
                    </h1>
                    <p className="text-sm sm:text-base text-slate-600 dark:text-slate-300 leading-relaxed max-w-2xl">
                        {copy.lead}
                    </p>
                    <div className="pt-2 flex flex-wrap items-center gap-3">
                        <button
                            type="button"
                            onClick={onStartTour}
                            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:ring-offset-2"
                        >
                            <svg
                                xmlns="http://www.w3.org/2000/svg"
                                className="h-4 w-4"
                                fill="none"
                                viewBox="0 0 24 24"
                                stroke="currentColor"
                                strokeWidth={2.2}
                            >
                                <path
                                    strokeLinecap="round"
                                    strokeLinejoin="round"
                                    d="M14.752 11.168l-3.197-2.132A1 1 0 0010 9.87v4.263a1 1 0 001.555.832l3.197-2.132a1 1 0 000-1.664z"
                                />
                                <path
                                    strokeLinecap="round"
                                    strokeLinejoin="round"
                                    d="M21 12a9 9 0 11-18 0 9 9 0 0118 0z"
                                />
                            </svg>
                            <span>{copy.primaryCta}</span>
                        </button>
                        <button
                            type="button"
                            onClick={onStartCalculation}
                            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800/70 text-slate-800 dark:text-slate-100 border border-slate-300 dark:border-slate-700 text-sm font-semibold transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:ring-offset-2"
                        >
                            <span>{copy.secondaryCta}</span>
                            <span aria-hidden="true">→</span>
                        </button>
                    </div>
                </div>

                {/* 4-Column Real System Metrics Strip */}
                <div className="mt-8 pt-6 border-t border-slate-200 dark:border-slate-800 grid grid-cols-2 lg:grid-cols-4 gap-6">
                    {copy.stats.map((stat) => (
                        <div key={stat.label} className="space-y-1">
                            <div className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                                {stat.value}
                            </div>
                            <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                                {stat.label}
                            </p>
                        </div>
                    ))}
                </div>
            </section>

            {/* Editorial Workflow Section */}
            <section className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-6 sm:p-8">
                <div className="max-w-2xl mb-6">
                    <h2 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-slate-100 tracking-tight">
                        {copy.workflowTitle}
                    </h2>
                    <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">{copy.workflowSubtitle}</p>
                </div>

                <div className="divide-y divide-slate-200 dark:divide-slate-800">
                    {copy.steps.map((step) => (
                        <div
                            key={step.num}
                            className="py-5 first:pt-2 last:pb-0 grid grid-cols-1 md:grid-cols-12 gap-2 md:gap-6 items-baseline"
                        >
                            <div className="md:col-span-4 flex items-baseline gap-3">
                                <span className="font-mono text-sm font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
                                    {step.num}.
                                </span>
                                <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100">
                                    {step.title}
                                </h3>
                            </div>
                            <p className="md:col-span-8 text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                                {step.desc}
                            </p>
                        </div>
                    ))}
                </div>
            </section>

            {/* Modules Direct Access Grid */}
            <section className="space-y-4">
                <div>
                    <h2 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-slate-100 tracking-tight">
                        {copy.modulesTitle}
                    </h2>
                    <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">{copy.modulesSubtitle}</p>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                    {copy.modules.map((mod) => (
                        <div
                            key={mod.title}
                            className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-6 flex flex-col justify-between gap-5"
                        >
                            <div className="space-y-2">
                                <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">{mod.meta}</p>
                                <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">{mod.title}</h3>
                                <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">{mod.desc}</p>
                            </div>
                            <div>
                                <button
                                    type="button"
                                    onClick={mod.onClick}
                                    className="inline-flex items-center gap-1.5 text-sm font-semibold text-emerald-700 dark:text-emerald-400 hover:text-emerald-800 dark:hover:text-emerald-300 transition-colors whitespace-nowrap"
                                >
                                    <span>{mod.actionLabel}</span>
                                    <span aria-hidden="true">→</span>
                                </button>
                            </div>
                        </div>
                    ))}
                </div>
            </section>

            {/* Agronomic Principles */}
            <section className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-6 sm:p-8">
                <h2 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-slate-100 tracking-tight mb-5">
                    {copy.principlesTitle}
                </h2>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                    {copy.principles.map((item) => (
                        <div key={item.title} className="space-y-1.5">
                            <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">{item.title}</h3>
                            <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">{item.desc}</p>
                        </div>
                    ))}
                </div>
            </section>

            {/* Practical SOM Nitrogen Mineralization Methodology */}
            <section className="bg-white dark:bg-slate-900 rounded-2xl border border-emerald-200/90 dark:border-emerald-800/70 p-6 sm:p-8 space-y-6">
                <div className="space-y-3">
                    <p className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 tracking-tight">
                        {copy.research.kicker}
                    </p>
                    <h2 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-slate-100 tracking-tight">
                        {copy.research.title}
                    </h2>
                    <p className="text-sm text-slate-700 dark:text-slate-200 leading-relaxed max-w-4xl">
                        {copy.research.intro}
                    </p>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
                        <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800 px-4 py-3 space-y-1">
                            <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                                {copy.research.baseFormulaLabel}
                            </p>
                            <div className="font-mono text-xs sm:text-sm font-semibold text-slate-900 dark:text-slate-100">
                                {copy.research.baseFormula}
                            </div>
                        </div>
                        <div className="rounded-xl bg-emerald-50/80 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/70 px-4 py-3 space-y-1">
                            <p className="text-[11px] font-bold uppercase tracking-wide text-emerald-800 dark:text-emerald-300">
                                {copy.research.adjFormulaLabel}
                            </p>
                            <div className="font-mono text-xs sm:text-sm font-semibold text-emerald-950 dark:text-emerald-200">
                                {copy.research.adjFormula}
                            </div>
                        </div>
                    </div>
                </div>

                {/* Parameters Grid */}
                <div className="pt-4 border-t border-slate-200/80 dark:border-slate-800 space-y-3">
                    <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                        {copy.research.paramsTitle}
                    </h3>
                    <dl className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 text-sm">
                        {copy.research.params.map((param) => (
                            <div
                                key={param.symbol}
                                className="rounded-xl border border-slate-200/90 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/45 p-3.5 space-y-1"
                            >
                                <dt className="flex items-baseline gap-2">
                                    <span className="font-mono text-xs font-bold text-emerald-800 dark:text-emerald-300">
                                        {param.symbol}
                                    </span>
                                    <span className="text-xs font-bold text-slate-800 dark:text-slate-100">
                                        {param.name}
                                    </span>
                                </dt>
                                <dd className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                                    {param.desc}
                                </dd>
                            </div>
                        ))}
                    </dl>
                </div>

                {/* Worked Example */}
                <div className="rounded-xl border border-emerald-200/80 dark:border-emerald-800/70 bg-emerald-50/50 dark:bg-emerald-950/40 p-4 space-y-1.5">
                    <p className="text-xs font-bold uppercase tracking-wide text-emerald-800 dark:text-emerald-300">
                        {copy.research.exampleTitle}
                    </p>
                    <p className="text-xs text-slate-700 dark:text-slate-200">{copy.research.exampleInput}</p>
                    <p className="font-mono text-xs sm:text-sm font-semibold text-emerald-950 dark:text-emerald-200 tabular-nums">
                        {copy.research.exampleCalc}
                    </p>
                </div>

                {/* Practical Cautions */}
                <div className="pt-4 border-t border-slate-200/80 dark:border-slate-800 space-y-2.5">
                    <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                        {copy.research.cautionsTitle}
                    </h3>
                    <ul className="space-y-2 text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                        {copy.research.cautions.map((caution, idx) => (
                            <li key={idx} className="flex items-start gap-2.5">
                                <span className="font-mono text-xs font-bold text-amber-700 dark:text-amber-400 mt-0.5 tabular-nums">
                                    0{idx + 1}.
                                </span>
                                <span>{caution}</span>
                            </li>
                        ))}
                    </ul>
                </div>
            </section>

            {/* Author & Contacts */}
            <section className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-6 sm:p-8">
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-6">
                    <div className="space-y-2 max-w-2xl">
                        <p className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 tracking-tight">
                            {loc === 'uk'
                                ? 'Автор програми та контакти'
                                : loc === 'es'
                                  ? 'Autor del programa y contacto'
                                  : 'Program Author & Contact'}
                        </p>
                        <h2 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-slate-100 tracking-tight">
                            Лашин Олександр Володимирович
                        </h2>
                        <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                            {loc === 'uk'
                                ? 'Автор та розробник агрохімічної системи планування живлення Frai. З питань співпраці, агрономічної методології та пропозицій щодо вдосконалення звертайтеся на електронну пошту.'
                                : loc === 'es'
                                  ? 'Autor y desarrollador del sistema de planificación de nutrición agrícola Frai. Para consultas, metodología agronómica o sugerencias, contácteme por correo electrónico.'
                                  : 'Author and developer of the Frai agrochemical nutrition planning system. For inquiries, agronomic methodology questions, or feedback, please get in touch via email.'}
                        </p>
                    </div>

                    <div className="flex flex-col sm:flex-row md:flex-col items-stretch sm:items-center md:items-end gap-3 shrink-0">
                        <a
                            href="mailto:lashyn.aleksandr@gmail.com"
                            className="inline-flex items-center justify-center gap-2.5 px-4 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 border border-slate-200 dark:border-slate-700 hover:border-emerald-300 dark:hover:border-emerald-700 text-sm font-semibold text-slate-800 dark:text-slate-100 hover:text-emerald-800 dark:hover:text-emerald-300 transition-colors whitespace-nowrap"
                        >
                            <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4 text-emerald-700 dark:text-emerald-400 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                <path strokeLinecap="round" strokeLinejoin="round" d="M3 8l7.89 5.26a2 2 0 002.22 0L21 8M5 19h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" />
                            </svg>
                            <span>lashyn.aleksandr@gmail.com</span>
                        </a>
                        <a
                            href="https://pesticides2.vercel.app/"
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center justify-center gap-2 text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:text-emerald-800 dark:hover:text-emerald-300 transition-colors whitespace-nowrap px-1"
                        >
                            <span>
                                {loc === 'uk'
                                    ? 'Інший застосунок: Система захисту овочевих культур'
                                    : loc === 'es'
                                      ? 'Otra app: Sistema de protección de cultivos hortícolas'
                                      : 'Companion app: Vegetable Crop Protection System'}
                            </span>
                            <span aria-hidden="true">↗</span>
                        </a>
                    </div>
                </div>
            </section>
        </main>
    );
};
