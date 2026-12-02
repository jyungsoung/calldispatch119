import { DispatchTemplateSettings, OrderRecord, Technician } from '../types/domain';
import { formatKRW } from './finance';

export function formatShortDateTime(ts: number): string {
  const d = new Date(ts);
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const mi = String(d.getMinutes()).padStart(2, '0');
  return `${mm}/${dd} ${hh}:${mi}`;
}

/**
 * Generates a clean KakaoTalk-ready dispatch message for a technician.
 */
export function buildKakaoDispatchMessage(
  order: Pick<
    OrderRecord,
    'customerPhone' | 'customerName' | 'address' | 'doorCode' | 'symptom' | 'createdAt' | 'memo'
  >,
  settings: DispatchTemplateSettings,
  technicianName?: string,
): string {
  const lines: string[] = [];

  if (settings.header.trim()) {
    lines.push(
      technicianName
        ? `${settings.header.trim()} (${technicianName} 기사님)`
        : settings.header.trim(),
    );
  }

  if (settings.includePhone && order.customerPhone) {
    const nameSuffix = order.customerName ? ` (${order.customerName})` : '';
    lines.push(`■ 고객연락처: ${order.customerPhone}${nameSuffix}`);
  }

  lines.push(`■ 현장주소: ${order.address || '(주소 미입력)'}`);

  if (settings.includeDoorCode && order.doorCode) {
    lines.push(`■ 현관비번: ${order.doorCode}`);
  }

  if (order.symptom) {
    lines.push(`■ 증상/내용: ${order.symptom}`);
  }

  if (settings.includeReceivedTime) {
    lines.push(`■ 접수시각: ${formatShortDateTime(order.createdAt)}`);
  }

  if (settings.includeMemo && order.memo) {
    lines.push(`■ 비고: ${order.memo}`);
  }

  if (settings.footer.trim()) {
    lines.push(settings.footer.trim());
  }

  return lines.join('\n');
}

/**
 * Generates a KakaoTalk-ready settlement summary message for a technician's unpaid orders.
 */
export function buildTechnicianSettlementMessage(
  technician: Technician,
  unpaidOrders: OrderRecord[],
): string {
  const totalCommission = unpaidOrders.reduce((acc, o) => acc + (o.commissionAmount || 0), 0);
  const lines: string[] = [
    `[정산 내역 안내 - ${technician.name} 기사님]`,
    `미정산 오더 총 ${unpaidOrders.length}건`,
    '------------------------',
  ];

  for (const o of unpaidOrders) {
    const dt = formatShortDateTime(o.createdAt);
    const addrShort = o.address.length > 22 ? `${o.address.slice(0, 22)}...` : o.address;
    lines.push(
      `• ${dt} | ${addrShort || '주소미입력'} | 작업 ${formatKRW(o.workAmount)} / 수수료 ${formatKRW(o.commissionAmount)}`,
    );
  }

  lines.push('------------------------');
  lines.push(`■ 총 정산 수수료: ${formatKRW(totalCommission)}`);
  lines.push('확인 후 입금 부탁드립니다. 감사합니다!');

  return lines.join('\n');
}
