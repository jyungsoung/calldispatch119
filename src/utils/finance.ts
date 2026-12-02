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
 * - Cancelled or undecided: 0 (until decided/worked)
 * - Direct dispatch: workAmount - expenseAmount
 * - Kakao dispatch: commissionAmount (referral/order fee)
 */
export function getMyNetRevenue(order: OrderRecord): number {
  if (order.status === 'cancelled') return 0;
  if (order.dispatchType === 'direct') {
    return Math.max(0, (order.workAmount || 0) - (order.expenseAmount || 0));
  }
  if (order.dispatchType === 'kakao') {
    return Math.max(0, order.commissionAmount || 0);
  }
  return 0;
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
  if (order.dispatchType === 'kakao') {
    return Math.max(0, order.commissionAmount || 0);
  }
  return 0;
}

export interface PeriodSummary {
  totalOrders: number;
  activeOrders: number;
  pendingDecisionOrders: number;
  completedOrders: number;
  cancelledOrders: number;
  directCount: number;
  kakaoCount: number;
  directRevenue: number;
  kakaoCommissionRevenue: number;
  totalMyRevenue: number;
  totalWorkVolume: number;
  customerUnpaidAmount: number;
  customerUnpaidCount: number;
  techUnpaidAmount: number;
  techUnpaidCount: number;
  unpaidAmount: number;
  unpaidCount: number;
  unissuedReceiptCount: number;
}

export function summarizeOrders(orders: OrderRecord[]): PeriodSummary {
  let activeOrders = 0;
  let pendingDecisionOrders = 0;
  let completedOrders = 0;
  let cancelledOrders = 0;
  let directCount = 0;
  let kakaoCount = 0;
  let directRevenue = 0;
  let kakaoCommissionRevenue = 0;
  let totalWorkVolume = 0;
  let customerUnpaidAmount = 0;
  let customerUnpaidCount = 0;
  let techUnpaidAmount = 0;
  let techUnpaidCount = 0;
  let unissuedReceiptCount = 0;

  for (const order of orders) {
    if (order.status === 'cancelled') {
      cancelledOrders++;
      continue;
    }

    activeOrders++;
    if (order.status === 'pending_decision' || order.dispatchType === 'undecided') {
      pendingDecisionOrders++;
    }
    if (order.status === 'completed') completedOrders++;

    totalWorkVolume += order.workAmount || 0;

    if (order.dispatchType === 'direct') {
      directCount++;
      directRevenue += getMyNetRevenue(order);
    } else if (order.dispatchType === 'kakao') {
      kakaoCount++;
      kakaoCommissionRevenue += getMyNetRevenue(order);
    }

    const receivable = getReceivableAmount(order);
    if (receivable > 0) {
      if (order.dispatchType === 'direct') {
        customerUnpaidAmount += receivable;
        customerUnpaidCount++;
      } else if (order.dispatchType === 'kakao') {
        techUnpaidAmount += receivable;
        techUnpaidCount++;
      }
    }

    if (order.receiptType !== 'none' && !order.receiptIssued) {
      unissuedReceiptCount++;
    }
  }

  return {
    totalOrders: orders.length,
    activeOrders,
    pendingDecisionOrders,
    completedOrders,
    cancelledOrders,
    directCount,
    kakaoCount,
    directRevenue,
    kakaoCommissionRevenue,
    totalMyRevenue: directRevenue + kakaoCommissionRevenue,
    totalWorkVolume,
    customerUnpaidAmount,
    customerUnpaidCount,
    techUnpaidAmount,
    techUnpaidCount,
    unpaidAmount: customerUnpaidAmount + techUnpaidAmount,
    unpaidCount: customerUnpaidCount + techUnpaidCount,
    unissuedReceiptCount,
  };
}

export interface DailyStat {
  dateKey: string; // YYYY-MM-DD
  dayLabel: string; // N일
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
    } else if (order.dispatchType === 'kakao') {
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
