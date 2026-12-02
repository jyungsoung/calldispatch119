import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  ClipboardPaste,
  Copy,
  MessageCircle,
  Send,
  Sparkles,
  Trash2,
  UserCheck,
  Wrench,
  X,
} from 'lucide-react';
import {
  CommissionMode,
  DispatchTemplateSettings,
  DispatchType,
  ORDER_STATUS_LABELS,
  OrderRecord,
  OrderStatus,
  PAYMENT_METHOD_LABELS,
  PaymentMethod,
  SettlementStatus,
  Technician,
} from '../types/domain';
import { parseKoreanAddressSms } from '../utils/addressParser';
import { calculateCommission, formatKRW } from '../utils/finance';
import { buildKakaoDispatchMessage } from '../utils/kakaoFormatter';
import { formatPhone, normalizePhone } from '../utils/phone';
import { copyTextToClipboard, shareOrderToKakaoTalk } from '../services/androidBridge';
import { generateId } from '../services/storage';

export interface OrderDraftInput {
  existingOrder?: OrderRecord;
  prefill?: {
    customerPhone?: string;
    customerName?: string;
    address?: string;
    doorCode?: string;
    symptom?: string;
    rawSmsBody?: string;
    callTimestamp?: number;
    sourceCallId?: string;
    sourceSmsId?: string;
  };
}

interface Props {
  draft: OrderDraftInput;
  technicians: Technician[];
  templateSettings: DispatchTemplateSettings;
  onSave: (order: OrderRecord) => void;
  onDelete?: (orderId: string) => void;
  onClose: () => void;
  onNotify: (msg: string) => void;
}

const QUICK_AMOUNTS = [100000, 150000, 200000, 250000, 300000];

export const OrderFormModal: React.FC<Props> = ({
  draft,
  technicians,
  templateSettings,
  onSave,
  onDelete,
  onClose,
  onNotify,
}) => {
  const existing = draft.existingOrder;
  const prefill = draft.prefill;

  const [customerPhone, setCustomerPhone] = useState(
    existing?.customerPhone ?? prefill?.customerPhone ?? '',
  );
  const [customerName, setCustomerName] = useState(
    existing?.customerName ?? prefill?.customerName ?? '',
  );
  const [address, setAddress] = useState(existing?.address ?? prefill?.address ?? '');
  const [doorCode, setDoorCode] = useState(existing?.doorCode ?? prefill?.doorCode ?? '');
  const [symptom, setSymptom] = useState(existing?.symptom ?? prefill?.symptom ?? '');
  const [memo, setMemo] = useState(existing?.memo ?? '');
  const [rawSmsBody, setRawSmsBody] = useState(
    existing?.rawSmsBody ?? prefill?.rawSmsBody ?? '',
  );

  const [dispatchType, setDispatchType] = useState<DispatchType>(
    existing?.dispatchType ?? 'direct',
  );
  const [technicianId, setTechnicianId] = useState<string>(existing?.technicianId ?? '');
  const [dispatchedAt, setDispatchedAt] = useState<number | undefined>(existing?.dispatchedAt);
  const [status, setStatus] = useState<OrderStatus>(existing?.status ?? 'received');

  const [workAmount, setWorkAmount] = useState<number>(existing?.workAmount ?? 0);
  const [expenseAmount, setExpenseAmount] = useState<number>(existing?.expenseAmount ?? 0);
  const [commissionMode, setCommissionMode] = useState<CommissionMode>(
    existing?.commissionMode ?? 'percent',
  );
  const [commissionRate, setCommissionRate] = useState<number>(existing?.commissionRate ?? 30);
  const [commissionAmount, setCommissionAmount] = useState<number>(
    existing?.commissionAmount ?? 0,
  );
  const [commissionManuallyEdited, setCommissionManuallyEdited] = useState<boolean>(
    Boolean(existing),
  );

  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>(
    existing?.paymentMethod ?? 'transfer',
  );
  const [settlementStatus, setSettlementStatus] = useState<SettlementStatus>(
    existing?.settlementStatus ?? 'unpaid',
  );

  const [showSmsPaste, setShowSmsPaste] = useState(false);
  const [pasteInput, setPasteInput] = useState('');

  const activeTechs = useMemo(() => technicians.filter((t) => t.active), [technicians]);
  const selectedTech = useMemo(
    () => technicians.find((t) => t.id === technicianId),
    [technicians, technicianId],
  );

  // Recalculate commission when workAmount / mode / rate changes (unless user manually typed custom commission)
  useEffect(() => {
    if (dispatchType !== 'kakao') return;
    if (commissionManuallyEdited) return;
    const calc = calculateCommission(
      workAmount,
      commissionMode,
      commissionMode === 'percent' ? commissionRate : commissionAmount,
    );
    if (commissionMode === 'percent') {
      setCommissionAmount(calc);
    }
  }, [workAmount, commissionMode, commissionRate, dispatchType, commissionManuallyEdited]);

  const handleSelectTech = (tech: Technician) => {
    setTechnicianId(tech.id);
    setCommissionMode(tech.defaultCommissionMode);
    setCommissionManuallyEdited(false);
    if (tech.defaultCommissionMode === 'percent') {
      setCommissionRate(tech.defaultCommissionValue);
      setCommissionAmount(calculateCommission(workAmount, 'percent', tech.defaultCommissionValue));
    } else {
      setCommissionRate(0);
      setCommissionAmount(tech.defaultCommissionValue);
    }
  };

  const handleParsePastedSms = () => {
    if (!pasteInput.trim()) return;
    const parsed = parseKoreanAddressSms(pasteInput);
    if (parsed.address) setAddress(parsed.address);
    if (parsed.doorCode) setDoorCode(parsed.doorCode);
    if (parsed.phoneInBody && !customerPhone) setCustomerPhone(parsed.phoneInBody);
    if (parsed.symptom) setSymptom(parsed.symptom);
    setRawSmsBody(pasteInput.trim());
    setShowSmsPaste(false);
    setPasteInput('');
    onNotify('문자에서 주소와 내용을 자동 추출했습니다.');
  };

  const createdAt = existing?.createdAt ?? Date.now();

  const kakaoPreview = useMemo(
    () =>
      buildKakaoDispatchMessage(
        {
          customerPhone: formatPhone(customerPhone),
          customerName: customerName.trim(),
          address: address.trim(),
          doorCode: doorCode.trim(),
          symptom: symptom.trim(),
          createdAt,
          memo: memo.trim(),
        },
        templateSettings,
        selectedTech?.name,
      ),
    [
      customerPhone,
      customerName,
      address,
      doorCode,
      symptom,
      createdAt,
      memo,
      templateSettings,
      selectedTech,
    ],
  );

  const handleCopyKakao = async () => {
    await copyTextToClipboard(kakaoPreview);
    onNotify('카톡 오더 양식을 복사했습니다.');
  };

  const handleSendKakao = async () => {
    const res = await shareOrderToKakaoTalk(kakaoPreview);
    setDispatchedAt(Date.now());
    if (status === 'received') {
      setStatus('dispatched');
    }
    if (res.mode === 'kakao') {
      onNotify('카카오톡 공유창을 열었습니다 (클립보드 복사 완료).');
    } else if (res.mode === 'share') {
      onNotify('공유창을 열었습니다 (클립보드 복사 완료).');
    } else {
      onNotify('카톡 오더 양식이 복사되었습니다. 카카오톡에 붙여넣기 하세요.');
    }
  };

  const myExpectedProfit =
    status === 'cancelled'
      ? 0
      : dispatchType === 'direct'
        ? Math.max(0, workAmount - expenseAmount)
        : Math.max(0, commissionAmount);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const formattedPhone = formatPhone(customerPhone);
    if (!formattedPhone && !address.trim()) {
      onNotify('고객 연락처 또는 현장 주소를 입력해주세요.');
      return;
    }

    const now = Date.now();
    const record: OrderRecord = {
      id: existing?.id ?? generateId('ord'),
      createdAt,
      updatedAt: now,
      callTimestamp: existing?.callTimestamp ?? prefill?.callTimestamp,
      sourceCallId: existing?.sourceCallId ?? prefill?.sourceCallId,
      sourceSmsId: existing?.sourceSmsId ?? prefill?.sourceSmsId,
      customerPhone: formattedPhone,
      normalizedPhone: normalizePhone(formattedPhone),
      customerName: customerName.trim(),
      address: address.trim(),
      doorCode: doorCode.trim(),
      symptom: symptom.trim(),
      rawSmsBody: rawSmsBody || undefined,
      dispatchType,
      technicianId: dispatchType === 'kakao' ? technicianId || undefined : undefined,
      technicianNameSnapshot:
        dispatchType === 'kakao'
          ? selectedTech?.name ?? existing?.technicianNameSnapshot
          : undefined,
      dispatchedAt: dispatchType === 'kakao' ? dispatchedAt : undefined,
      status,
      workAmount: Math.max(0, Math.round(workAmount || 0)),
      expenseAmount: dispatchType === 'direct' ? Math.max(0, Math.round(expenseAmount || 0)) : 0,
      commissionMode: dispatchType === 'kakao' ? commissionMode : 'percent',
      commissionRate: dispatchType === 'kakao' && commissionMode === 'percent' ? commissionRate : 0,
      commissionAmount: dispatchType === 'kakao' ? Math.max(0, Math.round(commissionAmount || 0)) : 0,
      paymentMethod,
      settlementStatus,
      settledAt:
        settlementStatus === 'paid' ? (existing?.settledAt ?? now) : undefined,
      memo: memo.trim(),
    };

    onSave(record);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/60 backdrop-blur-[1px]">
      <div className="flex max-h-[94vh] w-full max-w-lg flex-col rounded-t-3xl sm:rounded-3xl bg-white shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4 bg-white">
          <div>
            <h2 className="text-lg font-bold text-slate-900">
              {existing ? '접수 기록 수정' : '신규 접수 등록'}
            </h2>
            <p className="text-xs text-slate-500">
              전화·문자 내용 기록 및 직접 출동 / 카톡 배정 관리
            </p>
          </div>
          <div className="flex items-center gap-1">
            {existing && onDelete && (
              <button
                type="button"
                onClick={() => {
                  if (window.confirm('이 접수 기록을 삭제할까요?')) {
                    onDelete(existing.id);
                  }
                }}
                className="rounded-full p-2 text-rose-500 hover:bg-rose-50"
                title="삭제"
              >
                <Trash2 className="h-5 w-5" />
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="rounded-full p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto px-5 py-4 space-y-5">
          {/* Quick SMS Paste Helper */}
          <div className="rounded-2xl border border-indigo-100 bg-indigo-50/60 p-3">
            <button
              type="button"
              onClick={() => setShowSmsPaste((v) => !v)}
              className="flex w-full items-center justify-between text-xs font-semibold text-indigo-700"
            >
              <span className="flex items-center gap-1.5">
                <ClipboardPaste className="h-4 w-4" />
                문자 내용 붙여넣기로 주소 자동 추출
              </span>
              <span>{showSmsPaste ? '접기' : '열기'}</span>
            </button>
            {showSmsPaste && (
              <div className="mt-2.5 space-y-2">
                <textarea
                  value={pasteInput}
                  onChange={(e) => setPasteInput(e.target.value)}
                  rows={3}
                  placeholder="예) 서울시 강남구 역삼동 123-4 302호 현관비번 #1234* 싱크대 막힘"
                  className="w-full rounded-xl border border-indigo-200 bg-white p-2.5 text-sm focus:border-indigo-500 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={handleParsePastedSms}
                  className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-indigo-600 py-2 text-xs font-semibold text-white active:bg-indigo-700"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  주소·비번·증상 자동 채우기
                </button>
              </div>
            )}
          </div>

          {/* 1. Customer & Location */}
          <section className="space-y-3">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">
              1. 고객 및 현장 정보
            </h3>
            <div className="grid grid-cols-5 gap-2.5">
              <div className="col-span-3">
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  고객 연락처
                </label>
                <input
                  type="tel"
                  value={customerPhone}
                  onChange={(e) => setCustomerPhone(e.target.value)}
                  onBlur={() => setCustomerPhone((v) => formatPhone(v))}
                  placeholder="010-0000-0000"
                  className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm font-medium focus:border-blue-500 focus:outline-none"
                />
              </div>
              <div className="col-span-2">
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  고객명/상호
                </label>
                <input
                  type="text"
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  placeholder="선택 입력"
                  className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm focus:border-blue-500 focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                현장 주소 (문자 수신 주소)
              </label>
              <input
                type="text"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                placeholder="시/구/동 도로명 및 동·호수 입력"
                className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm font-medium focus:border-blue-500 focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-5 gap-2.5">
              <div className="col-span-2">
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  현관 비번
                </label>
                <input
                  type="text"
                  value={doorCode}
                  onChange={(e) => setDoorCode(e.target.value)}
                  placeholder="#1234*"
                  className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm focus:border-blue-500 focus:outline-none"
                />
              </div>
              <div className="col-span-3">
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  증상 / 요청 내용
                </label>
                <input
                  type="text"
                  value={symptom}
                  onChange={(e) => setSymptom(e.target.value)}
                  placeholder="싱크대 역류, 변기 막힘 등"
                  className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm focus:border-blue-500 focus:outline-none"
                />
              </div>
            </div>
          </section>

          {/* 2. Dispatch Type: Direct vs Kakao */}
          <section className="space-y-3">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">
              2. 출동 / 배정 구분
            </h3>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => setDispatchType('direct')}
                className={`flex items-center justify-center gap-2 rounded-2xl border-2 py-3 text-sm font-bold transition ${
                  dispatchType === 'direct'
                    ? 'border-blue-600 bg-blue-50 text-blue-700'
                    : 'border-slate-200 bg-white text-slate-500'
                }`}
              >
                <Wrench className="h-4 w-4" />
                직접 출동 (내가 감)
              </button>
              <button
                type="button"
                onClick={() => setDispatchType('kakao')}
                className={`flex items-center justify-center gap-2 rounded-2xl border-2 py-3 text-sm font-bold transition ${
                  dispatchType === 'kakao'
                    ? 'border-amber-500 bg-amber-50 text-amber-800'
                    : 'border-slate-200 bg-white text-slate-500'
                }`}
              >
                <MessageCircle className="h-4 w-4" />
                카톡 오더 전달
              </button>
            </div>

            {dispatchType === 'kakao' && (
              <div className="space-y-3 rounded-2xl border border-amber-200 bg-amber-50/60 p-3.5">
                <div>
                  <label className="mb-1.5 flex items-center gap-1 text-xs font-bold text-amber-900">
                    <UserCheck className="h-3.5 w-3.5" />
                    배정할 기사님 선택
                  </label>
                  {activeTechs.length === 0 ? (
                    <p className="text-xs text-amber-800/80">
                      등록된 기사님이 없습니다. 하단 &lsquo;기사·정산&rsquo; 탭에서 기사님을 먼저
                      등록하면 수수료가 자동 계산됩니다.
                    </p>
                  ) : (
                    <div className="flex flex-wrap gap-2">
                      {activeTechs.map((tech) => {
                        const selected = technicianId === tech.id;
                        return (
                          <button
                            key={tech.id}
                            type="button"
                            onClick={() => handleSelectTech(tech)}
                            className={`rounded-xl px-3 py-1.5 text-xs font-semibold transition ${
                              selected
                                ? 'bg-amber-500 text-white shadow-sm'
                                : 'bg-white text-slate-700 border border-amber-200'
                            }`}
                          >
                            {tech.name}{' '}
                            <span className="opacity-80">
                              (
                              {tech.defaultCommissionMode === 'percent'
                                ? `${tech.defaultCommissionValue}%`
                                : `${Math.round(tech.defaultCommissionValue / 10000)}만`}
                              )
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* KakaoTalk Dispatch Message Preview & Actions */}
                <div className="rounded-xl bg-white p-3 border border-amber-200/80">
                  <div className="mb-1.5 flex items-center justify-between">
                    <span className="text-[11px] font-bold text-slate-500">
                      카톡 전송용 오더 양식 미리보기
                    </span>
                    {dispatchedAt && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700">
                        <Check className="h-3 w-3" /> 전송 기록됨
                      </span>
                    )}
                  </div>
                  <pre className="whitespace-pre-wrap font-sans text-xs leading-relaxed text-slate-700 bg-slate-50 rounded-lg p-2.5">
                    {kakaoPreview}
                  </pre>
                  <div className="mt-2.5 grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={handleCopyKakao}
                      className="flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white py-2 text-xs font-bold text-slate-700 active:bg-slate-50"
                    >
                      <Copy className="h-3.5 w-3.5" />
                      양식 복사
                    </button>
                    <button
                      type="button"
                      onClick={handleSendKakao}
                      className="flex items-center justify-center gap-1.5 rounded-xl bg-[#FEE500] py-2 text-xs font-bold text-[#191919] shadow-sm active:brightness-95"
                    >
                      <Send className="h-3.5 w-3.5" />
                      카톡으로 보내기
                    </button>
                  </div>
                </div>
              </div>
            )}
          </section>

          {/* 3. Status */}
          <section className="space-y-2">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">
              3. 진행 상태
            </h3>
            <div className="grid grid-cols-5 gap-1.5">
              {(Object.keys(ORDER_STATUS_LABELS) as OrderStatus[]).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatus(st)}
                  className={`rounded-xl py-2 text-xs font-bold transition ${
                    status === st
                      ? st === 'cancelled'
                        ? 'bg-rose-600 text-white'
                        : st === 'completed'
                          ? 'bg-emerald-600 text-white'
                          : 'bg-slate-900 text-white'
                      : 'bg-slate-100 text-slate-600'
                  }`}
                >
                  {ORDER_STATUS_LABELS[st]}
                </button>
              ))}
            </div>
          </section>

          {/* 4. Finance & Settlement */}
          <section className="space-y-3 rounded-2xl border border-slate-200 bg-slate-50/70 p-3.5">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                4. 금액 및 정산
              </h3>
              <span className="text-xs font-bold text-blue-700">
                내 예상 수익: {formatKRW(myExpectedProfit)}
              </span>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                작업 금액 (고객 청구액)
              </label>
              <input
                type="number"
                inputMode="numeric"
                min={0}
                step={1000}
                value={workAmount || ''}
                onChange={(e) => {
                  setCommissionManuallyEdited(false);
                  setWorkAmount(Number(e.target.value) || 0);
                }}
                placeholder="0"
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-base font-bold text-slate-900 focus:border-blue-500 focus:outline-none"
              />
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {QUICK_AMOUNTS.map((amt) => (
                  <button
                    key={amt}
                    type="button"
                    onClick={() => {
                      setCommissionManuallyEdited(false);
                      setWorkAmount(amt);
                    }}
                    className="rounded-lg bg-white border border-slate-200 px-2 py-1 text-[11px] font-semibold text-slate-600 active:bg-slate-100"
                  >
                    {amt / 10000}만
                  </button>
                ))}
              </div>
            </div>

            {dispatchType === 'direct' ? (
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  재료비 / 경비 (선택)
                </label>
                <input
                  type="number"
                  inputMode="numeric"
                  min={0}
                  step={1000}
                  value={expenseAmount || ''}
                  onChange={(e) => setExpenseAmount(Number(e.target.value) || 0)}
                  placeholder="0"
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-medium focus:border-blue-500 focus:outline-none"
                />
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    수수료 방식
                  </label>
                  <div className="grid grid-cols-2 gap-1 rounded-xl bg-slate-200/70 p-1">
                    <button
                      type="button"
                      onClick={() => {
                        setCommissionMode('percent');
                        setCommissionManuallyEdited(false);
                      }}
                      className={`rounded-lg py-1.5 text-xs font-bold ${
                        commissionMode === 'percent'
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600'
                      }`}
                    >
                      비율 (%)
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setCommissionMode('fixed');
                        setCommissionManuallyEdited(true);
                      }}
                      className={`rounded-lg py-1.5 text-xs font-bold ${
                        commissionMode === 'fixed'
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600'
                      }`}
                    >
                      정액 (원)
                    </button>
                  </div>
                </div>
                {commissionMode === 'percent' ? (
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                      수수료율 (%)
                    </label>
                    <input
                      type="number"
                      inputMode="numeric"
                      min={0}
                      max={100}
                      value={commissionRate}
                      onChange={(e) => {
                        setCommissionManuallyEdited(false);
                        setCommissionRate(Number(e.target.value) || 0);
                      }}
                      className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-bold focus:border-blue-500 focus:outline-none"
                    />
                  </div>
                ) : (
                  <div />
                )}
                <div className="col-span-2">
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    오더 수수료 / 소개비 (원)
                  </label>
                  <input
                    type="number"
                    inputMode="numeric"
                    min={0}
                    step={1000}
                    value={commissionAmount || ''}
                    onChange={(e) => {
                      setCommissionManuallyEdited(true);
                      setCommissionAmount(Number(e.target.value) || 0);
                    }}
                    placeholder="0"
                    className="w-full rounded-xl border border-amber-300 bg-white px-3 py-2 text-sm font-bold text-amber-900 focus:border-amber-500 focus:outline-none"
                  />
                </div>
              </div>
            )}

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  결제 방식
                </label>
                <select
                  value={paymentMethod}
                  onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-medium focus:border-blue-500 focus:outline-none"
                >
                  {(Object.keys(PAYMENT_METHOD_LABELS) as PaymentMethod[]).map((pm) => (
                    <option key={pm} value={pm}>
                      {PAYMENT_METHOD_LABELS[pm]}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  입금 / 정산 상태
                </label>
                <div className="grid grid-cols-2 gap-1 rounded-xl bg-slate-200/70 p-1">
                  <button
                    type="button"
                    onClick={() => setSettlementStatus('unpaid')}
                    className={`rounded-lg py-1.5 text-xs font-bold ${
                      settlementStatus === 'unpaid'
                        ? 'bg-rose-500 text-white shadow-xs'
                        : 'text-slate-600'
                    }`}
                  >
                    미정산
                  </button>
                  <button
                    type="button"
                    onClick={() => setSettlementStatus('paid')}
                    className={`rounded-lg py-1.5 text-xs font-bold ${
                      settlementStatus === 'paid'
                        ? 'bg-emerald-600 text-white shadow-xs'
                        : 'text-slate-600'
                    }`}
                  >
                    정산완료
                  </button>
                </div>
              </div>
            </div>
          </section>

          {/* 5. Memo */}
          <section>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              현장 / 정산 메모
            </label>
            <textarea
              value={memo}
              onChange={(e) => setMemo(e.target.value)}
              rows={2}
              placeholder="작업 특이사항, 주차 안내, 정산 약속 등"
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
            />
          </section>
        </form>

        {/* Footer Submit */}
        <div className="border-t border-slate-100 bg-white px-5 py-3.5 safe-bottom">
          <button
            type="button"
            onClick={handleSubmit}
            className="w-full rounded-2xl bg-slate-900 py-3.5 text-sm font-bold text-white shadow-lg shadow-slate-900/20 active:scale-[0.99] transition"
          >
            {existing ? '수정 내용 저장' : '접수 기록 저장'}
          </button>
        </div>
      </div>
    </div>
  );
};
