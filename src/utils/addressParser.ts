import { CallLogEntry, MatchedCallSms, OrderRecord, ParsedSmsInfo, SmsEntry } from '../types/domain';
import { extractPhoneFromText, normalizePhone } from './phone';

const PROVINCE_OR_CITY_PREFIX =
  /(?:서울(?:특별시|시)?|부산(?:광역시|시)?|대구(?:광역시|시)?|인천(?:광역시|시)?|광주(?:광역시|시)?|대전(?:광역시|시)?|울산(?:광역시|시)?|세종(?:특별자치시|시)?|경기(?:도)?|강원(?:특별자치도|도)?|충북|충청북도|충남|충청남도|전북|전북특별자치도|전라북도|전남|전라남도|경북|경상북도|경남|경상남도|제주(?:특별자치도|도)?)/;

const DISTRICT_OR_ROAD_PATTERN =
  /([가-힣]{1,6}(?:시|군|구)\s+)?([가-힣0-9]{1,12}(?:읍|면|동|가|로|길|대로)\s*\d{1,5}(?:-\d{1,4})?(?:번지|번길)?(?:\s+\d{1,5}(?:-\d{1,4})?)?(?:\s*[가-힣A-Za-z0-9(),-]*(?:아파트|APT|빌라|오피스텔|타워|빌딩|상가|주택|맨션|힐스테이트|래미안|자이|푸르지오|이편한세상|롯데캐슬|아이파크|더샵|포레나|동|호|층|지하|B\d)?){0,5})/;

const DOOR_CODE_PATTERNS = [
  /(?:공동\s*현관|현관\s*비번|현관\s*비밀번호|공동\s*비번|출입\s*비번|비번|비밀번호|도어락)\s*[:：=]?\s*([*#0-9a-zA-Z종호열림\s-]{2,20})/,
  /([#*]?\d{4,8}[#*])/,
];

const SYMPTOM_KEYWORDS = [
  '막힘',
  '막혔',
  '역류',
  '누수',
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

function isLikelyAddressLine(line: string): boolean {
  if (!line || line.length < 5) return false;
  if (PROVINCE_OR_CITY_PREFIX.test(line)) return true;
  if (/[가-힣0-9]+(?:로|길|대로)\s*\d+/.test(line)) return true;
  if (/[가-힣]+(?:동|읍|면|리)\s+\d+(?:-\d+)?/.test(line)) return true;
  if (/[가-힣]+(?:아파트|빌라|오피스텔|타워|빌딩).*\d+\s*(?:동|호|층)/.test(line)) return true;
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

  const lines = normalizedBody
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  // 1. Extract door code
  let doorCode = '';
  for (const pattern of DOOR_CODE_PATTERNS) {
    const m = normalizedBody.match(pattern);
    if (m && m[1]) {
      doorCode = m[1].trim().replace(/[.,;]+$/, '');
      break;
    }
  }

  // 2. Extract phone in body (if customer sent another contact's phone)
  const phoneInBody = extractPhoneFromText(normalizedBody);

  // 3. Extract address lines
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
      // Remove trailing door code snippet if inline
      const stripped = cleaned
        .replace(/(?:공동\s*현관|현관\s*비번|현관\s*비밀번호|비번|비밀번호)\s*[:：=]?\s*[*#0-9a-zA-Z종호열림\s-]+$/g, '')
        .trim();
      addressParts.push(stripped);
      // If next line is a short unit/floor detail like "102동 1504호" or "302호"
      const next = lines[i + 1];
      if (
        next &&
        next.length <= 28 &&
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

  // Fallback regex over full text if line-based matching didn't catch inline address
  if (!hasAddressConfidence) {
    const inlineMatch = normalizedBody.match(DISTRICT_OR_ROAD_PATTERN);
    if (inlineMatch && inlineMatch[0].trim().length >= 5) {
      address = inlineMatch[0].trim();
      hasAddressConfidence = true;
    }
  }

  // 4. Extract symptom / memo lines (excluding pure door-code or pure phone lines)
  const symptomCandidates = otherLines
    .map((line) =>
      line
        .replace(/(?:공동\s*현관|현관\s*비번|현관\s*비밀번호|비번|비밀번호)\s*[:：=]?\s*[*#0-9a-zA-Z종호열림\s-]+/g, '')
        .replace(/^(?:증상|내용|요청|문의|메모)\s*[:：]\s*/i, '')
        .trim(),
    )
    .filter((line) => {
      if (!line) return false;
      if (phoneInBody && normalizePhone(line) === normalizePhone(phoneInBody)) return false;
      return true;
    });

  // Prioritize lines with known field-service symptom keywords, or keep remaining helpful text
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
 * Matches recent calls with SMS messages containing customer addresses.
 * Priority 1: SMS from the exact same normalized phone number within [-1h, +24h] of the call.
 * Priority 2: If no same-phone SMS exists, look for an unmatched address-like SMS arriving
 *             within [0, +30min] right after the call (e.g. customer sent address from spouse's phone).
 */
export function matchCallsWithSms(
  calls: CallLogEntry[],
  smsList: SmsEntry[],
  existingOrders: OrderRecord[],
): MatchedCallSms[] {
  const sortedSms = [...smsList].sort((a, b) => b.timestamp - a.timestamp);
  const parsedSmsCache = new Map<string, ParsedSmsInfo>();

  const getParsed = (sms: SmsEntry): ParsedSmsInfo => {
    const cached = parsedSmsCache.get(sms.id);
    if (cached) return cached;
    const parsed = parseKoreanAddressSms(sms.body);
    parsedSmsCache.set(sms.id, parsed);
    return parsed;
  };

  const ordersByPhone = new Map<string, OrderRecord[]>();
  const orderBySourceCallId = new Map<string, OrderRecord>();

  for (const order of existingOrders) {
    const list = ordersByPhone.get(order.normalizedPhone) ?? [];
    list.push(order);
    ordersByPhone.set(order.normalizedPhone, list);
    if (order.sourceCallId) {
      orderBySourceCallId.set(order.sourceCallId, order);
    }
  }

  return calls.map((call) => {
    const samePhoneMessages = sortedSms.filter(
      (sms) =>
        sms.normalizedPhone === call.normalizedPhone &&
        sms.timestamp >= call.timestamp - 60 * 60 * 1000 &&
        sms.timestamp <= call.timestamp + 24 * 60 * 60 * 1000,
    );

    // Prefer a message that looks like an address; otherwise take the latest SMS from same phone
    let matchedSms: SmsEntry | undefined = samePhoneMessages.find(
      (sms) => getParsed(sms).hasAddressConfidence,
    );
    let matchReason: 'same_phone' | 'nearby_address_sms' | undefined;

    if (matchedSms) {
      matchReason = 'same_phone';
    } else if (samePhoneMessages.length > 0) {
      matchedSms = samePhoneMessages[0];
      matchReason = 'same_phone';
    } else {
      // Fallback: address SMS arrived within 30 minutes after the call
      const nearby = sortedSms.find(
        (sms) =>
          sms.timestamp >= call.timestamp &&
          sms.timestamp <= call.timestamp + 30 * 60 * 1000 &&
          getParsed(sms).hasAddressConfidence,
      );
      if (nearby) {
        matchedSms = nearby;
        matchReason = 'nearby_address_sms';
      }
    }

    const existingList = ordersByPhone.get(call.normalizedPhone) ?? [];
    const linked = orderBySourceCallId.get(call.id);

    return {
      call,
      matchedSms,
      matchReason,
      parsedSms: matchedSms ? getParsed(matchedSms) : undefined,
      existingOrderCount: existingList.length,
      alreadyLinkedOrderId: linked?.id,
    };
  });
}
