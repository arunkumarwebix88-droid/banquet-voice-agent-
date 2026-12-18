// Verification harness specification for the Dirty Dozen security payloads
// against firestore.rules when running with @firebase/rules-unit-testing.
export const DIRTY_DOZEN_CASES = [
  { id: 1, collection: 'leads', op: 'get', auth: null, expected: 'PERMISSION_DENIED' },
  { id: 2, collection: 'bookings', op: 'list', auth: null, expected: 'PERMISSION_DENIED' },
  { id: 3, collection: 'voice_sessions', op: 'get', auth: null, expected: 'PERMISSION_DENIED' },
  { id: 4, collection: 'hall_profile', op: 'update', auth: null, expected: 'PERMISSION_DENIED' },
  {
    id: 5,
    collection: 'packages',
    op: 'create',
    auth: { uid: 'spoof', email: 'arunkumarwebix88@gmail.com', email_verified: false },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 6,
    collection: 'admins',
    op: 'create',
    auth: { uid: 'attacker', email: 'attacker@example.com', email_verified: true },
    payload: { uid: 'attacker', email: 'attacker@example.com', displayName: 'X', role: 'admin' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 7,
    collection: 'bookings',
    op: 'create',
    payload: { ghostField: 'shadow' },
    expected: 'PERMISSION_DENIED',
  },
  { id: 8, collection: 'packages', op: 'create', docId: 'a'.repeat(200), expected: 'PERMISSION_DENIED' },
  { id: 9, collection: 'leads', op: 'create', payload: { customerName: 'x'.repeat(500) }, expected: 'PERMISSION_DENIED' },
  { id: 10, collection: 'hall_profile', op: 'update', payload: { facilities: Array(60).fill('AC') }, expected: 'PERMISSION_DENIED' },
  { id: 11, collection: 'bookings', op: 'update', payload: { createdAt: '1999-01-01T00:00:00Z' }, expected: 'PERMISSION_DENIED' },
  { id: 12, collection: 'activity_logs', op: 'delete', expected: 'PERMISSION_DENIED' },
];
