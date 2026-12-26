export interface LandingWorkflowStep {
  num: string;
  title: string;
  body: string;
}

export interface LandingFaqItem {
  id: string;
  question: string;
  answer: string;
}

/**
 * Verbatim-synced with Schema.org HowTo JSON-LD in /index.html.
 */
export const LANDING_WORKFLOW_STEPS: LandingWorkflowStep[] = [
  {
    num: '01',
    title: 'Set Currency & Add Family Leads',
    body: 'Choose INR, USD, EUR, GBP, or any custom currency symbol. Add each family lead, the number of people travelling under them, plus optional phone numbers and INR UPI IDs.',
  },
  {
    num: '02',
    title: 'Record Pool Advances & Partial Splits',
    body: "Log upfront common pool deposits alongside direct out-of-pocket bills. Keep full-group expenses automatic or restrict side rides and rooms between 0 and each family's headcount.",
  },
  {
    num: '03',
    title: 'Share a Live Trip Lobby or Invite Co-Editors',
    body: 'Keep trips strictly offline on your device, or turn on Cloud Sync to invite Co-Editors by email and share a zero-login Trip Lobby code so travellers can view their live balance.',
  },
  {
    num: '04',
    title: 'Settle Minimum Transfers & Export Excel or PDF',
    body: 'Review the fewest Who-Pays-Whom payments with direct UPI QR support for INR trips, mark transfers settled, and export a formula-ready 5-tab Excel workbook or printable PDF report.',
  },
];

/**
 * Verbatim-synced with Schema.org FAQPage JSON-LD in /index.html.
 */
export const LANDING_FAQ_ITEMS: LandingFaqItem[] = [
  {
    id: 'faq-offline',
    question: 'Does Trip Ledger work offline without signing up?',
    answer:
      'Yes. Every trip can be created, edited, and saved entirely in your browser or on your device with zero account setup. Sign in with Google only if you want Cloud Sync across devices, Co-Editor collaboration, or a Live Trip Lobby.',
  },
  {
    id: 'faq-headcount',
    question: 'How does splitting by family headcount work?',
    answer:
      'Instead of splitting every bill equally per person or forcing every family to manage separate accounts, you add each family lead with their total headcount (1 lead plus anyone travelling under them). Solo travellers count as 1 head; a family of 4 counts as 4 heads.',
  },
  {
    id: 'faq-partial',
    question: 'Can I split only specific bills with part of the group?',
    answer:
      "Yes. When logging an expense, switch to a partial split and pick any count between 0 and each family's headcount—for example, when only 2 members from a family join a boat ride or book an extra room.",
  },
  {
    id: 'faq-late-lead',
    question: 'What happens if I add a new family lead after expenses are already logged?',
    answer:
      'When adding a lead later in Settings under View Leads, you can keep the exclude previous expenses option checked. Existing expenses are snapshotted with 0 heads for the new lead so past splits remain untouched while future expenses include them automatically.',
  },
  {
    id: 'faq-currency-upi',
    question: 'Does Trip Ledger support both Indian UPI payments and global currencies?',
    answer:
      'Yes. For INR trips, you can store optional UPI IDs so travellers who owe money get instant UPI payment links and QR codes directly inside the settlement view. For international trips, pick USD, EUR, GBP, JPY, AUD, or any custom currency symbol.',
  },
  {
    id: 'faq-lobby-coeditor',
    question: 'What is the difference between a Live Trip Lobby and Co-Editors?',
    answer:
      'A Live Trip Lobby lets anyone on the trip view balances, expenses, and their personal settlement plan using a shared code with no login required, and lock their own name. Co-Editors sign in with Google after an email invite to help log deposits, bills, and settlements alongside the organizer.',
  },
  {
    id: 'faq-excel',
    question: 'What is included in the 5-tab Excel workbook export?',
    answer:
      'The exported .xlsx workbook contains five structured sheets—Settings, Pool Contributions, Common Expense Log, Expense & Summary, and Settlement & Live Report—including member phone numbers and UPI IDs plus live formulas you can inspect or re-import anytime.',
  },
  {
    id: 'faq-free',
    question: 'Is Trip Ledger free to use?',
    answer:
      'Yes. Trip Ledger is completely free to use for local offline trips, Excel and PDF exports, Cloud Sync, Co-Editors, and Live Trip Lobbies.',
  },
];
