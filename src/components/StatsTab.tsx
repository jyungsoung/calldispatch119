import React, { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, TrendingUp, Wrench, MessageCircle, AlertCircle } from 'lucide-react';
import { OrderRecord, Technician } from '../types/domain';
import {
  buildDailyStatsForMonth,
  formatKRW,
  summarizeOrders,
  summarizeTechnicianSettlements,
  toMonthKey,
} from '../utils/finance';

interface Props {
  orders: OrderRecord[];
  technicians: Technician[];
}

function shiftMonth(monthKey: string, delta: number): string {
  const [y, m] = monthKey.split('-').map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

export const StatsTab: React.FC<Props> = ({ orders, technicians }) => {
  const [selectedMonth, setSelectedMonth] = useState<string>(() => toMonthKey(Date.now()));

  const monthOrders = useMemo(
    () => orders.filter((o) => toMonthKey(o.createdAt) === selectedMonth),
    [orders, selectedMonth],
  );

  const summary = useMemo(() => summarizeOrders(monthOrders), [monthOrders]);
  const dailyStats = useMemo(
    () => buildDailyStatsForMonth(monthOrders, selectedMonth),
    [monthOrders, selectedMonth],
  );
  const techStats = useMemo(
    () =>
      summarizeTechnicianSettlements(technicians, monthOrders).filter((t) => t.totalOrders > 0),
    [technicians, monthOrders],
  );

  const maxDailyRevenue = useMemo(
    () => Math.max(1, ...dailyStats.map((d) => d.totalRevenue)),
    [dailyStats],
  );

  const activeDays = useMemo(() => dailyStats.filter((d) => d.orderCount > 0), [dailyStats]);

  const [year, month] = selectedMonth.split('-');

  return (
    <div className="space-y-4 pb-24">
      {/* Month Navigator */}
      <div className="flex items-center justify-between rounded-2xl bg-white border border-slate-200 px-3 py-2.5 shadow-xs">
        <button
          type="button"
          onClick={() => setSelectedMonth((m) => shiftMonth(m, -1))}
          className="rounded-xl p-2 text-slate-600 hover:bg-slate-100"
        >
          <ChevronLeft className="h-5 w-5" />
        </button>
        <div className="text-center">
          <p className="text-base font-extrabold text-slate-900">
            {year}년 {Number(month)}월 통계
          </p>
          <p className="text-[11px] text-slate-500">
            유효 오더 {summary.activeOrders}건 · 완료 {summary.completedOrders}건 (취소{' '}
            {summary.cancelledOrders}건)
          </p>
        </div>
        <button
          type="button"
          onClick={() => setSelectedMonth((m) => shiftMonth(m, 1))}
          className="rounded-xl p-2 text-slate-600 hover:bg-slate-100"
        >
          <ChevronRight className="h-5 w-5" />
        </button>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 gap-2.5">
        <div className="col-span-2 rounded-3xl bg-slate-900 p-4 text-white shadow-md">
          <div className="flex items-center gap-1.5 text-xs text-slate-400">
            <TrendingUp className="h-4 w-4 text-emerald-400" />
            이달의 총 내 수익 (직접 순수익 + 카톡 수수료)
          </div>
          <p className="mt-1 text-2xl font-extrabold">{formatKRW(summary.totalMyRevenue)}</p>
          <p className="mt-1 text-[11px] text-slate-400">
            총 작업 매출 규모: {formatKRW(summary.totalWorkVolume)}
          </p>
        </div>

        <div className="rounded-3xl border border-blue-100 bg-blue-50/70 p-3.5">
          <div className="flex items-center gap-1 text-xs font-bold text-blue-700">
            <Wrench className="h-3.5 w-3.5" /> 직접 출동
          </div>
          <p className="mt-1 text-lg font-extrabold text-slate-900">
            {formatKRW(summary.directRevenue)}
          </p>
          <p className="text-[11px] text-slate-600">{summary.directCount}건 출동</p>
        </div>

        <div className="rounded-3xl border border-amber-200/80 bg-amber-50/80 p-3.5">
          <div className="flex items-center gap-1 text-xs font-bold text-amber-800">
            <MessageCircle className="h-3.5 w-3.5" /> 카톡 오더 수수료
          </div>
          <p className="mt-1 text-lg font-extrabold text-slate-900">
            {formatKRW(summary.kakaoCommissionRevenue)}
          </p>
          <p className="text-[11px] text-slate-600">{summary.kakaoCount}건 전달</p>
        </div>

        <div className="col-span-2 grid grid-cols-2 gap-2">
          <div className="rounded-2xl border border-rose-200 bg-rose-50 px-3.5 py-3">
            <div className="flex items-center gap-1 text-[11px] font-bold text-rose-700">
              <AlertCircle className="h-3.5 w-3.5" />
              고객 미수금 (직접)
            </div>
            <p className="mt-1 text-base font-extrabold text-rose-700">
              {formatKRW(summary.customerUnpaidAmount)}
            </p>
            <p className="text-[11px] text-rose-600">{summary.customerUnpaidCount}건 미입금</p>
          </div>
          <div className="rounded-2xl border border-amber-200 bg-amber-50 px-3.5 py-3">
            <div className="flex items-center gap-1 text-[11px] font-bold text-amber-800">
              <AlertCircle className="h-3.5 w-3.5" />
              기사 미정산 수수료
            </div>
            <p className="mt-1 text-base font-extrabold text-amber-900">
              {formatKRW(summary.techUnpaidAmount)}
            </p>
            <p className="text-[11px] text-amber-700">{summary.techUnpaidCount}건 미정산</p>
          </div>
        </div>
      </div>

      {/* Daily Revenue Chart */}
      <div className="rounded-3xl border border-slate-200/80 bg-white p-4 shadow-xs">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-bold text-slate-900">일별 수익 추이</h3>
          <div className="flex items-center gap-3 text-[10px] font-semibold text-slate-500">
            <span className="flex items-center gap-1">
              <span className="h-2.5 w-2.5 rounded-xs bg-blue-500" /> 직접출동
            </span>
            <span className="flex items-center gap-1">
              <span className="h-2.5 w-2.5 rounded-xs bg-amber-400" /> 카톡수수료
            </span>
          </div>
        </div>

        {activeDays.length === 0 ? (
          <p className="py-10 text-center text-xs text-slate-400">
            이달의 매출 기록이 없습니다.
          </p>
        ) : (
          <div className="mt-4 space-y-2.5">
            {activeDays.map((day) => {
              const directPct = Math.round((day.directRevenue / maxDailyRevenue) * 100);
              const kakaoPct = Math.round((day.kakaoRevenue / maxDailyRevenue) * 100);
              return (
                <div key={day.dateKey} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-bold text-slate-700">
                      {day.dayLabel}{' '}
                      <span className="font-normal text-slate-400">({day.orderCount}건)</span>
                    </span>
                    <span className="font-extrabold text-slate-900">
                      {formatKRW(day.totalRevenue)}
                    </span>
                  </div>
                  <div className="flex h-3 w-full overflow-hidden rounded-full bg-slate-100">
                    {directPct > 0 && (
                      <div
                        className="bg-blue-500 transition-all"
                        style={{ width: `${directPct}%` }}
                      />
                    )}
                    {kakaoPct > 0 && (
                      <div
                        className="bg-amber-400 transition-all"
                        style={{ width: `${kakaoPct}%` }}
                      />
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Technician Monthly Breakdown */}
      <div className="rounded-3xl border border-slate-200/80 bg-white p-4 shadow-xs">
        <h3 className="text-sm font-bold text-slate-900">이달의 기사님별 배정 실적</h3>
        {techStats.length === 0 ? (
          <p className="py-6 text-center text-xs text-slate-400">
            이달에 기사님께 배정한 카톡 오더가 없습니다.
          </p>
        ) : (
          <div className="mt-3 divide-y divide-slate-100">
            {techStats.map((t) => (
              <div key={t.technician.id} className="flex items-center justify-between py-2.5">
                <div>
                  <p className="text-xs font-bold text-slate-900">
                    {t.technician.name} 기사님
                    <span className="ml-1.5 font-normal text-slate-500">
                      {t.totalOrders}건 (완료 {t.completedOrders}건)
                    </span>
                  </p>
                  <p className="text-[11px] text-slate-500">
                    총 작업액 {formatKRW(t.totalWorkAmount)}
                  </p>
                </div>
                <div className="text-right">
                  <p className="text-xs font-extrabold text-amber-800">
                    수수료 {formatKRW(t.totalCommission)}
                  </p>
                  {t.unpaidCommission > 0 && (
                    <p className="text-[10px] font-bold text-rose-600">
                      미정산 {formatKRW(t.unpaidCommission)}
                    </p>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
