import { Capacitor } from '@capacitor/core';
import { Share } from '@capacitor/share';

const OFFICIAL_SITE_URL = 'https://tripledger.trip-portal.workers.dev/';

export function getShareableSiteUrl(): string {
  if (typeof window !== 'undefined' && window.location) {
    const { protocol, hostname, origin } = window.location;
    const isInternalPreview =
      hostname === 'localhost' ||
      hostname === '127.0.0.1' ||
      hostname.endsWith('.run.app') ||
      hostname.endsWith('.googleusercontent.com');

    if (
      (protocol === 'https:' || protocol === 'http:') &&
      !isInternalPreview &&
      !Capacitor.isNativePlatform()
    ) {
      return `${origin}/`;
    }
  }
  return OFFICIAL_SITE_URL;
}

export function buildFormattedSiteSharePayload(): {
  title: string;
  url: string;
  summaryText: string;
  fullMessage: string;
} {
  const url = getShareableSiteUrl();
  const title = 'TripLedger — Group & Family Trip Expense Tracker';
  const summaryText =
    'Split group travel bills fairly by family headcount, track shared pool funds & instant settlements, and export 5-tab Excel & PDF reports—100% offline, no login required.';

  const fullMessage = `${title}\n${summaryText}\n\n${url}`;
  return { title, url, summaryText, fullMessage };
}

export async function shareTripLedgerSite(): Promise<'shared' | 'copied'> {
  const { title, url, summaryText, fullMessage } =
    buildFormattedSiteSharePayload();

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
        text: `${title}\n${summaryText}`,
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
