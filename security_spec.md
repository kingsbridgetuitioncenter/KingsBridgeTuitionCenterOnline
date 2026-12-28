# KingsBridge Tuition Center — Security Specification

## 1. Core Data Invariants
1. No user may self-assign `admin` or `tutor` roles on `/users/{userId}` creation or update.
2. Public inquiry submissions on `/inquiries/{inquiryId}` are write-only with `status == 'New'` and server `request.time`; PII reads/lists are restricted exclusively to verified administrators.
3. Students, attendance records, assessments, and invoices are readable only by verified administrators or the linked parent (`resource.data.parentUid == request.auth.uid`).
4. All document IDs are hardened against poisoning via `^[a-zA-Z0-9_-]+$` and length `<= 128`.
5. All writes validate full key sets (`hasAll` + `hasOnly`), field types, string `.size()` limits, numeric bounds, and server timestamps (`request.time`).
6. Every `allow list` rule evaluates `resource.data` or `isAdmin()` directly on the server — never delegating filtering solely to the client.
7. Admin email checks (`levaskamwajo@gmail.com`) strictly enforce `request.auth.token.email_verified == true`.

## 2. Adversarial "Dirty Dozen" Payloads (Must Return PERMISSION_DENIED)
1. **Self-Admin Escalation**: New user writes `/users/{uid}` with `role: "admin"`.
2. **Email Spoof**: Unverified account with `email: "levaskamwajo@gmail.com"` and `email_verified: false` reads `/inquiries`.
3. **Shadow Field Injection**: Parent creates `/inquiries/{id}` with extra field `isApproved: true`.
4. **Status Shortcutting**: Anonymous visitor creates `/inquiries/{id}` with `status: "Enrolled"`.
5. **Cross-Parent PII Read**: Authenticated parent A reads `/students/{studentOfParentB}`.
6. **Blanket Student List**: Authenticated parent queries `/students` without `parentUid == request.auth.uid`.
7. **Timestamp Forgery**: Authenticated user creates `/courses/{id}` with backdated `createdAt`.
8. **ID Poisoning**: Creating `/courses/` with a 500-char document ID containing spaces or symbols.
9. **Value Poisoning on Update**: Updating `/students/{id}` `attendanceRate` to `9999` or string `"high"`.
10. **Immutable Field Swap**: Modifying `createdByUid` or `createdAt` on `/sessions/{id}`.
11. **Invoice Tampering**: Parent attempts to update `/invoices/{id}` `status` from `"Pending"` to `"Paid"`.
12. **Resource Exhaustion**: Submitting `/inquiries/{id}` with a 50KB `message` string.
