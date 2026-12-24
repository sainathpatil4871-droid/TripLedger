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
import { submitOptionalMemberUpi } from '../utils/firestoreTrips';
import { formatGoogleAuthError, GoogleSessionSnapshot } from '../utils/googleAuth';
import { isInrCurrency, isValidUpiId, normalizeUpiId } from '../utils/upi';
import { BottomSheet } from './BottomSheet';
import { GoogleSignInButton } from './GoogleSignInButton';

interface LobbyIdentitySheetProps {
  open: boolean;
  onClose: () => void;
  trip: TripState;
  initialMemberId?: string;
  googleSession: GoogleSessionSnapshot;
  onGoogleSignIn: () => Promise<void>;
  onConfirm: (memberId: string, submittedUpiMessage?: string) => void;
}

export const LobbyIdentitySheet: React.FC<LobbyIdentitySheetProps> = ({
  open,
  onClose,
  trip,
  initialMemberId = '',
  googleSession,
  onGoogleSignIn,
  onConfirm,
}) => {
  const cloud = trip.cloud;
  const showUpiOption = isInrCurrency(trip.currency);

  const [chosenMemberId, setChosenMemberId] = useState(initialMemberId);
  const [upiInput, setUpiInput] = useState('');
  const [busy, setBusy] = useState<'auth' | 'submit' | null>(null);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    if (!open) return;
    const validInitial = trip.members.some((m) => m.id === initialMemberId)
      ? initialMemberId
      : '';
    setChosenMemberId(validInitial);
    setUpiInput('');
    setErrorMsg('');
    setBusy(null);
  }, [open, initialMemberId, trip.id, trip.members]);

  if (!cloud) return null;

  const selectedMember = trip.members.find((m) => m.id === chosenMemberId) ?? null;
  const cleanUpi = normalizeUpiId(upiInput);
  const wantsUpiSubmit = showUpiOption && Boolean(cleanUpi);
  const needsAuthForUpi = wantsUpiSubmit && !googleSession.user;

  const handleSignIn = async () => {
    setBusy('auth');
    setErrorMsg('');
    try {
      await onGoogleSignIn();
    } catch (err) {
      setErrorMsg(formatGoogleAuthError(err));
    } finally {
      setBusy(null);
    }
  };

  const handleContinue = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!selectedMember) {
      setErrorMsg('Please select your name from the list to continue.');
      return;
    }

    if (wantsUpiSubmit) {
      if (!isValidUpiId(cleanUpi)) {
        setErrorMsg('Enter a valid UPI ID (example: name@okaxis) or leave it blank.');
        return;
      }
      if (!googleSession.user || !googleSession.user.email) {
        setErrorMsg(
          'Sign in with Google below to submit your UPI ID for approval, or clear the field to continue read-only.',
        );
        return;
      }

      setBusy('submit');
      setErrorMsg('');
      try {
        await submitOptionalMemberUpi({
          tripId: cloud.tripId,
          memberId: selectedMember.id,
          memberName: selectedMember.name,
          upiId: cleanUpi,
          user: {
            uid: googleSession.user.uid,
            email: googleSession.user.email,
            displayName: googleSession.user.displayName || googleSession.user.email,
          },
        });
        onConfirm(
          selectedMember.id,
          `Joined as ${selectedMember.name}. Optional UPI ID sent for organizer approval.`,
        );
      } catch (err) {
        setErrorMsg(
          err instanceof Error ? err.message : 'Could not submit UPI ID right now.',
        );
      } finally {
        setBusy(null);
      }
      return;
    }

    onConfirm(selectedMember.id);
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
            disabled={Boolean(busy)}
            onClick={onClose}
            className="min-h-[44px] px-4 rounded-xl border border-slate-300 dark:border-white/[0.12] bg-white dark:bg-[#192231] text-xs sm:text-sm font-semibold text-slate-700 dark:text-slate-200 whitespace-nowrap"
          >
            Skip
          </button>
          <button
            type="button"
            disabled={Boolean(busy) || !selectedMember}
            onClick={() => handleContinue()}
            className="flex-1 min-h-[44px] px-4 rounded-xl bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 disabled:opacity-45 text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors"
          >
            {busy === 'submit' ? (
              <Loader2 className="w-4 h-4 animate-spin shrink-0" />
            ) : wantsUpiSubmit && !needsAuthForUpi ? (
              <Check className="w-4 h-4 shrink-0" />
            ) : (
              <ArrowRight className="w-4 h-4 shrink-0" />
            )}
            <span>
              {busy === 'submit'
                ? 'Submitting...'
                : wantsUpiSubmit && !needsAuthForUpi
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
            Choosing from the organizer&apos;s pre-set list avoids duplicate names and links straight to your balance.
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
                UPI ID <span className="font-normal text-slate-400">(optional)</span>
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
              Optional — share only if you want one-tap UPI settlement links. The organizer approves and locks it before it appears.
            </p>

            {needsAuthForUpi && (
              <div className="pt-2 border-t border-slate-100 dark:border-white/[0.07] space-y-2">
                <p className="text-[11px] text-amber-800 dark:text-amber-200 leading-snug">
                  Quick Google sign-in is required to submit a UPI ID (prevents spoofing). Leave the UPI field blank to enter with no sign-in.
                </p>
                <GoogleSignInButton
                  onClick={handleSignIn}
                  loading={busy === 'auth'}
                  className="w-full"
                />
              </div>
            )}
          </div>
        )}
      </form>
    </BottomSheet>
  );
};
