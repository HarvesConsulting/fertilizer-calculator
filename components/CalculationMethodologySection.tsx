import React from 'react';

interface CalculationMethodologySectionProps {
    loc: 'uk' | 'en' | 'es';
    onOpenReference: () => void;
}

export const CalculationMethodologySection: React.FC<CalculationMethodologySectionProps> = ({
    loc,
    onOpenReference,
}) => {
    const isUk = loc === 'uk';
    const isEs = loc === 'es';

    const t = <T,>(uk: T, en: T, es: T): T => (isUk ? uk : isEs ? es : en);

    const tocItems = [
        { id: 'meth-01', num: '01', label: t('Одиниці та засвоєння з ґрунту', 'Units & Soil Utilization', 'Unidades y aprovechamiento') },
        { id: 'meth-02', num: '02', label: t('Меліоранти (pH)', 'Amendments (pH)', 'Enmiendas (pH)') },
        { id: 'meth-03', num: '03', label: t('Основне внесення (ЄКО)', 'Basic Application (CEC)', 'Abonado de fondo (CIC)') },
        { id: 'meth-04', num: '04', label: t('Мінералізація азоту (SOM)', 'SOM Nitrogen Mineralization', 'Mineralización de N (SOM)') },
        { id: 'meth-05', num: '05', label: t('Баланс культури та кредит основного', 'Crop Balance & Basic Credit', 'Balance y crédito de fondo') },
        { id: 'meth-06', num: '06', label: t('Стартове добриво', 'Starter Fertilizer', 'Abonado de arranque') },
        { id: 'meth-07', num: '07', label: t('Фертигація / Підживлення', 'Fertigation / Topdressing', 'Fertirrigación / Cobertera') },
        { id: 'meth-08', num: '08', label: t('Автопідбір, баки A/B та площа', 'Auto-Optimizer, Tanks A/B & Area', 'Optimizador, tanques y área') },
    ];

    const soilUtilRows = [
        {
            el: 'N',
            coeff: '1.00 (100%)',
            note: t(
                'Доступний стартовий мінеральний азот ґрунту (N-NO₃ + N-NH₄)',
                'Available starting mineral soil nitrogen (N-NO₃ + N-NH₄)',
                'Nitrógeno mineral inicial disponible del suelo (N-NO₃ + N-NH₄)'
            ),
        },
        {
            el: 'P₂O₅',
            coeff: '0.15 (15%)',
            note: t(
                'Рухомий фосфор орного шару (низька рухомість у ґрунті)',
                'Available topsoil phosphorus (low soil mobility)',
                'Fósforo asimilable de la capa arable (baja movilidad)'
            ),
        },
        {
            el: 'K₂O',
            coeff: '0.30 (30%)',
            note: t(
                'Обмінний калій ґрунту, доступний за вегетацію',
                'Exchangeable soil potassium available during the season',
                'Potasio intercambiable disponible durante el ciclo'
            ),
        },
        {
            el: 'CaO',
            coeff: '0.02 (2%)',
            note: t(
                'Обмінний кальцій (високі валові запаси, але обмежена швидкість надходження)',
                'Exchangeable calcium (high reserves, slow uptake dynamics)',
                'Calcio intercambiable (altas reservas, absorción gradual)'
            ),
        },
        {
            el: 'MgO',
            coeff: '0.10 (10%)',
            note: t(
                'Обмінний магній орного шару ґрунту',
                'Exchangeable magnesium in the topsoil layer',
                'Magnesio intercambiable en la capa arable'
            ),
        },
    ];

    const amendmentRows = [
        {
            name: t('Дефекат', 'Defecate (Sugar beet lime)', 'Defecado'),
            totalCa: '500 кг/т',
            utilCa: '30%',
            availCa: '150 кг/т',
            totalMg: '100 кг/т',
            utilMg: '30%',
            availMg: '30 кг/т',
        },
        {
            name: t('Вапно / крейда', 'Lime / Chalk', 'Cal / Creta'),
            totalCa: '600 кг/т',
            utilCa: '30%',
            availCa: '180 кг/т',
            totalMg: '50 кг/т',
            utilMg: '30%',
            availMg: '15 кг/т',
        },
        {
            name: t('Доломітове борошно', 'Dolomite flour', 'Harina de dolomita'),
            totalCa: '300 кг/т',
            utilCa: '15%',
            availCa: '45 кг/т',
            totalMg: '200 кг/т',
            utilMg: '15%',
            availMg: '30 кг/т',
        },
    ];

    const phosphorusScaleRows = [
        { range: '> 30 мг/кг', level: t('Високий / оптимальний', 'High / optimal', 'Alto / óptimo'), norm: '0 кг/га' },
        { range: '20.1 – 30 мг/кг', level: t('Середній', 'Medium', 'Medio'), norm: '100 кг/га' },
        { range: '10.1 – 20 мг/кг', level: t('Нижче середнього', 'Below medium', 'Bajo-medio'), norm: '150 кг/га' },
        { range: '5 – 10 мг/кг', level: t('Низький', 'Low', 'Bajo'), norm: '200 кг/га' },
        { range: '< 5 мг/кг', level: t('Дуже низький', 'Very low', 'Muy bajo'), norm: '250 кг/га' },
    ];

    const somParams = [
        {
            symbol: '22 кг N/га',
            name: t('Базове вивільнення на 1% SOM', 'Base release per 1% SOM', 'Liberación base por 1% SOM'),
            desc: t(
                'Орієнтовний коефіцієнт вивільнення азоту на 1% органічної речовини у шарі 0–20 см за теплий сезон (метрична адаптація правила «20 lb/acre на 1% OM», типовий діапазон ~20–22.4 кг/га).',
                'Approximate seasonal N release per 1% soil organic matter in the 0–20 cm layer (metric adaptation of the classic "20 lb/acre per 1% OM" rule, typical range ~20–22.4 kg/ha).',
                'Coeficiente orientativo de liberación de N por 1% de materia orgánica en 0–20 cm (adaptación métrica de la regla «20 lb/acre por 1% OM», rango ~20–22.4 kg/ha).'
            ),
        },
        {
            symbol: 'N_cap = 100',
            name: t('Верхня межа («стеля») кредиту', 'Upper mineralization cap', 'Tope superior de crédito'),
            desc: t(
                'Обмеження базового розрахунку на рівні 100 кг N/га (робочий діапазон 90–110 кг/га), щоб уникати нереалістично високих значень на торфових і високогумусних ґрунтах.',
                'Caps the base linear estimate at 100 kg N/ha (typical working range 90–110 kg/ha) to prevent overestimation on peat and high-SOM soils.',
                'Limita el cálculo base a 100 kg N/ha (rango habitual 90–110 kg/ha) para evitar sobreestimar suelos turbosos o muy ricos en materia orgánica.'
            ),
        },
        {
            symbol: 'K_soil',
            name: t('Коефіцієнт типу ґрунту', 'Soil type coefficient', 'Coeficiente por tipo de suelo'),
            desc: t(
                'Осушені болота / торфово-піщані — 0.85; чорноземи та лучно-чорноземні — 0.75; темно-сірі опідзолені — 0.70; сірі лісові та супіщані/піщані — 0.65; каштанові / важкі глини — 0.55.',
                'Drained peat / sandy-peat: 0.85; typical & meadow chernozems: 0.75; dark gray podzolized: 0.70; gray forest & sandy: 0.65; chestnut / heavy clay: 0.55.',
                'Turberas drenadas: 0.85; chernozem: 0.75; gris oscuro podzolizado: 0.70; gris forestal y arenosos: 0.65; arcillosos pesados: 0.55.'
            ),
        },
        {
            symbol: 'K_irr',
            name: t('Коефіцієнт зрошення та зволоження', 'Irrigation & moisture coefficient', 'Coeficiente de riego y humedad'),
            desc: t(
                'Крапельний полив — 0.55 (локальне зволоження рядка); дощування — 0.85; стабільне підґрунтове зволоження — 0.98; богара / без поливу — 0.42.',
                'Drip irrigation: 0.55 (localized wetted zone); sprinkler: 0.85; stable subsurface moisture: 0.98; rainfed (no irrigation): 0.42.',
                'Goteo: 0.55 (bulbo húmedo localizado); aspersión: 0.85; humedad subsuperficial estable: 0.98; secano (sin riego): 0.42.'
            ),
        },
        {
            symbol: 'K_pH',
            name: t('Коефіцієнт кислотності ґрунту (pH)', 'Soil acidity (pH) coefficient', 'Coeficiente de acidez (pH)'),
            desc: t(
                'pH 6.0–7.5 → 1.00; pH > 7.5 → 0.95; pH 5.5–5.9 → 0.88; pH 5.0–5.4 → 0.75; pH < 5.0 → 0.58 (пригнічення нітрифікації в кислому середовищі).',
                'pH 6.0–7.5 → 1.00; pH > 7.5 → 0.95; pH 5.5–5.9 → 0.88; pH 5.0–5.4 → 0.75; pH < 5.0 → 0.58 (suppressed nitrification in acidic soil).',
                'pH 6.0–7.5 → 1.00; pH > 7.5 → 0.95; pH 5.5–5.9 → 0.88; pH 5.0–5.4 → 0.75; pH < 5.0 → 0.58 (nitrificación reducida en suelos ácidos).'
            ),
        },
    ];

    const somCautions = [
        t(
            'Оцінка є сезонною (а не помісячною): ранньою весною у холодному ґрунті мінералізація мінімальна, тому стартовий азот для овочевих культур обов’язково закладається окремо.',
            'This is a seasonal total estimate (not monthly): cold early-spring soils release minimal N, so starter nitrogen for vegetable crops must be planned separately.',
            'Es una estimación estacional total (no mensual): en primavera fría la mineralización es mínima, por lo que el N de arranque debe planificarse aparte.'
        ),
        t(
            'Формула не враховує свіже надходження азоту із сидератів, гною або значної маси рослинних решток — цей внесок слід додавати окремо.',
            'Fresh nitrogen contributions from green manures, animal manure, or heavy crop residues are not included and should be credited separately.',
            'No incluye aportes frescos de abonos verdes, estiércol o restos abundantes de cosecha; estos deben sumarse por separado.'
        ),
        t(
            'Якщо є лабораторний аналіз стартового мінерального азоту (N-NO₃ + N-NH₄), він враховується окремо як доступний стартовий запас ґрунту (N_ґрунт × 3 × K_засв_N).',
            'When a lab test for starting mineral nitrogen (N-NO₃ + N-NH₄) is available, it is credited separately as the initial available soil reserve (N_soil × 3 × U_N).',
            'Si existe análisis de N mineral inicial (N-NO₃ + N-NH₄), se descuenta aparte como reserva inicial disponible del suelo (N_suelo × 3 × U_N).'
        ),
    ];

    const fertigationCatalogRows = [
        {
            step: '1',
            el: 'P₂O₅',
            fert: t('Ортофосфорна кислота (85% техн.)', 'Phosphoric Acid (85% tech.)', 'Ácido Fosfórico (85% téc.)'),
            content: '61.6% P₂O₅',
            tank: t('Бак B', 'Tank B', 'Tanque B'),
            formula: 'Норма = Залишок_P₂O₅ / 61.6 × 100',
        },
        {
            step: '2',
            el: 'CaO',
            fert: t('Нітрат кальцію (кальцієва селітра)', 'Calcium Nitrate', 'Nitrato de Calcio'),
            content: '26.3% CaO · 15.5% N',
            tank: t('Бак A', 'Tank A', 'Tanque A'),
            formula: 'Норма = Залишок_CaO / 26.3 × 100',
        },
        {
            step: '3',
            el: 'MgO',
            fert: t('Сульфат магнію', 'Magnesium Sulfate', 'Sulfato de Magnesio'),
            content: '16.0% MgO',
            tank: t('Бак B', 'Tank B', 'Tanque B'),
            formula: 'Норма = Залишок_MgO / 16.0 × 100',
        },
        {
            step: '4',
            el: 'K₂O',
            fert: t(
                'Сульфат калію або Калійна селітра',
                'Potassium Sulfate or Potassium Nitrate',
                'Sulfato de Potasio o Nitrato de Potasio'
            ),
            content: '52% K₂O  |  46% K₂O · 13.5% N',
            tank: t('Бак B (K₂SO₄) / Бак A (KNO₃)', 'Tank B (K₂SO₄) / Tank A (KNO₃)', 'Tanque B (K₂SO₄) / Tanque A (KNO₃)'),
            formula: 'Норма = Залишок_K₂O / %K₂O × 100',
        },
        {
            step: '5',
            el: 'N',
            fert: t(
                'Аміачна селітра (за замовчуванням) або Карбамід',
                'Ammonium Nitrate (default) or Urea',
                'Nitrato de Amonio (por defecto) o Urea'
            ),
            content: '34.4% N  |  46.2% N',
            tank: t('Бак A', 'Tank A', 'Tanque A'),
            formula: 'N_чистий = max(0, Зал_N − N_Ca − N_K); Норма = N_чистий / %N × 100',
        },
    ];

    return (
        <section
            id="methodology"
            className="bg-white dark:bg-slate-900 rounded-2xl border border-emerald-200/90 dark:border-emerald-800/70 p-6 sm:p-8 space-y-8"
        >
            {/* Header & Quick Navigation */}
            <div className="space-y-4">
                <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
                    <div className="space-y-2 max-w-3xl">
                        <p className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 tracking-tight">
                            {t(
                                'Повна агрохімічна методика розрахунку',
                                'Complete Agronomic Calculation Methodology',
                                'Metodología Agronómica Completa de Cálculo'
                            )}
                        </p>
                        <h2 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-slate-100 tracking-tight">
                            {t(
                                'Як саме Frai розраховує норми добрив — усі формули, коефіцієнти та етапи',
                                'How Frai Calculates Fertilizer Rates — All Formulas, Coefficients & Stages',
                                'Cómo calcula Frai las dosis de fertilizantes — todas las fórmulas, coeficientes y etapas'
                            )}
                        </h2>
                        <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                            {t(
                                'Нижче наведено повний математичний алгоритм розрахунку системи живлення від лабораторного аналізу ґрунту до фізичних норм кожного добрива у кг/га, тижневого графіка фертигації та потреби на площу поля. Жодних «чорних скриньок» — кожну цифру можна перевірити вручну.',
                                'Below is the full mathematical algorithm used from laboratory soil analysis to physical fertilizer rates in kg/ha, weekly fertigation schedules, and total field procurement. No black boxes — every single number can be audited manually.',
                                'A continuación se presenta el algoritmo matemático completo desde el análisis de suelo hasta las dosis físicas en kg/ha, el calendario semanal de fertirrigación y las necesidades totales de la parcela.'
                            )}
                        </p>
                    </div>
                    <button
                        type="button"
                        onClick={onOpenReference}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 border border-emerald-200 dark:border-emerald-800/70 text-xs font-semibold text-emerald-800 dark:text-emerald-300 transition-colors whitespace-nowrap shrink-0 self-start md:self-auto"
                    >
                        <span>{t('Коефіцієнти культур у довіднику', 'Crop Coefficients in Reference', 'Coeficientes de cultivos')}</span>
                        <span aria-hidden="true">→</span>
                    </button>
                </div>

                {/* Compact Index Links */}
                <nav
                    aria-label={t('Зміст методики', 'Methodology contents', 'Contenido de la metodología')}
                    className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 pt-2 border-t border-slate-200/80 dark:border-slate-800"
                >
                    {tocItems.map((item) => (
                        <a
                            key={item.id}
                            href={`#${item.id}`}
                            className="flex items-baseline gap-2 px-3 py-2 rounded-lg bg-slate-50/80 dark:bg-slate-800/55 hover:bg-emerald-50/80 dark:hover:bg-emerald-950/40 border border-slate-200/80 dark:border-slate-800 hover:border-emerald-300 dark:hover:border-emerald-700/70 text-xs transition-colors"
                        >
                            <span className="font-mono font-bold text-emerald-700 dark:text-emerald-400 tabular-nums shrink-0">
                                {item.num}.
                            </span>
                            <span className="font-medium text-slate-700 dark:text-slate-200 truncate">
                                {item.label}
                            </span>
                        </a>
                    ))}
                </nav>
            </div>

            {/* STAGE 01: Soil Units & Utilization */}
            <article id="meth-01" className="pt-6 border-t border-slate-200 dark:border-slate-800 space-y-4">
                <div className="flex items-baseline gap-3">
                    <span className="font-mono text-sm font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
                        01.
                    </span>
                    <h3 className="text-base sm:text-lg font-bold text-slate-900 dark:text-slate-100">
                        {t(
                            'Переведення показників аналізу ґрунту та коефіцієнти засвоєння',
                            'Soil Analysis Unit Conversion & Soil Utilization Coefficients',
                            'Conversión de unidades del suelo y coeficientes de aprovechamiento'
                        )}
                    </h3>
                </div>

                <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                    {t(
                        'Лабораторні показники вмісту елементів у ґрунті вводяться в мг/кг (ppm). Для орного шару 0–30 см (орієнтовна маса ґрунту 3 000 т/га при щільності ~1.0 г/см³) програма переводить їх у кг/га множенням на коефіцієнт 3, а потім визначає доступну рослині частину через коефіцієнт засвоєння з ґрунту:',
                        'Lab soil test values are entered in mg/kg (ppm). For the 0–30 cm topsoil layer (~3,000 t/ha soil mass), Frai converts them to kg/ha by multiplying by 3, then computes crop-available reserves using soil utilization coefficients:',
                        'Los resultados de laboratorio se introducen en mg/kg (ppm). Para la capa arable de 0–30 cm (~3 000 t/ha), se convierten a kg/ha multiplicando por 3 y se aplica el coeficiente de aprovechamiento del suelo:'
                    )}
                </p>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 px-4 py-3 space-y-1">
                        <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                            {t('Запас у шарі 0–30 см', 'Topsoil 0–30 cm reserve', 'Reserva en capa 0–30 cm')}
                        </p>
                        <div className="font-mono text-xs sm:text-sm font-semibold text-slate-900 dark:text-slate-100">
                            {t(
                                'Запас_ґрунт (кг/га) = Вміст (мг/кг) × 3',
                                'Soil_reserve (kg/ha) = Lab_value (mg/kg) × 3',
                                'Reserva_suelo (kg/ha) = Valor_lab (mg/kg) × 3'
                            )}
                        </div>
                    </div>
                    <div className="rounded-xl bg-emerald-50/70 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/70 px-4 py-3 space-y-1">
                        <p className="text-[11px] font-bold uppercase tracking-wide text-emerald-800 dark:text-emerald-300">
                            {t('Доступно культурі з ґрунту', 'Crop-available soil share', 'Fracción disponible del suelo')}
                        </p>
                        <div className="font-mono text-xs sm:text-sm font-semibold text-emerald-950 dark:text-emerald-200">
                            {t(
                                'Доступно (кг/га) = Вміст (мг/кг) × 3 × K_засв',
                                'Available (kg/ha) = Lab_value (mg/kg) × 3 × U_soil',
                                'Disponible (kg/ha) = Valor_lab (mg/kg) × 3 × U_suelo'
                            )}
                        </div>
                    </div>
                </div>

                <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
                    <table className="w-full text-left border-collapse text-xs sm:text-sm">
                        <thead>
                            <tr className="bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                                <th className="py-2.5 px-4">{t('Елемент', 'Element', 'Elemento')}</th>
                                <th className="py-2.5 px-4 whitespace-nowrap">{t('Базовий K_засв', 'Default U_soil', 'U_suelo base')}</th>
                                <th className="py-2.5 px-4">{t('Агрономічне пояснення (можна змінити в Налаштуваннях)', 'Agronomic note (editable in Settings)', 'Nota agronómica (editable en Ajustes)')}</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200/80 dark:divide-slate-800">
                            {soilUtilRows.map((row) => (
                                <tr key={row.el} className="bg-white dark:bg-slate-900/60">
                                    <td className="py-2.5 px-4 font-bold text-slate-900 dark:text-slate-100 whitespace-nowrap">{row.el}</td>
                                    <td className="py-2.5 px-4 font-mono font-semibold text-emerald-700 dark:text-emerald-400 tabular-nums whitespace-nowrap">{row.coeff}</td>
                                    <td className="py-2.5 px-4 text-slate-600 dark:text-slate-300">{row.note}</td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            </article>

            {/* STAGE 02: Amendments (pH correction) */}
            <article id="meth-02" className="pt-6 border-t border-slate-200 dark:border-slate-800 space-y-4">
                <div className="flex items-baseline gap-3">
                    <span className="font-mono text-sm font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
                        02.
                    </span>
                    <h3 className="text-base sm:text-lg font-bold text-slate-900 dark:text-slate-100">
                        {t(
                            'Розрахунок меліорантів для розкислення ґрунту (при pH ≤ 6.8)',
                            'Soil Amendment & Liming Calculation (when pH ≤ 6.8)',
                            'Cálculo de enmiendas calizas (cuando pH ≤ 6.8)'
                        )}
                    </h3>
                </div>

                <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                    {t(
                        'Для більшості овочевих культур оптимальна реакція ґрунтового розчину становить pH 6.8–7.2. Якщо за аналізом pH ≤ 6.8, система автоматично розраховує орієнтовну дозу меліоранту в тоннах на гектар (при pH > 6.8 вапнування не потрібне, доза = 0 т/га). Меліорант також частково покриває потребу основного внесення в CaO та MgO з урахуванням коефіцієнта їх вивільнення в перший рік:',
                        'Most vegetable crops thrive around pH 6.8–7.2. Whenever lab pH ≤ 6.8, the calculator automatically determines the recommended amendment dose in tons/ha (if pH > 6.8, dose = 0 t/ha). Amendments also credit first-year available CaO and MgO toward basic soil correction:',
                        'La mayoría de las hortalizas prefieren pH 6.8–7.2. Si el pH ≤ 6.8, la app calcula automáticamente la dosis de enmienda en t/ha (si pH > 6.8, dosis = 0 t/ha) y descuenta el CaO y MgO disponibles el primer año del abonado de fondo:'
                    )}
                </p>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 px-4 py-3 space-y-1">
                        <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                            {t('Автоматична доза меліоранту (pH ≤ 6.8)', 'Automatic amendment dose (pH ≤ 6.8)', 'Dosis automática de enmienda (pH ≤ 6.8)')}
                        </p>
                        <div className="font-mono text-xs sm:text-sm font-semibold text-slate-900 dark:text-slate-100">
                            {t(
                                'Доза (т/га) = max(0, round((7.0 − pH) × 5))',
                                'Dose (t/ha) = max(0, round((7.0 − pH) × 5))',
                                'Dosis (t/ha) = max(0, round((7.0 − pH) × 5))'
                            )}
                        </div>
                    </div>
                    <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 px-4 py-3 space-y-1">
                        <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                            {t('Зарахування CaO та MgO у рік внесення', 'First-year CaO & MgO credit', 'Crédito de CaO y MgO en el primer año')}
                        </p>
                        <div className="font-mono text-xs sm:text-sm font-semibold text-slate-900 dark:text-slate-100">
                            {t(
                                'Доступно_CaO/MgO = Доза (т/га) × Вміст (кг/т) × K_засв',
                                'Avail_CaO/MgO = Dose (t/ha) × Content (kg/t) × Utilization',
                                'Disp_CaO/MgO = Dosis (t/ha) × Contenido (kg/t) × Aprovech.'
                            )}
                        </div>
                    </div>
                </div>

                <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
                    <table className="w-full text-left border-collapse text-xs sm:text-sm tabular-nums">
                        <thead>
                            <tr className="bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                                <th className="py-2.5 px-4">{t('Меліорант', 'Amendment', 'Enmienda')}</th>
                                <th className="py-2.5 px-3 text-right">{t('Валовий CaO', 'Total CaO', 'CaO total')}</th>
                                <th className="py-2.5 px-3 text-right">{t('Засв. CaO', 'CaO util.', 'Aprov. CaO')}</th>
                                <th className="py-2.5 px-3 text-right">{t('Доступний CaO', 'Avail. CaO', 'CaO disp.')}</th>
                                <th className="py-2.5 px-3 text-right">{t('Валовий MgO', 'Total MgO', 'MgO total')}</th>
                                <th className="py-2.5 px-3 text-right">{t('Засв. MgO', 'MgO util.', 'Aprov. MgO')}</th>
                                <th className="py-2.5 px-4 text-right">{t('Доступний MgO', 'Avail. MgO', 'MgO disp.')}</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200/80 dark:divide-slate-800">
                            {amendmentRows.map((row) => (
                                <tr key={row.name} className="bg-white dark:bg-slate-900/60">
                                    <td className="py-2.5 px-4 font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">{row.name}</td>
                                    <td className="py-2.5 px-3 text-right text-slate-600 dark:text-slate-300">{row.totalCa}</td>
                                    <td className="py-2.5 px-3 text-right text-slate-600 dark:text-slate-300">{row.utilCa}</td>
                                    <td className="py-2.5 px-3 text-right font-semibold text-emerald-700 dark:text-emerald-400">{row.availCa}</td>
                                    <td className="py-2.5 px-3 text-right text-slate-600 dark:text-slate-300">{row.totalMg}</td>
                                    <td className="py-2.5 px-3 text-right text-slate-600 dark:text-slate-300">{row.utilMg}</td>
                                    <td className="py-2.5 px-4 text-right font-semibold text-emerald-700 dark:text-emerald-400">{row.availMg}</td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>

                <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                    {t(
                        'Важливо: кальцій і магній із меліорантів зменшують лише потребу основного внесення (запобігаючи зайвому внесенню гіпсу чи сульфату магнію в основне), але повільнодіючий надлишок CaO/MgO від вапнування не скасовує водорозчинний кальцій і магній у фертигації.',
                        'Note: CaO and MgO from liming amendments offset basic soil correction only (avoiding unnecessary gypsum/MgSO₄ in basic application). Slow-release excess from liming does not cancel soluble Ca(NO₃)₂ or MgSO₄ in fertigation.',
                        'Nota: el CaO y MgO de las enmiendas solo cubren la corrección de fondo; su exceso de liberación lenta no sustituye el calcio o magnesio solubles en fertirrigación.'
                    )}
                </p>
            </article>

            {/* STAGE 03: Basic Application */}
            <article id="meth-03" className="pt-6 border-t border-slate-200 dark:border-slate-800 space-y-4">
                <div className="flex items-baseline gap-3">
                    <span className="font-mono text-sm font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
                        03.
                    </span>
                    <h3 className="text-base sm:text-lg font-bold text-slate-900 dark:text-slate-100">
                        {t(
                            'Основне внесення добрив (корекція родючості ґрунту за ЄКО)',
                            'Basic Application (Soil Fertility Correction by CEC)',
                            'Abonado de Fondo (Corrección de Fertilidad por CIC)'
                        )}
                    </h3>
                </div>

                <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                    {t(
                        'Основне внесення спрямоване на доведення вмісту елементів у ґрунті до оптимального рівня відповідно до ємності катіонного обміну (ЄКО, мг-екв/100 г). Щоб уникнути різкого підвищення сольової концентрації (EC) та надмірних одноразових витрат, за один сезон закладається половина (½ = 0.5) річної норми корекції K₂O, CaO та MgO.',
                        'Basic application builds soil reserves toward optimal targets based on Cation Exchange Capacity (CEC, meq/100 g). To prevent salt stress (EC spikes) and excessive single-season doses, Frai allocates ½ (0.5) of the full K₂O, CaO, and MgO soil correction per season.',
                        'El abonado de fondo corrige las reservas del suelo según la Capacidad de Intercambio Catiónico (CIC, meq/100 g), aplicando ½ (0.5) de la corrección anual de K₂O, CaO y MgO por temporada.'
                    )}
                </p>

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                    {/* CEC Formulas */}
                    <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 p-4 space-y-2.5">
                        <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                            {t('Формули корекції K₂O, CaO, MgO за ЄКО (½ річної норми)', 'CEC correction formulas for K₂O, CaO, MgO (½ annual share)', 'Fórmulas por CIC para K₂O, CaO y MgO (½ cuota anual)')}
                        </p>
                        <div className="space-y-1.5 font-mono text-xs sm:text-[13px] font-semibold text-slate-900 dark:text-slate-100">
                            <div>K₂O_осн = max(0, (110 + 2.5 × ЄКО) − K_ґрунт) × 3 × 0.5</div>
                            <div>CaO_осн = max(0, (130 × ЄКО) − Ca_ґрунт) × 3 × 0.5</div>
                            <div>MgO_осн = max(0, (8 × ЄКО) − Mg_ґрунт) × 3 × 0.5</div>
                        </div>
                        <div className="pt-2 border-t border-slate-200 dark:border-slate-700/80 space-y-1 text-xs text-slate-600 dark:text-slate-300">
                            <p className="font-semibold text-slate-800 dark:text-slate-100">
                                {t('Азот (N) в основному внесенні:', 'Nitrogen (N) in basic application:', 'Nitrógeno (N) en abonado de fondo:')}
                            </p>
                            <p>
                                • <strong className="text-slate-800 dark:text-slate-100">{t('Зрошення:', 'Irrigated:', 'Con riego:')}</strong>{' '}
                                {t('N_осн = 0 кг/га (весь азот переноситься у старт і фертигацію).', 'N_basic = 0 kg/ha (all N is delivered via starter and fertigation).', 'N_fondo = 0 kg/ha (todo el N pasa a arranque y fertirrigación).')}
                            </p>
                            <p>
                                • <strong className="text-slate-800 dark:text-slate-100">{t('Без поливу:', 'Non-irrigated:', 'Sin riego:')}</strong>{' '}
                                {t('N_осн = round(N_сезон × 0.70) — 70% загальної потреби азоту в основне, 30% у підживлення.', 'N_basic = round(N_season × 0.70) — 70% of seasonal N demand in basic, 30% in topdressing.', 'N_fondo = round(N_temporada × 0.70) — 70% del N en fondo y 30% en cobertera.')}
                            </p>
                        </div>
                    </div>

                    {/* P2O5 Step Scale */}
                    <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
                        <table className="w-full text-left border-collapse text-xs tabular-nums">
                            <thead>
                                <tr className="bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                                    <th className="py-2 px-3.5">{t('Вміст P₂O₅ у ґрунті', 'Soil P₂O₅ level', 'P₂O₅ en suelo')}</th>
                                    <th className="py-2 px-3">{t('Забезпеченість', 'Status', 'Nivel')}</th>
                                    <th className="py-2 px-3.5 text-right">{t('Норма P₂O₅_осн', 'Basic P₂O₅ norm', 'Norma P₂O₅ fondo')}</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-200/80 dark:divide-slate-800">
                                {phosphorusScaleRows.map((row) => (
                                    <tr key={row.range} className="bg-white dark:bg-slate-900/60">
                                        <td className="py-2 px-3.5 font-mono font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">{row.range}</td>
                                        <td className="py-2 px-3 text-slate-600 dark:text-slate-300">{row.level}</td>
                                        <td className="py-2 px-3.5 text-right font-bold text-emerald-700 dark:text-emerald-400 whitespace-nowrap">{row.norm}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                </div>

                {/* Complex & Simple Basic Fertilizer Dosing */}
                <div className="rounded-xl border border-slate-200/90 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/45 p-4 space-y-2 text-xs sm:text-sm text-slate-600 dark:text-slate-300">
                    <p className="font-bold text-slate-900 dark:text-slate-100">
                        {t('Перерахунок потреб у фізичні добрива основного внесення:', 'Converting basic needs into physical fertilizer rates:', 'Conversión a dosis físicas de fertilizantes de fondo:')}
                    </p>
                    <p>
                        <strong className="text-slate-800 dark:text-slate-100">1. {t('Комплексне добриво (NPK):', 'Complex fertilizer (NPK):', 'Fertilizante complejo (NPK):')}</strong>{' '}
                        {t(
                            'Автоматична доза розраховується за лімітуючим макроелементом (мінімум серед N, P₂O₅, K₂O, для яких потреба > 0 і вміст у добриві > 0), щоб не допустити передозування жодного елемента: ',
                            'Auto rate matches the limiting macronutrient (minimum across N, P₂O₅, K₂O where need > 0 and content > 0) to avoid overdosing any element: ',
                            'La dosis automática se calcula por el macronutriente limitante (mínimo entre N, P₂O₅ y K₂O con necesidad > 0): '
                        )}
                        <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                            Норма_компл = min(Потреба_i / %Вмісту_i × 100)
                        </span>
                    </p>
                    <p>
                        <strong className="text-slate-800 dark:text-slate-100">2. {t('Прості добрива (допокриття залишку):', 'Simple fertilizers (covering remainder):', 'Fertilizantes simples (cubrir resto):')}</strong>{' '}
                        {t(
                            'Залишок кожного елемента переводиться у фізичну вагу за формулою ',
                            'Any remaining deficit is converted to physical weight via ',
                            'El déficit restante se convierte a peso físico mediante '
                        )}
                        <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                            Норма_фіз = (Залишок_д.р. / %д.р.) × 100
                        </span>
                        {t(
                            ' з урахуванням супутніх елементів (амофос: +12% N; суперфосфат: +12% CaO; подвійний суперфосфат: +10% CaO; нітрат кальцію: +15.5% N).',
                            ' while crediting companion nutrients (ammophos: +12% N; superphosphate: +12% CaO; double superphosphate: +10% CaO; calcium nitrate: +15.5% N).',
                            ' acreditando nutrientes acompañantes (amofós: +12% N; superfosfato: +12% CaO; nitrato de calcio: +15.5% N).'
                        )}
                    </p>
                </div>
            </article>

            {/* STAGE 04: SOM Nitrogen Mineralization */}
            <article id="meth-04" className="pt-6 border-t border-slate-200 dark:border-slate-800 space-y-5">
                <div className="space-y-2">
                    <div className="flex items-baseline gap-3">
                        <span className="font-mono text-sm font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
                            04.
                        </span>
                        <h3 className="text-base sm:text-lg font-bold text-slate-900 dark:text-slate-100">
                            {t(
                                'Оцінка мінералізації азоту з органічної речовини ґрунту («правило ~22 кг/га на 1% SOM»)',
                                'Soil Organic Matter Nitrogen Mineralization (“~22 kg/ha per 1% SOM” Rule)',
                                'Mineralización de Nitrógeno desde la Materia Orgánica («Regla ~22 kg/ha por 1% SOM»)'
                            )}
                        </h3>
                    </div>
                    <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                        {t(
                            'Протягом теплого сезону мікрофлора ґрунту мінералізує частину органічної речовини (SOM), вивільняючи доступний для рослин азот. У Frai застосовується практичний інженерний метод для всіх типів ґрунтів: лінійна оцінка 22 кг N/га на 1% SOM обмежується верхньою «стелею» N_cap = 100 кг/га та коригується на тип ґрунту, спосіб зволоження і кислотність pH.',
                            'During the warm season, soil microbes mineralize part of the soil organic matter (SOM) into plant-available nitrogen. Frai applies a unified practical benchmark across all soil types: 22 kg N/ha per 1% SOM, capped at N_cap = 100 kg/ha and scaled by soil type, moisture/irrigation, and soil pH.',
                            'Durante la estación cálida, la microbiota mineraliza parte de la materia orgánica (SOM) liberando N asimilable. Frai aplica 22 kg N/ha por 1% SOM con techo N_cap = 100 kg/ha, ajustado por tipo de suelo, riego y pH.'
                        )}
                    </p>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 px-4 py-3 space-y-1">
                        <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                            {t('Базова лінійна оцінка до порогу', 'Base linear estimate (before cap)', 'Estimación lineal base')}
                        </p>
                        <div className="font-mono text-xs sm:text-sm font-semibold text-slate-900 dark:text-slate-100">
                            N_min_raw = SOM_pct × 22
                        </div>
                    </div>
                    <div className="rounded-xl bg-emerald-50/80 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/70 px-4 py-3 space-y-1">
                        <p className="text-[11px] font-bold uppercase tracking-wide text-emerald-800 dark:text-emerald-300">
                            {t('Скоригована формула зі стелею та коефіцієнтами', 'Adjusted formula with cap & coefficients', 'Fórmula ajustada con tope y coeficientes')}
                        </p>
                        <div className="font-mono text-xs sm:text-sm font-semibold text-emerald-950 dark:text-emerald-200">
                            N_min_adj = min(SOM_pct × 22, N_cap) × K_soil × K_irr × K_pH
                        </div>
                    </div>
                </div>

                <dl className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5 text-sm">
                    {somParams.map((param) => (
                        <div
                            key={param.symbol}
                            className="rounded-xl border border-slate-200/90 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/45 p-3.5 space-y-1"
                        >
                            <dt className="flex items-baseline gap-2 flex-wrap">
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

                <div className="rounded-xl border border-emerald-200/80 dark:border-emerald-800/70 bg-emerald-50/50 dark:bg-emerald-950/40 p-4 space-y-1.5">
                    <p className="text-xs font-bold uppercase tracking-wide text-emerald-800 dark:text-emerald-300">
                        {t('Контрольний приклад розрахунку', 'Reference worked example', 'Ejemplo de control')}
                    </p>
                    <p className="text-xs text-slate-700 dark:text-slate-200">
                        {t(
                            'SOM = 6.8% · Осушені болота (K_soil = 0.85) · Крапельний полив (K_irr = 0.55) · pH 6.0–7.5 (K_pH = 1.00) · N_cap = 100',
                            'SOM = 6.8% · Drained peat (K_soil = 0.85) · Drip irrigation (K_irr = 0.55) · pH 6.0–7.5 (K_pH = 1.00) · N_cap = 100',
                            'SOM = 6.8% · Turbera drenada (K_soil = 0.85) · Goteo (K_irr = 0.55) · pH 6.0–7.5 (K_pH = 1.00) · N_cap = 100'
                        )}
                    </p>
                    <p className="font-mono text-xs sm:text-sm font-semibold text-emerald-950 dark:text-emerald-200 tabular-nums">
                        N_min_raw = 6.8 × 22 = 149.6 → N_cap = 100.0 → N_min_adj = 100.0 × 0.85 × 0.55 × 1.00 = 46.75 кг N/га
                    </p>
                </div>

                <ul className="space-y-1.5 text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                    {somCautions.map((caution, idx) => (
                        <li key={idx} className="flex items-start gap-2.5">
                            <span className="font-mono text-xs font-bold text-amber-700 dark:text-amber-400 mt-0.5 tabular-nums">
                                0{idx + 1}.
                            </span>
                            <span>{caution}</span>
                        </li>
                    ))}
                </ul>
            </article>

            {/* STAGE 05: Crop Balance & No Double Counting */}
            <article id="meth-05" className="pt-6 border-t border-slate-200 dark:border-slate-800 space-y-4">
                <div className="flex items-baseline gap-3">
                    <span className="font-mono text-sm font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
                        05.
                    </span>
                    <h3 className="text-base sm:text-lg font-bold text-slate-900 dark:text-slate-100">
                        {t(
                            'Балансовий розрахунок потреби під плановий урожай і зв’язок з основним внесенням',
                            'Target-Yield Nutrient Balance & Elimination of Double-Counting',
                            'Balance Nutricional para Rendimiento Objetivo sin Doble Conteo'
                        )}
                    </h3>
                </div>

                <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                    {t(
                        'Для всіх п’яти макро- і мезоелементів сезонна потреба культури визначається балансовим методом: винос елементів плановим урожаєм (т/га × коефіцієнт виносу культури в кг/т) мінус доступний запас ґрунту (а для азоту — додатково мінус сезонна мінералізація органіки N_min_adj):',
                        'For all five nutrients, seasonal crop demand is computed by the balance method: target yield removal (t/ha × crop removal factor in kg/t) minus crop-available soil reserves (and for nitrogen, minus seasonal SOM mineralization N_min_adj):',
                        'Para los cinco elementos, la demanda del cultivo se calcula por balance: extracción del rendimiento objetivo (t/ha × coeficiente en kg/t) menos las reservas disponibles del suelo (y en N, menos la mineralización N_min_adj):'
                    )}
                </p>

                <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 p-4 space-y-1.5 font-mono text-xs sm:text-[13px] font-semibold text-slate-900 dark:text-slate-100 overflow-x-auto">
                    <div>N_потр = max(0, (Винос_N × Урожай) − (N_ґрунт × 3 × K_засв_N) − N_min_adj)</div>
                    <div>P₂O₅_потр = max(0, (Винос_P × Урожай) − (P_ґрунт × 3 × K_засв_P))</div>
                    <div>K₂O_потр = max(0, (Винос_K × Урожай) − (K_ґрунт × 3 × K_засв_K))</div>
                    <div>CaO_потр = max(0, (Винос_Ca × Урожай) − (Ca_ґрунт × 3 × K_засв_Ca))</div>
                    <div>MgO_потр = max(0, (Винос_Mg × Урожай) − (Mg_ґрунт × 3 × K_засв_Mg))</div>
                </div>

                <div className="rounded-xl border border-emerald-200/80 dark:border-emerald-800/70 bg-emerald-50/40 dark:bg-emerald-950/35 p-4 space-y-2">
                    <p className="text-xs font-bold uppercase tracking-wide text-emerald-800 dark:text-emerald-300">
                        {t(
                            'Як усувається подвійний рахунок між основним внесенням і фертигацією',
                            'How Double-Counting Between Basic Application and Fertigation Is Eliminated',
                            'Eliminación del doble conteo entre fondo y fertirrigación'
                        )}
                    </p>
                    <p className="text-xs sm:text-sm text-slate-700 dark:text-slate-200 leading-relaxed">
                        {t(
                            'Внесене основне добриво (P₂O₅, K₂O, CaO, MgO) збагачує ґрунтовий запас, тому його доступна культурі частка автоматично віднімається від потреби старту й фертигації. Для калію (K₂O) використовується коефіцієнт засвоєння добрив залежно від гранулометричного складу ґрунту — від 0.70 на легких піщаних/супіщаних та торфово-піщаних ґрунтах (менше фіксації глинистими мінералами), 0.65 на сірих лісових, 0.60 на чорноземах і темно-сірих суглинках, 0.55 на лучно-чорноземних до 0.50 на важких глинистих ґрунтах (для P₂O₅, CaO, MgO — K_засв). Якщо основне внесення пропущене або зменшене — фертигація автоматично зростає. Будь-який надлишок основного понад норму корекції віднімається 1:1 (100%):',
                            'Applied basic P₂O₅, K₂O, CaO, and MgO enrich the soil reserve, so their crop-available portion is automatically credited against starter and fertigation demand. For potassium (K₂O), first-year fertilizer utilization depends on soil texture — highest on light sandy / peat-sandy soils (0.70), 0.65 on gray forest, 0.60 on chernozem and dark gray loam, 0.55 on meadow-chernozem, and lowest on heavy clay soils (0.50); for P₂O₅, CaO, MgO, soil U_soil is used. Any surplus above basic correction targets carries over 1:1 (100%):',
                            'El P₂O₅, K₂O, CaO y MgO aplicados en fondo enriquecen el suelo y su fracción disponible se descuenta del arranque y fertirrigación. Para K₂O el coeficiente depende de la textura del suelo: 0.70 en suelos ligeros arenosos/turba, 0.65 en gris forestal, 0.60 en chernozem y francos, 0.55 en pradera-chernozem y 0.50 en arcillosos pesados. Cualquier excedente sobre la corrección de fondo se acredita 1:1 (100%):'
                        )}
                    </p>
                    <div className="font-mono text-xs sm:text-[13px] font-semibold text-emerald-950 dark:text-emerald-200 space-y-1">
                        <div>{t('Кредит_осн (K₂O) = min(Норма_осн, Факт_осн) × K_осн_K2O (0.50–0.70 за типом ґрунту)', 'Basic_credit (K₂O) = min(Basic_norm, Basic_applied) × K_basic_K2O (0.50–0.70 by soil type)', 'Crédito_fondo (K₂O) = min(Norma_fondo, Aplicado_fondo) × K_fondo_K2O (0.50–0.70 según suelo)')}</div>
                        <div>{t('Кредит_осн (P/Ca/Mg) = min(Норма_осн, Факт_осн) × K_засв', 'Basic_credit (P/Ca/Mg) = min(Basic_norm, Basic_applied) × U_soil', 'Crédito_fondo (P/Ca/Mg) = min(Norma_fondo, Aplicado_fondo) × U_suelo')}</div>
                        <div>{t('Потреба_після_осн = max(0, Потреба_ферт − Кредит_основного − Надлишок_осн)', 'Demand_after_basic = max(0, Fert_demand − Basic_credit − Basic_surplus)', 'Demanda_post_fondo = max(0, Demanda_fert − Crédito_fondo − Excedente_fondo)')}</div>
                    </div>
                </div>
            </article>

            {/* STAGE 06: Starter Fertilizer */}
            <article id="meth-06" className="pt-6 border-t border-slate-200 dark:border-slate-800 space-y-4">
                <div className="flex items-baseline gap-3">
                    <span className="font-mono text-sm font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
                        06.
                    </span>
                    <h3 className="text-base sm:text-lg font-bold text-slate-900 dark:text-slate-100">
                        {t(
                            'Стартове (весняне / припосівне) комплексне добриво',
                            'Starter (Spring / At-Planting) Complex Fertilizer',
                            'Fertilizante Complejo de Arranque (Primavera)'
                        )}
                    </h3>
                </div>

                <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                    {t(
                        'Стартове добриво (наприклад, YaraMila CROPCARE, ROSAFERT 12-12-17, Діамофоска тощо) вноситься навесні перед посівом/висадкою або локально в рядок для швидкого старту кореневої системи в прохолодному ґрунті. Норма розраховується від заданої частки компенсації потреби в калії (за замовчуванням 50% K₂O), а при автопідборі додатково обмежується так, щоб не передозувати P₂O₅ та не перевищити 50% залишку N (на зрошенні) або 75% (без поливу).',
                        'Starter complex fertilizer (e.g., YaraMila CROPCARE, ROSAFERT 12-12-17, Diammophoska) supports rapid root establishment in cool spring soil. The default rate targets a configurable percentage of remaining K₂O need (50% by default), and auto-optimization strictly caps it to prevent P₂O₅ or N overdose (≤50% of remaining N on irrigated fields, ≤75% on rainfed).',
                        'El abonado de arranque favorece el enraizamiento inicial en suelos fríos de primavera. La dosis se calcula según el porcentaje de compensación de K₂O (50% por defecto) y se limita automáticamente para no sobredosificar N ni P₂O₅.'
                    )}
                </p>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 px-4 py-3 space-y-1">
                        <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                            {t('Автоматична фізична норма старту', 'Automatic starter physical rate', 'Dosis física automática de arranque')}
                        </p>
                        <div className="font-mono text-xs sm:text-sm font-semibold text-slate-900 dark:text-slate-100">
                            {t(
                                'Норма_старт = (Залишок_K₂O × (%Комп / 100)) / %K₂O × 100',
                                'Starter_rate = (Rem_K₂O × (%Comp / 100)) / %K₂O × 100',
                                'Dosis_arranque = (Resto_K₂O × (%Comp / 100)) / %K₂O × 100'
                            )}
                        </div>
                    </div>
                    <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 px-4 py-3 space-y-1">
                        <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                            {t('Залишок перед фертигацією / підживленням', 'Remaining demand before Stage 3', 'Demanda restante antes de la etapa 3')}
                        </p>
                        <div className="font-mono text-xs sm:text-sm font-semibold text-slate-900 dark:text-slate-100">
                            {t(
                                'Залишок_i = max(0, Потреба_після_осн_i − Внесено_стартом_i)',
                                'Rem_i = max(0, Demand_after_basic_i − Starter_supplied_i)',
                                'Resto_i = max(0, Demanda_post_fondo_i − Aporte_arranque_i)'
                            )}
                        </div>
                    </div>
                </div>
            </article>

            {/* STAGE 07: Fertigation & Non-Irrigated Topdressing */}
            <article id="meth-07" className="pt-6 border-t border-slate-200 dark:border-slate-800 space-y-4">
                <div className="flex items-baseline gap-3">
                    <span className="font-mono text-sm font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
                        07.
                    </span>
                    <h3 className="text-base sm:text-lg font-bold text-slate-900 dark:text-slate-100">
                        {t(
                            'Фертигація (зрошення) та вегетаційне підживлення (без поливу)',
                            'Fertigation (Irrigated) & Topdressing (Non-Irrigated)',
                            'Fertirrigación (Con Riego) y Cobertera (Sin Riego)'
                        )}
                    </h3>
                </div>

                <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                    {t(
                        'У режимі зрошення сезонні норми водорозчинних добрив розраховуються каскадно в строгому порядку: спочатку P₂O₅, CaO, MgO та K₂O, і лише в кінці — азотне добриво (за замовчуванням аміачна селітра 34.4% N, з можливістю вибору карбаміду 46.2% N), після вирахування супутнього азоту, який вже надійшов із кальцієвої селітри (15.5% N) та калійної селітри (13.5% N).',
                        'In irrigated mode, seasonal water-soluble fertilizer rates are calculated in a strict cascade: P₂O₅, CaO, MgO, and K₂O first, and nitrogen last (ammonium nitrate 34.4% N by default, or urea 46.2% N), after deducting companion nitrogen already supplied by calcium nitrate (15.5% N) and potassium nitrate (13.5% N).',
                        'En modo con riego, las dosis hidrosolubles se calculan en cascada: primero P₂O₅, CaO, MgO y K₂O, y por último el nitrógeno (nitrato de amonio 34.4% N por defecto, o urea 46.2% N), descontando el N aportado por nitrato de calcio (15.5% N) y nitrato de potasio (13.5% N).'
                    )}
                </p>

                <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
                    <table className="w-full text-left border-collapse text-xs sm:text-sm">
                        <thead>
                            <tr className="bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                                <th className="py-2.5 px-3 text-center">#</th>
                                <th className="py-2.5 px-3">{t('Елемент', 'Element', 'Elemento')}</th>
                                <th className="py-2.5 px-3">{t('Водорозчинне добриво', 'Water-Soluble Fertilizer', 'Fertilizante Soluble')}</th>
                                <th className="py-2.5 px-3 whitespace-nowrap">{t('Вміст д.р.', 'Active Content', 'Riqueza')}</th>
                                <th className="py-2.5 px-3 whitespace-nowrap">{t('Бак', 'Tank', 'Tanque')}</th>
                                <th className="py-2.5 px-3">{t('Формула фізичної норми (кг/га)', 'Physical Rate Formula (kg/ha)', 'Fórmula física (kg/ha)')}</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200/80 dark:divide-slate-800">
                            {fertigationCatalogRows.map((row) => (
                                <tr key={row.step} className="bg-white dark:bg-slate-900/60">
                                    <td className="py-2.5 px-3 text-center font-mono font-bold text-slate-400">{row.step}</td>
                                    <td className="py-2.5 px-3 font-bold text-slate-900 dark:text-slate-100 whitespace-nowrap">{row.el}</td>
                                    <td className="py-2.5 px-3 font-medium text-slate-800 dark:text-slate-200">{row.fert}</td>
                                    <td className="py-2.5 px-3 font-mono text-xs text-emerald-700 dark:text-emerald-400 whitespace-nowrap">{row.content}</td>
                                    <td className="py-2.5 px-3 text-xs text-slate-600 dark:text-slate-300 whitespace-nowrap">{row.tank}</td>
                                    <td className="py-2.5 px-3 font-mono text-xs text-slate-700 dark:text-slate-200">{row.formula}</td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs sm:text-sm">
                    <div className="rounded-xl border border-slate-200/90 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/45 p-4 space-y-1.5">
                        <p className="font-bold text-slate-900 dark:text-slate-100">
                            {t('Тижневий графік фертигації', 'Weekly Fertigation Schedule', 'Calendario Semanal de Fertirrigación')}
                        </p>
                        <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
                            {t(
                                'Сезонна норма кожного добрива розбивається по тижнях за фазовим графіком культури (сума часток = 100%): ',
                                'Each seasonal rate is distributed across crop growth weeks using the crop phase schedule (shares sum to 100%): ',
                                'Cada dosis estacional se reparte por semanas según el programa fenológico del cultivo (suma = 100%): '
                            )}
                            <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                                Норма_тижня = Сезонна_норма × (%_тижня / 100)
                            </span>
                            {t(
                                '. Якщо задано дату посіву/висадки, кожному тижню автоматично призначається календарний діапазон дат.',
                                '. When a sowing/transplanting date is set, exact calendar date ranges are assigned to every week.',
                                '. Al indicar fecha de siembra o trasplante, cada semana recibe su rango exacto de fechas.'
                            )}
                        </p>
                    </div>
                    <div className="rounded-xl border border-slate-200/90 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/45 p-4 space-y-1.5">
                        <p className="font-bold text-slate-900 dark:text-slate-100">
                            {t('Режим «Без поливу» (підживлення)', 'Non-Irrigated Mode (Topdressing)', 'Modo Sin Riego (Cobertera)')}
                        </p>
                        <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
                            {t(
                                'При вирощуванні без поливу 70% сезонної потреби азоту виноситься в основне внесення, а залишкові 30% N (після вирахування старту) покриваються поверхневим або міжрядним підживленням (аміачна селітра, карбамід, КАС-32, сульфат амонію чи інші добрива з каталогу).',
                                'In non-irrigated cultivation, 70% of seasonal nitrogen is allocated to basic application and the remaining 30% (after starter deduction) is covered via granular or liquid topdressing (ammonium nitrate, urea, UAN-32, ammonium sulfate, etc.).',
                                'En cultivo sin riego, el 70% del N estacional va al abonado de fondo y el 30% restante (tras descontar el arranque) se aplica en cobertera con fertilizantes granulados o líquidos.'
                            )}
                        </p>
                    </div>
                </div>
            </article>

            {/* STAGE 08: Auto-Optimizer, Tanks A/B, Area & Procurement */}
            <article id="meth-08" className="pt-6 border-t border-slate-200 dark:border-slate-800 space-y-4">
                <div className="flex items-baseline gap-3">
                    <span className="font-mono text-sm font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
                        08.
                    </span>
                    <h3 className="text-base sm:text-lg font-bold text-slate-900 dark:text-slate-100">
                        {t(
                            'Автопідбір системи живлення («Оптимум» / «Бюджет»), сумісність і перерахунок на площу',
                            'Auto-Optimizer (“Optimum” / “Budget”), Tank Compatibility & Field Totals',
                            'Auto-Optimizador («Óptimo» / «Presupuesto»), Compatibilidad y Totales'
                        )}
                    </h3>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs sm:text-sm">
                    <div className="rounded-xl border border-slate-200/90 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/45 p-4 space-y-1.5">
                        <p className="font-bold text-slate-900 dark:text-slate-100">
                            {t('Режими автопідбору', 'Auto-Calculation Modes', 'Modos de autocálculo')}
                        </p>
                        <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
                            {t(
                                '«Оптимум» підбирає збалансовану схему з мінімальною похибкою по N, P₂O₅, K₂O, CaO, MgO, віддає перевагу безхлорним стартовим добривам і встановлює аміачну селітру за замовчуванням у фертигації. «Бюджет» додатково допускає хлорвмісні комплексні добрива для мінімізації витрат на гектар. Режим «Пріоритет складу» спершу задіює наявні залишки вашого господарства.',
                                '"Optimum" balances all 5 nutrients while preferring chloride-free starters and ammonium nitrate by default in fertigation. "Budget" also allows lower-cost chloride-containing complexes to minimize cost/ha. "Stock priority" draws from existing farm warehouse inventory first.',
                                '"Óptimo" equilibra los 5 elementos priorizando arranques sin cloro y nitrato de amonio en fertirrigación. "Presupuesto" permite complejos más económicos. "Prioridad de stock" utiliza primero el inventario disponible.'
                            )}
                        </p>
                    </div>

                    <div className="rounded-xl border border-slate-200/90 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/45 p-4 space-y-1.5">
                        <p className="font-bold text-slate-900 dark:text-slate-100">
                            {t('Сумісність та баки A і B', 'Tank A / B Separation & Compatibility', 'Separación en Tanques A / B')}
                        </p>
                        <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
                            {t(
                                'Кальцієві добрива (Ca(NO₃)₂) не можна змішувати в одному маточному баку із сульфатами (K₂SO₄, MgSO₄) та фосфатами (H₃PO₄) через утворення нерозчинного осаду гіпсу і фосфату кальцію. Frai автоматично розподіляє добрива між баками A та B і перевіряє кожну пару за базою сумісності.',
                                'Calcium nitrate must never be mixed in the same concentrated stock tank with sulfates (K₂SO₄, MgSO₄) or phosphoric acid due to insoluble gypsum and calcium phosphate precipitation. Frai separates them into Tank A & Tank B and checks every pair against the compatibility matrix.',
                                'El nitrato de calcio no debe mezclarse en el mismo tanque concentrado con sulfatos o ácido fosfórico por precipitación. Frai los separa en Tanque A y Tanque B y verifica cada par.'
                            )}
                        </p>
                    </div>

                    <div className="rounded-xl border border-slate-200/90 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/45 p-4 space-y-1.5">
                        <p className="font-bold text-slate-900 dark:text-slate-100">
                            {t('Площа, склад і бюджет', 'Field Area, Warehouse & Budget', 'Superficie, Almacén y Presupuesto')}
                        </p>
                        <div className="font-mono text-[11px] sm:text-xs font-semibold text-slate-800 dark:text-slate-200 space-y-1 pt-0.5">
                            <div>{t('Потреба (кг) = Норма (кг/га) × Площа (га)', 'Total (kg) = Rate (kg/ha) × Area (ha)', 'Total (kg) = Dosis (kg/ha) × Área (ha)')}</div>
                            <div>{t('До закупівлі = max(0, Потреба − Склад)', 'To buy = max(0, Total − Stock)', 'A comprar = max(0, Total − Stock)')}</div>
                            <div>{t('Вартість = (Кількість / 1000) × Ціна_за_т', 'Cost = (Qty_kg / 1000) × Price_per_t', 'Coste = (Cant_kg / 1000) × Precio_t')}</div>
                        </div>
                    </div>
                </div>
            </article>
        </section>
    );
};
