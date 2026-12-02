import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  Bell,
  BellRing,
  CheckCircle2,
  ClipboardPaste,
  KeyRound,
  MapPin,
  PhoneCall,
  RefreshCw,
  Search,
  ShieldAlert,
  Sparkles,
} from 'lucide-react';
import {
  CallLogEntry,
  EnrichedSmsItem,
  OrderRecord,
  SmsEntry,
  SmsSource,
} from '../types/domain';
import { enrichSmsWithCallContext, parseKoreanAddressSms } from '../utils/addressParser';
import { formatShortDateTime } from '../utils/kakaoFormatter';
import { NativePermissionStatus, SyncDiagnostics } from '../services/androidBridge';
import { OrderDraftInput } from './OrderFormModal';

interface Props {
  smsList: SmsEntry[];
  calls: CallLogEntry[];
  orders: OrderRecord[];
  isSimulated: boolean;
  isLoading: boolean;
  permissions: NativePermissionStatus;
  diagnostics: SyncDiagnostics;
  onRefresh: () => void;
  onRequestPermissions: () => void;
  onOpenNotificationAccess: () => void;
  onCreateFromDraft: (draft: OrderDraftInput) => void;
  onOpenExistingOrder: (orderId: string) => void;
}

type SmsFilter = 'address' | 'clean' | 'all';

const SOURCE_BADGE: Record<SmsSource, { label: string; className: string }> = {
  sms: { label: 'SMS', className: 'bg-slate-100 text-slate-600' },
  mms: { label: '장문LMS', className: 'bg-blue-50 text-blue-700' },
  rcs_db: { label: '채팅+', className: 'bg-indigo-50 text-indigo-700' },
  rcs_notif: { label: '채팅+알림', className: 'bg-violet-50 text-violet-700' },
};

function formatDuration(sec: number): string {
  if (!sec) return '0초';
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return m > 0 ? `${m}분 ${s}초` : `${s}초`;
}

export const SmsInboxTab: React.FC<Props> = ({
  smsList,
  calls,
  orders,
  isSimulated,
  isLoading,
  permissions,
  diagnostics,
  onRefresh,
  onRequestPermissions,
  onOpenNotificationAccess,
  onCreateFromDraft,
  onOpenExistingOrder,
}) => {
  const [filter, setFilter] = useState<SmsFilter>('address');
  const [search, setSearch] = useState('');
  const [showPasteBox, setShowPasteBox] = useState(false);
  const [quickPaste, setQuickPaste] = useState('');

  const enrichedItems: EnrichedSmsItem[] = useMemo(
    () => enrichSmsWithCallContext(smsList, calls, orders),
    [smsList, calls, orders],
  );

  const addressItems = useMemo(
    () => enrichedItems.filter((item) => !item.isNoise && item.parsed.hasAddressConfidence),
    [enrichedItems],
  );

  const cleanItems = useMemo(
    () => enrichedItems.filter((item) => !item.isNoise),
    [enrichedItems],
  );

  const displayedItems = useMemo(() => {
    const base =
      filter === 'address' ? addressItems : filter === 'clean' ? cleanItems : enrichedItems;
    const q = search.trim().toLowerCase();
    if (!q) return base;
    return base.filter((item) => {
      return (
        item.sms.body.toLowerCase().includes(q) ||
        item.resolvedName.toLowerCase().includes(q) ||
        item.resolvedPhone.toLowerCase().includes(q) ||
        item.parsed.address.toLowerCase().includes(q)
      );
    });
  }, [filter, addressItems, cleanItems, enrichedItems, search]);

  const handleRegisterSms = (item: EnrichedSmsItem) => {
    if (item.alreadyLinkedOrderId) {
      onOpenExistingOrder(item.alreadyLinkedOrderId);
      return;
    }
    onCreateFromDraft({
      prefill: {
        customerPhone: item.resolvedPhone || item.parsed.phoneInBody,
        customerName: item.resolvedName,
        address: item.parsed.address,
        doorCode: item.parsed.doorCode,
        symptom: item.parsed.symptom,
        rawSmsBody: item.sms.body,
        callTimestamp: item.relatedCall?.timestamp,
        sourceCallId: item.relatedCall?.id,
        sourceSmsId: item.sms.id,
      },
    });
  };

  const handleQuickPasteCreate = () => {
    if (!quickPaste.trim()) return;
    const parsed = parseKoreanAddressSms(quickPaste);
    onCreateFromDraft({
      prefill: {
        customerPhone: parsed.phoneInBody,
        address: parsed.address || quickPaste.trim(),
        doorCode: parsed.doorCode,
        symptom: parsed.symptom,
        rawSmsBody: quickPaste.trim(),
      },
    });
    setQuickPaste('');
    setShowPasteBox(false);
  };

  const needsCorePermissions =
    permissions.isNativeAndroid &&
    (permissions.sms !== 'granted' ||
      permissions.callLog !== 'granted' ||
      permissions.notifications !== 'granted');

  const needsNotificationAccess = permissions.isNativeAndroid && !permissions.notificationAccess;

  return (
    <div className="space-y-3.5 pb-24">
      {/* 1. Core Android Permissions Banner (SMS + CallLog + Push Notification) */}
      {needsCorePermissions && (
        <div className="rounded-3xl border border-amber-200 bg-amber-50 p-4">
          <div className="flex items-start gap-3">
            <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
            <div className="flex-1">
              <p className="text-sm font-bold text-amber-950">문자·통화·알림 권한 허용 필요</p>
              <p className="mt-1 text-xs leading-relaxed text-amber-900/80">
                문자({permissions.sms === 'granted' ? '허용' : '미허용'}) · 통화참고(
                {permissions.callLog === 'granted' ? '허용' : '미허용'}) · 새 주소 알림(
                {permissions.notifications === 'granted' ? '허용' : '미허용'}). 권한을 허용하면
                새 주소 문자가 올 때 상단 알림으로 바로 등록할 수 있습니다.
              </p>
              <button
                type="button"
                onClick={onRequestPermissions}
                className="mt-3 rounded-xl bg-amber-600 px-4 py-2 text-xs font-bold text-white shadow-xs active:bg-amber-700"
              >
                권한 허용하기
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 2. Samsung 채팅+ (RCS) Notification Access Banner */}
      {needsNotificationAccess && (
        <div className="rounded-3xl border border-violet-200 bg-violet-50 p-4">
          <div className="flex items-start gap-3">
            <BellRing className="mt-0.5 h-5 w-5 shrink-0 text-violet-700" />
            <div className="flex-1">
              <p className="text-xs font-extrabold text-violet-950">
                삼성 채팅+(RCS) 주소 문자 도착 시 상단 알림 받기
              </p>
              <p className="mt-1 text-[11px] leading-relaxed text-violet-900/80">
                갤럭시 기본 문자앱의 <strong>채팅+</strong> 주소 문자가 도착할 때 바로 알림을
                띄우려면 알림 접근에서 <strong>콜배차119</strong> 를 허용해 주세요. (카톡 알림은
                제외됩니다)
              </p>
              <button
                type="button"
                onClick={onOpenNotificationAccess}
                className="mt-2.5 rounded-xl bg-violet-700 px-3.5 py-2 text-xs font-bold text-white shadow-xs active:bg-violet-800"
              >
                알림 접근 설정 열기
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 3. Sync Status Strip + Quick Paste Toggle */}
      <div className="rounded-2xl bg-white border border-slate-200 px-4 py-3 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <p className="text-xs font-bold text-slate-900">
                {isSimulated ? '웹 미리보기 (샘플 문자함)' : '수신 문자함 (주소록 번호 포함)'}
              </p>
              {permissions.addressAlertEnabled && permissions.notifications === 'granted' && (
                <span className="inline-flex items-center gap-0.5 rounded-md bg-emerald-50 px-1.5 py-0.5 text-[10px] font-bold text-emerald-700">
                  <Bell className="h-2.5 w-2.5" /> 알림 ON
                </span>
              )}
            </div>
            <p className="text-[11px] text-slate-500">
              주소 감지 {addressItems.length}건 · 수신 문자 {cleanItems.length}건
              {!isSimulated && (
                <>
                  {' '}
                  (SMS {diagnostics.smsCount} / LMS {diagnostics.mmsCount} / 채팅+{' '}
                  {diagnostics.rcsDbCount + diagnostics.notificationCount})
                </>
              )}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={() => setShowPasteBox((v) => !v)}
              className={`rounded-xl px-2.5 py-2 text-xs font-bold border transition ${
                showPasteBox
                  ? 'border-indigo-300 bg-indigo-50 text-indigo-700'
                  : 'border-slate-200 bg-white text-slate-700'
              }`}
              title="문자 붙여넣기"
            >
              <ClipboardPaste className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={onRefresh}
              disabled={isLoading}
              className="flex items-center gap-1 rounded-xl bg-slate-900 px-3 py-2 text-xs font-bold text-white active:scale-95 transition disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${isLoading ? 'animate-spin' : ''}`} />
              새로고침
            </button>
          </div>
        </div>

        {(diagnostics.smsError || diagnostics.callError) && (
          <p className="rounded-xl bg-rose-50 px-2.5 py-1.5 text-[11px] font-medium text-rose-700">
            {diagnostics.smsError ? `문자 오류: ${diagnostics.smsError} ` : ''}
            {diagnostics.callError ? `통화 참고 오류: ${diagnostics.callError}` : ''}
          </p>
        )}

        {showPasteBox && (
          <div className="space-y-2 border-t border-slate-100 pt-2.5">
            <textarea
              value={quickPaste}
              onChange={(e) => setQuickPaste(e.target.value)}
              rows={2}
              placeholder="복사한 주소 문자를 붙여넣으면 주소·비번·증상을 자동 분석해 등록창을 엽니다."
              className="w-full rounded-xl border border-indigo-200 bg-indigo-50/40 p-2.5 text-xs focus:border-indigo-500 focus:bg-white focus:outline-none"
            />
            <button
              type="button"
              disabled={!quickPaste.trim()}
              onClick={handleQuickPasteCreate}
              className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-indigo-600 py-2 text-xs font-bold text-white disabled:opacity-40"
            >
              <Sparkles className="h-3.5 w-3.5" />
              주소 분석 후 오더 등록
            </button>
          </div>
        )}
      </div>

      {/* 4. Search & Filter Tabs */}
      <div className="space-y-2">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="보낸 사람, 전화번호, 주소, 문자 내용 검색..."
            className="w-full rounded-2xl border border-slate-200 bg-white py-2.5 pl-10 pr-4 text-sm shadow-xs focus:border-blue-500 focus:outline-none"
          />
        </div>

        <div className="grid grid-cols-3 gap-1 rounded-2xl bg-slate-200/70 p-1">
          <button
            type="button"
            onClick={() => setFilter('address')}
            className={`rounded-xl py-2 text-xs font-bold transition ${
              filter === 'address' ? 'bg-white text-blue-700 shadow-xs' : 'text-slate-600'
            }`}
          >
            주소 문자 ({addressItems.length})
          </button>
          <button
            type="button"
            onClick={() => setFilter('clean')}
            className={`rounded-xl py-2 text-xs font-bold transition ${
              filter === 'clean' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
            }`}
          >
            일반 문자 ({cleanItems.length})
          </button>
          <button
            type="button"
            onClick={() => setFilter('all')}
            className={`rounded-xl py-2 text-xs font-bold transition ${
              filter === 'all' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
            }`}
          >
            전체 ({enrichedItems.length})
          </button>
        </div>
      </div>

      {/* 5. SMS Cards */}
      {displayedItems.length === 0 ? (
        <div className="rounded-3xl border border-dashed border-slate-300 bg-white p-8 text-center space-y-1.5">
          <p className="text-sm font-bold text-slate-700">
            {filter === 'address'
              ? '감지된 주소 문자가 없습니다'
              : '표시할 수신 문자가 없습니다'}
          </p>
          <p className="text-xs text-slate-500">
            {filter === 'address'
              ? "'일반 문자' 탭에서 다른 문자를 직접 선택해 등록하거나, 문자 복사 후 앱을 열면 바로 등록됩니다."
              : '새로고침을 눌러 최신 문자를 불러오세요.'}
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {displayedItems.map((item) => {
            const { sms, parsed, relatedCall } = item;
            const srcBadge = sms.source ? SOURCE_BADGE[sms.source] : undefined;
            const displayTitle = item.resolvedName
              ? item.resolvedName
              : item.resolvedPhone || '발신번호 미표시';

            return (
              <article
                key={sms.id}
                className="rounded-3xl border border-slate-200/80 bg-white p-4 shadow-xs space-y-2.5"
              >
                {/* Header: Sender Name + Phone + Source + Action Button */}
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[15px] font-extrabold text-slate-900">
                        {displayTitle}
                      </span>
                      {srcBadge && (
                        <span
                          className={`rounded-md px-1.5 py-0.5 text-[10px] font-bold ${srcBadge.className}`}
                        >
                          {srcBadge.label}
                        </span>
                      )}
                      {item.existingOrderCount > 0 && (
                        <span className="rounded-md bg-indigo-50 px-1.5 py-0.5 text-[10px] font-bold text-indigo-700">
                          기존 거래 {item.existingOrderCount}건
                        </span>
                      )}
                    </div>

                    <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
                      {item.resolvedName && item.resolvedPhone && (
                        <span className="font-semibold text-slate-700">{item.resolvedPhone}</span>
                      )}
                      <span>{formatShortDateTime(sms.timestamp)}</span>
                      {relatedCall && (
                        <span className="inline-flex items-center gap-1 rounded-md bg-emerald-50 px-1.5 py-0.5 text-[10px] font-bold text-emerald-700">
                          <PhoneCall className="h-2.5 w-2.5" />
                          {formatShortDateTime(relatedCall.timestamp)} 통화{' '}
                          {formatDuration(relatedCall.durationSeconds)}
                        </span>
                      )}
                    </div>
                  </div>

                  {item.alreadyLinkedOrderId ? (
                    <button
                      type="button"
                      onClick={() => handleRegisterSms(item)}
                      className="inline-flex shrink-0 items-center gap-1 rounded-xl bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-700"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" /> 등록됨
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => handleRegisterSms(item)}
                      className="inline-flex shrink-0 items-center gap-1 rounded-xl bg-blue-600 px-3.5 py-2 text-xs font-bold text-white shadow-xs active:bg-blue-700"
                    >
                      오더 등록 <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>

                {/* Extracted Address Box */}
                {parsed.address && (
                  <div className="rounded-2xl bg-blue-50/70 border border-blue-100 px-3.5 py-2.5 space-y-1.5">
                    <div className="flex items-start gap-1.5 text-sm font-extrabold text-slate-900">
                      <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-blue-600" />
                      <span>{parsed.address}</span>
                    </div>
                    {(parsed.doorCode || parsed.symptom) && (
                      <div className="flex flex-wrap items-center gap-1.5 pl-5.5">
                        {parsed.doorCode && (
                          <span className="inline-flex items-center gap-1 rounded-md bg-white border border-slate-200 px-1.5 py-0.5 text-[11px] font-semibold text-slate-700">
                            <KeyRound className="h-3 w-3" /> {parsed.doorCode}
                          </span>
                        )}
                        {parsed.symptom && (
                          <span className="text-xs text-slate-600">{parsed.symptom}</span>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {/* Raw SMS Body */}
                <p className="rounded-2xl bg-slate-50 px-3.5 py-2.5 text-xs leading-relaxed text-slate-700 whitespace-pre-wrap">
                  {sms.body}
                </p>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
};
