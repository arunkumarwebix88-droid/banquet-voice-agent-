# Security Specification (Phase 0)

## 1. Data Invariants
- All PII collections (`leads`, `bookings`, `site_visits`, `voice_sessions`, `follow_ups`, `activity_logs`, `admin_settings`, `admins`) are readable and writable ONLY by verified Admins (`request.auth != null && request.auth.token.email_verified == true` and either the bootstrapped admin email `arunkumarwebix88@gmail.com` or an existing document in `/admins/$(request.auth.uid)`).
- Public catalog collections (`hall_profile`, `packages`, `media_library`, `availability_calendar`) contain zero customer PII and are readable for displaying hall information, pricing, and date availability, while writes are strictly gated to verified Admins.
- Every document ID path variable is validated with `isValidId(id)` (`^[a-zA-Z0-9_\-]+$`, max 128 chars).
- Every string field enforces strict `.size()` bounds; every array enforces `.size() <= MAX` and element checks; every write validates exact keys via `hasAll` / `hasOnly` and `affectedKeys().hasOnly(...)` on updates.
- Immutable fields (`createdAt`) cannot change after creation; terminal `Confirmed` or `Cancelled` booking transitions and `activity_logs` immutability are enforced (with Admin override where appropriate on bookings, while `activity_logs` are strictly append-only).

## 2. Dirty Dozen Payloads (Must Return PERMISSION_DENIED)
1. Unauthenticated read on `/leads/{leadId}` (PII leakage).
2. Unauthenticated read on `/bookings/{bookingId}` (PII leakage).
3. Unauthenticated read on `/voice_sessions/{sessionId}` (transcript leakage).
4. Unauthenticated write on `/hall_profile/main` (defacement).
5. Authenticated non-admin user with `email_verified: false` attempting admin write (Email spoofing).
6. Authenticated non-admin user attempting to self-assign `/admins/{uid}` with `role: "admin"` (Privilege escalation).
7. Shadow field injection: adding `isAdmin: true` or `ghostField: 123` on `/bookings/{bookingId}` create.
8. Oversized ID poisoning: document ID > 128 chars on `/packages/{id}`.
9. Oversized string payload (e.g. 10KB `customerName`) on `/leads/{id}` (Denial of wallet).
10. Unbounded array injection: 50 items in `facilities` array on `/hall_profile/main`.
11. Mutating `createdAt` on `/bookings/{id}` update (Temporal tampering).
12. Deleting or updating an immutable `/activity_logs/{logId}` audit record.
