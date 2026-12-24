import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  KeyRound,
  Loader2,
  RefreshCw,
  Share2,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
  UserCheck,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import {
  TripEditorProfile,
  TripEditRequest,
  TripInviteRecord,
  TripLobbyVisitor,
  TripState,
  TripUpiRequest,
} from '../types/trip';
import {
  approveEditAccessRequest,
  approveUpiRequest,
  buildLobbyShareUrl,
  cancelCoEditorInvite,
  inviteCoEditorByEmail,
  rejectEditAccessRequest,
  rejectUpiRequest,
  removeCoEditor,
  rotateCloudLobbyCode,
  subscribeOwnerLobbyAdmin,
  toggleCloudLobbyEnabled,
} from '../utils/firestoreTrips';
import { getMemberHostOrEditorMatch } from '../utils/memberMatch';
import { isInrCurrency } from '../utils/upi';

interface LobbyAdminPanelProps {
  trip: TripState;
  currentUserId: string;
  onTripMembersUpdated?: (nextMembers: TripState['members']) => void;
  onOpenVisitors?: () => void;
  extraMoreOptions?: React.ReactNode;
  onNotify: (notice: { type: 'success' | 'error'; text: string }) => void;
}

export const LobbyAdminPanel: React.FC<LobbyAdminPanelProps> = ({
  trip,
  currentUserId,
  onTripMembersUpdated,
  onOpenVisitors,
  extraMoreOptions,
  onNotify,
}) => {
  const cloud = trip.cloud;
  const isOwner = Boolean(cloud && cloud.ownerId === currentUserId);
  const showUpiSection = isInrCurrency(trip.currency);

  const [editors, setEditors] = useState<TripEditorProfile[]>([]);
  const [invites, setInvites] = useState<TripInviteRecord[]>([]);
  const [editRequests, setEditRequests] = useState<TripEditRequest[]>([]);
  const [upiRequests, setUpiRequests] = useState<TripUpiRequest[]>([]);
  const [lobbyVisitors, setLobbyVisitors] = useState<TripLobbyVisitor[]>([]);

  const [showMoreOptions, setShowMoreOptions] = useState(false);
  const [inviteEmail, setInviteEmail] = useState('');
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);

  useEffect(() => {
    if (!cloud?.tripId || !isOwner) return;
    return subscribeOwnerLobbyAdmin(cloud.tripId, {
      onEditors: setEditors,
      onInvites: setInvites,
      onEditRequests: setEditRequests,
      onUpiRequests: setUpiRequests,
      onLobbyVisitors: setLobbyVisitors,
    });
  }, [cloud?.tripId, isOwner]);

  if (!cloud) return null;

  const lobbyUrl = buildLobbyShareUrl(cloud.lobbyCode);
  const visitorIds = new Set(lobbyVisitors.map((v) => v.memberId));
  const enteredCount = trip.members.filter(
    (m) =>
      visitorIds.has(m.id) ||
      Boolean(getMemberHostOrEditorMatch(m, cloud, editors)),
  ).length;
  const pendingCount = editRequests.length + (showUpiSection ? upiRequests.length : 0);

  const handleCopyCode = async () => {
    try {
      await navigator.clipboard.writeText(cloud.lobbyCode);
      setCopiedCode(true);
      window.setTimeout(() => setCopiedCode(false), 1800);
    } catch {
      onNotify({ type: 'error', text: 'Could not copy lobby code.' });
    }
  };

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(lobbyUrl);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 1800);
    } catch {
      onNotify({ type: 'error', text: 'Could not copy lobby link.' });
    }
  };

  const handleShareLobby = async () => {
    const text = `View "${trip.tripName}" live on TripLedger (read-only, no sign-in needed):\nCode: ${cloud.lobbyCode}\n${lobbyUrl}`;
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({ title: `${trip.tripName} — Live Lobby`, text });
        return;
      } catch {
        // Fallback to copy
      }
    }
    try {
      await navigator.clipboard.writeText(text);
      onNotify({ type: 'success', text: 'Lobby invite copied to clipboard.' });
    } catch {
      onNotify({ type: 'error', text: 'Could not share lobby invite.' });
    }
  };

  const handleToggleLobby = async () => {
    setBusyKey('toggle');
    try {
      await toggleCloudLobbyEnabled(
        cloud.tripId,
        cloud.lobbyCode,
        cloud.ownerId,
        !cloud.lobbyEnabled,
      );
      onNotify({
        type: 'success',
        text: !cloud.lobbyEnabled
          ? 'Live Lobby turned ON — members with the link can view read-only.'
          : 'Live Lobby paused — shared links cannot view until turned back ON.',
      });
    } catch (err) {
      onNotify({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to update Lobby status.',
      });
    } finally {
      setBusyKey(null);
    }
  };

  const handleRotateCode = async () => {
    setBusyKey('rotate');
    try {
      const nextCode = await rotateCloudLobbyCode(
        cloud.tripId,
        cloud.lobbyCode,
        cloud.ownerId,
        cloud.lobbyEnabled,
      );
      onNotify({
        type: 'success',
        text: `Rotated Lobby code to ${nextCode}. Old links will no longer work.`,
      });
    } catch (err) {
      onNotify({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to rotate Lobby code.',
      });
    } finally {
      setBusyKey(null);
    }
  };

  const handleInviteEditor = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanEmail = inviteEmail.trim().toLowerCase();
    if (!cleanEmail) return;
    setBusyKey('invite');
    try {
      await inviteCoEditorByEmail({
        tripId: cloud.tripId,
        tripName: trip.tripName,
        ownerId: cloud.ownerId,
        ownerName: cloud.ownerName,
        lobbyCode: cloud.lobbyCode,
        email: cleanEmail,
      });
      setInviteEmail('');
      onNotify({
        type: 'success',
        text: `Invited ${cleanEmail} as Co-Editor. They will see the invite after signing in with Google.`,
      });
    } catch (err) {
      onNotify({
        type: 'error',
        text: err instanceof Error ? err.message : 'Could not send invite.',
      });
    } finally {
      setBusyKey(null);
    }
  };

  return (
    <div className="space-y-3">
      {/* Compact Live Trip Lobby Code & Share Card */}
      <div className="rounded-xl sm:rounded-2xl border border-teal-200/80 dark:border-teal-400/25 bg-teal-50/55 dark:bg-teal-500/[0.08] p-3 sm:p-4 space-y-2.5 sm:space-y-3">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="text-[11px] sm:text-xs font-semibold text-teal-900 dark:text-teal-200 flex items-center gap-1.5">
              <KeyRound className="w-3.5 h-3.5 shrink-0" />
              <span>Live Trip Lobby Code</span>
            </p>
            <p className="font-mono text-xl sm:text-2xl font-bold tracking-wider text-slate-950 dark:text-white mt-0.5 select-all leading-tight">
              {cloud.lobbyCode}
            </p>
          </div>

          <span
            className={`px-2 sm:px-2.5 py-0.5 sm:py-1 rounded-full text-[10px] sm:text-[11px] font-semibold border shrink-0 ${
              cloud.lobbyEnabled
                ? 'bg-emerald-50 dark:bg-emerald-500/15 text-emerald-800 dark:text-emerald-300 border-emerald-200 dark:border-emerald-400/25'
                : 'bg-slate-100 dark:bg-white/[0.06] text-slate-600 dark:text-slate-300 border-slate-200 dark:border-white/[0.12]'
            }`}
          >
            {cloud.lobbyEnabled ? 'Live' : 'Paused'}
          </span>
        </div>

        <div className="grid grid-cols-3 gap-1.5 sm:gap-2">
          <button
            type="button"
            onClick={handleCopyCode}
            className="min-h-[36px] sm:min-h-[40px] px-2 sm:px-2.5 rounded-lg sm:rounded-xl border border-slate-300 dark:border-white/[0.12] bg-white dark:bg-[#192231] hover:bg-slate-50 dark:hover:bg-[#222D40] text-slate-800 dark:text-slate-100 text-[11px] sm:text-xs font-semibold inline-flex items-center justify-center gap-1 sm:gap-1.5 whitespace-nowrap"
          >
            {copiedCode ? (
              <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
            ) : (
              <Copy className="w-3.5 h-3.5 shrink-0" />
            )}
            <span>{copiedCode ? 'Copied' : 'Code'}</span>
          </button>

          <button
            type="button"
            onClick={handleCopyLink}
            className="min-h-[36px] sm:min-h-[40px] px-2 sm:px-2.5 rounded-lg sm:rounded-xl border border-slate-300 dark:border-white/[0.12] bg-white dark:bg-[#192231] hover:bg-slate-50 dark:hover:bg-[#222D40] text-slate-800 dark:text-slate-100 text-[11px] sm:text-xs font-semibold inline-flex items-center justify-center gap-1 sm:gap-1.5 whitespace-nowrap"
          >
            {copiedLink ? (
              <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
            ) : (
              <Copy className="w-3.5 h-3.5 shrink-0" />
            )}
            <span>{copiedLink ? 'Copied' : 'Link'}</span>
          </button>

          <button
            type="button"
            onClick={handleShareLobby}
            className="min-h-[36px] sm:min-h-[40px] px-2 sm:px-2.5 rounded-lg sm:rounded-xl bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 text-white text-[11px] sm:text-xs font-semibold inline-flex items-center justify-center gap-1 sm:gap-1.5 whitespace-nowrap"
          >
            <Share2 className="w-3.5 h-3.5 shrink-0" />
            <span>Share</span>
          </button>
        </div>

        {/* Owner Quick Actions: View Visitors (new page) + More options */}
        {isOwner && (
          <div className="grid grid-cols-2 gap-1.5 sm:gap-2 pt-2 border-t border-teal-200/60 dark:border-teal-400/15">
            {onOpenVisitors && (
              <button
                type="button"
                onClick={onOpenVisitors}
                className="min-h-[36px] sm:min-h-[38px] px-2.5 sm:px-3 rounded-lg sm:rounded-xl border border-slate-300 dark:border-white/[0.12] bg-white dark:bg-[#192231] hover:bg-slate-50 dark:hover:bg-[#222D40] text-[11px] sm:text-xs font-semibold text-slate-800 dark:text-slate-100 inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
              >
                <UserCheck className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400 shrink-0" />
                <span>
                  Visitors ({enteredCount}/{trip.members.length})
                </span>
                {showUpiSection && upiRequests.length > 0 && (
                  <span className="ml-0.5 px-1.5 py-0.2 rounded-full bg-amber-500 text-white text-[10px] font-bold leading-tight">
                    {upiRequests.length}
                  </span>
                )}
              </button>
            )}

            <button
              type="button"
              onClick={() => setShowMoreOptions((prev) => !prev)}
              aria-expanded={showMoreOptions}
              className={`min-h-[36px] sm:min-h-[38px] px-2.5 sm:px-3 rounded-lg sm:rounded-xl border text-[11px] sm:text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors ${
                showMoreOptions
                  ? 'border-teal-300 dark:border-teal-500/40 bg-teal-100/70 dark:bg-teal-500/15 text-teal-900 dark:text-teal-200'
                  : 'border-slate-300 dark:border-white/[0.12] bg-white dark:bg-[#192231] hover:bg-slate-50 dark:hover:bg-[#222D40] text-slate-800 dark:text-slate-100'
              } ${onOpenVisitors ? '' : 'col-span-2'}`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" />
              <span>More options</span>
              {pendingCount > 0 && !showMoreOptions && (
                <span className="w-2 h-2 rounded-full bg-amber-500 shrink-0" />
              )}
              {showMoreOptions ? (
                <ChevronUp className="w-3.5 h-3.5 shrink-0" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5 shrink-0" />
              )}
            </button>
          </div>
        )}
      </div>

      {/* Collapsible More Options (owner-only) */}
      {isOwner && showMoreOptions && (
        <div className="space-y-3 pt-1 animate-pop-in">
          {/* Lobby Controls */}
          <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-1.5 sm:gap-2">
            <button
              type="button"
              disabled={busyKey === 'toggle'}
              onClick={handleToggleLobby}
              className="min-h-[36px] sm:min-h-[38px] px-2.5 sm:px-3 rounded-lg sm:rounded-xl border border-slate-300 dark:border-white/[0.12] bg-white dark:bg-[#192231] hover:bg-slate-50 dark:hover:bg-[#222D40] text-[11px] sm:text-xs font-semibold text-slate-800 dark:text-slate-100 inline-flex items-center justify-center gap-1.5 disabled:opacity-50 whitespace-nowrap"
            >
              {busyKey === 'toggle' && (
                <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
              )}
              <span>{cloud.lobbyEnabled ? 'Pause Lobby' : 'Turn Lobby ON'}</span>
            </button>
            <button
              type="button"
              disabled={busyKey === 'rotate'}
              onClick={handleRotateCode}
              className="min-h-[36px] sm:min-h-[38px] px-2.5 sm:px-3 rounded-lg sm:rounded-xl border border-slate-300 dark:border-white/[0.12] bg-white dark:bg-[#192231] hover:bg-slate-50 dark:hover:bg-[#222D40] text-[11px] sm:text-xs font-semibold text-slate-800 dark:text-slate-100 inline-flex items-center justify-center gap-1.5 disabled:opacity-50 whitespace-nowrap"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 shrink-0 ${
                  busyKey === 'rotate' ? 'animate-spin' : ''
                }`}
              />
              <span>Rotate Code</span>
            </button>
          </div>

          {extraMoreOptions}

          {/* Pending Co-Editor Requests */}
          {editRequests.length > 0 && (
            <div className="rounded-xl sm:rounded-2xl border border-amber-200 dark:border-amber-500/30 bg-amber-50/60 dark:bg-amber-500/10 p-3 sm:p-4 space-y-2">
              <p className="text-xs font-bold text-amber-950 dark:text-amber-100 flex items-center gap-1.5">
                <AlertCircle className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-amber-700 dark:text-amber-400 shrink-0" />
                <span>Pending Co-Editor Requests ({editRequests.length})</span>
              </p>
              <div className="space-y-1.5 sm:space-y-2">
                {editRequests.map((req) => (
                  <div
                    key={req.uid}
                    className="rounded-lg sm:rounded-xl bg-white dark:bg-[#131A26] border border-amber-200/80 dark:border-white/[0.08] p-2.5 sm:p-3 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-slate-950 dark:text-white truncate">
                        {req.displayName}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                        {req.email}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        disabled={busyKey === `er-${req.uid}`}
                        onClick={async () => {
                          setBusyKey(`er-${req.uid}`);
                          try {
                            await approveEditAccessRequest(
                              cloud.tripId,
                              cloud.ownerId,
                              req,
                            );
                            onNotify({
                              type: 'success',
                              text: `Approved ${req.displayName} as Co-Editor.`,
                            });
                          } catch (err) {
                            onNotify({
                              type: 'error',
                              text:
                                err instanceof Error
                                  ? err.message
                                  : 'Approve failed.',
                            });
                          } finally {
                            setBusyKey(null);
                          }
                        }}
                        className="min-h-[34px] px-2.5 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-[11px] font-semibold"
                      >
                        Approve
                      </button>
                      <button
                        type="button"
                        disabled={busyKey === `er-${req.uid}`}
                        onClick={async () => {
                          setBusyKey(`er-${req.uid}`);
                          try {
                            await rejectEditAccessRequest(cloud.tripId, req.uid);
                          } catch (err) {
                            onNotify({
                              type: 'error',
                              text:
                                err instanceof Error
                                  ? err.message
                                  : 'Reject failed.',
                            });
                          } finally {
                            setBusyKey(null);
                          }
                        }}
                        className="min-h-[34px] w-[34px] rounded-lg border border-slate-200 dark:border-white/[0.12] flex items-center justify-center text-slate-500 hover:text-rose-600"
                        aria-label="Reject edit request"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Pending Optional UPI Submissions */}
          {showUpiSection && upiRequests.length > 0 && (
            <div className="rounded-xl sm:rounded-2xl border border-emerald-200 dark:border-emerald-500/30 bg-emerald-50/60 dark:bg-emerald-500/10 p-3 sm:p-4 space-y-2">
              <p className="text-xs font-bold text-emerald-950 dark:text-emerald-100 flex items-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
                <span>Optional UPI ID Submissions ({upiRequests.length})</span>
              </p>
              <div className="space-y-1.5 sm:space-y-2">
                {upiRequests.map((req) => (
                  <div
                    key={req.memberId}
                    className="rounded-lg sm:rounded-xl bg-white dark:bg-[#131A26] border border-emerald-200/80 dark:border-white/[0.08] p-2.5 sm:p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-slate-950 dark:text-white truncate">
                        {req.memberName} ·{' '}
                        <span className="font-mono text-teal-700 dark:text-teal-400">
                          {req.upiId}
                        </span>
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                        Submitted by {req.submittedByName} ({req.submittedByEmail})
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        disabled={busyKey === `upi-${req.memberId}`}
                        onClick={async () => {
                          setBusyKey(`upi-${req.memberId}`);
                          try {
                            const updatedMembers = await approveUpiRequest(
                              cloud.tripId,
                              trip.members,
                              req,
                            );
                            onTripMembersUpdated?.(updatedMembers);
                            onNotify({
                              type: 'success',
                              text: `Approved & locked UPI ID for ${req.memberName}.`,
                            });
                          } catch (err) {
                            onNotify({
                              type: 'error',
                              text:
                                err instanceof Error
                                  ? err.message
                                  : 'Approve failed.',
                            });
                          } finally {
                            setBusyKey(null);
                          }
                        }}
                        className="min-h-[34px] px-2.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-[11px] font-semibold"
                      >
                        Approve &amp; Lock
                      </button>
                      <button
                        type="button"
                        disabled={busyKey === `upi-${req.memberId}`}
                        onClick={async () => {
                          setBusyKey(`upi-${req.memberId}`);
                          try {
                            await rejectUpiRequest(cloud.tripId, req.memberId);
                          } catch (err) {
                            onNotify({
                              type: 'error',
                              text:
                                err instanceof Error
                                  ? err.message
                                  : 'Reject failed.',
                            });
                          } finally {
                            setBusyKey(null);
                          }
                        }}
                        className="min-h-[34px] w-[34px] rounded-lg border border-slate-200 dark:border-white/[0.12] flex items-center justify-center text-slate-500 hover:text-rose-600"
                        aria-label="Reject UPI submission"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Co-Editors Manager */}
          <div className="rounded-xl sm:rounded-2xl border border-slate-200 dark:border-white/[0.08] bg-slate-50/70 dark:bg-[#0E141E] p-3 sm:p-4 space-y-2.5 sm:space-y-3">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-bold text-slate-950 dark:text-white flex items-center gap-1.5">
                <Users className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-teal-700 dark:text-teal-400" />
                <span>Co-Editors</span>
              </p>
              <span className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                {editors.length} active · {invites.length} invited
              </span>
            </div>

            <form
              onSubmit={handleInviteEditor}
              className="flex flex-col sm:flex-row gap-2"
            >
              <input
                type="email"
                value={inviteEmail}
                onChange={(e) => setInviteEmail(e.target.value)}
                placeholder="Invite co-editor by Gmail..."
                className="flex-1 min-h-[38px] sm:min-h-[42px] px-3 py-1.5 sm:py-2 rounded-lg sm:rounded-xl border border-slate-300 dark:border-white/[0.12] bg-white dark:bg-[#0B0F17] text-xs text-slate-900 dark:text-white placeholder:text-slate-400"
              />
              <button
                type="submit"
                disabled={busyKey === 'invite' || !inviteEmail.trim()}
                className="min-h-[38px] sm:min-h-[42px] px-3.5 sm:px-4 rounded-lg sm:rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-[#1E293B] dark:hover:bg-[#28354A] disabled:opacity-45 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
              >
                <UserPlus className="w-3.5 h-3.5" />
                <span>Add Co-Editor</span>
              </button>
            </form>

            {editors.length > 0 && (
              <ul className="space-y-1.5">
                {editors.map((ed) => (
                  <li
                    key={ed.uid}
                    className="rounded-xl bg-white dark:bg-[#131A26] border border-slate-200/80 dark:border-white/[0.06] px-3 py-2 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-slate-950 dark:text-white truncate">
                        {ed.displayName}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                        {ed.email}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={busyKey === `rm-${ed.uid}`}
                      onClick={async () => {
                        setBusyKey(`rm-${ed.uid}`);
                        try {
                          await removeCoEditor(cloud.tripId, ed.uid);
                          onNotify({
                            type: 'success',
                            text: `Removed ${ed.displayName} from Co-Editors.`,
                          });
                        } catch (err) {
                          onNotify({
                            type: 'error',
                            text:
                              err instanceof Error
                                ? err.message
                                : 'Remove failed.',
                          });
                        } finally {
                          setBusyKey(null);
                        }
                      }}
                      className="min-h-[34px] min-w-[34px] rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-500/15 flex items-center justify-center"
                      aria-label={`Remove ${ed.displayName}`}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </li>
                ))}
              </ul>
            )}

            {invites.length > 0 && (
              <ul className="space-y-1.5">
                {invites.map((inv) => (
                  <li
                    key={inv.email}
                    className="rounded-xl bg-white/70 dark:bg-[#131A26]/70 border border-dashed border-slate-300 dark:border-white/[0.10] px-3 py-2 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-medium text-slate-700 dark:text-slate-200 truncate">
                        {inv.email}
                      </p>
                      <p className="text-[10px] text-slate-500 dark:text-slate-400">
                        Pending invite — accepts after Google sign-in
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await cancelCoEditorInvite(cloud.tripId, inv.email);
                        } catch (err) {
                          onNotify({
                            type: 'error',
                            text:
                              err instanceof Error
                                ? err.message
                                : 'Cancel failed.',
                          });
                        }
                      }}
                      className="text-[11px] font-semibold text-rose-700 dark:text-rose-400 px-2 py-1"
                    >
                      Cancel
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
