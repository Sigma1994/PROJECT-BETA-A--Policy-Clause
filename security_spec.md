# Security Specification & Dirty-Dozen Adversarial Payloads

## 1. Data Invariants
1. **Identity & Tenant Binding**: Every `documents/{docId}` record must have `ownerId == request.auth.uid` and `orgId == request.auth.uid` on creation; `ownerId`, `orgId`, `docId`, and `createdAt` are strictly immutable on update.
2. **Privilege Escalation Prevention**: Users creating their `/users/{userId}` profile may only set `role == 'member'`. Role promotion to `'admin'` is forbidden for non-admins.
3. **PII Isolation**: `/users/{userId}` contains `email` and is readable/writable strictly by the owning user (`request.auth.uid == userId`) or verified admin (`davey.king254@gmail.com`).
4. **Verified Email Gate**: All Firestore writes require `request.auth != null && request.auth.token.email_verified == true`.
5. **Terminal Status Integrity**: Once a document reaches `status == 'INDEXED'` or `'FAILED'`, `status` cannot regress; only `qdrantSync`, `qdrantMessage`, and `updatedAt` may update on `INDEXED` documents during Qdrant resync.
6. **Bounded Strings, Integers & Arrays**: All strings have explicit `.size()` bounds; `stagesCompleted` is bounded to `<= 8` entries; IDs match `^[a-zA-Z0-9_\-]+$` and `<= 128` chars.

## 2. The "Dirty Dozen" Payloads (Expected: `PERMISSION_DENIED`)
1. **Unauthenticated Write**: Create `/documents/DOC-1` with `auth == null`.
2. **Unverified Email Spoof**: Create `/documents/DOC-1` with `email_verified: false`.
3. **Owner Spoofing**: Create `/documents/DOC-1` with `ownerId: "victim-uid"` while signed in as `"attacker-uid"`.
4. **Cross-Tenant Org Spoof**: Create `/documents/DOC-1` with `orgId: "other-org"` while signed in as `"attacker-uid"`.
5. **Self-Admin Escalation**: Create `/users/attacker-uid` with `role: "admin"`.
6. **Shadow Field Injection**: Update `/documents/DOC-1` injecting extra field `isVerified: true`.
7. **PII Blanket Read**: Read `/users/victim-uid` while signed in as `"attacker-uid"`.
8. **Cross-Tenant List Scraping**: Query `/documents` without `where('ownerId', '==', auth.uid)`.
9. **Path ID Poisoning**: Create `/documents/../../etc/passwd` or 500-char docId.
10. **Client Timestamp Forgery**: Create `/documents/DOC-1` with client-supplied `createdAt` not equal to `request.time`.
11. **Terminal State Regression**: Update an `INDEXED` document back to `QUEUED` or modify `ownerId`.
12. **Unbounded Array / Denial-of-Wallet**: Write `stagesCompleted` with 25 entries or a 10 KB `docTitle`.
