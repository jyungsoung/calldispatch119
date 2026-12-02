import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Copy,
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
  Technician,
} from '../types/domain';
import { formatKRW, getMyNetRevenue, getReceivableAmount, summarizeOrders, toDateKey } from '../utils/finance';
import { buildKakaoDispatchMessage, formatShortDateTime } from '../utils/kakaoFormatter';
import {
  copyTextToClipboard,
  dialCustomerPhone,
  openMapForAddress,
  shareOrderToKakaoTalk,
} from '../services/androidBridge';

type FilterMode = 'all' | 'active' | 'direct' | 'kakao' | 'unpaid';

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
  received: 'bg-slate-100 text-slate-700',
  dispatched: 'bg-amber-100 text-amber-800',
  in_progress: 'bg-blue-100 text-blue-700',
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
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<FilterMode>('all');

  const techMap = useMemo(() => new Map(technicians.map((t) => [t.id, t])), [technicians]);

  const todayKey = toDateKey(Date.now());
  const todaySummary = useMemo(
    () => summarizeOrders(orders.filter((o) => toDateKey(o.createdAt) === todayKey)),
    [orders, todayKey],
  );
  const allSummary = useMemo(() => summarizeOrders(orders), [orders]);

  const filteredOrders = useMemo(() => {
    const q = search.trim().toLowerCase();
    return [...orders]
      .sort((a, b) => b.createdAt - a.createdAt)
      .filter((o) => {
        if (filter === 'active') {
          if (o.status === 'completed' || o.status === 'cancelled') return false;
        } else if (filter === 'direct') {
          if (o.dispatchType !== 'direct') return false;
        } else if (filter === 'kakao') {
          if (o.dispatchType !== 'kakao') return false;
        } else if (filter === 'unpaid') {
          if (getReceivableAmount(o) <= 0) return false;
        }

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
  }, [orders, filter, search, techMap]);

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

  const handleCycleStatus = (order: OrderRecord) => {
    const flow: OrderStatus[] =
      order.dispatchType === 'kakao'
        ? ['received', 'dispatched', 'in_progress', 'completed']
        : ['received', 'in_progress', 'completed'];
    const idx = flow.indexOf(order.status);
    const next = idx === -1 ? 'received' : flow[(idx + 1) % flow.length];
    onQuickUpdateOrder({
      ...order,
      status: next,
      updatedAt: Date.now(),
    });
    onNotify(`상태를 '${ORDER_STATUS_LABELS[next]}'(으)로 변경했습니다.`);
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
      status: order.status === 'received' ? 'dispatched' : order.status,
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
      {/* Top KPI Summary Strip */}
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
            신규 접수
          </button>
        </div>

        <div className="mt-3.5 grid grid-cols-3 gap-2 border-t border-slate-800 pt-3">
          <div>
            <p className="text-[11px] text-slate-400">오늘 접수</p>
            <p className="text-sm font-bold">
              {todaySummary.activeOrders}건{' '}
              <span className="text-[11px] font-normal text-slate-400">
                (직{todaySummary.directCount}/카{todaySummary.kakaoCount})
              </span>
            </p>
          </div>
          <div>
            <p className="text-[11px] text-slate-400">전체 미정산</p>
            <button
              type="button"
              onClick={() => setFilter((f) => (f === 'unpaid' ? 'all' : 'unpaid'))}
              className="text-left text-sm font-bold text-rose-400 underline decoration-rose-400/40 underline-offset-2"
            >
              {formatKRW(allSummary.unpaidAmount)}
            </button>
          </div>
          <div>
            <p className="text-[11px] text-slate-400">미정산 건수</p>
            <p className="text-sm font-bold text-amber-300">{allSummary.unpaidCount}건</p>
          </div>
        </div>
      </div>

      {/* Search & Filter */}
      <div className="space-y-2.5">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="주소, 전화번호, 증상, 기사님 검색..."
            className="w-full rounded-2xl border border-slate-200 bg-white py-2.5 pl-10 pr-4 text-sm shadow-xs focus:border-blue-500 focus:outline-none"
          />
        </div>

        <div className="flex gap-1.5 overflow-x-auto pb-0.5 no-scrollbar">
          {(
            [
              ['all', `전체 (${orders.length})`],
              ['active', '진행중'],
              ['direct', '직접 출동'],
              ['kakao', '카톡 오더'],
              ['unpaid', `미정산 (${allSummary.unpaidCount})`],
            ] as [FilterMode, string][]
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setFilter(key)}
              className={`shrink-0 rounded-xl px-3 py-1.5 text-xs font-bold transition ${
                filter === key
                  ? key === 'unpaid'
                    ? 'bg-rose-600 text-white'
                    : 'bg-slate-900 text-white'
                  : 'bg-white text-slate-600 border border-slate-200'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Order List */}
      {filteredOrders.length === 0 ? (
        <div className="rounded-3xl border border-dashed border-slate-300 bg-white p-8 text-center">
          <p className="text-sm font-bold text-slate-700">표시할 접수 기록이 없습니다</p>
          <p className="mt-1 text-xs text-slate-500">
            &lsquo;통화·문자&rsquo; 탭에서 전화·문자 기록을 불러오거나 신규 접수를 등록해보세요.
          </p>
          <button
            type="button"
            onClick={onNewOrder}
            className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-bold text-white"
          >
            <Plus className="h-4 w-4" /> 첫 접수 등록하기
          </button>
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
                className="rounded-3xl border border-slate-200/80 bg-white p-4 shadow-xs transition active:border-slate-300"
              >
                {/* Top Badges */}
                <div className="flex items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleCycleStatus(order)}
                      className={`rounded-lg px-2.5 py-1 text-[11px] font-bold ${STATUS_STYLE[order.status]}`}
                      title="눌러서 다음 상태로 변경"
                    >
                      {ORDER_STATUS_LABELS[order.status]}
                    </button>
                    {order.dispatchType === 'direct' ? (
                      <span className="inline-flex items-center gap-1 rounded-lg bg-blue-50 px-2 py-1 text-[11px] font-bold text-blue-700">
                        <Wrench className="h-3 w-3" /> 직접 출동
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 rounded-lg bg-amber-50 px-2 py-1 text-[11px] font-bold text-amber-800">
                        <MessageCircle className="h-3 w-3" /> 카톡
                        {techName ? ` · ${techName}` : ' 오더'}
                      </span>
                    )}
                  </div>
                  <span className="flex items-center gap-1 text-[11px] font-medium text-slate-400">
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
                    <span className="font-semibold text-slate-800">
                      {order.customerPhone || '번호 없음'}
                    </span>
                    {order.customerName && (
                      <span className="text-slate-500">({order.customerName})</span>
                    )}
                    {order.doorCode && (
                      <span className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-1.5 py-0.5 text-[11px] font-semibold text-slate-700">
                        <KeyRound className="h-3 w-3" /> {order.doorCode}
                      </span>
                    )}
                  </div>

                  {order.symptom && (
                    <p className="pl-5.5 text-xs text-slate-600 line-clamp-2">{order.symptom}</p>
                  )}
                  {order.memo && (
                    <p className="pl-5.5 text-[11px] text-slate-400 line-clamp-1">
                      메모: {order.memo}
                    </p>
                  )}
                </div>

                {/* Finance & Settlement Strip */}
                <div className="mt-3 flex items-center justify-between rounded-2xl bg-slate-50 px-3 py-2">
                  <div className="flex items-center gap-3 text-xs">
                    <div>
                      <span className="text-[10px] text-slate-400 block">작업비</span>
                      <span className="font-bold text-slate-800">
                        {formatKRW(order.workAmount)}
                      </span>
                    </div>
                    <div className="h-6 w-px bg-slate-200" />
                    <div>
                      <span className="text-[10px] text-slate-400 block">
                        {order.dispatchType === 'direct' ? '내 순수익' : '오더 수수료'}
                      </span>
                      <span className="font-extrabold text-blue-700">{formatKRW(myRev)}</span>
                    </div>
                    <span className="rounded-md bg-white px-1.5 py-0.5 text-[10px] font-semibold text-slate-500 border border-slate-200">
                      {PAYMENT_METHOD_LABELS[order.paymentMethod]}
                    </span>
                  </div>

                  {order.status !== 'cancelled' && (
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
                          <AlertCircle className="h-3.5 w-3.5" /> 미정산
                        </>
                      )}
                    </button>
                  )}
                </div>

                {/* Quick Action Bar */}
                <div className="mt-2.5 grid grid-cols-4 gap-1.5">
                  <button
                    type="button"
                    disabled={!order.customerPhone}
                    onClick={() => dialCustomerPhone(order.customerPhone)}
                    className="flex items-center justify-center gap-1 rounded-xl bg-slate-100 py-2 text-[11px] font-bold text-slate-700 disabled:opacity-40 active:bg-slate-200"
                  >
                    <Phone className="h-3.5 w-3.5" /> 전화
                  </button>
                  <button
                    type="button"
                    disabled={!order.address}
                    onClick={() => openMapForAddress(order.address, 'naver')}
                    className="flex items-center justify-center gap-1 rounded-xl bg-slate-100 py-2 text-[11px] font-bold text-slate-700 disabled:opacity-40 active:bg-slate-200"
                  >
                    <Navigation className="h-3.5 w-3.5" /> 길안내
                  </button>
                  <button
                    type="button"
                    disabled={!order.address}
                    onClick={async () => {
                      await copyTextToClipboard(order.address);
                      onNotify('현장 주소를 복사했습니다.');
                    }}
                    className="flex items-center justify-center gap-1 rounded-xl bg-slate-100 py-2 text-[11px] font-bold text-slate-700 disabled:opacity-40 active:bg-slate-200"
                  >
                    <Copy className="h-3.5 w-3.5" /> 주소복사
                  </button>
                  <button
                    type="button"
                    onClick={() => handleQuickKakaoShare(order)}
                    className="flex items-center justify-center gap-1 rounded-xl bg-[#FEE500] py-2 text-[11px] font-bold text-[#191919] active:brightness-95"
                  >
                    <Send className="h-3.5 w-3.5" /> 카톡전달
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
};
