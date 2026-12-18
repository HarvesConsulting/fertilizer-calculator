import { Language, t } from '../i18n';
import {
  formatCurrencyMapSummary,
  formatKgValue,
  formatMoneyValue,
  type ConsolidatedReportDocument,
} from './consolidatedReport';

export interface ConsolidatedPdfOptions {
  deductStock: boolean;
  showCoveredByStock: boolean;
  farmName?: string;
  filename?: string;
}

function sanitizePdfText(value: string, loc: 'uk' | 'en' | 'es'): string {
  const hryvniaLabel = loc === 'uk' ? 'грн' : 'UAH';
  return String(value ?? '')
    .replace(/₴/g, hryvniaLabel)
    .replace(/[\u00A0\u202F]/g, ' ')
    .replace(/\u200B/g, '');
}

function pdfMoney(amount: number, currency: 'UAH' | 'USD' | 'EUR', loc: 'uk' | 'en' | 'es'): string {
  return sanitizePdfText(formatMoneyValue(amount, currency, loc), loc);
}

function pdfCurrencyMap(
  map: Partial<Record<'UAH' | 'USD' | 'EUR', number>>,
  loc: 'uk' | 'en' | 'es'
): string {
  return sanitizePdfText(formatCurrencyMapSummary(map, loc), loc);
}

function pdfKg(kg: number, loc: 'uk' | 'en' | 'es'): string {
  return sanitizePdfText(formatKgValue(kg, loc), loc);
}

let pdfMakeInitialized: any = null;

async function loadPdfMake(): Promise<any> {
  if (pdfMakeInitialized) return pdfMakeInitialized;
  const [pdfMakeMod, vfsMod] = await Promise.all([
    import('pdfmake/build/pdfmake'),
    import('pdfmake/build/vfs_fonts'),
  ]);
  const pdfMake: any = (pdfMakeMod as any).default || pdfMakeMod;
  const vfsCandidate: any = (vfsMod as any).default || vfsMod;
  const vfs = vfsCandidate?.pdfMake?.vfs || vfsCandidate?.vfs || vfsCandidate;

  if (typeof pdfMake.addVirtualFileSystem === 'function') {
    pdfMake.addVirtualFileSystem(vfs);
  } else {
    pdfMake.vfs = vfs;
  }

  pdfMakeInitialized = pdfMake;
  return pdfMake;
}

function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.rel = 'noopener';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 10000);
}

export async function exportConsolidatedPdf(
  docData: ConsolidatedReportDocument,
  lang: Language,
  options: ConsolidatedPdfOptions
): Promise<void> {
  const loc: 'uk' | 'en' | 'es' = lang === 'uk' ? 'uk' : lang === 'es' ? 'es' : 'en';
  const { deductStock, showCoveredByStock, farmName } = options;
  const s = (v: string) => sanitizePdfText(v, loc);

  const visibleProcurementGroups = showCoveredByStock
    ? docData.procurementGroups
    : docData.procurementGroups
        .map((g) => ({
          ...g,
          items: g.items.filter((item) => item.toBuyKg > 0.05),
        }))
        .filter((g) => g.items.length > 0);

  const hasStockSavings = deductStock && docData.totals.totalStockUsedKg > 0.05;

  const content: any[] = [];

  // Corporate Green Header Banner
  const rightMetaStack: any[] = [];
  if (farmName) {
    rightMetaStack.push({
      text: s(farmName),
      bold: true,
      fontSize: 9.5,
      color: '#ffffff',
      alignment: 'right',
    });
  }
  rightMetaStack.push({
    text: s(`${t('consolidatedGeneratedOn', lang)}: ${docData.generatedAtLabel}`),
    fontSize: 8.5,
    color: '#d1fae5',
    alignment: 'right',
    margin: farmName ? [0, 2, 0, 0] : [0, 0, 0, 0],
  });

  content.push({
    table: {
      widths: ['*', 'auto'],
      body: [
        [
          {
            stack: [
              {
                text: 'HarvestConsulting',
                fontSize: 15,
                bold: true,
                color: '#ffffff',
              },
              {
                text: s(t('consolidatedBannerSubtitle', lang)),
                fontSize: 8.5,
                color: '#d1fae5',
                margin: [0, 2, 0, 0],
              },
            ],
            fillColor: '#047857',
            margin: [10, 8, 6, 8],
          },
          {
            stack: rightMetaStack,
            fillColor: '#047857',
            margin: [6, 10, 10, 8],
          },
        ],
      ],
    },
    layout: 'noBorders',
    margin: [0, 0, 0, 14],
  });

  // Document Title
  content.push({
    text: s(t('consolidatedDocTitle', lang)),
    fontSize: 15,
    bold: true,
    color: '#0f172a',
    margin: [0, 0, 0, 12],
  });

  const gridBorderLayout = {
    hLineWidth: () => 0.5,
    vLineWidth: () => 0.5,
    hLineColor: () => '#cbd5e1',
    vLineColor: () => '#e2e8f0',
    paddingLeft: () => 5,
    paddingRight: () => 5,
    paddingTop: () => 4,
    paddingBottom: () => 4,
  };

  // Section 1: Objects & Areas
  content.push({
    text: s(t('consolidatedSec1Title', lang)),
    style: 'sectionHeading',
    margin: [0, 0, 0, 6],
  });

  const sec1Body: any[] = [
    [
      { text: s(t('cultureLabel', lang)), style: 'th', fillColor: '#f8fafc' },
      { text: s(t('fieldNameLabel', lang)), style: 'th', fillColor: '#f8fafc' },
      { text: s(t('plannedYieldLabel', lang)), style: 'th', fillColor: '#f8fafc' },
      { text: s(t('sowingDateLabel', lang)), style: 'th', fillColor: '#f8fafc' },
      { text: s(t('fieldAreaLabel', lang)), style: 'thRight', fillColor: '#f8fafc' },
      { text: s(t('consolidatedCostCol', lang)), style: 'thRight', fillColor: '#f8fafc' },
    ],
  ];

  for (const obj of docData.objects) {
    sec1Body.push([
      { text: s(obj.cultureName), style: 'td', bold: true },
      { text: s(obj.fieldName), style: 'td' },
      { text: s(`${obj.plannedYield} t/ha`), style: 'td' },
      { text: s(obj.sowingDateLabel), style: 'td' },
      {
        text: s(`${obj.areaHa} ${loc === 'uk' ? 'га' : 'ha'}`),
        style: 'tdRight',
        bold: true,
      },
      {
        text: pdfCurrencyMap(obj.demandCostByCurrency, loc),
        style: 'tdRight',
        bold: true,
      },
    ]);
  }

  if (docData.objects.length > 1) {
    sec1Body.push([
      {
        text: s(`${t('consolidatedTotalRow', lang)} (${docData.objects.length})`),
        colSpan: 4,
        style: 'td',
        bold: true,
        fillColor: '#f8fafc',
      },
      {},
      {},
      {},
      {
        text: s(`${docData.totalAreaHa} ${loc === 'uk' ? 'га' : 'ha'}`),
        style: 'tdRight',
        bold: true,
        fillColor: '#f8fafc',
      },
      {
        text: pdfCurrencyMap(docData.totals.demandCostByCurrency, loc),
        style: 'tdRight',
        bold: true,
        color: '#065f46',
        fillColor: '#f8fafc',
      },
    ]);
  }

  content.push({
    table: {
      headerRows: 1,
      dontBreakRows: true,
      widths: ['*', '*', 'auto', 'auto', 'auto', 'auto'],
      body: sec1Body,
    },
    layout: gridBorderLayout,
    margin: [0, 0, 0, 14],
  });

  // Section 2: Consolidated Fertilizers, Stock, Prices & Sums
  const sec2Heading = `${t('consolidatedSec2Title', lang)} ${
    deductStock
      ? t('consolidatedSec2WithStock', lang)
      : t('consolidatedSec2WithoutStock', lang)
  }`;
  content.push({
    text: s(sec2Heading),
    style: 'sectionHeading',
    margin: [0, 0, 0, 6],
  });

  const sec2Body: any[] = [
    [
      { text: s(t('consolidatedFertilizersCol', lang)), style: 'thEmerald', fillColor: '#ecfdf5' },
      { text: s(t('consolidatedTotalNeedCol', lang)), style: 'thEmeraldRight', fillColor: '#ecfdf5' },
      { text: s(t('consolidatedInStockCol', lang)), style: 'thEmeraldRight', fillColor: '#ecfdf5' },
      { text: s(t('consolidatedToBuyCol', lang)), style: 'thEmeraldRight', fillColor: '#ecfdf5' },
      { text: s(t('consolidatedPricePerTonCol', lang)), style: 'thEmeraldRight', fillColor: '#ecfdf5' },
      { text: s(t('consolidatedSumCol', lang)), style: 'thEmeraldRight', fillColor: '#ecfdf5' },
    ],
  ];

  for (const group of visibleProcurementGroups) {
    sec2Body.push([
      {
        text: s(group.categoryLabel.toUpperCase()),
        colSpan: 6,
        fontSize: 8,
        bold: true,
        color: '#0c4a6e',
        fillColor: '#f1f5f9',
      },
      {},
      {},
      {},
      {},
      {},
    ]);

    for (const item of group.items) {
      const metaLine = [item.compositionLabel, item.manufacturer].filter(Boolean).join(' • ');
      const fertCell = metaLine
        ? {
            stack: [
              { text: s(item.name), style: 'td', bold: true },
              { text: s(`(${metaLine})`), fontSize: 7.5, color: '#64748b', margin: [0, 1, 0, 0] },
            ],
          }
        : { text: s(item.name), style: 'td', bold: true };

      const stockCell = !deductStock
        ? { text: s(t('consolidatedStockIgnored', lang)), style: 'tdRight', color: '#94a3b8' }
        : item.stockKg > 0
          ? { text: pdfKg(item.stockKg, loc), style: 'tdRight', color: '#475569' }
          : { text: s(t('consolidatedNotInStock', lang)), style: 'tdRight', color: '#94a3b8' };

      const priceCell =
        item.pricePerTon !== null
          ? item.packagingInfo
            ? {
                stack: [
                  { text: pdfMoney(item.pricePerTon, item.currency, loc), style: 'tdRight' },
                  {
                    text: s(item.packagingInfo),
                    fontSize: 7,
                    color: '#94a3b8',
                    alignment: 'right',
                    margin: [0, 1, 0, 0],
                  },
                ],
              }
            : { text: pdfMoney(item.pricePerTon, item.currency, loc), style: 'tdRight' }
          : { text: s(t('consolidatedNoPrice', lang)), style: 'tdRight', color: '#94a3b8' };

      const sumCell =
        item.toBuyCost !== null
          ? hasStockSavings && item.demandCost !== null && item.toBuyKg < item.totalNeedKg
            ? {
                stack: [
                  {
                    text: `~ ${pdfMoney(item.toBuyCost, item.currency, loc)}`,
                    style: 'tdRight',
                    bold: true,
                  },
                  {
                    text: `${loc === 'uk' ? 'повна' : 'full'}: ${pdfMoney(
                      item.demandCost,
                      item.currency,
                      loc
                    )}`,
                    fontSize: 7,
                    color: '#94a3b8',
                    alignment: 'right',
                    margin: [0, 1, 0, 0],
                  },
                ],
              }
            : {
                text: `~ ${pdfMoney(item.toBuyCost, item.currency, loc)}`,
                style: 'tdRight',
                bold: true,
              }
          : { text: '—', style: 'tdRight', color: '#94a3b8' };

      sec2Body.push([
        fertCell,
        { text: pdfKg(item.totalNeedKg, loc), style: 'tdRight' },
        stockCell,
        {
          text: pdfKg(item.toBuyKg, loc),
          style: 'tdRight',
          bold: true,
          color: item.toBuyKg > 0 ? '#047857' : '#94a3b8',
        },
        priceCell,
        sumCell,
      ]);
    }
  }

  content.push({
    table: {
      headerRows: 1,
      dontBreakRows: true,
      widths: ['*', 'auto', 'auto', 'auto', 'auto', 'auto'],
      body: sec2Body,
    },
    layout: gridBorderLayout,
    margin: [0, 0, 0, 6],
  });

  // Totals right-aligned summary
  const totalsStack: any[] = [];
  if (hasStockSavings && Object.keys(docData.totals.demandCostByCurrency).length > 0) {
    totalsStack.push({
      text: [
        { text: s(`${t('consolidatedTotalDemandSum', lang)}: `), color: '#64748b' },
        {
          text: pdfCurrencyMap(docData.totals.demandCostByCurrency, loc),
          bold: true,
          color: '#334155',
        },
      ],
      fontSize: 8.5,
      alignment: 'right',
      margin: [0, 0, 0, 2],
    });
  }
  totalsStack.push({
    text: [
      { text: s(`${t('consolidatedEstimatedSum', lang)}: `), bold: true, color: '#0f172a' },
      {
        text: pdfCurrencyMap(docData.totals.toBuyCostByCurrency, loc),
        bold: true,
        color: '#065f46',
      },
    ],
    fontSize: 10,
    alignment: 'right',
  });
  content.push({ stack: totalsStack, margin: [0, 0, 0, 14] });

  // Section 3: Monthly Delivery Schedule (-30 days)
  const visibleDeliveryMonths = docData.deliverySchedule.months
    .map((mGroup) => {
      const visibleItems = deductStock
        ? mGroup.items.filter((it) => it.toBuyKg > 0.05 || showCoveredByStock)
        : mGroup.items;
      return { mGroup, visibleItems };
    })
    .filter((entry) => entry.visibleItems.length > 0);

  if (visibleDeliveryMonths.length > 0) {
    const sec3Heading =
      (loc === 'uk'
        ? '3. Графік поставок добрив по місяцях (−30 днів до внесення)'
        : loc === 'es'
          ? '3. Cronograma de entregas por mes (−30 días antes de la aplicación)'
          : '3. Monthly Fertilizer Delivery Schedule (−30 days before application)') +
      ' ' +
      (deductStock
        ? t('consolidatedSec3WithStock', lang)
        : t('consolidatedSec3WithoutStock', lang));

    const sec3Note =
      loc === 'uk'
        ? 'Строки поставки розраховано автоматично як дата планового внесення мінус 30 днів та згруповано за місяцями поставки.'
        : loc === 'es'
          ? 'Los plazos de entrega se calculan automáticamente como 30 días antes de la fecha de aplicación y se agrupan por mes.'
          : 'Delivery deadlines are calculated automatically as 30 days prior to planned application and grouped by delivery month.';

    content.push({
      text: s(sec3Heading),
      style: 'sectionHeading',
      margin: [0, 0, 0, 2],
    });
    content.push({
      text: s(sec3Note),
      fontSize: 8,
      color: '#64748b',
      margin: [0, 0, 0, 6],
    });

    const sec3Body: any[] = [
      [
        {
          text: s(
            loc === 'uk'
              ? 'Вид та назва добрива'
              : loc === 'es'
                ? 'Tipo y fertilizante'
                : 'Fertilizer Type & Name'
          ),
          style: 'thAmber',
          fillColor: '#fffbeb',
        },
        {
          text: s(
            loc === 'uk'
              ? 'Строк поставки (−30 дн.)'
              : loc === 'es'
                ? 'Plazo entrega (−30 d.)'
                : 'Delivery Deadline (−30d)'
          ),
          style: 'thAmber',
          fillColor: '#fffbeb',
        },
        {
          text: s(
            deductStock
              ? loc === 'uk'
                ? 'До закупівлі'
                : 'To Buy'
              : loc === 'uk'
                ? 'Кількість'
                : 'Quantity'
          ),
          style: 'thAmberRight',
          fillColor: '#fffbeb',
        },
        {
          text: s(
            loc === 'uk'
              ? 'Орієнтовна вартість'
              : loc === 'es'
                ? 'Costo estimado'
                : 'Estimated Cost'
          ),
          style: 'thAmberRight',
          fillColor: '#fffbeb',
        },
      ],
    ];

    for (const { mGroup, visibleItems } of visibleDeliveryMonths) {
      const monthQty = deductStock ? mGroup.toBuyKg : mGroup.totalKg;
      const monthCostMap = deductStock ? mGroup.toBuyCostByCurrency : mGroup.costByCurrency;
      sec3Body.push([
        {
          text: s(mGroup.monthLabel.toUpperCase()),
          colSpan: 2,
          fontSize: 8,
          bold: true,
          color: '#78350f',
          fillColor: '#f1f5f9',
        },
        {},
        {
          text: pdfKg(monthQty, loc),
          style: 'tdRight',
          bold: true,
          fillColor: '#f1f5f9',
        },
        {
          text: pdfCurrencyMap(monthCostMap, loc),
          style: 'tdRight',
          bold: true,
          color: '#065f46',
          fillColor: '#f1f5f9',
        },
      ]);

      for (const item of visibleItems) {
        const qtyVal = deductStock ? item.toBuyKg : item.quantityKg;
        const costVal = deductStock ? item.toBuyEstimatedCost : item.estimatedCost;

        const qtyCell =
          deductStock && item.toBuyKg < item.quantityKg
            ? {
                stack: [
                  { text: pdfKg(qtyVal, loc), style: 'tdRight', bold: true },
                  {
                    text: `${loc === 'uk' ? 'потреба' : 'need'}: ${pdfKg(item.quantityKg, loc)}`,
                    fontSize: 7,
                    color: '#94a3b8',
                    alignment: 'right',
                    margin: [0, 1, 0, 0],
                  },
                ],
              }
            : { text: pdfKg(qtyVal, loc), style: 'tdRight', bold: true };

        sec3Body.push([
          {
            stack: [
              { text: s(item.name), style: 'td', bold: true },
              { text: s(item.categoryLabel), fontSize: 7.5, color: '#64748b', margin: [0, 1, 0, 0] },
            ],
          },
          {
            stack: [
              { text: s(item.deliveryDeadlineLabel), style: 'td', bold: true, color: '#92400e' },
              {
                text: s(`${loc === 'uk' ? 'внесення' : 'appl.'}: ${item.applicationPeriodLabel}`),
                fontSize: 7.5,
                color: '#64748b',
                margin: [0, 1, 0, 0],
              },
            ],
          },
          qtyCell,
          costVal !== null
            ? {
                text: `~ ${pdfMoney(costVal, item.currency, loc)}`,
                style: 'tdRight',
                bold: true,
              }
            : { text: '—', style: 'tdRight', color: '#94a3b8' },
        ]);
      }
    }

    content.push({
      table: {
        headerRows: 1,
        dontBreakRows: true,
        widths: ['*', 'auto', 'auto', 'auto'],
        body: sec3Body,
      },
      layout: gridBorderLayout,
      margin: [0, 0, 0, 14],
    });
  }

  // Section 4: Detailed Field Programs
  if (docData.detailedPrograms.length > 0) {
    content.push({
      text: s(t('consolidatedSec4Title', lang)),
      style: 'sectionHeading',
      margin: [0, 0, 0, 8],
    });

    for (const prog of docData.detailedPrograms) {
      const hasProgCost = Object.keys(prog.totalCostByCurrency).length > 0;
      content.push({
        columns: [
          {
            text: s(prog.title),
            fontSize: 9.5,
            bold: true,
            color: '#0f172a',
            width: '*',
          },
          ...(hasProgCost
            ? [
                {
                  text: [
                    { text: s(`${t('consolidatedCostCol', lang)}: `), color: '#475569' },
                    {
                      text: pdfCurrencyMap(prog.totalCostByCurrency, loc),
                      bold: true,
                      color: '#065f46',
                    },
                  ],
                  fontSize: 8.5,
                  alignment: 'right',
                  width: 'auto',
                },
              ]
            : []),
        ],
        margin: [0, 2, 0, 4],
      });

      const progBody: any[] = [
        [
          { text: s(t('consolidatedStageCol', lang)), style: 'th', fillColor: '#f8fafc' },
          { text: s(t('consolidatedDateCol', lang)), style: 'th', fillColor: '#f8fafc' },
          { text: s(t('consolidatedFertilizersCol', lang)), style: 'th', fillColor: '#f8fafc' },
          { text: s(t('consolidatedRateCol', lang)), style: 'thRight', fillColor: '#f8fafc' },
          { text: s(t('consolidatedFieldQtyCol', lang)), style: 'thRight', fillColor: '#f8fafc' },
          { text: s(t('consolidatedCostCol', lang)), style: 'thRight', fillColor: '#f8fafc' },
        ],
      ];

      for (const st of prog.stages) {
        const span = st.fertilizers.length;
        st.fertilizers.forEach((fert, fIdx) => {
          const metaLine = [fert.compositionLabel, fert.manufacturer].filter(Boolean).join(' • ');
          const fertCell = metaLine
            ? {
                stack: [
                  { text: s(fert.name), style: 'td', bold: true },
                  {
                    text: s(`(${metaLine})`),
                    fontSize: 7.5,
                    color: '#64748b',
                    margin: [0, 1, 0, 0],
                  },
                ],
              }
            : { text: s(fert.name), style: 'td', bold: true };

          const stageCell =
            fIdx === 0
              ? {
                  text: s(st.stageNo),
                  style: 'td',
                  bold: true,
                  color: '#334155',
                  ...(span > 1 ? { rowSpan: span } : {}),
                }
              : {};

          const dateCell =
            fIdx === 0
              ? {
                  text: s(st.dateLabel),
                  style: 'td',
                  color: '#334155',
                  ...(span > 1 ? { rowSpan: span } : {}),
                }
              : {};

          progBody.push([
            stageCell,
            dateCell,
            fertCell,
            {
              text: s(`${fert.rateKgPerHa} ${loc === 'uk' ? 'кг/га' : 'kg/ha'}`),
              style: 'tdRight',
            },
            {
              text: pdfKg(fert.totalKg, loc),
              style: 'tdRight',
              bold: true,
              color: '#047857',
            },
            {
              text:
                fert.cost !== null ? pdfMoney(fert.cost, fert.currency, loc) : '—',
              style: 'tdRight',
            },
          ]);
        });
      }

      content.push({
        table: {
          headerRows: 1,
          dontBreakRows: true,
          widths: ['auto', 'auto', '*', 'auto', 'auto', 'auto'],
          body: progBody,
        },
        layout: gridBorderLayout,
        margin: [0, 0, 0, 12],
      });
    }
  }

  const docDefinition: any = {
    pageSize: 'A4',
    pageOrientation: 'portrait',
    pageMargins: [24, 24, 24, 34],
    defaultStyle: {
      font: 'Roboto',
      fontSize: 8.5,
      color: '#0f172a',
      lineHeight: 1.2,
    },
    styles: {
      sectionHeading: {
        fontSize: 11,
        bold: true,
        color: '#065f46',
      },
      th: {
        fontSize: 8,
        bold: true,
        color: '#334155',
      },
      thRight: {
        fontSize: 8,
        bold: true,
        color: '#334155',
        alignment: 'right',
      },
      thEmerald: {
        fontSize: 8,
        bold: true,
        color: '#064e3b',
      },
      thEmeraldRight: {
        fontSize: 8,
        bold: true,
        color: '#064e3b',
        alignment: 'right',
      },
      thAmber: {
        fontSize: 8,
        bold: true,
        color: '#78350f',
      },
      thAmberRight: {
        fontSize: 8,
        bold: true,
        color: '#78350f',
        alignment: 'right',
      },
      td: {
        fontSize: 8,
        color: '#0f172a',
      },
      tdRight: {
        fontSize: 8,
        color: '#0f172a',
        alignment: 'right',
      },
    },
    footer: (currentPage: number, pageCount: number) => ({
      columns: [
        {
          text: s(farmName ? `HarvestConsulting • ${farmName}` : 'HarvestConsulting'),
          fontSize: 8,
          color: '#94a3b8',
          margin: [24, 8, 0, 0],
        },
        {
          text: `${currentPage} / ${pageCount}`,
          fontSize: 8.5,
          color: '#64748b',
          alignment: 'right',
          margin: [0, 8, 24, 0],
        },
      ],
    }),
    content,
  };

  const pdfMake = await loadPdfMake();
  const pdfDoc = pdfMake.createPdf(docDefinition);
  const blob: Blob = await pdfDoc.getBlob();
  if (!blob || blob.size === 0) {
    throw new Error('Generated PDF blob is empty');
  }

  const dateSlug = new Date().toISOString().slice(0, 10);
  const filename = options.filename || `HarvestConsulting_Zvedenyi_Zvit_${dateSlug}.pdf`;
  triggerBlobDownload(blob, filename);
}
