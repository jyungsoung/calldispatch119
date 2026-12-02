import {
  CallLogEntry,
  EnrichedSmsItem,
  OrderRecord,
  ParsedSmsInfo,
  SmsEntry,
} from '../types/domain';
import { extractPhoneFromText, formatPhone, normalizePhone } from './phone';

const PROVINCE_OR_CITY_PREFIX =
  /(?:서울(?:특별시|시)?|부산(?:광역시|시)?|대구(?:광역시|시)?|인천(?:광역시|시)?|광주(?:광역시|시)?|대전(?:광역시|시)?|울산(?:광역시|시)?|세종(?:특별자치시|시)?|경기(?:도)?|강원(?:특별자치도|도)?|충북|충청북도|충남|충청남도|전북|전북특별자치도|전라북도|전남|전라남도|경북|경상북도|경남|경상남도|제주(?:특별자치도|도)?)/;

const DISTRICT_OR_ROAD_PATTERN =
  /([가-힣]{1,6}(?:시|군|구)\s+)?([가-힣0-9]{1,12}(?:읍|면|동|가|로|길|대로)\s*\d{1,5}(?:-\d{1,4})?(?:번지|번길)?(?:\s+\d{1,5}(?:-\d{1,4})?)?(?:\s*[가-힣A-Za-z0-9(),-]*(?:아파트|APT|빌라|오피스텔|타워|빌딩|상가|주택|맨션|힐스테이트|래미안|자이|푸르지오|이편한세상|롯데캐슬|아이파크|더샵|포레나|단지|마을|동|호|층|지하|B\d)?){0,6})/;

const DOOR_CODE_PATTERNS = [
  /(?:공동\s*현관|현관\s*비번|현관\s*비밀번호|공동\s*비번|출입\s*비번|비번|비밀번호|도어락)\s*[:：=]?\s*([*#0-9a-zA-Z종호열림\s-]{2,20})/,
  /([#*]?\d{4,8}[#*])/,
];

const NOISE_SMS_PATTERN =
  /(?:인증번호|본인확인|승인금액|체크카드|신용카드|일시불|할부|출금\s*\d|입금\s*\d|잔액\s*\d|\[광고\]|\(광고\)|무료수신거부|무료거부|운송장|배송완료|택배가\s*도착|쿠팡|CJ대한통운|로젠택배|한진택배|우체국택배)/;

const SYMPTOM_KEYWORDS = [
  '막힘',
  '막혔',
  '역류',
  '누수',
  '방수',
  '싱크대',
  '하수구',
  '변기',
  '세면대',
  '배관',
  '화장실',
  '베란다',
  '욕실',
  '우수관',
  '오수관',
  '트랩',
  '악취',
  '물샘',
  '교체',
  '수리',
  '뚫',
  '청소',
  '고압',
  '내시경',
  '방문',
  '급함',
  '오늘',
  '내일',
];

function cleanLine(line: string): string {
  return line
    .replace(/^[\s•·\-*>▶■□]+/, '')
    .replace(/^(?:주소|현장\s*주소|방문\s*주소|위치)\s*[:：]\s*/i, '')
    .trim();
}

export function isNoiseSms(rawBody: string): boolean {
  const text = rawBody.trim();
  if (!text) return true;
  return NOISE_SMS_PATTERN.test(text);
}

function isLikelyAddressLine(line: string): boolean {
  if (!line || line.length < 4) return false;
  if (NOISE_SMS_PATTERN.test(line)) return false;
  if (PROVINCE_OR_CITY_PREFIX.test(line)) return true;
  if (/[가-힣0-9]+(?:로|길|대로)\s*\d+/.test(line)) return true;
  if (/[가-힣]{1,6}(?:시|군|구)\s+[가-힣0-9]{1,8}(?:동|읍|면|리|가)/.test(line)) return true;
  if (/[가-힣]+(?:동|읍|면|리)\s*\d+(?:-\d+)?/.test(line)) return true;
  if (/[가-힣]+(?:동|읍|면|리)\s+[가-힣A-Za-z0-9\s-]{2,24}\d+\s*(?:동|호|층)/.test(line)) return true;
  if (/[가-힣A-Za-z]{2,15}\s+\d{1,4}\s*동\s*\d{1,4}\s*호/.test(line)) return true;
  if (/[가-힣A-Za-z]{2,15}\s+\d{2,4}-\d{3,4}(?:\s|$|호)/.test(line)) return true;
  if (
    /[가-힣]+(?:아파트|APT|빌라|오피스텔|타워|빌딩|맨션|주택|상가|단지|마을).*\d+\s*(?:동|호|층)/i.test(
      line,
    )
  ) {
    return true;
  }
  return false;
}

/**
 * Parses a Korean customer SMS to extract address, door code, phone number, and symptom/request.
 */
export function parseKoreanAddressSms(rawBody: string): ParsedSmsInfo {
  const normalizedBody = rawBody.replace(/\r\n/g, '\n').trim();
  if (!normalizedBody) {
    return {
      address: '',
      doorCode: '',
      phoneInBody: '',
      symptom: '',
      hasAddressConfidence: false,
    };
  }

  if (isNoiseSms(normalizedBody)) {
    return {
      address: '',
      doorCode: '',
      phoneInBody: extractPhoneFromText(normalizedBody),
      symptom: '',
      hasAddressConfidence: false,
    };
  }

  const lines = normalizedBody
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  let doorCode = '';
  for (const pattern of DOOR_CODE_PATTERNS) {
    const m = normalizedBody.match(pattern);
    if (m && m[1]) {
      doorCode = m[1].trim().replace(/[.,;]+$/, '');
      break;
    }
  }

  const phoneInBody = extractPhoneFromText(normalizedBody);

  const addressParts: string[] = [];
  const otherLines: string[] = [];

  for (let i = 0; i < lines.length; i++) {
    const rawLine = lines[i];
    const cleaned = cleanLine(rawLine);

    if (/^(?:주소|현장\s*주소|방문\s*주소|위치)\s*[:：]/i.test(rawLine)) {
      addressParts.push(cleaned);
      continue;
    }

    if (isLikelyAddressLine(cleaned)) {
      const stripped = cleaned
        .replace(
          /(?:공동\s*현관|현관\s*비번|현관\s*비밀번호|비번|비밀번호)\s*[:：=]?\s*[*#0-9a-zA-Z종호열림\s-]+$/g,
          '',
        )
        .trim();
      addressParts.push(stripped);

      const next = lines[i + 1];
      if (
        next &&
        next.length <= 30 &&
        /^\d+\s*(?:동|층|호)|^(?:지하|옥탑|상가|B\d)/.test(cleanLine(next)) &&
        !/(?:비번|비밀번호|현관)/.test(next)
      ) {
        addressParts.push(cleanLine(next));
        i++;
      }
      continue;
    }

    otherLines.push(rawLine);
  }

  let address = addressParts.join(' ').replace(/\s{2,}/g, ' ').trim();
  let hasAddressConfidence = address.length >= 5;

  if (!hasAddressConfidence) {
    const inlineMatch = normalizedBody.match(DISTRICT_OR_ROAD_PATTERN);
    if (inlineMatch && inlineMatch[0].trim().length >= 5) {
      address = inlineMatch[0].trim();
      hasAddressConfidence = true;
    }
  }

  const symptomCandidates = otherLines
    .map((line) =>
      line
        .replace(
          /(?:공동\s*현관|현관\s*비번|현관\s*비밀번호|비번|비밀번호)\s*[:：=]?\s*[*#0-9a-zA-Z종호열림\s-]+/g,
          '',
        )
        .replace(/^(?:증상|내용|요청|문의|메모)\s*[:：]\s*/i, '')
        .trim(),
    )
    .filter((line) => {
      if (!line) return false;
      if (phoneInBody && normalizePhone(line) === normalizePhone(phoneInBody)) return false;
      return true;
    });

  const prioritized = symptomCandidates.filter((l) =>
    SYMPTOM_KEYWORDS.some((kw) => l.includes(kw)),
  );
  const symptom = (prioritized.length > 0 ? prioritized : symptomCandidates)
    .join(' / ')
    .slice(0, 160);

  return {
    address,
    doorCode,
    phoneInBody,
    symptom,
    hasAddressConfidence,
  };
}

/**
 * SMS-FIRST enrichment:
 * - Includes ALL incoming SMS/LMS/채팅+ messages (NEVER excludes saved contacts!).
 * - Attaches recent call context ONLY when exact normalized phone OR exact saved contact name matches
 *   within [-72h, +24h] of the SMS. ZERO false/guess matching!
 * - Resolves phone & saved contact name cleanly even when 채팅+ notification only had contact name.
 */
export function enrichSmsWithCallContext(
  smsList: SmsEntry[],
  calls: CallLogEntry[],
  existingOrders: OrderRecord[],
): EnrichedSmsItem[] {
  const sortedSms = [...smsList].sort((a, b) => b.timestamp - a.timestamp);
  const sortedCalls = [...calls].sort((a, b) => b.timestamp - a.timestamp);

  const ordersByPhone = new Map<string, number>();
  const ordersByName = new Map<string, number>();
  const orderBySmsId = new Map<string, OrderRecord>();

  for (const order of existingOrders) {
    if (order.normalizedPhone) {
      ordersByPhone.set(
        order.normalizedPhone,
        (ordersByPhone.get(order.normalizedPhone) ?? 0) + 1,
      );
    }
    if (order.customerName?.trim()) {
      const k = order.customerName.trim();
      ordersByName.set(k, (ordersByName.get(k) ?? 0) + 1);
    }
    if (order.sourceSmsId) {
      orderBySmsId.set(order.sourceSmsId, order);
    }
  }

  return sortedSms.map((sms) => {
    const noise = isNoiseSms(sms.body);
    const parsed = parseKoreanAddressSms(sms.body);

    const smsNormPhone = sms.normalizedPhone.length >= 7 ? sms.normalizedPhone : '';
    const smsContactName = (
      sms.senderName ||
      (smsNormPhone ? '' : sms.phoneNumber) ||
      ''
    ).trim();

    // Find closest recent call from the EXACT same phone or EXACT same contact name
    let relatedCall: CallLogEntry | undefined;
    for (const call of sortedCalls) {
      const withinWindow =
        call.timestamp >= sms.timestamp - 72 * 60 * 60 * 1000 &&
        call.timestamp <= sms.timestamp + 24 * 60 * 60 * 1000;
      if (!withinWindow) continue;

      if (smsNormPhone && call.normalizedPhone === smsNormPhone) {
        relatedCall = call;
        break;
      }
      if (smsContactName && call.contactName && call.contactName.trim() === smsContactName) {
        relatedCall = call;
        break;
      }
    }

    const rawBestPhone =
      (smsNormPhone ? sms.phoneNumber : '') ||
      relatedCall?.phoneNumber ||
      parsed.phoneInBody ||
      '';
    const resolvedPhone = formatPhone(rawBestPhone);
    const resolvedNormalizedPhone = normalizePhone(resolvedPhone);
    const resolvedName = (smsContactName || relatedCall?.contactName || '').trim();

    const phoneHistoryCount = resolvedNormalizedPhone
      ? (ordersByPhone.get(resolvedNormalizedPhone) ?? 0)
      : 0;
    const nameHistoryCount = resolvedName ? (ordersByName.get(resolvedName) ?? 0) : 0;
    const existingOrderCount = Math.max(phoneHistoryCount, nameHistoryCount);

    return {
      sms,
      parsed,
      isNoise: noise,
      relatedCall,
      resolvedPhone,
      resolvedNormalizedPhone,
      resolvedName,
      existingOrderCount,
      alreadyLinkedOrderId: orderBySmsId.get(sms.id)?.id,
    };
  });
}
