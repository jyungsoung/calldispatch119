import {
  AppDataBackup,
  DEFAULT_TEMPLATE_SETTINGS,
  DISPATCH_TYPE_LABELS,
  DispatchTemplateSettings,
  ORDER_STATUS_LABELS,
  OrderRecord,
  PAYMENT_METHOD_LABELS,
  SETTLEMENT_STATUS_LABELS,
  Technician,
} from '../types/domain';
import { getMyNetRevenue } from './finance';

export const BACKUP_SCHEMA_VERSION = 1;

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
    '접수시각',
    '상태',
    '배정구분',
    '담당기사',
    '고객연락처',
    '고객명',
    '현장주소',
    '현관비번',
    '증상/내용',
    '작업금액',
    '경비(직접)',
    '오더수수료',
    '내순수익',
    '결제방식',
    '정산상태',
    '카톡배정시각',
    '정산완료시각',
    '메모',
  ];

  const rows = orders.map((o) => {
    const techName =
      o.dispatchType === 'direct'
        ? '직접출동'
        : (o.technicianId ? techMap.get(o.technicianId) : undefined) ||
          o.technicianNameSnapshot ||
          '미지정';

    return [
      formatFullDateTime(o.createdAt),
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
      SETTLEMENT_STATUS_LABELS[o.settlementStatus],
      formatFullDateTime(o.dispatchedAt),
      formatFullDateTime(o.settledAt),
      o.memo,
    ].map(escapeCsvCell);
  });

  const csvBody = [headers.map(escapeCsvCell).join(','), ...rows.map((r) => r.join(','))].join(
    '\r\n',
  );
  // Prepend UTF-8 BOM so Korean opens cleanly in Microsoft Excel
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
    schemaVersion: typeof data.schemaVersion === 'number' ? data.schemaVersion : 1,
    exportedAt: typeof data.exportedAt === 'string' ? data.exportedAt : new Date().toISOString(),
    orders: data.orders,
    technicians: data.technicians,
    settings: {
      ...DEFAULT_TEMPLATE_SETTINGS,
      ...(data.settings ?? {}),
    },
  };
}
