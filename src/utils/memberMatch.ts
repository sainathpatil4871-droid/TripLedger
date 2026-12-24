import { CloudTripMeta, MemberSlot, TripEditorProfile } from '../types/trip';

function normalizePersonText(raw?: string): string {
  return (raw || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function doesLeadMatchPerson(memberName: string, personName?: string): boolean {
  const lead = normalizePersonText(memberName);
  const person = normalizePersonText(personName);
  if (!lead || !person) return false;
  if (lead === person) return true;

  const leadFirst = lead.split(' ')[0];
  const personFirst = person.split(' ')[0];
  if (leadFirst.length >= 3 && leadFirst === personFirst) return true;

  if (lead.length >= 4 && person.includes(lead)) return true;
  if (person.length >= 4 && lead.includes(person)) return true;
  return false;
}

export function findMatchingMemberId(
  members: MemberSlot[],
  personName?: string,
): string | undefined {
  if (!personName) return undefined;
  const exact = members.find(
    (m) => normalizePersonText(m.name) === normalizePersonText(personName),
  );
  if (exact) return exact.id;
  const fuzzy = members.find((m) => doesLeadMatchPerson(m.name, personName));
  return fuzzy?.id;
}

export interface MemberRoleMatch {
  kind: 'owner' | 'editor';
  label: string;
  detail: string;
}

export function getMemberHostOrEditorMatch(
  member: MemberSlot,
  cloud: CloudTripMeta | undefined,
  editors: TripEditorProfile[],
): MemberRoleMatch | null {
  if (!cloud) return null;

  if (doesLeadMatchPerson(member.name, cloud.ownerName)) {
    return {
      kind: 'owner',
      label: 'Host · Active',
      detail: cloud.ownerName,
    };
  }

  const matchedEditor = editors.find(
    (ed) =>
      doesLeadMatchPerson(member.name, ed.displayName) ||
      doesLeadMatchPerson(member.name, ed.email.split('@')[0]),
  );
  if (matchedEditor) {
    return {
      kind: 'editor',
      label: 'Co-Editor · Active',
      detail: matchedEditor.email
        ? `${matchedEditor.displayName} (${matchedEditor.email})`
        : matchedEditor.displayName,
    };
  }

  return null;
}
