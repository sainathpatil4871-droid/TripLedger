# TripLedger Firestore Security Specification

## 1. Roles & Trust Model
- **Unauthenticated Viewer**: Can view a single trip via exact `lobbyCode` ONLY when `lobbyEnabled == true`. Strictly read-only (`get` on `/lobbies/{code}`, `get` on `/trips/{tripId}`, `read` on `expenses`/`deposits`/`settlements`). Cannot list `/trips` or `/lobbies`, cannot read emails/invites/requests, cannot write any document.
- **Verified Signed-In User** (`request.auth != null && request.auth.token.email_verified == true`):
  - Can create a new trip owned by `request.auth.uid`.
  - Can list only trips where `ownerId == request.auth.uid` or `request.auth.uid in editorIds`.
  - Can submit an `editRequest` (`status: 'pending'`) or an optional `upiRequest` (`status: 'pending'`) for an active Lobby trip.
  - Can read/accept/delete their own pending invites under `/userInvites/{emailLower}` and `/trips/{tripId}/invites/{emailLower}`.
- **Co-Editor** (`request.auth.uid in trip.editorIds`):
  - Can read and write `expenses`, `deposits`, and `settlements` for that trip.
  - Can update `tripName`, `currency`, `categories`, and `updatedAt` on `/trips/{tripId}`.
  - Cannot delete the trip, change `ownerId`, toggle/rotate the Lobby, modify `editorIds`, toggle `showUpiInLobby`, or approve UPI IDs/edit requests.
- **Owner** (`trip.ownerId == request.auth.uid`):
  - Full control over trip metadata, lobby ON/OFF, lobby code rotation, `showUpiInLobby`, `members` (including approving/locking optional UPI IDs), `editorIds`, direct email invites, edit/UPI request approvals, and hard cascade deletion.

## 2. PII Isolation
- User email addresses are NEVER stored on `/trips/{tripId}` or `/lobbies/{lobbyCode}`.
- Co-Editor emails live in `/trips/{tripId}/editorProfiles/{uid}` and `/trips/{tripId}/invites/{emailLower}` (readable only by Owner and the specific user).
- Edit/UPI requester emails live in `/trips/{tripId}/editRequests/{uid}` and `/trips/{tripId}/upiRequests/{memberId}` (readable only by Owner and the submitter).
- Optional member `upiId` values are user-consented for sharing in INR trips when `showUpiInLobby == true`.

## 3. Core Invariants
1. **Default-Deny**: Catch-all `/{document=**}` rejects all unmatched reads and writes.
2. **Immutable Ownership & Timestamps**: `ownerId`, `createdAt`, and `lobbyLookup.tripId` cannot be mutated after creation; all writes enforce `updatedAt == request.time`.
3. **Strict Field Allow-Lists & Size Bounds**: Every `create`/`update` enforces `hasAll`/`hasOnly` keys, string `.size()` limits, numeric range checks (`amount >= 0 && amount <= 100000000`), and list bounds (`members <= 20`, `categories <= 40`, `editorIds <= 15`).
4. **Action-Based Updates**:
   - Invited users can only append their own `request.auth.uid` to `editorIds` + bump `updatedAt`.
   - Co-Editors cannot touch `ownerId`, `editorIds`, `lobbyCode`, `lobbyEnabled`, `showUpiInLobby`, or `members`.
5. **No Public Enumeration**: `list` is unconditionally denied on `/lobbies`, `/trips` (for unauthenticated users), `/editorProfiles`, `/invites`, `/editRequests`, and `/upiRequests`.
6. **Hard-Delete Cascade**: Deleting a trip removes all subcollections first, then deletes `/lobbies/{lobbyCode}` and `/trips/{tripId}` last so Master Gate `isTripOwner()` checks remain valid throughout the batch delete.

## 4. Dirty Dozen Attack Vectors (Must All Be Denied)
1. Unauthenticated `list` on `/trips` or `/lobbies`.
2. Unauthenticated `get` on `/trips/{tripId}` when `lobbyEnabled == false`.
3. Unauthenticated `create`/`update`/`delete` on any collection or subcollection.
4. Viewer attempting to mark a settlement paid (`/settlements` create) or modify an expense.
5. Signed-in stranger reading `/trips/{tripId}/editorProfiles`, `/invites`, `/editRequests`, or `/upiRequests`.
6. Co-Editor attempting to delete `/trips/{tripId}` or add/remove another Co-Editor in `editorIds`.
7. Co-Editor attempting to change `ownerId` or `lobbyEnabled` or `members` UPI IDs.
8. Non-invited user attempting to append their UID to `editorIds`.
9. Requester creating an `editRequest` with `status: 'approved'` directly.
10. Attacker writing an `expense` with negative amount, `amount > 1e8`, missing keys, or extra injected fields.
11. Attacker creating a `/lobbies/{code}` pointing to someone else's `tripId`.
12. Attacker forging `updatedAt` to a past/future timestamp instead of `request.time`.
