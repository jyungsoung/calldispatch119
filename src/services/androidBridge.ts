import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import { Clipboard } from '@capacitor/clipboard';
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { CallLogEntry, SmsEntry, SmsSource } from '../types/domain';
import { formatPhone, normalizePhone } from '../utils/phone';

export interface NativePermissionStatus {
  callLog: 'granted' | 'denied' | 'prompt';
  sms: 'granted' | 'denied' | 'prompt';
  notifications: 'granted' | 'denied' | 'prompt';
  notificationAccess: boolean;
  addressAlertEnabled: boolean;
  isNativeAndroid: boolean;
}

export interface SyncDiagnostics {
  smsCount: number;
  mmsCount: number;
  rcsDbCount: number;
  notificationCount: number;
  callError?: string;
  smsError?: string;
}

interface RawNativeCall {
  id: string;
  phoneNumber: string;
  contactName?: string;
  callType: 'incoming' | 'outgoing' | 'missed' | 'rejected';
  timestamp: number;
  durationSeconds: number;
}

interface RawNativeSms {
  id: string;
  phoneNumber: string;
  senderName?: string;
  body: string;
  timestamp: number;
  source?: SmsSource;
}

interface CallSmsBridgeNativePlugin {
  checkPermissions(): Promise<{ callLog: string; sms: string; notifications?: string }>;
  requestPermissions(): Promise<{ callLog: string; sms: string; notifications?: string }>;
  checkNotificationAccess(): Promise<{ granted: boolean }>;
  openNotificationAccessSettings(): Promise<void>;
  getAddressAlertSettings(): Promise<{ enabled: boolean; postPermissionGranted: boolean }>;
  setAddressAlertEnabled(options: { enabled: boolean }): Promise<{ enabled: boolean }>;
  sendTestAddressNotification(): Promise<void>;
  getRecentCalls(options: { limit: number; daysBack: number }): Promise<{ calls: RawNativeCall[] }>;
  getRecentSms(options: { limit: number; daysBack: number }): Promise<{
    messages: RawNativeSms[];
    smsCount?: number;
    mmsCount?: number;
    rcsDbCount?: number;
    notificationCount?: number;
    notificationAccessGranted?: boolean;
  }>;
  consumePendingSharedText(): Promise<{ text: string }>;
  consumePendingNotificationSms(): Promise<{ sms: RawNativeSms | null }>;
  shareToKakaoTalk(options: { text: string }): Promise<{ launchedKakao: boolean }>;
  dialPhone(options: { phoneNumber: string }): Promise<void>;
  openMapNavigation(options: {
    address: string;
    app: 'kakao' | 'naver' | 'tmap' | 'default';
  }): Promise<void>;
  addListener(
    eventName: 'smsReceived',
    listenerFunc: (sms: RawNativeSms) => void,
  ): Promise<PluginListenerHandle>;
  addListener(
    eventName: 'sharedTextReceived',
    listenerFunc: (payload: { text: string }) => void,
  ): Promise<PluginListenerHandle>;
  addListener(
    eventName: 'notificationSmsTapped',
    listenerFunc: (sms: RawNativeSms) => void,
  ): Promise<PluginListenerHandle>;
}

const CallSmsBridge = registerPlugin<CallSmsBridgeNativePlugin>('CallSmsBridge');

export function isNativeAndroid(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
}

function normalizePerm(val?: string): 'granted' | 'denied' | 'prompt' {
  if (val === 'granted') return 'granted';
  if (val === 'denied') return 'denied';
  return 'prompt';
}

function mapRawSms(m: RawNativeSms): SmsEntry {
  return {
    id: String(m.id || `sms_${Date.now()}`),
    phoneNumber: formatPhone(m.phoneNumber) || m.phoneNumber || '',
    normalizedPhone: normalizePhone(m.phoneNumber),
    senderName: m.senderName || undefined,
    body: m.body || '',
    timestamp: Number(m.timestamp || Date.now()),
    source: (m.source as SmsSource) ?? 'sms',
  };
}

export async function checkAndroidPermissions(): Promise<NativePermissionStatus> {
  if (!isNativeAndroid()) {
    return {
      callLog: 'granted',
      sms: 'granted',
      notifications: 'granted',
      notificationAccess: true,
      addressAlertEnabled: true,
      isNativeAndroid: false,
    };
  }
  try {
    const [permRes, notifRes, alertRes] = await Promise.allSettled([
      CallSmsBridge.checkPermissions(),
      CallSmsBridge.checkNotificationAccess(),
      CallSmsBridge.getAddressAlertSettings(),
    ]);
    const perm =
      permRes.status === 'fulfilled'
        ? permRes.value
        : { callLog: 'prompt', sms: 'prompt', notifications: 'prompt' };
    const notifGranted = notifRes.status === 'fulfilled' ? Boolean(notifRes.value.granted) : false;
    const alertEnabled = alertRes.status === 'fulfilled' ? Boolean(alertRes.value.enabled) : true;
    const postGranted =
      alertRes.status === 'fulfilled' ? Boolean(alertRes.value.postPermissionGranted) : false;

    return {
      callLog: normalizePerm(perm.callLog),
      sms: normalizePerm(perm.sms),
      notifications: postGranted ? 'granted' : normalizePerm(perm.notifications),
      notificationAccess: notifGranted,
      addressAlertEnabled: alertEnabled,
      isNativeAndroid: true,
    };
  } catch {
    return {
      callLog: 'prompt',
      sms: 'prompt',
      notifications: 'prompt',
      notificationAccess: false,
      addressAlertEnabled: true,
      isNativeAndroid: true,
    };
  }
}

export async function requestAndroidPermissions(): Promise<NativePermissionStatus> {
  if (!isNativeAndroid()) {
    return {
      callLog: 'granted',
      sms: 'granted',
      notifications: 'granted',
      notificationAccess: true,
      addressAlertEnabled: true,
      isNativeAndroid: false,
    };
  }
  await CallSmsBridge.requestPermissions().catch(() => undefined);
  return checkAndroidPermissions();
}

export async function setNativeAddressAlertEnabled(enabled: boolean): Promise<boolean> {
  if (!isNativeAndroid()) return enabled;
  const res = await CallSmsBridge.setAddressAlertEnabled({ enabled });
  return Boolean(res.enabled);
}

export async function triggerTestAddressNotification(): Promise<void> {
  if (!isNativeAndroid()) return;
  await CallSmsBridge.sendTestAddressNotification();
}

export async function openAndroidNotificationAccess(): Promise<void> {
  if (!isNativeAndroid()) return;
  await CallSmsBridge.openNotificationAccessSettings();
}

/**
 * Sample simulated SMS + Call Log data for web preview/dev.
 * Includes saved contacts (e.g. 유기용 광주방수), new numbers, and noise SMS for realistic testing.
 */
export function getSimulatedCallsAndSms(): { calls: CallLogEntry[]; sms: SmsEntry[] } {
  const now = Date.now();
  const min = 60 * 1000;

  const calls: CallLogEntry[] = [
    {
      id: 'sim_call_1',
      phoneNumber: '010-7272-5908',
      normalizedPhone: '01072725908',
      contactName: '유기용 광주방수',
      callType: 'incoming',
      timestamp: now - 35 * min,
      durationSeconds: 74,
    },
    {
      id: 'sim_call_2',
      phoneNumber: '010-2841-9930',
      normalizedPhone: '01028419930',
      contactName: undefined,
      callType: 'incoming',
      timestamp: now - 14 * min,
      durationSeconds: 62,
    },
    {
      id: 'sim_call_3',
      phoneNumber: '010-6661-7109',
      normalizedPhone: '01066617109',
      contactName: '제수씨',
      callType: 'outgoing',
      timestamp: now - 80 * min,
      durationSeconds: 18,
    },
  ];

  const sms: SmsEntry[] = [
    {
      id: 'sim_sms_0',
      phoneNumber: '010-7272-5908',
      normalizedPhone: '01072725908',
      senderName: '유기용 광주방수',
      body: '송파구 신천동 1차 장미아파트\n8동 908호',
      timestamp: now - 25 * min,
      source: 'rcs_notif',
    },
    {
      id: 'sim_sms_1',
      phoneNumber: '010-2841-9930',
      normalizedPhone: '01028419930',
      body: '서울시 강남구 대치동 912-14 은마빌라 201호\n공동현관 비번 *4589#\n욕실 하수구가 막혀서 물이 안 빠져요. 오늘 오후 방문 부탁드립니다.',
      timestamp: now - 11 * min,
      source: 'mms',
    },
    {
      id: 'sim_sms_2',
      phoneNumber: '010-9910-4402',
      normalizedPhone: '01099104402',
      body: '하남시 미사대로 550 1층 상가\n주방 싱크대 역류 점검 요청드립니다.',
      timestamp: now - 48 * min,
      source: 'sms',
    },
    {
      id: 'sim_sms_noise',
      phoneNumber: '1588-8000',
      normalizedPhone: '15888000',
      body: '[Web발신] 인증번호 [482910] 본인확인 입력',
      timestamp: now - 5 * min,
      source: 'sms',
    },
  ];

  return { calls, sms };
}

export async function fetchRecentCallsAndSms(
  limit = 120,
  daysBack = 14,
): Promise<{
  calls: CallLogEntry[];
  sms: SmsEntry[];
  isSimulated: boolean;
  diagnostics: SyncDiagnostics;
}> {
  if (!isNativeAndroid()) {
    const sim = getSimulatedCallsAndSms();
    return {
      ...sim,
      isSimulated: true,
      diagnostics: { smsCount: 2, mmsCount: 1, rcsDbCount: 0, notificationCount: 1 },
    };
  }

  const [callsOutcome, smsOutcome] = await Promise.allSettled([
    CallSmsBridge.getRecentCalls({ limit, daysBack }),
    CallSmsBridge.getRecentSms({ limit, daysBack }),
  ]);

  let calls: CallLogEntry[] = [];
  let callError: string | undefined;
  if (callsOutcome.status === 'fulfilled') {
    calls = (callsOutcome.value.calls ?? []).map((c) => ({
      id: String(c.id),
      phoneNumber: formatPhone(c.phoneNumber),
      normalizedPhone: normalizePhone(c.phoneNumber),
      contactName: c.contactName || undefined,
      callType: c.callType,
      timestamp: Number(c.timestamp),
      durationSeconds: Number(c.durationSeconds || 0),
    }));
  } else {
    callError =
      callsOutcome.reason instanceof Error
        ? callsOutcome.reason.message
        : String(callsOutcome.reason ?? '통화목록 조회 실패');
  }

  let sms: SmsEntry[] = [];
  let smsError: string | undefined;
  let smsCount = 0;
  let mmsCount = 0;
  let rcsDbCount = 0;
  let notificationCount = 0;

  if (smsOutcome.status === 'fulfilled') {
    const val = smsOutcome.value;
    smsCount = Number(val.smsCount ?? 0);
    mmsCount = Number(val.mmsCount ?? 0);
    rcsDbCount = Number(val.rcsDbCount ?? 0);
    notificationCount = Number(val.notificationCount ?? 0);
    sms = (val.messages ?? []).map(mapRawSms);
  } else {
    smsError =
      smsOutcome.reason instanceof Error
        ? smsOutcome.reason.message
        : String(smsOutcome.reason ?? '문자함 조회 실패');
  }

  return {
    calls,
    sms,
    isSimulated: false,
    diagnostics: {
      smsCount,
      mmsCount,
      rcsDbCount,
      notificationCount,
      callError,
      smsError,
    },
  };
}

export async function subscribeIncomingSms(
  onSms: (sms: SmsEntry) => void,
): Promise<(() => void) | null> {
  if (!isNativeAndroid()) return null;
  try {
    const handle = await CallSmsBridge.addListener('smsReceived', (raw) => {
      onSms(mapRawSms(raw));
    });
    return () => {
      handle.remove().catch(() => undefined);
    };
  } catch {
    return null;
  }
}

export async function subscribeNotificationSmsTap(
  onSmsTapped: (sms: SmsEntry) => void,
): Promise<(() => void) | null> {
  if (!isNativeAndroid()) return null;
  try {
    const pending = await CallSmsBridge.consumePendingNotificationSms();
    if (pending.sms && pending.sms.body) {
      onSmsTapped(mapRawSms(pending.sms));
    }
    const handle = await CallSmsBridge.addListener('notificationSmsTapped', (raw) => {
      if (raw && raw.body) {
        onSmsTapped(mapRawSms(raw));
      }
    });
    return () => {
      handle.remove().catch(() => undefined);
    };
  } catch {
    return null;
  }
}

export async function subscribeSharedText(
  onText: (text: string) => void,
): Promise<(() => void) | null> {
  if (!isNativeAndroid()) return null;
  try {
    const pending = await CallSmsBridge.consumePendingSharedText();
    if (pending.text && pending.text.trim()) {
      onText(pending.text.trim());
    }
    const handle = await CallSmsBridge.addListener('sharedTextReceived', (payload) => {
      if (payload.text && payload.text.trim()) {
        onText(payload.text.trim());
      }
    });
    return () => {
      handle.remove().catch(() => undefined);
    };
  } catch {
    return null;
  }
}

export async function readClipboardText(): Promise<string> {
  try {
    if (isNativeAndroid()) {
      const res = await Clipboard.read();
      return (res.value || '').trim();
    }
    if (navigator.clipboard?.readText) {
      return (await navigator.clipboard.readText()).trim();
    }
  } catch {
    // Clipboard permission denied or empty
  }
  return '';
}

export async function copyTextToClipboard(text: string): Promise<void> {
  if (isNativeAndroid()) {
    await Clipboard.write({ string: text });
    return;
  }
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(text);
    return;
  }
  const textarea = document.createElement('textarea');
  textarea.value = text;
  textarea.style.position = 'fixed';
  textarea.style.opacity = '0';
  document.body.appendChild(textarea);
  textarea.select();
  document.execCommand('copy');
  document.body.removeChild(textarea);
}

export async function shareOrderToKakaoTalk(
  text: string,
): Promise<{ mode: 'kakao' | 'share' | 'clipboard' }> {
  await copyTextToClipboard(text);

  if (isNativeAndroid()) {
    try {
      const res = await CallSmsBridge.shareToKakaoTalk({ text });
      return { mode: res.launchedKakao ? 'kakao' : 'share' };
    } catch {
      await Share.share({ title: '카톡 오더 전달', text });
      return { mode: 'share' };
    }
  }

  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    try {
      await navigator.share({ title: '카톡 오더 전달', text });
      return { mode: 'share' };
    } catch {
      return { mode: 'clipboard' };
    }
  }

  return { mode: 'clipboard' };
}

export async function dialCustomerPhone(phoneNumber: string): Promise<void> {
  const clean = normalizePhone(phoneNumber);
  if (!clean) return;
  if (isNativeAndroid()) {
    await CallSmsBridge.dialPhone({ phoneNumber: clean });
    return;
  }
  window.location.href = `tel:${clean}`;
}

export async function openMapForAddress(
  address: string,
  app: 'kakao' | 'naver' | 'tmap' | 'default' = 'naver',
): Promise<void> {
  const trimmed = address.trim();
  if (!trimmed) return;
  if (isNativeAndroid()) {
    await CallSmsBridge.openMapNavigation({ address: trimmed, app });
    return;
  }
  const encoded = encodeURIComponent(trimmed);
  const url =
    app === 'kakao'
      ? `https://map.kakao.com/link/search/${encoded}`
      : `https://map.naver.com/v5/search/${encoded}`;
  window.open(url, '_blank', 'noopener,noreferrer');
}

export async function exportTextFile(
  filename: string,
  content: string,
  mimeType: string,
): Promise<void> {
  if (isNativeAndroid()) {
    const written = await Filesystem.writeFile({
      path: filename,
      data: content,
      directory: Directory.Cache,
      encoding: Encoding.UTF8,
    });
    await Share.share({
      title: filename,
      url: written.uri,
      dialogTitle: '파일 저장 또는 공유',
    });
    return;
  }

  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
