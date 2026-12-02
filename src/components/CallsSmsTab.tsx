import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  BellRing,
  CheckCircle2,
  ClipboardPaste,
  KeyRound,
  MapPin,
  MessageSquareText,
  PhoneIncoming,
  PhoneMissed,
  PhoneOutgoing,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  Wand2,
} from 'lucide-react';
import {
  CallLogEntry,
  MatchedCallSms,
  OrderRecord,
  SmsEntry,
  SmsSource,
  StandaloneAddressSms,
} from '../types/domain';
import {
  findStandaloneAddressSms,
  matchCallsWithSms,
  parseKoreanAddressSms,
} from '../utils/addressParser';
import { formatShortDateTime } from '../utils/kakaoFormatter';
import { NativePermissionStatus, SyncDiagnostics } from '../services/androidBridge';
import { OrderDraftInput } from './OrderFormModal';

interface Props {
  calls: CallLogEntry[];
  smsList: SmsEntry[];
  orders: OrderRecord[];
  isSimulated: boolean;
  isLoading: boolean;
  permissions: NativePermissionStatus;
  diagnostics: SyncDiagnostics;
  autoImportEnabled: boolean;
  onToggleAutoImport: (enabled: boolean) => void;
  onBatchAutoImport: () => void;
  onRefresh: () => void;
  onRequestPermissions: () => void;
  onOpenNotificationAccess: () => void;
  onCreateFromDraft: (draft: OrderDraftInput) => void;
  onOpenExistingOrder: (orderId: string) => void;
}

function formatDuration(sec: number): string {
  if (!sec) return '0초';
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return m > 0 ? `${m}분 ${s}초` : `${s}초`;
}

const SOURCE_BADGE: Record<SmsSource, { label: string; className: string }> = {
  sms: { label: 'SMS', className: 'bg-slate-100 text-slate-600' },
  mms: { label: '장문LMS', className: 'bg-blue-50 text-blue-700' },
  rcs_db: { label: '채팅+DB', className: 'bg-indigo-50 text-indigo-700' },
  rcs_notif: { label: '채팅+알림', className: 'bg-violet-50 text-violet-700' },
  kakao_notif: { label: '카톡알림', className: 'bg-amber-100 text-amber-800' },
};

export const CallsSmsTab: React.FC<Props> = ({
  calls,
  smsList,
  orders,
  isSimulated,
  isLoading,
  permissions,
  diagnostics,
  autoImportEnabled,
  onToggleAutoImport,
  onBatchAutoImport,
  onRefresh,
  onRequestPermissions,
  onOpenNotificationAccess,
  onCreateFromDraft,
  onOpenExistingOrder,
}) => {
  const [subTab, setSubTab] = useState<'addresses' | 'calls' | 'sms'>('addresses');
  const [onlyIncomingCalls, setOnlyIncomingCalls] = useState<boolean>(true);
  const [quickPaste, setQuickPaste] = useState('');

  const matchedCalls: MatchedCallSms[] = useMemo(
    () => matchCallsWithSms(calls, smsList, orders),
    [calls, smsList, orders],
  );

  const matchedWithAddress = useMemo(
    () => matchedCalls.filter((m) => Boolean(m.parsedSms?.hasAddressConfidence)),
    [matchedCalls],
  );

  const standaloneAddressSms: StandaloneAddressSms[] = useMemo(
    () => findStandaloneAddressSms(smsList, matchedCalls, orders),
    [smsList, matchedCalls, orders],
  );

  const totalAddressItemsCount = matchedWithAddress.length + standaloneAddressSms.length;

  const filteredCalls = useMemo(() => {
    if (!onlyIncomingCalls) return matchedCalls;
    return matchedCalls.filter(
      (m) => m.call.callType !== 'outgoing' || Boolean(m.parsedSms?.hasAddressConfidence),
    );
  }, [matchedCalls, onlyIncomingCalls]);

  const existingSmsIds = useMemo(
    () => new Set(orders.map((o) => o.sourceSmsId).filter(Boolean)),
    [orders],
  );

  const parsedSmsEntries = useMemo(() => {
    return [...smsList]
      .sort((a, b) => b.timestamp - a.timestamp)
      .map((sms) => ({
        sms,
        parsed: parseKoreanAddressSms(sms.body),
        alreadyRegistered: existingSmsIds.has(sms.id),
      }));
  }, [smsList, existingSmsIds]);

  const unimportedAddressSmsCount = useMemo(
    () =>
      parsedSmsEntries.filter((x) => x.parsed.hasAddressConfidence && !x.alreadyRegistered).length,
    [parsedSmsEntries],
  );

  const handleQuickPasteCreate = () => {
    if (!quickPaste.trim()) return;
    const parsed = parseKoreanAddressSms(quickPaste);
    onCreateFromDraft({
      prefill: {
        customerPhone: parsed.phoneInBody,
        address: parsed.address,
        doorCode: parsed.doorCode,
        symptom: parsed.symptom,
        rawSmsBody: quickPaste.trim(),
      },
    });
    setQuickPaste('');
  };

  const handleRegisterMatched = (item: MatchedCallSms) => {
    if (item.alreadyLinkedOrderId) {
      onOpenExistingOrder(item.alreadyLinkedOrderId);
      return;
    }
    onCreateFromDraft({
      prefill: {
        customerPhone: item.call.phoneNumber,
        customerName: item.call.contactName ?? '',
        address: item.parsedSms?.address ?? '',
        doorCode: item.parsedSms?.doorCode ?? '',
        symptom: item.parsedSms?.symptom ?? '',
        rawSmsBody: item.matchedSms?.body,
        callTimestamp: item.call.timestamp,
        sourceCallId: item.call.id,
        sourceSmsId: item.matchedSms?.id,
      },
    });
  };

  const handleRegisterStandalone = (item: StandaloneAddressSms) => {
    if (item.alreadyLinkedOrderId) {
      onOpenExistingOrder(item.alreadyLinkedOrderId);
      return;
    }
    onCreateFromDraft({
      prefill: {
        customerPhone: item.parsed.phoneInBody || item.sms.phoneNumber,
        customerName: item.sms.senderName ?? '',
        address: item.parsed.address,
        doorCode: item.parsed.doorCode,
        symptom: item.parsed.symptom,
        rawSmsBody: item.sms.body,
        sourceSmsId: item.sms.id,
      },
    });
  };

  const needsPermission =
    permissions.isNativeAndroid &&
    (permissions.callLog !== 'granted' || permissions.sms !== 'granted');

  const needsNotificationAccess = permissions.isNativeAndroid && !permissions.notificationAccess;

  const renderCallCard = (item: MatchedCallSms) => {
    const { call, callCount, matchedSms, parsedSms } = item;
    const CallIcon =
      call.callType === 'missed' || call.callType === 'rejected'
        ? PhoneMissed
        : call.callType === 'outgoing'
          ? PhoneOutgoing
          : PhoneIncoming;
    const callColor =
      call.callType === 'missed' || call.callType === 'rejected'
        ? 'text-rose-500 bg-rose-50'
        : call.callType === 'outgoing'
          ? 'text-slate-600 bg-slate-100'
          : 'text-blue-600 bg-blue-50';
    const srcBadge = matchedSms?.source ? SOURCE_BADGE[matchedSms.source] : undefined;

    return (
      <div
        key={call.id}
        className="rounded-3xl border border-slate-200/80 bg-white p-4 shadow-xs space-y-3"
      >
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className={`shrink-0 rounded-2xl p-2.5 ${callColor}`}>
              <CallIcon className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-sm font-extrabold text-slate-900">{call.phoneNumber}</span>
                {callCount > 1 && (
                  <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-600">
                    {callCount}회 통화
                  </span>
                )}
                {item.existingOrderCount > 0 && (
                  <span className="rounded-md bg-indigo-50 px-1.5 py-0.5 text-[10px] font-bold text-indigo-700">
                    기존 {item.existingOrderCount}건
                  </span>
                )}
              </div>
              <p className="text-[11px] text-slate-500 truncate">
                {call.contactName ? `${call.contactName} · ` : ''}
                {formatShortDateTime(call.timestamp)} · 통화 {formatDuration(call.durationSeconds)}
              </p>
            </div>
          </div>

          {item.alreadyLinkedOrderId ? (
            <button
              type="button"
              onClick={() => handleRegisterMatched(item)}
              className="inline-flex shrink-0 items-center gap-1 rounded-xl bg-emerald-50 px-3 py-1.5 text-xs font-bold text-emerald-700"
            >
              <CheckCircle2 className="h-3.5 w-3.5" /> 접수됨
            </button>
          ) : (
            <button
              type="button"
              onClick={() => handleRegisterMatched(item)}
              className="inline-flex shrink-0 items-center gap-1 rounded-xl bg-blue-600 px-3 py-2 text-xs font-bold text-white shadow-xs active:bg-blue-700"
            >
              접수하기 <ArrowRight className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        {matchedSms ? (
          <div className="rounded-2xl bg-slate-50 border border-slate-200/70 p-3 space-y-1.5">
            <div className="flex items-center justify-between text-[11px]">
              <div className="flex items-center gap-1.5">
                <span className="inline-flex items-center gap-1 font-bold text-emerald-700">
                  <MessageSquareText className="h-3.5 w-3.5" />
                  동일번호 문자 매칭
                </span>
                {srcBadge && (
                  <span
                    className={`rounded-md px-1.5 py-0.5 text-[10px] font-bold ${srcBadge.className}`}
                  >
                    {srcBadge.label}
                  </span>
                )}
              </div>
              <span className="text-slate-400">{formatShortDateTime(matchedSms.timestamp)}</span>
            </div>

            {parsedSms?.address && (
              <div className="flex items-start gap-1.5 text-xs font-bold text-slate-900">
                <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-blue-600" />
                <span>{parsedSms.address}</span>
              </div>
            )}

            <div className="flex flex-wrap gap-1.5">
              {parsedSms?.doorCode && (
                <span className="inline-flex items-center gap-1 rounded-md bg-white border border-slate-200 px-1.5 py-0.5 text-[11px] font-semibold text-slate-700">
                  <KeyRound className="h-3 w-3" /> {parsedSms.doorCode}
                </span>
              )}
              {parsedSms?.symptom && (
                <span className="text-[11px] text-slate-600">{parsedSms.symptom}</span>
              )}
            </div>

            {!parsedSms?.address && (
              <p className="text-xs text-slate-600 whitespace-pre-wrap">{matchedSms.body}</p>
            )}
          </div>
        ) : (
          <p className="text-[11px] text-slate-400 pl-1">
            이 번호로 수신된 문자가 없습니다. (접수하기를 눌러 직접 입력 가능)
          </p>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-3.5 pb-24">
      {/* 1. Android Permission Warning */}
      {needsPermission && (
        <div className="rounded-3xl border border-amber-200 bg-amber-50 p-4">
          <div className="flex items-start gap-3">
            <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
            <div className="flex-1">
              <p className="text-sm font-bold text-amber-950">통화기록·문자 권한이 필요합니다</p>
              <p className="mt-1 text-xs leading-relaxed text-amber-900/80">
                통화기록({permissions.callLog === 'granted' ? '허용됨' : '미허용'}) · 문자(
                {permissions.sms === 'granted' ? '허용됨' : '미허용'}). 안드로이드 13 이상에서는
                앱 정보 → 우측 상단 ⋮ → &lsquo;제한된 설정 허용&rsquo; 후 허용해 주세요.
              </p>
              <button
                type="button"
                onClick={onRequestPermissions}
                className="mt-3 rounded-xl bg-amber-600 px-4 py-2 text-xs font-bold text-white shadow-xs active:bg-amber-700"
              >
                권한 허용하고 불러오기
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 2. Samsung 채팅+ (RCS) Notification Auto-Capture Card */}
      {needsNotificationAccess && (
        <div className="rounded-3xl border border-violet-200 bg-violet-50 p-4">
          <div className="flex items-start gap-3">
            <BellRing className="mt-0.5 h-5 w-5 shrink-0 text-violet-700" />
            <div className="flex-1">
              <p className="text-xs font-extrabold text-violet-950">
                삼성 채팅+(RCS) 문자도 자동 수집하기
              </p>
              <p className="mt-1 text-[11px] leading-relaxed text-violet-900/80">
                갤럭시 기본 문자앱의 <strong>채팅+(RCS)</strong> 문자는 일반 문자함에 저장되지
                않아 알림 접근을 켜면 문자앱 알림에서만 주소가 자동 수집됩니다. (카톡 알림 제외)
              </p>
              <button
                type="button"
                onClick={onOpenNotificationAccess}
                className="mt-2.5 rounded-xl bg-violet-700 px-3.5 py-2 text-xs font-bold text-white shadow-xs active:bg-violet-800"
              >
                알림 접근 설정 열기 (콜배차119 허용)
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 3. Sync Status & Diagnostics Strip */}
      <div className="rounded-2xl bg-white border border-slate-200 px-4 py-3 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <p className="text-xs font-bold text-slate-800">
              {isSimulated ? '웹 미리보기 모드 (샘플)' : '최근 14일 통화·문자 연동'}
            </p>
            <p className="text-[11px] text-slate-500">
              통화 {matchedCalls.length}명 · 문자 {smsList.length}건
              {!isSimulated && (
                <>
                  {' '}
                  (SMS {diagnostics.smsCount} / LMS {diagnostics.mmsCount} / 채팅+DB{' '}
                  {diagnostics.rcsDbCount} / 알림 {diagnostics.notificationCount})
                </>
              )}
            </p>
          </div>
          <button
            type="button"
            onClick={onRefresh}
            disabled={isLoading}
            className="flex shrink-0 items-center gap-1 rounded-xl bg-slate-900 px-3 py-2 text-xs font-bold text-white active:scale-95 transition disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isLoading ? 'animate-spin' : ''}`} />
            새로고침
          </button>
        </div>

        {(diagnostics.callError || diagnostics.smsError) && (
          <p className="rounded-xl bg-rose-50 px-2.5 py-1.5 text-[11px] font-medium text-rose-700">
            {diagnostics.callError ? `통화 오류: ${diagnostics.callError} ` : ''}
            {diagnostics.smsError ? `문자 오류: ${diagnostics.smsError}` : ''}
          </p>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2.5">
          <label className="flex items-center gap-2 text-xs font-semibold text-slate-700">
            <input
              type="checkbox"
              checked={autoImportEnabled}
              onChange={(e) => onToggleAutoImport(e.target.checked)}
              className="h-4 w-4 rounded accent-blue-600"
            />
            새 주소 문자 자동 접수
          </label>
          {unimportedAddressSmsCount > 0 && (
            <button
              type="button"
              onClick={onBatchAutoImport}
              className="inline-flex items-center gap-1 rounded-xl bg-emerald-600 px-3 py-1.5 text-[11px] font-bold text-white active:bg-emerald-700"
            >
              <Wand2 className="h-3.5 w-3.5" />
              주소 문자 {unimportedAddressSmsCount}건 일괄 수집
            </button>
          )}
        </div>
      </div>

      {/* 4. Quick Paste SMS Box */}
      <div className="rounded-3xl border border-indigo-100 bg-white p-4 shadow-xs">
        <div className="flex items-center gap-1.5 text-xs font-bold text-indigo-700">
          <ClipboardPaste className="h-4 w-4" />
          문자 주소 빠른 붙여넣기 접수
        </div>
        <textarea
          value={quickPaste}
          onChange={(e) => setQuickPaste(e.target.value)}
          rows={2}
          placeholder="주소가 담긴 문자를 붙여넣으면 주소·비번·증상을 자동 분석해 접수창을 엽니다."
          className="mt-2 w-full rounded-2xl border border-slate-200 bg-slate-50 p-3 text-xs focus:border-indigo-500 focus:bg-white focus:outline-none"
        />
        <button
          type="button"
          disabled={!quickPaste.trim()}
          onClick={handleQuickPasteCreate}
          className="mt-2 flex w-full items-center justify-center gap-1.5 rounded-xl bg-indigo-600 py-2.5 text-xs font-bold text-white disabled:opacity-40 active:bg-indigo-700"
        >
          <Sparkles className="h-3.5 w-3.5" />
          주소 자동 분석 후 접수 등록
        </button>
      </div>

      {/* 5. Sub-tabs: Addresses (Default, zero noise!) / Calls / All SMS */}
      <div className="grid grid-cols-3 gap-1 rounded-2xl bg-slate-200/70 p-1">
        <button
          type="button"
          onClick={() => setSubTab('addresses')}
          className={`rounded-xl py-2 text-xs font-bold transition ${
            subTab === 'addresses' ? 'bg-white text-blue-700 shadow-xs' : 'text-slate-600'
          }`}
        >
          주소 감지 ({totalAddressItemsCount})
        </button>
        <button
          type="button"
          onClick={() => setSubTab('calls')}
          className={`rounded-xl py-2 text-xs font-bold transition ${
            subTab === 'calls' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
          }`}
        >
          최근 통화 ({filteredCalls.length})
        </button>
        <button
          type="button"
          onClick={() => setSubTab('sms')}
          className={`rounded-xl py-2 text-xs font-bold transition ${
            subTab === 'sms' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
          }`}
        >
          전체 문자 ({parsedSmsEntries.length})
        </button>
      </div>

      {/* 6. Content Area */}
      {subTab === 'addresses' && (
        <div className="space-y-4">
          {totalAddressItemsCount === 0 ? (
            <div className="rounded-3xl border border-dashed border-slate-300 bg-white p-8 text-center space-y-1.5">
              <p className="text-sm font-bold text-slate-700">감지된 주소 문자가 없습니다</p>
              <p className="text-xs text-slate-500">
                고객에게 주소 문자가 오면 여기에 자동으로 정리됩니다.
              </p>
            </div>
          ) : (
            <>
              {matchedWithAddress.length > 0 && (
                <div className="space-y-2.5">
                  <p className="px-1 text-xs font-bold text-slate-500">
                    통화 + 동일번호 문자 매칭 ({matchedWithAddress.length}건)
                  </p>
                  {matchedWithAddress.map(renderCallCard)}
                </div>
              )}

              {standaloneAddressSms.length > 0 && (
                <div className="space-y-2.5">
                  <p className="px-1 text-xs font-bold text-slate-500">
                    주소 문자 단독 수신 ({standaloneAddressSms.length}건 · 통화목록에 없는 번호)
                  </p>
                  {standaloneAddressSms.map((item) => {
                    const { sms, parsed } = item;
                    const srcBadge = sms.source ? SOURCE_BADGE[sms.source] : undefined;
                    return (
                      <div
                        key={sms.id}
                        className="rounded-3xl border border-slate-200/80 bg-white p-4 shadow-xs space-y-2.5"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="text-sm font-extrabold text-slate-900">
                                {sms.phoneNumber || sms.senderName || '발신번호 미표시'}
                              </span>
                              {srcBadge && (
                                <span
                                  className={`rounded-md px-1.5 py-0.5 text-[10px] font-bold ${srcBadge.className}`}
                                >
                                  {srcBadge.label}
                                </span>
                              )}
                            </div>
                            <p className="text-[11px] text-slate-400">
                              {sms.senderName && sms.phoneNumber ? `${sms.senderName} · ` : ''}
                              {formatShortDateTime(sms.timestamp)}
                            </p>
                          </div>

                          {item.alreadyLinkedOrderId ? (
                            <button
                              type="button"
                              onClick={() => handleRegisterStandalone(item)}
                              className="inline-flex shrink-0 items-center gap-1 rounded-xl bg-emerald-50 px-3 py-1.5 text-xs font-bold text-emerald-700"
                            >
                              <CheckCircle2 className="h-3.5 w-3.5" /> 접수됨
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => handleRegisterStandalone(item)}
                              className="inline-flex shrink-0 items-center gap-1 rounded-xl bg-blue-600 px-3 py-2 text-xs font-bold text-white shadow-xs active:bg-blue-700"
                            >
                              접수하기 <ArrowRight className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>

                        <div className="rounded-2xl bg-blue-50/60 border border-blue-100 p-3 space-y-1.5">
                          <div className="flex items-start gap-1.5 text-xs font-bold text-slate-900">
                            <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-blue-600" />
                            <span>{parsed.address}</span>
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            {parsed.doorCode && (
                              <span className="inline-flex items-center gap-1 rounded-md bg-white border border-slate-200 px-1.5 py-0.5 text-[11px] font-semibold text-slate-700">
                                <KeyRound className="h-3 w-3" /> {parsed.doorCode}
                              </span>
                            )}
                            {parsed.symptom && (
                              <span className="text-[11px] text-slate-600">{parsed.symptom}</span>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          )}
        </div>
      )}

      {subTab === 'calls' && (
        <div className="space-y-3">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setOnlyIncomingCalls(true)}
              className={`rounded-xl px-3 py-1.5 text-xs font-bold ${
                onlyIncomingCalls
                  ? 'bg-slate-900 text-white'
                  : 'bg-white border border-slate-200 text-slate-600'
              }`}
            >
              수신·부재중만
            </button>
            <button
              type="button"
              onClick={() => setOnlyIncomingCalls(false)}
              className={`rounded-xl px-3 py-1.5 text-xs font-bold ${
                !onlyIncomingCalls
                  ? 'bg-slate-900 text-white'
                  : 'bg-white border border-slate-200 text-slate-600'
              }`}
            >
              발신 포함 전체 ({matchedCalls.length})
            </button>
          </div>

          {filteredCalls.length === 0 ? (
            <div className="rounded-3xl border border-dashed border-slate-300 bg-white p-8 text-center text-xs text-slate-500">
              불러온 최근 통화 내역이 없습니다.
            </div>
          ) : (
            filteredCalls.map(renderCallCard)
          )}
        </div>
      )}

      {subTab === 'sms' && (
        <div className="space-y-3">
          {parsedSmsEntries.length === 0 ? (
            <div className="rounded-3xl border border-dashed border-slate-300 bg-white p-8 text-center text-xs text-slate-500">
              불러온 최근 문자가 없습니다.
            </div>
          ) : (
            parsedSmsEntries.map(({ sms, parsed, alreadyRegistered }) => {
              const srcBadge = sms.source ? SOURCE_BADGE[sms.source] : undefined;
              return (
                <div
                  key={sms.id}
                  className="rounded-3xl border border-slate-200/80 bg-white p-4 shadow-xs space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-sm font-bold text-slate-900">
                          {sms.phoneNumber || sms.senderName || '발신번호 미표시'}
                        </span>
                        {srcBadge && (
                          <span
                            className={`rounded-md px-1.5 py-0.5 text-[10px] font-bold ${srcBadge.className}`}
                          >
                            {srcBadge.label}
                          </span>
                        )}
                        {parsed.hasAddressConfidence && (
                          <span className="rounded-md bg-emerald-50 px-1.5 py-0.5 text-[10px] font-bold text-emerald-700">
                            주소 감지
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-slate-400">
                        {sms.senderName && sms.phoneNumber ? `${sms.senderName} · ` : ''}
                        {formatShortDateTime(sms.timestamp)}
                      </p>
                    </div>
                    {alreadyRegistered ? (
                      <span className="inline-flex shrink-0 items-center gap-1 rounded-xl bg-emerald-50 px-2.5 py-1.5 text-xs font-bold text-emerald-700">
                        <CheckCircle2 className="h-3.5 w-3.5" /> 접수됨
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() =>
                          onCreateFromDraft({
                            prefill: {
                              customerPhone: parsed.phoneInBody || sms.phoneNumber,
                              customerName: sms.senderName ?? '',
                              address: parsed.address,
                              doorCode: parsed.doorCode,
                              symptom: parsed.symptom,
                              rawSmsBody: sms.body,
                              sourceSmsId: sms.id,
                            },
                          })
                        }
                        className="inline-flex shrink-0 items-center gap-1 rounded-xl bg-slate-900 px-3 py-1.5 text-xs font-bold text-white"
                      >
                        접수 <ArrowRight className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>

                  {parsed.address && (
                    <div className="flex items-start gap-1.5 rounded-xl bg-blue-50/70 px-3 py-2 text-xs font-bold text-blue-950">
                      <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-blue-600" />
                      <span>{parsed.address}</span>
                    </div>
                  )}

                  <p className="rounded-2xl bg-slate-50 p-3 text-xs leading-relaxed text-slate-700 whitespace-pre-wrap">
                    {sms.body}
                  </p>
                </div>
              );
            })
          )}
        </div>
      )}
    </div>
  );
};
