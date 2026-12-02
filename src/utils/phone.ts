/**
 * Korean phone number normalization & formatting utilities.
 */
export function normalizePhone(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (digits.startsWith('82') && digits.length >= 11) {
    return '0' + digits.slice(2);
  }
  return digits;
}

export function formatPhone(raw: string): string {
  const digits = normalizePhone(raw);
  if (!digits) return '';

  // Seoul 02
  if (digits.startsWith('02')) {
    if (digits.length === 9) {
      return `${digits.slice(0, 2)}-${digits.slice(2, 5)}-${digits.slice(5)}`;
    }
    if (digits.length === 10) {
      return `${digits.slice(0, 2)}-${digits.slice(2, 6)}-${digits.slice(6)}`;
    }
  }

  // Mobile 010/011/016/017/018/019 or 070/050x
  if (digits.length === 11) {
    return `${digits.slice(0, 3)}-${digits.slice(3, 7)}-${digits.slice(7)}`;
  }
  if (digits.length === 10) {
    return `${digits.slice(0, 3)}-${digits.slice(3, 6)}-${digits.slice(6)}`;
  }
  if (digits.length === 8 && /^(15|16|18)/.test(digits)) {
    return `${digits.slice(0, 4)}-${digits.slice(4)}`;
  }

  return raw.trim();
}

export function extractPhoneFromText(text: string): string {
  const match = text.match(/(?:\+?82[-\s]?10|01[016789]|02|0[3-6][1-5]|070)[-\s.]?\d{3,4}[-\s.]?\d{4}/);
  return match ? formatPhone(match[0]) : '';
}
