# Security Specification — VINAYAGA TUITION

## 1. Data Invariants
- Every student, attendance, marks, payment, notification, and feedback document uses bounded string lengths and strict `isValidId()` regex validation (`^[a-zA-Z0-9_\-]+$`).
- Only verified admins (`darsin.2501028@srec.ac.in` or docs in `/admins/{uid}`) can create or mutate students, classes, batches, attendance, marks, and announcements.
- Students can only read their own student profile, attendance, marks, payments, receipts, and notifications (`resource.data.userId == request.auth.uid`).
- Parents can only read their linked child's records (`resource.data.parentUserId == request.auth.uid`) and submit feedback/complaints tied to their own `parentUid == request.auth.uid`.
- Self-role escalation in `/users/{userId}` is strictly blocked via `affectedKeys().hasOnly(...)` and `role == 'student'` or admin-only role grants.
- Every `allow list` rule evaluates `resource.data` against `request.auth.uid` or `isAdmin()` without delegating filtering to the client.

## 2. Dirty Dozen Adversarial Payloads (Expected: PERMISSION_DENIED)
1. Unauthenticated read on `/students/{id}`
2. Student reading another student's `/students/{otherId}`
3. Student self-escalating `role: "admin"` on `/users/{uid}`
4. Shadow update adding `isVerified: true` on `/students/{id}`
5. Spoofed admin email with `email_verified: false`
6. Oversized 10KB string injected into `/students/{10KB_id}` path ID
7. Unscoped list query on `/payments` by non-owner student
8. Client spoofing `createdAt` timestamp not equal to `request.time`
9. Parent reading unrelated student's `/marks/{markId}`
10. Student modifying their own `/marks/{markId}` score
11. Deleting `/payments/{id}` as a student or parent
12. Creating `/feedback/{id}` with someone else's `parentUid`
