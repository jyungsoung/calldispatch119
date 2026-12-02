import {
  DEFAULT_TEMPLATE_SETTINGS,
  DispatchTemplateSettings,
  OrderRecord,
  Technician,
} from '../types/domain';

const KEYS = {
  ORDERS: 'drain119_orders_v1',
  TECHNICIANS: 'drain119_technicians_v1',
  SETTINGS: 'drain119_settings_v1',
};

function safeReadJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function loadOrders(): OrderRecord[] {
  return safeReadJson<OrderRecord[]>(KEYS.ORDERS, []);
}

export function saveOrders(orders: OrderRecord[]): void {
  localStorage.setItem(KEYS.ORDERS, JSON.stringify(orders));
}

export function loadTechnicians(): Technician[] {
  return safeReadJson<Technician[]>(KEYS.TECHNICIANS, []);
}

export function saveTechnicians(technicians: Technician[]): void {
  localStorage.setItem(KEYS.TECHNICIANS, JSON.stringify(technicians));
}

export function loadSettings(): DispatchTemplateSettings {
  const saved = safeReadJson<Partial<DispatchTemplateSettings>>(KEYS.SETTINGS, {});
  return {
    ...DEFAULT_TEMPLATE_SETTINGS,
    ...saved,
  };
}

export function saveSettings(settings: DispatchTemplateSettings): void {
  localStorage.setItem(KEYS.SETTINGS, JSON.stringify(settings));
}

export function generateId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${Date.now().toString(36)}_${rand}`;
}

export function createDemoData(): { orders: OrderRecord[]; technicians: Technician[] } {
  const now = Date.now();
  const hour = 60 * 60 * 1000;
  const day = 24 * hour;

  const tech1: Technician = {
    id: 'tech_demo_kim',
    name: '김철수',
    phone: '010-5512-8831',
    region: '강남·서초·송파',
    defaultCommissionMode: 'percent',
    defaultCommissionValue: 30,
    memo: '고압세척 장비 보유, 야간 출동 가능',
    active: true,
    createdAt: now - 30 * day,
  };

  const tech2: Technician = {
    id: 'tech_demo_park',
    name: '박영호',
    phone: '010-7741-2904',
    region: '분당·수지·용인',
    defaultCommissionMode: 'fixed',
    defaultCommissionValue: 40000,
    memo: '배관 내시경 보유, 정산 빠름',
    active: true,
    createdAt: now - 20 * day,
  };

  const orders: OrderRecord[] = [
    {
      id: 'ord_demo_1',
      createdAt: now - 2 * hour,
      updatedAt: now - 1 * hour,
      callTimestamp: now - 2 * hour - 5 * 60 * 1000,
      customerPhone: '010-3829-1142',
      normalizedPhone: '01038291142',
      customerName: '이민정 고객님',
      address: '서울시 강남구 역삼동 724-12 현대빌라 302호',
      doorCode: '#2480*',
      symptom: '주방 싱크대 하수구 막힘 및 역류',
      rawSmsBody: '서울시 강남구 역삼동 724-12 현대빌라 302호\n현관 비번 #2480*\n싱크대 물이 전혀 안 내려가고 역류합니다',
      dispatchType: 'direct',
      status: 'completed',
      workAmount: 180000,
      expenseAmount: 15000,
      commissionMode: 'percent',
      commissionRate: 0,
      commissionAmount: 0,
      paymentMethod: 'transfer',
      settlementStatus: 'paid',
      settledAt: now - 30 * 60 * 1000,
      memo: '전동 스프링 + 석션 작업 완료, 재발 방지 안내함',
    },
    {
      id: 'ord_demo_2',
      createdAt: now - 5 * hour,
      updatedAt: now - 4 * hour,
      callTimestamp: now - 5 * hour - 3 * 60 * 1000,
      customerPhone: '010-9104-6523',
      normalizedPhone: '01091046523',
      customerName: '',
      address: '서울시 송파구 잠실동 212-8 리센츠 205동 1402호',
      doorCode: '종 1402*1234',
      symptom: '화장실 변기 막힘, 오늘 오후 방문 희망',
      rawSmsBody: '송파구 잠실동 212-8 리센츠 205동 1402호 입니다. 현관 종 1402*1234 변기가 막혔어요',
      dispatchType: 'kakao',
      technicianId: tech1.id,
      technicianNameSnapshot: tech1.name,
      dispatchedAt: now - 4.8 * hour,
      status: 'completed',
      workAmount: 150000,
      expenseAmount: 0,
      commissionMode: 'percent',
      commissionRate: 30,
      commissionAmount: 45000,
      paymentMethod: 'transfer',
      settlementStatus: 'unpaid',
      memo: '김철수 기사님 작업 완료 보고 받음 (수수료 입금 대기)',
    },
    {
      id: 'ord_demo_3',
      createdAt: now - 1 * day - 2 * hour,
      updatedAt: now - 1 * day,
      customerPhone: '010-6620-4198',
      normalizedPhone: '01066204198',
      customerName: '분당 카페 사장님',
      address: '경기도 성남시 분당구 정자동 178-1 상가 1층 104호',
      doorCode: '',
      symptom: '매장 주방 배관 고압세척 요청',
      dispatchType: 'kakao',
      technicianId: tech2.id,
      technicianNameSnapshot: tech2.name,
      dispatchedAt: now - 1 * day - 1.8 * hour,
      status: 'completed',
      workAmount: 350000,
      expenseAmount: 0,
      commissionMode: 'fixed',
      commissionRate: 0,
      commissionAmount: 40000,
      paymentMethod: 'transfer',
      settlementStatus: 'unpaid',
      memo: '정액 오더비 4만원 약정',
    },
    {
      id: 'ord_demo_4',
      createdAt: now - 2 * day,
      updatedAt: now - 2 * day + 2 * hour,
      customerPhone: '010-4478-9021',
      normalizedPhone: '01044789021',
      customerName: '',
      address: '서울시 서초구 서초동 1542-5 대우빌딩 지하1층 식당',
      doorCode: '',
      symptom: '우수관 역류 및 악취 점검',
      dispatchType: 'direct',
      status: 'completed',
      workAmount: 250000,
      expenseAmount: 20000,
      commissionMode: 'percent',
      commissionRate: 0,
      commissionAmount: 0,
      paymentMethod: 'card',
      settlementStatus: 'paid',
      settledAt: now - 2 * day + 2 * hour,
      memo: '카드 단말기 결제 완료',
    },
  ];

  return { orders, technicians: [tech1, tech2] };
}
