import type { FertilizerCatalogItem } from '../types';
import {
  DB_STORAGE_KEYS,
  loadCatalogFromStorage,
  saveToDbStorage,
} from '../data/fertilizerDatabases';
import { auth } from '../firebase';
import { pushCatalogItemToCloud } from './cloudSync';

export const CATALOG_UPDATED_EVENT = 'agro-catalog-updated';

export function addFertilizerToCatalog(
  item: Omit<FertilizerCatalogItem, 'id'>
): FertilizerCatalogItem {
  const newItem: FertilizerCatalogItem = {
    ...item,
    id: `fert-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    name: item.name.trim(),
    manufacturer: item.manufacturer.trim(),
    containsChloride: Boolean(item.containsChloride),
    solubility: item.solubility?.trim() || undefined,
    notes: item.notes?.trim() || undefined,
    isCustom: true,
  };

  const current = loadCatalogFromStorage();
  const next = [newItem, ...current];
  saveToDbStorage(DB_STORAGE_KEYS.CATALOG, next);

  const uid = auth?.currentUser?.uid;
  if (uid) {
    void pushCatalogItemToCloud(uid, newItem).catch((err) => {
      console.error('Failed to sync newly added catalog fertilizer to cloud:', err);
    });
  }

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(CATALOG_UPDATED_EVENT, { detail: newItem }));
  }

  return newItem;
}

export function inferFertilizerCategory(
  comp: FertilizerCatalogItem['composition']
): FertilizerCatalogItem['category'] {
  const n = comp.n > 0;
  const p = comp.p2o5 > 0;
  const k = comp.k2o > 0;
  const caMg = comp.cao > 0 || comp.mgo > 0;
  const primaryCount = [n, p, k].filter(Boolean).length;
  if (primaryCount >= 2) return 'complex';
  if (n && !p && !k && !caMg) return 'nitrogen';
  if (p && !n && !k) return 'phosphorus';
  if (k && !n && !p) return 'potassium';
  if (caMg && !p && !k) return 'calcium_magnesium';
  return 'complex';
}

export function findMatchingCatalogFertilizer(
  comp: { n: number; p2o5: number; k2o: number; cao?: number; mgo?: number },
  catalog: FertilizerCatalogItem[]
): FertilizerCatalogItem | undefined {
  const approx = (a: number, b: number) => Math.abs((a || 0) - (b || 0)) < 0.25;
  if (
    (comp.n || 0) <= 0 &&
    (comp.p2o5 || 0) <= 0 &&
    (comp.k2o || 0) <= 0 &&
    (comp.cao || 0) <= 0 &&
    (comp.mgo || 0) <= 0
  ) {
    return undefined;
  }
  return catalog.find(
    (item) =>
      approx(item.composition.n, comp.n) &&
      approx(item.composition.p2o5, comp.p2o5) &&
      approx(item.composition.k2o, comp.k2o) &&
      (comp.cao === undefined || approx(item.composition.cao, comp.cao)) &&
      (comp.mgo === undefined || approx(item.composition.mgo, comp.mgo))
  );
}
