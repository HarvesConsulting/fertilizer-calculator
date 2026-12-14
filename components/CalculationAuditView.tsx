import React, { useMemo, useState } from 'react';
import type {
    BasicFertilizerSelections,
    CalculationResults,
    ComplexFertilizer,
    CultureParams,
    FertigationManualRates,
    FormData,
    SpringFertilizer,
} from '../types';
import type { Language } from '../i18n';
import type { FertigationRatioSettings } from '../utils/fertigationSettings';
import { getEffectiveSoilUtilization } from '../utils/fertigationSettings';
import { DEFAULT_NITROGEN_MINERALIZATION, getCultureDisplayName } from '../utils/cropReferenceStorage';
import {
    SOM_NITROGEN_RELEASE_RATE,
    calculateSoilNitrogenMineralization,
    getBasicPotassiumUtilization,
} from '../utils/soilMineralization';
import {
    FERTILIZER_CONTENTS,
    calculateNonIrrigatedNitrogenPlan,
    getAutoAmendmentRateTons,
    getEffectiveAmendmentRateTons,
    getEffectiveAmendmentSuppliedForForm,
    isManualTopdressingMode,
    isNonIrrigatedTopdressingCrop,
    type SuppliedNutrients,
} from '../utils/fertigationCalculator';
import type { estimateSystemCost } from '../utils/autoSystemOptimizer';
import { AMENDMENT_EFFECTS } from '../constants';
import { loadCatalogFromStorage } from '../data/fertilizerDatabases';

type LiveCostEstimate = ReturnType<typeof estimateSystemCost>;

interface CalculationAuditViewProps {
    formData: FormData;
    results: CalculationResults;
    cultureParams: CultureParams;
    ratioSettings?: FertigationRatioSettings;
    showBasic: boolean;
    showFertigation: boolean;
    fieldArea: number;
    basicDemand: SuppliedNutrients;
    basicSupplied: SuppliedNutrients;
    basicSurplus: SuppliedNutrients;
    starterSupplied: SuppliedNutrients;
    fertSupplied: SuppliedNutrients;
    totalDemand: SuppliedNutrients;
    totalSupplied: SuppliedNutrients;
    remainingBeforeStarter: SuppliedNutrients;
    remainingBeforeFertigation: SuppliedNutrients;
    selectedAmendment: string;
    complexFertilizer: ComplexFertilizer;
    basicFertilizers: BasicFertilizerSelections;
    springFertilizer: SpringFertilizer;
    springFertilizerRate: number | null;
    nitrogenFertilizer: string;
    potassiumFertilizer: string;
    fertigationRates: FertigationManualRates;
    liveCost: LiveCostEstimate;
    lang: Language;
}

const ELEMENTS = ['N', 'P2O5', 'K2O', 'CaO', 'MgO'] as const;
type ElementKey = (typeof ELEMENTS)[number];

const ELEMENT_LABELS: Record<ElementKey, string> = {
    N: 'N',
    P2O5: 'P₂O₅',
    K2O: 'K₂O',
    CaO: 'CaO',
    MgO: 'MgO',
};

const SIMPLE_BASIC_DEFAULTS: Record<string, number> = {
    N: 34.4,
    P2O5: 19,
    K2O: 60,
    CaO: 35,
    MgO: 16,
};

function parseNum(raw: string | number | undefined): number {
    if (typeof raw === 'number') return Number.isFinite(raw) ? raw : 0;
    if (typeof raw !== 'string') return 0;
    const parsed = parseFloat(raw.trim().replace(',', '.'));
    return Number.isFinite(parsed) ? parsed : 0;
}

function fmt(val: number, decimals = 1): string {
    if (!Number.isFinite(val)) return '0';
    const factor = Math.pow(10, decimals);
    const rounded = Math.round(val * factor) / factor;
    return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(decimals);
}

function fmt2(val: number): string {
    if (!Number.isFinite(val)) return '0';
    const rounded = Math.round(val * 100) / 100;
    return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(2);
}

function fmtMoney(val: number, loc: 'uk' | 'en' | 'es'): string {
    return Math.round(val).toLocaleString(loc === 'uk' ? 'uk-UA' : loc === 'es' ? 'es-ES' : 'en-US');
}

export const CalculationAuditView: React.FC<CalculationAuditViewProps> = ({
    formData,
    results,
    cultureParams,
    ratioSettings,
    showBasic,
    showFertigation,
    fieldArea,
    basicDemand,
    basicSupplied,
    basicSurplus,
    starterSupplied,
    fertSupplied,
    totalDemand,
    totalSupplied,
    remainingBeforeStarter,
    remainingBeforeFertigation,
    selectedAmendment,
    complexFertilizer,
    basicFertilizers,
    springFertilizer,
    springFertilizerRate,
    nitrogenFertilizer,
    potassiumFertilizer,
    fertigationRates,
    liveCost,
    lang,
}) => {
    const loc: 'uk' | 'en' | 'es' = lang === 'uk' ? 'uk' : lang === 'es' ? 'es' : 'en';
    const [copied, setCopied] = useState(false);

    const isNonIrrigated = isManualTopdressingMode(formData);
    const isLegacyRainfedCarrot = isNonIrrigatedTopdressingCrop(results.culture);
    const cultureName = getCultureDisplayName(results.culture, lang);

    // Raw inputs
    const nSoil = parseNum(formData.nitrogenAnalysis);
    const pSoil = parseNum(formData.phosphorus);
    const kSoil = parseNum(formData.potassium);
    const caSoil = parseNum(formData.calcium);
    const mgSoil = parseNum(formData.magnesium);
    const phVal = parseNum(formData.ph || '7.0');
    const cecVal = parseNum(formData.cec);
    const plannedYield = parseNum(formData.plannedYield);

    const soilUtil = useMemo(() => getEffectiveSoilUtilization(ratioSettings), [ratioSettings]);
    const basicK2OUtil = useMemo(() => getBasicPotassiumUtilization(formData.soilType), [formData.soilType]);

    const baseMinN = cultureParams.nitrogenMineralization ?? DEFAULT_NITROGEN_MINERALIZATION;
    const minInfo = useMemo(
        () => calculateSoilNitrogenMineralization(formData, baseMinN),
        [formData, baseMinN]
    );

    // Exact Stage 1 (Basic) formula breakdown
    const basicPhosphorusRule = useMemo(() => {
        if (pSoil > 30) return { rule: 'P > 30 мг/кг → 0 кг/га', norm: 0 };
        if (pSoil > 20) return { rule: '20 < P ≤ 30 мг/кг → 100 кг/га', norm: 100 };
        if (pSoil > 10) return { rule: '10 < P ≤ 20 мг/кг → 150 кг/га', norm: 150 };
        if (pSoil >= 5) return { rule: '5 ≤ P ≤ 10 мг/кг → 200 кг/га', norm: 200 };
        return { rule: 'P < 5 мг/кг → 250 кг/га', norm: 250 };
    }, [pSoil]);

    const kTargetMgKg = 110 + 2.5 * cecVal;
    const kDeficitMgKg = Math.max(0, kTargetMgKg - kSoil);
    const kBasicExact = kDeficitMgKg * 3 * 0.5;

    const caTargetMgKg = 130 * cecVal;
    const caDeficitMgKg = Math.max(0, caTargetMgKg - caSoil);
    const caBasicExact = caDeficitMgKg * 3 * 0.5;

    const mgTargetMgKg = 8 * cecVal;
    const mgDeficitMgKg = Math.max(0, mgTargetMgKg - mgSoil);
    const mgBasicExact = mgDeficitMgKg * 3 * 0.5;

    // Amendment details
    const amendmentInfo = useMemo(() => {
        const autoTons = getAutoAmendmentRateTons(formData.ph);
        const effectiveTons = getEffectiveAmendmentRateTons(formData);
        const eff = selectedAmendment ? AMENDMENT_EFFECTS[selectedAmendment] : undefined;
        const supplied = selectedAmendment
            ? getEffectiveAmendmentSuppliedForForm(formData, selectedAmendment)
            : { CaO: 0, MgO: 0, totalCaO: 0, totalMgO: 0, caUtilizationPct: 0, mgUtilizationPct: 0 };
        return { autoTons, effectiveTons, eff, supplied };
    }, [formData, selectedAmendment]);

    // Selected basic products audit rows
    const basicProductRows = useMemo(() => {
        const rows: {
            label: string;
            rateKg: number;
            formula: string;
            supplied: SuppliedNutrients;
        }[] = [];

        if (selectedAmendment && amendmentInfo.effectiveTons > 0) {
            rows.push({
                label: `${loc === 'uk' ? 'Меліорант' : 'Amendment'}: ${selectedAmendment}`,
                rateKg: Math.round(amendmentInfo.effectiveTons * 1000),
                formula: amendmentInfo.eff
                    ? `CaO ${amendmentInfo.eff.calcium} кг/т (засв. ${amendmentInfo.supplied.caUtilizationPct}%), MgO ${amendmentInfo.eff.magnesium} кг/т (засв. ${amendmentInfo.supplied.mgUtilizationPct}%)`
                    : '—',
                supplied: {
                    N: 0,
                    P2O5: 0,
                    K2O: 0,
                    CaO: amendmentInfo.supplied.CaO,
                    MgO: amendmentInfo.supplied.MgO,
                },
            });
        }

        if (complexFertilizer.enabled) {
            const rate = parseNum(complexFertilizer.rate);
            if (rate > 0) {
                const nPct = parseNum(complexFertilizer.n);
                const pPct = parseNum(complexFertilizer.p2o5);
                const kPct = parseNum(complexFertilizer.k2o);
                const caPct = parseNum(complexFertilizer.cao);
                const mgPct = parseNum(complexFertilizer.mg);
                rows.push({
                    label: `${loc === 'uk' ? 'Комплексне основне' : 'Basic complex'}: ${complexFertilizer.name || 'NPK'}`,
                    rateKg: rate,
                    formula: `${nPct}-${pPct}-${kPct}${caPct > 0 ? `-Ca${caPct}` : ''}${mgPct > 0 ? `-Mg${mgPct}` : ''}`,
                    supplied: {
                        N: (rate * nPct) / 100,
                        P2O5: (rate * pPct) / 100,
                        K2O: (rate * kPct) / 100,
                        CaO: (rate * caPct) / 100,
                        MgO: (rate * mgPct) / 100,
                    },
                });
            }
        }

        const catalog = loadCatalogFromStorage();
        (['N', 'P2O5', 'K2O', 'CaO', 'MgO'] as const).forEach((el) => {
            const sel = basicFertilizers[el];
            if (!sel || sel.skipBasic) return;
            const rate = typeof sel.manualRate === 'number' ? sel.manualRate : 0;
            if (rate <= 0) return;
            const selectedPctStr = sel.selectedFertilizer || '';
            const pct = parseNum(selectedPctStr) || SIMPLE_BASIC_DEFAULTS[el];
            const active = (rate * pct) / 100;
            const rowSupplied: SuppliedNutrients = {
                N: el === 'N' ? active : 0,
                P2O5: el === 'P2O5' ? active : 0,
                K2O: el === 'K2O' ? active : 0,
                CaO: el === 'CaO' ? active : 0,
                MgO: el === 'MgO' ? active : 0,
            };
            const formulaParts: string[] = [`${pct}% ${ELEMENT_LABELS[el]}`];
            if (sel.catalogId) {
                const catItem = catalog.find((c) => c.id === sel.catalogId);
                if (catItem) {
                    if (el !== 'N' && catItem.composition.n > 0) {
                        rowSupplied.N += (rate * catItem.composition.n) / 100;
                        formulaParts.push(`+${catItem.composition.n}% N`);
                    }
                    if (el !== 'P2O5' && catItem.composition.p2o5 > 0) {
                        rowSupplied.P2O5 += (rate * catItem.composition.p2o5) / 100;
                        formulaParts.push(`+${catItem.composition.p2o5}% P₂O₅`);
                    }
                    if (el !== 'K2O' && catItem.composition.k2o > 0) {
                        rowSupplied.K2O += (rate * catItem.composition.k2o) / 100;
                        formulaParts.push(`+${catItem.composition.k2o}% K₂O`);
                    }
                    if (el !== 'CaO' && catItem.composition.cao > 0) {
                        rowSupplied.CaO += (rate * catItem.composition.cao) / 100;
                        formulaParts.push(`+${catItem.composition.cao}% CaO`);
                    }
                    if (el !== 'MgO' && catItem.composition.mgo > 0) {
                        rowSupplied.MgO += (rate * catItem.composition.mgo) / 100;
                        formulaParts.push(`+${catItem.composition.mgo}% MgO`);
                    }
                }
            } else if (el === 'P2O5' && selectedPctStr === '52') {
                rowSupplied.N += rate * 0.12;
                formulaParts.push('+12% N');
            } else if (el === 'P2O5' && selectedPctStr === '19') {
                rowSupplied.CaO += rate * 0.12;
                formulaParts.push('+12% CaO');
            } else if (el === 'P2O5' && selectedPctStr === '46') {
                rowSupplied.CaO += rate * 0.10;
                formulaParts.push('+10% CaO');
            } else if (el === 'CaO' && (selectedPctStr === '26' || selectedPctStr === '26.3')) {
                rowSupplied.N += rate * 0.155;
                formulaParts.push('+15.5% N');
            }
            rows.push({
                label: `${ELEMENT_LABELS[el]}: ${sel.fertilizerName || ELEMENT_LABELS[el]}`,
                rateKg: rate,
                formula: formulaParts.join(' · '),
                supplied: rowSupplied,
            });
        });

        return rows;
    }, [selectedAmendment, amendmentInfo, complexFertilizer, basicFertilizers, loc]);

    // Stage 2: Balance table rows for all 5 elements
    const balanceAuditRows = useMemo(() => {
        const soilMgKgMap: Record<ElementKey, number> = {
            N: nSoil,
            P2O5: pSoil,
            K2O: kSoil,
            CaO: caSoil,
            MgO: mgSoil,
        };
        const removalFactorMap: Record<ElementKey, number> = {
            N: cultureParams.nitrogenFactor,
            P2O5: cultureParams.phosphorusFactor,
            K2O: cultureParams.potassiumFactor,
            CaO: cultureParams.calciumRemovalFactor,
            MgO: cultureParams.magnesiumRemovalFactor,
        };
        const utilMap: Record<ElementKey, number> = {
            N: soilUtil.N,
            P2O5: soilUtil.P2O5,
            K2O: soilUtil.K2O,
            CaO: soilUtil.CaO,
            MgO: soilUtil.MgO,
        };

        return ELEMENTS.map((el) => {
            const factor = removalFactorMap[el];
            const removal = factor * plannedYield;
            const soilKgHa = soilMgKgMap[el] * 3;
            const util = utilMap[el];
            const soilAvail = soilKgHa * util;
            const minCredit = el === 'N' ? minInfo.nitrogenKgPerHa : 0;
            const rawFertExact = Math.max(0, removal - soilAvail - minCredit);
            const rawFertRounded = results.fertigation.find((f) => f.element === el)?.norm ?? 0;

            const basicPlan = showBasic ? basicDemand[el] : 0;
            const basicActual = showBasic ? basicSupplied[el] : 0;
            const effectiveBasicForCredit =
                el === 'N' || !showBasic || isLegacyRainfedCarrot
                    ? 0
                    : Math.min(basicPlan, Math.max(0, basicActual));
            const basicCreditCoeff = el === 'K2O' ? basicK2OUtil : util;
            const basicSoilCredit = effectiveBasicForCredit * basicCreditCoeff;
            const afterBasicCredit =
                el === 'N' || !showBasic || isLegacyRainfedCarrot
                    ? isLegacyRainfedCarrot && el === 'N'
                        ? 50
                        : rawFertRounded
                    : Math.round(Math.max(0, rawFertRounded - basicSoilCredit));
            const surplus = showBasic ? basicSurplus[el] : 0;

            return {
                el,
                factor,
                removal,
                soilMgKg: soilMgKgMap[el],
                soilKgHa,
                util,
                basicCreditCoeff,
                soilAvail,
                minCredit,
                rawFertExact,
                rawFertRounded,
                basicPlan,
                basicActual,
                effectiveBasicForCredit,
                basicSoilCredit,
                afterBasicCredit,
                surplus,
                beforeStarter: remainingBeforeStarter[el],
            };
        });
    }, [
        nSoil,
        pSoil,
        kSoil,
        caSoil,
        mgSoil,
        cultureParams,
        plannedYield,
        soilUtil,
        basicK2OUtil,
        minInfo.nitrogenKgPerHa,
        results.fertigation,
        showBasic,
        basicDemand,
        basicSupplied,
        basicSurplus,
        remainingBeforeStarter,
        isLegacyRainfedCarrot,
    ]);

    // Stage 4: Irrigated fertigation cascade breakdown
    const fertCascade = useMemo(() => {
        const isUrea = nitrogenFertilizer === 'urea';
        const isKNO3 = potassiumFertilizer === 'potassium-nitrate';

        const nContent = isUrea
            ? FERTILIZER_CONTENTS.NITROGEN_IN_UREA
            : FERTILIZER_CONTENTS.NITROGEN_IN_AMMONIUM_NITRATE;
        const nName = isUrea
            ? loc === 'uk'
                ? 'Карбамід (46.2% N)'
                : 'Urea (46.2% N)'
            : loc === 'uk'
              ? 'Аміачна селітра (34.4% N)'
              : 'Ammonium nitrate (34.4% N)';

        const kContent = isKNO3
            ? FERTILIZER_CONTENTS.K2O_IN_POTASSIUM_NITRATE
            : FERTILIZER_CONTENTS.K2O_IN_POTASSIUM_SULFATE;
        const kName = isKNO3
            ? loc === 'uk'
                ? 'Калійна селітра (46% K₂O, 13.5% N)'
                : 'Potassium nitrate (46% K₂O, 13.5% N)'
            : loc === 'uk'
              ? 'Сульфат калію (52% K₂O)'
              : 'Potassium sulfate (52% K₂O)';

        const caPhys = Math.max(0, Number(fertigationRates.calcium ?? 0) || 0);
        const kPhys = Math.max(0, Number(fertigationRates.potassium ?? 0) || 0);
        const pPhys = Math.max(0, Number(fertigationRates.phosphorus ?? 0) || 0);
        const mgPhys = Math.max(0, Number(fertigationRates.magnesium ?? 0) || 0);
        const nPhys = Math.max(0, Number(fertigationRates.nitrogen ?? 0) || 0);

        const caAuto =
            remainingBeforeFertigation.CaO > 0
                ? (remainingBeforeFertigation.CaO / FERTILIZER_CONTENTS.CAO_IN_CALCIUM_NITRATE) * 100
                : 0;
        const kAuto =
            potassiumFertilizer && remainingBeforeFertigation.K2O > 0
                ? (remainingBeforeFertigation.K2O / kContent) * 100
                : 0;
        const pAuto =
            remainingBeforeFertigation.P2O5 > 0
                ? (remainingBeforeFertigation.P2O5 / FERTILIZER_CONTENTS.P2O5_IN_PHOSPHORIC_ACID) * 100
                : 0;
        const mgAuto =
            remainingBeforeFertigation.MgO > 0
                ? (remainingBeforeFertigation.MgO / FERTILIZER_CONTENTS.MGO_IN_MAGNESIUM_SULFATE) * 100
                : 0;

        const nFromCa = caPhys * (FERTILIZER_CONTENTS.N_IN_CALCIUM_NITRATE / 100);
        const nFromK = isKNO3 ? kPhys * (FERTILIZER_CONTENTS.N_IN_POTASSIUM_NITRATE / 100) : 0;
        const netNForNitrogenFert = Math.max(0, remainingBeforeFertigation.N - nFromCa - nFromK);
        const nAuto =
            nitrogenFertilizer && netNForNitrogenFert > 0 ? (netNForNitrogenFert / nContent) * 100 : 0;
        const nDirectSupplied = nPhys * (nContent / 100);

        return {
            isUrea,
            isKNO3,
            nContent,
            nName,
            kContent,
            kName,
            caPhys,
            kPhys,
            pPhys,
            mgPhys,
            nPhys,
            caAuto,
            kAuto,
            pAuto,
            mgAuto,
            nAuto,
            nFromCa,
            nFromK,
            netNForNitrogenFert,
            nDirectSupplied,
            overrides: fertigationRates.manualOverrides || {},
        };
    }, [nitrogenFertilizer, potassiumFertilizer, fertigationRates, remainingBeforeFertigation, loc]);

    const legacyRainfedPlan = useMemo(() => {
        if (!isLegacyRainfedCarrot || !nitrogenFertilizer) return null;
        return calculateNonIrrigatedNitrogenPlan(nitrogenFertilizer, fertigationRates.nitrogen ?? 0);
    }, [isLegacyRainfedCarrot, nitrogenFertilizer, fertigationRates.nitrogen]);

    const handleCopyAuditText = async () => {
        const lines: string[] = [
            `=== ХІД РОЗРАХУНКУ СИСТЕМИ ЖИВЛЕННЯ ===`,
            `Поле: ${formData.fieldName || '—'} | Культура: ${cultureName} | Врожайність: ${plannedYield} т/га | Площа: ${fieldArea} га`,
            `Режим: ${isNonIrrigated ? 'Без поливу' : 'Зрошення'} | Авторозрахунок: ${formData.autoCalcMode || 'optimum'}`,
            `Аналіз ґрунту (мг/кг): N=${nSoil}, P2O5=${pSoil}, K2O=${kSoil}, CaO=${caSoil}, MgO=${mgSoil}, pH=${phVal}, ЄКО=${cecVal}`,
            `Тип ґрунту: ${minInfo.soilTypeDef ? minInfo.soilTypeDef.shortLabel.uk : 'стандарт'} (K_soil=${minInfo.kSoil.toFixed(2)}, K_осн_K2O=${basicK2OUtil.toFixed(2)}) | SOM=${minInfo.somPct ?? '—'}% | K_irr=${minInfo.kIrr.toFixed(2)} | K_pH=${minInfo.kPh.toFixed(2)}`,
            '',
            `[02] МІНЕРАЛІЗАЦІЯ АЗОТУ`,
            minInfo.mode === 'practical_som' && minInfo.nMinRaw !== null
                ? `N_min_raw = ${minInfo.somPct}% × 22 = ${minInfo.nMinRaw} кг/га → min(${minInfo.nMinRaw}, ${minInfo.nCap}) = ${minInfo.nMinCapped} → × ${minInfo.kSoil.toFixed(2)} × ${minInfo.kIrr.toFixed(2)} × ${minInfo.kPh.toFixed(2)} = ${minInfo.nitrogenKgPerHa} кг N/га`
                : `SOM не вказано → базова мінералізація культури = ${minInfo.baselineKgPerHa} кг N/га`,
            '',
            `[03] ОСНОВНЕ ВНЕСЕННЯ (корекція ґрунту${basicDemand.N > 0 ? ' + 70% N без поливу' : ''})`,
            ...(basicDemand.N > 0 ? [`N: 70% сезонної потреби культури без поливу = ${basicDemand.N} кг/га`] : []),
            `P2O5: ${basicPhosphorusRule.rule}`,
            `K2O: max(0, (110 + 2.5×${cecVal}) - ${kSoil}) × 3 × 0.5 = ${fmt(kBasicExact)} кг/га (округл. ${basicDemand.K2O})`,
            `CaO: max(0, (130×${cecVal}) - ${caSoil}) × 3 × 0.5 = ${fmt(caBasicExact)} кг/га (округл. ${basicDemand.CaO})`,
            `MgO: max(0, (8×${cecVal}) - ${mgSoil}) × 3 × 0.5 = ${fmt(mgBasicExact)} кг/га (округл. ${basicDemand.MgO})`,
            '',
            `[04] БАЛАНС КУЛЬТУРИ (кг/га д.р.)`,
            ...balanceAuditRows.map(
                (r) =>
                    `${r.el}: винос ${fmt(r.removal)} - ґрунт ${fmt(r.soilAvail)}${r.el === 'N' ? ` - мінер. ${r.minCredit}` : ''} = сира ${r.rawFertRounded} - залік осн. ${fmt(r.basicSoilCredit)} (${Math.round(r.basicCreditCoeff * 100)}%) - надл. ${fmt(r.surplus)} = до старту ${fmt(r.beforeStarter)}`
            ),
            '',
            `[05] СТАРТОВЕ ВНЕСЕННЯ`,
            springFertilizer.enabled && springFertilizerRate
                ? `${springFertilizer.name || 'Старт'} (${springFertilizer.n || 0}-${springFertilizer.p || 0}-${springFertilizer.k || 0}) × ${springFertilizerRate} кг/га → N=${fmt(starterSupplied.N)}, P=${fmt(starterSupplied.P2O5)}, K=${fmt(starterSupplied.K2O)}, Ca=${fmt(starterSupplied.CaO)}, Mg=${fmt(starterSupplied.MgO)}`
                : 'Стартове добриво не задано',
            `Залишок до фертигації: N=${fmt(remainingBeforeFertigation.N)}, P2O5=${fmt(remainingBeforeFertigation.P2O5)}, K2O=${fmt(remainingBeforeFertigation.K2O)}, CaO=${fmt(remainingBeforeFertigation.CaO)}, MgO=${fmt(remainingBeforeFertigation.MgO)}`,
            '',
            `[06] ФЕРТИГАЦІЯ / СУПУТНІЙ АЗОТ`,
            `Залишок N (${fmt(remainingBeforeFertigation.N)}) - N з Ca(NO3)2 (${fmt(fertCascade.nFromCa)}) - N з KNO3 (${fmt(fertCascade.nFromK)}) = чистий N (${fmt(fertCascade.netNForNitrogenFert)}) → ${fertCascade.nName}: авто ${fmt(fertCascade.nAuto)} кг/га, факт ${fmt(fertCascade.nPhys)} кг/га`,
            '',
            `[07] ПІДСУМОК БАЛАНСУ (внесено / потреба, кг/га д.р.)`,
            ...ELEMENTS.map(
                (el) =>
                    `${el}: ${fmt(totalSupplied[el])} / ${fmt(totalDemand[el])} (різниця ${fmt(totalSupplied[el] - totalDemand[el])})`
            ),
            `Вартість: ${fmtMoney(liveCost.totalPerHa, loc)} ₴/га | На поле (${fieldArea} га): ${fmtMoney(liveCost.totalForField, loc)} ₴`,
        ];

        try {
            await navigator.clipboard.writeText(lines.join('\n'));
            setCopied(true);
            setTimeout(() => setCopied(false), 2000);
        } catch {
            // Fallback silently if clipboard unavailable in iframe
        }
    };

    const starterRateNum =
        springFertilizer.enabled && typeof springFertilizerRate === 'number' && springFertilizerRate > 0
            ? springFertilizerRate
            : 0;

    return (
        <div className="space-y-6">
            {/* Audit Header Bar */}
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-5 py-4 flex flex-wrap items-center justify-between gap-3">
                <div>
                    <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                        {loc === 'uk'
                            ? 'Повний хід розрахунку та перевірка формул'
                            : loc === 'es'
                              ? 'Auditoría completa de fórmulas y cálculos'
                              : 'Complete Calculation Audit & Formula Breakdown'}
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        {loc === 'uk'
                            ? 'Усі підставлені значення оновлюються в реальному часі при зміні будь-якого параметра чи норми добрива.'
                            : 'All substituted values update live whenever any soil parameter or fertilizer rate changes.'}
                    </p>
                </div>
                <button
                    type="button"
                    onClick={handleCopyAuditText}
                    className="px-3.5 py-2 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800/70 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                    {copied
                        ? loc === 'uk'
                            ? 'Скопійовано ✓'
                            : 'Copied ✓'
                        : loc === 'uk'
                          ? 'Копіювати хід розрахунку'
                          : 'Copy calculation log'}
                </button>
            </div>

            {/* 01. Inputs & Coefficients */}
            <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
                <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/45">
                    <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                        {loc === 'uk'
                            ? '01. Вхідні дані поля, культури та коефіцієнти засвоєння'
                            : '01. Field Inputs, Crop Parameters & Soil Utilization Factors'}
                    </h4>
                </div>
                <div className="p-5 grid grid-cols-1 lg:grid-cols-2 gap-6 text-xs tabular-nums">
                    <div className="space-y-2">
                        <div className="font-semibold text-slate-800 dark:text-slate-100 pb-1.5 border-b border-slate-100 dark:border-slate-800/80">
                            {loc === 'uk' ? 'Параметри ґрунту та поля' : 'Soil & Field Parameters'}
                        </div>
                        <dl className="divide-y divide-slate-100 dark:divide-slate-800/80">
                            <div className="py-1.5 flex justify-between gap-4">
                                <dt className="text-slate-500 dark:text-slate-400">{loc === 'uk' ? 'Культура / планова врожайність' : 'Crop / target yield'}</dt>
                                <dd className="font-semibold text-slate-900 dark:text-slate-100 text-right">
                                    {cultureName} · {plannedYield} т/га · {fieldArea} га
                                </dd>
                            </div>
                            <div className="py-1.5 flex justify-between gap-4">
                                <dt className="text-slate-500 dark:text-slate-400">{loc === 'uk' ? 'Режим поливу / спосіб зволоження' : 'Irrigation mode / type'}</dt>
                                <dd className="font-semibold text-slate-900 dark:text-slate-100 text-right">
                                    {isNonIrrigated
                                        ? loc === 'uk'
                                            ? 'Без поливу'
                                            : 'Non-irrigated'
                                        : loc === 'uk'
                                          ? 'Зрошення'
                                          : 'Irrigated'}{' '}
                                    · {minInfo.irrigationDef.label[loc]} (K_irr = {minInfo.kIrr.toFixed(2)})
                                </dd>
                            </div>
                            <div className="py-1.5 flex justify-between gap-4">
                                <dt className="text-slate-500 dark:text-slate-400">{loc === 'uk' ? 'Тип ґрунту / SOM' : 'Soil type / SOM'}</dt>
                                <dd className="font-semibold text-slate-900 dark:text-slate-100 text-right">
                                    {minInfo.soilTypeDef ? minInfo.soilTypeDef.shortLabel[loc] : 'Стандарт'} (K_soil ={' '}
                                    {minInfo.kSoil.toFixed(2)}) · SOM {minInfo.somPct !== null ? `${minInfo.somPct}%` : '—'}
                                </dd>
                            </div>
                            <div className="py-1.5 flex justify-between gap-4">
                                <dt className="text-slate-500 dark:text-slate-400">pH / ЄКО (CEC)</dt>
                                <dd className="font-semibold text-slate-900 dark:text-slate-100 text-right">
                                    pH {phVal} (K_pH = {minInfo.kPh.toFixed(2)}) · ЄКО {cecVal} мекв/100 г
                                </dd>
                            </div>
                            <div className="py-1.5 flex justify-between gap-4">
                                <dt className="text-slate-500 dark:text-slate-400">{loc === 'uk' ? 'Аналіз ґрунту (мг/кг)' : 'Soil test (mg/kg)'}</dt>
                                <dd className="font-mono text-slate-900 dark:text-slate-100 text-right">
                                    N={nSoil} · P={pSoil} · K={kSoil} · Ca={caSoil} · Mg={mgSoil}
                                </dd>
                            </div>
                            <div className="py-1.5 flex justify-between gap-4">
                                <dt className="text-slate-500 dark:text-slate-400">{loc === 'uk' ? 'Запас в орному шарі 0–30 см (× 3, кг/га)' : 'Topsoil 0–30 cm reserve (× 3, kg/ha)'}</dt>
                                <dd className="font-mono text-slate-900 dark:text-slate-100 text-right">
                                    N={fmt(nSoil * 3)} · P={fmt(pSoil * 3)} · K={fmt(kSoil * 3)} · Ca={fmt(caSoil * 3)} · Mg={fmt(mgSoil * 3)}
                                </dd>
                            </div>
                        </dl>
                    </div>

                    <div className="space-y-2">
                        <div className="font-semibold text-slate-800 dark:text-slate-100 pb-1.5 border-b border-slate-100 dark:border-slate-800/80">
                            {loc === 'uk' ? 'Коефіцієнти виносу (кг/т) та засвоєння з ґрунту (%)' : 'Removal (kg/t) & Soil Uptake (%)'}
                        </div>
                        <table className="w-full text-right border-collapse">
                            <thead>
                                <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] text-slate-500 dark:text-slate-400">
                                    <th className="py-1.5 text-left font-semibold">{loc === 'uk' ? 'Елемент' : 'Element'}</th>
                                    <th className="py-1.5 font-semibold">{loc === 'uk' ? 'Винос, кг/т' : 'Removal, kg/t'}</th>
                                    <th className="py-1.5 font-semibold">{loc === 'uk' ? 'Засвоєння з ґрунту' : 'Soil uptake'}</th>
                                    <th className="py-1.5 font-semibold">{loc === 'uk' ? 'Доступно з ґрунту, кг/га' : 'Available from soil'}</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                                {balanceAuditRows.map((row) => (
                                    <tr key={row.el}>
                                        <td className="py-1.5 text-left font-bold text-slate-800 dark:text-slate-100">
                                            {ELEMENT_LABELS[row.el]}
                                        </td>
                                        <td className="py-1.5 font-mono text-slate-700 dark:text-slate-200">{fmt2(row.factor)}</td>
                                        <td className="py-1.5 font-mono text-slate-700 dark:text-slate-200">{Math.round(row.util * 100)}%</td>
                                        <td className="py-1.5 font-mono font-semibold text-slate-900 dark:text-slate-100">
                                            {fmt(row.soilAvail)}
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                </div>
            </section>

            {/* 02. Soil Nitrogen Mineralization */}
            <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
                <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/45 flex flex-wrap items-center justify-between gap-2">
                    <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                        {loc === 'uk'
                            ? '02. Мінералізація азоту з органічної речовини ґрунту (N_min_adj)'
                            : '02. Soil Organic Matter Nitrogen Mineralization (N_min_adj)'}
                    </h4>
                    <span className="font-mono text-xs font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
                        {minInfo.nitrogenKgPerHa} {loc === 'uk' ? 'кг N/га' : 'kg N/ha'}
                    </span>
                </div>
                <div className="p-5 space-y-3 text-xs tabular-nums">
                    {minInfo.mode === 'practical_som' &&
                    minInfo.somPct !== null &&
                    minInfo.nMinRaw !== null &&
                    minInfo.nMinCapped !== null ? (
                        <>
                            <div className="font-mono text-slate-900 dark:text-slate-100 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800 rounded-lg px-4 py-3 space-y-1.5 overflow-x-auto">
                                <div>
                                    N_min_raw = SOM_pct × {SOM_NITROGEN_RELEASE_RATE} = {minInfo.somPct} ×{' '}
                                    {SOM_NITROGEN_RELEASE_RATE} = <strong>{minInfo.nMinRaw} кг N/га</strong>
                                </div>
                                <div>
                                    N_min_capped = min({minInfo.nMinRaw}, N_cap={minInfo.nCap}) ={' '}
                                    <strong>{minInfo.nMinCapped} кг N/га</strong>{' '}
                                    <span className="text-slate-500 dark:text-slate-400">
                                        {minInfo.wasCapped
                                            ? loc === 'uk'
                                                ? '(стеля спрацювала)'
                                                : '(capped)'
                                            : loc === 'uk'
                                              ? '(нижче стелі)'
                                              : '(below cap)'}
                                    </span>
                                </div>
                                <div className="text-emerald-800 dark:text-emerald-300">
                                    N_min_adj = {minInfo.nMinCapped} × K_soil({minInfo.kSoil.toFixed(2)}) × K_irr(
                                    {minInfo.kIrr.toFixed(2)}) × K_pH({minInfo.kPh.toFixed(2)}) ={' '}
                                    <strong>{minInfo.nitrogenKgPerHa} кг N/га</strong>
                                </div>
                            </div>
                            <div className="text-slate-600 dark:text-slate-300 flex flex-wrap gap-x-4 gap-y-1">
                                <span>
                                    K_soil = <strong>{minInfo.kSoil.toFixed(2)}</strong> (
                                    {minInfo.soilTypeDef ? minInfo.soilTypeDef.label[loc] : 'Стандарт'})
                                </span>
                                <span>·</span>
                                <span>
                                    K_irr = <strong>{minInfo.kIrr.toFixed(2)}</strong> ({minInfo.irrigationDef.label[loc]})
                                </span>
                                <span>·</span>
                                <span>
                                    K_pH = <strong>{minInfo.kPh.toFixed(2)}</strong> (pH {minInfo.ph ?? 7.0}, діапазон{' '}
                                    {minInfo.phBandLabel})
                                </span>
                            </div>
                        </>
                    ) : (
                        <div className="font-mono text-slate-800 dark:text-slate-100 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800 rounded-lg px-4 py-3">
                            {loc === 'uk'
                                ? `SOM не задано → застосовано базову мінералізацію культури з довідника: ${minInfo.baselineKgPerHa} кг N/га.`
                                : `SOM not entered → using crop baseline mineralization: ${minInfo.baselineKgPerHa} kg N/ha.`}
                        </div>
                    )}
                </div>
            </section>

            {/* 03. Basic Application (CEC soil correction + Phosphorus + Amendment + Selected Products) */}
            {showBasic && (
                <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
                    <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/45">
                        <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                            {loc === 'uk'
                                ? '03. Етап 1 — Основне внесення (корекція ґрунту за ЄКО, фосфор та меліорант)'
                                : '03. Stage 1 — Basic Application (CEC Soil Correction, Phosphorus & Amendment)'}
                        </h4>
                    </div>
                    <div className="p-5 space-y-5 text-xs tabular-nums">
                        <div className="overflow-x-auto">
                            <table className="w-full text-right border-collapse">
                                <thead>
                                    <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] text-slate-500 dark:text-slate-400">
                                        <th className="py-2 pr-3 text-left font-semibold">{loc === 'uk' ? 'Елемент' : 'Element'}</th>
                                        <th className="py-2 px-3 text-left font-semibold">{loc === 'uk' ? 'Формула та підстановка' : 'Formula & Substitution'}</th>
                                        <th className="py-2 px-3 font-semibold">{loc === 'uk' ? 'Потреба, кг/га' : 'Demand, kg/ha'}</th>
                                        <th className="py-2 px-3 font-semibold">{loc === 'uk' ? 'Внесено, кг/га' : 'Applied, kg/ha'}</th>
                                        <th className="py-2 pl-3 font-semibold">{loc === 'uk' ? 'Надлишок → ферт.' : 'Surplus → fert.'}</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                                    <tr>
                                        <td className="py-2 pr-3 text-left font-bold text-slate-900 dark:text-slate-100">P₂O₅</td>
                                        <td className="py-2 px-3 text-left font-mono text-slate-700 dark:text-slate-200">
                                            P_soil = {pSoil} мг/кг → {basicPhosphorusRule.rule}
                                        </td>
                                        <td className="py-2 px-3 font-mono font-semibold text-slate-900 dark:text-slate-100">{basicDemand.P2O5}</td>
                                        <td className="py-2 px-3 font-mono text-slate-800 dark:text-slate-100">{fmt(basicSupplied.P2O5)}</td>
                                        <td className="py-2 pl-3 font-mono text-emerald-700 dark:text-emerald-400">{fmt(basicSurplus.P2O5)}</td>
                                    </tr>
                                    <tr>
                                        <td className="py-2 pr-3 text-left font-bold text-slate-900 dark:text-slate-100">K₂O</td>
                                        <td className="py-2 px-3 text-left font-mono text-slate-700 dark:text-slate-200">
                                            max(0, (110 + 2.5 × {cecVal} = {fmt(kTargetMgKg)}) − {kSoil}) × 3 × 0.5 ={' '}
                                            {fmt(kDeficitMgKg)} × 1.5 = {fmt(kBasicExact)}
                                        </td>
                                        <td className="py-2 px-3 font-mono font-semibold text-slate-900 dark:text-slate-100">{basicDemand.K2O}</td>
                                        <td className="py-2 px-3 font-mono text-slate-800 dark:text-slate-100">{fmt(basicSupplied.K2O)}</td>
                                        <td className="py-2 pl-3 font-mono text-emerald-700 dark:text-emerald-400">{fmt(basicSurplus.K2O)}</td>
                                    </tr>
                                    <tr>
                                        <td className="py-2 pr-3 text-left font-bold text-slate-900 dark:text-slate-100">CaO</td>
                                        <td className="py-2 px-3 text-left font-mono text-slate-700 dark:text-slate-200">
                                            max(0, (130 × {cecVal} = {fmt(caTargetMgKg)}) − {caSoil}) × 3 × 0.5 ={' '}
                                            {fmt(caDeficitMgKg)} × 1.5 = {fmt(caBasicExact)}
                                        </td>
                                        <td className="py-2 px-3 font-mono font-semibold text-slate-900 dark:text-slate-100">{basicDemand.CaO}</td>
                                        <td className="py-2 px-3 font-mono text-slate-800 dark:text-slate-100">{fmt(basicSupplied.CaO)}</td>
                                        <td className="py-2 pl-3 font-mono text-emerald-700 dark:text-emerald-400">{fmt(basicSurplus.CaO)}</td>
                                    </tr>
                                    <tr>
                                        <td className="py-2 pr-3 text-left font-bold text-slate-900 dark:text-slate-100">MgO</td>
                                        <td className="py-2 px-3 text-left font-mono text-slate-700 dark:text-slate-200">
                                            max(0, (8 × {cecVal} = {fmt(mgTargetMgKg)}) − {mgSoil}) × 3 × 0.5 ={' '}
                                            {fmt(mgDeficitMgKg)} × 1.5 = {fmt(mgBasicExact)}
                                        </td>
                                        <td className="py-2 px-3 font-mono font-semibold text-slate-900 dark:text-slate-100">{basicDemand.MgO}</td>
                                        <td className="py-2 px-3 font-mono text-slate-800 dark:text-slate-100">{fmt(basicSupplied.MgO)}</td>
                                        <td className="py-2 pl-3 font-mono text-emerald-700 dark:text-emerald-400">{fmt(basicSurplus.MgO)}</td>
                                    </tr>
                                    <tr>
                                        <td className="py-2 pr-3 text-left font-bold text-slate-900 dark:text-slate-100">N</td>
                                        <td className="py-2 px-3 text-left font-mono text-slate-500 dark:text-slate-400">
                                            {basicDemand.N > 0
                                                ? loc === 'uk'
                                                    ? 'Режим «Без поливу»: 70% від розрахункової сезонної потреби N (30% залишається на підживлення)'
                                                    : 'Non-irrigated mode: 70% of seasonal crop N demand (30% remains for topdressing)'
                                                : loc === 'uk'
                                                  ? 'Основна корекція для N не нараховується (якщо внесено з комплексним — йде в залік фертигації)'
                                                  : 'No basic CEC correction for N (any N from basic NPK credits fertigation)'}
                                        </td>
                                        <td className="py-2 px-3 font-mono font-semibold text-slate-900 dark:text-slate-100">{basicDemand.N}</td>
                                        <td className="py-2 px-3 font-mono text-slate-800 dark:text-slate-100">{fmt(basicSupplied.N)}</td>
                                        <td className="py-2 pl-3 font-mono text-emerald-700 dark:text-emerald-400">{fmt(basicSurplus.N)}</td>
                                    </tr>
                                </tbody>
                            </table>
                        </div>

                        <div className="pt-2 border-t border-slate-100 dark:border-slate-800/80 space-y-2">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                                <span className="font-semibold text-slate-800 dark:text-slate-100">
                                    {loc === 'uk' ? 'Фактично обрані добрива основного внесення' : 'Applied Basic Fertilizers'}
                                </span>
                                <span className="text-slate-500 dark:text-slate-400">
                                    {loc === 'uk' ? 'Меліорант за pH' : 'pH amendment'}: pH {phVal}{' '}
                                    {amendmentInfo.autoTons > 0
                                        ? `→ рекомендовано ~${amendmentInfo.autoTons} т/га`
                                        : '→ не потрібен (pH > 6.8)'}
                                </span>
                            </div>

                            {basicProductRows.length > 0 ? (
                                <div className="overflow-x-auto">
                                    <table className="w-full text-right border-collapse">
                                        <thead>
                                            <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] text-slate-500 dark:text-slate-400">
                                                <th className="py-1.5 pr-3 text-left font-semibold">{loc === 'uk' ? 'Добриво' : 'Product'}</th>
                                                <th className="py-1.5 px-2 text-left font-semibold">{loc === 'uk' ? 'Вміст д.р.' : 'Analysis'}</th>
                                                <th className="py-1.5 px-2 font-semibold">{loc === 'uk' ? 'Норма, кг/га' : 'Rate, kg/ha'}</th>
                                                <th className="py-1.5 px-2 font-semibold">N</th>
                                                <th className="py-1.5 px-2 font-semibold">P₂O₅</th>
                                                <th className="py-1.5 px-2 font-semibold">K₂O</th>
                                                <th className="py-1.5 px-2 font-semibold">CaO</th>
                                                <th className="py-1.5 pl-2 font-semibold">MgO</th>
                                            </tr>
                                        </thead>
                                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 font-mono">
                                            {basicProductRows.map((row, idx) => (
                                                <tr key={idx}>
                                                    <td className="py-1.5 pr-3 text-left font-sans font-medium text-slate-800 dark:text-slate-100">
                                                        {row.label}
                                                    </td>
                                                    <td className="py-1.5 px-2 text-left text-slate-600 dark:text-slate-300">{row.formula}</td>
                                                    <td className="py-1.5 px-2 font-semibold text-slate-900 dark:text-slate-100">{fmt(row.rateKg)}</td>
                                                    <td className="py-1.5 px-2 text-slate-700 dark:text-slate-200">{fmt(row.supplied.N)}</td>
                                                    <td className="py-1.5 px-2 text-slate-700 dark:text-slate-200">{fmt(row.supplied.P2O5)}</td>
                                                    <td className="py-1.5 px-2 text-slate-700 dark:text-slate-200">{fmt(row.supplied.K2O)}</td>
                                                    <td className="py-1.5 px-2 text-slate-700 dark:text-slate-200">{fmt(row.supplied.CaO)}</td>
                                                    <td className="py-1.5 pl-2 text-slate-700 dark:text-slate-200">{fmt(row.supplied.MgO)}</td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                </div>
                            ) : (
                                <p className="text-slate-500 dark:text-slate-400">
                                    {loc === 'uk'
                                        ? 'Основні добрива та меліорант наразі не обрані (0 кг/га).'
                                        : 'No basic fertilizers or amendments currently selected (0 kg/ha).'}
                                </p>
                            )}
                        </div>
                    </div>
                </section>
            )}

            {/* 04. Crop Nutrient Balance & Basic Credit Deduction */}
            {showFertigation && (
                <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
                    <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/45">
                        <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                            {loc === 'uk'
                                ? '04. Баланс живлення культури та перерахунок після основного внесення (кг/га д.р.)'
                                : '04. Crop Nutrient Balance & Basic Application Credit (kg/ha a.i.)'}
                        </h4>
                    </div>
                    <div className="p-5 space-y-3 text-xs tabular-nums">
                        <div className="font-mono text-[11px] text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800 rounded-lg px-3.5 py-2 overflow-x-auto">
                            {loc === 'uk'
                                ? `Сира потреба = max(0, Винос − Ґрунт×3×Засв% − Мінералізація_N) · Залік основного = min(План осн., Факт осн.) × K_осн (для K₂O: ${Math.round(basicK2OUtil * 100)}% за типом ґрунту; для P/Ca/Mg: Засв%) · Залишок до старту = max(0, (Сира − Залік осн.) − Надлишок осн.)`
                                : `Raw need = max(0, Removal − Soil×3×Uptake% − N_min) · Basic credit = min(Planned basic, Applied basic) × K_basic (K₂O: ${Math.round(basicK2OUtil * 100)}% by soil type; P/Ca/Mg: Uptake%) · Before starter = max(0, (Raw − Basic credit) − Basic surplus)`}
                        </div>

                        {isLegacyRainfedCarrot && (
                            <p className="text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/70 rounded-lg px-3.5 py-2">
                                {loc === 'uk'
                                    ? 'Окрема позиція «Морква (без поливу)»: використовується фіксована потреба підживлення 50 кг N/га д.р.'
                                    : 'Legacy non-irrigated carrot preset: fixed topdressing target of 50 kg N/ha active.'}
                            </p>
                        )}

                        <div className="overflow-x-auto">
                            <table className="w-full text-right border-collapse">
                                <thead>
                                    <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] text-slate-500 dark:text-slate-400">
                                        <th className="py-2 pr-3 text-left font-semibold">{loc === 'uk' ? 'Ел.' : 'El.'}</th>
                                        <th className="py-2 px-2 font-semibold">{loc === 'uk' ? 'Винос (k×Y)' : 'Removal'}</th>
                                        <th className="py-2 px-2 font-semibold">{loc === 'uk' ? '− Ґрунт' : '− Soil'}</th>
                                        <th className="py-2 px-2 font-semibold">{loc === 'uk' ? '− Мінер. N' : '− N min'}</th>
                                        <th className="py-2 px-2 font-semibold">{loc === 'uk' ? '= Сира потр.' : '= Raw need'}</th>
                                        <th className="py-2 px-2 font-semibold">{loc === 'uk' ? '− Залік осн.' : '− Basic cr.'}</th>
                                        <th className="py-2 px-2 font-semibold">{loc === 'uk' ? '− Надл. осн.' : '− Surplus'}</th>
                                        <th className="py-2 pl-2 font-semibold text-slate-900 dark:text-slate-100">{loc === 'uk' ? '= До старту' : '= Pre-starter'}</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 font-mono">
                                    {balanceAuditRows.map((row) => (
                                        <tr key={row.el}>
                                            <td className="py-2 pr-3 text-left font-sans font-bold text-slate-900 dark:text-slate-100">
                                                {ELEMENT_LABELS[row.el]}
                                            </td>
                                            <td className="py-2 px-2 text-slate-800 dark:text-slate-100">
                                                {fmt(row.removal)}{' '}
                                                <span className="text-[10px] text-slate-400">
                                                    ({fmt2(row.factor)}×{plannedYield})
                                                </span>
                                            </td>
                                            <td className="py-2 px-2 text-slate-700 dark:text-slate-200">{fmt(row.soilAvail)}</td>
                                            <td className="py-2 px-2 text-emerald-700 dark:text-emerald-400">
                                                {row.el === 'N' ? fmt2(row.minCredit) : '—'}
                                            </td>
                                            <td className="py-2 px-2 font-semibold text-slate-900 dark:text-slate-100">
                                                {row.rawFertRounded}
                                                {Math.abs(row.rawFertExact - row.rawFertRounded) > 0.05 && (
                                                    <span className="text-[10px] text-slate-400"> ({fmt2(row.rawFertExact)})</span>
                                                )}
                                            </td>
                                            <td className="py-2 px-2 text-slate-700 dark:text-slate-200">
                                                {row.basicSoilCredit > 0 ? (
                                                    <>
                                                        {fmt(row.basicSoilCredit)}{' '}
                                                        <span className="text-[10px] text-slate-400">
                                                            ({Math.round(row.basicCreditCoeff * 100)}%)
                                                        </span>
                                                    </>
                                                ) : (
                                                    '0'
                                                )}
                                            </td>
                                            <td className="py-2 px-2 text-slate-700 dark:text-slate-200">
                                                {row.surplus > 0 ? fmt(row.surplus) : '0'}
                                            </td>
                                            <td className="py-2 pl-2 font-bold text-slate-900 dark:text-slate-100">{fmt(row.beforeStarter)}</td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    </div>
                </section>
            )}

            {/* 05. Starter Application */}
            <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
                <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/45 flex flex-wrap items-center justify-between gap-2">
                    <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                        {loc === 'uk'
                            ? '05. Стартове внесення та залишок перед фертигацією / підживленням'
                            : '05. Starter Application & Remaining Demand Before Fertigation'}
                    </h4>
                    <span className="font-mono text-xs text-slate-700 dark:text-slate-200 tabular-nums">
                        {starterRateNum > 0
                            ? `${springFertilizer.name || 'NPK'} · ${fmt(starterRateNum)} кг/га`
                            : loc === 'uk'
                              ? 'Не обрано (0 кг/га)'
                              : 'Not selected (0 kg/ha)'}
                    </span>
                </div>
                <div className="p-5 space-y-3 text-xs tabular-nums">
                    <div className="overflow-x-auto">
                        <table className="w-full text-right border-collapse">
                            <thead>
                                <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] text-slate-500 dark:text-slate-400">
                                    <th className="py-2 pr-3 text-left font-semibold">{loc === 'uk' ? 'Елемент' : 'Element'}</th>
                                    <th className="py-2 px-3 font-semibold">{loc === 'uk' ? 'Залишок до старту' : 'Before starter'}</th>
                                    <th className="py-2 px-3 font-semibold">{loc === 'uk' ? 'Вміст у старті, %' : 'Starter %'}</th>
                                    <th className="py-2 px-3 font-semibold">{loc === 'uk' ? '− Внесено стартом' : '− Starter supplied'}</th>
                                    <th className="py-2 pl-3 font-semibold text-slate-900 dark:text-slate-100">{loc === 'uk' ? '= Залишок до ферт.' : '= Remaining for fert.'}</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 font-mono">
                                {ELEMENTS.map((el) => {
                                    const pct =
                                        el === 'N'
                                            ? parseNum(springFertilizer.n)
                                            : el === 'P2O5'
                                              ? parseNum(springFertilizer.p)
                                              : el === 'K2O'
                                                ? parseNum(springFertilizer.k)
                                                : el === 'CaO'
                                                  ? parseNum(springFertilizer.ca)
                                                  : parseNum(springFertilizer.mg);
                                    return (
                                        <tr key={el}>
                                            <td className="py-1.5 pr-3 text-left font-sans font-bold text-slate-900 dark:text-slate-100">
                                                {ELEMENT_LABELS[el]}
                                            </td>
                                            <td className="py-1.5 px-3 text-slate-700 dark:text-slate-200">{fmt(remainingBeforeStarter[el])}</td>
                                            <td className="py-1.5 px-3 text-slate-600 dark:text-slate-300">{starterRateNum > 0 ? `${pct}%` : '—'}</td>
                                            <td className="py-1.5 px-3 text-slate-800 dark:text-slate-100">{fmt(starterSupplied[el])}</td>
                                            <td className="py-1.5 pl-3 font-bold text-slate-900 dark:text-slate-100">
                                                {fmt(remainingBeforeFertigation[el])}
                                            </td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    </div>
                </div>
            </section>

            {/* 06. Fertigation / Topdressing & Secondary Nitrogen Cascade */}
            {showFertigation && (
                <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
                    <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/45">
                        <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                            {isNonIrrigated
                                ? loc === 'uk'
                                    ? '06. Підживлення без поливу — розрахунок внесених діючих речовин'
                                    : '06. Non-Irrigated Topdressing — Active Nutrient Calculation'
                                : loc === 'uk'
                                  ? '06. Фертигація — розрахунок фізичних норм і віднімання супутнього азоту'
                                  : '06. Fertigation — Physical Rates & Companion Nitrogen Deduction'}
                        </h4>
                    </div>
                    <div className="p-5 space-y-4 text-xs tabular-nums">
                        {!isNonIrrigated ? (
                            <>
                                <div className="overflow-x-auto">
                                    <table className="w-full text-right border-collapse">
                                        <thead>
                                            <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] text-slate-500 dark:text-slate-400">
                                                <th className="py-2 pr-3 text-left font-semibold">{loc === 'uk' ? 'Крок / Добриво' : 'Step / Fertilizer'}</th>
                                                <th className="py-2 px-3 text-left font-semibold">{loc === 'uk' ? 'Формула розрахунку норми' : 'Rate Formula'}</th>
                                                <th className="py-2 px-2 font-semibold">{loc === 'uk' ? 'Авто, кг/га' : 'Auto, kg/ha'}</th>
                                                <th className="py-2 px-2 font-semibold">{loc === 'uk' ? 'Факт, кг/га' : 'Actual, kg/ha'}</th>
                                                <th className="py-2 pl-2 font-semibold">{loc === 'uk' ? 'Внесено д.р.' : 'Supplied a.i.'}</th>
                                            </tr>
                                        </thead>
                                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 font-mono">
                                            <tr>
                                                <td className="py-2 pr-3 text-left font-sans font-semibold text-slate-900 dark:text-slate-100">
                                                    1. {loc === 'uk' ? 'Кальцієва селітра' : 'Calcium nitrate'} (26.3% CaO, 15.5% N)
                                                </td>
                                                <td className="py-2 px-3 text-left text-slate-700 dark:text-slate-200">
                                                    {fmt(remainingBeforeFertigation.CaO)} / 0.263 = {fmt(fertCascade.caAuto)} кг/га
                                                </td>
                                                <td className="py-2 px-2 text-slate-700 dark:text-slate-200">{fmt(fertCascade.caAuto)}</td>
                                                <td className="py-2 px-2 font-semibold text-slate-900 dark:text-slate-100">
                                                    {fmt(fertCascade.caPhys)}
                                                    {fertCascade.overrides.calcium ? ' *' : ''}
                                                </td>
                                                <td className="py-2 pl-2 text-slate-800 dark:text-slate-100">
                                                    CaO {fmt(fertSupplied.CaO)} · N {fmt(fertCascade.nFromCa)}
                                                </td>
                                            </tr>
                                            <tr>
                                                <td className="py-2 pr-3 text-left font-sans font-semibold text-slate-900 dark:text-slate-100">
                                                    2. {potassiumFertilizer ? fertCascade.kName : loc === 'uk' ? 'Калійне добриво не обрано' : 'No K fertilizer selected'}
                                                </td>
                                                <td className="py-2 px-3 text-left text-slate-700 dark:text-slate-200">
                                                    {potassiumFertilizer
                                                        ? `${fmt(remainingBeforeFertigation.K2O)} / ${(fertCascade.kContent / 100).toFixed(2)} = ${fmt(fertCascade.kAuto)} кг/га`
                                                        : '—'}
                                                </td>
                                                <td className="py-2 px-2 text-slate-700 dark:text-slate-200">{fmt(fertCascade.kAuto)}</td>
                                                <td className="py-2 px-2 font-semibold text-slate-900 dark:text-slate-100">
                                                    {fmt(fertCascade.kPhys)}
                                                    {fertCascade.overrides.potassium ? ' *' : ''}
                                                </td>
                                                <td className="py-2 pl-2 text-slate-800 dark:text-slate-100">
                                                    K₂O {fmt(fertSupplied.K2O)}
                                                    {fertCascade.isKNO3 ? ` · N ${fmt(fertCascade.nFromK)}` : ''}
                                                </td>
                                            </tr>
                                            <tr>
                                                <td className="py-2 pr-3 text-left font-sans font-semibold text-slate-900 dark:text-slate-100">
                                                    3. {loc === 'uk' ? 'Ортофосфорна кислота' : 'Phosphoric acid'} (61.6% P₂O₅)
                                                </td>
                                                <td className="py-2 px-3 text-left text-slate-700 dark:text-slate-200">
                                                    {fmt(remainingBeforeFertigation.P2O5)} / 0.616 = {fmt(fertCascade.pAuto)} кг/га
                                                </td>
                                                <td className="py-2 px-2 text-slate-700 dark:text-slate-200">{fmt(fertCascade.pAuto)}</td>
                                                <td className="py-2 px-2 font-semibold text-slate-900 dark:text-slate-100">
                                                    {fmt(fertCascade.pPhys)}
                                                    {fertCascade.overrides.phosphorus ? ' *' : ''}
                                                </td>
                                                <td className="py-2 pl-2 text-slate-800 dark:text-slate-100">P₂O₅ {fmt(fertSupplied.P2O5)}</td>
                                            </tr>
                                            <tr>
                                                <td className="py-2 pr-3 text-left font-sans font-semibold text-slate-900 dark:text-slate-100">
                                                    4. {loc === 'uk' ? 'Сульфат магнію' : 'Magnesium sulfate'} (16% MgO)
                                                </td>
                                                <td className="py-2 px-3 text-left text-slate-700 dark:text-slate-200">
                                                    {fmt(remainingBeforeFertigation.MgO)} / 0.16 = {fmt(fertCascade.mgAuto)} кг/га
                                                </td>
                                                <td className="py-2 px-2 text-slate-700 dark:text-slate-200">{fmt(fertCascade.mgAuto)}</td>
                                                <td className="py-2 px-2 font-semibold text-slate-900 dark:text-slate-100">
                                                    {fmt(fertCascade.mgPhys)}
                                                    {fertCascade.overrides.magnesium ? ' *' : ''}
                                                </td>
                                                <td className="py-2 pl-2 text-slate-800 dark:text-slate-100">MgO {fmt(fertSupplied.MgO)}</td>
                                            </tr>
                                            <tr className="bg-emerald-50/40 dark:bg-emerald-950/40">
                                                <td className="py-2.5 pr-3 text-left font-sans font-bold text-slate-900 dark:text-slate-100">
                                                    5. {nitrogenFertilizer ? fertCascade.nName : loc === 'uk' ? 'Азотне добриво не обрано' : 'No N fertilizer selected'}
                                                </td>
                                                <td className="py-2.5 px-3 text-left text-emerald-900 dark:text-emerald-200">
                                                    {nitrogenFertilizer
                                                        ? `Чистий N = max(0, ${fmt(remainingBeforeFertigation.N)} − ${fmt(fertCascade.nFromCa)} − ${fmt(fertCascade.nFromK)}) = ${fmt(fertCascade.netNForNitrogenFert)} → / ${(fertCascade.nContent / 100).toFixed(3)} = ${fmt(fertCascade.nAuto)} кг/га`
                                                        : '—'}
                                                </td>
                                                <td className="py-2.5 px-2 font-semibold text-emerald-800 dark:text-emerald-300">{fmt(fertCascade.nAuto)}</td>
                                                <td className="py-2.5 px-2 font-bold text-slate-900 dark:text-slate-100">
                                                    {fmt(fertCascade.nPhys)}
                                                    {fertCascade.overrides.nitrogen ? ' *' : ''}
                                                </td>
                                                <td className="py-2.5 pl-2 font-bold text-emerald-900 dark:text-emerald-200">
                                                    N {fmt(fertCascade.nDirectSupplied)} (усього ферт. N {fmt(fertSupplied.N)})
                                                </td>
                                            </tr>
                                        </tbody>
                                    </table>
                                </div>
                                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                                    {loc === 'uk'
                                        ? '* Зірочкою позначені норми, змінені вручну повзунком або полем вводу.'
                                        : '* Asterisk indicates a rate manually overridden by slider or input.'}
                                </p>
                            </>
                        ) : fertigationRates.topdressingItems && fertigationRates.topdressingItems.length > 0 ? (
                            <div className="overflow-x-auto">
                                <table className="w-full text-right border-collapse">
                                    <thead>
                                        <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] text-slate-500 dark:text-slate-400">
                                            <th className="py-1.5 pr-3 text-left font-semibold">{loc === 'uk' ? 'Добриво підживлення' : 'Topdressing product'}</th>
                                            <th className="py-1.5 px-2 font-semibold">{loc === 'uk' ? 'Норма, кг/га' : 'Rate, kg/ha'}</th>
                                            <th className="py-1.5 px-2 font-semibold">N</th>
                                            <th className="py-1.5 px-2 font-semibold">P₂O₅</th>
                                            <th className="py-1.5 px-2 font-semibold">K₂O</th>
                                            <th className="py-1.5 px-2 font-semibold">CaO</th>
                                            <th className="py-1.5 pl-2 font-semibold">MgO</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 font-mono">
                                        {fertigationRates.topdressingItems.map((it) => {
                                            const r = Math.max(0, Number(it.rateKgPerHa) || 0);
                                            return (
                                                <tr key={it.id}>
                                                    <td className="py-1.5 pr-3 text-left font-sans font-medium text-slate-800 dark:text-slate-100">
                                                        {it.fertilizerName}
                                                    </td>
                                                    <td className="py-1.5 px-2 font-semibold text-slate-900 dark:text-slate-100">{fmt(r)}</td>
                                                    <td className="py-1.5 px-2 text-slate-700 dark:text-slate-200">{fmt((r * (it.composition.n || 0)) / 100)}</td>
                                                    <td className="py-1.5 px-2 text-slate-700 dark:text-slate-200">{fmt((r * (it.composition.p2o5 || 0)) / 100)}</td>
                                                    <td className="py-1.5 px-2 text-slate-700 dark:text-slate-200">{fmt((r * (it.composition.k2o || 0)) / 100)}</td>
                                                    <td className="py-1.5 px-2 text-slate-700 dark:text-slate-200">{fmt((r * (it.composition.cao || 0)) / 100)}</td>
                                                    <td className="py-1.5 pl-2 text-slate-700 dark:text-slate-200">{fmt((r * (it.composition.mgo || 0)) / 100)}</td>
                                                </tr>
                                            );
                                        })}
                                    </tbody>
                                </table>
                            </div>
                        ) : legacyRainfedPlan ? (
                            <div className="font-mono text-slate-800 dark:text-slate-100 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800 rounded-lg px-4 py-3">
                                {legacyRainfedPlan.fertilizerId} ({legacyRainfedPlan.contentPct}% N): {legacyRainfedPlan.physicalRateKgPerHa} кг/га →{' '}
                                {legacyRainfedPlan.activeNitrogenKgPerHa} кг N/га д.р.
                            </div>
                        ) : (
                            <p className="text-slate-500 dark:text-slate-400">
                                {loc === 'uk'
                                    ? 'Підживлення без поливу наразі не додано (0 кг/га).'
                                    : 'No non-irrigated topdressing items added yet (0 kg/ha).'}
                            </p>
                        )}
                    </div>
                </section>
            )}

            {/* 07. Final Reconciliation Matrix & Cost Breakdown */}
            <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
                <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/45">
                    <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                        {loc === 'uk'
                            ? '07. Підсумкова звірка балансу (всі етапи) та калькуляція вартості'
                            : '07. Final Balance Reconciliation & Cost Breakdown'}
                    </h4>
                </div>
                <div className="p-5 space-y-6 text-xs tabular-nums">
                    <div className="overflow-x-auto">
                        <table className="w-full text-right border-collapse">
                            <thead>
                                <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] text-slate-500 dark:text-slate-400">
                                    <th className="py-2 pr-3 text-left font-semibold">{loc === 'uk' ? 'Елемент' : 'Element'}</th>
                                    <th className="py-2 px-2 font-semibold">{loc === 'uk' ? 'Основне' : 'Basic'}</th>
                                    <th className="py-2 px-2 font-semibold">{loc === 'uk' ? 'Старт' : 'Starter'}</th>
                                    <th className="py-2 px-2 font-semibold">{isNonIrrigated ? (loc === 'uk' ? 'Підживлення' : 'Topdress') : (loc === 'uk' ? 'Фертигація' : 'Fertigation')}</th>
                                    <th className="py-2 px-2 font-semibold text-slate-900 dark:text-slate-100">{loc === 'uk' ? 'Всього внесено' : 'Total supplied'}</th>
                                    <th className="py-2 px-2 font-semibold">{loc === 'uk' ? 'Планова потреба' : 'Target demand'}</th>
                                    <th className="py-2 pl-2 font-semibold">{loc === 'uk' ? 'Різниця' : 'Delta'}</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 font-mono">
                                {ELEMENTS.map((el) => {
                                    const diff = totalSupplied[el] - totalDemand[el];
                                    const pct =
                                        totalDemand[el] > 0.5
                                            ? Math.round((totalSupplied[el] / totalDemand[el]) * 100)
                                            : totalSupplied[el] > 0.5
                                              ? 120
                                              : 100;
                                    return (
                                        <tr key={el}>
                                            <td className="py-2 pr-3 text-left font-sans font-bold text-slate-900 dark:text-slate-100">
                                                {ELEMENT_LABELS[el]}
                                            </td>
                                            <td className="py-2 px-2 text-slate-700 dark:text-slate-200">{fmt(basicSupplied[el])}</td>
                                            <td className="py-2 px-2 text-slate-700 dark:text-slate-200">{fmt(starterSupplied[el])}</td>
                                            <td className="py-2 px-2 text-slate-700 dark:text-slate-200">{fmt(fertSupplied[el])}</td>
                                            <td className="py-2 px-2 font-bold text-slate-900 dark:text-slate-100">{fmt(totalSupplied[el])}</td>
                                            <td className="py-2 px-2 text-slate-700 dark:text-slate-200">{fmt(totalDemand[el])}</td>
                                            <td
                                                className={`py-2 pl-2 font-semibold ${
                                                    Math.abs(diff) <= 3
                                                        ? 'text-emerald-700 dark:text-emerald-400'
                                                        : diff < 0
                                                          ? 'text-rose-700 dark:text-rose-400'
                                                          : 'text-sky-700 dark:text-sky-400'
                                                }`}
                                            >
                                                {diff > 0 ? `+${fmt(diff)}` : fmt(diff)} ({pct}%)
                                            </td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    </div>

                    {liveCost.lines.length > 0 && (
                        <div className="pt-4 border-t border-slate-100 dark:border-slate-800/80 space-y-2">
                            <div className="font-semibold text-slate-800 dark:text-slate-100">
                                {loc === 'uk' ? 'Калькуляція вартості за позиціями' : 'Cost Line Items'}
                            </div>
                            <div className="overflow-x-auto">
                                <table className="w-full text-right border-collapse">
                                    <thead>
                                        <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] text-slate-500 dark:text-slate-400">
                                            <th className="py-1.5 pr-3 text-left font-semibold">{loc === 'uk' ? 'Позиція' : 'Item'}</th>
                                            <th className="py-1.5 px-2 text-left font-semibold">{loc === 'uk' ? 'Етап' : 'Stage'}</th>
                                            <th className="py-1.5 px-2 font-semibold">{loc === 'uk' ? 'кг/га' : 'kg/ha'}</th>
                                            <th className="py-1.5 px-2 font-semibold">{loc === 'uk' ? `Поле (${fieldArea} га)` : `Field (${fieldArea} ha)`}</th>
                                            <th className="py-1.5 px-2 font-semibold">{loc === 'uk' ? 'Ціна, ₴/т' : 'Price, ₴/t'}</th>
                                            <th className="py-1.5 px-2 font-semibold">{loc === 'uk' ? '₴/га' : '₴/ha'}</th>
                                            <th className="py-1.5 pl-2 font-semibold">{loc === 'uk' ? '₴/поле' : '₴/field'}</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 font-mono">
                                        {liveCost.lines.map((line, i) => (
                                            <tr key={`${line.stage}-${line.name}-${i}`}>
                                                <td className="py-1.5 pr-3 text-left font-sans font-medium text-slate-800 dark:text-slate-100">
                                                    {line.name}
                                                </td>
                                                <td className="py-1.5 px-2 text-left font-sans text-slate-500 dark:text-slate-400">
                                                    {line.stage === 'amendment'
                                                        ? loc === 'uk'
                                                            ? 'Меліорант'
                                                            : 'Amendment'
                                                        : line.stage === 'basic'
                                                          ? loc === 'uk'
                                                              ? 'Основне'
                                                              : 'Basic'
                                                          : line.stage === 'starter'
                                                            ? loc === 'uk'
                                                                ? 'Старт'
                                                                : 'Starter'
                                                            : loc === 'uk'
                                                              ? 'Фертигація'
                                                              : 'Fertigation'}
                                                </td>
                                                <td className="py-1.5 px-2 text-slate-700 dark:text-slate-200">{fmt(line.rateKgPerHa)}</td>
                                                <td className="py-1.5 px-2 text-slate-700 dark:text-slate-200">{fmt(line.rateKgPerHa * fieldArea)}</td>
                                                <td className="py-1.5 px-2 text-slate-600 dark:text-slate-300">
                                                    {fmtMoney(line.pricePerTonUah, loc)}
                                                    {!line.isRealPrice ? ' (ор.)' : ''}
                                                </td>
                                                <td className="py-1.5 px-2 font-semibold text-slate-900 dark:text-slate-100">
                                                    {fmtMoney(line.costPerHaUah, loc)}
                                                </td>
                                                <td className="py-1.5 pl-2 font-semibold text-slate-900 dark:text-slate-100">
                                                    {fmtMoney(line.costPerHaUah * fieldArea, loc)}
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                    <tfoot>
                                        <tr className="border-t-2 border-slate-200 dark:border-slate-800 font-mono font-bold text-slate-900 dark:text-slate-100">
                                            <td colSpan={5} className="py-2 pr-3 text-left font-sans">
                                                {loc === 'uk' ? 'Разом за системою живлення' : 'Total Nutrition System'}
                                            </td>
                                            <td className="py-2 px-2">{fmtMoney(liveCost.totalPerHa, loc)} ₴</td>
                                            <td className="py-2 pl-2">{fmtMoney(liveCost.totalForField, loc)} ₴</td>
                                        </tr>
                                    </tfoot>
                                </table>
                            </div>
                        </div>
                    )}
                </div>
            </section>
        </div>
    );
};
