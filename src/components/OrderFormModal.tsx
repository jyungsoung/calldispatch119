import React, { useEffect, useMemo, useState } from 'react';
import {
  CalendarClock,
  Check,
  ClipboardPaste,
  Clock,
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
  RECEIPT_TYPE_LABELS,
  ReceiptType,
  SYMPTOM_PRESETS,
  SettlementStatus,
  Technician,
} from '../types/domain';
import { parseKoreanAddressSms } from '../utils/addressParser';
import { calculateCommission, formatKRW } from '../utils/finance';
import { buildKakaoDispatchMessage, formatScheduleLabel } from '../utils/kakaoFormatter';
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

const QUICK_AMOUNTS = [100000, 150000, 200000, 300000, 500000, 700000];

function toDatetimeLocalValue(ts?: number): string {
  if (!ts) return '';
  const d = new Date(ts);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const mi = String(d.getMinutes()).padStart(2, '0');
  return `${y}-${m}-${day}T${hh}:${mi}`;
}

function makePresetSchedule(dayOffset: number, hour: number): number {
  const d = new Date();
  d.setDate(d.getDate() + dayOffset);
  d.setHours(hour, 0, 0, 0);
  return d.getTime();
}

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

  const [scheduledAt, setScheduledAt] = useState<number | undefined>(existing?.scheduledAt);

  const [dispatchType, setDispatchType] = useState<DispatchType>(
    existing?.dispatchType ?? 'undecided',
  );
  const [technicianId, setTechnicianId] = useState<string>(existing?.technicianId ?? '');
  const [dispatchedAt, setDispatchedAt] = useState<number | undefined>(existing?.dispatchedAt);
  const [status, setStatus] = useState<OrderStatus>(existing?.status ?? 'pending_decision');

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
  const [receiptType, setReceiptType] = useState<ReceiptType>(existing?.receiptType ?? 'none');
  const [receiptIssued, setReceiptIssued] = useState<boolean>(existing?.receiptIssued ?? false);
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

  useEffect(() => {
    if (dispatchType !== 'kakao') return;
    if (commissionManuallyEdited) return;
    if (commissionMode === 'percent') {
      setCommissionAmount(calculateCommission(workAmount, 'percent', commissionRate));
    }
  }, [workAmount, commissionMode, commissionRate, dispatchType, commissionManuallyEdited]);

  const handleSelectDispatchType = (next: DispatchType) => {
    setDispatchType(next);
    if (next === 'undecided') {
      if (status === 'scheduled') setStatus('pending_decision');
    } else if (status === 'pending_decision') {
      setStatus('scheduled');
    }
  };

  const handleToggleSymptomPreset = (preset: string) => {
    const parts = symptom
      .split('/')
      .map((s) => s.trim())
      .filter(Boolean);
    if (parts.includes(preset)) {
      setSymptom(parts.filter((p) => p !== preset).join(' / '));
    } else {
      setSymptom([...parts, preset].join(' / '));
    }
  };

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
          scheduledAt,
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
      scheduledAt,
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
    if (status === 'pending_decision') {
      setStatus('scheduled');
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
    status === 'cancelled' || dispatchType === 'undecided'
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
      scheduledAt,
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
      receiptType,
      receiptIssued: receiptType === 'none' ? false : receiptIssued,
      settlementStatus,
      settledAt: settlementStatus === 'paid' ? (existing?.settledAt ?? now) : undefined,
      memo: memo.trim(),
    };

    onSave(record);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/60 backdrop-blur-[1px]">
      <div className="flex max-h-[94vh] w-full max-w-xl flex-col rounded-t-3xl sm:rounded-3xl bg-white shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4 bg-white">
          <div>
            <h2 className="text-lg font-bold text-slate-900">
              {existing ? '오더 기록 수정' : '문자 오더 등록'}
            </h2>
            <p className="text-xs text-slate-500">
              현장 주소·방문 일정 확인 및 직접 출동 / 카톡 배차 결정
            </p>
          </div>
          <div className="flex items-center gap-1">
            {existing && onDelete && (
              <button
                type="button"
                onClick={() => {
                  if (window.confirm('이 오더 기록을 삭제할까요?')) {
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
          {/* Raw SMS Preview if present */}
          {rawSmsBody && (
            <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3">
              <p className="text-[11px] font-bold text-slate-500 mb-1">원본 수신 문자</p>
              <p className="text-xs text-slate-700 whitespace-pre-wrap leading-relaxed">
                {rawSmsBody}
              </p>
            </div>
          )}

          {/* Quick SMS Paste Helper */}
          <div className="rounded-2xl border border-indigo-100 bg-indigo-50/60 p-3">
            <button
              type="button"
              onClick={() => setShowSmsPaste((v) => !v)}
              className="flex w-full items-center justify-between text-xs font-semibold text-indigo-700"
            >
              <span className="flex items-center gap-1.5">
                <ClipboardPaste className="h-4 w-4" />
                문자 붙여넣기로 주소 자동 추출
              </span>
              <span>{showSmsPaste ? '접기' : '열기'}</span>
            </button>
            {showSmsPaste && (
              <div className="mt-2.5 space-y-2">
                <textarea
                  value={pasteInput}
                  onChange={(e) => setPasteInput(e.target.value)}
                  rows={3}
                  placeholder="예) 송파구 신천동 1차 장미아파트 8동 908호"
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
              1. 고객 · 현장 주소
            </h3>
            <div className="grid grid-cols-5 gap-2.5">
              <div className="col-span-3">
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  고객/거래처 연락처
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
                  고객명/거래처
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
                현장 주소 *
              </label>
              <input
                type="text"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                placeholder="시/구/동 도로명 및 동·호수 입력"
                className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm font-bold text-slate-900 focus:border-blue-500 focus:outline-none"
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
                  증상 / 작업 내용
                </label>
                <input
                  type="text"
                  value={symptom}
                  onChange={(e) => setSymptom(e.target.value)}
                  placeholder="아래 버튼 선택 또는 직접 입력"
                  className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm focus:border-blue-500 focus:outline-none"
                />
              </div>
            </div>

            {/* Quick Symptom Preset Pills */}
            <div className="flex flex-wrap gap-1.5">
              {SYMPTOM_PRESETS.map((preset) => {
                const selected = symptom.includes(preset);
                return (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => handleToggleSymptomPreset(preset)}
                    className={`rounded-lg px-2.5 py-1 text-[11px] font-bold transition ${
                      selected
                        ? 'bg-blue-600 text-white'
                        : 'bg-slate-100 text-slate-600 active:bg-slate-200'
                    }`}
                  >
                    {preset}
                  </button>
                );
              })}
            </div>
          </section>

          {/* 2. Scheduled Visit Date/Time */}
          <section className="space-y-2.5 rounded-2xl border border-slate-200 bg-slate-50/70 p-3.5">
            <div className="flex items-center justify-between">
              <h3 className="flex items-center gap-1.5 text-xs font-bold text-slate-700">
                <CalendarClock className="h-4 w-4 text-blue-600" />
                2. 방문 약속 일시
              </h3>
              {scheduledAt && (
                <button
                  type="button"
                  onClick={() => setScheduledAt(undefined)}
                  className="text-[11px] font-semibold text-slate-400 underline"
                >
                  일정 지우기
                </button>
              )}
            </div>

            <div className="flex flex-wrap gap-1.5">
              {[
                { label: '오늘 오후 2시', ts: makePresetSchedule(0, 14) },
                { label: '오늘 오후 5시', ts: makePresetSchedule(0, 17) },
                { label: '내일 오전 10시', ts: makePresetSchedule(1, 10) },
                { label: '내일 오후 3시', ts: makePresetSchedule(1, 15) },
              ].map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => setScheduledAt(preset.ts)}
                  className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-bold text-slate-700 active:bg-slate-100"
                >
                  {preset.label}
                </button>
              ))}
            </div>

            <input
              type="datetime-local"
              value={toDatetimeLocalValue(scheduledAt)}
              onChange={(e) => {
                const v = e.target.value;
                setScheduledAt(v ? new Date(v).getTime() : undefined);
              }}
              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-slate-800 focus:border-blue-500 focus:outline-none"
            />
            {scheduledAt && (
              <p className="text-[11px] font-bold text-blue-700">
                선택된 약속: {formatScheduleLabel(scheduledAt)}
              </p>
            )}
          </section>

          {/* 3. Dispatch Decision: Undecided vs Direct vs Kakao */}
          <section className="space-y-3">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">
              3. 출동 / 배차 결정
            </h3>
            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => handleSelectDispatchType('undecided')}
                className={`flex flex-col items-center justify-center gap-1 rounded-2xl border-2 py-2.5 text-xs font-bold transition ${
                  dispatchType === 'undecided'
                    ? 'border-slate-900 bg-slate-900 text-white'
                    : 'border-slate-200 bg-white text-slate-500'
                }`}
              >
                <Clock className="h-4 w-4" />
                결정 대기
              </button>
              <button
                type="button"
                onClick={() => handleSelectDispatchType('direct')}
                className={`flex flex-col items-center justify-center gap-1 rounded-2xl border-2 py-2.5 text-xs font-bold transition ${
                  dispatchType === 'direct'
                    ? 'border-blue-600 bg-blue-50 text-blue-700'
                    : 'border-slate-200 bg-white text-slate-500'
                }`}
              >
                <Wrench className="h-4 w-4" />
                직접 출동
              </button>
              <button
                type="button"
                onClick={() => handleSelectDispatchType('kakao')}
                className={`flex flex-col items-center justify-center gap-1 rounded-2xl border-2 py-2.5 text-xs font-bold transition ${
                  dispatchType === 'kakao'
                    ? 'border-amber-500 bg-amber-50 text-amber-800'
                    : 'border-slate-200 bg-white text-slate-500'
                }`}
              >
                <MessageCircle className="h-4 w-4" />
                카톡 배차
              </button>
            </div>

            {dispatchType === 'kakao' && (
              <div className="space-y-3 rounded-2xl border border-amber-200 bg-amber-50/60 p-3.5">
                <div>
                  <label className="mb-1.5 flex items-center gap-1 text-xs font-bold text-amber-900">
                    <UserCheck className="h-3.5 w-3.5" />
                    배차할 기사님 선택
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

                <div className="rounded-xl bg-white p-3 border border-amber-200/80">
                  <div className="mb-1.5 flex items-center justify-between">
                    <span className="text-[11px] font-bold text-slate-500">
                      카톡 전송용 오더 양식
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

          {/* 4. Status */}
          <section className="space-y-2">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">
              4. 진행 상태
            </h3>
            <div className="grid grid-cols-5 gap-1.5">
              {(Object.keys(ORDER_STATUS_LABELS) as OrderStatus[]).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatus(st)}
                  className={`rounded-xl py-2 text-[11px] font-bold transition ${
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

          {/* 5. Finance, Receipt & Settlement */}
          <section className="space-y-3 rounded-2xl border border-slate-200 bg-slate-50/70 p-3.5">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                5. 금액 · 증빙 · 정산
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

            {dispatchType === 'direct' && (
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
            )}

            {dispatchType === 'kakao' && (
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

            {/* Receipt / Tax Invoice Tracking */}
            <div className="grid grid-cols-5 gap-2 items-end">
              <div className="col-span-3">
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  증빙 구분 (세금계산서/현금영수증)
                </label>
                <select
                  value={receiptType}
                  onChange={(e) => {
                    const next = e.target.value as ReceiptType;
                    setReceiptType(next);
                    if (next === 'none') setReceiptIssued(false);
                  }}
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-medium focus:border-blue-500 focus:outline-none"
                >
                  {(Object.keys(RECEIPT_TYPE_LABELS) as ReceiptType[]).map((rt) => (
                    <option key={rt} value={rt}>
                      {RECEIPT_TYPE_LABELS[rt]}
                    </option>
                  ))}
                </select>
              </div>
              <div className="col-span-2">
                {receiptType !== 'none' && (
                  <label className="flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white py-2 text-xs font-bold text-slate-700">
                    <input
                      type="checkbox"
                      checked={receiptIssued}
                      onChange={(e) => setReceiptIssued(e.target.checked)}
                      className="h-4 w-4 rounded accent-emerald-600"
                    />
                    발행 완료
                  </label>
                )}
              </div>
            </div>
          </section>

          {/* 6. Memo */}
          <section>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              현장 / 정산 메모
            </label>
            <textarea
              value={memo}
              onChange={(e) => setMemo(e.target.value)}
              rows={2}
              placeholder="작업 특이사항, 견적 안내, 정산 약속 등"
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
            {existing ? '수정 내용 저장' : '오더 저장하기'}
          </button>
        </div>
      </div>
    </div>
  );
};
