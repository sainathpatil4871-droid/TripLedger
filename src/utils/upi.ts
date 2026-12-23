import QRCode from 'qrcode';

export const UPI_ID_REGEX = /^[a-zA-Z0-9._-]{2,64}@[a-zA-Z0-9]{2,32}$/;

export function isInrCurrency(currency: string): boolean {
  const normalized = (currency || '').trim().toUpperCase();
  return normalized === '₹' || normalized === 'INR' || normalized === 'RS' || normalized === 'RS.';
}

export function normalizeUpiId(raw: string): string {
  return raw.trim();
}

export function isValidUpiId(raw: string): boolean {
  const clean = normalizeUpiId(raw);
  if (!clean || clean.length < 5 || clean.length > 96) return false;
  return UPI_ID_REGEX.test(clean);
}

export function formatPaymentNote(tripName: string, fromName: string, toName: string): string {
  const raw = `${tripName}: ${fromName} to ${toName}`.replace(/[^\w\s:.-]/g, '').trim();
  return raw.slice(0, 60) || 'TripLedger settlement';
}

export function buildUpiDeepLink(params: {
  upiId: string;
  payeeName: string;
  amount: number;
  note?: string;
}): string {
  const pa = normalizeUpiId(params.upiId);
  const pn = (params.payeeName || 'Trip Member').trim().slice(0, 50);
  const am = Math.max(0.01, params.amount).toFixed(2);
  const tn = (params.note || 'TripLedger settlement').trim().slice(0, 60);

  const query = new URLSearchParams({
    pa,
    pn,
    am,
    cu: 'INR',
    tn,
  });
  return `upi://pay?${query.toString()}`;
}

export async function generateUpiQrDataUrl(upiDeepLink: string): Promise<string> {
  return QRCode.toDataURL(upiDeepLink, {
    width: 280,
    margin: 2,
    errorCorrectionLevel: 'M',
    color: {
      dark: '#0F172A',
      light: '#FFFFFF',
    },
  });
}

export function buildShareablePaymentText(params: {
  tripName: string;
  currency: string;
  fromName: string;
  toName: string;
  amount: number;
  upiId?: string;
}): string {
  const amountText = `${params.currency}${Math.round(params.amount * 100) / 100}`;
  const lines = [
    `TripLedger settlement — ${params.tripName}`,
    `${params.fromName} → ${params.toName}: ${amountText}`,
  ];
  if (params.upiId) {
    lines.push(`UPI ID: ${params.upiId}`);
  }
  lines.push('(Please verify the receiver name in your UPI app before paying.)');
  return lines.join('\n');
}
