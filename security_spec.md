# Firestore Security Specification (Phase 0)

## 1. Data Invariants
1. **Strict User Isolation**: Every document lives under `/users/{userId}/...`. Only the authenticated, email-verified user with `request.auth.uid == userId` and `data.ownerId == request.auth.uid` may read, list, create, update, or delete their own documents.
2. **Master Gate for Farm Subcollections**: Reports (`/reports/{reportId}`), Stock (`/stock/{stockId}`), Stock Movements (`/movements/{movementId}`), and Saved Field Soil Analyses (`/soilAnalyses/{soilId}`) cannot exist without a valid parent Farm document at `/users/{userId}/farms/{farmId}` owned by `request.auth.uid`.
3. **Immutable Ownership & Timestamps**: `ownerId`, `id`, `farmId`, and `createdAt` can never be mutated after document creation. `createdAt == request.time` on create; `updatedAt == request.time` on create and update.
4. **Immutable Ledger Entries**: Stock movement logs (`/movements/{movementId}`) are append-only (or deleted on farm cleanup) and cannot be updated after creation.
5. **Bounded Payload & Key Integrity**: Every write enforces strict `hasAll` + `hasOnly` key allowlists, string `.size()` bounds, array `.size()` caps, regex ID validation (`^[a-zA-Z0-9_\-]+$`), and valid enum values.
6. **Zero Blanket Reads**: No collection allows blanket `isSignedIn()` reads or client-delegated list queries; every `allow list` verifies `isOwner(userId) && resource.data.ownerId == request.auth.uid`, except `/visitors` and `/admins` which allow `list` exclusively for verified administrators (`isAdmin()`).
7. **Admin-Only Unique Visitor Analytics & PII Isolation**: `/visitors/{userId}` stores one unique document per authenticated Google user (`uid`, `email`, `displayName`, `photoURL`, `firstVisitAt`, `lastVisitAt`, `visitCount`). Non-admin users may only `get`, `create` (`visitCount == 1`, `firstVisitAt == request.time`), and `update` (`visitCount == existing().visitCount + 1`, `firstVisitAt` immutable, `lastVisitAt == request.time`) their own document where `email == request.auth.token.email`. Only verified administrators (`isAdmin()`, requiring `email_verified == true` for bootstrapped admin or server-managed `/admins/{uid}`) may `list`/count all visitors or `get` other visitors' documents.
8. **Zero Client Privilege Escalation**: `/admins/{adminId}` denies all client writes (`create`, `update`, `delete`).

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
14. **Non-Admin Visitor List / Count Snooping**: Regular User B attempts `list` or `count()` on `/visitors` or `get` on `/visitors/userA`. Expected: `PERMISSION_DENIED`.
15. **Unverified Admin Email Spoof**: Attacker signs in with `email: "lashyn.aleksandr@gmail.com"` and `email_verified: false` and attempts `list` on `/visitors`. Expected: `PERMISSION_DENIED`.
16. **Admin Self-Escalation**: Regular User A attempts `create` on `/admins/userA`. Expected: `PERMISSION_DENIED`.
17. **Visitor Email / Counter Tampering**: User A attempts to create `/visitors/userA` with `visitCount: 999` or another user's email, or update `firstVisitAt` / jump `visitCount` by more than +1. Expected: `PERMISSION_DENIED`.
