import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  KeyRound,
  Loader2,
  Lock,
  ShieldCheck,
  UserCheck,
} from 'lucide-react';
import { TripEditRequest, TripState } from '../types/trip';
import {
  getMyEditRequestStatus,
  recordLobbyVisitor,
  submitEditAccessRequest,
  submitOptionalMemberUpi,
} from '../utils/firestoreTrips';
import { formatGoogleAuthError, GoogleSessionSnapshot } from '../utils/googleAuth';
import { isInrCurrency, isValidUpiId, normalizeUpiId } from '../utils/upi';
import { BottomSheet } from './BottomSheet';
import { GoogleSignInButton } from './GoogleSignInButton';

interface LobbyViewerActionsSheetProps {
  open: boolean;
  onClose: () => void;
  trip: TripState;
  googleSession: GoogleSessionSnapshot;
  lockedMemberId: string;
  onConfirmIdentity: (id: string) => void;
  onGoogleSignIn: () => Promise<void>;
}

export const LobbyViewerActionsSheet: React.FC<LobbyViewerActionsSheetProps> = ({
  open,
  onClose,
  trip,
  googleSession,
  lockedMemberId,
  onConfirmIdentity,
  onGoogleSignIn,
}) => {
  const cloud = trip.cloud;
  const showUpiOption = isInrCurrency(trip.currency);

  const [draftMemberId, setDraftMemberId] = useState('');
  const [upiInput, setUpiInput] = useState('');
  const [busy, setBusy] = useState<'auth' | 'edit' | 'upi' | 'lock' | null>(null);
  const [editStatus, setEditStatus] = useState<TripEditRequest['status'] | null>(null);
  const [notice, setNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null,
  );

  const lockedMember =
    lockedMemberId
      ? (trip.members.find((m) => m.id === lockedMemberId) ?? null)
      : null;

  useEffect(() => {
    if (!open) return;
    setDraftMemberId('');
    setNotice(null);
    setUpiInput('');
  }, [open, trip.id]);

  useEffect(() => {
    if (!open || !cloud?.tripId || !googleSession.user?.uid) {
      setEditStatus(null);
      return;
    }
    let active = true;
    getMyEditRequestStatus(cloud.tripId, googleSession.user.uid).then((status) => {
      if (active) setEditStatus(status);
    });
    return () => {
      active = false;
    };
  }, [open, cloud?.tripId, googleSession.user?.uid]);

  if (!cloud) return null;

  const handleLockIdentity = async () => {
    if (lockedMember) return;
    const chosen = trip.members.find((m) => m.id === draftMemberId);
    if (!chosen) {
      setNotice({ type: 'error', text: 'Select your name first to lock it.' });
      return;
    }
    setBusy('lock');
    setNotice(null);
    try {
      await recordLobbyVisitor({
        tripId: cloud.tripId,
        memberId: chosen.id,
        memberName: chosen.name,
        user:
          googleSession.user && googleSession.user.email
            ? {
                displayName: googleSession.user.displayName,
                email: googleSession.user.email,
              }
            : null,
      });
      onConfirmIdentity(chosen.id);
      setNotice({
        type: 'success',
        text: `Locked as ${chosen.name}. You can still view everyone in My View.`,
      });
    } catch (err) {
      setNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Could not save your name.',
      });
    } finally {
      setBusy(null);
    }
  };

  const handleSignIn = async () => {
    setBusy('auth');
    setNotice(null);
    try {
      await onGoogleSignIn();
    } catch (err) {
      setNotice({ type: 'error', text: formatGoogleAuthError(err) });
    } finally {
      setBusy(null);
    }
  };

  const handleRequestEdit = async () => {
    const user = googleSession.user;
    if (!user || !user.email) return;
    setBusy('edit');
    setNotice(null);
    try {
      await submitEditAccessRequest(cloud.tripId, {
        uid: user.uid,
        email: user.email,
        displayName: user.displayName || user.email,
      });
      setEditStatus('pending');
      setNotice({
        type: 'success',
        text: 'Edit access request sent. The trip organizer can approve you from Settings -> Lobby.',
      });
    } catch (err) {
      setNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Could not send request.',
      });
    } finally {
      setBusy(null);
    }
  };

  const handleSubmitUpi = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!lockedMember) return;
    const cleanUpi = normalizeUpiId(upiInput);
    if (!isValidUpiId(cleanUpi)) {
      setNotice({
        type: 'error',
        text: 'Enter a valid UPI ID (for example: name@okaxis or 9876543210@ybl).',
      });
      return;
    }
    setBusy('upi');
    setNotice(null);
    const verifiedUser =
      googleSession.user && googleSession.user.email
        ? {
            uid: googleSession.user.uid,
            email: googleSession.user.email,
            displayName: googleSession.user.displayName || googleSession.user.email,
          }
        : null;
    try {
      await submitOptionalMemberUpi({
        tripId: cloud.tripId,
        memberId: lockedMember.id,
        memberName: lockedMember.name,
        upiId: cleanUpi,
        user: verifiedUser,
      });
      setUpiInput('');
      setNotice({
        type: 'success',
        text: `Submitted optional UPI ID for ${lockedMember.name}. It will appear once the trip organizer approves & locks it.`,
      });
    } catch (err) {
      setNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Could not submit UPI ID.',
      });
    } finally {
      setBusy(null);
    }
  };

  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      title="Trip Lobby Options"
      subtitle={`${trip.tripName} · Code ${cloud.lobbyCode}`}
    >
      <div className="space-y-4">
        {notice && (
          <div
            className={`flex items-start gap-2 p-3 rounded-xl border text-xs font-medium ${
              notice.type === 'success'
                ? 'bg-emerald-50 dark:bg-emerald-500/10 border-emerald-200 dark:border-emerald-500/30 text-emerald-900 dark:text-emerald-200'
                : 'bg-rose-50 dark:bg-rose-500/10 border-rose-200 dark:border-rose-500/30 text-rose-800 dark:text-rose-200'
            }`}
          >
            {notice.type === 'success' ? (
              <Check className="w-4 h-4 shrink-0 mt-0.5" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            )}
            <span>{notice.text}</span>
          </div>
        )}

        {/* Locked Lobby Identity (or one-time pick if skipped on entry) */}
        <div className="rounded-2xl border border-slate-200 dark:border-white/[0.08] bg-slate-50/70 dark:bg-[#0E141E] p-4 space-y-2.5">
          {lockedMember ? (
            <>
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-slate-950 dark:text-white flex items-center gap-1.5">
                  <Lock className="w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0" />
                  <span>Your Lobby Identity</span>
                </span>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-50 dark:bg-emerald-500/15 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-400/25">
                  Locked
                </span>
              </div>
              <div className="rounded-xl bg-white dark:bg-[#131A26] border border-slate-200/80 dark:border-white/[0.08] px-3.5 py-2.5">
                <p className="text-sm font-semibold text-slate-950 dark:text-white truncate">
                  {lockedMember.name}
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums mt-0.5">
                  {lockedMember.defaultHeadcount}{' '}
                  {lockedMember.defaultHeadcount === 1 ? 'head' : 'heads'}
                </p>
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
                Locked for this lobby for payment safety, so it cannot be changed later. You can still view everyone&apos;s balance in <strong>My View</strong>.
              </p>
            </>
          ) : (
            <>
              <label
                htmlFor="lobby-lead-select"
                className="text-xs font-bold text-slate-950 dark:text-white flex items-center gap-1.5"
              >
                <UserCheck className="w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0" />
                <span>Choose Your Name (One-Time)</span>
              </label>
              <select
                id="lobby-lead-select"
                value={draftMemberId}
                onChange={(e) => {
                  setDraftMemberId(e.target.value);
                  setNotice(null);
                }}
                className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-slate-300 dark:border-white/[0.12] bg-white dark:bg-[#0B0F17] text-sm font-medium text-slate-900 dark:text-white"
              >
                <option value="">-- Choose your name --</option>
                {trip.members.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name} ({m.defaultHeadcount} {m.defaultHeadcount === 1 ? 'head' : 'heads'})
                  </option>
                ))}
              </select>
              <button
                type="button"
                disabled={busy === 'lock' || !draftMemberId}
                onClick={handleLockIdentity}
                className="w-full min-h-[40px] px-4 rounded-xl bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 disabled:opacity-45 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5"
              >
                {busy === 'lock' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Lock className="w-3.5 h-3.5" />
                )}
                <span>Confirm &amp; Lock My Name</span>
              </button>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
                Once confirmed, your name is locked for payment safety and cannot be changed later.
              </p>
            </>
          )}
        </div>

        {/* Optional UPI Submission (INR trips only — locked strictly to your identity!) */}
        {showUpiOption && lockedMember && (
          <form
            onSubmit={handleSubmitUpi}
            className="rounded-2xl border border-slate-200 dark:border-white/[0.08] bg-white dark:bg-[#131A26] p-3.5 sm:p-4 space-y-2.5"
          >
            <div>
              <p className="text-xs font-bold text-slate-950 dark:text-white flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0" />
                <span>Submit Optional UPI ID ({lockedMember.name})</span>
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 leading-snug">
                No sign-in needed. The organizer approves &amp; locks it so nobody can overwrite an approved UPI ID.
              </p>
            </div>
            {lockedMember.upiId && (
              <p className="text-[11px] text-emerald-700 dark:text-emerald-400 font-medium">
                Current UPI on file: <span className="font-mono">{lockedMember.upiId}</span>
              </p>
            )}
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                autoComplete="off"
                autoCapitalize="none"
                value={upiInput}
                onChange={(e) => setUpiInput(e.target.value)}
                placeholder="Optional e.g. name@okaxis"
                className="flex-1 min-h-[40px] px-3 py-2 rounded-xl border border-slate-300 dark:border-white/[0.12] bg-white dark:bg-[#0B0F17] text-xs font-mono text-slate-900 dark:text-white placeholder:text-slate-400"
              />
              <button
                type="submit"
                disabled={busy === 'upi' || !upiInput.trim()}
                className="min-h-[40px] px-4 rounded-xl bg-teal-700 hover:bg-teal-800 disabled:opacity-45 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
              >
                {busy === 'upi' && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>Submit</span>
              </button>
            </div>
          </form>
        )}

        {/* Request Co-Editor Access (requires Google Sign-In) */}
        <div className="rounded-2xl border border-slate-200 dark:border-white/[0.08] bg-white dark:bg-[#131A26] p-3.5 sm:p-4 space-y-2.5">
          <p className="text-xs font-bold text-slate-950 dark:text-white flex items-center gap-1.5">
            <KeyRound className="w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0" />
            <span>Co-Editor Access</span>
          </p>
          {!googleSession.user ? (
            <div className="space-y-2.5">
              <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
                Viewing and submitting an optional UPI ID need <strong>no sign-in</strong>. Sign in with Google only if you want to request edit access.
              </p>
              <GoogleSignInButton
                onClick={handleSignIn}
                loading={busy === 'auth'}
                className="w-full"
              />
            </div>
          ) : editStatus === 'pending' ? (
            <div className="flex items-center gap-2 text-xs text-amber-800 dark:text-amber-200 font-medium">
              <Loader2 className="w-3.5 h-3.5 shrink-0" />
              <span>Request pending approval from {cloud.ownerName}.</span>
            </div>
          ) : editStatus === 'approved' ? (
            <div className="flex items-center gap-2 text-xs text-emerald-700 dark:text-emerald-300 font-medium">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>Approved! Your edit access updates automatically in real time.</span>
            </div>
          ) : (
            <>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
                Signed in as <strong>{googleSession.user.email}</strong>. Need to add or edit bills? Ask the owner for Co-Editor permission.
              </p>
              <button
                type="button"
                disabled={busy === 'edit'}
                onClick={handleRequestEdit}
                className="w-full min-h-[40px] px-4 rounded-xl border border-slate-300 dark:border-white/[0.12] bg-slate-50 dark:bg-[#192231] hover:bg-slate-100 dark:hover:bg-[#222D40] text-slate-800 dark:text-slate-100 text-xs font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-50"
              >
                {busy === 'edit' && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>Request Edit Access</span>
              </button>
            </>
          )}
        </div>
      </div>
    </BottomSheet>
  );
};
