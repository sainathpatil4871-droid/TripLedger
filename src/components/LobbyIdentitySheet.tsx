import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Check,
  Loader2,
  ShieldCheck,
  UserCheck,
} from 'lucide-react';
import { TripState } from '../types/trip';
import {
  recordLobbyVisitor,
  submitOptionalMemberUpi,
} from '../utils/firestoreTrips';
import { GoogleSessionSnapshot } from '../utils/googleAuth';
import { isInrCurrency, isValidUpiId, normalizeUpiId } from '../utils/upi';
import { BottomSheet } from './BottomSheet';

interface LobbyIdentitySheetProps {
  open: boolean;
  onClose: () => void;
  trip: TripState;
  initialMemberId?: string;
  googleSession: GoogleSessionSnapshot;
  onConfirm: (memberId: string, submittedUpiMessage?: string) => void;
}

export const LobbyIdentitySheet: React.FC<LobbyIdentitySheetProps> = ({
  open,
  onClose,
  trip,
  initialMemberId = '',
  googleSession,
  onConfirm,
}) => {
  const cloud = trip.cloud;
  const showUpiOption = isInrCurrency(trip.currency);

  const [chosenMemberId, setChosenMemberId] = useState(initialMemberId);
  const [upiInput, setUpiInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    if (!open) return;
    const validInitial = trip.members.some((m) => m.id === initialMemberId)
      ? initialMemberId
      : '';
    setChosenMemberId(validInitial);
    setUpiInput('');
    setErrorMsg('');
    setBusy(false);
  }, [open, initialMemberId, trip.id, trip.members]);

  if (!cloud) return null;

  const selectedMember = trip.members.find((m) => m.id === chosenMemberId) ?? null;
  const cleanUpi = normalizeUpiId(upiInput);
  const wantsUpiSubmit = showUpiOption && Boolean(cleanUpi);

  const handleContinue = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!selectedMember) {
      setErrorMsg('Please select your name from the list to continue.');
      return;
    }

    if (wantsUpiSubmit && !isValidUpiId(cleanUpi)) {
      setErrorMsg('Enter a valid UPI ID (example: name@okaxis) or leave it blank.');
      return;
    }

    setBusy(true);
    setErrorMsg('');

    try {
      const verifiedUser =
        googleSession.user && googleSession.user.email
          ? {
              uid: googleSession.user.uid,
              email: googleSession.user.email,
              displayName: googleSession.user.displayName || googleSession.user.email,
            }
          : null;

      await recordLobbyVisitor({
        tripId: cloud.tripId,
        memberId: selectedMember.id,
        memberName: selectedMember.name,
        user: verifiedUser,
      });

      if (wantsUpiSubmit) {
        await submitOptionalMemberUpi({
          tripId: cloud.tripId,
          memberId: selectedMember.id,
          memberName: selectedMember.name,
          upiId: cleanUpi,
          user: verifiedUser,
        });
        onConfirm(
          selectedMember.id,
          `Joined as ${selectedMember.name}. Optional UPI ID sent for organizer approval.`,
        );
        return;
      }

      onConfirm(selectedMember.id);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Could not submit UPI ID right now.',
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <BottomSheet
      open={open}
      onClose={() => {
        if (!busy) onClose();
      }}
      title="Who are you in this trip?"
      subtitle={`${trip.tripName} · Lobby ${cloud.lobbyCode}`}
      footer={
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            className="min-h-[44px] px-4 rounded-xl border border-slate-300 dark:border-white/[0.12] bg-white dark:bg-[#192231] text-xs sm:text-sm font-semibold text-slate-700 dark:text-slate-200 whitespace-nowrap"
          >
            Skip
          </button>
          <button
            type="button"
            disabled={busy || !selectedMember}
            onClick={() => handleContinue()}
            className="flex-1 min-h-[44px] px-4 rounded-xl bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 disabled:opacity-45 text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors"
          >
            {busy ? (
              <Loader2 className="w-4 h-4 animate-spin shrink-0" />
            ) : wantsUpiSubmit ? (
              <Check className="w-4 h-4 shrink-0" />
            ) : (
              <ArrowRight className="w-4 h-4 shrink-0" />
            )}
            <span>
              {busy
                ? wantsUpiSubmit
                  ? 'Submitting...'
                  : 'Entering...'
                : wantsUpiSubmit
                  ? 'Save UPI & Enter'
                  : 'Continue to Lobby'}
            </span>
          </button>
        </div>
      }
    >
      <form onSubmit={handleContinue} className="space-y-3.5">
        {errorMsg && (
          <div className="flex items-start gap-2 p-3 rounded-xl border bg-rose-50 dark:bg-rose-500/10 border-rose-200 dark:border-rose-500/30 text-rose-800 dark:text-rose-200 text-xs font-medium">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{errorMsg}</span>
          </div>
        )}

        {/* Member Lead Selector */}
        <div className="rounded-xl border border-slate-200 dark:border-white/[0.08] bg-slate-50/70 dark:bg-[#0E141E] p-3.5 space-y-2">
          <label
            htmlFor="lobby-join-lead"
            className="text-xs font-bold text-slate-950 dark:text-white flex items-center gap-1.5"
          >
            <UserCheck className="w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0" />
            <span>Select Your Name (Family Lead)</span>
          </label>
          <select
            id="lobby-join-lead"
            value={chosenMemberId}
            onChange={(e) => {
              setChosenMemberId(e.target.value);
              setErrorMsg('');
            }}
            className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-slate-300 dark:border-white/[0.12] bg-white dark:bg-[#0B0F17] text-sm font-medium text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-teal-700/20 focus:border-teal-700"
          >
            <option value="">-- Choose your name --</option>
            {trip.members.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name} ({m.defaultHeadcount} {m.defaultHeadcount === 1 ? 'head' : 'heads'})
              </option>
            ))}
          </select>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
            No sign-in needed. Once you continue, your name is locked for this lobby for payment safety. You can still browse everyone in My View.
          </p>
        </div>

        {/* Optional UPI ID Field (INR trips only) */}
        {showUpiOption && (
          <div className="rounded-xl border border-slate-200 dark:border-white/[0.08] bg-white dark:bg-[#131A26] p-3.5 space-y-2.5">
            <label
              htmlFor="lobby-join-upi"
              className="text-xs font-bold text-slate-950 dark:text-white flex items-center gap-1.5"
            >
              <ShieldCheck className="w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0" />
              <span>
                UPI ID <span className="font-normal text-slate-400">(optional, no sign-in)</span>
              </span>
            </label>

            {selectedMember?.upiId && (
              <p className="text-[11px] text-emerald-700 dark:text-emerald-400 font-medium">
                Already on file: <span className="font-mono">{selectedMember.upiId}</span>
              </p>
            )}

            <input
              id="lobby-join-upi"
              type="text"
              autoComplete="off"
              autoCapitalize="none"
              value={upiInput}
              onChange={(e) => {
                setUpiInput(e.target.value);
                setErrorMsg('');
              }}
              placeholder="e.g. name@okaxis (leave blank to skip)"
              className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-slate-300 dark:border-white/[0.12] bg-slate-50/70 dark:bg-[#0B0F17] text-xs sm:text-sm font-mono text-slate-900 dark:text-white placeholder:font-sans placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-700/20 focus:border-teal-700"
            />

            <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
              Optional — no Google login required. Submissions go to the organizer&apos;s approval list first so nobody can overwrite a locked UPI ID.
            </p>
          </div>
        )}
      </form>
    </BottomSheet>
  );
};
