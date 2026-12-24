import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Copy,
  ExternalLink,
  Pencil,
  QrCode,
  Share2,
  ShieldCheck,
} from 'lucide-react';
import { PlannedTransfer, TripState } from '../types/trip';
import { formatAmount, round2 } from '../utils/calculations';
import {
  buildShareablePaymentText,
  buildUpiDeepLink,
  formatPaymentNote,
  generateUpiQrDataUrl,
} from '../utils/upi';
import { BottomSheet } from './BottomSheet';

interface UpiPaySheetProps {
  open: boolean;
  onClose: () => void;
  trip: TripState;
  transfer: PlannedTransfer | null;
  receiverUpiId?: string;
  receiverVerified?: boolean;
}

export const UpiPaySheet: React.FC<UpiPaySheetProps> = ({
  open,
  onClose,
  trip,
  transfer,
  receiverUpiId,
  receiverVerified = false,
}) => {
  const [amountInput, setAmountInput] = useState('');
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [copiedUpi, setCopiedUpi] = useState(false);
  const [copiedNote, setCopiedNote] = useState(false);

  const fullAmount = transfer ? round2(transfer.amount) : 0;

  useEffect(() => {
    if (open && transfer) {
      setAmountInput(String(round2(transfer.amount)));
    }
  }, [open, transfer?.fromId, transfer?.toId, transfer?.amount]);

  const trimmedAmount = amountInput.trim();
  const parsedRaw = trimmedAmount === '' ? NaN : Number(trimmedAmount);
  const isValidAmount = Number.isFinite(parsedRaw) && parsedRaw > 0;
  const activeAmount = isValidAmount ? round2(parsedRaw) : 0;
  const isPartial =
    isValidAmount && activeAmount < round2(fullAmount - 0.005);
  const isAboveBalance =
    isValidAmount && activeAmount > round2(fullAmount + 0.005);
  const remainingAfter = isPartial ? round2(fullAmount - activeAmount) : 0;

  const note = transfer
    ? formatPaymentNote(trip.tripName, transfer.fromName, transfer.toName)
    : '';
  const upiLink =
    transfer && receiverUpiId && isValidAmount
      ? buildUpiDeepLink({
          upiId: receiverUpiId,
          payeeName: transfer.toName,
          amount: activeAmount,
          note,
        })
      : '';

  useEffect(() => {
    if (!open || !upiLink) {
      setQrDataUrl(null);
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(() => {
      generateUpiQrDataUrl(upiLink)
        .then((url) => {
          if (!cancelled) setQrDataUrl(url);
        })
        .catch(() => {
          if (!cancelled) setQrDataUrl(null);
        });
    }, 140);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [open, upiLink]);

  if (!transfer || !receiverUpiId) return null;

  const halfAmount = round2(fullAmount / 2);

  const handleCopyUpi = async () => {
    try {
      await navigator.clipboard.writeText(receiverUpiId);
      setCopiedUpi(true);
      window.setTimeout(() => setCopiedUpi(false), 2000);
    } catch {
      // ignore
    }
  };

  const handleShareNote = async () => {
    const amountToShare = isValidAmount ? activeAmount : fullAmount;
    const baseText = buildShareablePaymentText({
      tripName: trip.tripName,
      currency: trip.currency,
      fromName: transfer.fromName,
      toName: transfer.toName,
      amount: amountToShare,
      upiId: receiverUpiId,
    });
    const text = isPartial
      ? `${baseText}\n(Partial payment of ${formatAmount(fullAmount, trip.currency)}; ${formatAmount(remainingAfter, trip.currency)} remaining.)`
      : baseText;
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: `${trip.tripName} Settlement`,
          text,
        });
        return;
      } catch {
        // Fallback to clipboard below
      }
    }
    try {
      await navigator.clipboard.writeText(text);
      setCopiedNote(true);
      window.setTimeout(() => setCopiedNote(false), 2200);
    } catch {
      // ignore
    }
  };

  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      title="Pay via UPI"
      subtitle={`${transfer.fromName} → ${transfer.toName}`}
      footer={
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
          {isValidAmount ? (
            <a
              href={upiLink}
              className="flex-1 min-h-[48px] px-4 rounded-xl bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
            >
              <ExternalLink className="w-4 h-4 shrink-0" />
              <span>Open UPI App · {formatAmount(activeAmount, trip.currency)}</span>
            </a>
          ) : (
            <button
              type="button"
              disabled
              className="flex-1 min-h-[48px] px-4 rounded-xl bg-slate-200 dark:bg-white/[0.08] text-slate-400 dark:text-slate-500 text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-not-allowed whitespace-nowrap"
            >
              <ExternalLink className="w-4 h-4 shrink-0" />
              <span>Enter a valid amount</span>
            </button>
          )}
          <button
            type="button"
            onClick={handleShareNote}
            className="min-h-[48px] px-4 rounded-xl border border-slate-300 dark:border-white/[0.12] bg-white dark:bg-[#192231] hover:bg-slate-50 dark:hover:bg-[#222D40] text-slate-800 dark:text-slate-100 text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
          >
            {copiedNote ? (
              <>
                <Check className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <span>Note Copied</span>
              </>
            ) : (
              <>
                <Share2 className="w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0" />
                <span>Share Note</span>
              </>
            )}
          </button>
        </div>
      }
    >
      <div className="space-y-4">
        {/* Receiver & Editable Amount Box */}
        <div className="rounded-2xl bg-slate-50 dark:bg-[#0E141E] border border-slate-200/90 dark:border-white/[0.08] p-4 space-y-3">
          <div className="min-w-0">
            <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              Paying to
            </p>
            <div className="flex items-center gap-1.5 mt-0.5">
              <p className="font-display text-base font-bold text-slate-950 dark:text-white truncate">
                {transfer.toName}
              </p>
              {receiverVerified && (
                <ShieldCheck
                  className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0"
                  aria-label="Verified by trip organizer"
                />
              )}
            </div>
            <p className="font-mono text-xs text-slate-600 dark:text-slate-300 truncate mt-0.5">
              {receiverUpiId}
            </p>
          </div>

          <div className="pt-3 border-t border-slate-200/80 dark:border-white/[0.08] space-y-2">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="upi-pay-amount"
                className="text-[11px] font-semibold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1"
              >
                <Pencil className="w-3 h-3 text-teal-700 dark:text-teal-400 shrink-0" />
                <span>Amount to pay (editable for partial)</span>
              </label>
              <span className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums shrink-0">
                Due: {formatAmount(fullAmount, trip.currency)}
              </span>
            </div>

            <div className="flex items-center gap-2">
              <div className="relative flex-1">
                <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 font-display text-base font-bold text-teal-700 dark:text-teal-400">
                  {trip.currency}
                </span>
                <input
                  id="upi-pay-amount"
                  type="number"
                  inputMode="decimal"
                  min="0.01"
                  step="any"
                  value={amountInput}
                  onChange={(e) => setAmountInput(e.target.value)}
                  placeholder="0"
                  className="w-full min-h-[44px] pl-8 pr-3 rounded-xl border border-slate-300 dark:border-white/[0.14] bg-white dark:bg-[#0B0F17] font-display text-lg font-bold tabular-nums text-slate-950 dark:text-white focus:outline-none focus:ring-2 focus:ring-teal-500/40"
                />
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                {halfAmount > 0 && halfAmount !== fullAmount && (
                  <button
                    type="button"
                    onClick={() => setAmountInput(String(halfAmount))}
                    className={`min-h-[44px] px-2.5 rounded-xl border text-[11px] font-semibold transition-colors whitespace-nowrap ${
                      isValidAmount && Math.abs(activeAmount - halfAmount) < 0.01
                        ? 'border-teal-500 bg-teal-50 dark:bg-teal-500/15 text-teal-800 dark:text-teal-300'
                        : 'border-slate-200 dark:border-white/[0.12] bg-white dark:bg-[#192231] text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#222D40]'
                    }`}
                  >
                    Half
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setAmountInput(String(fullAmount))}
                  className={`min-h-[44px] px-2.5 rounded-xl border text-[11px] font-semibold transition-colors whitespace-nowrap ${
                    isValidAmount && Math.abs(activeAmount - fullAmount) < 0.01
                      ? 'border-teal-500 bg-teal-50 dark:bg-teal-500/15 text-teal-800 dark:text-teal-300'
                      : 'border-slate-200 dark:border-white/[0.12] bg-white dark:bg-[#192231] text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#222D40]'
                  }`}
                >
                  Full
                </button>
              </div>
            </div>

            {!isValidAmount ? (
              <p className="text-[11px] font-medium text-rose-600 dark:text-rose-400">
                Enter an amount greater than 0 to update the QR code and UPI link.
              </p>
            ) : isPartial ? (
              <p className="text-[11px] font-medium text-teal-800 dark:text-teal-300">
                Partial payment · Remaining balance after this:{' '}
                <strong className="tabular-nums">
                  {formatAmount(remainingAfter, trip.currency)}
                </strong>
              </p>
            ) : isAboveBalance ? (
              <p className="text-[11px] font-medium text-amber-700 dark:text-amber-300">
                Higher than suggested balance ({formatAmount(fullAmount, trip.currency)}).
              </p>
            ) : null}
          </div>
        </div>

        {/* Copy UPI ID */}
        <button
          type="button"
          onClick={handleCopyUpi}
          className="w-full min-h-[42px] px-3.5 rounded-xl border border-slate-200 dark:border-white/[0.10] bg-white dark:bg-[#192231] hover:bg-slate-50 dark:hover:bg-[#222D40] text-slate-800 dark:text-slate-100 text-xs font-semibold flex items-center justify-center gap-2 transition-colors"
        >
          {copiedUpi ? (
            <>
              <Check className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              <span>Copied {receiverUpiId}</span>
            </>
          ) : (
            <>
              <Copy className="w-4 h-4 text-slate-500 dark:text-slate-400" />
              <span>Copy UPI ID</span>
            </>
          )}
        </button>

        {/* Local QR Code */}
        <div className="rounded-2xl border border-slate-200/90 dark:border-white/[0.08] bg-white dark:bg-[#131A26] p-4 flex flex-col items-center gap-2.5 text-center">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200">
            <QrCode className="w-4 h-4 text-teal-700 dark:text-teal-400" />
            <span>
              Scan to pay{' '}
              {isValidAmount
                ? formatAmount(activeAmount, trip.currency)
                : 'with any UPI app'}
            </span>
          </div>
          {!isValidAmount ? (
            <div className="w-44 h-44 rounded-xl bg-slate-100 dark:bg-[#0E141E] border border-dashed border-slate-300 dark:border-white/[0.12] flex items-center justify-center px-4 text-xs text-slate-500 dark:text-slate-400">
              Enter an amount above to generate QR code
            </div>
          ) : qrDataUrl ? (
            <div className="p-2.5 rounded-xl bg-white border border-slate-200 shadow-xs">
              <img
                src={qrDataUrl}
                alt={`UPI QR code for ${transfer.toName} (${formatAmount(activeAmount, trip.currency)})`}
                className="w-44 h-44 block"
              />
            </div>
          ) : (
            <div className="w-44 h-44 rounded-xl bg-slate-100 dark:bg-[#0E141E] flex items-center justify-center text-xs text-slate-500">
              Generating QR...
            </div>
          )}
          <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed max-w-xs">
            Works with GPay, PhonePe, Paytm, and any UPI app. QR code updates automatically when you change the amount.
          </p>
        </div>

        {/* Pre-Pay Safety Reminder */}
        <div className="rounded-xl bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/30 p-3.5 flex items-start gap-2.5 text-xs text-amber-950 dark:text-amber-100 leading-relaxed">
          <AlertTriangle className="w-4 h-4 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" />
          <p>
            <strong>Before paying:</strong> Double-check the receiver&apos;s banking name inside your UPI app. If you pay a partial amount, ask the trip organizer or a co-editor to record that exact amount so the remaining balance stays accurate.
          </p>
        </div>
      </div>
    </BottomSheet>
  );
};
