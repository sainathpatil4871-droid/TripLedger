import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Check,
  Clock,
  Pencil,
  Plus,
  ShieldCheck,
  UserCheck,
  X,
} from 'lucide-react';
import {
  MemberSlot,
  TripEditorProfile,
  TripLobbyVisitor,
  TripState,
  TripUpiRequest,
} from '../types/trip';
import {
  approveUpiRequest,
  rejectUpiRequest,
  subscribeOwnerLobbyAdmin,
} from '../utils/firestoreTrips';
import { getMemberHostOrEditorMatch } from '../utils/memberMatch';
import { isInrCurrency } from '../utils/upi';

interface LobbyVisitorsViewProps {
  trip: TripState;
  currentUserId: string;
  onBack: () => void;
  onTripMembersUpdated?: (nextMembers: TripState['members']) => void;
  onSaveMemberUpi: (
    member: MemberSlot,
    rawUpi: string,
  ) => { ok: boolean; message: string };
}

function formatVisitorTimestamp(iso?: string): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const now = new Date();
  const sameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();
  if (sameDay) {
    return date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  }
  return date.toLocaleDateString([], { month: 'short', day: 'numeric' });
}

export const LobbyVisitorsView: React.FC<LobbyVisitorsViewProps> = ({
  trip,
  currentUserId,
  onBack,
  onTripMembersUpdated,
  onSaveMemberUpi,
}) => {
  const cloud = trip.cloud;
  const isOwner = Boolean(cloud && cloud.ownerId === currentUserId);
  const showUpiSection = isInrCurrency(trip.currency);

  const [editors, setEditors] = useState<TripEditorProfile[]>([]);
  const [lobbyVisitors, setLobbyVisitors] = useState<TripLobbyVisitor[]>([]);
  const [upiRequests, setUpiRequests] = useState<TripUpiRequest[]>([]);
  const [editingUpiMemberId, setEditingUpiMemberId] = useState<string | null>(null);
  const [editingUpiValue, setEditingUpiValue] = useState('');
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [notice, setNotice] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, []);

  useEffect(() => {
    if (!cloud?.tripId || !isOwner) return;
    return subscribeOwnerLobbyAdmin(cloud.tripId, {
      onEditors: setEditors,
      onUpiRequests: setUpiRequests,
      onLobbyVisitors: setLobbyVisitors,
    });
  }, [cloud?.tripId, isOwner]);

  if (!cloud || !isOwner) return null;

  const visitorMap = new Map(lobbyVisitors.map((v) => [v.memberId, v]));
  const pendingUpiMap = new Map(upiRequests.map((r) => [r.memberId, r]));
  const enteredCount = trip.members.filter(
    (m) =>
      visitorMap.has(m.id) ||
      Boolean(getMemberHostOrEditorMatch(m, cloud, editors)),
  ).length;
  const notJoinedCount = Math.max(0, trip.members.length - enteredCount);
  const upiAddedCount = trip.members.filter((m) => Boolean(m.upiId)).length;

  return (
    <div className="space-y-4 sm:space-y-5">
      {/* Page Header */}
      <div className="bg-white dark:bg-[#131A26] rounded-2xl border border-slate-200/90 dark:border-white/[0.08] p-3.5 sm:p-5 space-y-3 sm:space-y-4">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-teal-700 dark:text-teal-400 hover:text-teal-800 dark:hover:text-teal-300"
        >
          <ArrowLeft className="w-4 h-4 shrink-0" />
          <span>Back to Settings</span>
        </button>

        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-2.5 sm:gap-3 min-w-0">
            <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-teal-50 dark:bg-teal-500/15 border border-teal-200/70 dark:border-teal-400/20 text-teal-700 dark:text-teal-300 flex items-center justify-center shrink-0">
              <UserCheck className="w-4 h-4 sm:w-5 sm:h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="font-display text-base sm:text-xl font-bold text-slate-950 dark:text-white leading-tight">
                Lobby Visitors
              </h2>
              <p className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 mt-0.5 leading-snug">
                {trip.tripName} · Code{' '}
                <span className="font-mono font-semibold text-slate-700 dark:text-slate-200">
                  {cloud.lobbyCode}
                </span>
              </p>
            </div>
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

        {/* Summary Strip */}
        <div
          className={`grid gap-2 ${
            showUpiSection ? 'grid-cols-3 sm:grid-cols-4' : 'grid-cols-2'
          }`}
        >
          <div className="rounded-xl bg-emerald-50/70 dark:bg-emerald-500/10 border border-emerald-200/70 dark:border-emerald-400/20 px-3 py-2">
            <p className="text-[10px] font-medium text-emerald-800 dark:text-emerald-300">
              Entered
            </p>
            <p className="font-display text-lg font-bold tabular-nums text-emerald-950 dark:text-emerald-100 leading-tight mt-0.5">
              {enteredCount}
            </p>
          </div>
          <div className="rounded-xl bg-slate-50 dark:bg-[#0E141E] border border-slate-200/80 dark:border-white/[0.08] px-3 py-2">
            <p className="text-[10px] font-medium text-slate-500 dark:text-slate-400">
              Not joined
            </p>
            <p className="font-display text-lg font-bold tabular-nums text-slate-900 dark:text-white leading-tight mt-0.5">
              {notJoinedCount}
            </p>
          </div>
          {showUpiSection && (
            <>
              <div className="rounded-xl bg-teal-50/70 dark:bg-teal-500/10 border border-teal-200/70 dark:border-teal-400/20 px-3 py-2">
                <p className="text-[10px] font-medium text-teal-800 dark:text-teal-300">
                  UPI added
                </p>
                <p className="font-display text-lg font-bold tabular-nums text-teal-950 dark:text-teal-100 leading-tight mt-0.5">
                  {upiAddedCount}
                </p>
              </div>
              <div className="hidden sm:block rounded-xl bg-amber-50/70 dark:bg-amber-500/10 border border-amber-200/70 dark:border-amber-400/20 px-3 py-2">
                <p className="text-[10px] font-medium text-amber-800 dark:text-amber-300">
                  Pending UPI
                </p>
                <p className="font-display text-lg font-bold tabular-nums text-amber-950 dark:text-amber-100 leading-tight mt-0.5">
                  {upiRequests.length}
                </p>
              </div>
            </>
          )}
        </div>
      </div>

      {notice && (
        <div
          className={`flex items-start gap-2.5 p-3 rounded-xl border text-xs font-medium animate-pop-in ${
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

      {/* Pending Optional UPI ID Submissions */}
      {showUpiSection && upiRequests.length > 0 && (
        <section className="rounded-2xl border border-amber-200 dark:border-amber-500/30 bg-amber-50/60 dark:bg-amber-500/10 p-3.5 sm:p-5 space-y-2.5">
          <p className="text-xs sm:text-sm font-bold text-amber-950 dark:text-amber-100 flex items-center gap-1.5">
            <ShieldCheck className="w-4 h-4 text-amber-700 dark:text-amber-400 shrink-0" />
            <span>Pending UPI Submissions ({upiRequests.length})</span>
          </p>
          <p className="text-[11px] text-amber-900/80 dark:text-amber-200/80 leading-snug">
            Approve to lock a member&apos;s UPI ID for Pay &amp; QR buttons, or reject to discard it.
          </p>
          <div className="space-y-2">
            {upiRequests.map((req) => (
              <div
                key={req.memberId}
                className="rounded-xl bg-white dark:bg-[#131A26] border border-amber-200/80 dark:border-white/[0.08] p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
              >
                <div className="min-w-0">
                  <p className="text-xs sm:text-sm font-semibold text-slate-950 dark:text-white truncate">
                    {req.memberName} ·{' '}
                    <span className="font-mono text-teal-700 dark:text-teal-400">
                      {req.upiId}
                    </span>
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                    Submitted by {req.submittedByName}
                    {req.submittedByEmail && req.submittedByEmail !== 'guest@lobby'
                      ? ` (${req.submittedByEmail})`
                      : ' (guest, no sign-in)'}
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
                        setNotice({
                          type: 'success',
                          text: `Approved & locked UPI ID for ${req.memberName}.`,
                        });
                      } catch (err) {
                        setNotice({
                          type: 'error',
                          text: err instanceof Error ? err.message : 'Approve failed.',
                        });
                      } finally {
                        setBusyKey(null);
                      }
                    }}
                    className="min-h-[36px] px-3 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-[11px] sm:text-xs font-semibold disabled:opacity-50"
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
                        setNotice({
                          type: 'success',
                          text: `Rejected UPI request for ${req.memberName}.`,
                        });
                      } catch (err) {
                        setNotice({
                          type: 'error',
                          text: err instanceof Error ? err.message : 'Reject failed.',
                        });
                      } finally {
                        setBusyKey(null);
                      }
                    }}
                    className="min-h-[36px] w-[36px] rounded-lg border border-slate-200 dark:border-white/[0.12] flex items-center justify-center text-slate-500 hover:text-rose-600 disabled:opacity-50"
                    aria-label="Reject UPI submission"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Full Member / Visitor Directory */}
      <section className="bg-white dark:bg-[#131A26] rounded-2xl border border-slate-200/90 dark:border-white/[0.08] p-3.5 sm:p-5 space-y-3">
        <div>
          <h3 className="text-xs sm:text-sm font-bold text-slate-950 dark:text-white">
            All Family Leads ({trip.members.length})
          </h3>
          <p className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 mt-0.5 leading-snug">
            {showUpiSection
              ? 'Shows who entered the Lobby and lets you add, edit, or clear any optional UPI ID.'
              : 'Shows who selected their name when entering the Live Trip Lobby.'}
          </p>
        </div>

        <ul className="space-y-2">
          {trip.members.map((member) => {
            const visitor = visitorMap.get(member.id);
            const pendingReq = pendingUpiMap.get(member.id);
            const isEditing = editingUpiMemberId === member.id;
            const timeLabel = formatVisitorTimestamp(visitor?.lastEnteredAt);
            const showVia =
              visitor &&
              visitor.enteredBy &&
              visitor.enteredBy.trim().toLowerCase() !==
                member.name.trim().toLowerCase();

            const roleMatch = getMemberHostOrEditorMatch(member, cloud, editors);
            const isJoined = Boolean(visitor || roleMatch);

            return (
              <li
                key={member.id}
                className="rounded-xl bg-slate-50/80 dark:bg-[#0E141E] border border-slate-200/80 dark:border-white/[0.06] p-3 sm:p-3.5 space-y-2.5"
              >
                <div className="flex items-start justify-between gap-2.5">
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span
                        className={`w-2 h-2 rounded-full shrink-0 ${
                          isJoined
                            ? 'bg-emerald-500'
                            : 'bg-slate-300 dark:bg-slate-600'
                        }`}
                      />
                      <p className="text-sm font-semibold text-slate-950 dark:text-white truncate">
                        {member.name}
                      </p>
                      <span className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                        {member.defaultHeadcount} head
                        {member.defaultHeadcount === 1 ? '' : 's'}
                      </span>
                      {member.phone && (
                        <span className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                          · {member.phone}
                        </span>
                      )}
                    </div>

                    <div className="pl-4 flex items-center gap-2 flex-wrap text-[11px]">
                      {roleMatch ? (
                        <span className="font-medium text-emerald-700 dark:text-emerald-400 inline-flex items-center gap-1">
                          <ShieldCheck className="w-3 h-3 shrink-0" />
                          {roleMatch.label}
                          {visitor && timeLabel ? ` · ${timeLabel}` : ''}
                        </span>
                      ) : visitor ? (
                        <span className="font-medium text-emerald-700 dark:text-emerald-400 inline-flex items-center gap-1">
                          <Clock className="w-3 h-3 shrink-0" />
                          Entered{timeLabel ? ` · ${timeLabel}` : ''}
                        </span>
                      ) : (
                        <span className="text-slate-400 dark:text-slate-500">
                          Not joined yet
                        </span>
                      )}

                      {roleMatch ? (
                        <span className="text-slate-500 dark:text-slate-400 truncate">
                          {roleMatch.detail}
                        </span>
                      ) : visitor ? (
                        <span className="text-slate-500 dark:text-slate-400 truncate">
                          {showVia
                            ? `via ${visitor.enteredBy}`
                            : visitor.enteredByEmail
                              ? 'Signed in'
                              : 'Guest (no sign-in)'}
                          {visitor.enteredByEmail
                            ? ` (${visitor.enteredByEmail})`
                            : ''}
                        </span>
                      ) : null}
                    </div>

                    {showUpiSection && !isEditing && (
                      <div className="pl-4 flex items-center gap-2 flex-wrap pt-0.5">
                        {member.upiId ? (
                          <span className="text-xs font-mono text-teal-700 dark:text-teal-400 inline-flex items-center gap-1">
                            <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                            {member.upiId}
                          </span>
                        ) : (
                          <span className="text-[11px] text-slate-400 dark:text-slate-500">
                            No UPI ID added
                          </span>
                        )}
                        {pendingReq && (
                          <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-amber-50 dark:bg-amber-500/15 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-500/25">
                            Pending: {pendingReq.upiId}
                          </span>
                        )}
                      </div>
                    )}
                  </div>

                  {showUpiSection && !isEditing && (
                    <button
                      type="button"
                      onClick={() => {
                        setEditingUpiMemberId(member.id);
                        setEditingUpiValue(member.upiId ?? '');
                      }}
                      className="min-h-[34px] px-2.5 sm:px-3 rounded-lg border border-slate-200 dark:border-white/[0.12] bg-white dark:bg-[#192231] hover:bg-slate-50 dark:hover:bg-[#222D40] text-[11px] font-semibold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1 shrink-0 whitespace-nowrap"
                    >
                      {member.upiId ? (
                        <>
                          <Pencil className="w-3 h-3 shrink-0" />
                          <span>Edit UPI</span>
                        </>
                      ) : (
                        <>
                          <Plus className="w-3 h-3 shrink-0" />
                          <span>Add UPI</span>
                        </>
                      )}
                    </button>
                  )}
                </div>

                {showUpiSection && isEditing && (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      const result = onSaveMemberUpi(member, editingUpiValue);
                      setNotice({
                        type: result.ok ? 'success' : 'error',
                        text: result.message,
                      });
                      if (result.ok) {
                        setEditingUpiMemberId(null);
                        setEditingUpiValue('');
                      }
                    }}
                    className="flex flex-col sm:flex-row gap-2 pl-4 pt-1"
                  >
                    <input
                      type="text"
                      autoFocus
                      value={editingUpiValue}
                      onChange={(e) => setEditingUpiValue(e.target.value)}
                      placeholder="name@okaxis (leave blank to clear)"
                      className="flex-1 min-h-[38px] px-3 py-1.5 rounded-lg border border-slate-300 dark:border-white/[0.14] bg-white dark:bg-[#0B0F17] text-xs font-mono text-slate-900 dark:text-white placeholder:text-slate-400 placeholder:font-sans"
                    />
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="submit"
                        className="flex-1 sm:flex-none min-h-[38px] px-3.5 rounded-lg bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 text-white text-xs font-semibold inline-flex items-center justify-center gap-1"
                      >
                        <Check className="w-3.5 h-3.5" />
                        <span>Save</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingUpiMemberId(null);
                          setEditingUpiValue('');
                        }}
                        className="min-h-[38px] px-3 rounded-lg border border-slate-200 dark:border-white/[0.12] bg-white dark:bg-[#192231] text-slate-600 dark:text-slate-300 text-xs font-semibold"
                      >
                        Cancel
                      </button>
                    </div>
                  </form>
                )}
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
};
