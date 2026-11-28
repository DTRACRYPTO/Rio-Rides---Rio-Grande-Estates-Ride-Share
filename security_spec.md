# Rio Rides Security Specification

## 1. Data Invariants
1. **Owner-Isolated PII**: `/users/{userId}` documents contain user email and phone and may only be read or written by the matching `request.auth.uid` (with verified email) or an admin.
2. **No Self-Assigned Admin**: Users may create `/users/{userId}` only with `role` in `['rider', 'driver']`, never `'admin'`.
3. **Immutable Ownership & Pricing Integrity**: On `/rides/{rideId}`, `riderId`, `createdAt`, `zone`, `passengers`, `baseFare`, `extraPassengerFee`, and `serviceType` cannot be forged by another user or mutated arbitrarily after creation.
4. **Action-Based State Transitions & Terminal Locking**: Rides in terminal status (`completed`, `cancelled`) cannot revert to active states; only rating/tip completion or admin correction is permitted.
5. **Master Gate on Encrypted Messages**: `/rides/{rideId}/messages/{messageId}` verifies via `get()` on `/rides/{rideId}` that `request.auth.uid` is either `riderId` or `driverId`, and requires non-empty `ciphertext` and `iv` with bounded `ttlSeconds`.
6. **Verified Ride Rating**: `/ratings/{ratingId}` requires `stars` between 1 and 5 and verifies the parent ride belongs to `request.auth.uid`.
7. **Secure List Queries**: Every `allow list` rule evaluates `resource.data` directly without `get()`/`exists()` lookups.

## 2. The "Dirty Dozen" Payloads (All Must Return PERMISSION_DENIED)
1. **Unauthenticated Write**: Creating `/rides/r1` without `request.auth`.
2. **Unverified Email Write**: Creating `/users/u1` with `email_verified: false`.
3. **Shadow Field Injection**: Creating `/rides/r1` with an extra ghost field `isFreeRide: true`.
4. **Identity Spoofing on Ride**: Creating `/rides/r1` where `riderId != request.auth.uid`.
5. **Self-Privilege Escalation**: Creating `/users/u1` with `role: 'admin'`.
6. **PII Snooping**: Reading `/users/otherUser` as a non-owner authenticated user.
7. **ID Poisoning**: Creating `/rides/` with a 300-character ID or invalid characters (`../bad`).
8. **Client Timestamp Forgery**: Creating `/rides/r1` with `createdAt` not equal to `request.time`.
9. **Terminal State Bypass**: Updating `/rides/completedRide` back to `status: 'in_progress'` as a non-admin.
10. **Non-Participant Message Snooping/Writing**: Reading or creating `/rides/r1/messages/m1` by a user who is neither `riderId` nor `driverId`.
11. **Value Poisoning on Rating**: Creating `/ratings/rat1` with `stars: 99` or `comment` > 500 chars.
12. **Driver Schedule Hijack**: Updating `/driverSchedules/s1` owned by `driverA` while signed in as `driverB`.
