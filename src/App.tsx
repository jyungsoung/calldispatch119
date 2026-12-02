import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { App as CapacitorApp } from '@capacitor/app';
import {
  BarChart3,
  ClipboardList,
  PhoneCall,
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
  requestAndroidPermissions,
  subscribeIncomingSms,
} from './services/androidBridge';
import { matchCallsWithSms, parseKoreanAddressSms } from './utils/addressParser';
import { OrdersTab } from './components/OrdersTab';
import { CallsSmsTab } from './components/CallsSmsTab';
import { TechniciansTab } from './components/TechniciansTab';
import { StatsTab } from './components/StatsTab';
import { SettingsTab } from './components/SettingsTab';
import { OrderDraftInput, OrderFormModal } from './components/OrderFormModal';

type TabKey = 'orders' | 'calls' | 'technicians' | 'stats' | 'settings';

export const App: React.FC = () => {
  const [activeTab, setActiveTab] = useState<TabKey>('orders');

  const [orders, setOrders] = useState<OrderRecord[]>(() => loadOrders());
  const [technicians, setTechnicians] = useState<Technician[]>(() => loadTechnicians());
  const [settings, setSettings] = useState<DispatchTemplateSettings>(() => loadSettings());

  const [calls, setCalls] = useState<CallLogEntry[]>([]);
  const [smsList, setSmsList] = useState<SmsEntry[]>([]);
  const [isSimulated, setIsSimulated] = useState<boolean>(!isNativeAndroid());
  const [isLoadingCalls, setIsLoadingCalls] = useState<boolean>(false);
  const [permissions, setPermissions] = useState<NativePermissionStatus>({
    callLog: isNativeAndroid() ? 'prompt' : 'granted',
    sms: isNativeAndroid() ? 'prompt' : 'granted',
    isNativeAndroid: isNativeAndroid(),
  });

  const [orderModalDraft, setOrderModalDraft] = useState<OrderDraftInput | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [liveSmsBanner, setLiveSmsBanner] = useState<SmsEntry | null>(null);

  const notify = useCallback((msg: string) => {
    setToast(msg);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 2800);
    return () => clearTimeout(t);
  }, [toast]);

  // Persist to localStorage whenever core state changes
  useEffect(() => {
    saveOrders(orders);
  }, [orders]);

  useEffect(() => {
    saveTechnicians(technicians);
  }, [technicians]);

  useEffect(() => {
    saveSettings(settings);
  }, [settings]);

  const refreshCallsAndSms = useCallback(async () => {
    setIsLoadingCalls(true);
    try {
      const perm = await checkAndroidPermissions();
      setPermissions(perm);
      if (perm.isNativeAndroid && (perm.callLog !== 'granted' || perm.sms !== 'granted')) {
        return;
      }
      const res = await fetchRecentCallsAndSms(60, 7);
      setCalls(res.calls);
      setSmsList(res.sms);
      setIsSimulated(res.isSimulated);
    } catch {
      notify('통화목록·문자를 불러오는 중 오류가 발생했습니다.');
    } finally {
      setIsLoadingCalls(false);
    }
  }, [notify]);

  const handleRequestPermissions = useCallback(async () => {
    try {
      const nextPerm = await requestAndroidPermissions();
      setPermissions(nextPerm);
      if (nextPerm.callLog === 'granted' && nextPerm.sms === 'granted') {
        notify('권한이 허용되었습니다. 통화·문자를 불러옵니다.');
        await refreshCallsAndSms();
      } else {
        notify('안드로이드 설정에서 통화기록 및 SMS 권한을 허용해주세요.');
      }
    } catch {
      notify('권한 요청에 실패했습니다.');
    }
  }, [notify, refreshCallsAndSms]);

  // Initial load + Android app resume refresh + live incoming SMS listener
  useEffect(() => {
    refreshCallsAndSms();

    let cleanupSms: (() => void) | null = null;
    subscribeIncomingSms((incoming) => {
      setSmsList((prev) => [incoming, ...prev]);
      const parsed = parseKoreanAddressSms(incoming.body);
      if (parsed.hasAddressConfidence) {
        setLiveSmsBanner(incoming);
      }
    }).then((unsub) => {
      cleanupSms = unsub;
    });

    let appStateHandle: { remove: () => Promise<void> } | null = null;
    if (isNativeAndroid()) {
      CapacitorApp.addListener('appStateChange', ({ isActive }) => {
        if (isActive) {
          refreshCallsAndSms();
        }
      }).then((h) => {
        appStateHandle = h;
      });
    }

    return () => {
      cleanupSms?.();
      appStateHandle?.remove().catch(() => undefined);
    };
  }, [refreshCallsAndSms]);

  // Count of recent calls with a matched address SMS that haven't been registered yet
  const pendingMatchedCount = useMemo(() => {
    const matched = matchCallsWithSms(calls, smsList, orders);
    return matched.filter((m) => !m.alreadyLinkedOrderId && m.parsedSms?.hasAddressConfidence)
      .length;
  }, [calls, smsList, orders]);

  const handleSaveOrder = (record: OrderRecord) => {
    setOrders((prev) => {
      const exists = prev.some((o) => o.id === record.id);
      if (exists) {
        return prev.map((o) => (o.id === record.id ? record : o));
      }
      return [record, ...prev];
    });
    setOrderModalDraft(null);
    notify('접수 기록을 저장했습니다.');
  };

  const handleQuickUpdateOrder = (record: OrderRecord) => {
    setOrders((prev) => prev.map((o) => (o.id === record.id ? record : o)));
  };

  const handleDeleteOrder = (orderId: string) => {
    setOrders((prev) => prev.filter((o) => o.id !== orderId));
    setOrderModalDraft(null);
    notify('접수 기록을 삭제했습니다.');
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
    orders: '콜배차 119',
    calls: '통화·문자 자동연동',
    technicians: '기사님 · 수수료 정산',
    stats: '일별 · 월별 매출 통계',
    settings: '양식 · 백업 설정',
  };

  return (
    <div className="mx-auto flex min-h-screen max-w-lg flex-col bg-slate-50">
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
            <Plus className="h-3.5 w-3.5" /> 빠른 접수
          </button>
        </div>
      </header>

      {/* Real-time Incoming Address SMS Alert Banner */}
      {liveSmsBanner && (
        <div className="mx-4 mt-3 rounded-2xl border border-emerald-200 bg-emerald-50 p-3 shadow-sm">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0 flex-1">
              <p className="text-xs font-extrabold text-emerald-800">
                새 주소 문자 도착! ({liveSmsBanner.phoneNumber})
              </p>
              <p className="mt-0.5 truncate text-xs text-emerald-900/80">{liveSmsBanner.body}</p>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  const parsed = parseKoreanAddressSms(liveSmsBanner.body);
                  setOrderModalDraft({
                    prefill: {
                      customerPhone: parsed.phoneInBody || liveSmsBanner.phoneNumber,
                      address: parsed.address,
                      doorCode: parsed.doorCode,
                      symptom: parsed.symptom,
                      rawSmsBody: liveSmsBanner.body,
                      sourceSmsId: liveSmsBanner.id,
                    },
                  });
                  setLiveSmsBanner(null);
                }}
                className="rounded-xl bg-emerald-600 px-2.5 py-1.5 text-xs font-bold text-white"
              >
                바로 접수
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

        {activeTab === 'calls' && (
          <CallsSmsTab
            calls={calls}
            smsList={smsList}
            orders={orders}
            isSimulated={isSimulated}
            isLoading={isLoadingCalls}
            permissions={permissions}
            onRefresh={refreshCallsAndSms}
            onRequestPermissions={handleRequestPermissions}
            onCreateFromDraft={(draft) => setOrderModalDraft(draft)}
            onOpenExistingOrder={(orderId) => {
              const found = orders.find((o) => o.id === orderId);
              if (found) setOrderModalDraft({ existingOrder: found });
            }}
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
            onRestoreBackup={handleRestoreBackup}
            onLoadDemoData={handleLoadDemoData}
            onClearAllData={handleClearAllData}
            onRequestPermissions={handleRequestPermissions}
            onNotify={notify}
          />
        )}
      </main>

      {/* Bottom Tab Navigation */}
      <nav className="fixed bottom-0 left-0 right-0 z-40 border-t border-slate-200 bg-white/95 backdrop-blur-md safe-bottom">
        <div className="mx-auto grid max-w-lg grid-cols-5 px-1 pt-1.5 pb-1">
          {(
            [
              ['orders', '접수·오더', ClipboardList, 0],
              ['calls', '통화·문자', PhoneCall, pendingMatchedCount],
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
