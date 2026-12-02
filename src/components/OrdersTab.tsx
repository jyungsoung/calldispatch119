import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  CalendarClock,
  CheckCircle2,
  Clock,
  FileCheck2,
  KeyRound,
  MapPin,
  MessageCircle,
  Navigation,
  Phone,
  Plus,
  Search,
  Send,
  Wrench,
} from 'lucide-react';
import {
  DispatchTemplateSettings,
  ORDER_STATUS_LABELS,
  OrderRecord,
  OrderStatus,
  PAYMENT_METHOD_LABELS,
  RECEIPT_TYPE_LABELS,
  Technician,
} from '../types/domain';
import {
  formatKRW,
  getMyNetRevenue,
  getReceivableAmount,
  summarizeOrders,
  toDateKey,
} from '../utils/finance';
import {
  buildKakaoDispatchMessage,
  formatScheduleLabel,
  formatShortDateTime,
} from '../utils/kakaoFormatter';
import {
  dialCustomerPhone,
  openMapForAddress,
  shareOrderToKakaoTalk,
} from '../services/androidBridge';

type StageTab = 'pending' | 'active' | 'completed' | 'cancelled';

interface Props {
  orders: OrderRecord[];
  technicians: Technician[];
  templateSettings: DispatchTemplateSettings;
  onNewOrder: () => void;
  onEditOrder: (order: OrderRecord) => void;
  onQuickUpdateOrder: (order: OrderRecord) => void;
  onNotify: (msg: string) => void;
}

const STATUS_STYLE: Record<OrderStatus, string> = {
  pending_decision: 'bg-violet-100 text-violet-800',
  scheduled: 'bg-blue-100 text-blue-700',
  in_progress: 'bg-indigo-100 text-indigo-800',
  completed: 'bg-emerald-100 text-emerald-700',
  cancelled: 'bg-rose-100 text-rose-700 line-through',
};

export const OrdersTab: React.FC<Props> = ({
  orders,
  technicians,
  templateSettings,
  onNewOrder,
  onEditOrder,
  onQuickUpdateOrder,
  onNotify,
}) => {
  const [stageTab, setStageTab] = useState<StageTab>('pending');
  const [onlyUnpaid, setOnlyUnpaid] = useState(false);
  const [onlyUnissuedReceipt, setOnlyUnissuedReceipt] = useState(false);
  const [search, setSearch] = useState('');

  const techMap = useMemo(() => new Map(technicians.map((t) => [t.id, t])), [technicians]);

  const todayKey = toDateKey(Date.now());
  const todaySummary = useMemo(
    () => summarizeOrders(orders.filter((o) => toDateKey(o.createdAt) === todayKey)),
    [orders, todayKey],
  );
  const allSummary = useMemo(() => summarizeOrders(orders), [orders]);

  const counts = useMemo(() => {
    let pending = 0;
    let active = 0;
    let completed = 0;
    let cancelled = 0;
    for (const o of orders) {
      if (o.status === 'cancelled') cancelled++;
      else if (o.status === 'completed') completed++;
      else if (o.status === 'pending_decision' || o.dispatchType === 'undecided') pending++;
      else active++;
    }
    return { pending, active, completed, cancelled };
  }, [orders]);

  const filteredOrders = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = orders.filter((o) => {
      if (stageTab === 'pending') {
        if (o.status === 'completed' || o.status === 'cancelled') return false;
        if (o.status !== 'pending_decision' && o.dispatchType !== 'undecided') return false;
      } else if (stageTab === 'active') {
        if (o.status !== 'scheduled' && o.status !== 'in_progress') return false;
        if (o.dispatchType === 'undecided') return false;
      } else if (stageTab === 'completed') {
        if (o.status !== 'completed') return false;
      } else if (stageTab === 'cancelled') {
        if (o.status !== 'cancelled') return false;
      }

      if (onlyUnpaid && getReceivableAmount(o) <= 0) return false;
      if (onlyUnissuedReceipt && (o.receiptType === 'none' || o.receiptIssued)) return false;

      if (!q) return true;
      const techName =
        (o.technicianId ? techMap.get(o.technicianId)?.name : undefined) ||
        o.technicianNameSnapshot ||
        '';
      return (
        o.customerPhone.toLowerCase().includes(q) ||
        o.normalizedPhone.includes(q.replace(/\D/g, '') || '__nomatch__') ||
        o.address.toLowerCase().includes(q) ||
        o.symptom.toLowerCase().includes(q) ||
        o.customerName.toLowerCase().includes(q) ||
        o.memo.toLowerCase().includes(q) ||
        techName.toLowerCase().includes(q)
      );
    });

    // Sort active scheduled orders chronologically by scheduledAt (earliest upcoming first)
    if (stageTab === 'active') {
      return list.sort((a, b) => {
        const sa = a.scheduledAt ?? a.createdAt;
        const sb = b.scheduledAt ?? b.createdAt;
        return sa - sb;
      });
    }
    return list.sort((a, b) => b.createdAt - a.createdAt);
  }, [orders, stageTab, onlyUnpaid, onlyUnissuedReceipt, search, techMap]);

  const handleConfirmDirect = (order: OrderRecord) => {
    onQuickUpdateOrder({
      ...order,
      dispatchType: 'direct',
      status: 'scheduled',
      updatedAt: Date.now(),
    });
    onNotify('직접 출동으로 확정했습니다.');
  };

  const handleMarkCompleted = (order: OrderRecord) => {
    onQuickUpdateOrder({
      ...order,
      status: 'completed',
      updatedAt: Date.now(),
    });
    onNotify('작업 완료 처리했습니다.');
  };

  const handleToggleSettlement = (order: OrderRecord) => {
    const nextPaid = order.settlementStatus !== 'paid';
    onQuickUpdateOrder({
      ...order,
      settlementStatus: nextPaid ? 'paid' : 'unpaid',
      settledAt: nextPaid ? Date.now() : undefined,
      updatedAt: Date.now(),
    });
    onNotify(nextPaid ? '정산 완료 처리했습니다.' : '미정산 상태로 변경했습니다.');
  };

  const handleToggleReceiptIssued = (order: OrderRecord) => {
    const next = !order.receiptIssued;
    onQuickUpdateOrder({
      ...order,
      receiptIssued: next,
      updatedAt: Date.now(),
    });
    onNotify(next ? '증빙 발행 완료로 체크했습니다.' : '증빙 미발행 상태로 변경했습니다.');
  };

  const handleQuickKakaoShare = async (order: OrderRecord) => {
    const techName =
      (order.technicianId ? techMap.get(order.technicianId)?.name : undefined) ||
      order.technicianNameSnapshot;
    const msg = buildKakaoDispatchMessage(order, templateSettings, techName);
    const res = await shareOrderToKakaoTalk(msg);
    onQuickUpdateOrder({
      ...order,
      dispatchType: 'kakao',
      dispatchedAt: Date.now(),
      status: order.status === 'pending_decision' ? 'scheduled' : order.status,
      updatedAt: Date.now(),
    });
    onNotify(
      res.mode === 'kakao'
        ? '카카오톡 공유창을 열었습니다.'
        : '카톡 오더 양식을 복사했습니다. 카카오톡에 붙여넣으세요.',
    );
  };

  return (
    <div className="space-y-4 pb-24">
      {/* Top KPI Summary Strip: Customer Unpaid vs Technician Unpaid clearly separated! */}
      <div className="rounded-3xl bg-slate-900 p-4 text-white shadow-lg">
        <div className="flex items-center justify-between">
          <div>
            <p className="text-[11px] font-medium text-slate-400">오늘 내 수익 (직접+수수료)</p>
            <p className="mt-0.5 text-2xl font-extrabold tracking-tight">
              {formatKRW(todaySummary.totalMyRevenue)}
            </p>
          </div>
          <button
            type="button"
            onClick={onNewOrder}
            className="flex items-center gap-1.5 rounded-2xl bg-blue-500 px-3.5 py-2.5 text-xs font-bold text-white shadow-md shadow-blue-500/30 active:scale-95 transition"
          >
            <Plus className="h-4 w-4" />
            직접 등록
          </button>
        </div>

        <div className="mt-3.5 grid grid-cols-3 gap-2 border-t border-slate-800 pt-3">
          <div>
            <p className="text-[10px] text-slate-400">결정 대기</p>
            <button
              type="button"
              onClick={() => setStageTab('pending')}
              className="text-left text-sm font-bold text-violet-300"
            >
              {counts.pending}건
            </button>
          </div>
          <div>
            <p className="text-[10px] text-slate-400">고객 미수금 (직접)</p>
            <button
              type="button"
              onClick={() => {
                setStageTab('completed');
                setOnlyUnpaid(true);
              }}
              className="text-left text-sm font-bold text-rose-400"
            >
              {formatKRW(allSummary.customerUnpaidAmount)}
            </button>
          </div>
          <div>
            <p className="text-[10px] text-slate-400">기사 미정산 수수료</p>
            <p className="text-sm font-bold text-amber-300">
              {formatKRW(allSummary.techUnpaidAmount)}
            </p>
          </div>
        </div>
      </div>

      {/* Stage Pipeline Tabs */}
      <div className="grid grid-cols-4 gap-1 rounded-2xl bg-slate-200/70 p-1">
        {(
          [
            ['pending', `결정대기 ${counts.pending}`],
            ['active', `일정·진행 ${counts.active}`],
            ['completed', `완료 ${counts.completed}`],
            ['cancelled', `취소 ${counts.cancelled}`],
          ] as [StageTab, string][]
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => {
              setStageTab(key);
              if (key !== 'completed') {
                setOnlyUnpaid(false);
                setOnlyUnissuedReceipt(false);
              }
            }}
            className={`rounded-xl py-2 text-[11px] font-bold transition ${
              stageTab === key ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Search & Sub-filters */}
      <div className="space-y-2">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="주소, 전화번호, 거래처명, 증상, 기사님 검색..."
            className="w-full rounded-2xl border border-slate-200 bg-white py-2.5 pl-10 pr-4 text-sm shadow-xs focus:border-blue-500 focus:outline-none"
          />
        </div>

        {stageTab === 'completed' && (
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setOnlyUnpaid((v) => !v)}
              className={`rounded-xl px-3 py-1.5 text-xs font-bold transition ${
                onlyUnpaid
                  ? 'bg-rose-600 text-white'
                  : 'bg-white border border-slate-200 text-slate-600'
              }`}
            >
              미수금만 ({allSummary.unpaidCount})
            </button>
            <button
              type="button"
              onClick={() => setOnlyUnissuedReceipt((v) => !v)}
              className={`rounded-xl px-3 py-1.5 text-xs font-bold transition ${
                onlyUnissuedReceipt
                  ? 'bg-indigo-600 text-white'
                  : 'bg-white border border-slate-200 text-slate-600'
              }`}
            >
              증빙 미발행 ({allSummary.unissuedReceiptCount})
            </button>
          </div>
        )}
      </div>

      {/* Order Cards */}
      {filteredOrders.length === 0 ? (
        <div className="rounded-3xl border border-dashed border-slate-300 bg-white p-8 text-center">
          <p className="text-sm font-bold text-slate-700">해당 단계의 오더가 없습니다</p>
          <p className="mt-1 text-xs text-slate-500">
            &lsquo;문자 접수&rsquo; 탭에서 주소 문자를 눌러 오더를 등록해 보세요.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {filteredOrders.map((order) => {
            const techName =
              (order.technicianId ? techMap.get(order.technicianId)?.name : undefined) ||
              order.technicianNameSnapshot;
            const myRev = getMyNetRevenue(order);
            const receivable = getReceivableAmount(order);

            return (
              <article
                key={order.id}
                className="rounded-3xl border border-slate-200/80 bg-white p-4 shadow-xs"
              >
                {/* Top Badges */}
                <div className="flex items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span
                      className={`rounded-lg px-2 py-1 text-[11px] font-bold ${STATUS_STYLE[order.status]}`}
                    >
                      {ORDER_STATUS_LABELS[order.status]}
                    </span>
                    {order.dispatchType === 'direct' && (
                      <span className="inline-flex items-center gap-1 rounded-lg bg-blue-50 px-2 py-1 text-[11px] font-bold text-blue-700">
                        <Wrench className="h-3 w-3" /> 직접 출동
                      </span>
                    )}
                    {order.dispatchType === 'kakao' && (
                      <span className="inline-flex items-center gap-1 rounded-lg bg-amber-50 px-2 py-1 text-[11px] font-bold text-amber-800">
                        <MessageCircle className="h-3 w-3" /> 배차
                        {techName ? ` · ${techName}` : ''}
                      </span>
                    )}
                    {order.scheduledAt && (
                      <span className="inline-flex items-center gap-1 rounded-lg bg-emerald-50 px-2 py-1 text-[11px] font-extrabold text-emerald-800">
                        <CalendarClock className="h-3 w-3" />
                        {formatScheduleLabel(order.scheduledAt)}
                      </span>
                    )}
                  </div>
                  <span className="flex items-center gap-1 text-[11px] text-slate-400">
                    <Clock className="h-3 w-3" />
                    {formatShortDateTime(order.createdAt)}
                  </span>
                </div>

                {/* Main Content (click to edit) */}
                <div
                  onClick={() => onEditOrder(order)}
                  className="mt-2.5 cursor-pointer space-y-1.5"
                >
                  <div className="flex items-start gap-1.5">
                    <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
                    <p className="text-[15px] font-bold leading-snug text-slate-900">
                      {order.address || '(주소 미입력)'}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pl-5.5 text-xs text-slate-600">
                    {order.customerName && (
                      <span className="font-bold text-slate-900">{order.customerName}</span>
                    )}
                    <span className="font-semibold text-slate-700">
                      {order.customerPhone || '번호 없음'}
                    </span>
                    {order.doorCode && (
                      <span className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-1.5 py-0.5 text-[11px] font-semibold text-slate-700">
                        <KeyRound className="h-3 w-3" /> {order.doorCode}
                      </span>
                    )}
                  </div>

                  {order.symptom && (
                    <p className="pl-5.5 text-xs font-medium text-slate-600">{order.symptom}</p>
                  )}
                  {order.memo && (
                    <p className="pl-5.5 text-[11px] text-slate-400 line-clamp-1">
                      메모: {order.memo}
                    </p>
                  )}
                </div>

                {/* Finance, Receipt & Settlement Strip */}
                {(order.workAmount > 0 ||
                  order.commissionAmount > 0 ||
                  order.receiptType !== 'none' ||
                  order.status === 'completed') && (
                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-slate-50 px-3 py-2">
                    <div className="flex items-center gap-3 text-xs">
                      <div>
                        <span className="text-[10px] text-slate-400 block">작업비</span>
                        <span className="font-bold text-slate-800">
                          {formatKRW(order.workAmount)}
                        </span>
                      </div>
                      {order.dispatchType !== 'undecided' && (
                        <>
                          <div className="h-6 w-px bg-slate-200" />
                          <div>
                            <span className="text-[10px] text-slate-400 block">
                              {order.dispatchType === 'direct' ? '내 순수익' : '오더 수수료'}
                            </span>
                            <span className="font-extrabold text-blue-700">{formatKRW(myRev)}</span>
                          </div>
                        </>
                      )}
                      <span className="rounded-md bg-white px-1.5 py-0.5 text-[10px] font-semibold text-slate-500 border border-slate-200">
                        {PAYMENT_METHOD_LABELS[order.paymentMethod]}
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5">
                      {order.receiptType !== 'none' && (
                        <button
                          type="button"
                          onClick={() => handleToggleReceiptIssued(order)}
                          className={`inline-flex items-center gap-1 rounded-xl px-2 py-1.5 text-[10px] font-bold ${
                            order.receiptIssued
                              ? 'bg-indigo-100 text-indigo-700'
                              : 'bg-amber-100 text-amber-800'
                          }`}
                        >
                          <FileCheck2 className="h-3 w-3" />
                          {RECEIPT_TYPE_LABELS[order.receiptType]}{' '}
                          {order.receiptIssued ? '발행완료' : '미발행'}
                        </button>
                      )}

                      {order.status !== 'cancelled' && order.dispatchType !== 'undecided' && (
                        <button
                          type="button"
                          onClick={() => handleToggleSettlement(order)}
                          className={`inline-flex items-center gap-1 rounded-xl px-2.5 py-1.5 text-[11px] font-bold transition ${
                            order.settlementStatus === 'paid'
                              ? 'bg-emerald-100 text-emerald-700'
                              : receivable > 0
                                ? 'bg-rose-100 text-rose-700'
                                : 'bg-slate-200 text-slate-600'
                          }`}
                        >
                          {order.settlementStatus === 'paid' ? (
                            <>
                              <CheckCircle2 className="h-3.5 w-3.5" /> 정산완료
                            </>
                          ) : (
                            <>
                              <AlertCircle className="h-3.5 w-3.5" />{' '}
                              {order.dispatchType === 'direct' ? '고객미수' : '수수료미정산'}
                            </>
                          )}
                        </button>
                      )}
                    </div>
                  </div>
                )}

                {/* Stage-Specific Quick Actions */}
                {stageTab === 'pending' ? (
                  <div className="mt-2.5 grid grid-cols-4 gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleConfirmDirect(order)}
                      className="flex items-center justify-center gap-1 rounded-xl bg-blue-600 py-2 text-[11px] font-bold text-white active:bg-blue-700"
                    >
                      <Wrench className="h-3.5 w-3.5" /> 직접출동
                    </button>
                    <button
                      type="button"
                      onClick={() => handleQuickKakaoShare(order)}
                      className="flex items-center justify-center gap-1 rounded-xl bg-[#FEE500] py-2 text-[11px] font-bold text-[#191919] active:brightness-95"
                    >
                      <Send className="h-3.5 w-3.5" /> 카톡배차
                    </button>
                    <button
                      type="button"
                      disabled={!order.address}
                      onClick={() => openMapForAddress(order.address, 'naver')}
                      className="flex items-center justify-center gap-1 rounded-xl bg-slate-100 py-2 text-[11px] font-bold text-slate-700 disabled:opacity-40"
                    >
                      <Navigation className="h-3.5 w-3.5" /> 위치확인
                    </button>
                    <button
                      type="button"
                      disabled={!order.customerPhone}
                      onClick={() => dialCustomerPhone(order.customerPhone)}
                      className="flex items-center justify-center gap-1 rounded-xl bg-slate-100 py-2 text-[11px] font-bold text-slate-700 disabled:opacity-40"
                    >
                      <Phone className="h-3.5 w-3.5" /> 전화
                    </button>
                  </div>
                ) : (
                  <div className="mt-2.5 grid grid-cols-4 gap-1.5">
                    <button
                      type="button"
                      disabled={!order.customerPhone}
                      onClick={() => dialCustomerPhone(order.customerPhone)}
                      className="flex items-center justify-center gap-1 rounded-xl bg-slate-100 py-2 text-[11px] font-bold text-slate-700 disabled:opacity-40"
                    >
                      <Phone className="h-3.5 w-3.5" /> 전화
                    </button>
                    <button
                      type="button"
                      disabled={!order.address}
                      onClick={() => openMapForAddress(order.address, 'naver')}
                      className="flex items-center justify-center gap-1 rounded-xl bg-slate-100 py-2 text-[11px] font-bold text-slate-700 disabled:opacity-40"
                    >
                      <Navigation className="h-3.5 w-3.5" /> 길안내
                    </button>
                    <button
                      type="button"
                      onClick={() => handleQuickKakaoShare(order)}
                      className="flex items-center justify-center gap-1 rounded-xl bg-[#FEE500] py-2 text-[11px] font-bold text-[#191919]"
                    >
                      <Send className="h-3.5 w-3.5" /> 카톡전달
                    </button>
                    {order.status !== 'completed' && order.status !== 'cancelled' ? (
                      <button
                        type="button"
                        onClick={() => handleMarkCompleted(order)}
                        className="flex items-center justify-center gap-1 rounded-xl bg-emerald-600 py-2 text-[11px] font-bold text-white active:bg-emerald-700"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" /> 완료처리
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => onEditOrder(order)}
                        className="flex items-center justify-center gap-1 rounded-xl bg-slate-100 py-2 text-[11px] font-bold text-slate-700"
                      >
                        상세수정
                      </button>
                    )}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
};
