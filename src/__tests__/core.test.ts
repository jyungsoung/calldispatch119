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
  findStandaloneAddressSms,
  groupCallsByPhoneAndDay,
  matchCallsWithSms,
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
import { createJsonBackup, exportOrdersToCsv, parseJsonBackup } from '../utils/backup';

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

describe('Korean SMS address parser & call-SMS matcher', () => {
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

  it('extracts labeled address and tenant phone number', () => {
    const sms = `주소: 서울시 서초구 반포대로 22길 45 1층 상가
세면대 배수관 누수 확인 요청드립니다.
010-7788-1209`;

    const parsed = parseKoreanAddressSms(sms);
    expect(parsed.hasAddressConfidence).toBe(true);
    expect(parsed.address).toBe('서울시 서초구 반포대로 22길 45 1층 상가');
    expect(parsed.phoneInBody).toBe('010-7788-1209');
    expect(parsed.symptom).toContain('세면대 배수관 누수');
  });

  it('detects informal Korean apartment/district addresses without 시/도 and filters bank/auth SMS', () => {
    expect(parseKoreanAddressSms('분당 정자동 파크뷰 601동 1203호 싱크대 막힘').hasAddressConfidence).toBe(
      true,
    );
    expect(parseKoreanAddressSms('강남구 역삼동 현대빌라 302호').hasAddressConfidence).toBe(true);
    expect(parseKoreanAddressSms('잠실 리센츠 205-1402 변기 막힘').hasAddressConfidence).toBe(true);
    expect(parseKoreanAddressSms('역삼동724-12 1층 상가').hasAddressConfidence).toBe(true);

    const rcsScreenshot = parseKoreanAddressSms('송파구 신천동 1차 장미아파트\n8동 908호');
    expect(rcsScreenshot.hasAddressConfidence).toBe(true);
    expect(rcsScreenshot.address).toBe('송파구 신천동 1차 장미아파트 8동 908호');

    // Should NOT treat verification/card SMS as an address
    expect(
      parseKoreanAddressSms('[Web발신] 인증번호 [482910] 본인확인 입력').hasAddressConfidence,
    ).toBe(false);
    expect(
      parseKoreanAddressSms('신한체크카드 승인금액 15,000원 강남역점').hasAddressConfidence,
    ).toBe(false);
  });

  it('strictly matches only same phone or contact name, groups duplicate calls, and isolates standalone SMS', () => {
    const t1602 = new Date('2026-12-02T16:02:00+09:00').getTime();
    const t1603 = new Date('2026-12-02T16:03:00+09:00').getTime();
    const t1700 = new Date('2026-12-02T17:00:00+09:00').getTime();
    const t1738 = new Date('2026-12-02T17:38:00+09:00').getTime();
    const t1751 = new Date('2026-12-02T17:51:00+09:00').getTime();

    const calls: CallLogEntry[] = [
      {
        id: 'c_fam_1',
        phoneNumber: '010-6661-7109',
        normalizedPhone: '01066617109',
        contactName: '제수씨제수씨',
        callType: 'outgoing',
        timestamp: t1602,
        durationSeconds: 0,
      },
      {
        id: 'c_fam_2',
        phoneNumber: '010-6661-7109',
        normalizedPhone: '01066617109',
        contactName: '제수씨제수씨',
        callType: 'outgoing',
        timestamp: t1603,
        durationSeconds: 0,
      },
      {
        id: 'c_cust',
        phoneNumber: '010-1111-2222',
        normalizedPhone: '01011112222',
        contactName: '태안고객',
        callType: 'incoming',
        timestamp: t1700,
        durationSeconds: 8,
      },
    ];

    const smsList: SmsEntry[] = [
      {
        id: 's_taean',
        phoneNumber: '010-1111-2222',
        normalizedPhone: '01011112222',
        body: '태안군 태안읍 태안동 태안아파트 102동 301호',
        timestamp: t1738,
        source: 'rcs_notif',
      },
      {
        id: 's_misa',
        phoneNumber: '010-9999-8888', // Different phone that never called!
        normalizedPhone: '01099998888',
        body: '미사대로 550 1층 테스트중',
        timestamp: t1751,
        source: 'rcs_db',
      },
    ];

    // 1. Same-day duplicate calls to 제수씨제수씨 are grouped into ONE item with callCount = 2
    const grouped = groupCallsByPhoneAndDay(calls);
    expect(grouped).toHaveLength(2);
    const famGroup = grouped.find((g) => g.call.normalizedPhone === '01066617109');
    expect(famGroup?.callCount).toBe(2);

    // 2. Strict matching: 태안고객 matches 태안아파트, 제수씨제수씨 MUST NOT match 미사대로!
    const matched = matchCallsWithSms(calls, smsList, []);
    const custMatch = matched.find((m) => m.call.normalizedPhone === '01011112222');
    const famMatch = matched.find((m) => m.call.normalizedPhone === '01066617109');

    expect(custMatch?.matchedSms?.id).toBe('s_taean');
    expect(custMatch?.matchReason).toBe('same_phone');
    expect(custMatch?.parsedSms?.address).toContain('태안아파트 102동 301호');

    expect(famMatch?.matchedSms).toBeUndefined();
    expect(famMatch?.parsedSms).toBeUndefined();

    // 3. Unmatched address SMS (미사대로 550 1층 테스트중) appears cleanly in standalone list
    const standalone = findStandaloneAddressSms(smsList, matched, []);
    expect(standalone).toHaveLength(1);
    expect(standalone[0].sms.id).toBe('s_misa');
    expect(standalone[0].parsed.address).toContain('미사대로 550 1층');
  });

  it('matches RCS notification by saved contact name when phone digits are absent', () => {
    const t1 = new Date('2026-12-02T14:58:00+09:00').getTime();
    const t2 = new Date('2026-12-02T15:09:00+09:00').getTime();

    const calls: CallLogEntry[] = [
      {
        id: 'c_gw',
        phoneNumber: '010-7272-5908',
        normalizedPhone: '01072725908',
        contactName: '유기용 광주방수',
        callType: 'incoming',
        timestamp: t1,
        durationSeconds: 30,
      },
    ];

    const smsList: SmsEntry[] = [
      {
        id: 's_gw',
        phoneNumber: '유기용 광주방수',
        normalizedPhone: '',
        senderName: '유기용 광주방수',
        body: '송파구 신천동 1차 장미아파트\n8동 908호',
        timestamp: t2,
        source: 'rcs_notif',
      },
    ];

    const matched = matchCallsWithSms(calls, smsList, []);
    expect(matched[0].matchedSms?.id).toBe('s_gw');
    expect(matched[0].matchReason).toBe('same_contact_name');
    expect(matched[0].parsedSms?.address).toBe('송파구 신천동 1차 장미아파트 8동 908호');
  });
});

describe('finance, settlements, and stats', () => {
  const tech: Technician = {
    id: 't1',
    name: '김철수',
    phone: '010-5555-6666',
    region: '강남',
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
      settlementStatus: 'paid',
      settledAt: new Date('2026-12-02T10:00:00+09:00').getTime(),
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
      settlementStatus: 'unpaid',
      memo: '',
    },
    {
      id: 'o3',
      createdAt: new Date('2026-12-02T15:00:00+09:00').getTime(),
      updatedAt: new Date('2026-12-02T15:10:00+09:00').getTime(),
      customerPhone: '010-3333-4444',
      normalizedPhone: '01033334444',
      customerName: '취소고객',
      address: '서울시 송파구 문정동 3-3',
      doorCode: '',
      symptom: '단순 취소',
      dispatchType: 'direct',
      status: 'cancelled',
      workAmount: 100000,
      expenseAmount: 0,
      commissionMode: 'percent',
      commissionRate: 0,
      commissionAmount: 0,
      paymentMethod: 'unassigned',
      settlementStatus: 'unpaid',
      memo: '',
    },
  ];

  it('calculates commissions, net revenue, and receivables accurately', () => {
    expect(calculateCommission(150000, 'percent', 30)).toBe(45000);
    expect(calculateCommission(150000, 'fixed', 40000)).toBe(40000);

    expect(getMyNetRevenue(orders[0])).toBe(180000);
    expect(getMyNetRevenue(orders[1])).toBe(45000);
    expect(getMyNetRevenue(orders[2])).toBe(0);

    expect(getReceivableAmount(orders[0])).toBe(0);
    expect(getReceivableAmount(orders[1])).toBe(45000);
    expect(getReceivableAmount(orders[2])).toBe(0);
  });

  it('summarizes monthly stats and technician settlements', () => {
    const summary = summarizeOrders(orders);
    expect(summary.activeOrders).toBe(2);
    expect(summary.cancelledOrders).toBe(1);
    expect(summary.directRevenue).toBe(180000);
    expect(summary.kakaoCommissionRevenue).toBe(45000);
    expect(summary.totalMyRevenue).toBe(225000);
    expect(summary.unpaidAmount).toBe(45000);
    expect(summary.unpaidCount).toBe(1);

    const daily = buildDailyStatsForMonth(orders, '2026-12');
    const dec2 = daily.find((d) => d.dateKey === '2026-12-02');
    expect(dec2?.orderCount).toBe(2);
    expect(dec2?.directRevenue).toBe(180000);
    expect(dec2?.kakaoRevenue).toBe(45000);

    const techSummaries = summarizeTechnicianSettlements([tech], orders);
    expect(techSummaries[0].totalOrders).toBe(1);
    expect(techSummaries[0].unpaidCommission).toBe(45000);
    expect(techSummaries[0].unpaidOrderIds).toEqual(['o2']);
  });

  it('formats KakaoTalk dispatch & settlement messages', () => {
    const dispatchMsg = buildKakaoDispatchMessage(orders[0], DEFAULT_TEMPLATE_SETTINGS, '김철수');
    expect(dispatchMsg).toContain('[오더 배정] (김철수 기사님)');
    expect(dispatchMsg).toContain('010-1111-2222');
    expect(dispatchMsg).toContain('서울시 강남구 역삼동 1-1');
    expect(dispatchMsg).toContain('#1234');

    const settleMsg = buildTechnicianSettlementMessage(tech, [orders[1]]);
    expect(settleMsg).toContain('김철수 기사님');
    expect(settleMsg).toContain('45,000원');
  });

  it('exports UTF-8 BOM CSV and round-trips JSON backups safely', () => {
    const csv = exportOrdersToCsv(orders, [tech]);
    expect(csv.startsWith('\uFEFF')).toBe(true);
    expect(csv).toContain('접수시각,상태,배정구분');
    expect(csv).toContain('김철수');
    expect(csv).toContain('직접출동');

    const json = createJsonBackup(orders, [tech], DEFAULT_TEMPLATE_SETTINGS);
    const restored = parseJsonBackup(json);
    expect(restored.orders).toHaveLength(3);
    expect(restored.technicians).toHaveLength(1);
    expect(restored.settings.header).toBe(DEFAULT_TEMPLATE_SETTINGS.header);

    expect(() => parseJsonBackup('not-json')).toThrow();
    expect(() => parseJsonBackup('{}')).toThrow();
  });
});
