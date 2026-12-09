# Kee Pup Security Specification (Phase 0 TDD)

## 1. Data Invariants
1. **Strict Ownership Isolation**: Every document in `users`, `personal_contacts`, `business_contacts`, `occasions`, `messages`, `scheduled_triggers`, `subscriptions`, `payment_transactions`, and `activities` belongs strictly to a single authenticated user (`uid` or `ownerId == request.auth.uid`) with verified email (`request.auth.token.email_verified == true`).
2. **No Cross-User List Scraping**: Every `allow list` rule enforces `resource.data.ownerId == request.auth.uid`; `users` and `subscriptions` disallow collection `list` entirely.
3. **Personal vs. Business Separation**: `personal_contacts` and `business_contacts` live in distinct collections with distinct schemas. `occasions`, `messages`, and contact-linked `scheduled_triggers` validate relational ownership via `exists(...)` / `get(...)` against the matching category collection.
4. **Immutable Ownership, Financial Receipts & Timestamps**: `ownerId` (or `uid`) and `createdAt` cannot be modified after creation. `payment_transactions` records are append-only (`update` and `delete` denied). `createdAt == request.time` on create; `updatedAt == request.time` on create and update.
5. **Strict Key & Size Boundaries**: All writes enforce `hasAll` and `hasOnly` on create, `affectedKeys().hasOnly(...)` on update, regex `^[a-zA-Z0-9_\-]+$` on document IDs, and explicit `.size()` caps on every string and array.
6. **Terminal State Locking**: Sent `OccasionMessage` records and `delivered` / `cancelled` `ScheduledTrigger` records cannot be reopened or modified.
7. **Subscription Verification**: Upgrading to a paid `monthly` ($1.50) or `annual` ($12.00) plan requires a non-empty `lastTransactionId` and server-signed `verificationSignature`, with `priceUsd` bounded to `<= 12`.

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Cross-Tenant Read**: User B attempts `get` or `list` on `/scheduled_triggers/{triggerA}` or `/subscriptions/{userA}` -> `PERMISSION_DENIED`.
2. **Shadow Field Injection**: User A creates a `ScheduledTrigger` with an extra field `bypassBilling: true` -> `PERMISSION_DENIED`.
3. **Identity Spoofing on Create**: User A creates a `PaymentTransaction` with `ownerId: "UserB"` -> `PERMISSION_DENIED`.
4. **Unverified Email Write**: Authenticated user with `email_verified == false` attempts to write to `/subscriptions/{uid}` -> `PERMISSION_DENIED`.
5. **ID Poisoning**: User A attempts to write `/scheduled_triggers/bad$id..chars` -> `PERMISSION_DENIED`.
6. **Denial-of-Wallet Large Payload**: User A sends a 10,000-character `body` or `webhookUrl` -> `PERMISSION_DENIED`.
7. **Timestamp Forgery**: User A creates a trigger or subscription with `createdAt` backdated -> `PERMISSION_DENIED`.
8. **Receipt Tampering**: User A attempts `update` or `delete` on `/payment_transactions/{txId}` -> `PERMISSION_DENIED`.
9. **Orphaned Trigger Creation**: User A creates a `ScheduledTrigger` with `category: "personal"` pointing to a non-existent `contactId` -> `PERMISSION_DENIED`.
10. **Unverified Paid Upgrade**: User A updates `/subscriptions/{uid}` to `plan: 'annual'` with empty `verificationSignature` -> `PERMISSION_DENIED`.
11. **Terminal State Bypass on Delivered Trigger**: User A updates a `delivered` or `cancelled` trigger back to `scheduled` -> `PERMISSION_DENIED`.
12. **Blanket Unfiltered List**: User A runs `collection(db, 'scheduled_triggers')` without `where('ownerId', '==', uid)` -> `PERMISSION_DENIED`.
