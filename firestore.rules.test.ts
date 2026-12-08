/**
 * Phase 0 Security Test Specification for Agrochemical Fertilizer Calculator Firestore Rules.
 * Verifies all "Dirty Dozen" adversarial payloads against the hardened ruleset.
 *
 * Designed for execution with @firebase/rules-unit-testing against the Firebase Emulator Suite.
 */
export interface DirtyDozenCase {
  id: number;
  name: string;
  actorUid: string;
  emailVerified: boolean;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  path: string;
  payload?: Record<string, unknown>;
  expected: 'PERMISSION_DENIED';
}

export const DIRTY_DOZEN_CASES: DirtyDozenCase[] = [
  {
    id: 1,
    name: 'Cross-Tenant Read',
    actorUid: 'userB',
    emailVerified: true,
    operation: 'get',
    path: 'users/userA/prices/price-1',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 2,
    name: 'Cross-Tenant List',
    actorUid: 'userB',
    emailVerified: true,
    operation: 'list',
    path: 'users/userA/farms/default/reports',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 3,
    name: 'Identity Spoofing on Create',
    actorUid: 'userA',
    emailVerified: true,
    operation: 'create',
    path: 'users/userA/farms/farm-1',
    payload: {
      ownerId: 'userB',
      id: 'farm-1',
      name: 'Spoofed Farm',
      createdIso: '2026-12-08T00:00:00Z',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 4,
    name: 'Unverified Email Write',
    actorUid: 'userA',
    emailVerified: false,
    operation: 'create',
    path: 'users/userA/prices/price-1',
    payload: {
      ownerId: 'userA',
      id: 'price-1',
      fertilizerId: 'urea',
      supplier: 'Agro',
      currency: 'UAH',
      currentPricePerTon: 25000,
      priceDate: '2026-12-08',
      sourceType: 'manual',
      history: [{ date: '2026-12-08', price: 25000 }],
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 5,
    name: 'Shadow Ghost Field Injection',
    actorUid: 'userA',
    emailVerified: true,
    operation: 'create',
    path: 'users/userA/prices/price-ghost',
    payload: {
      ownerId: 'userA',
      id: 'price-ghost',
      fertilizerId: 'urea',
      supplier: 'Agro',
      currency: 'UAH',
      currentPricePerTon: 25000,
      priceDate: '2026-12-08',
      sourceType: 'manual',
      history: [{ date: '2026-12-08', price: 25000 }],
      isAdmin: true,
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 6,
    name: 'Immutable createdAt Tampering',
    actorUid: 'userA',
    emailVerified: true,
    operation: 'update',
    path: 'users/userA/farms/default',
    payload: {
      name: 'Renamed',
      createdAt: '2020-01-01T00:00:00Z',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 7,
    name: 'Client-Forged updatedAt Timestamp',
    actorUid: 'userA',
    emailVerified: true,
    operation: 'update',
    path: 'users/userA/prices/price-1',
    payload: {
      currentPricePerTon: 26000,
      updatedAt: '2020-01-01T00:00:00Z',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 8,
    name: 'Orphaned Report Creation',
    actorUid: 'userA',
    emailVerified: true,
    operation: 'create',
    path: 'users/userA/farms/nonexistent-farm/reports/rep-1',
    payload: {
      ownerId: 'userA',
      farmId: 'nonexistent-farm',
      id: 'rep-1',
      savedAt: '2026-12-08',
      title: 'Orphan',
      calculationType: 'basic',
      formData: {},
      results: {},
      fertilizerSelections: {},
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 9,
    name: 'ID Poisoning Attack',
    actorUid: 'userA',
    emailVerified: true,
    operation: 'create',
    path: 'users/userA/prices/invalid$id!bad',
    payload: {
      ownerId: 'userA',
      id: 'invalid$id!bad',
      fertilizerId: 'urea',
      supplier: 'Agro',
      currency: 'UAH',
      currentPricePerTon: 25000,
      priceDate: '2026-12-08',
      sourceType: 'manual',
      history: [],
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 10,
    name: 'Unbounded Array & Oversized String Exhaustion',
    actorUid: 'userA',
    emailVerified: true,
    operation: 'create',
    path: 'users/userA/prices/price-huge',
    payload: {
      ownerId: 'userA',
      id: 'price-huge',
      fertilizerId: 'urea',
      supplier: 'Agro',
      currency: 'UAH',
      currentPricePerTon: 25000,
      priceDate: '2026-12-08',
      sourceType: 'manual',
      notes: 'x'.repeat(1000),
      history: Array.from({ length: 120 }, (_, i) => ({ date: `2026-01-${i}`, price: 100 })),
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 11,
    name: 'Value Poisoning on Update',
    actorUid: 'userA',
    emailVerified: true,
    operation: 'update',
    path: 'users/userA/prices/price-1',
    payload: {
      currentPricePerTon: -500,
      currency: 'BTC',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 12,
    name: 'Immutable Stock Movement Mutation',
    actorUid: 'userA',
    emailVerified: true,
    operation: 'update',
    path: 'users/userA/farms/default/movements/mov-1',
    payload: {
      amountKg: 999999,
    },
    expected: 'PERMISSION_DENIED',
  },
];
