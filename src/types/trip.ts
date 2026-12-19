export const MAX_SLOTS = 20;
export const MAX_POOL_ROWS = 60;
export const MAX_EXPENSE_ROWS = 100;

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

export interface MemberSlot {
  id: string;
  name: string;
  defaultHeadcount: number;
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

export interface GoogleSheetLink {
  spreadsheetId: string;
  spreadsheetUrl: string;
  spreadsheetTitle?: string;
  ownerEmail?: string;
  lastSyncedAt?: string;
  lastSyncedSignature?: string;
}

export type TripStorageMode = 'local_and_sheet' | 'sheet_only';

export interface TripSheetSyncStatus {
  state: 'idle' | 'syncing' | 'synced' | 'offline' | 'needs_auth' | 'error';
  lastSyncedAt?: string;
  message?: string;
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
  googleSheet?: GoogleSheetLink;
  storageMode?: TripStorageMode;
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
