import { Capacitor } from '@capacitor/core';
import { Share } from '@capacitor/share';

const FALLBACK_PUBLIC_URL =
  'https://ais-pre-tiy6wyqms5w6rgt6ytfdae-557041394761.asia-northeast1.run.app/';

export function getShareableSiteUrl(): string {
  if (typeof window !== 'undefined' && window.location) {
    const { protocol, hostname, origin } = window.location;
    if (
      (protocol === 'https:' || protocol === 'http:') &&
      hostname !== 'localhost' &&
      hostname !== '127.0.0.1' &&
      !Capacitor.isNativePlatform()
    ) {
      return `${origin}/`;
    }
  }
  return FALLBACK_PUBLIC_URL;
}

export function buildFormattedSiteSharePayload(tripName?: string): {
  title: string;
  url: string;
  summaryText: string;
  fullMessage: string;
} {
  const url = getShareableSiteUrl();
  const title = 'TripLedger — Group & Family Trip Expense Tracker';
  const summaryText = tripName
    ? `Track "${tripName}" & group travel bills with TripLedger — split by family headcount, track pool deposits & instant settlements, and export 5-tab Excel & PDF reports (100% offline).`
    : 'Split group travel expenses fairly by family headcount, track shared pool funds & instant settlements, and export 5-tab Excel & PDF reports — 100% offline on your device.';

  const fullMessage = `${title}\n${summaryText}\n\nOpen TripLedger: ${url}`;
  return { title, url, summaryText, fullMessage };
}

export async function shareTripLedgerSite(
  tripName?: string,
): Promise<'shared' | 'copied'> {
  const { title, url, summaryText, fullMessage } =
    buildFormattedSiteSharePayload(tripName);

  if (Capacitor.isNativePlatform()) {
    await Share.share({
      title,
      text: `${title}\n${summaryText}`,
      url,
      dialogTitle: 'Share TripLedger',
    });
    return 'shared';
  }

  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    try {
      await navigator.share({
        title,
        text: `${title}\n${summaryText}\n\n`,
        url,
      });
      return 'shared';
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        throw err;
      }
      // Fall through to clipboard copy if Web Share is rejected by iframe/desktop policy
    }
  }

  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(fullMessage);
    return 'copied';
  }

  // Legacy textarea fallback
  const textarea = document.createElement('textarea');
  textarea.value = fullMessage;
  textarea.setAttribute('readonly', '');
  textarea.style.position = 'fixed';
  textarea.style.opacity = '0';
  document.body.appendChild(textarea);
  textarea.select();
  document.execCommand('copy');
  document.body.removeChild(textarea);
  return 'copied';
}
