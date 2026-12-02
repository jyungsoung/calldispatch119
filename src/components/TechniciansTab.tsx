import React, { useMemo, useState } from 'react';
import {
  CheckCheck,
  Copy,
  Edit3,
  Phone,
  Plus,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { CommissionMode, OrderRecord, Technician } from '../types/domain';
import { formatKRW, summarizeTechnicianSettlements } from '../utils/finance';
import { buildTechnicianSettlementMessage } from '../utils/kakaoFormatter';
import { formatPhone } from '../utils/phone';
import { copyTextToClipboard, dialCustomerPhone } from '../services/androidBridge';
import { generateId } from '../services/storage';

interface Props {
  technicians: Technician[];
  orders: OrderRecord[];
  onSaveTechnician: (tech: Technician) => void;
  onDeleteTechnician: (techId: string) => void;
  onBulkSettleOrders: (orderIds: string[]) => void;
  onNotify: (msg: string) => void;
}

export const TechniciansTab: React.FC<Props> = ({
  technicians,
  orders,
  onSaveTechnician,
  onDeleteTechnician,
  onBulkSettleOrders,
  onNotify,
}) => {
  const [editingTech, setEditingTech] = useState<Technician | null>(null);
  const [isModalOpen, setIsModalOpen] = useState(false);

  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [region, setRegion] = useState('');
  const [commMode, setCommMode] = useState<CommissionMode>('percent');
  const [commValue, setCommValue] = useState<number>(30);
  const [memo, setMemo] = useState('');

  const summaries = useMemo(
    () => summarizeTechnicianSettlements(technicians, orders),
    [technicians, orders],
  );

  const totalUnpaidCommission = useMemo(
    () => summaries.reduce((acc, s) => acc + s.unpaidCommission, 0),
    [summaries],
  );

  const openNewModal = () => {
    setEditingTech(null);
    setName('');
    setPhone('');
    setRegion('');
    setCommMode('percent');
    setCommValue(30);
    setMemo('');
    setIsModalOpen(true);
  };

  const openEditModal = (tech: Technician) => {
    setEditingTech(tech);
    setName(tech.name);
    setPhone(tech.phone);
    setRegion(tech.region);
    setCommMode(tech.defaultCommissionMode);
    setCommValue(tech.defaultCommissionValue);
    setMemo(tech.memo);
    setIsModalOpen(true);
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      onNotify('기사님 성함을 입력해주세요.');
      return;
    }
    const tech: Technician = {
      id: editingTech?.id ?? generateId('tech'),
      name: name.trim(),
      phone: formatPhone(phone),
      region: region.trim(),
      defaultCommissionMode: commMode,
      defaultCommissionValue: Math.max(0, Number(commValue) || 0),
      memo: memo.trim(),
      active: editingTech?.active ?? true,
      createdAt: editingTech?.createdAt ?? Date.now(),
    };
    onSaveTechnician(tech);
    setIsModalOpen(false);
    onNotify(editingTech ? '기사님 정보를 수정했습니다.' : '새 기사님을 등록했습니다.');
  };

  const handleCopySettlementMsg = async (tech: Technician, unpaidOrderIds: string[]) => {
    const idSet = new Set(unpaidOrderIds);
    const unpaidOrders = orders
      .filter((o) => idSet.has(o.id))
      .sort((a, b) => a.createdAt - b.createdAt);
    if (unpaidOrders.length === 0) {
      onNotify('미정산 내역이 없습니다.');
      return;
    }
    const msg = buildTechnicianSettlementMessage(tech, unpaidOrders);
    await copyTextToClipboard(msg);
    onNotify(`${tech.name} 기사님 정산 내역을 복사했습니다. 카톡에 붙여넣으세요.`);
  };

  return (
    <div className="space-y-4 pb-24">
      {/* Header Banner */}
      <div className="rounded-3xl bg-amber-500 p-4 text-slate-950 shadow-lg shadow-amber-500/20">
        <div className="flex items-center justify-between">
          <div>
            <p className="text-xs font-bold text-amber-950/70">기사님 미정산 수수료 합계</p>
            <p className="mt-0.5 text-2xl font-extrabold">{formatKRW(totalUnpaidCommission)}</p>
          </div>
          <button
            type="button"
            onClick={openNewModal}
            className="flex items-center gap-1.5 rounded-2xl bg-slate-900 px-3.5 py-2.5 text-xs font-bold text-white shadow-sm active:scale-95 transition"
          >
            <UserPlus className="h-4 w-4" />
            기사 등록
          </button>
        </div>
        <p className="mt-2 text-[11px] font-medium text-amber-950/80">
          등록 기사님 {technicians.length}명 · 카톡으로 배정한 오더의 수수료 정산을 한눈에
          관리합니다.
        </p>
      </div>

      {/* Technicians List */}
      {summaries.length === 0 ? (
        <div className="rounded-3xl border border-dashed border-slate-300 bg-white p-8 text-center">
          <Users className="mx-auto h-8 w-8 text-slate-300" />
          <p className="mt-2 text-sm font-bold text-slate-700">등록된 기사님이 없습니다</p>
          <p className="mt-1 text-xs text-slate-500">
            카톡으로 오더를 자주 보내는 기사님을 등록하면 배정 시 수수료가 자동 계산됩니다.
          </p>
          <button
            type="button"
            onClick={openNewModal}
            className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-bold text-white"
          >
            <Plus className="h-4 w-4" /> 기사님 등록하기
          </button>
        </div>
      ) : (
        <div className="space-y-3">
          {summaries.map((s) => {
            const { technician } = s;
            return (
              <div
                key={technician.id}
                className="rounded-3xl border border-slate-200/80 bg-white p-4 shadow-xs space-y-3"
              >
                <div className="flex items-start justify-between">
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="text-base font-extrabold text-slate-900">
                        {technician.name} 기사님
                      </h3>
                      <span className="rounded-lg bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-amber-900">
                        {technician.defaultCommissionMode === 'percent'
                          ? `수수료 ${technician.defaultCommissionValue}%`
                          : `정액 ${formatKRW(technician.defaultCommissionValue)}`}
                      </span>
                    </div>
                    <p className="mt-0.5 text-xs text-slate-500">
                      {technician.region || '지역 미입력'}
                      {technician.phone ? ` · ${technician.phone}` : ''}
                    </p>
                    {technician.memo && (
                      <p className="mt-1 text-[11px] text-slate-400">{technician.memo}</p>
                    )}
                  </div>
                  <div className="flex items-center gap-1">
                    {technician.phone && (
                      <button
                        type="button"
                        onClick={() => dialCustomerPhone(technician.phone)}
                        className="rounded-xl bg-slate-100 p-2 text-slate-700 active:bg-slate-200"
                        title="전화 걸기"
                      >
                        <Phone className="h-4 w-4" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => openEditModal(technician)}
                      className="rounded-xl bg-slate-100 p-2 text-slate-700 active:bg-slate-200"
                      title="수정"
                    >
                      <Edit3 className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                {/* Metrics Grid */}
                <div className="grid grid-cols-3 gap-2 rounded-2xl bg-slate-50 p-3 text-center">
                  <div>
                    <p className="text-[10px] text-slate-500">배정 / 완료</p>
                    <p className="mt-0.5 text-xs font-extrabold text-slate-900">
                      {s.totalOrders}건 / {s.completedOrders}건
                    </p>
                  </div>
                  <div>
                    <p className="text-[10px] text-slate-500">정산완료</p>
                    <p className="mt-0.5 text-xs font-extrabold text-emerald-700">
                      {formatKRW(s.paidCommission)}
                    </p>
                  </div>
                  <div>
                    <p className="text-[10px] text-slate-500">미정산 수수료</p>
                    <p
                      className={`mt-0.5 text-xs font-extrabold ${
                        s.unpaidCommission > 0 ? 'text-rose-600' : 'text-slate-400'
                      }`}
                    >
                      {formatKRW(s.unpaidCommission)}
                    </p>
                  </div>
                </div>

                {/* Settlement Actions */}
                {s.unpaidOrderIds.length > 0 && (
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => handleCopySettlementMsg(technician, s.unpaidOrderIds)}
                      className="flex items-center justify-center gap-1.5 rounded-xl bg-[#FEE500] py-2 text-xs font-bold text-[#191919] active:brightness-95"
                    >
                      <Copy className="h-3.5 w-3.5" />
                      정산서 카톡 복사 ({s.unpaidOrderIds.length}건)
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (
                          window.confirm(
                            `${technician.name} 기사님의 미정산 ${s.unpaidOrderIds.length}건 (${formatKRW(s.unpaidCommission)})을 모두 정산 완료 처리할까요?`,
                          )
                        ) {
                          onBulkSettleOrders(s.unpaidOrderIds);
                        }
                      }}
                      className="flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 py-2 text-xs font-bold text-white active:bg-emerald-700"
                    >
                      <CheckCheck className="h-3.5 w-3.5" />
                      일괄 정산완료
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Add/Edit Technician Modal */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/60">
          <div className="w-full max-w-md rounded-t-3xl sm:rounded-3xl bg-white p-5 shadow-2xl">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <h3 className="text-base font-bold text-slate-900">
                {editingTech ? '기사님 정보 수정' : '새 기사님 등록'}
              </h3>
              <div className="flex items-center gap-1">
                {editingTech && (
                  <button
                    type="button"
                    onClick={() => {
                      if (
                        window.confirm(
                          `${editingTech.name} 기사님을 삭제할까요? (기존 오더 기록의 이름은 유지됩니다)`,
                        )
                      ) {
                        onDeleteTechnician(editingTech.id);
                        setIsModalOpen(false);
                      }
                    }}
                    className="rounded-full p-1.5 text-rose-500 hover:bg-rose-50"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="rounded-full p-1.5 text-slate-400 hover:bg-slate-100"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
            </div>

            <form onSubmit={handleSave} className="mt-4 space-y-3.5">
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">성함 *</label>
                  <input
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="김철수"
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">연락처</label>
                  <input
                    type="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    onBlur={() => setPhone((v) => formatPhone(v))}
                    placeholder="010-0000-0000"
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">담당 지역</label>
                <input
                  type="text"
                  value={region}
                  onChange={(e) => setRegion(e.target.value)}
                  placeholder="예) 강남·서초·송파"
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    기본 수수료 방식
                  </label>
                  <div className="grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1">
                    <button
                      type="button"
                      onClick={() => {
                        setCommMode('percent');
                        if (commValue > 100) setCommValue(30);
                      }}
                      className={`rounded-lg py-1.5 text-xs font-bold ${
                        commMode === 'percent' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500'
                      }`}
                    >
                      비율 (%)
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setCommMode('fixed');
                        if (commValue <= 100) setCommValue(30000);
                      }}
                      className={`rounded-lg py-1.5 text-xs font-bold ${
                        commMode === 'fixed' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500'
                      }`}
                    >
                      정액 (원)
                    </button>
                  </div>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    {commMode === 'percent' ? '기본 수수료율 (%)' : '건당 오더비 (원)'}
                  </label>
                  <input
                    type="number"
                    inputMode="numeric"
                    min={0}
                    value={commValue}
                    onChange={(e) => setCommValue(Number(e.target.value) || 0)}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm font-bold focus:border-blue-500 focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">메모</label>
                <input
                  type="text"
                  value={memo}
                  onChange={(e) => setMemo(e.target.value)}
                  placeholder="보유 장비, 계좌정보, 특이사항 등"
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
                />
              </div>

              <button
                type="submit"
                className="mt-2 w-full rounded-2xl bg-slate-900 py-3 text-sm font-bold text-white"
              >
                저장하기
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
