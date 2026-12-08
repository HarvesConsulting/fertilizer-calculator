import React, { useEffect, useState } from 'react';
import type {
  CompatibilityRule,
  CompatibilityStatus,
  FarmProfile,
  FertilizerCatalogItem,
  FertilizerPriceItem,
  FertilizerStockItem,
  PriceParseRequest,
  PriceParseTarget,
  StockMovement,
} from '../types';
import { auth } from '../firebase';
import {
  CLOUD_SYNC_EVENT,
  deleteCatalogItemFromCloud,
  deleteCompatibilityRuleFromCloud,
  deletePriceItemFromCloud,
  deleteStockItemFromCloud,
  pushCatalogItemToCloud,
  pushCompatibilityRuleToCloud,
  pushPriceItemToCloud,
  pushStockItemToCloud,
  pushStockMovementToCloud,
} from '../utils/cloudSync';
import {
  DB_STORAGE_KEYS,
  INITIAL_COMPATIBILITY_RULES,
  INITIAL_FERTILIZER_CATALOG,
  INITIAL_PRICE_ITEMS,
  loadCatalogFromStorage,
  loadFromDbStorage,
  saveToDbStorage,
} from '../data/fertilizerDatabases';
import {
  DEFAULT_FARM_ID,
  loadFarmMovements,
  loadFarmStock,
  saveFarmMovements,
  saveFarmStock,
} from '../utils/farmProfiles';
import { Language, t } from '../i18n';
import { StockDatabaseTab } from './databases/StockDatabaseTab';
import { CompatibilityDatabaseTab } from './databases/CompatibilityDatabaseTab';
import { PricesDatabaseTab } from './databases/PricesDatabaseTab';
import { CatalogDatabaseTab } from './databases/CatalogDatabaseTab';

export type DatabaseTabId = 'stock' | 'compatibility' | 'prices' | 'catalog';

interface DatabasesHubProps {
  lang: Language;
  farmId?: string;
  farmName?: string;
  farmProfile?: FarmProfile;
  initialTab?: DatabaseTabId;
  onTabChange?: (tab: DatabaseTabId) => void;
  priceParseRequest?: PriceParseRequest | null;
  analysisFertilizerTargets?: PriceParseTarget[];
}

export const DatabasesHub: React.FC<DatabasesHubProps> = ({
  lang,
  farmId = DEFAULT_FARM_ID,
  farmName,
  farmProfile,
  initialTab = 'stock',
  onTabChange,
  priceParseRequest = null,
  analysisFertilizerTargets = [],
}) => {
  const loc = lang === 'uk' ? 'uk' : lang === 'es' ? 'es' : 'en';
  const [activeTab, setActiveTab] = useState<DatabaseTabId>(initialTab);

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);

  const [catalog, setCatalog] = useState<FertilizerCatalogItem[]>(() =>
    loadCatalogFromStorage()
  );
  const [stock, setStock] = useState<FertilizerStockItem[]>(() =>
    loadFarmStock(farmId)
  );
  const [movements, setMovements] = useState<StockMovement[]>(() =>
    loadFarmMovements(farmId)
  );
  const [rules, setRules] = useState<CompatibilityRule[]>(() =>
    loadFromDbStorage(DB_STORAGE_KEYS.COMPATIBILITY, INITIAL_COMPATIBILITY_RULES)
  );
  const [prices, setPrices] = useState<FertilizerPriceItem[]>(() =>
    loadFromDbStorage(DB_STORAGE_KEYS.PRICES, INITIAL_PRICE_ITEMS)
  );

  useEffect(() => saveToDbStorage(DB_STORAGE_KEYS.CATALOG, catalog), [catalog]);
  useEffect(() => saveFarmStock(farmId, stock), [farmId, stock]);
  useEffect(() => saveFarmMovements(farmId, movements), [farmId, movements]);
  useEffect(() => saveToDbStorage(DB_STORAGE_KEYS.COMPATIBILITY, rules), [rules]);
  useEffect(() => saveToDbStorage(DB_STORAGE_KEYS.PRICES, prices), [prices]);

  // Reload databases immediately whenever cloud sync updates localStorage
  useEffect(() => {
    const handleCloudSynced = () => {
      setCatalog(loadCatalogFromStorage());
      setStock(loadFarmStock(farmId));
      setMovements(loadFarmMovements(farmId));
      setRules(loadFromDbStorage(DB_STORAGE_KEYS.COMPATIBILITY, INITIAL_COMPATIBILITY_RULES));
      setPrices(loadFromDbStorage(DB_STORAGE_KEYS.PRICES, INITIAL_PRICE_ITEMS));
    };
    window.addEventListener(CLOUD_SYNC_EVENT, handleCloudSynced);
    return () => window.removeEventListener(CLOUD_SYNC_EVENT, handleCloudSynced);
  }, [farmId]);

  const resolvedFarmProfile: FarmProfile = farmProfile || {
    id: farmId,
    name: farmName || 'Основне господарство',
    createdAt: new Date().toISOString(),
  };

  const syncIfSignedIn = (fn: (uid: string) => Promise<unknown>) => {
    const uid = auth.currentUser?.uid;
    if (!uid) return;
    void fn(uid).catch((err) => console.error('Cloud DB sync write failed:', err));
  };

  // Catalog handlers
  const handleAddCatalogItem = (item: Omit<FertilizerCatalogItem, 'id'>) => {
    const newItem: FertilizerCatalogItem = {
      ...item,
      id: `fert-${Date.now()}`,
    };
    setCatalog((prev) => [newItem, ...prev]);
    syncIfSignedIn((uid) => pushCatalogItemToCloud(uid, newItem));
  };

  const handleUpdateCatalogItem = (updated: FertilizerCatalogItem) => {
    setCatalog((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
    syncIfSignedIn((uid) => pushCatalogItemToCloud(uid, updated));
  };

  const handleDeleteCatalogItem = (id: string) => {
    setCatalog((prev) => prev.filter((c) => c.id !== id));
    syncIfSignedIn((uid) => deleteCatalogItemFromCloud(uid, id));
  };

  const handleResetCatalog = () => {
    setCatalog(INITIAL_FERTILIZER_CATALOG);
  };

  // Stock handlers
  const handleAddStock = (item: Omit<FertilizerStockItem, 'id' | 'updatedAt'>) => {
    const now = new Date().toISOString();
    const newId = `stock-${Date.now()}`;
    const newItem: FertilizerStockItem = {
      ...item,
      id: newId,
      updatedAt: now,
    };
    setStock((prev) => [newItem, ...prev]);
    syncIfSignedIn((uid) => pushStockItemToCloud(uid, resolvedFarmProfile, newItem));
    if (item.quantityKg > 0) {
      const fertName = catalog.find((c) => c.id === item.fertilizerId)?.name || item.fertilizerId;
      const newMov: StockMovement = {
        id: `mov-${Date.now()}`,
        stockId: newId,
        fertilizerName: fertName,
        warehouse: item.warehouse,
        type: 'in',
        amountKg: item.quantityKg,
        date: now,
        comment: item.notes || (loc === 'uk' ? 'Початковий запис на склад' : 'Initial stock entry'),
      };
      setMovements((prev) => [newMov, ...prev]);
      syncIfSignedIn((uid) => pushStockMovementToCloud(uid, resolvedFarmProfile, newMov));
    }
  };

  const handleAdjustStock = (stockId: string, type: 'in' | 'out', amountKg: number, comment: string) => {
    const now = new Date().toISOString();
    const target = stock.find((s) => s.id === stockId);
    if (!target) return;

    const nextQty = type === 'in' ? target.quantityKg + amountKg : Math.max(0, target.quantityKg - amountKg);
    const updatedTarget: FertilizerStockItem = { ...target, quantityKg: nextQty, updatedAt: now };

    setStock((prev) => prev.map((s) => (s.id === stockId ? updatedTarget : s)));
    syncIfSignedIn((uid) => pushStockItemToCloud(uid, resolvedFarmProfile, updatedTarget));

    const fertName = catalog.find((c) => c.id === target.fertilizerId)?.name || target.fertilizerId;
    const newMov: StockMovement = {
      id: `mov-${Date.now()}`,
      stockId,
      fertilizerName: fertName,
      warehouse: target.warehouse,
      type,
      amountKg,
      date: now,
      comment: comment || undefined,
    };
    setMovements((prev) => [newMov, ...prev]);
    syncIfSignedIn((uid) => pushStockMovementToCloud(uid, resolvedFarmProfile, newMov));
  };

  const handleDeleteStock = (id: string) => {
    setStock((prev) => prev.filter((s) => s.id !== id));
    syncIfSignedIn((uid) => deleteStockItemFromCloud(uid, farmId, id));
  };

  // Compatibility handlers
  const handleSaveRule = (
    fertAId: string,
    fertBId: string,
    status: CompatibilityStatus,
    reason: string
  ) => {
    let changedRule: CompatibilityRule | null = null;
    let deletedRuleId: string | null = null;
    setRules((prev) => {
      const existingIdx = prev.findIndex(
        (r) =>
          (r.fertAId === fertAId && r.fertBId === fertBId) ||
          (r.fertAId === fertBId && r.fertBId === fertAId)
      );
      if (status === 'compatible' && !reason) {
        if (existingIdx !== -1) {
          deletedRuleId = prev[existingIdx].id;
          return prev.filter((_, idx) => idx !== existingIdx);
        }
        return prev;
      }
      if (existingIdx !== -1) {
        const next = [...prev];
        changedRule = { ...next[existingIdx], status, reason };
        next[existingIdx] = changedRule;
        return next;
      }
      changedRule = {
        id: `rule-${Date.now()}`,
        fertAId,
        fertBId,
        status,
        reason,
      };
      return [...prev, changedRule];
    });
    if (deletedRuleId) {
      const idToDelete = deletedRuleId;
      syncIfSignedIn((uid) => deleteCompatibilityRuleFromCloud(uid, idToDelete));
    } else if (changedRule) {
      const ruleToPush = changedRule;
      syncIfSignedIn((uid) => pushCompatibilityRuleToCloud(uid, ruleToPush));
    }
  };

  const handleDeleteRule = (id: string) => {
    setRules((prev) => prev.filter((r) => r.id !== id));
    syncIfSignedIn((uid) => deleteCompatibilityRuleFromCloud(uid, id));
  };

  const handleResetRules = () => {
    setRules(INITIAL_COMPATIBILITY_RULES);
  };

  // Price handlers
  const handleAddPrice = (
    item: Omit<FertilizerPriceItem, 'id' | 'history' | 'updatedAt'> & { date: string }
  ) => {
    const newItem: FertilizerPriceItem = {
      id: `price-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      fertilizerId: item.fertilizerId,
      supplier: item.supplier,
      currency: item.currency,
      currentPricePerTon: item.currentPricePerTon,
      updatedAt: item.date,
      sourceType: item.sourceType,
      sourceUrl: item.sourceUrl,
      sourceTitle: item.sourceTitle,
      packagingInfo: item.packagingInfo,
      lastParsedAt: item.lastParsedAt,
      history: [
        {
          date: item.date,
          price: item.currentPricePerTon,
          supplier: item.supplier,
          sourceType: item.sourceType,
          sourceUrl: item.sourceUrl,
          packagingInfo: item.packagingInfo,
        },
      ],
      notes: item.notes,
    };
    setPrices((prev) => [newItem, ...prev]);
    syncIfSignedIn((uid) => pushPriceItemToCloud(uid, newItem));
  };

  const handleUpsertPrice = (
    item: Omit<FertilizerPriceItem, 'id' | 'history' | 'updatedAt'> & { date: string }
  ) => {
    let savedRecord: FertilizerPriceItem | null = null;
    setPrices((prev) => {
      const idx = prev.findIndex(
        (p) =>
          p.fertilizerId === item.fertilizerId &&
          p.supplier.trim().toLowerCase() === item.supplier.trim().toLowerCase() &&
          p.currency === item.currency
      );
      if (idx === -1) {
        const newItem: FertilizerPriceItem = {
          id: `price-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          fertilizerId: item.fertilizerId,
          supplier: item.supplier,
          currency: item.currency,
          currentPricePerTon: item.currentPricePerTon,
          updatedAt: item.date,
          sourceType: item.sourceType,
          sourceUrl: item.sourceUrl,
          sourceTitle: item.sourceTitle,
          packagingInfo: item.packagingInfo,
          lastParsedAt: item.lastParsedAt,
          history: [
            {
              date: item.date,
              price: item.currentPricePerTon,
              supplier: item.supplier,
              sourceType: item.sourceType,
              sourceUrl: item.sourceUrl,
              packagingInfo: item.packagingInfo,
            },
          ],
          notes: item.notes,
        };
        savedRecord = newItem;
        return [newItem, ...prev];
      }

      const existing = prev[idx];
      const nextHistory = [
        ...existing.history,
        {
          date: item.date,
          price: item.currentPricePerTon,
          supplier: item.supplier,
          sourceType: item.sourceType,
          sourceUrl: item.sourceUrl,
          packagingInfo: item.packagingInfo,
        },
      ].sort((a, b) => a.date.localeCompare(b.date));
      const latest = nextHistory[nextHistory.length - 1];
      const next = [...prev];
      const updatedItem: FertilizerPriceItem = {
        ...existing,
        currentPricePerTon: latest.price,
        updatedAt: latest.date,
        sourceType: item.sourceType,
        sourceUrl: item.sourceUrl ?? existing.sourceUrl,
        sourceTitle: item.sourceTitle ?? existing.sourceTitle,
        packagingInfo: item.packagingInfo ?? existing.packagingInfo,
        lastParsedAt: item.lastParsedAt ?? existing.lastParsedAt,
        notes: item.notes || existing.notes,
        history: nextHistory,
      };
      savedRecord = updatedItem;
      next[idx] = updatedItem;
      return next;
    });
    if (savedRecord) {
      const recordToPush = savedRecord;
      syncIfSignedIn((uid) => pushPriceItemToCloud(uid, recordToPush));
    }
  };

  const handleLogPriceUpdate = (
    priceId: string,
    newPrice: number,
    date: string,
    supplier: string,
    meta?: {
      sourceType?: 'manual' | 'web_parsed';
      sourceUrl?: string;
      packagingInfo?: string;
      lastParsedAt?: string;
    }
  ) => {
    let updatedRecord: FertilizerPriceItem | null = null;
    setPrices((prev) =>
      prev.map((item) => {
        if (item.id !== priceId) return item;
        const resolvedSourceType = meta?.sourceType || 'manual';
        const resolvedSourceUrl = meta?.sourceUrl ?? item.sourceUrl;
        const resolvedPackaging = meta?.packagingInfo;
        const nextHistory = [
          ...item.history,
          {
            date,
            price: newPrice,
            supplier,
            sourceType: resolvedSourceType,
            sourceUrl: resolvedSourceUrl,
            packagingInfo: resolvedPackaging,
          },
        ].sort((a, b) => a.date.localeCompare(b.date));
        const latest = nextHistory[nextHistory.length - 1];
        updatedRecord = {
          ...item,
          supplier: supplier || item.supplier,
          currentPricePerTon: latest.price,
          updatedAt: latest.date,
          sourceType: resolvedSourceType,
          sourceUrl: resolvedSourceUrl,
          packagingInfo: resolvedPackaging ?? item.packagingInfo,
          lastParsedAt: meta?.lastParsedAt ?? item.lastParsedAt,
          history: nextHistory,
        };
        return updatedRecord;
      })
    );
    if (updatedRecord) {
      const recordToPush = updatedRecord;
      syncIfSignedIn((uid) => pushPriceItemToCloud(uid, recordToPush));
    }
  };

  const handleDeletePrice = (id: string) => {
    setPrices((prev) => prev.filter((p) => p.id !== id));
    syncIfSignedIn((uid) => deletePriceItemFromCloud(uid, id));
  };

  const handleImportPrices = (imported: FertilizerPriceItem[]) => {
    if (!Array.isArray(imported) || imported.length === 0) return;
    const recordsToSync: FertilizerPriceItem[] = [];
    setPrices((prev) => {
      const next = [...prev];
      for (const incoming of imported) {
        const keyFert = incoming.fertilizerId;
        const keySupplier = incoming.supplier.trim().toLowerCase();
        const keyCurrency = incoming.currency;
        const idx = next.findIndex(
          (p) =>
            p.fertilizerId === keyFert &&
            p.supplier.trim().toLowerCase() === keySupplier &&
            p.currency === keyCurrency
        );
        if (idx === -1) {
          next.unshift(incoming);
          recordsToSync.push(incoming);
        } else {
          const existing = next[idx];
          const mergedHistoryMap = new Map<string, FertilizerPriceItem['history'][number]>();
          for (const pt of [...existing.history, ...incoming.history]) {
            mergedHistoryMap.set(`${pt.date}::${pt.price}`, pt);
          }
          const mergedHistory = Array.from(mergedHistoryMap.values()).sort((a, b) =>
            a.date.localeCompare(b.date)
          );
          const latest = mergedHistory[mergedHistory.length - 1];
          const mergedItem: FertilizerPriceItem = {
            ...existing,
            currentPricePerTon: latest ? latest.price : incoming.currentPricePerTon,
            updatedAt: latest ? latest.date : incoming.updatedAt,
            sourceType: incoming.sourceType || existing.sourceType,
            sourceUrl: incoming.sourceUrl ?? existing.sourceUrl,
            sourceTitle: incoming.sourceTitle ?? existing.sourceTitle,
            packagingInfo: incoming.packagingInfo ?? existing.packagingInfo,
            lastParsedAt: incoming.lastParsedAt ?? existing.lastParsedAt,
            notes: incoming.notes || existing.notes,
            history: mergedHistory.length > 0 ? mergedHistory : existing.history,
          };
          next[idx] = mergedItem;
          recordsToSync.push(mergedItem);
        }
      }
      return next;
    });
    if (recordsToSync.length > 0) {
      syncIfSignedIn(async (uid) => {
        for (const rec of recordsToSync) {
          await pushPriceItemToCloud(uid, rec);
        }
      });
    }
  };

  const tabs: { id: DatabaseTabId; label: string; count: number }[] = [
    {
      id: 'stock',
      label: loc === 'uk' ? 'База залишків добрив' : loc === 'es' ? 'Inventario' : 'Stock Database',
      count: stock.length,
    },
    {
      id: 'compatibility',
      label: loc === 'uk' ? 'База сумісності добрив' : loc === 'es' ? 'Compatibilidad' : 'Compatibility DB',
      count: rules.length,
    },
    {
      id: 'prices',
      label: loc === 'uk' ? 'База цін та моніторинг' : loc === 'es' ? 'Precios y Monitoreo' : 'Prices & Monitoring',
      count: prices.length,
    },
    {
      id: 'catalog',
      label: loc === 'uk' ? 'База всіх добрив' : loc === 'es' ? 'Todos los Fertilizantes' : 'All Fertilizers DB',
      count: catalog.length,
    },
  ];

  return (
    <main className="bg-white rounded-2xl border border-slate-200 p-5 md:p-8 space-y-6">
      {/* Page header */}
      <div className="border-b border-slate-200 pb-5">
        <div className="space-y-1 max-w-3xl">
          <h2 className="text-2xl font-bold text-slate-900 tracking-tight">{t('dbPageTitle', lang)}</h2>
          <p className="text-sm text-slate-600 leading-relaxed">{t('dbPageSubtitle', lang)}</p>
        </div>
      </div>

      {/* 4 Databases Tab Switcher + Scope Indicator */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5 p-1 bg-slate-100 rounded-xl w-full lg:w-fit">
          {tabs.map((tab) => {
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setActiveTab(tab.id);
                  onTabChange?.(tab.id);
                }}
                className={`px-3.5 py-2 text-sm font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 flex items-center gap-2 ${
                  isActive
                    ? 'bg-white text-emerald-700 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <span>{tab.label}</span>
                <span className={`text-xs tabular-nums ${isActive ? 'text-emerald-600' : 'text-slate-400'}`}>
                  ({tab.count})
                </span>
              </button>
            );
          })}
        </div>

        <div className="text-xs font-medium text-slate-500 whitespace-nowrap">
          {activeTab === 'stock' ? (
            <span className="text-emerald-700 font-semibold">
              {t('farmScopedDbNotice', lang, { name: farmName || '' })}
            </span>
          ) : (
            <span>{t('farmSharedDbNotice', lang)}</span>
          )}
        </div>
      </div>

      {/* Active Database Panel */}
      <div>
        {activeTab === 'stock' && (
          <StockDatabaseTab
            catalog={catalog}
            stock={stock}
            movements={movements}
            onAddStock={handleAddStock}
            onAdjustStock={handleAdjustStock}
            onDeleteStock={handleDeleteStock}
            lang={lang}
          />
        )}
        {activeTab === 'compatibility' && (
          <CompatibilityDatabaseTab
            catalog={catalog}
            rules={rules}
            onSaveRule={handleSaveRule}
            onDeleteRule={handleDeleteRule}
            onResetDefaults={handleResetRules}
            lang={lang}
          />
        )}
        {activeTab === 'prices' && (
          <PricesDatabaseTab
            catalog={catalog}
            prices={prices}
            onAddPrice={handleAddPrice}
            onUpsertPrice={handleUpsertPrice}
            onLogPriceUpdate={handleLogPriceUpdate}
            onDeletePrice={handleDeletePrice}
            onImportPrices={handleImportPrices}
            lang={lang}
            parseRequest={priceParseRequest}
            analysisTargets={analysisFertilizerTargets}
          />
        )}
        {activeTab === 'catalog' && (
          <CatalogDatabaseTab
            catalog={catalog}
            onAdd={handleAddCatalogItem}
            onUpdate={handleUpdateCatalogItem}
            onDelete={handleDeleteCatalogItem}
            onResetDefaults={handleResetCatalog}
            lang={lang}
          />
        )}
      </div>
    </main>
  );
};
