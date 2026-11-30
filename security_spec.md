# SkyExam by Vicky — Security Specification & Payload-First TDD

## 1. Data Invariants

1. **PII Isolation**: `/users/{userId}` contains `email` and `displayName`. Only the authenticated owner (`request.auth.uid == userId` with `email_verified == true`) may read, create, update, or delete their own profile. No blanket reads or listing of `/users`.
2. **Question Bank Ownership**: A `/banks/{bankId}` document is strictly owned by `userId == request.auth.uid`. `userId` and `createdAt` are immutable after creation.
3. **Master Gate Relational Integrity**: A `/banks/{bankId}/questions/{questionId}` document can only be created, read (`get`), updated, or deleted if the parent `/banks/{bankId}` exists and `parent.data.userId == request.auth.uid`, and `incoming().bankId == bankId`.
4. **Secure List Queries**: Every `allow list` rule evaluates `resource.data.userId == request.auth.uid` directly without calling `get()` or `exists()`.
5. **Terminal Exam Session Lock**: Once `/examSessions/{sessionId}` reaches `status == 'completed'`, no subsequent updates are permitted.
6. **Temporal Integrity**: `createdAt == request.time` on creation; `updatedAt == request.time` on creation and update; `createdAt` is immutable on update.
7. **Strict Key & Size Bounds**: Every write validates `keys().hasAll(...)` and `keys().hasOnly(...)`, every string checks `.size()`, every list checks `.size()` and first-element type, and every document ID matches `^[a-zA-Z0-9_-]+$`.

## 2. The "Dirty Dozen" Adversarial Payloads (All Must Fail with PERMISSION_DENIED)

1. **Identity Spoofing on Bank Create**: Authenticated user A attempts to create `/banks/b1` with `userId: "userB"`.
2. **Shadow Field Injection on Profile Create**: User creates `/users/{uid}` with extra ghost field `isAdmin: true`.
3. **PII Cross-User Read**: Authenticated user A attempts `get` on `/users/userB`.
4. **Unverified Email Write**: User with `email_verified: false` attempts to create `/banks/b2`.
5. **ID Poisoning**: User attempts to create `/banks/bad$id!with/symbols` or a 200-char ID.
6. **Orphaned Question Write**: User attempts to create `/banks/nonexistent_bank/questions/q1`.
7. **Cross-Owner Subcollection Hijack**: User A attempts to create a question inside `/banks/userB_bank/questions/q1`.
8. **Immutable Owner Mutation**: User attempts to update `/banks/b1` changing `userId` or `createdAt`.
9. **Client Timestamp Forgery**: User submits `createdAt` or `updatedAt` set to a past timestamp instead of `request.time`.
10. **Terminal State Bypass**: User attempts to update an `/examSessions/s1` whose existing `status == 'completed'` to raise `scorePercent` to `100`.
11. **Value Poisoning on Options Array**: User submits a question with `options: ["only one"]` (fewer than 2 choices) or `options: [123, 456]`.
12. **Unfiltered List Query Scrape**: User runs `list` on `/banks` or `/examSessions` without `where('userId', '==', uid)`.
