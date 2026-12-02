import {
  AppDataBackup,
  DEFAULT_TEMPLATE_SETTINGS,
  DISPATCH_TYPE_LABELS,
  DispatchTemplateSettings,
  ORDER_STATUS_LABELS,
  OrderRecord,
  OrderStatus,
  PAYMENT_METHOD_LABELS,
  RECEIPT_TYPE_LABELS,
  SETTLEMENT_STATUS_LABELS,
  Technician,
} from '../types/domain';
import { getMyNetRevenue } from './finance';

export const BACKUP_SCHEMA_VERSION = 2;

/**
 * Migrates v1 OrderRecords cleanly into v2 schema with zero data loss.
 */
export function migrateOrderRecord(raw: Record<string, unknown>): OrderRecord {
  const legacyStatus = String(raw.status ?? 'pending_decision');
  let status: OrderStatus;
  if (legacyStatus === 'received') {
    status = 'pending_decision';
  } else if (legacyStatus === 'dispatched') {
    status = 'scheduled';
  } else if (
    legacyStatus === 'pending_decision' ||
    legacyStatus === 'scheduled' ||
    legacyStatus === 'in_progress' ||
    legacyStatus === 'completed' ||
    legacyStatus === 'cancelled'
  ) {
    status = legacyStatus;
  } else {
    status = 'pending_decision';
  }

  const rawDispatch = String(raw.dispatchType ?? 'undecided');
  const dispatchType =
    rawDispatch === 'direct' || rawDispatch === 'kakao' || rawDispatch === 'undecided'
      ? rawDispatch
      : 'undecided';

  const rawReceipt = String(raw.receiptType ?? 'none');
  const receiptType =
    rawReceipt === 'cash_receipt' || rawReceipt === 'tax_invoice' ? rawReceipt : 'none';

  return {
    id: String(raw.id ?? ''),
    createdAt: Number(raw.createdAt ?? Date.now()),
    updatedAt: Number(raw.updatedAt ?? Date.now()),
    callTimestamp: typeof raw.callTimestamp === 'number' ? raw.callTimestamp : undefined,
    scheduledAt: typeof raw.scheduledAt === 'number' ? raw.scheduledAt : undefined,
    sourceCallId: typeof raw.sourceCallId === 'string' ? raw.sourceCallId : undefined,
    sourceSmsId: typeof raw.sourceSmsId === 'string' ? raw.sourceSmsId : undefined,
    customerPhone: String(raw.customerPhone ?? ''),
    normalizedPhone: String(raw.normalizedPhone ?? ''),
    customerName: String(raw.customerName ?? ''),
    address: String(raw.address ?? ''),
    doorCode: String(raw.doorCode ?? ''),
    symptom: String(raw.symptom ?? ''),
    rawSmsBody: typeof raw.rawSmsBody === 'string' ? raw.rawSmsBody : undefined,
    dispatchType,
    technicianId: typeof raw.technicianId === 'string' ? raw.technicianId : undefined,
    technicianNameSnapshot:
      typeof raw.technicianNameSnapshot === 'string' ? raw.technicianNameSnapshot : undefined,
    dispatchedAt: typeof raw.dispatchedAt === 'number' ? raw.dispatchedAt : undefined,
    status,
    workAmount: Number(raw.workAmount ?? 0),
    expenseAmount: Number(raw.expenseAmount ?? 0),
    commissionMode: raw.commissionMode === 'fixed' ? 'fixed' : 'percent',
    commissionRate: Number(raw.commissionRate ?? 0),
    commissionAmount: Number(raw.commissionAmount ?? 0),
    paymentMethod:
      raw.paymentMethod === 'cash' ||
      raw.paymentMethod === 'card' ||
      raw.paymentMethod === 'unassigned'
        ? raw.paymentMethod
        : 'transfer',
    receiptType,
    receiptIssued: Boolean(raw.receiptIssued),
    settlementStatus: raw.settlementStatus === 'paid' ? 'paid' : 'unpaid',
    settledAt: typeof raw.settledAt === 'number' ? raw.settledAt : undefined,
    memo: String(raw.memo ?? ''),
  };
}

function escapeCsvCell(value: string | number | undefined | null): string {
  const str = String(value ?? '');
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function formatFullDateTime(ts?: number): string {
  if (!ts) return '';
  const d = new Date(ts);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const mi = String(d.getMinutes()).padStart(2, '0');
  return `${y}-${m}-${day} ${hh}:${mi}`;
}

/**
 * Generates an Excel-compatible UTF-8 BOM CSV string for all order records.
 */
export function exportOrdersToCsv(orders: OrderRecord[], technicians: Technician[]): string {
  const techMap = new Map(technicians.map((t) => [t.id, t.name]));

  const headers = [
    '등록시각',
    '방문약속일시',
    '상태',
    '배정구분',
    '담당기사',
    '고객연락처',
    '고객명/거래처',
    '현장주소',
    '현관비번',
    '증상/작업내용',
    '작업금액',
    '경비(직접)',
    '오더수수료',
    '내순수익',
    '결제방식',
    '증빙구분',
    '증빙발행여부',
    '정산상태',
    '카톡배정시각',
    '정산완료시각',
    '메모',
  ];

  const rows = orders.map((o) => {
    const techName =
      o.dispatchType === 'direct'
        ? '직접출동'
        : o.dispatchType === 'undecided'
          ? '미정'
          : (o.technicianId ? techMap.get(o.technicianId) : undefined) ||
            o.technicianNameSnapshot ||
            '미지정';

    return [
      formatFullDateTime(o.createdAt),
      formatFullDateTime(o.scheduledAt),
      ORDER_STATUS_LABELS[o.status],
      DISPATCH_TYPE_LABELS[o.dispatchType],
      techName,
      o.customerPhone,
      o.customerName,
      o.address,
      o.doorCode,
      o.symptom,
      o.workAmount,
      o.expenseAmount,
      o.commissionAmount,
      getMyNetRevenue(o),
      PAYMENT_METHOD_LABELS[o.paymentMethod],
      RECEIPT_TYPE_LABELS[o.receiptType],
      o.receiptType === 'none' ? '-' : o.receiptIssued ? '발행완료' : '미발행',
      SETTLEMENT_STATUS_LABELS[o.settlementStatus],
      formatFullDateTime(o.dispatchedAt),
      formatFullDateTime(o.settledAt),
      o.memo,
    ].map(escapeCsvCell);
  });

  const csvBody = [headers.map(escapeCsvCell).join(','), ...rows.map((r) => r.join(','))].join(
    '\r\n',
  );
  return '\uFEFF' + csvBody;
}

export function createJsonBackup(
  orders: OrderRecord[],
  technicians: Technician[],
  settings: DispatchTemplateSettings,
): string {
  const payload: AppDataBackup = {
    schemaVersion: BACKUP_SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    orders,
    technicians,
    settings,
  };
  return JSON.stringify(payload, null, 2);
}

export function parseJsonBackup(rawJson: string): AppDataBackup {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    throw new Error('올바른 JSON 백업 파일이 아닙니다.');
  }

  if (!parsed || typeof parsed !== 'object') {
    throw new Error('백업 데이터 형식이 올바르지 않습니다.');
  }

  const data = parsed as Partial<AppDataBackup>;
  if (!Array.isArray(data.orders) || !Array.isArray(data.technicians)) {
    throw new Error('백업 파일에 오더 또는 기사님 목록이 누락되었습니다.');
  }

  return {
    schemaVersion: BACKUP_SCHEMA_VERSION,
    exportedAt: typeof data.exportedAt === 'string' ? data.exportedAt : new Date().toISOString(),
    orders: data.orders.map((o) => migrateOrderRecord(o as unknown as Record<string, unknown>)),
    technicians: data.technicians,
    settings: {
      ...DEFAULT_TEMPLATE_SETTINGS,
      ...(data.settings ?? {}),
    },
  };
}
