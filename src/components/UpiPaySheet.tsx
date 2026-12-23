import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Copy,
  ExternalLink,
  QrCode,
  Share2,
  ShieldCheck,
} from 'lucide-react';
import { PlannedTransfer, TripState } from '../types/trip';
import { formatAmount } from '../utils/calculations';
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
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [copiedUpi, setCopiedUpi] = useState(false);
  const [copiedNote, setCopiedNote] = useState(false);

  const note = transfer
    ? formatPaymentNote(trip.tripName, transfer.fromName, transfer.toName)
    : '';
  const upiLink =
    transfer && receiverUpiId
      ? buildUpiDeepLink({
          upiId: receiverUpiId,
          payeeName: transfer.toName,
          amount: transfer.amount,
          note,
        })
      : '';

  useEffect(() => {
    if (!open || !upiLink) {
      setQrDataUrl(null);
      return;
    }
    let cancelled = false;
    generateUpiQrDataUrl(upiLink)
      .then((url) => {
        if (!cancelled) setQrDataUrl(url);
      })
      .catch(() => {
        if (!cancelled) setQrDataUrl(null);
      });
    return () => {
      cancelled = true;
    };
  }, [open, upiLink]);

  if (!transfer || !receiverUpiId) return null;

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
    const text = buildShareablePaymentText({
      tripName: trip.tripName,
      currency: trip.currency,
      fromName: transfer.fromName,
      toName: transfer.toName,
      amount: transfer.amount,
      upiId: receiverUpiId,
    });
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
          <a
            href={upiLink}
            className="flex-1 min-h-[48px] px-4 rounded-xl bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
          >
            <ExternalLink className="w-4 h-4 shrink-0" />
            <span>Open UPI App</span>
          </a>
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
        {/* Amount & Receiver Box */}
        <div className="rounded-2xl bg-slate-50 dark:bg-[#0E141E] border border-slate-200/90 dark:border-white/[0.08] p-4 flex items-center justify-between gap-3">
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
          <div className="text-right shrink-0">
            <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              Amount
            </p>
            <p className="font-display text-xl font-bold tabular-nums text-teal-700 dark:text-teal-400">
              {formatAmount(transfer.amount, trip.currency)}
            </p>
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
            <span>Scan with any UPI app (GPay, PhonePe, Paytm)</span>
          </div>
          {qrDataUrl ? (
            <div className="p-2.5 rounded-xl bg-white border border-slate-200 shadow-xs">
              <img
                src={qrDataUrl}
                alt={`UPI QR code for ${transfer.toName}`}
                className="w-44 h-44 block"
              />
            </div>
          ) : (
            <div className="w-44 h-44 rounded-xl bg-slate-100 dark:bg-[#0E141E] flex items-center justify-center text-xs text-slate-500">
              Generating QR...
            </div>
          )}
          <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed max-w-xs">
            Works best on mobile phones with a UPI app installed. On desktop, scan this QR code with your phone.
          </p>
        </div>

        {/* Pre-Pay Safety Reminder */}
        <div className="rounded-xl bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/30 p-3.5 flex items-start gap-2.5 text-xs text-amber-950 dark:text-amber-100 leading-relaxed">
          <AlertTriangle className="w-4 h-4 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" />
          <p>
            <strong>Before paying:</strong> Always double-check the receiver&apos;s banking name inside your UPI app. TripLedger never processes payments — after you pay, ask the trip organizer or a co-editor to mark it <strong>Paid / Settled</strong>.
          </p>
        </div>
      </div>
    </BottomSheet>
  );
};
