/**
 * Security rules verification checklist for the Dirty Dozen payloads.
 * Executed against Firestore Emulator when firebase-tools emulator is available.
 */
export const DIRTY_DOZEN_CASES = [
  { id: 1, name: 'Unauthenticated document write', expected: 'PERMISSION_DENIED' },
  { id: 2, name: 'Unverified email write', expected: 'PERMISSION_DENIED' },
  { id: 3, name: 'Owner UID spoofing on create', expected: 'PERMISSION_DENIED' },
  { id: 4, name: 'Cross-tenant orgId spoofing on create', expected: 'PERMISSION_DENIED' },
  { id: 5, name: 'Self-assigned admin role on user create', expected: 'PERMISSION_DENIED' },
  { id: 6, name: 'Shadow field injection on update', expected: 'PERMISSION_DENIED' },
  { id: 7, name: 'PII read of another user profile', expected: 'PERMISSION_DENIED' },
  { id: 8, name: 'Unscoped list query on /documents', expected: 'PERMISSION_DENIED' },
  { id: 9, name: 'Invalid/oversized document ID poisoning', expected: 'PERMISSION_DENIED' },
  { id: 10, name: 'Client-forged createdAt timestamp', expected: 'PERMISSION_DENIED' },
  { id: 11, name: 'Terminal status regression from INDEXED to QUEUED', expected: 'PERMISSION_DENIED' },
  { id: 12, name: 'Oversized stagesCompleted array (> 8)', expected: 'PERMISSION_DENIED' },
] as const;
