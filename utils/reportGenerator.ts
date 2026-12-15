
import type { FormData, CalculationResults, CultureParams, ComplexFertilizer, SpringFertilizer, BasicFertilizerSelections, FertigationManualRates } from '../types';
import {
    calculateAmendmentSuppliedNutrients,
    calculateBasicCarryoverToStarter,
    calculateBasicSuppliedNutrients,
    calculateBasicSurplus,
    calculateFertigationPlan,
    calculateNonIrrigatedNitrogenPlan,
    getAdjustedFertigationNeedsForFullMode,
    getEffectiveAmendmentRateTons,
    getEffectiveAmendmentSuppliedForForm,
    isManualTopdressingMode,
    isNonIrrigatedTopdressingCrop,
    subtractBasicSuppliedFromFertigationNeeds,
} from './fertigationCalculator';
import { getEffectiveSoilUtilization } from './fertigationSettings';
import { AMENDMENTS, SIMPLE_FERTILIZERS } from '../constants';
import { findScheduleKeyForCulture, getCultureDisplayName, getGrowthStageLabel } from './cropReferenceStorage';
import { Language, t, TranslationKey } from '../i18n';
import {
    DB_STORAGE_KEYS,
    INITIAL_PRICE_ITEMS,
    loadCatalogFromStorage,
    loadFromDbStorage,
} from '../data/fertilizerDatabases';
import type { CurrencyCode, FertilizerCatalogItem, FertilizerPriceItem } from '../types';
import { CURRENCY_TO_UAH } from './autoSystemOptimizer';
import {
    addCalendarDays,
    buildMonthlyDeliverySchedule,
    DELIVERY_LEAD_TIME_DAYS,
    parseApplicationAnchorDate,
    type DeliveryApplicationEvent,
    type DeliveryCategoryKey,
} from './deliverySchedule';

declare const XLSX: any;

const normalizeFertLookupKey = (name: string): string =>
    name.trim().toLowerCase().replace(/\s+/g, ' ');

const buildPriceResolver = () => {
    const catalog = loadCatalogFromStorage();
    const priceItems = loadFromDbStorage<FertilizerPriceItem[]>(
        DB_STORAGE_KEYS.PRICES,
        INITIAL_PRICE_ITEMS
    );
    const catalogById = new Map<string, FertilizerCatalogItem>();
    const catalogByNormName = new Map<string, FertilizerCatalogItem>();
    catalog.forEach((c) => {
        catalogById.set(c.id, c);
        catalogByNormName.set(normalizeFertLookupKey(c.name), c);
    });

    const pickBetter = (
        existing: FertilizerPriceItem | undefined,
        next: FertilizerPriceItem
    ): FertilizerPriceItem => {
        if (!existing) return next;
        if (existing.currency !== 'UAH' && next.currency === 'UAH') return next;
        if (existing.currency === next.currency && next.currentPricePerTon < existing.currentPricePerTon) {
            return next;
        }
        return existing;
    };

    const priceById = new Map<string, FertilizerPriceItem>();
    const priceByNormName = new Map<string, FertilizerPriceItem>();
    priceItems.forEach((p) => {
        priceById.set(p.fertilizerId, pickBetter(priceById.get(p.fertilizerId), p));
        const fertName =
            catalogById.get(p.fertilizerId)?.name ||
            (p.fertilizerId.startsWith('custom:') ? p.fertilizerId.slice(7) : '');
        if (fertName) {
            const k = normalizeFertLookupKey(fertName);
            priceByNormName.set(k, pickBetter(priceByNormName.get(k), p));
        }
    });

    const resolvePrice = (
        name: string,
        catalogId?: string
    ): { pricePerTon: number | null; currency: CurrencyCode; category?: DeliveryCategoryKey } => {
        const norm = normalizeFertLookupKey(name);
        const cat = (catalogId ? catalogById.get(catalogId) : undefined) || catalogByNormName.get(norm);
        const customKey = `custom:${name.trim()}`;
        const p =
            (catalogId ? priceById.get(catalogId) : undefined) ||
            (cat ? priceById.get(cat.id) : undefined) ||
            priceById.get(customKey) ||
            priceByNormName.get(norm) ||
            null;
        return {
            pricePerTon: p && p.currentPricePerTon > 0 ? p.currentPricePerTon : null,
            currency: p?.currency || 'UAH',
            category: cat?.category,
        };
    };

    return { resolvePrice };
};

const inferCategoryByElement = (
    el: string,
    fallback: DeliveryCategoryKey = 'other'
): DeliveryCategoryKey => {
    if (el === 'N') return 'nitrogen';
    if (el === 'P2O5') return 'phosphorus';
    if (el === 'K2O') return 'potassium';
    if (el === 'CaO' || el === 'MgO') return 'calcium_magnesium';
    return fallback;
};

const collectDeliveryEventsFromReports = (
    reports: ReportData[],
    lang: Language
): DeliveryApplicationEvent[] => {
    const { resolvePrice } = buildPriceResolver();
    const events: DeliveryApplicationEvent[] = [];

    const pushEvent = (
        name: string,
        fallbackCategory: DeliveryCategoryKey,
        applicationDate: Date,
        quantityKg: number,
        catalogId?: string
    ) => {
        if (!name || isNaN(quantityKg) || quantityKg <= 0.01) return;
        const normName = name.trim();
        const resolved = resolvePrice(normName, catalogId);
        events.push({
            groupKey: catalogId || `name:${normalizeFertLookupKey(normName)}`,
            name: normName,
            categoryKey: resolved.category || fallbackCategory,
            applicationDate,
            quantityKg: Math.round(quantityKg * 10) / 10,
            pricePerTon: resolved.pricePerTon,
            currency: resolved.currency,
        });
    };

    reports.forEach((report) => {
        const {
            formData,
            results,
            cultureParams,
            springFertilizer,
            nitrogenFertilizer,
            potassiumFertilizer,
            complexFertilizer,
            basicFertilizers,
            selectedAmendment,
            springFertilizerRate,
        } = report;
        const area = parseFloat(formData.fieldArea) || 1;
        const anchorDate = parseApplicationAnchorDate(formData.sowingDate);

        if (report.calculationType !== 'fertigation') {
            let basicNeeds = [...results.basic];

            if (selectedAmendment && parseFloat(formData.ph) <= 6.8) {
                const amendmentRateTons = getEffectiveAmendmentRateTons(formData);
                if (amendmentRateTons > 0) {
                    const amendName =
                        AMENDMENTS.find((a) => a.value === selectedAmendment)?.label[lang] ||
                        selectedAmendment;
                    pushEvent(
                        amendName,
                        'amendment',
                        addCalendarDays(anchorDate, -14),
                        amendmentRateTons * 1000 * area
                    );
                    const amendSupplied = calculateAmendmentSuppliedNutrients(
                        selectedAmendment,
                        amendmentRateTons
                    );
                    if (amendSupplied.CaO > 0 || amendSupplied.MgO > 0) {
                        basicNeeds = basicNeeds.map((n) => {
                            if (n.element === 'CaO') return { ...n, norm: Math.max(0, n.norm - amendSupplied.CaO) };
                            if (n.element === 'MgO') return { ...n, norm: Math.max(0, n.norm - amendSupplied.MgO) };
                            return n;
                        });
                    }
                }
            }

            if (complexFertilizer?.enabled && parseFloat(complexFertilizer.rate) > 0) {
                const cName =
                    complexFertilizer.name ||
                    getNormalizedFertName(
                        complexFertilizer.n,
                        complexFertilizer.p2o5,
                        complexFertilizer.k2o,
                        complexFertilizer.cao,
                        complexFertilizer.mg,
                        t('complexFertilizer', lang),
                        lang
                    );
                const r = parseFloat(complexFertilizer.rate);
                pushEvent(cName, 'complex', addCalendarDays(anchorDate, -7), r * area, complexFertilizer.catalogId);
                const sup = {
                    N: r * (parseFloat(complexFertilizer.n || '0') / 100),
                    P2O5: r * (parseFloat(complexFertilizer.p2o5 || '0') / 100),
                    K2O: r * (parseFloat(complexFertilizer.k2o || '0') / 100),
                    CaO: r * (parseFloat(complexFertilizer.cao || '0') / 100),
                    MgO: r * (parseFloat(complexFertilizer.mg || '0') / 100),
                };
                basicNeeds = basicNeeds.map((n) => ({
                    ...n,
                    norm: Math.max(0, n.norm - (sup[n.element as keyof typeof sup] || 0)),
                }));
            }

            Object.keys(basicFertilizers).forEach((el) => {
                const sel = basicFertilizers[el];
                if (sel?.skipBasic) return;
                const fert = SIMPLE_FERTILIZERS[el]?.find((f) => f.value.toString() === sel?.selectedFertilizer);
                const pct = fert ? fert.value : parseFloat(sel?.selectedFertilizer || '0');
                const fertLabel = sel?.fertilizerName || fert?.label[lang];
                const n = basicNeeds.find((bn) => bn.element === el)?.norm || 0;
                const hasManual = Boolean(sel && sel.manualRate !== undefined);
                const rateKgPerHa = hasManual
                    ? Math.max(0, sel.manualRate ?? 0)
                    : pct > 0 && n > 0
                      ? (n / pct) * 100
                      : 0;
                if (pct > 0 && fertLabel && rateKgPerHa > 0) {
                    pushEvent(
                        fertLabel,
                        inferCategoryByElement(el),
                        addCalendarDays(anchorDate, -7),
                        rateKgPerHa * area,
                        sel?.catalogId
                    );
                }
            });
        }

        if (springFertilizer?.enabled && springFertilizerRate && springFertilizerRate > 0) {
            const sName =
                springFertilizer.name ||
                getNormalizedFertName(
                    springFertilizer.n,
                    springFertilizer.p,
                    springFertilizer.k,
                    springFertilizer.ca,
                    springFertilizer.mg,
                    t('springFertilizer', lang),
                    lang
                );
            pushEvent(sName, 'complex', anchorDate, springFertilizerRate * area, springFertilizer.catalogId);
        }

        const isManual = Boolean(report.manualMode);
        const isLegacyRainfedCarrot = isNonIrrigatedTopdressingCrop(results.culture);
        const isNonIrrigated = isManualTopdressingMode(formData);
        if (isNonIrrigated && report.calculationType !== 'basic') {
            if (report.fertigationRates?.topdressingItems !== undefined) {
                report.fertigationRates.topdressingItems.forEach((item) => {
                    const rate = Math.max(0, Number(item.rateKgPerHa ?? 0) || 0);
                    if (rate > 0 && item.fertilizerName) {
                        pushEvent(
                            item.fertilizerName,
                            'nitrogen',
                            addCalendarDays(anchorDate, 21),
                            rate * area,
                            item.catalogId
                        );
                    }
                });
            } else if (isLegacyRainfedCarrot) {
                const nPlan = calculateNonIrrigatedNitrogenPlan(
                    nitrogenFertilizer,
                    isManual || report.fertigationRates !== undefined
                        ? (report.fertigationRates?.nitrogen ?? 0)
                        : undefined
                );
                const nFertName = nPlan.fertilizerId === 'urea' ? t('urea', lang) : t('ammoniumNitrate', lang);
                if (nPlan.physicalRateKgPerHa > 0) {
                    pushEvent(
                        nFertName,
                        'nitrogen',
                        addCalendarDays(anchorDate, 21),
                        nPlan.physicalRateKgPerHa * area,
                        nPlan.fertilizerId
                    );
                }
            }
        }

        const cKey = isNonIrrigated ? undefined : findScheduleKeyForCulture(results.culture);
        if (!isNonIrrigated && cultureParams && report.calculationType !== 'basic') {
            let effectiveFertigationNeeds = results.fertigation;
            if (report.calculationType === 'full') {
                const amendSupplied = getEffectiveAmendmentSuppliedForForm(formData, selectedAmendment);
                const basicSupplied = calculateBasicSuppliedNutrients({
                    basicNeeds: results.basic,
                    formData,
                    selectedAmendment,
                    complexFertilizer,
                    basicFertilizers,
                    manualMode: isManual,
                });
                const dynamicAdjustedFert = getAdjustedFertigationNeedsForFullMode(
                    results.fertigation,
                    results.basic,
                    getEffectiveSoilUtilization(),
                    basicSupplied,
                    formData.soilType
                );
                const basicSurplus = calculateBasicSurplus(results.basic, basicSupplied, amendSupplied);
                effectiveFertigationNeeds = subtractBasicSuppliedFromFertigationNeeds(
                    dynamicAdjustedFert,
                    basicSurplus
                );
            }
            const basicCarryover =
                !isManual && report.calculationType === 'full'
                    ? calculateBasicCarryoverToStarter({
                          basicNeeds: results.basic,
                          formData,
                          selectedAmendment,
                          complexFertilizer,
                          basicFertilizers,
                      })
                    : undefined;
            const { weeklyPlan, totals } = calculateFertigationPlan({
                initialNeeds: effectiveFertigationNeeds,
                cultureKey: cKey,
                cultureParams,
                springFertilizer,
                nitrogenFertilizer,
                potassiumFertilizer,
                manualRate: springFertilizerRate,
                basicCarryover,
                manualFertigationRates: isManual ? (report.fertigationRates || {}) : report.fertigationRates,
                manualMode: isManual,
            });
            const kName =
                potassiumFertilizer === 'potassium-nitrate'
                    ? t('potassiumNitrate', lang)
                    : t('potassiumSulfate', lang);
            const kId =
                potassiumFertilizer === 'potassium-nitrate' ? 'potassium-nitrate' : 'potassium-sulfate';
            const nId = nitrogenFertilizer === 'urea' ? 'urea' : 'ammonium-nitrate';
            const fertDefs: { name: string; id: string; cat: DeliveryCategoryKey }[] = [
                { name: nitrogenFertilizer === 'urea' ? t('urea', lang) : t('ammoniumNitrate', lang), id: nId, cat: 'nitrogen' },
                { name: t('phosphoricAcid', lang), id: 'phosphoric-acid', cat: 'phosphorus' },
                { name: kName, id: kId, cat: 'potassium' },
                { name: t('calciumNitrate', lang), id: 'calcium-nitrate', cat: 'calcium_magnesium' },
                { name: t('magnesiumSulfate', lang), id: 'magnesium-sulfate', cat: 'calcium_magnesium' },
            ];

            if (weeklyPlan.length > 0) {
                weeklyPlan.forEach((w) => {
                    const weekDate = addCalendarDays(anchorDate, (w.week - 1) * 7);
                    [w.nitrogen, w.phosphorus, w.potassium, w.calcium, w.magnesium].forEach((v, i) => {
                        if (v > 0) {
                            pushEvent(fertDefs[i].name, fertDefs[i].cat, weekDate, v * area, fertDefs[i].id);
                        }
                    });
                });
            } else {
                [totals.nitrogen, totals.phosphorus, totals.potassium, totals.calcium, totals.magnesium].forEach(
                    (v, i) => {
                        if (v > 0) {
                            pushEvent(fertDefs[i].name, fertDefs[i].cat, anchorDate, v * area, fertDefs[i].id);
                        }
                    }
                );
            }
        }
    });

    return events;
};

const generateDeliveryScheduleSheet = (reports: ReportData[], lang: Language) => {
    const loc: 'uk' | 'en' | 'es' = lang === 'uk' ? 'uk' : lang === 'es' ? 'es' : 'en';
    const events = collectDeliveryEventsFromReports(reports, lang);
    const schedule = buildMonthlyDeliverySchedule(events, loc, {
        deductStock: false,
        leadDays: DELIVERY_LEAD_TIME_DAYS,
    });

    const aoa: any[][] = [];
    addCorporateHeader(
        aoa,
        loc === 'uk'
            ? 'ГРАФІК ПОСТАВОК ДОБРИВ ПО МІСЯЦЯХ (−30 ДНІВ ДО ВНЕСЕННЯ)'
            : loc === 'es'
              ? 'CRONOGRAMA DE ENTREGAS POR MES (−30 DÍAS ANTES DE LA APLICACIÓN)'
              : 'MONTHLY FERTILIZER DELIVERY SCHEDULE (−30 DAYS BEFORE APPLICATION)'
    );

    const headers =
        loc === 'uk'
            ? [
                  'Місяць поставки',
                  'Строк поставки (−30 дн.)',
                  'Вид добрива',
                  'Назва добрива',
                  'Кількість, кг',
                  'Кількість, т',
                  'Ціна за 1 т',
                  'Валюта',
                  'Орієнтовна вартість, ₴',
                  'Планова дата внесення',
              ]
            : [
                  'Delivery Month',
                  'Delivery Deadline (−30d)',
                  'Fertilizer Type',
                  'Fertilizer Name',
                  'Quantity, kg',
                  'Quantity, t',
                  'Price / t',
                  'Currency',
                  'Estimated Cost, UAH',
                  'Planned Application Date',
              ];
    aoa.push(headers);

    let grandCostUah = 0;

    schedule.months.forEach((mGroup) => {
        let monthCostUah = 0;
        mGroup.items.forEach((item) => {
            const costUah =
                item.estimatedCost !== null
                    ? Math.round(item.estimatedCost * (CURRENCY_TO_UAH[item.currency] || 1))
                    : '';
            if (typeof costUah === 'number') monthCostUah += costUah;
            aoa.push([
                mGroup.monthLabel,
                item.deliveryDeadlineLabel,
                item.categoryLabel,
                item.name,
                item.quantityKg,
                item.quantityTons,
                item.pricePerTon !== null ? item.pricePerTon : '',
                item.currency,
                costUah,
                item.applicationPeriodLabel,
            ]);
        });
        grandCostUah += monthCostUah;
        aoa.push([
            loc === 'uk' ? `Разом за ${mGroup.monthLabel}` : `Subtotal ${mGroup.monthLabel}`,
            '',
            '',
            '',
            mGroup.totalKg,
            mGroup.totalTons,
            '',
            'UAH',
            monthCostUah > 0 ? monthCostUah : '',
            '',
        ]);
    });

    if (schedule.months.length > 0) {
        aoa.push([]);
        aoa.push([
            loc === 'uk' ? 'УСЬОГО ЗА СЕЗОН' : 'SEASON TOTAL',
            '',
            '',
            '',
            schedule.grandTotalKg,
            Math.round((schedule.grandTotalKg / 1000) * 1000) / 1000,
            '',
            'UAH',
            grandCostUah > 0 ? grandCostUah : '',
            '',
        ]);
    }

    const ws = XLSX.utils.aoa_to_sheet(aoa);
    ws['!cols'] = [
        { wch: 22 },
        { wch: 24 },
        { wch: 24 },
        { wch: 32 },
        { wch: 15 },
        { wch: 13 },
        { wch: 14 },
        { wch: 9 },
        { wch: 22 },
        { wch: 24 },
    ];
    ws['!merges'] = getMergesForHeader(0);
    return ws;
};

export interface ReportData {
    formData: FormData;
    results: CalculationResults;
    calculationType: 'basic' | 'fertigation' | 'full';
    cultureParams: CultureParams;
    springFertilizer: SpringFertilizer;
    nitrogenFertilizer: string;
    potassiumFertilizer?: string;
    complexFertilizer: ComplexFertilizer;
    basicFertilizers: BasicFertilizerSelections;
    selectedAmendment: string;
    springFertilizerRate: number | null;
    fertigationRates?: FertigationManualRates;
    manualMode?: boolean;
    lang: Language;
}

const getWeekDateRangeText = (sowingDateStr: string, week: number): string => {
    const sowingDate = sowingDateStr ? new Date(sowingDateStr) : new Date();
    const startDate = new Date(sowingDate);
    startDate.setDate(startDate.getDate() + (week - 1) * 7);
    const endDate = new Date(startDate);
    endDate.setDate(endDate.getDate() + 6);
    return `${startDate.toLocaleDateString('default', { day: '2-digit', month: '2-digit' })}-${endDate.toLocaleDateString('default', { day: '2-digit', month: '2-digit' })}`;
}

const getIdentifiedComplexName = (n: string, p: string, k: string, ca: string, mg: string, lang: Language): string | null => {
    const clear = (val: string) => Math.round(parseFloat(val || '0')).toString();
    const [cN, cP, cK] = [clear(n), clear(p), clear(k)];
    if (cN === '16' && cP === '16' && cK === '16') return t('nitroammophoskaButton', lang);
    if (cN === '2' && cP === '2' && cK === '1') return t('chickenManureButton', lang);
    if (cN === '11' && cP === '11' && cK === '21') return t('yaraMilaButton', lang);
    if (cN === '12' && cP === '12' && cK === '17') return t('rosafertButton', lang);
    if (cN === '9' && cP === '25' && cK === '25') return t('diammophoskaButton', lang);
    return null;
};

const getNormalizedFertName = (n: string, p: string, k: string, ca: string, mg: string, defaultType: string, lang: Language): string => {
    const numN = Math.round(parseFloat(n || '0'));
    const numP = Math.round(parseFloat(p || '0'));
    const numK = Math.round(parseFloat(k || '0'));
    const idName = getIdentifiedComplexName(n, p, k, ca, mg, lang);
    const comp = `N${numN}-P${numP}-K${numK}`;
    return idName ? `${idName} (${comp})` : `${defaultType} ${comp}`;
};

const addCorporateHeader = (aoa: any[][], title: string) => {
    aoa.push(["HARVEST CONSULTING - АГРОХІМІЧНИЙ СЕРВІС"]);
    aoa.push(["Професійні системи живлення овочевих культур"]);
    aoa.push(["Контакти: lashyn.aleksandr@gmail.com | +38 (068) 556-84-49"]);
    aoa.push([]); 
    aoa.push(["-------------------------------------------------------------------------------------------------"]);
    aoa.push([title.toUpperCase()]);
    aoa.push(["-------------------------------------------------------------------------------------------------"]);
    aoa.push([]); 
};

const getMergesForHeader = (startRow: number) => [
    { s: { r: startRow, c: 0 }, e: { r: startRow, c: 8 } },
    { s: { r: startRow + 1, c: 0 }, e: { r: startRow + 1, c: 8 } },
    { s: { r: startRow + 2, c: 0 }, e: { r: startRow + 2, c: 8 } },
    { s: { r: startRow + 4, c: 0 }, e: { r: startRow + 4, c: 8 } },
    { s: { r: startRow + 5, c: 0 }, e: { r: startRow + 5, c: 8 } },
    { s: { r: startRow + 6, c: 0 }, e: { r: startRow + 6, c: 8 } }
];

export const generateTxtReport = (data: ReportData): string => {
    const { formData, results, calculationType, complexFertilizer, lang } = data;
    const cultureName = getCultureDisplayName(formData.culture, lang);
    let report = `==================================================\n   HarvestConsulting\n==================================================\n\n   ${t('resultsTitle', lang, { cultureName })}\n\n`;
    if (calculationType !== 'fertigation') {
        report += `---------- ${t('basicApplicationSection', lang)} ----------\n`;
        if (complexFertilizer?.enabled && parseFloat(complexFertilizer.rate) > 0) {
            const fertLabel = complexFertilizer.name || getNormalizedFertName(complexFertilizer.n, complexFertilizer.p2o5, complexFertilizer.k2o, complexFertilizer.cao, complexFertilizer.mg, t('complexFertilizer', lang), lang);
            report += `${fertLabel}: ${complexFertilizer.rate} kg/ha\n`;
        }
    }
    return report;
};

const addValueToProcurement = (procurement: Record<string, number>, key: string, value: number) => {
    if (!key || isNaN(value) || value <= 0) return;
    const normKey = key.trim();
    procurement[normKey] = (procurement[normKey] || 0) + value;
};

const generateSummarySheet = (reports: ReportData[], lang: Language) => {
    const preSeasonTotals: Record<string, number> = {};
    const monthlyTotals: Record<string, Record<string, number>> = {};
    
    // 1. Objects Overview Table Data
    const objectsOverview = reports.map((r, i) => ({
        "№": i + 1,
        [t('fieldNameLabel', lang)]: r.formData.fieldName || `Поле ${i + 1}`,
        [t('cultureLabel', lang)]: getCultureDisplayName(r.formData.culture, lang),
        [t('hybridNameLabel', lang)]: r.formData.hybridName || '',
        [t('fieldAreaLabel', lang)]: parseFloat(r.formData.fieldArea || '1'),
        "pH": r.formData.ph,
        "N": r.formData.nitrogenAnalysis,
        "P2O5": r.formData.phosphorus,
        "K2O": r.formData.potassium,
        "CaO": r.formData.calcium,
        "MgO": r.formData.magnesium
    }));

    reports.forEach(report => {
        const { formData, results, cultureParams, springFertilizer, nitrogenFertilizer, potassiumFertilizer, complexFertilizer, basicFertilizers, selectedAmendment, springFertilizerRate } = report;
        const area = parseFloat(formData.fieldArea) || 1;
        
        if (complexFertilizer?.enabled && parseFloat(complexFertilizer.rate) > 0) {
            const cName = complexFertilizer.name || getNormalizedFertName(complexFertilizer.n, complexFertilizer.p2o5, complexFertilizer.k2o, complexFertilizer.cao, complexFertilizer.mg, t('complexFertilizer', lang), lang);
            addValueToProcurement(preSeasonTotals, cName, parseFloat(complexFertilizer.rate) * area);
        }
        if (springFertilizer?.enabled && springFertilizerRate && springFertilizerRate > 0) {
            const sName = springFertilizer.name || getNormalizedFertName(springFertilizer.n, springFertilizer.p, springFertilizer.k, springFertilizer.ca, springFertilizer.mg, t('springFertilizer', lang), lang);
            addValueToProcurement(preSeasonTotals, sName, springFertilizerRate * area);
        }

        let basicNeeds = [...results.basic];
        
        if (selectedAmendment && parseFloat(formData.ph) <= 6.8) {
            const amendmentRateTons = getEffectiveAmendmentRateTons(formData);
            if (amendmentRateTons > 0) {
                addValueToProcurement(preSeasonTotals, AMENDMENTS.find(a => a.value === selectedAmendment)?.label[lang] || selectedAmendment, amendmentRateTons * 1000 * area);
                const amendSupplied = calculateAmendmentSuppliedNutrients(selectedAmendment, amendmentRateTons);
                if (amendSupplied.CaO > 0 || amendSupplied.MgO > 0) {
                    basicNeeds = basicNeeds.map(n => {
                        if (n.element === 'CaO') return { ...n, norm: Math.max(0, n.norm - amendSupplied.CaO) };
                        if (n.element === 'MgO') return { ...n, norm: Math.max(0, n.norm - amendSupplied.MgO) };
                        return n;
                    });
                }
            }
        }

        if (complexFertilizer?.enabled && parseFloat(complexFertilizer.rate) > 0) {
            const r = parseFloat(complexFertilizer.rate);
            const sup = { 
                'N': r * (parseFloat(complexFertilizer.n||'0')/100),
                'P2O5': r * (parseFloat(complexFertilizer.p2o5||'0')/100), 
                'K2O': r * (parseFloat(complexFertilizer.k2o||'0')/100), 
                'CaO': r * (parseFloat(complexFertilizer.cao||'0')/100), 
                'MgO': r * (parseFloat(complexFertilizer.mg||'0')/100) 
            };
            basicNeeds = basicNeeds.map(n => ({ ...n, norm: Math.max(0, n.norm - (sup[n.element as keyof typeof sup] || 0)) }));
        }

        Object.keys(basicFertilizers).forEach(el => {
            const sel = basicFertilizers[el];
            if (sel?.skipBasic) return;
            const fert = SIMPLE_FERTILIZERS[el]?.find(f => f.value.toString() === sel?.selectedFertilizer);
            const pct = fert ? fert.value : parseFloat(sel?.selectedFertilizer || '0');
            const fertLabel = sel?.fertilizerName || fert?.label[lang];
            const n = basicNeeds.find(n => n.element === el)?.norm || 0;
            const hasManual = Boolean(sel && sel.manualRate !== undefined);
            const rateKgPerHa = hasManual
                ? Math.max(0, sel.manualRate ?? 0)
                : (pct > 0 && n > 0 ? (n / pct) * 100 : 0);
            if (pct > 0 && fertLabel && rateKgPerHa > 0) {
                addValueToProcurement(preSeasonTotals, fertLabel, rateKgPerHa * area);
            }
        });

        const isManual = Boolean(report.manualMode);
        const isLegacyRainfedCarrot = isNonIrrigatedTopdressingCrop(results.culture);
        const isNonIrrigated = isManualTopdressingMode(formData);
        if (isNonIrrigated && report.calculationType !== 'basic') {
            if (report.fertigationRates?.topdressingItems !== undefined) {
                report.fertigationRates.topdressingItems.forEach((item) => {
                    const rate = Math.max(0, Number(item.rateKgPerHa ?? 0) || 0);
                    if (rate > 0 && item.fertilizerName) {
                        addValueToProcurement(preSeasonTotals, item.fertilizerName, rate * area);
                    }
                });
            } else if (isLegacyRainfedCarrot) {
                const nPlan = calculateNonIrrigatedNitrogenPlan(
                    nitrogenFertilizer,
                    isManual || report.fertigationRates !== undefined
                        ? (report.fertigationRates?.nitrogen ?? 0)
                        : undefined
                );
                const nFertName = nPlan.fertilizerId === 'urea' ? t('urea', lang) : t('ammoniumNitrate', lang);
                if (nPlan.physicalRateKgPerHa > 0) {
                    addValueToProcurement(preSeasonTotals, nFertName, nPlan.physicalRateKgPerHa * area);
                }
            }
        }

        const cKey = isNonIrrigated ? undefined : findScheduleKeyForCulture(results.culture);
        if (!isNonIrrigated && cultureParams && report.calculationType !== 'basic') {
            let effectiveFertigationNeeds = results.fertigation;
            if (report.calculationType === 'full') {
                const amendSupplied = getEffectiveAmendmentSuppliedForForm(formData, selectedAmendment);
                const basicSupplied = calculateBasicSuppliedNutrients({
                    basicNeeds: results.basic,
                    formData,
                    selectedAmendment,
                    complexFertilizer,
                    basicFertilizers,
                    manualMode: isManual,
                });
                const dynamicAdjustedFert = getAdjustedFertigationNeedsForFullMode(
                    results.fertigation,
                    results.basic,
                    getEffectiveSoilUtilization(),
                    basicSupplied,
                    formData.soilType
                );
                const basicSurplus = calculateBasicSurplus(results.basic, basicSupplied, amendSupplied);
                effectiveFertigationNeeds = subtractBasicSuppliedFromFertigationNeeds(
                    dynamicAdjustedFert,
                    basicSurplus
                );
            }
            const basicCarryover = !isManual && report.calculationType === 'full'
                ? calculateBasicCarryoverToStarter({
                    basicNeeds: results.basic,
                    formData,
                    selectedAmendment,
                    complexFertilizer,
                    basicFertilizers,
                })
                : undefined;
            const { weeklyPlan, totals } = calculateFertigationPlan({
                initialNeeds: effectiveFertigationNeeds,
                cultureKey: cKey,
                cultureParams,
                springFertilizer,
                nitrogenFertilizer,
                potassiumFertilizer,
                manualRate: springFertilizerRate,
                basicCarryover,
                manualFertigationRates: isManual ? (report.fertigationRates || {}) : report.fertigationRates,
                manualMode: isManual,
            });
            const kName = potassiumFertilizer === 'potassium-nitrate' ? t('potassiumNitrate', lang) : t('potassiumSulfate', lang);
            const fNames = [nitrogenFertilizer === 'urea' ? t('urea', lang) : t('ammoniumNitrate', lang), t('phosphoricAcid', lang), kName, t('calciumNitrate', lang), t('magnesiumSulfate', lang)];
            if (weeklyPlan.length > 0) {
                const baseDate = formData.sowingDate ? new Date(formData.sowingDate) : new Date();
                weeklyPlan.forEach(w => {
                    const monthIndex = new Date(baseDate.getTime() + (w.week-1)*7*24*60*60*1000).getMonth();
                    const m = t(`month_${monthIndex}` as TranslationKey, lang);
                    [w.nitrogen, w.phosphorus, w.potassium, w.calcium, w.magnesium].forEach((v, i) => {
                        if (v > 0) {
                            if (!monthlyTotals[fNames[i]]) monthlyTotals[fNames[i]] = {};
                            monthlyTotals[fNames[i]][m] = (monthlyTotals[fNames[i]][m] || 0) + v * area;
                        }
                    });
                });
            } else {
                [totals.nitrogen, totals.phosphorus, totals.potassium, totals.calcium, totals.magnesium].forEach((v, i) => {
                    if (v > 0) {
                        addValueToProcurement(preSeasonTotals, fNames[i], v * area);
                    }
                });
            }
        }
    });

    const preData = Object.entries(preSeasonTotals).map(([name, totalVal]) => ({ 
        [t('fertilizerNameHeader', lang)]: name, 
        [t('totalNeededKgHeader', lang)]: parseFloat(totalVal.toFixed(1)),
        "Unit": "kg"
    }));

    const months = [...new Set(Object.values(monthlyTotals).flatMap(m => Object.keys(m)))].sort((a,b) => {
        const o = Array.from({length:12}, (_,i)=>t(`month_${i}` as TranslationKey, lang));
        return o.indexOf(a) - o.indexOf(b);
    });
    
    const monData = Object.keys(monthlyTotals).sort().map(f => {
        const row: any = { [t('fertilizerNameHeader', lang)]: f };
        let s = 0;
        months.forEach(m => { 
            const v = monthlyTotals[f][m] || 0; 
            row[m] = v > 0 ? parseFloat(v.toFixed(1)) : ''; 
            s += v; 
        });
        row[t('totalLabel', lang)] = parseFloat(s.toFixed(1));
        row["Unit"] = "kg";
        return row;
    });

    let aoa: any[][] = [];
    addCorporateHeader(aoa, t('summarySheet', lang));
    
    const ws = XLSX.utils.aoa_to_sheet(aoa);
    let currentLastRow = aoa.length;

    // Add Objects Overview
    XLSX.utils.sheet_add_aoa(ws, [["I. ОГЛЯД ОБ'ЄКТІВ ТА АНАЛІЗІВ"]], { origin: `A${currentLastRow + 1}` });
    XLSX.utils.sheet_add_json(ws, objectsOverview, { origin: `A${currentLastRow + 2}`, skipHeader: false });
    currentLastRow += objectsOverview.length + 5;

    // Add Pre-season
    XLSX.utils.sheet_add_aoa(ws, [["II. ПОТРЕБА В ДОБРИВАХ (ОСНОВНЕ ТА СТАРТОВЕ ВНЕСЕННЯ)"]], { origin: `A${currentLastRow}` });
    XLSX.utils.sheet_add_json(ws, preData, { origin: `A${currentLastRow + 1}`, skipHeader: false });
    currentLastRow += preData.length + 4;

    // Add Monthly
    XLSX.utils.sheet_add_aoa(ws, [["III. ПОМІСЯЧНИЙ ГРАФІК ЗАКУПІВЕЛЬ (ФЕРТИГАЦІЯ)"]], { origin: `A${currentLastRow}` });
    XLSX.utils.sheet_add_json(ws, monData, { origin: `A${currentLastRow + 1}`, skipHeader: false });
    
    ws['!cols'] = [
        { wch: 40 }, // A
        { wch: 20 }, // B
        ...months.map(() => ({ wch: 12 })),
        { wch: 15 }, 
        { wch: 8 }
    ];
    ws['!merges'] = getMergesForHeader(0);
    return ws;
};

const generateDetailsSheet = (reports: ReportData[], lang: Language) => {
    let aoa: any[][] = [];
    addCorporateHeader(aoa, t('detailsSheet', lang));
    
    reports.forEach((report, idx) => {
        const { formData, results, cultureParams, springFertilizer, nitrogenFertilizer, potassiumFertilizer, complexFertilizer, basicFertilizers, selectedAmendment, springFertilizerRate } = report;
        const area = parseFloat(formData.fieldArea) || 1;
        const cultureName = getCultureDisplayName(formData.culture, lang);

        if (idx > 0) { 
            aoa.push([]);
            aoa.push(["================================================================================================="]);
            aoa.push([]); 
        }
        
        aoa.push([`ОБ'ЄКТ №${idx + 1}: ${formData.fieldName || 'ПОЛЕ'}`.toUpperCase()]);
        aoa.push([`${t('cultureLabel', lang)}: ${cultureName}`, `${t('fieldAreaLabel', lang)}: ${area} ha`, `${t('plannedYieldLabel', lang)}: ${formData.plannedYield} t/ha`]);
        aoa.push([`Дані аналізу: pH=${formData.ph}, ЄКО=${formData.cec}, N=${formData.nitrogenAnalysis}, P2O5=${formData.phosphorus}, K2O=${formData.potassium}, CaO=${formData.calcium}, MgO=${formData.magnesium}`]);
        
        if (report.calculationType !== 'fertigation') {
            aoa.push([]);
            aoa.push([`[1] ${t('basicApplicationSection', lang).toUpperCase()}`]);
            aoa.push(["-------------------------------------------------------------------------------------------------"]);
            aoa.push([t('fertilizerTypeHeader', lang), t('fertilizerNameCompositionHeader', lang), `${t('applicationRate', lang)} (kg/ha)`, `${t('totalLabel', lang)} (kg)`]);
            
            let needs = [...results.basic];
            
            if (selectedAmendment && parseFloat(formData.ph) <= 6.8) {
                const amendmentRateTons = getEffectiveAmendmentRateTons(formData);
                if (amendmentRateTons > 0) {
                    const r = amendmentRateTons * 1000;
                    aoa.push([t('amendmentLabel', lang), AMENDMENTS.find(a => a.value === selectedAmendment)?.label[lang] || selectedAmendment, r, r * area]);
                    const amendSupplied = calculateAmendmentSuppliedNutrients(selectedAmendment, amendmentRateTons);
                    if (amendSupplied.CaO > 0 || amendSupplied.MgO > 0) {
                        needs = needs.map(n => {
                            if (n.element === 'CaO') return { ...n, norm: Math.max(0, n.norm - amendSupplied.CaO) };
                            if (n.element === 'MgO') return { ...n, norm: Math.max(0, n.norm - amendSupplied.MgO) };
                            return n;
                        });
                    }
                }
            }

            if (complexFertilizer?.enabled && parseFloat(complexFertilizer.rate) > 0) {
                const n = complexFertilizer.name || getNormalizedFertName(complexFertilizer.n, complexFertilizer.p2o5, complexFertilizer.k2o, complexFertilizer.cao, complexFertilizer.mg, t('complexFertilizer', lang), lang);
                const r = parseFloat(complexFertilizer.rate);
                aoa.push([t('complexFertilizer', lang), n, r, r * area]);
                const sup = { 
                    'P2O5': r * (parseFloat(complexFertilizer.p2o5||'0')/100), 
                    'K2O': r * (parseFloat(complexFertilizer.k2o||'0')/100), 
                    'CaO': r * (parseFloat(complexFertilizer.cao||'0')/100), 
                    'MgO': r * (parseFloat(complexFertilizer.mg||'0')/100) 
                };
                needs = needs.map(n => ({ ...n, norm: Math.max(0, n.norm - (sup[n.element as keyof typeof sup] || 0)) }));
            }
            
            needs.filter(n => n.element !== 'Меліорант').forEach(n => {
                const sel = basicFertilizers[n.element];
                if (sel?.skipBasic) return;
                const f = SIMPLE_FERTILIZERS[n.element]?.find(f => f.value.toString() === sel?.selectedFertilizer);
                const pct = f ? f.value : parseFloat(sel?.selectedFertilizer || '0');
                const fertLabel = sel?.fertilizerName ? `${sel.fertilizerName} (${pct}%)` : f?.label[lang];
                const hasManual = Boolean(sel && sel.manualRate !== undefined);
                const r = hasManual
                    ? Math.max(0, sel.manualRate ?? 0)
                    : (pct > 0 && n.norm > 0 ? (n.norm / pct) * 100 : 0);
                if (pct > 0 && fertLabel && r > 0) {
                    aoa.push([`${t('fertilizerLabel', lang)} (${n.element})`, fertLabel, parseFloat(r.toFixed(1)), parseFloat((r * area).toFixed(1))]);
                }
            });

            if (report.calculationType === 'basic' && springFertilizer?.enabled && springFertilizerRate && springFertilizerRate > 0) {
                const sName = springFertilizer.name || getNormalizedFertName(springFertilizer.n, springFertilizer.p, springFertilizer.k, springFertilizer.ca, springFertilizer.mg, t('springFertilizer', lang), lang);
                aoa.push([t('springFertilizer', lang), sName, springFertilizerRate, parseFloat((springFertilizerRate * area).toFixed(1))]);
            }
        }

        if (report.calculationType !== 'basic') {
            const isManualDetails = Boolean(report.manualMode);
            const isLegacyRainfedCarrot = isNonIrrigatedTopdressingCrop(results.culture);
            const isNonIrrigated = isManualTopdressingMode(formData);
            const sectionHeading = isNonIrrigated
                ? lang === 'uk'
                    ? 'ПІДЖИВЛЕННЯ (БЕЗ ПОЛИВУ)'
                    : lang === 'es'
                      ? 'ABONADO DE COBERTERA (SIN RIEGO)'
                      : 'TOPDRESSING (NON-IRRIGATED)'
                : t('fertigationProgramSection', lang).toUpperCase();
            aoa.push([]);
            aoa.push([`[2] ${sectionHeading}`]);
            aoa.push(["-------------------------------------------------------------------------------------------------"]);
            if (springFertilizer?.enabled && springFertilizerRate && springFertilizerRate > 0) {
                const n = springFertilizer.name || getNormalizedFertName(springFertilizer.n, springFertilizer.p, springFertilizer.k, springFertilizer.ca, springFertilizer.mg, t('springFertilizer', lang), lang);
                aoa.push([t('springFertilizer', lang), n, springFertilizerRate, springFertilizerRate * area]);
                aoa.push([]);
            }
            if (isNonIrrigated) {
                if (report.fertigationRates?.topdressingItems !== undefined) {
                    const validItems = report.fertigationRates.topdressingItems.filter(
                        (item) => (Number(item.rateKgPerHa ?? 0) || 0) > 0
                    );
                    if (validItems.length > 0) {
                        const stageCol = lang === 'uk' ? 'Підживлення' : lang === 'es' ? 'Cobertera' : 'Topdressing';
                        validItems.forEach((item) => {
                            const rate = Number(item.rateKgPerHa ?? 0) || 0;
                            const comp = item.composition || { n: 0, p2o5: 0, k2o: 0, cao: 0, mgo: 0 };
                            const parts: string[] = [];
                            if (comp.n > 0) parts.push(`N ${comp.n}%`);
                            if (comp.p2o5 > 0) parts.push(`P2O5 ${comp.p2o5}%`);
                            if (comp.k2o > 0) parts.push(`K2O ${comp.k2o}%`);
                            if (comp.cao > 0) parts.push(`CaO ${comp.cao}%`);
                            if (comp.mgo > 0) parts.push(`MgO ${comp.mgo}%`);
                            const nameWithComp = parts.length > 0 ? `${item.fertilizerName} (${parts.join(', ')})` : item.fertilizerName;
                            aoa.push([
                                stageCol,
                                nameWithComp,
                                parseFloat(rate.toFixed(1)),
                                parseFloat((rate * area).toFixed(1)),
                            ]);
                        });
                        aoa.push([]);
                    }
                } else if (isLegacyRainfedCarrot) {
                    const nPlan = calculateNonIrrigatedNitrogenPlan(
                        nitrogenFertilizer,
                        isManualDetails || report.fertigationRates !== undefined
                            ? (report.fertigationRates?.nitrogen ?? 0)
                            : undefined
                    );
                    const nFertName = nPlan.fertilizerId === 'urea' ? t('urea', lang) : t('ammoniumNitrate', lang);
                    if (nPlan.physicalRateKgPerHa > 0) {
                        aoa.push([
                            t('nonIrrigatedTopdressingHeader', lang),
                            `${nFertName} (${nPlan.activeNitrogenKgPerHa} kg/ha N)`,
                            nPlan.physicalRateKgPerHa,
                            parseFloat((nPlan.physicalRateKgPerHa * area).toFixed(1)),
                        ]);
                        aoa.push([]);
                    }
                }
            }
            const cK = isNonIrrigated ? undefined : findScheduleKeyForCulture(results.culture);
            if (!isNonIrrigated && cultureParams) {
                let effectiveFertigationNeeds = results.fertigation;
                if (report.calculationType === 'full') {
                    const amendSupplied = getEffectiveAmendmentSuppliedForForm(formData, selectedAmendment);
                    const basicSupplied = calculateBasicSuppliedNutrients({
                        basicNeeds: results.basic,
                        formData,
                        selectedAmendment,
                        complexFertilizer,
                        basicFertilizers,
                        manualMode: isManualDetails,
                    });
                    const dynamicAdjustedFert = getAdjustedFertigationNeedsForFullMode(
                        results.fertigation,
                        results.basic,
                        getEffectiveSoilUtilization(),
                        basicSupplied,
                        formData.soilType
                    );
                    const basicSurplus = calculateBasicSurplus(results.basic, basicSupplied, amendSupplied);
                    effectiveFertigationNeeds = subtractBasicSuppliedFromFertigationNeeds(
                        dynamicAdjustedFert,
                        basicSurplus
                    );
                }
                const basicCarryover = !isManualDetails && report.calculationType === 'full'
                    ? calculateBasicCarryoverToStarter({
                        basicNeeds: results.basic,
                        formData,
                        selectedAmendment,
                        complexFertilizer,
                        basicFertilizers,
                    })
                    : undefined;
                const { weeklyPlan, totals } = calculateFertigationPlan({
                    initialNeeds: effectiveFertigationNeeds,
                    cultureKey: cK,
                    cultureParams,
                    springFertilizer,
                    nitrogenFertilizer,
                    potassiumFertilizer,
                    manualRate: springFertilizerRate,
                    basicCarryover,
                    manualFertigationRates: isManualDetails ? (report.fertigationRates || {}) : report.fertigationRates,
                    manualMode: isManualDetails,
                });
                const kName = potassiumFertilizer === 'potassium-nitrate' ? t('potassiumNitrate', lang) : t('potassiumSulfate', lang);
                const fNs = [nitrogenFertilizer === 'urea' ? t('urea', lang) : t('ammoniumNitrate', lang), t('phosphoricAcid', lang), kName, t('calciumNitrate', lang), t('magnesiumSulfate', lang)];
                
                const stageColHeader =
                    lang === 'uk'
                        ? 'Фаза розвитку'
                        : lang === 'es'
                          ? 'Fase de desarrollo'
                          : 'Growth stage';
                aoa.push([stageColHeader, t('week', lang), t('dateRangeHeader', lang), ...fNs.map(n => `${n} (kg/ha)`)]);
                weeklyPlan.forEach(w => {
                    const row: (string | number)[] = [
                        getGrowthStageLabel(w.phase, lang),
                        w.week,
                        getWeekDateRangeText(formData.sowingDate, w.week),
                    ];
                    [w.nitrogen, w.phosphorus, w.potassium, w.calcium, w.magnesium].forEach(v => row.push(v > 0 ? parseFloat(v.toFixed(1)) : ''));
                    aoa.push(row);
                });
                aoa.push(["-------------------------------------------------------------------------------------------------"]);
                aoa.push([t('totalLabel', lang), '', '', parseFloat(totals.nitrogen.toFixed(1)), parseFloat(totals.phosphorus.toFixed(1)), parseFloat(totals.potassium.toFixed(1)), parseFloat(totals.calcium.toFixed(1)), parseFloat(totals.magnesium.toFixed(1))]);
                aoa.push([`${t('totalLabel', lang)} на всю площу (${area} ha), kg`, '', '', parseFloat((totals.nitrogen * area).toFixed(1)), parseFloat((totals.phosphorus * area).toFixed(1)), parseFloat((totals.potassium * area).toFixed(1)), parseFloat((totals.calcium * area).toFixed(1)), parseFloat((totals.magnesium * area).toFixed(1))]);
            }
        }
    });

    const ws = XLSX.utils.aoa_to_sheet(aoa);
    ws['!cols'] = [{ wch: 28 }, { wch: 16 }, { wch: 26 }, { wch: 15 }, { wch: 15 }, { wch: 15 }, { wch: 15 }, { wch: 15 }, { wch: 15 }];
    ws['!merges'] = getMergesForHeader(0);
    return ws;
};

export const generateXlsxReport = (reports: ReportData[], lang: Language) => {
    try {
        const wb = XLSX.utils.book_new();
        const deliverySheetName =
            lang === 'uk'
                ? 'Графік поставок (-30 дн.)'
                : lang === 'es'
                  ? 'Entregas (-30 d.)'
                  : 'Delivery Schedule (-30d)';
        XLSX.utils.book_append_sheet(wb, generateDeliveryScheduleSheet(reports, lang), deliverySheetName);
        XLSX.utils.book_append_sheet(wb, generateSummarySheet(reports, lang), t('summarySheet', lang));
        XLSX.utils.book_append_sheet(wb, generateDetailsSheet(reports, lang), t('detailsSheet', lang));
        
        // Metadata
        wb.Props = {
            Title: "Fertilizer Plan - Harvest Consulting",
            Author: "Harvest Consulting",
            CreatedDate: new Date()
        };
        
        XLSX.writeFile(wb, "HarvestConsulting_Fertilizer_Plan.xlsx");
    } catch (e) { console.error(e); alert("XLSX export error. Please check console."); }
};
