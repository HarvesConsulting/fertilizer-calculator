import React, { useEffect, useRef, useState } from 'react';
import type {
  CompatibilityRule,
  CompatibilityStatus,
  CurrencyCode,
  FarmProfile,
  FertilizerCatalogItem,
  FertilizerPriceItem,
  FertilizerStockItem,
  PriceParseRequest,
  PriceParseTarget,
  SavedReport,
  SavedSoilAnalysis,
  StockMovement,
} from '../types';
import { auth } from '../firebase';
import {
  CLOUD_SYNC_EVENT,
  deleteCatalogItemFromCloud,
  deleteCompatibilityRuleFromCloud,
  deletePriceItemFromCloud,
  deleteSoilAnalysisFromCloud,
  deleteStockItemFromCloud,
  pushCatalogItemToCloud,
  pushCompatibilityRuleToCloud,
  pushPriceItemToCloud,
  pushSoilAnalysisToCloud,
  pushStockItemToCloud,
  pushStockMovementToCloud,
} from '../utils/cloudSync';
import { CATALOG_UPDATED_EVENT } from '../utils/catalogStorage';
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
  deleteFarmSoilAnalysis,
  loadFarmMovements,
  loadFarmReports,
  loadFarmSoilAnalyses,
  loadFarmStock,
  saveFarmMovements,
  saveFarmStock,
  updateFarmSoilAnalysisById,
  upsertFarmSoilAnalysis,
} from '../utils/farmProfiles';
import { Language, t } from '../i18n';
import { StockDatabaseTab } from './databases/StockDatabaseTab';
import { CompatibilityDatabaseTab } from './databases/CompatibilityDatabaseTab';
import { PricesDatabaseTab } from './databases/PricesDatabaseTab';
import { CatalogDatabaseTab } from './databases/CatalogDatabaseTab';
import {
  FieldPassportsDatabaseTab,
  type SoilPassportDraft,
} from './databases/FieldPassportsDatabaseTab';

export type DatabaseTabId = 'fields' | 'stock' | 'compatibility' | 'prices' | 'catalog';

interface DatabasesHubProps {
  lang: Language;
  farmId?: string;
  farmName?: string;
  farmProfile?: FarmProfile;
  initialTab?: DatabaseTabId;
  onTabChange?: (tab: DatabaseTabId) => void;
  priceParseRequest?: PriceParseRequest | null;
  analysisFertilizerTargets?: PriceParseTarget[];
  onUseFieldInCalculator?: (passport: SavedSoilAnalysis) => void;
}

export const DatabasesHub: React.FC<DatabasesHubProps> = ({
  lang,
  farmId = DEFAULT_FARM_ID,
  farmName,
  farmProfile,
  initialTab = 'fields',
  onTabChange,
  priceParseRequest = null,
  analysisFertilizerTargets = [],
  onUseFieldInCalculator,
}) => {
  const loc = lang === 'uk' ? 'uk' : lang === 'es' ? 'es' : 'en';
  const [activeTab, setActiveTab] = useState<DatabaseTabId>(initialTab);

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);

  const selectTab = (tab: DatabaseTabId) => {
    setActiveTab(tab);
    onTabChange?.(tab);
  };

  const [soilAnalyses, setSoilAnalyses] = useState<SavedSoilAnalysis[]>(() =>
    loadFarmSoilAnalyses(farmId)
  );
  const [farmReports, setFarmReports] = useState<SavedReport[]>(() =>
    loadFarmReports(farmId)
  );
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

  const rulesRef = useRef<CompatibilityRule[]>(rules);
  const pricesRef = useRef<FertilizerPriceItem[]>(prices);
  rulesRef.current = rules;
  pricesRef.current = prices;

  useEffect(() => saveToDbStorage(DB_STORAGE_KEYS.CATALOG, catalog), [catalog]);
  useEffect(() => saveFarmStock(farmId, stock), [farmId, stock]);
  useEffect(() => saveFarmMovements(farmId, movements), [farmId, movements]);
  useEffect(() => saveToDbStorage(DB_STORAGE_KEYS.COMPATIBILITY, rules), [rules]);
  useEffect(() => saveToDbStorage(DB_STORAGE_KEYS.PRICES, prices), [prices]);

  // Reload databases immediately whenever cloud sync updates localStorage
  useEffect(() => {
    const handleCloudSynced = () => {
      const nextRules = loadFromDbStorage(DB_STORAGE_KEYS.COMPATIBILITY, INITIAL_COMPATIBILITY_RULES);
      const nextPrices = loadFromDbStorage(DB_STORAGE_KEYS.PRICES, INITIAL_PRICE_ITEMS);
      rulesRef.current = nextRules;
      pricesRef.current = nextPrices;
      setSoilAnalyses(loadFarmSoilAnalyses(farmId));
      setFarmReports(loadFarmReports(farmId));
      setCatalog(loadCatalogFromStorage());
      setStock(loadFarmStock(farmId));
      setMovements(loadFarmMovements(farmId));
      setRules(nextRules);
      setPrices(nextPrices);
    };
    window.addEventListener(CLOUD_SYNC_EVENT, handleCloudSynced);
    window.addEventListener(CATALOG_UPDATED_EVENT, handleCloudSynced);
    return () => {
      window.removeEventListener(CLOUD_SYNC_EVENT, handleCloudSynced);
      window.removeEventListener(CATALOG_UPDATED_EVENT, handleCloudSynced);
    };
  }, [farmId]);

  const resolvedFarmProfile: FarmProfile = farmProfile || {
    id: farmId,
    name: farmName || 'Основне господарство',
    createdAt: new Date().toISOString(),
  };

  const syncIfSignedIn = (fn: (uid: string) => Promise<unknown>) => {
    const uid = auth?.currentUser?.uid;
    if (!uid) return;
    void fn(uid).catch((err) => console.error('Cloud DB sync write failed:', err));
  };

  // Field Passport (Soil Analysis) handlers
  const handleCreateSoilPassport = (draft: SoilPassportDraft) => {
    const { item, all } = upsertFarmSoilAnalysis(farmId, draft);
    setSoilAnalyses(all);
    syncIfSignedIn((uid) => pushSoilAnalysisToCloud(uid, resolvedFarmProfile, item));
  };

  const handleUpdateSoilPassport = (id: string, draft: SoilPassportDraft) => {
    const updated = updateFarmSoilAnalysisById(farmId, id, draft);
    if (!updated) return;
    setSoilAnalyses(updated.all);
    syncIfSignedIn((uid) => pushSoilAnalysisToCloud(uid, resolvedFarmProfile, updated.item));
  };

  const handleDeleteSoilPassport = (id: string) => {
    const remaining = deleteFarmSoilAnalysis(farmId, id);
    setSoilAnalyses(remaining);
    syncIfSignedIn((uid) => deleteSoilAnalysisFromCloud(uid, farmId, id));
  };

  const handleImportSoilPassports = (drafts: SoilPassportDraft[]) => {
    if (!drafts.length) return;
    const savedItems: SavedSoilAnalysis[] = [];
    let latestAll = soilAnalyses;
    drafts.forEach((draft) => {
      const { item, all } = upsertFarmSoilAnalysis(farmId, draft);
      savedItems.push(item);
      latestAll = all;
    });
    setSoilAnalyses(latestAll);
    if (savedItems.length > 0) {
      syncIfSignedIn(async (uid) => {
        for (const rec of savedItems) {
          await pushSoilAnalysisToCloud(uid, resolvedFarmProfile, rec);
        }
      });
    }
  };

  // Catalog handlers
  const handleAddCatalogItem = (item: Omit<FertilizerCatalogItem, 'id'>): string => {
    const newItem: FertilizerCatalogItem = {
      ...item,
      id: `fert-${Date.now()}`,
    };
    setCatalog((prev) => [newItem, ...prev]);
    syncIfSignedIn((uid) => pushCatalogItemToCloud(uid, newItem));
    return newItem.id;
  };

  const handleUpdateCatalogItem = (updated: FertilizerCatalogItem) => {
    setCatalog((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
    syncIfSignedIn((uid) => pushCatalogItemToCloud(uid, updated));
  };

  const handleDeleteCatalogItem = (id: string) => {
    setCatalog((prev) => prev.filter((c) => c.id !== id));
    syncIfSignedIn((uid) => deleteCatalogItemFromCloud(uid, id));
  };

  const handleDeleteFertilizerWithPrices = (fertilizerId: string) => {
    setCatalog((prev) => prev.filter((c) => c.id !== fertilizerId));
    syncIfSignedIn((uid) => deleteCatalogItemFromCloud(uid, fertilizerId));

    const matchingPrices = pricesRef.current.filter((p) => p.fertilizerId === fertilizerId);
    if (matchingPrices.length > 0) {
      const nextPrices = pricesRef.current.filter((p) => p.fertilizerId !== fertilizerId);
      pricesRef.current = nextPrices;
      setPrices(nextPrices);
      syncIfSignedIn(async (uid) => {
        for (const p of matchingPrices) {
          await deletePriceItemFromCloud(uid, p.id);
        }
      });
    }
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
    const prev = rulesRef.current;
    const existingIdx = prev.findIndex(
      (r) =>
        (r.fertAId === fertAId && r.fertBId === fertBId) ||
        (r.fertAId === fertBId && r.fertBId === fertAId)
    );
    if (status === 'compatible' && !reason) {
      if (existingIdx !== -1) {
        const deletedRuleId = prev[existingIdx].id;
        const next = prev.filter((_, idx) => idx !== existingIdx);
        rulesRef.current = next;
        setRules(next);
        syncIfSignedIn((uid) => deleteCompatibilityRuleFromCloud(uid, deletedRuleId));
      }
      return;
    }

    let changedRule: CompatibilityRule;
    let next: CompatibilityRule[];
    if (existingIdx !== -1) {
      next = [...prev];
      changedRule = { ...next[existingIdx], status, reason };
      next[existingIdx] = changedRule;
    } else {
      changedRule = {
        id: `rule-${Date.now()}`,
        fertAId,
        fertBId,
        status,
        reason,
      };
      next = [...prev, changedRule];
    }
    rulesRef.current = next;
    setRules(next);
    syncIfSignedIn((uid) => pushCompatibilityRuleToCloud(uid, changedRule));
  };

  const handleDeleteRule = (id: string) => {
    const next = rulesRef.current.filter((r) => r.id !== id);
    rulesRef.current = next;
    setRules(next);
    syncIfSignedIn((uid) => deleteCompatibilityRuleFromCloud(uid, id));
  };

  const handleResetRules = () => {
    rulesRef.current = INITIAL_COMPATIBILITY_RULES;
    setRules(INITIAL_COMPATIBILITY_RULES);
  };

  // Price handlers (compute synchronously via pricesRef so batch saves & Firestore pushes never drop items)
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
    const next = [newItem, ...pricesRef.current];
    pricesRef.current = next;
    setPrices(next);
    syncIfSignedIn((uid) => pushPriceItemToCloud(uid, newItem));
  };

  const handleUpsertPrice = (
    item: Omit<FertilizerPriceItem, 'id' | 'history' | 'updatedAt'> & { date: string }
  ) => {
    const prev = pricesRef.current;
    const idx = prev.findIndex(
      (p) =>
        p.fertilizerId === item.fertilizerId &&
        p.supplier.trim().toLowerCase() === item.supplier.trim().toLowerCase() &&
        p.currency === item.currency
    );

    let savedRecord: FertilizerPriceItem;
    let next: FertilizerPriceItem[];
    if (idx === -1) {
      savedRecord = {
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
      next = [savedRecord, ...prev];
    } else {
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
      savedRecord = {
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
      next = [...prev];
      next[idx] = savedRecord;
    }

    pricesRef.current = next;
    setPrices(next);
    syncIfSignedIn((uid) => pushPriceItemToCloud(uid, savedRecord));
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
    if (!Number.isFinite(newPrice) || newPrice <= 0 || newPrice > 100000000) return;
    const prev = pricesRef.current;
    let updatedRecord: FertilizerPriceItem | null = null;
    const next = prev.map((item) => {
      if (item.id !== priceId) return item;
      const resolvedSourceType = meta?.sourceType || 'manual';
      const resolvedSourceUrl = meta?.sourceUrl ?? item.sourceUrl;
      const resolvedPackaging = meta?.packagingInfo;
      const resolvedSupplier = (supplier || item.supplier).trim().slice(0, 160) || item.supplier;
      const roundedPrice = Math.round(newPrice);
      const newPoint = {
        date,
        price: roundedPrice,
        supplier: resolvedSupplier,
        sourceType: resolvedSourceType,
        sourceUrl: resolvedSourceUrl,
        packagingInfo: resolvedPackaging,
      };
      const existingSameDateIdx = item.history.findIndex((pt) => pt.date === date);
      const mergedHistory =
        existingSameDateIdx !== -1
          ? item.history.map((pt, idx) => (idx === existingSameDateIdx ? newPoint : pt))
          : [...item.history, newPoint];
      const nextHistory = mergedHistory
        .sort((a, b) => a.date.localeCompare(b.date))
        .slice(-100);
      const latest = nextHistory[nextHistory.length - 1];
      updatedRecord = {
        ...item,
        supplier: resolvedSupplier,
        currentPricePerTon: latest.price,
        updatedAt: latest.date,
        sourceType: resolvedSourceType,
        sourceUrl: resolvedSourceUrl,
        packagingInfo: resolvedPackaging ?? item.packagingInfo,
        lastParsedAt: meta?.lastParsedAt ?? item.lastParsedAt,
        history: nextHistory,
      };
      return updatedRecord;
    });

    pricesRef.current = next;
    setPrices(next);
    if (updatedRecord) {
      const recordToPush = updatedRecord;
      syncIfSignedIn((uid) => pushPriceItemToCloud(uid, recordToPush));
    }
  };

  const handleUpdatePrice = (updated: FertilizerPriceItem) => {
    if (
      !Number.isFinite(updated.currentPricePerTon) ||
      updated.currentPricePerTon <= 0 ||
      updated.currentPricePerTon > 100000000
    ) {
      return;
    }
    const sanitized: FertilizerPriceItem = {
      ...updated,
      supplier: updated.supplier.trim().slice(0, 160) || '—',
      currentPricePerTon: Math.round(updated.currentPricePerTon),
      notes: updated.notes ? updated.notes.trim().slice(0, 500) : undefined,
      packagingInfo: updated.packagingInfo ? updated.packagingInfo.trim().slice(0, 160) : undefined,
      history: updated.history.slice(-100),
    };
    const next = pricesRef.current.map((item) => (item.id === sanitized.id ? sanitized : item));
    pricesRef.current = next;
    setPrices(next);
    syncIfSignedIn((uid) => pushPriceItemToCloud(uid, sanitized));
  };

  const handleQuickSaveCatalogPrice = (
    fertilizerId: string,
    pricePerTon: number,
    currency: CurrencyCode,
    supplier?: string
  ) => {
    if (!Number.isFinite(pricePerTon) || pricePerTon <= 0 || pricePerTon > 100000000) return;
    const roundedPrice = Math.round(pricePerTon);
    const today = new Date().toISOString().slice(0, 10);
    const prev = pricesRef.current;

    // Prefer an existing price record for this fertilizer in the same currency, else latest matching fertilizerId
    const matching = prev.filter((p) => p.fertilizerId === fertilizerId);
    const preferred =
      matching.find((p) => p.currency === currency) ||
      [...matching].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];

    let savedRecord: FertilizerPriceItem;
    let next: FertilizerPriceItem[];

    if (preferred) {
      const resolvedSupplier = (supplier?.trim() || preferred.supplier || 'База добрив').slice(0, 160);
      const newPoint = {
        date: today,
        price: roundedPrice,
        supplier: resolvedSupplier,
        sourceType: 'manual' as const,
      };
      const sameDateIdx = preferred.history.findIndex((pt) => pt.date === today);
      const mergedHistory =
        sameDateIdx !== -1
          ? preferred.history.map((pt, idx) => (idx === sameDateIdx ? newPoint : pt))
          : [...preferred.history, newPoint];
      const nextHistory = mergedHistory
        .sort((a, b) => a.date.localeCompare(b.date))
        .slice(-100);

      savedRecord = {
        ...preferred,
        supplier: resolvedSupplier,
        currency,
        currentPricePerTon: roundedPrice,
        updatedAt: today,
        sourceType: 'manual',
        history: nextHistory,
      };
      next = prev.map((p) => (p.id === preferred.id ? savedRecord : p));
    } else {
      const resolvedSupplier = (
        supplier?.trim() || (loc === 'uk' ? 'База добрив' : loc === 'es' ? 'Catálogo' : 'Catalog')
      ).slice(0, 160);
      savedRecord = {
        id: `price-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        fertilizerId,
        supplier: resolvedSupplier,
        currency,
        currentPricePerTon: roundedPrice,
        updatedAt: today,
        sourceType: 'manual',
        history: [
          {
            date: today,
            price: roundedPrice,
            supplier: resolvedSupplier,
            sourceType: 'manual',
          },
        ],
      };
      next = [savedRecord, ...prev];
    }

    pricesRef.current = next;
    setPrices(next);
    syncIfSignedIn((uid) => pushPriceItemToCloud(uid, savedRecord));
  };

  const handleDeletePrice = (id: string) => {
    const next = pricesRef.current.filter((p) => p.id !== id);
    pricesRef.current = next;
    setPrices(next);
    syncIfSignedIn((uid) => deletePriceItemFromCloud(uid, id));
  };

  const handleImportPrices = (imported: FertilizerPriceItem[]) => {
    if (!Array.isArray(imported) || imported.length === 0) return;
    const recordsToSync: FertilizerPriceItem[] = [];
    const next = [...pricesRef.current];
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

    pricesRef.current = next;
    setPrices(next);
    if (recordsToSync.length > 0) {
      syncIfSignedIn(async (uid) => {
        for (const rec of recordsToSync) {
          await pushPriceItemToCloud(uid, rec);
        }
      });
    }
  };

  const dbTabs: { id: DatabaseTabId; label: string; count?: number }[] = [
    {
      id: 'fields',
      label: loc === 'uk' ? 'Паспорт поля' : loc === 'es' ? 'Pasaporte de parcela' : 'Field Passport',
      count: soilAnalyses.length,
    },
    {
      id: 'stock',
      label: loc === 'uk' ? 'Залишки добрив' : loc === 'es' ? 'Inventario' : 'Stock',
      count: stock.length,
    },
    {
      id: 'compatibility',
      label: loc === 'uk' ? 'Сумісність' : loc === 'es' ? 'Compatibilidad' : 'Compatibility',
    },
    {
      id: 'prices',
      label: loc === 'uk' ? 'Ціни та моніторинг' : loc === 'es' ? 'Precios' : 'Prices',
      count: prices.length,
    },
    {
      id: 'catalog',
      label: loc === 'uk' ? 'Усі добрива' : loc === 'es' ? 'Catálogo' : 'All Fertilizers',
      count: catalog.length,
    },
  ];

  return (
    <main className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 md:p-8 space-y-6">
      {/* Page header */}
      <div className="border-b border-slate-200 dark:border-slate-800 pb-5 flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div className="space-y-1 max-w-3xl">
          <h2 className="text-2xl font-bold text-slate-900 dark:text-slate-100 tracking-tight">{t('dbPageTitle', lang)}</h2>
          <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">{t('dbPageSubtitle', lang)}</p>
        </div>

        <div className="text-xs font-medium text-slate-500 dark:text-slate-400 whitespace-nowrap shrink-0">
          {activeTab === 'stock' || activeTab === 'fields' ? (
            <span className="text-emerald-700 dark:text-emerald-400 font-semibold">
              {t('farmScopedDbNotice', lang, { name: farmName || '' })}
            </span>
          ) : (
            <span>{t('farmSharedDbNotice', lang)}</span>
          )}
        </div>
      </div>

      {/* Clean In-Page Database Tabs */}
      <div className="flex flex-wrap items-center gap-1.5 border-b border-slate-200 dark:border-slate-800 pb-3">
        {dbTabs.map((tab) => {
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => selectTab(tab.id)}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
                active
                  ? 'bg-emerald-600 text-white shadow-xs'
                  : 'bg-slate-100/80 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-slate-700'
              }`}
            >
              <span>{tab.label}</span>
              {typeof tab.count === 'number' && (
                <span
                  className={`px-1.5 py-0.2 rounded-md text-[10px] font-bold tabular-nums ${
                    active ? 'bg-white/20 text-white' : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {tab.count}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Active Database Panel */}
      <div>
        {activeTab === 'fields' && (
          <FieldPassportsDatabaseTab
            soilAnalyses={soilAnalyses}
            reports={farmReports}
            onCreatePassport={handleCreateSoilPassport}
            onUpdatePassport={handleUpdateSoilPassport}
            onDeletePassport={handleDeleteSoilPassport}
            onImportFromReports={handleImportSoilPassports}
            onUseInCalculator={onUseFieldInCalculator}
            lang={lang}
          />
        )}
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
            onUpdatePrice={handleUpdatePrice}
            onDeletePrice={handleDeletePrice}
            onDeleteFertilizer={handleDeleteFertilizerWithPrices}
            onImportPrices={handleImportPrices}
            lang={lang}
            parseRequest={priceParseRequest}
            analysisTargets={analysisFertilizerTargets}
          />
        )}
        {activeTab === 'catalog' && (
          <CatalogDatabaseTab
            catalog={catalog}
            prices={prices}
            onAdd={handleAddCatalogItem}
            onUpdate={handleUpdateCatalogItem}
            onDelete={handleDeleteCatalogItem}
            onQuickSavePrice={handleQuickSaveCatalogPrice}
            onResetDefaults={handleResetCatalog}
            lang={lang}
          />
        )}
      </div>
    </main>
  );
};
