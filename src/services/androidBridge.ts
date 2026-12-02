import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import { Clipboard } from '@capacitor/clipboard';
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { CallLogEntry, SmsEntry } from '../types/domain';
import { formatPhone, normalizePhone } from '../utils/phone';

export interface NativePermissionStatus {
  callLog: 'granted' | 'denied' | 'prompt';
  sms: 'granted' | 'denied' | 'prompt';
  isNativeAndroid: boolean;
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
  body: string;
  timestamp: number;
}

interface CallSmsBridgeNativePlugin {
  checkPermissions(): Promise<{ callLog: string; sms: string }>;
  requestPermissions(): Promise<{ callLog: string; sms: string }>;
  getRecentCalls(options: { limit: number; daysBack: number }): Promise<{ calls: RawNativeCall[] }>;
  getRecentSms(options: { limit: number; daysBack: number }): Promise<{ messages: RawNativeSms[] }>;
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

export async function checkAndroidPermissions(): Promise<NativePermissionStatus> {
  if (!isNativeAndroid()) {
    return { callLog: 'granted', sms: 'granted', isNativeAndroid: false };
  }
  try {
    const res = await CallSmsBridge.checkPermissions();
    return {
      callLog: normalizePerm(res.callLog),
      sms: normalizePerm(res.sms),
      isNativeAndroid: true,
    };
  } catch {
    return { callLog: 'prompt', sms: 'prompt', isNativeAndroid: true };
  }
}

export async function requestAndroidPermissions(): Promise<NativePermissionStatus> {
  if (!isNativeAndroid()) {
    return { callLog: 'granted', sms: 'granted', isNativeAndroid: false };
  }
  const res = await CallSmsBridge.requestPermissions();
  return {
    callLog: normalizePerm(res.callLog),
    sms: normalizePerm(res.sms),
    isNativeAndroid: true,
  };
}

/**
 * Sample simulated Call Log + SMS data when running outside Android (web preview/dev).
 */
export function getSimulatedCallsAndSms(): { calls: CallLogEntry[]; sms: SmsEntry[] } {
  const now = Date.now();
  const min = 60 * 1000;

  const calls: CallLogEntry[] = [
    {
      id: 'sim_call_1',
      phoneNumber: '010-2841-9930',
      normalizedPhone: '01028419930',
      contactName: undefined,
      callType: 'incoming',
      timestamp: now - 14 * min,
      durationSeconds: 78,
    },
    {
      id: 'sim_call_2',
      phoneNumber: '010-8312-4507',
      normalizedPhone: '01083124507',
      contactName: '강남 부동산 실장님',
      callType: 'incoming',
      timestamp: now - 47 * min,
      durationSeconds: 112,
    },
    {
      id: 'sim_call_3',
      phoneNumber: '010-5190-3321',
      normalizedPhone: '01051903321',
      contactName: undefined,
      callType: 'missed',
      timestamp: now - 95 * min,
      durationSeconds: 0,
    },
    {
      id: 'sim_call_4',
      phoneNumber: '010-3829-1142',
      normalizedPhone: '01038291142',
      contactName: '이민정 고객님',
      callType: 'incoming',
      timestamp: now - 130 * min,
      durationSeconds: 94,
    },
  ];

  const sms: SmsEntry[] = [
    {
      id: 'sim_sms_1',
      phoneNumber: '010-2841-9930',
      normalizedPhone: '01028419930',
      body: '서울시 강남구 대치동 912-14 은마빌라 201호\n공동현관 비번 *4589#\n욕실 하수구가 막혀서 물이 안 빠져요. 빠른 방문 부탁드립니다.',
      timestamp: now - 11 * min,
    },
    {
      id: 'sim_sms_2',
      phoneNumber: '010-8312-4507',
      normalizedPhone: '01083124507',
      body: '주소: 서울시 서초구 반포대로 22길 45 1층 상가\n세면대 배수관 누수 확인 요청드립니다. 세입자 연락처 010-7788-1209',
      timestamp: now - 43 * min,
    },
    {
      id: 'sim_sms_3',
      phoneNumber: '010-5190-3321',
      normalizedPhone: '01051903321',
      body: '경기도 성남시 분당구 서현동 시범현대아파트 412동 903호\n싱크대 역류 때문에 연락드렸습니다. 확인하시면 전화주세요',
      timestamp: now - 90 * min,
    },
  ];

  return { calls, sms };
}

export async function fetchRecentCallsAndSms(
  limit = 60,
  daysBack = 7,
): Promise<{ calls: CallLogEntry[]; sms: SmsEntry[]; isSimulated: boolean }> {
  if (!isNativeAndroid()) {
    const sim = getSimulatedCallsAndSms();
    return { ...sim, isSimulated: true };
  }

  const [callsRes, smsRes] = await Promise.all([
    CallSmsBridge.getRecentCalls({ limit, daysBack }),
    CallSmsBridge.getRecentSms({ limit, daysBack }),
  ]);

  const calls: CallLogEntry[] = (callsRes.calls ?? []).map((c) => ({
    id: String(c.id),
    phoneNumber: formatPhone(c.phoneNumber),
    normalizedPhone: normalizePhone(c.phoneNumber),
    contactName: c.contactName || undefined,
    callType: c.callType,
    timestamp: Number(c.timestamp),
    durationSeconds: Number(c.durationSeconds || 0),
  }));

  const sms: SmsEntry[] = (smsRes.messages ?? []).map((m) => ({
    id: String(m.id),
    phoneNumber: formatPhone(m.phoneNumber),
    normalizedPhone: normalizePhone(m.phoneNumber),
    body: m.body || '',
    timestamp: Number(m.timestamp),
  }));

  return { calls, sms, isSimulated: false };
}

export async function subscribeIncomingSms(
  onSms: (sms: SmsEntry) => void,
): Promise<(() => void) | null> {
  if (!isNativeAndroid()) return null;
  try {
    const handle = await CallSmsBridge.addListener('smsReceived', (raw) => {
      onSms({
        id: String(raw.id || `live_${Date.now()}`),
        phoneNumber: formatPhone(raw.phoneNumber),
        normalizedPhone: normalizePhone(raw.phoneNumber),
        body: raw.body || '',
        timestamp: Number(raw.timestamp || Date.now()),
      });
    });
    return () => {
      handle.remove().catch(() => undefined);
    };
  } catch {
    return null;
  }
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

/**
 * Copies text to clipboard and opens KakaoTalk directly on Android (or Share sheet on Web).
 */
export async function shareOrderToKakaoTalk(text: string): Promise<{ mode: 'kakao' | 'share' | 'clipboard' }> {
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

/**
 * Exports a text file (CSV or JSON) by triggering native Android Share/File save or browser download.
 */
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
