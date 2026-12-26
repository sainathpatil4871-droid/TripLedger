# TripLedger

An offline-first group and family trip expense tracker built with **React**, **TypeScript**, **Vite**, **Tailwind CSS**, **Firebase Firestore**, and **Capacitor** (Android). Track shared expenses, common pool deposits, partial headcount splits, live read-only trip lobbies, optional UPI QR settlements, and full **5-tab Excel (`.xlsx`)** export/import.

---

## Features

- **Offline-First & Local Vault**
  - Create and manage trips locally on device without requiring sign-in.
  - Works seamlessly offline with optional PWA install support.
- **Cloud Sync & Live Trip Lobby**
  - Sign in with Google to sync trips live via **Firebase Firestore**.
  - Share a **Lobby Code** or link so members can view balances read-only in real time without logging in.
  - Lobby visitors lock their chosen name for payment safety (while **My View** stays open to browse everyone's breakdown).
  - Manage **Co-Editors**, approve edit-access requests, view **Lobby Visitors**, and review optional guest UPI ID submissions from **Settings → Cloud & Lobby**.
- **Flexible Family / Lead Splits**
  - Configure up to **20 leads** with custom headcounts, optional phone numbers, and optional UPI IDs (INR trips).
  - Manage leads from a dedicated **View Leads** screen in Settings.
  - **Exclude from previous expenses** toggle when adding a lead late so existing expense splits remain untouched.
  - Support for both **Full Group** and **Partial Split** expenses per headcount.
- **Pool Deposits & Minimal Settlements**
  - Record common pool advances separately from direct out-of-pocket expenses.
  - Automatic minimum who-pays-whom settlement plan across members and the Common Pool.
  - Mark full or partial settlements as **Paid / Settled** with mode, date, and remarks.
  - Optional **Pay / UPI QR** sheet (INR trips) with editable partial payment amounts, restricted to the actual payer.
- **Views & Reports**
  - **Dashboard / Live Dashboard**: Trip totals, per-person stats, category breakdown, and settlement plan.
  - **Combined Report**: Full printable/shareable report in Lobby mode.
  - **My View**: Itemized ledger of participated bills, direct expenses paid, pool deposits, and personal transfers.
  - **Expenses** & **Pool Deposits**: Fast entry and editing with customizable categories (up to 40).
  - Light & Dark mode support across mobile and desktop layouts.
- **5-Tab Excel Workbook Export / Import**
  - Generates and imports a formula-backed `.xlsx` workbook with:
    1. `Settings` (leads, headcounts, optional phone numbers, optional UPI IDs, categories)
    2. `Pool Contributions`
    3. `Common Expense Log`
    4. `Expense & Summary`
    5. `Settlement & Live Report` (includes Receiver UPI ID column)
  - Includes a ready-to-import **Konkan Trip** sample workbook.
- **Mobile & Android Support**
  - Responsive mobile bottom navigation and hardware/browser back-button handling.
  - Packaged with **Capacitor 8** for Android builds.

---

## Tech Stack

- **Frontend:** React 19, TypeScript, Vite 8, Tailwind CSS v4
- **Icons & UI:** `lucide-react`, `motion`, `@fontsource/manrope`, `@fontsource/dm-sans`, `@fontsource/ibm-plex-mono`
- **Cloud & Auth:** Firebase Authentication (Google Sign-In) & Cloud Firestore
- **Export & QR:** `xlsx`, `exceljs`, `jspdf`, `jspdf-autotable`, `qrcode`
- **Mobile / PWA:** Capacitor 8 (`@capacitor/android`, `@capacitor/app`, `@capacitor/filesystem`, `@capacitor/share`), `vite-plugin-pwa`

---

## Getting Started

### 1. Install dependencies

```bash
npm install
```

### 2. Configure environment variables

Copy `.env.example` to `.env` if needed for your deployment environment, and configure your Firebase project settings in `firebase-applet-config.json`.

### 3. Run the development server

```bash
npm run dev
```

The app runs on `http://localhost:3000`.

### 4. Type-check & build

```bash
npm run lint
npm run build
```

### 5. Android (Capacitor)

```bash
npm run android:sync   # Builds web assets and syncs to Android project
npm run android:open   # Opens the project in Android Studio
```

---

## Project Structure

```text
├── public/                 # Static assets, privacy policy & terms pages
├── src/
│   ├── components/         # UI views (Dashboard, My View, Expenses, Pool, Settings, Leads, Lobby, UPI)
│   ├── lib/                # Firebase initialization
│   ├── types/              # Trip, member, expense, deposit, settlement & cloud types
│   ├── utils/              # Split math, Firestore sync, Excel import/export, UPI, auth, storage
│   ├── App.tsx             # Main shell, routing, navigation & back-button handling
│   └── index.css           # Tailwind CSS theme & custom card animations
├── android/                # Capacitor Android project
├── capacitor.config.ts     # Capacitor configuration
├── firestore.rules         # Firestore security rules
├── firebase-blueprint.json # Firestore data model reference
├── package.json
└── vite.config.ts
```

---

## Security Notes

- Do **not** commit real API keys, service account credentials, or private `.env` files.
- Review and deploy `firestore.rules` whenever updating Cloud Sync or Lobby permissions.
- Optional UPI IDs submitted from the public Lobby require **organizer approval** before being saved and locked for payments.
