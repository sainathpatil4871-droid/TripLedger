export const MAX_SLOTS = 20;
export const MAX_POOL_ROWS = 60;
export const MAX_EXPENSE_ROWS = 100;
export const MAX_CATEGORIES = 40;
export const MAX_EDITORS = 15;

export const DEFAULT_CATEGORIES: string[] = [
  'Accommodation / Stay',
  'Food & Dining',
  'Snacks & Drinks',
  'Transport & Travel',
  'Fuel & Tolls',
  'Sightseeing & Activities',
  'Tickets & Entry Fees',
  'Shopping & Groceries',
  'Medical & Pharmacy',
  'Miscellaneous',
];

export const PAYMENT_MODES: string[] = [
  'UPI / GPay / PhonePe',
  'Cash',
  'Card',
  'Bank Transfer',
];

export const CURRENCY_OPTIONS: string[] = ['₹', '$', '€', '£', 'AED', '฿', 'S$', '¥'];

export type TabId = 'overview' | 'myview' | 'expenses' | 'pool' | 'settings';

export type TripRole = 'owner' | 'editor' | 'viewer' | 'local';

export interface MemberSlot {
  id: string;
  name: string;
  defaultHeadcount: number;
  /** Optional contact phone number (stored on member.id and exported to Excel). */
  phone?: string;
  /** Strictly optional UPI ID (INR trips only). Stored on member.id to prevent name collisions. */
  upiId?: string;
  /** Set to true when the trip owner adds or approves the UPI ID. */
  upiVerified?: boolean;
}

export interface PoolDeposit {
  id: string;
  date: string; // YYYY-MM-DD
  memberId: string;
  amount: number;
  paymentMode: string;
  notes: string;
}

export interface TripExpense {
  id: string;
  date: string; // YYYY-MM-DD
  category: string;
  description: string;
  amount: number;
  paidBy: string; // "Common Pool" or member.id
  notes: string;
  isPartialSplit: boolean;
  /** Map of memberId -> participating headcount (>= 0) when isPartialSplit is true */
  partialHeads: Record<string, number | null>;
}

export interface SettledTransfer {
  id: string;
  fromId: string; // member.id or "Common Pool"
  toId: string; // member.id or "Common Pool"
  amount: number;
  paymentMode: string;
  datePaid: string;
  remarks: string;
}

export interface CloudTripMeta {
  tripId: string;
  ownerId: string;
  ownerName: string;
  lobbyCode: string;
  lobbyEnabled: boolean;
  showUpiInLobby: boolean;
  editorIds: string[];
  role: Exclude<TripRole, 'local'>;
  lastSyncedAt?: string;
}

export interface CloudSyncStatus {
  state: 'idle' | 'syncing' | 'synced' | 'offline' | 'error';
  lastSyncedAt?: string;
  message?: string;
}

export interface TripEditorProfile {
  uid: string;
  displayName: string;
  email: string;
  ownerId: string;
  addedAt?: string;
}

export interface TripInviteRecord {
  email: string;
  ownerId: string;
  createdAt?: string;
}

export interface UserInviteSummary {
  tripId: string;
  tripName: string;
  ownerName: string;
  lobbyCode: string;
  ownerId: string;
  createdAt?: string;
}

export interface TripEditRequest {
  uid: string;
  displayName: string;
  email: string;
  status: 'pending' | 'approved' | 'rejected';
  createdAt?: string;
  updatedAt?: string;
}

export interface TripUpiRequest {
  memberId: string;
  memberName: string;
  upiId: string;
  submittedByUid: string;
  submittedByName: string;
  submittedByEmail: string;
  status: 'pending' | 'approved' | 'rejected';
  createdAt?: string;
  updatedAt?: string;
}

export interface TripLobbyVisitor {
  memberId: string;
  memberName: string;
  enteredBy: string;
  enteredByEmail: string;
  lastEnteredAt?: string;
}

export interface TripState {
  id: string;
  tripName: string;
  currency: string;
  members: MemberSlot[];
  categories: string[];
  poolDeposits: PoolDeposit[];
  expenses: TripExpense[];
  settledTransfers: SettledTransfer[];
  updatedAt: string;
  /** Present when the trip is stored/synced in Firebase Firestore */
  cloud?: CloudTripMeta;
}

export interface ExpenseComputed {
  expense: TripExpense;
  totalHeads: number;
  participatingHeadsByMember: Record<string, number>;
  sharesByMember: Record<string, number>;
}

export interface MemberSummary {
  slotIndex: number; // 1-based
  member: MemberSlot;
  poolContribution: number;
  directExpensePaid: number;
  totalPaid: number;
  actualFamilyShare: number;
  initialNetBalance: number;
  initialStatus: 'PAID EXTRA (WILL RECEIVE)' | 'PAID LESS (OWES MONEY)' | 'SETTLED';
  settledViaTransfers: number;
  remainingBalance: number;
  liveStatusType: 'receive' | 'due' | 'settled';
  liveStatusLabel: string;
}

export interface CategorySummary {
  slotIndex: number;
  category: string;
  totalSpent: number;
  avgPerPerson: number;
  percentOfTotal: number;
}

export interface PlannedTransfer {
  key: string;
  fromId: string;
  fromName: string;
  toId: string;
  toName: string;
  amount: number;
  status: 'Pending' | 'Paid / Settled';
  settledRecord?: SettledTransfer;
}

export interface TripAnalytics {
  activeLeadsCount: number;
  defaultTotalTravellers: number;
  totalTripExpense: number;
  avgPerPersonCost: number;
  totalPoolCollected: number;
  paidFromPool: number;
  remainingPoolCash: number;
  directOutOfPocket: number;
  totalSettledSoFar: number;
  remainingUnsettledTransfers: number;
  expensesComputed: ExpenseComputed[];
  expenseMap: Record<string, ExpenseComputed>;
  memberSummaries: MemberSummary[];
  categorySummaries: CategorySummary[];
  pendingTransfers: PlannedTransfer[];
  settledTransferItems: PlannedTransfer[];
  allTransfers: PlannedTransfer[];
}
