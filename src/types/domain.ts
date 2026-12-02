export type DispatchType = 'undecided' | 'direct' | 'kakao';

export type OrderStatus =
  | 'pending_decision'
  | 'scheduled'
  | 'in_progress'
  | 'completed'
  | 'cancelled';

export type PaymentMethod = 'transfer' | 'cash' | 'card' | 'unassigned';

export type ReceiptType = 'none' | 'cash_receipt' | 'tax_invoice';

export type SettlementStatus = 'unpaid' | 'paid';

export type CommissionMode = 'percent' | 'fixed';

export type CallType = 'incoming' | 'outgoing' | 'missed' | 'rejected';

export type SmsSource = 'sms' | 'mms' | 'rcs_db' | 'rcs_notif';

export interface Technician {
  id: string;
  name: string;
  phone: string;
  region: string;
  defaultCommissionMode: CommissionMode;
  defaultCommissionValue: number; // percent (e.g. 30) or fixed KRW (e.g. 30000)
  memo: string;
  active: boolean;
  createdAt: number;
}

export interface CallLogEntry {
  id: string;
  phoneNumber: string;
  normalizedPhone: string;
  contactName?: string;
  callType: CallType;
  timestamp: number;
  durationSeconds: number;
}

export interface SmsEntry {
  id: string;
  phoneNumber: string;
  normalizedPhone: string;
  senderName?: string;
  body: string;
  timestamp: number;
  source?: SmsSource;
}

export interface ParsedSmsInfo {
  address: string;
  doorCode: string;
  phoneInBody: string;
  symptom: string;
  hasAddressConfidence: boolean;
}

export interface EnrichedSmsItem {
  sms: SmsEntry;
  parsed: ParsedSmsInfo;
  isNoise: boolean;
  relatedCall?: CallLogEntry;
  resolvedPhone: string;
  resolvedNormalizedPhone: string;
  resolvedName: string;
  existingOrderCount: number;
  alreadyLinkedOrderId?: string;
}

export interface OrderRecord {
  id: string;
  createdAt: number;
  updatedAt: number;
  callTimestamp?: number;
  scheduledAt?: number;
  sourceCallId?: string;
  sourceSmsId?: string;
  customerPhone: string;
  normalizedPhone: string;
  customerName: string;
  address: string;
  doorCode: string;
  symptom: string;
  rawSmsBody?: string;
  dispatchType: DispatchType;
  technicianId?: string;
  technicianNameSnapshot?: string;
  dispatchedAt?: number;
  status: OrderStatus;
  workAmount: number;
  expenseAmount: number;
  commissionMode: CommissionMode;
  commissionRate: number;
  commissionAmount: number;
  paymentMethod: PaymentMethod;
  receiptType: ReceiptType;
  receiptIssued: boolean;
  settlementStatus: SettlementStatus;
  settledAt?: number;
  memo: string;
}

export interface DispatchTemplateSettings {
  header: string;
  footer: string;
  includePhone: boolean;
  includeDoorCode: boolean;
  includeScheduledTime: boolean;
  includeReceivedTime: boolean;
  includeMemo: boolean;
}

export interface AppDataBackup {
  schemaVersion: number;
  exportedAt: string;
  orders: OrderRecord[];
  technicians: Technician[];
  settings: DispatchTemplateSettings;
}

export const SYMPTOM_PRESETS: string[] = [
  '싱크대 막힘',
  '변기 막힘',
  '하수구 역류',
  '누수/방수',
  '고압세척',
  '내시경 점검',
  '세면대/욕실',
  '악취/트랩',
];

export const ORDER_STATUS_LABELS: Record<OrderStatus, string> = {
  pending_decision: '결정 대기',
  scheduled: '방문 예정',
  in_progress: '진행중',
  completed: '완료',
  cancelled: '취소',
};

export const DISPATCH_TYPE_LABELS: Record<DispatchType, string> = {
  undecided: '결정 대기',
  direct: '직접 출동',
  kakao: '카톡 배차',
};

export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  transfer: '계좌이체',
  cash: '현금',
  card: '카드',
  unassigned: '미정',
};

export const RECEIPT_TYPE_LABELS: Record<ReceiptType, string> = {
  none: '미발행',
  cash_receipt: '현금영수증',
  tax_invoice: '세금계산서',
};

export const SETTLEMENT_STATUS_LABELS: Record<SettlementStatus, string> = {
  unpaid: '미정산',
  paid: '정산완료',
};

export const DEFAULT_TEMPLATE_SETTINGS: DispatchTemplateSettings = {
  header: '[오더 배정]',
  footer: '※ 출발/도착 전 고객님께 연락 부탁드립니다.',
  includePhone: true,
  includeDoorCode: true,
  includeScheduledTime: true,
  includeReceivedTime: false,
  includeMemo: true,
};
