# EkoNails Firestore Security Specification

## 1. Data Invariants
1. Every document lives under `/users/{userId}/...` and stores `ownerId == userId`.
2. Only an authenticated, email-verified user (`request.auth.uid == userId && request.auth.token.email_verified == true`) can read or write their own collections (PII isolation: phones, street addresses, and apartment access notes are never exposed to other users).
3. All document IDs (`userId`, `serviceId`, `clientId`, `appointmentId`) match `^[a-zA-Z0-9_\-]+$` and are `<= 128` chars.
4. Every string field enforces strict `.size()` bounds; every array (`cars`, `serviceIds`, `serviceNames`) enforces strict `.size()` caps and first-element type validation.
5. `ownerId` and `createdAt` are immutable after document creation.
6. Timestamps (`createdAt` on create, `updatedAt` on create/update) must equal `request.time`.
7. Once an appointment reaches a terminal status (`'completed'` or `'cancelled'`), it cannot be mutated further.
8. Every `list` query explicitly enforces `resource.data.ownerId == request.auth.uid`.

## 2. The "Dirty Dozen" Adversarial Payloads (Must Return PERMISSION_DENIED)
1. Unauthenticated read of `/users/u1/clients/c1`.
2. Cross-user read of `/users/u1/clients/c1` by authenticated user `u2` (PII leak).
3. Unverified email write (`email_verified: false`) to `/users/u1/services/s1`.
4. Shadow field injection (`{ ...validClient, isAdmin: true }`) on create.
5. Identity spoofing (`{ ...validClient, ownerId: "u2" }`) under `/users/u1/clients/c1`.
6. Resource poisoning via oversized document ID (`200+` chars or special characters).
7. Oversized string field (`name` > 120 chars or `nailNotes` > 500 chars).
8. Unbounded array injection (`serviceIds` length > 15 or `cars` length > 10).
9. Mutating immutable `ownerId` or `createdAt` during update.
10. Client-forged timestamp (`createdAt != request.time` or `updatedAt != request.time`).
11. Value poisoning on allowed update key (`price: "free"` instead of number).
12. Mutating an appointment whose existing `status` is already `'completed'` or `'cancelled'`.
