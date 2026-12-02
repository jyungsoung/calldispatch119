import { describe, expect, it } from 'vitest';
import {
  CallLogEntry,
  DEFAULT_TEMPLATE_SETTINGS,
  OrderRecord,
  SmsEntry,
  Technician,
} from '../types/domain';
import { extractPhoneFromText, formatPhone, normalizePhone } from '../utils/phone';
import {
  enrichSmsWithCallContext,
  isNoiseSms,
  parseKoreanAddressSms,
} from '../utils/addressParser';
import {
  buildDailyStatsForMonth,
  calculateCommission,
  getMyNetRevenue,
  getReceivableAmount,
  summarizeOrders,
  summarizeTechnicianSettlements,
} from '../utils/finance';
import {
  buildKakaoDispatchMessage,
  buildTechnicianSettlementMessage,
} from '../utils/kakaoFormatter';
import {
  createJsonBackup,
  exportOrdersToCsv,
  migrateOrderRecord,
  parseJsonBackup,
} from '../utils/backup';

describe('phone utilities', () => {
  it('normalizes and formats Korean phone numbers including +82 and Seoul 02', () => {
    expect(normalizePhone('+82 10-1234-5678')).toBe('01012345678');
    expect(formatPhone('01012345678')).toBe('010-1234-5678');
    expect(formatPhone('0212345678')).toBe('02-1234-5678');
    expect(formatPhone('021234567')).toBe('02-123-4567');
    expect(formatPhone('15881234')).toBe('1588-1234');
    expect(extractPhoneFromText('세입자 연락처 010.7788.1209 입니다')).toBe('010-7788-1209');
  });
});

describe('SMS-first Korean address parser & call context enrichment', () => {
  it('extracts road/jibun address, door code, and symptom from multi-line SMS', () => {
    const sms = `서울시 강남구 대치동 912-14 은마빌라
201호
공동현관 비번 *4589#
욕실 하수구가 막혀서 물이 안 빠져요`;

    const parsed = parseKoreanAddressSms(sms);
    expect(parsed.hasAddressConfidence).toBe(true);
    expect(parsed.address).toContain('서울시 강남구 대치동 912-14 은마빌라');
    expect(parsed.address).toContain('201호');
    expect(parsed.doorCode).toBe('*4589#');
    expect(parsed.symptom).toContain('욕실 하수구');
  });

  it('extracts real-world Korean addresses including 송파구 장미아파트 & 미사대로 & 태안아파트', () => {
    const jangmi = parseKoreanAddressSms('송파구 신천동 1차 장미아파트\n8동 908호');
    expect(jangmi.hasAddressConfidence).toBe(true);
    expect(jangmi.address).toBe('송파구 신천동 1차 장미아파트 8동 908호');

    expect(parseKoreanAddressSms('하남시 미사대로 550 1층 상가').hasAddressConfidence).toBe(true);
    expect(parseKoreanAddressSms('태안군 태안읍 태안동 태안아파트 102동 301호').hasAddressConfidence).toBe(true);
    expect(parseKoreanAddressSms('분당 정자동 파크뷰 601동 1203호 싱크대 막힘').hasAddressConfidence).toBe(true);
    expect(parseKoreanAddressSms('잠실 리센츠 205-1402 변기 막힘').hasAddressConfidence).toBe(true);
  });

  it('filters verification, bank/card, ad, and courier spam SMS cleanly', () => {
    expect(isNoiseSms('[Web발신] 인증번호 [482910] 본인확인 입력')).toBe(true);
    expect(isNoiseSms('신한체크카드 승인금액 15,000원 강남역점')).toBe(true);
    expect(isNoiseSms('[광고] 무료수신거부 080-1234-5678')).toBe(true);
    expect(isNoiseSms('CJ대한통운 택배가 도착 예정입니다 운송장 1234')).toBe(true);

    expect(isNoiseSms('송파구 신천동 1차 장미아파트 8동 908호')).toBe(false);
    expect(parseKoreanAddressSms('[Web발신] 인증번호 [482910] 강남구점').hasAddressConfidence).toBe(
      false,
    );
  });

  it('includes saved contacts (NEVER excludes), attaches exact call context only, and never falsely matches unrelated callers', () => {
    const t1458 = new Date('2026-12-02T14:58:00+09:00').getTime();
    const t1509 = new Date('2026-12-02T15:09:00+09:00').getTime();
    const t1603 = new Date('2026-12-02T16:03:00+09:00').getTime();
    const t1751 = new Date('2026-12-02T17:51:00+09:00').getTime();

    const calls: CallLogEntry[] = [
      {
        id: 'c_partner',
        phoneNumber: '010-7272-5908',
        normalizedPhone: '01072725908',
        contactName: '유기용 광주방수',
        callType: 'incoming',
        timestamp: t1458,
        durationSeconds: 74,
      },
      {
        id: 'c_family',
        phoneNumber: '010-6661-7109',
        normalizedPhone: '01066617109',
        contactName: '제수씨',
        callType: 'outgoing',
        timestamp: t1603,
        durationSeconds: 0,
      },
    ];

    const smsList: SmsEntry[] = [
      {
        id: 's_partner',
        phoneNumber: '유기용 광주방수',
        normalizedPhone: '',
        senderName: '유기용 광주방수',
        body: '송파구 신천동 1차 장미아파트\n8동 908호',
        timestamp: t1509,
        source: 'rcs_notif',
      },
      {
        id: 's_nocall',
        phoneNumber: '010-9999-8888',
        normalizedPhone: '01099998888',
        body: '미사대로 550 1층 상가 싱크대 막힘',
        timestamp: t1751,
        source: 'rcs_db',
      },
      {
        id: 's_auth',
        phoneNumber: '1588-8000',
        normalizedPhone: '15888000',
        body: '[Web발신] 인증번호 [123456] 본인확인',
        timestamp: t1751 + 1000,
        source: 'sms',
      },
    ];

    const enriched = enrichSmsWithCallContext(smsList, calls, []);
    const partnerItem = enriched.find((i) => i.sms.id === 's_partner');
    const nocallItem = enriched.find((i) => i.sms.id === 's_nocall');
    const authItem = enriched.find((i) => i.sms.id === 's_auth');

    // Saved contact SMS is included, resolved to real phone number from CallLog, and matched accurately!
    expect(partnerItem?.isNoise).toBe(false);
    expect(partnerItem?.resolvedName).toBe('유기용 광주방수');
    expect(partnerItem?.resolvedPhone).toBe('010-7272-5908');
    expect(partnerItem?.relatedCall?.id).toBe('c_partner');
    expect(partnerItem?.parsed.address).toBe('송파구 신천동 1차 장미아파트 8동 908호');

    // Unrelated SMS without matching call MUST NOT attach to 제수씨!
    expect(nocallItem?.relatedCall).toBeUndefined();
    expect(nocallItem?.resolvedPhone).toBe('010-9999-8888');
    expect(nocallItem?.parsed.hasAddressConfidence).toBe(true);

    // Auth spam flagged as noise
    expect(authItem?.isNoise).toBe(true);
  });
});

describe('finance, separated receivables, receipts, migration, and backup', () => {
  const tech: Technician = {
    id: 't1',
    name: '김철수',
    phone: '010-5555-6666',
    region: '강남·송파',
    defaultCommissionMode: 'percent',
    defaultCommissionValue: 30,
    memo: '',
    active: true,
    createdAt: 1700000000000,
  };

  const orders: OrderRecord[] = [
    {
      id: 'o1',
      createdAt: new Date('2026-12-02T09:00:00+09:00').getTime(),
      updatedAt: new Date('2026-12-02T10:00:00+09:00').getTime(),
      scheduledAt: new Date('2026-12-03T15:00:00+09:00').getTime(),
      customerPhone: '010-1111-2222',
      normalizedPhone: '01011112222',
      customerName: '고객A',
      address: '서울시 강남구 역삼동 1-1',
      doorCode: '#1234',
      symptom: '싱크대 막힘',
      dispatchType: 'direct',
      status: 'completed',
      workAmount: 200000,
      expenseAmount: 20000,
      commissionMode: 'percent',
      commissionRate: 0,
      commissionAmount: 0,
      paymentMethod: 'transfer',
      receiptType: 'tax_invoice',
      receiptIssued: false,
      settlementStatus: 'unpaid',
      memo: '',
    },
    {
      id: 'o2',
      createdAt: new Date('2026-12-02T13:00:00+09:00').getTime(),
      updatedAt: new Date('2026-12-02T14:00:00+09:00').getTime(),
      customerPhone: '010-2222-3333',
      normalizedPhone: '01022223333',
      customerName: '고객B',
      address: '서울시 서초구 서초동 2-2',
      doorCode: '',
      symptom: '변기 막힘',
      dispatchType: 'kakao',
      technicianId: 't1',
      technicianNameSnapshot: '김철수',
      status: 'completed',
      workAmount: 150000,
      expenseAmount: 0,
      commissionMode: 'percent',
      commissionRate: 30,
      commissionAmount: 45000,
      paymentMethod: 'transfer',
      receiptType: 'none',
      receiptIssued: false,
      settlementStatus: 'unpaid',
      memo: '',
    },
    {
      id: 'o3',
      createdAt: new Date('2026-12-02T15:00:00+09:00').getTime(),
      updatedAt: new Date('2026-12-02T15:10:00+09:00').getTime(),
      customerPhone: '010-3333-4444',
      normalizedPhone: '01033334444',
      customerName: '대기고객',
      address: '송파구 신천동 1차 장미아파트 8동 908호',
      doorCode: '',
      symptom: '내시경 점검',
      dispatchType: 'undecided',
      status: 'pending_decision',
      workAmount: 700000,
      expenseAmount: 0,
      commissionMode: 'percent',
      commissionRate: 0,
      commissionAmount: 0,
      paymentMethod: 'transfer',
      receiptType: 'tax_invoice',
      receiptIssued: false,
      settlementStatus: 'unpaid',
      memo: '',
    },
  ];

  it('separates customer receivables from technician unpaid commissions and tracks unissued receipts', () => {
    expect(calculateCommission(150000, 'percent', 30)).toBe(45000);
    expect(calculateCommission(150000, 'fixed', 40000)).toBe(40000);

    expect(getMyNetRevenue(orders[0])).toBe(180000);
    expect(getMyNetRevenue(orders[1])).toBe(45000);
    expect(getMyNetRevenue(orders[2])).toBe(0); // undecided doesn't count as revenue yet

    expect(getReceivableAmount(orders[0])).toBe(200000);
    expect(getReceivableAmount(orders[1])).toBe(45000);
    expect(getReceivableAmount(orders[2])).toBe(0);

    const summary = summarizeOrders(orders);
    expect(summary.pendingDecisionOrders).toBe(1);
    expect(summary.customerUnpaidAmount).toBe(200000);
    expect(summary.customerUnpaidCount).toBe(1);
    expect(summary.techUnpaidAmount).toBe(45000);
    expect(summary.techUnpaidCount).toBe(1);
    expect(summary.unissuedReceiptCount).toBe(2);

    const daily = buildDailyStatsForMonth(orders, '2026-12');
    const dec2 = daily.find((d) => d.dateKey === '2026-12-02');
    expect(dec2?.directRevenue).toBe(180000);
    expect(dec2?.kakaoRevenue).toBe(45000);

    const techSummaries = summarizeTechnicianSettlements([tech], orders);
    expect(techSummaries[0].unpaidCommission).toBe(45000);
  });

  it('migrates legacy v1 order statuses cleanly to v2 without data loss', () => {
    const legacyReceived = migrateOrderRecord({
      id: 'old_1',
      createdAt: 1700000000000,
      updatedAt: 1700000000000,
      customerPhone: '010-1234-5678',
      normalizedPhone: '01012345678',
      address: '서울시 강남구 역삼동 1-1',
      dispatchType: 'direct',
      status: 'received',
      workAmount: 150000,
    });
    expect(legacyReceived.status).toBe('pending_decision');
    expect(legacyReceived.receiptType).toBe('none');
    expect(legacyReceived.receiptIssued).toBe(false);

    const legacyDispatched = migrateOrderRecord({
      id: 'old_2',
      createdAt: 1700000000000,
      updatedAt: 1700000000000,
      customerPhone: '010-1234-5678',
      normalizedPhone: '01012345678',
      address: '서울시 송파구 잠실동 2-2',
      dispatchType: 'kakao',
      status: 'dispatched',
    });
    expect(legacyDispatched.status).toBe('scheduled');
  });

  it('includes scheduled visit time in KakaoTalk dispatch message and exports CSV/JSON cleanly', () => {
    const dispatchMsg = buildKakaoDispatchMessage(orders[0], DEFAULT_TEMPLATE_SETTINGS, '김철수');
    expect(dispatchMsg).toContain('[오더 배정] (김철수 기사님)');
    expect(dispatchMsg).toContain('■ 방문예정:');
    expect(dispatchMsg).toContain('서울시 강남구 역삼동 1-1');

    const settleMsg = buildTechnicianSettlementMessage(tech, [orders[1]]);
    expect(settleMsg).toContain('김철수 기사님');
    expect(settleMsg).toContain('45,000원');

    const csv = exportOrdersToCsv(orders, [tech]);
    expect(csv.startsWith('\uFEFF')).toBe(true);
    expect(csv).toContain('방문약속일시');
    expect(csv).toContain('증빙구분');
    expect(csv).toContain('세금계산서');

    const json = createJsonBackup(orders, [tech], DEFAULT_TEMPLATE_SETTINGS);
    const restored = parseJsonBackup(json);
    expect(restored.orders).toHaveLength(3);
    expect(restored.orders[0].receiptType).toBe('tax_invoice');
  });
});
