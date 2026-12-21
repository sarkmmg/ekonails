# EkoNails Security Specification (Phase 0 TDD)

## 1. Data Invariants
1. **Private Admin Isolation**: All `/users/{userId}/*` documents (clients, appointments, settings, services, backups) are readable and writable strictly by `isVerifiedOwner(userId)` (`request.auth.uid == userId && request.auth.token.email_verified == true`).
2. **Multi-Admin Zero-Trust**: `sarkmmg@gmail.com` (with `email_verified == true`) is the immutable Super Admin. Dynamic admins listed in `/config/admins.emails` ALSO require `email_verified == true`. Non-admins receive `PERMISSION_DENIED` on `/config/admins` and `/config/telegram` (zero botToken or admin-email leakage).
3. **Public Content Integrity**: `/public_portfolio`, `/public_posts` (`published == true`), and `/public_services` are publicly readable (no PII), and writable strictly by `isAdmin()`. Unpublished posts (`published == false`) are readable only by `isAdmin()`.
4. **Customer PII Isolation**: `/customer_profiles/{userId}` and `/public_bookings/{bookingId}` contain phone numbers and addresses; `get` and `list` are strictly bounded to `userId == request.auth.uid` or `isAdmin()`.
5. **Booking State Machine**: Customers may ONLY create `/public_bookings` with `status == 'pending'` and `userId == request.auth.uid`, and may ONLY transition their own `pending` booking to `cancelled` (via `affectedKeys().hasOnly(['status', 'updatedAt'])`). Only `isAdmin()` may transition bookings to `confirmed` or `rejected`.
6. **Strict Schema & Server Timestamps**: Every document write validates required/allowed keys (`hasAll` + `hasOnly`), field types, string/list `.size()` caps, ID regex `^[a-zA-Z0-9_\-]+$`, immutable `createdAt`/`userId`/`id`, and `updatedAt == request.time`.

## 2. The "Dirty Dozen" Attack Payloads (All Must Return `PERMISSION_DENIED`)
1. **Unverified Admin Email Spoof**: User with `email == 'sarkmmg@gmail.com'` and `email_verified == false` tries to read `/config/telegram` -> DENIED.
2. **Customer Reading Bot Token**: Regular signed-in customer reads `/config/telegram` -> DENIED.
3. **Customer Self-Admin Escalation**: Regular customer writes their own email to `/config/admins` -> DENIED.
4. **Customer Self-Confirming Booking**: Customer creates `/public_bookings/b1` with `status: 'confirmed'` -> DENIED.
5. **Customer Spoofing Another User's Booking**: Customer `uidA` creates `/public_bookings/b2` with `userId: 'uidB'` -> DENIED.
6. **Customer Scraping All Bookings**: Customer queries `/public_bookings` without `where('userId', '==', uid)` -> DENIED (`allow list` requires `resource.data.userId == request.auth.uid`).
7. **Customer Reading Another Customer's Profile PII**: Customer `uidA` reads `/customer_profiles/uidB` -> DENIED.
8. **Shadow Field Injection on Booking**: Customer includes `{ isAdmin: true }` in `/public_bookings/b3` -> DENIED (`hasOnly`).
9. **Terminal State Violation**: Customer tries to edit a `confirmed` booking back to `pending` -> DENIED.
10. **Public Visitor Reading Unpublished Draft Post**: Unauthenticated visitor reads `/public_posts/draft1` where `published == false` -> DENIED.
11. **ID Poisoning**: Creating `/public_portfolio/../../../etc` or 200-char ID -> DENIED (`isValidId`).
12. **Client Timestamp Spoofing**: Creating `/public_bookings/b4` with backdated client timestamp instead of `serverTimestamp()` -> DENIED (`incoming().createdAt == request.time`).
