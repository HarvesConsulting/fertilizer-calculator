# Firestore Security Specification (Phase 0)

## 1. Data Invariants
1. **Strict User Isolation**: Every document lives under `/users/{userId}/...`. Only the authenticated, email-verified user with `request.auth.uid == userId` and `data.ownerId == request.auth.uid` may read, list, create, update, or delete their own documents.
2. **Master Gate for Farm Subcollections**: Reports (`/reports/{reportId}`), Stock (`/stock/{stockId}`), Stock Movements (`/movements/{movementId}`), and Saved Field Soil Analyses (`/soilAnalyses/{soilId}`) cannot exist without a valid parent Farm document at `/users/{userId}/farms/{farmId}` owned by `request.auth.uid`.
3. **Immutable Ownership & Timestamps**: `ownerId`, `id`, `farmId`, and `createdAt` can never be mutated after document creation. `createdAt == request.time` on create; `updatedAt == request.time` on create and update.
4. **Immutable Ledger Entries**: Stock movement logs (`/movements/{movementId}`) are append-only (or deleted on farm cleanup) and cannot be updated after creation.
5. **Bounded Payload & Key Integrity**: Every write enforces strict `hasAll` + `hasOnly` key allowlists, string `.size()` bounds, array `.size()` caps, regex ID validation (`^[a-zA-Z0-9_\-]+$`), and valid enum values.
6. **Zero Blanket Reads**: No collection allows blanket `isSignedIn()` reads or client-delegated list queries; every `allow list` verifies `isOwner(userId) && resource.data.ownerId == request.auth.uid`.

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Cross-Tenant Read**: User B attempts `get` on `/users/userA/prices/price-1`. Expected: `PERMISSION_DENIED`.
2. **Cross-Tenant List**: User B attempts `list` on `/users/userA/farms/default/reports`. Expected: `PERMISSION_DENIED`.
3. **Identity Spoofing on Create**: User A creates `/users/userA/farms/farm-1` with `ownerId: "userB"`. Expected: `PERMISSION_DENIED`.
4. **Unverified Email Write**: Authenticated user with `email_verified: false` creates a price record. Expected: `PERMISSION_DENIED`.
5. **Shadow / Ghost Field Injection**: User A creates `/users/userA/prices/price-1` with an extra key `isAdmin: true`. Expected: `PERMISSION_DENIED`.
6. **Immutable `createdAt` Tampering**: User A updates `/users/userA/farms/farm-1` modifying `createdAt`. Expected: `PERMISSION_DENIED`.
7. **Client-Forged `updatedAt` Timestamp**: User A updates `/users/userA/prices/price-1` with a past timestamp instead of `serverTimestamp()`. Expected: `PERMISSION_DENIED`.
8. **Orphaned Report / Soil Analysis Creation**: User A creates `/users/userA/farms/nonexistent-farm/reports/rep-1` or `/users/userA/farms/nonexistent-farm/soilAnalyses/soil-1` when the parent farm does not exist. Expected: `PERMISSION_DENIED`.
9. **ID Poisoning Attack**: User A attempts to write document ID `invalid..id/with$chars` or >128-char ID. Expected: `PERMISSION_DENIED`.
10. **Unbounded Array / Resource Exhaustion**: User A creates a price record with `history` array containing >100 items or `notes` string >500 chars. Expected: `PERMISSION_DENIED`.
11. **Value Poisoning on Update**: User A updates `/users/userA/prices/price-1` setting `currentPricePerTon: -500` or `currency: "BTC"`. Expected: `PERMISSION_DENIED`.
12. **Immutable Ledger Mutation**: User A attempts to `update` an existing `/users/userA/farms/default/movements/mov-1`. Expected: `PERMISSION_DENIED`.
13. **Cross-Tenant & Oversized Soil Analysis Injection**: User B attempts to list `/users/userA/farms/default/soilAnalyses` or User A creates a `soilAnalyses` document with `fieldName` > 120 chars or ghost keys. Expected: `PERMISSION_DENIED`.
