import { CommissionMode, OrderRecord, Technician } from '../types/domain';

/**
 * Calculates commission amount based on workAmount and mode.
 */
export function calculateCommission(
  workAmount: number,
  mode: CommissionMode,
  value: number,
): number {
  const safeAmount = Math.max(0, Math.round(workAmount || 0));
  const safeValue = Math.max(0, value || 0);
  if (mode === 'fixed') {
    return Math.round(safeValue);
  }
  return Math.round((safeAmount * safeValue) / 100);
}

/**
 * Net revenue to the business owner for an order:
 * - Cancelled: 0
 * - Direct dispatch: workAmount - expenseAmount
 * - Kakao dispatch: commissionAmount (referral/order fee)
 */
export function getMyNetRevenue(order: OrderRecord): number {
  if (order.status === 'cancelled') return 0;
  if (order.dispatchType === 'direct') {
    return Math.max(0, (order.workAmount || 0) - (order.expenseAmount || 0));
  }
  return Math.max(0, order.commissionAmount || 0);
}

/**
 * Outstanding receivable amount for an order (what I still need to collect).
 */
export function getReceivableAmount(order: OrderRecord): number {
  if (order.status === 'cancelled' || order.settlementStatus === 'paid') {
    return 0;
  }
  if (order.dispatchType === 'direct') {
    return Math.max(0, order.workAmount || 0);
  }
  return Math.max(0, order.commissionAmount || 0);
}

export interface PeriodSummary {
  totalOrders: number;
  activeOrders: number;
  completedOrders: number;
  cancelledOrders: number;
  directCount: number;
  kakaoCount: number;
  directRevenue: number;
  kakaoCommissionRevenue: number;
  totalMyRevenue: number;
  totalWorkVolume: number;
  unpaidAmount: number;
  unpaidCount: number;
}

export function summarizeOrders(orders: OrderRecord[]): PeriodSummary {
  let activeOrders = 0;
  let completedOrders = 0;
  let cancelledOrders = 0;
  let directCount = 0;
  let kakaoCount = 0;
  let directRevenue = 0;
  let kakaoCommissionRevenue = 0;
  let totalWorkVolume = 0;
  let unpaidAmount = 0;
  let unpaidCount = 0;

  for (const order of orders) {
    if (order.status === 'cancelled') {
      cancelledOrders++;
      continue;
    }

    activeOrders++;
    if (order.status === 'completed') completedOrders++;

    totalWorkVolume += order.workAmount || 0;

    if (order.dispatchType === 'direct') {
      directCount++;
      directRevenue += getMyNetRevenue(order);
    } else {
      kakaoCount++;
      kakaoCommissionRevenue += getMyNetRevenue(order);
    }

    const receivable = getReceivableAmount(order);
    if (receivable > 0) {
      unpaidAmount += receivable;
      unpaidCount++;
    }
  }

  return {
    totalOrders: orders.length,
    activeOrders,
    completedOrders,
    cancelledOrders,
    directCount,
    kakaoCount,
    directRevenue,
    kakaoCommissionRevenue,
    totalMyRevenue: directRevenue + kakaoCommissionRevenue,
    totalWorkVolume,
    unpaidAmount,
    unpaidCount,
  };
}

export interface DailyStat {
  dateKey: string; // YYYY-MM-DD
  dayLabel: string; // MM/DD
  orderCount: number;
  directRevenue: number;
  kakaoRevenue: number;
  totalRevenue: number;
}

export function toDateKey(timestamp: number): string {
  const d = new Date(timestamp);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function toMonthKey(timestamp: number): string {
  const d = new Date(timestamp);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

export function buildDailyStatsForMonth(orders: OrderRecord[], monthKey: string): DailyStat[] {
  const [yStr, mStr] = monthKey.split('-');
  const year = Number(yStr);
  const month = Number(mStr);
  const daysInMonth = new Date(year, month, 0).getDate();

  const map = new Map<string, DailyStat>();
  for (let day = 1; day <= daysInMonth; day++) {
    const dd = String(day).padStart(2, '0');
    const dateKey = `${monthKey}-${dd}`;
    map.set(dateKey, {
      dateKey,
      dayLabel: `${day}일`,
      orderCount: 0,
      directRevenue: 0,
      kakaoRevenue: 0,
      totalRevenue: 0,
    });
  }

  for (const order of orders) {
    if (order.status === 'cancelled') continue;
    const dk = toDateKey(order.createdAt);
    const stat = map.get(dk);
    if (!stat) continue;
    stat.orderCount++;
    const rev = getMyNetRevenue(order);
    if (order.dispatchType === 'direct') {
      stat.directRevenue += rev;
    } else {
      stat.kakaoRevenue += rev;
    }
    stat.totalRevenue += rev;
  }

  return Array.from(map.values());
}

export interface TechnicianSettlementSummary {
  technician: Technician;
  totalOrders: number;
  completedOrders: number;
  totalWorkAmount: number;
  totalCommission: number;
  unpaidCommission: number;
  unpaidOrderIds: string[];
  paidCommission: number;
}

export function summarizeTechnicianSettlements(
  technicians: Technician[],
  orders: OrderRecord[],
): TechnicianSettlementSummary[] {
  return technicians.map((tech) => {
    const techOrders = orders.filter(
      (o) => o.dispatchType === 'kakao' && o.technicianId === tech.id && o.status !== 'cancelled',
    );
    let completedOrders = 0;
    let totalWorkAmount = 0;
    let totalCommission = 0;
    let unpaidCommission = 0;
    let paidCommission = 0;
    const unpaidOrderIds: string[] = [];

    for (const o of techOrders) {
      if (o.status === 'completed') completedOrders++;
      totalWorkAmount += o.workAmount || 0;
      const comm = o.commissionAmount || 0;
      totalCommission += comm;
      if (o.settlementStatus === 'paid') {
        paidCommission += comm;
      } else {
        unpaidCommission += comm;
        if (comm > 0) unpaidOrderIds.push(o.id);
      }
    }

    return {
      technician: tech,
      totalOrders: techOrders.length,
      completedOrders,
      totalWorkAmount,
      totalCommission,
      unpaidCommission,
      unpaidOrderIds,
      paidCommission,
    };
  });
}

export function formatKRW(amount: number): string {
  return `${Math.round(amount || 0).toLocaleString('ko-KR')}원`;
}
