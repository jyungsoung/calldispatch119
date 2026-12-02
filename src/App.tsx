import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { App as CapacitorApp } from '@capacitor/app';
import {
  BarChart3,
  ClipboardList,
  MessageSquareText,
  Plus,
  Settings,
  Users,
} from 'lucide-react';
import {
  AppDataBackup,
  CallLogEntry,
  DispatchTemplateSettings,
  OrderRecord,
  SmsEntry,
  Technician,
} from './types/domain';
import {
  createDemoData,
  loadOrders,
  loadSettings,
  loadTechnicians,
  saveOrders,
  saveSettings,
  saveTechnicians,
} from './services/storage';
import {
  checkAndroidPermissions,
  fetchRecentCallsAndSms,
  isNativeAndroid,
  NativePermissionStatus,
  openAndroidNotificationAccess,
  readClipboardText,
  requestAndroidPermissions,
  setNativeAddressAlertEnabled,
  subscribeIncomingSms,
  subscribeNotificationSmsTap,
  subscribeSharedText,
  SyncDiagnostics,
  triggerTestAddressNotification,
} from './services/androidBridge';
import { enrichSmsWithCallContext, parseKoreanAddressSms } from './utils/addressParser';
import { SmsInboxTab } from './components/SmsInboxTab';
import { OrdersTab } from './components/OrdersTab';
import { TechniciansTab } from './components/TechniciansTab';
import { StatsTab } from './components/StatsTab';
import { SettingsTab } from './components/SettingsTab';
import { OrderDraftInput, OrderFormModal } from './components/OrderFormModal';

type TabKey = 'sms' | 'orders' | 'technicians' | 'stats' | 'settings';

export const App: React.FC = () => {
  const [activeTab, setActiveTab] = useState<TabKey>('sms');

  const [orders, setOrders] = useState<OrderRecord[]>(() => loadOrders());
  const [technicians, setTechnicians] = useState<Technician[]>(() => loadTechnicians());
  const [settings, setSettings] = useState<DispatchTemplateSettings>(() => loadSettings());

  const [calls, setCalls] = useState<CallLogEntry[]>([]);
  const [smsList, setSmsList] = useState<SmsEntry[]>([]);
  const [isSimulated, setIsSimulated] = useState<boolean>(!isNativeAndroid());
  const [isLoadingSms, setIsLoadingSms] = useState<boolean>(false);
  const [permissions, setPermissions] = useState<NativePermissionStatus>({
    callLog: isNativeAndroid() ? 'prompt' : 'granted',
    sms: isNativeAndroid() ? 'prompt' : 'granted',
    notifications: isNativeAndroid() ? 'prompt' : 'granted',
    notificationAccess: !isNativeAndroid(),
    addressAlertEnabled: true,
    isNativeAndroid: isNativeAndroid(),
  });
  const [diagnostics, setDiagnostics] = useState<SyncDiagnostics>({
    smsCount: 0,
    mmsCount: 0,
    rcsDbCount: 0,
    notificationCount: 0,
  });

  const [orderModalDraft, setOrderModalDraft] = useState<OrderDraftInput | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [liveSmsBanner, setLiveSmsBanner] = useState<SmsEntry | null>(null);
  const [clipboardBanner, setClipboardBanner] = useState<{ raw: string; address: string } | null>(
    null,
  );
  const lastSeenClipboardRef = useRef<string>('');
  const callsRef = useRef<CallLogEntry[]>([]);
  callsRef.current = calls;

  const notify = useCallback((msg: string) => {
    setToast(msg);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3000);
    return () => clearTimeout(t);
  }, [toast]);

  useEffect(() => {
    saveOrders(orders);
  }, [orders]);

  useEffect(() => {
    saveTechnicians(technicians);
  }, [technicians]);

  useEffect(() => {
    saveSettings(settings);
  }, [settings]);

  const openOrderModalFromSms = useCallback((sms: SmsEntry) => {
    const [enriched] = enrichSmsWithCallContext([sms], callsRef.current, []);
    setOrderModalDraft({
      prefill: {
        customerPhone: enriched.resolvedPhone || enriched.parsed.phoneInBody,
        customerName: enriched.resolvedName,
        address: enriched.parsed.address || sms.body,
        doorCode: enriched.parsed.doorCode,
        symptom: enriched.parsed.symptom,
        rawSmsBody: sms.body,
        callTimestamp: enriched.relatedCall?.timestamp,
        sourceCallId: enriched.relatedCall?.id,
        sourceSmsId: sms.id,
      },
    });
  }, []);

  const refreshCallsAndSms = useCallback(async () => {
    setIsLoadingSms(true);
    try {
      const perm = await checkAndroidPermissions();
      setPermissions(perm);

      const canFetchAnything =
        !perm.isNativeAndroid ||
        perm.callLog === 'granted' ||
        perm.sms === 'granted' ||
        perm.notificationAccess;
      if (!canFetchAnything) {
        return;
      }

      const res = await fetchRecentCallsAndSms(120, 14);
      setCalls(res.calls);
      setSmsList(res.sms);
      setIsSimulated(res.isSimulated);
      setDiagnostics(res.diagnostics);
    } catch {
      notify('문자를 불러오는 중 오류가 발생했습니다.');
    } finally {
      setIsLoadingSms(false);
    }
  }, [notify]);

  const handleRequestPermissions = useCallback(async () => {
    try {
      const nextPerm = await requestAndroidPermissions();
      setPermissions(nextPerm);
      notify('권한 상태를 업데이트했습니다.');
      await refreshCallsAndSms();
    } catch {
      notify('권한 요청에 실패했습니다.');
    }
  }, [notify, refreshCallsAndSms]);

  const handleOpenNotificationAccess = useCallback(async () => {
    try {
      await openAndroidNotificationAccess();
      notify('목록에서 "콜배차119" 알림 접근을 허용한 뒤 앱으로 돌아와주세요.');
    } catch {
      notify('알림 접근 설정 화면을 열지 못했습니다.');
    }
  }, [notify]);

  const handleToggleAddressAlert = useCallback(
    async (enabled: boolean) => {
      try {
        const saved = await setNativeAddressAlertEnabled(enabled);
        setPermissions((prev) => ({ ...prev, addressAlertEnabled: saved }));
        notify(
          saved
            ? '새 주소 문자 도착 시 상단 알림이 켜졌습니다.'
            : '새 주소 문자 상단 알림을 껐습니다.',
        );
      } catch {
        notify('알림 설정 변경에 실패했습니다.');
      }
    },
    [notify],
  );

  const handleSendTestAlert = useCallback(async () => {
    try {
      await triggerTestAddressNotification();
      notify('테스트 상단 알림을 보냈습니다! 상단 알림바를 내려서 눌러보세요.');
    } catch {
      notify('먼저 앱 알림 권한을 허용해 주세요.');
      await handleRequestPermissions();
    }
  }, [notify, handleRequestPermissions]);

  const checkClipboardForAddress = useCallback(async () => {
    const clip = await readClipboardText();
    if (!clip || clip === lastSeenClipboardRef.current) return;
    if (clip.includes('■ 현장주소:') || clip.includes('[정산 내역 안내')) return;
    const parsed = parseKoreanAddressSms(clip);
    if (parsed.hasAddressConfidence && parsed.address) {
      lastSeenClipboardRef.current = clip;
      setClipboardBanner({ raw: clip, address: parsed.address });
    }
  }, []);

  useEffect(() => {
    refreshCallsAndSms();
    checkClipboardForAddress();

    let cleanupSms: (() => void) | null = null;
    subscribeIncomingSms((incoming) => {
      setSmsList((prev) => {
        if (prev.some((s) => s.id === incoming.id)) return prev;
        return [incoming, ...prev];
      });
      const parsed = parseKoreanAddressSms(incoming.body);
      if (parsed.hasAddressConfidence) {
        setLiveSmsBanner(incoming);
      }
    }).then((unsub) => {
      cleanupSms = unsub;
    });

    let cleanupNotifTap: (() => void) | null = null;
    subscribeNotificationSmsTap((tappedSms) => {
      setSmsList((prev) => {
        if (prev.some((s) => s.id === tappedSms.id)) return prev;
        return [tappedSms, ...prev];
      });
      openOrderModalFromSms(tappedSms);
      notify('알림의 주소 문자를 불러왔습니다. 확인 후 저장해 주세요.');
    }).then((unsub) => {
      cleanupNotifTap = unsub;
    });

    let cleanupShared: (() => void) | null = null;
    subscribeSharedText((sharedText) => {
      const parsed = parseKoreanAddressSms(sharedText);
      setOrderModalDraft({
        prefill: {
          customerPhone: parsed.phoneInBody,
          address: parsed.address || sharedText,
          doorCode: parsed.doorCode,
          symptom: parsed.symptom,
          rawSmsBody: sharedText,
        },
      });
      notify('공유받은 문자를 분석해 등록창을 열었습니다.');
    }).then((unsub) => {
      cleanupShared = unsub;
    });

    let appStateHandle: { remove: () => Promise<void> } | null = null;
    if (isNativeAndroid()) {
      CapacitorApp.addListener('appStateChange', ({ isActive }) => {
        if (isActive) {
          refreshCallsAndSms();
          checkClipboardForAddress();
        }
      }).then((h) => {
        appStateHandle = h;
      });
    }

    return () => {
      cleanupSms?.();
      cleanupNotifTap?.();
      cleanupShared?.();
      appStateHandle?.remove().catch(() => undefined);
    };
  }, [refreshCallsAndSms, checkClipboardForAddress, openOrderModalFromSms, notify]);

  // Badge on "문자 접수" = unregistered real address SMS count
  const unregisteredAddressSmsCount = useMemo(() => {
    const items = enrichSmsWithCallContext(smsList, calls, orders);
    return items.filter(
      (i) => !i.isNoise && i.parsed.hasAddressConfidence && !i.alreadyLinkedOrderId,
    ).length;
  }, [smsList, calls, orders]);

  // Badge on "오더 관리" = pending decision orders count
  const pendingDecisionCount = useMemo(
    () =>
      orders.filter(
        (o) =>
          o.status !== 'completed' &&
          o.status !== 'cancelled' &&
          (o.status === 'pending_decision' || o.dispatchType === 'undecided'),
      ).length,
    [orders],
  );

  const handleSaveOrder = (record: OrderRecord) => {
    const isNew = !orders.some((o) => o.id === record.id);
    setOrders((prev) => {
      if (!isNew) {
        return prev.map((o) => (o.id === record.id ? record : o));
      }
      return [record, ...prev];
    });
    setOrderModalDraft(null);
    notify(isNew ? '오더를 등록했습니다.' : '오더 내용을 수정했습니다.');
    if (isNew) {
      setActiveTab('orders');
    }
  };

  const handleQuickUpdateOrder = (record: OrderRecord) => {
    setOrders((prev) => prev.map((o) => (o.id === record.id ? record : o)));
  };

  const handleDeleteOrder = (orderId: string) => {
    setOrders((prev) => prev.filter((o) => o.id !== orderId));
    setOrderModalDraft(null);
    notify('오더 기록을 삭제했습니다.');
  };

  const handleSaveTechnician = (tech: Technician) => {
    setTechnicians((prev) => {
      const exists = prev.some((t) => t.id === tech.id);
      if (exists) {
        return prev.map((t) => (t.id === tech.id ? tech : t));
      }
      return [...prev, tech];
    });
  };

  const handleDeleteTechnician = (techId: string) => {
    setTechnicians((prev) => prev.filter((t) => t.id !== techId));
    notify('기사님을 삭제했습니다.');
  };

  const handleBulkSettleOrders = (orderIds: string[]) => {
    const set = new Set(orderIds);
    const now = Date.now();
    setOrders((prev) =>
      prev.map((o) =>
        set.has(o.id)
          ? { ...o, settlementStatus: 'paid', settledAt: now, updatedAt: now }
          : o,
      ),
    );
    notify(`${orderIds.length}건을 정산 완료 처리했습니다.`);
  };

  const handleRestoreBackup = (backup: AppDataBackup) => {
    setOrders(backup.orders);
    setTechnicians(backup.technicians);
    setSettings(backup.settings);
  };

  const handleLoadDemoData = () => {
    const demo = createDemoData();
    setTechnicians((prev) => {
      const existingIds = new Set(prev.map((t) => t.id));
      return [...prev, ...demo.technicians.filter((t) => !existingIds.has(t.id))];
    });
    setOrders((prev) => {
      const existingIds = new Set(prev.map((o) => o.id));
      return [...demo.orders.filter((o) => !existingIds.has(o.id)), ...prev];
    });
    notify('샘플 데이터를 불러왔습니다.');
  };

  const handleClearAllData = () => {
    setOrders([]);
    setTechnicians([]);
    notify('모든 데이터를 초기화했습니다.');
  };

  const tabTitle: Record<TabKey, string> = {
    sms: '문자 접수',
    orders: '오더 관리',
    technicians: '기사 · 정산',
    stats: '매출 통계',
    settings: '설정 · 백업',
  };

  return (
    <div className="mx-auto flex min-h-screen w-full max-w-2xl flex-col bg-slate-50 overflow-x-hidden">
      {/* Top App Bar */}
      <header className="sticky top-0 z-30 border-b border-slate-200/80 bg-white/95 backdrop-blur-md px-4 py-3 safe-top">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-lg font-extrabold tracking-tight text-slate-900">
              {tabTitle[activeTab]}
            </h1>
          </div>
          <button
            type="button"
            onClick={() => setOrderModalDraft({})}
            className="flex items-center gap-1 rounded-xl bg-slate-900 px-3 py-1.5 text-xs font-bold text-white active:scale-95 transition"
          >
            <Plus className="h-3.5 w-3.5" /> 직접 등록
          </button>
        </div>
      </header>

      {/* Clipboard Address Auto-Detected Banner */}
      {clipboardBanner && (
        <div className="mx-4 mt-3 rounded-2xl border border-blue-200 bg-blue-50 p-3 shadow-sm">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0 flex-1">
              <p className="text-xs font-extrabold text-blue-800">복사한 주소가 감지되었습니다!</p>
              <p className="mt-0.5 truncate text-xs text-blue-950/80">{clipboardBanner.address}</p>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  const parsed = parseKoreanAddressSms(clipboardBanner.raw);
                  setOrderModalDraft({
                    prefill: {
                      customerPhone: parsed.phoneInBody,
                      address: parsed.address,
                      doorCode: parsed.doorCode,
                      symptom: parsed.symptom,
                      rawSmsBody: clipboardBanner.raw,
                    },
                  });
                  setClipboardBanner(null);
                }}
                className="rounded-xl bg-blue-600 px-2.5 py-1.5 text-xs font-bold text-white"
              >
                바로 등록
              </button>
              <button
                type="button"
                onClick={() => setClipboardBanner(null)}
                className="rounded-xl bg-white px-2 py-1.5 text-xs font-semibold text-slate-500"
              >
                닫기
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Real-time Incoming Address SMS Banner (when app is open in foreground) */}
      {liveSmsBanner && (
        <div className="mx-4 mt-3 rounded-2xl border border-emerald-200 bg-emerald-50 p-3 shadow-sm">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0 flex-1">
              <p className="text-xs font-extrabold text-emerald-800">
                새 주소 문자 도착! ({liveSmsBanner.senderName || liveSmsBanner.phoneNumber})
              </p>
              <p className="mt-0.5 truncate text-xs text-emerald-900/80">{liveSmsBanner.body}</p>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  openOrderModalFromSms(liveSmsBanner);
                  setLiveSmsBanner(null);
                }}
                className="rounded-xl bg-emerald-600 px-2.5 py-1.5 text-xs font-bold text-white"
              >
                오더 등록
              </button>
              <button
                type="button"
                onClick={() => setLiveSmsBanner(null)}
                className="rounded-xl bg-white px-2 py-1.5 text-xs font-semibold text-slate-500"
              >
                닫기
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main Content */}
      <main className="flex-1 px-4 pt-4">
        {activeTab === 'sms' && (
          <SmsInboxTab
            smsList={smsList}
            calls={calls}
            orders={orders}
            isSimulated={isSimulated}
            isLoading={isLoadingSms}
            permissions={permissions}
            diagnostics={diagnostics}
            onRefresh={refreshCallsAndSms}
            onRequestPermissions={handleRequestPermissions}
            onOpenNotificationAccess={handleOpenNotificationAccess}
            onCreateFromDraft={(draft) => setOrderModalDraft(draft)}
            onOpenExistingOrder={(orderId) => {
              const found = orders.find((o) => o.id === orderId);
              if (found) setOrderModalDraft({ existingOrder: found });
            }}
          />
        )}

        {activeTab === 'orders' && (
          <OrdersTab
            orders={orders}
            technicians={technicians}
            templateSettings={settings}
            onNewOrder={() => setOrderModalDraft({})}
            onEditOrder={(order) => setOrderModalDraft({ existingOrder: order })}
            onQuickUpdateOrder={handleQuickUpdateOrder}
            onNotify={notify}
          />
        )}

        {activeTab === 'technicians' && (
          <TechniciansTab
            technicians={technicians}
            orders={orders}
            onSaveTechnician={handleSaveTechnician}
            onDeleteTechnician={handleDeleteTechnician}
            onBulkSettleOrders={handleBulkSettleOrders}
            onNotify={notify}
          />
        )}

        {activeTab === 'stats' && <StatsTab orders={orders} technicians={technicians} />}

        {activeTab === 'settings' && (
          <SettingsTab
            orders={orders}
            technicians={technicians}
            settings={settings}
            permissions={permissions}
            onChangeSettings={setSettings}
            onToggleAddressAlert={handleToggleAddressAlert}
            onSendTestAlert={handleSendTestAlert}
            onRestoreBackup={handleRestoreBackup}
            onLoadDemoData={handleLoadDemoData}
            onClearAllData={handleClearAllData}
            onRequestPermissions={handleRequestPermissions}
            onOpenNotificationAccess={handleOpenNotificationAccess}
            onNotify={notify}
          />
        )}
      </main>

      {/* Bottom Tab Navigation */}
      <nav className="fixed bottom-0 left-0 right-0 z-40 border-t border-slate-200 bg-white/95 backdrop-blur-md safe-bottom">
        <div className="mx-auto grid max-w-2xl grid-cols-5 px-1 pt-1.5 pb-1">
          {(
            [
              ['sms', '문자 접수', MessageSquareText, unregisteredAddressSmsCount],
              ['orders', '오더 관리', ClipboardList, pendingDecisionCount],
              ['technicians', '기사·정산', Users, 0],
              ['stats', '통계', BarChart3, 0],
              ['settings', '설정', Settings, 0],
            ] as [TabKey, string, React.ElementType, number][]
          ).map(([key, label, Icon, badge]) => {
            const active = activeTab === key;
            return (
              <button
                key={key}
                type="button"
                onClick={() => setActiveTab(key)}
                className={`relative flex flex-col items-center justify-center gap-0.5 rounded-2xl py-1.5 transition ${
                  active ? 'text-blue-600' : 'text-slate-400 hover:text-slate-600'
                }`}
              >
                <div className="relative">
                  <Icon className="h-5 w-5" strokeWidth={active ? 2.4 : 1.9} />
                  {badge > 0 && (
                    <span className="absolute -right-2 -top-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-500 px-1 text-[10px] font-extrabold text-white">
                      {badge > 9 ? '9+' : badge}
                    </span>
                  )}
                </div>
                <span className={`text-[10px] ${active ? 'font-extrabold' : 'font-semibold'}`}>
                  {label}
                </span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Create/Edit Order Modal */}
      {orderModalDraft && (
        <OrderFormModal
          draft={orderModalDraft}
          technicians={technicians}
          templateSettings={settings}
          onSave={handleSaveOrder}
          onDelete={handleDeleteOrder}
          onClose={() => setOrderModalDraft(null)}
          onNotify={notify}
        />
      )}

      {/* Toast Notification */}
      {toast && (
        <div className="fixed bottom-20 left-1/2 z-50 w-[calc(100%-2rem)] max-w-sm -translate-x-1/2 rounded-2xl bg-slate-900/95 px-4 py-3 text-center text-xs font-bold text-white shadow-xl">
          {toast}
        </div>
      )}
    </div>
  );
};

export default App;
