import React, { useState } from 'react';
import {
  ChevronDown,
  Cloud,
  FileSpreadsheet,
  Globe2,
  KeyRound,
  PlusCircle,
  QrCode,
  SlidersHorizontal,
  Users,
} from 'lucide-react';
import {
  LANDING_FAQ_ITEMS,
  LANDING_WORKFLOW_STEPS,
} from '../data/landingContent';

const WORKFLOW_ICONS = [Users, SlidersHorizontal, KeyRound, FileSpreadsheet];

export const LandingCapabilitiesSection: React.FC = () => {
  return (
    <section
      id="capabilities"
      aria-labelledby="capabilities-heading"
      className="pt-2 sm:pt-4 border-t border-slate-200/75 dark:border-white/[0.07] scroll-mt-20"
    >
      <div className="pt-8 sm:pt-10 space-y-6 sm:space-y-8">
        <div className="max-w-2xl space-y-2">
          <p className="text-[11px] font-semibold tracking-wider uppercase text-teal-700 dark:text-teal-400">
            Built For Real Group Travel
          </p>
          <h2
            id="capabilities-heading"
            className="font-display text-2xl sm:text-[1.85rem] font-bold tracking-tight text-slate-950 dark:text-white leading-tight text-balance"
          >
            Built for Indian family road trips and global group getaways
          </h2>
          <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
            Whether you settle in rupees over UPI on a weekend Konkan drive or track EUR, USD, and GBP across cities, every balance stays transparent and auditable.
          </p>
        </div>

        {/* Asymmetric Bento Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          {/* 01 — Wide Feature */}
          <article className="lg:col-span-7 bg-white dark:bg-[#131A26] rounded-2xl border border-slate-200/90 dark:border-white/[0.08] p-5 sm:p-6 flex flex-col justify-between gap-5 shadow-xs dark:shadow-[inset_0_1px_0_0_rgba(255,255,255,0.04)]">
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-3">
                <span className="font-mono text-xs font-semibold text-teal-700 dark:text-teal-400 tabular-nums">
                  01
                </span>
                <SlidersHorizontal className="w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0" />
              </div>
              <h3 className="font-display text-lg sm:text-xl font-bold text-slate-950 dark:text-white">
                Family Headcounts, Partial Splits &amp; Late-Lead Protection
              </h3>
              <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 leading-relaxed max-w-xl">
                Group bills calculate automatically by total travelling heads per family lead. For side rides, extra rooms, or vegetarian-only meals, cap participants between 0 and each family’s headcount. Adding a new lead mid-trip? Keep previous expenses excluded so past splits never shift unexpectedly.
              </p>
            </div>
            <div className="pt-4 border-t border-slate-100 dark:border-white/[0.06] flex flex-wrap items-center gap-x-4 gap-y-1 text-xs font-medium text-slate-700 dark:text-slate-300 tabular-nums">
              <span>Up to 20 family leads</span>
              <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">
                ·
              </span>
              <span>Up to 30 heads per lead</span>
              <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">
                ·
              </span>
              <span>Zero past-split drift</span>
            </div>
          </article>

          {/* 02 — Narrow Feature */}
          <article className="lg:col-span-5 bg-white dark:bg-[#131A26] rounded-2xl border border-slate-200/90 dark:border-white/[0.08] p-5 sm:p-6 flex flex-col justify-between gap-5 shadow-xs dark:shadow-[inset_0_1px_0_0_rgba(255,255,255,0.04)]">
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-3">
                <span className="font-mono text-xs font-semibold text-teal-700 dark:text-teal-400 tabular-nums">
                  02
                </span>
                <div className="flex items-center gap-2 text-teal-700 dark:text-teal-400 shrink-0">
                  <QrCode className="w-4 h-4" />
                  <Globe2 className="w-4 h-4" />
                </div>
              </div>
              <h3 className="font-display text-lg sm:text-xl font-bold text-slate-950 dark:text-white">
                INR UPI QR &amp; Any Global Currency
              </h3>
              <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                For Indian trips, optional UPI IDs activate instant payment links and QR codes only for the person paying that transfer. Travelling abroad? Switch seamlessly to USD, EUR, GBP, JPY, AUD, or any custom currency symbol.
              </p>
            </div>
            <div className="pt-4 border-t border-slate-100 dark:border-white/[0.06] flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-mono font-medium text-slate-600 dark:text-slate-300">
              <span>₹ INR · UPI</span>
              <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">
                ·
              </span>
              <span>$ USD</span>
              <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">
                ·
              </span>
              <span>€ EUR</span>
              <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">
                ·
              </span>
              <span>£ GBP</span>
              <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">
                ·
              </span>
              <span>Custom</span>
            </div>
          </article>

          {/* 03 — Narrow Feature */}
          <article className="lg:col-span-5 bg-white dark:bg-[#131A26] rounded-2xl border border-slate-200/90 dark:border-white/[0.08] p-5 sm:p-6 flex flex-col justify-between gap-5 shadow-xs dark:shadow-[inset_0_1px_0_0_rgba(255,255,255,0.04)]">
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-3">
                <span className="font-mono text-xs font-semibold text-teal-700 dark:text-teal-400 tabular-nums">
                  03
                </span>
                <KeyRound className="w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0" />
              </div>
              <h3 className="font-display text-lg sm:text-xl font-bold text-slate-950 dark:text-white">
                Zero-Login Live Trip Lobby
              </h3>
              <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                Share one short code with the group so everyone opens the live trip ledger without creating an account. Each traveller picks and locks their own name for settlement clarity while browsing any member’s breakdown openly.
              </p>
            </div>
            <div className="pt-4 border-t border-slate-100 dark:border-white/[0.06] text-xs font-medium text-slate-700 dark:text-slate-300">
              Code-based view · Locked payer identity · Open My View
            </div>
          </article>

          {/* 04 — Wide Feature */}
          <article className="lg:col-span-7 bg-white dark:bg-[#131A26] rounded-2xl border border-slate-200/90 dark:border-white/[0.08] p-5 sm:p-6 flex flex-col justify-between gap-5 shadow-xs dark:shadow-[inset_0_1px_0_0_rgba(255,255,255,0.04)]">
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-3">
                <span className="font-mono text-xs font-semibold text-teal-700 dark:text-teal-400 tabular-nums">
                  04
                </span>
                <div className="flex items-center gap-2 text-teal-700 dark:text-teal-400 shrink-0">
                  <Cloud className="w-4 h-4" />
                  <FileSpreadsheet className="w-4 h-4" />
                </div>
              </div>
              <h3 className="font-display text-lg sm:text-xl font-bold text-slate-950 dark:text-white">
                Offline-First Vault, Cloud Sync &amp; 5-Tab Formula Excel
              </h3>
              <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 leading-relaxed max-w-xl">
                Keep trips completely private on your device when travelling off the grid. Turn on Google Cloud Sync anytime to collaborate with invited Co-Editors, and export a formula-ready 5-tab Excel (.xlsx) workbook with member phones and UPI IDs—or a clean PDF summary.
              </p>
            </div>
            <div className="pt-4 border-t border-slate-100 dark:border-white/[0.06] flex flex-wrap items-center gap-x-4 gap-y-1 text-xs font-medium text-slate-700 dark:text-slate-300">
              <span>Re-importable .xlsx</span>
              <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">
                ·
              </span>
              <span>Printable PDF report</span>
              <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">
                ·
              </span>
              <span>Co-Editor cloud sync</span>
            </div>
          </article>
        </div>
      </div>
    </section>
  );
};

export const LandingWorkflowSection: React.FC = () => {
  const [openStepNum, setOpenStepNum] = useState<string>('01');

  return (
    <section
      id="how-it-works"
      aria-labelledby="how-it-works-heading"
      className="pt-2 sm:pt-4 border-t border-slate-200/75 dark:border-white/[0.07] scroll-mt-20"
    >
      <div className="pt-8 sm:pt-10 grid grid-cols-1 lg:grid-cols-12 gap-7 lg:gap-12 items-start">
        <div className="lg:col-span-5 space-y-2.5">
          <p className="text-[11px] font-semibold tracking-wider uppercase text-teal-700 dark:text-teal-400">
            How It Works
          </p>
          <h2
            id="how-it-works-heading"
            className="font-display text-2xl sm:text-[1.85rem] font-bold tracking-tight text-slate-950 dark:text-white leading-tight text-balance"
          >
            From first deposit to final settlement in four steps
          </h2>
          <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
            Every family travels with different headcounts, shared pool cash, and occasional side activities. Trip Ledger keeps the math clear for organizers and travellers alike.
          </p>
        </div>

        <ol className="lg:col-span-7 space-y-3">
          {LANDING_WORKFLOW_STEPS.map((step, index) => {
            const Icon = WORKFLOW_ICONS[index] ?? Users;
            const isOpen = openStepNum === step.num;
            const panelId = `workflow-panel-${step.num}`;
            return (
              <li
                key={step.num}
                className="bg-white dark:bg-[#131A26] rounded-2xl border border-slate-200/90 dark:border-white/[0.08] shadow-xs dark:shadow-[inset_0_1px_0_0_rgba(255,255,255,0.04)] overflow-hidden transition-colors"
              >
                <button
                  type="button"
                  data-press="subtle"
                  aria-expanded={isOpen}
                  aria-controls={panelId}
                  onClick={() =>
                    setOpenStepNum((prev) => (prev === step.num ? '' : step.num))
                  }
                  className="w-full text-left px-4 sm:px-5 py-4 flex items-center justify-between gap-3 hover:bg-slate-50/70 dark:hover:bg-white/[0.02] transition-colors"
                >
                  <div className="flex items-center gap-3.5 min-w-0">
                    <span className="w-9 h-9 rounded-xl bg-teal-50 dark:bg-teal-500/15 border border-teal-200/70 dark:border-teal-400/20 flex items-center justify-center text-teal-700 dark:text-teal-300 shrink-0">
                      <Icon className="w-4 h-4" />
                    </span>
                    <div className="min-w-0">
                      <span className="block font-mono text-[10px] font-semibold text-teal-700 dark:text-teal-400 tabular-nums">
                        Step {step.num}
                      </span>
                      <span className="block font-display text-sm sm:text-base font-bold text-slate-950 dark:text-white leading-snug">
                        {step.title}
                      </span>
                    </div>
                  </div>
                  <ChevronDown
                    className={`hidden md:block w-4 h-4 text-slate-400 dark:text-slate-500 shrink-0 transition-transform duration-200 ${
                      isOpen ? 'rotate-180 text-teal-700 dark:text-teal-400' : ''
                    }`}
                  />
                </button>

                <div
                  id={panelId}
                  className={`grid transition-[grid-template-rows,opacity] duration-200 ease-out ${
                    isOpen
                      ? 'grid-rows-[1fr] opacity-100'
                      : 'grid-rows-[1fr] opacity-100 md:grid-rows-[0fr] md:opacity-0'
                  }`}
                >
                  <div className="overflow-hidden">
                    <p className="px-4 sm:px-5 pb-4 pl-[4.15rem] sm:pl-[4.4rem] text-xs sm:text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                      {step.body}
                    </p>
                  </div>
                </div>
              </li>
            );
          })}
        </ol>
      </div>
    </section>
  );
};

export const LandingFaqSection: React.FC = () => {
  const [openFaqId, setOpenFaqId] = useState<string>(LANDING_FAQ_ITEMS[0].id);

  return (
    <section
      id="faq"
      aria-labelledby="faq-heading"
      className="pt-2 sm:pt-4 border-t border-slate-200/75 dark:border-white/[0.07] scroll-mt-20"
    >
      <div className="pt-8 sm:pt-10 grid grid-cols-1 lg:grid-cols-12 gap-7 lg:gap-12 items-start">
        <div className="lg:col-span-4 space-y-2.5">
          <p className="text-[11px] font-semibold tracking-wider uppercase text-teal-700 dark:text-teal-400">
            FAQ
          </p>
          <h2
            id="faq-heading"
            className="font-display text-2xl sm:text-[1.85rem] font-bold tracking-tight text-slate-950 dark:text-white leading-tight text-balance"
          >
            Common questions about group bill splitting
          </h2>
          <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
            Straight answers on offline privacy, headcount splits, late leads, UPI QR payments, multi-currency trips, and Excel exports.
          </p>
        </div>

        <div className="lg:col-span-8 divide-y divide-slate-200/80 dark:divide-white/[0.08] bg-white dark:bg-[#131A26] rounded-2xl border border-slate-200/90 dark:border-white/[0.08] overflow-hidden shadow-xs dark:shadow-[inset_0_1px_0_0_rgba(255,255,255,0.04)]">
          {LANDING_FAQ_ITEMS.map((item) => {
            const isOpen = openFaqId === item.id;
            const panelId = `${item.id}-answer`;
            return (
              <div key={item.id}>
                <button
                  type="button"
                  data-press="subtle"
                  aria-expanded={isOpen}
                  aria-controls={panelId}
                  onClick={() =>
                    setOpenFaqId((prev) => (prev === item.id ? '' : item.id))
                  }
                  className="w-full text-left px-5 py-4 flex items-center justify-between gap-4 hover:bg-slate-50/70 dark:hover:bg-white/[0.02] transition-colors"
                >
                  <span className="font-display text-sm sm:text-[0.95rem] font-bold text-slate-950 dark:text-white leading-snug">
                    {item.question}
                  </span>
                  <ChevronDown
                    className={`w-4 h-4 text-slate-400 dark:text-slate-500 shrink-0 transition-transform duration-200 ${
                      isOpen ? 'rotate-180 text-teal-700 dark:text-teal-400' : ''
                    }`}
                  />
                </button>
                <div
                  id={panelId}
                  className={`grid transition-[grid-template-rows,opacity] duration-200 ease-out ${
                    isOpen
                      ? 'grid-rows-[1fr] opacity-100'
                      : 'grid-rows-[0fr] opacity-0'
                  }`}
                >
                  <div className="overflow-hidden">
                    <p className="px-5 pb-4 text-xs sm:text-sm text-slate-600 dark:text-slate-400 leading-relaxed max-w-2xl">
                      {item.answer}
                    </p>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
};

interface LandingClosingCtaProps {
  onCreateTrip: () => void;
  onEnterLobby: () => void;
}

export const LandingClosingCta: React.FC<LandingClosingCtaProps> = ({
  onCreateTrip,
  onEnterLobby,
}) => {
  return (
    <section
      aria-labelledby="closing-cta-heading"
      className="dark-aura-card rounded-3xl p-6 sm:p-10 text-white"
    >
      <div className="max-w-2xl mx-auto text-center space-y-4 sm:space-y-5">
        <p className="text-[11px] font-semibold tracking-wider uppercase text-teal-300">
          Free · Offline-First · No Forced Signup
        </p>
        <h2
          id="closing-cta-heading"
          className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-white text-balance leading-tight"
        >
          Start your next trip ledger in under a minute
        </h2>
        <p className="text-xs sm:text-sm text-slate-200/90 leading-relaxed max-w-xl mx-auto">
          Add your family leads, track every pool advance and bill accurately, and finish the trip with zero spreadsheets to untangle.
        </p>
        <div className="pt-1 flex flex-col sm:flex-row items-stretch sm:items-center justify-center gap-3">
          <button
            type="button"
            onClick={onCreateTrip}
            className="min-h-[48px] px-6 py-3 rounded-full bg-teal-500 hover:bg-teal-400 text-slate-950 text-sm font-bold inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
          >
            <PlusCircle className="w-4 h-4 shrink-0" />
            <span>Create a New Trip</span>
          </button>
          <button
            type="button"
            onClick={onEnterLobby}
            className="min-h-[48px] px-5 py-3 rounded-full border border-teal-300/45 bg-teal-400/10 hover:bg-teal-400/18 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-all shadow-[0_0_24px_-4px_rgba(45,212,191,0.38)] hover:shadow-[0_0_32px_-3px_rgba(45,212,191,0.55)] whitespace-nowrap"
          >
            <KeyRound className="w-4 h-4 text-teal-300 shrink-0" />
            <span>Enter Trip Lobby</span>
          </button>
        </div>
      </div>
    </section>
  );
};
