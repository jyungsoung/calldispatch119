import React, { useRef } from 'react';
import {
  Database,
  Download,
  FileSpreadsheet,
  MessageSquareCode,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  AppDataBackup,
  DispatchTemplateSettings,
  OrderRecord,
  Technician,
} from '../types/domain';
import { createJsonBackup, exportOrdersToCsv, parseJsonBackup } from '../utils/backup';
import { buildKakaoDispatchMessage } from '../utils/kakaoFormatter';
import {
  exportTextFile,
  NativePermissionStatus,
} from '../services/androidBridge';

interface Props {
  orders: OrderRecord[];
  technicians: Technician[];
  settings: DispatchTemplateSettings;
  permissions: NativePermissionStatus;
  onChangeSettings: (next: DispatchTemplateSettings) => void;
  onRestoreBackup: (backup: AppDataBackup) => void;
  onLoadDemoData: () => void;
  onClearAllData: () => void;
  onRequestPermissions: () => void;
  onOpenNotificationAccess: () => void;
  onNotify: (msg: string) => void;
}

export const SettingsTab: React.FC<Props> = ({
  orders,
  technicians,
  settings,
  permissions,
  onChangeSettings,
  onRestoreBackup,
  onLoadDemoData,
  onClearAllData,
  onRequestPermissions,
  onOpenNotificationAccess,
  onNotify,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);

  const samplePreview = buildKakaoDispatchMessage(
    {
      customerPhone: '010-1234-5678',
      customerName: '홍길동 고객님',
      address: '서울시 강남구 역삼동 123-45 현대빌라 302호',
      doorCode: '#1234*',
      symptom: '주방 싱크대 역류, 당일 출동 요청',
      createdAt: Date.now(),
      memo: '주차 가능, 도착 10분 전 연락 요청',
    },
    settings,
    '김철수',
  );

  const handleExportCsv = async () => {
    const csv = exportOrdersToCsv(orders, technicians);
    const stamp = new Date().toISOString().slice(0, 10);
    await exportTextFile(`콜배차119_기록_${stamp}.csv`, csv, 'text/csv;charset=utf-8;');
    onNotify('엑셀(CSV) 파일을 내보냈습니다.');
  };

  const handleExportJson = async () => {
    const json = createJsonBackup(orders, technicians, settings);
    const stamp = new Date().toISOString().slice(0, 10);
    await exportTextFile(`콜배차119_백업_${stamp}.json`, json, 'application/json;charset=utf-8;');
    onNotify('JSON 전체 백업 파일을 저장했습니다.');
  };

  const handleImportJsonFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = parseJsonBackup(String(reader.result ?? ''));
        if (
          window.confirm(
            `백업 파일(접수 ${parsed.orders.length}건, 기사 ${parsed.technicians.length}명)을 불러와 현재 데이터를 복원할까요?`,
          )
        ) {
          onRestoreBackup(parsed);
          onNotify('백업 데이터를 성공적으로 복원했습니다.');
        }
      } catch (err) {
        onNotify(err instanceof Error ? err.message : '백업 복원에 실패했습니다.');
      }
    };
    reader.readAsText(file, 'utf-8');
    e.target.value = '';
  };

  return (
    <div className="space-y-4 pb-24">
      {/* 1. KakaoTalk Order Template Settings */}
      <section className="rounded-3xl border border-slate-200/80 bg-white p-4 shadow-xs space-y-3">
        <div className="flex items-center gap-2">
          <MessageSquareCode className="h-4 w-4 text-amber-600" />
          <h3 className="text-sm font-bold text-slate-900">카톡 오더 양식 설정</h3>
        </div>

        <div className="space-y-2.5">
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">머리말 제목</label>
            <input
              type="text"
              value={settings.header}
              onChange={(e) => onChangeSettings({ ...settings, header: e.target.value })}
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs font-medium focus:border-blue-500 focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">맺음말 안내</label>
            <input
              type="text"
              value={settings.footer}
              onChange={(e) => onChangeSettings({ ...settings, footer: e.target.value })}
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs font-medium focus:border-blue-500 focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-2 gap-2 pt-1">
            {(
              [
                ['includePhone', '고객 연락처 포함'],
                ['includeDoorCode', '현관 비번 포함'],
                ['includeReceivedTime', '접수 시각 포함'],
                ['includeMemo', '비고/메모 포함'],
              ] as [keyof DispatchTemplateSettings, string][]
            ).map(([key, label]) => (
              <label
                key={key}
                className="flex items-center gap-2 rounded-xl bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700"
              >
                <input
                  type="checkbox"
                  checked={Boolean(settings[key])}
                  onChange={(e) =>
                    onChangeSettings({
                      ...settings,
                      [key]: e.target.checked,
                    })
                  }
                  className="h-4 w-4 rounded accent-slate-900"
                />
                {label}
              </label>
            ))}
          </div>

          <div className="rounded-2xl bg-amber-50/70 border border-amber-200/80 p-3">
            <p className="mb-1 text-[10px] font-bold text-amber-800">미리보기</p>
            <pre className="whitespace-pre-wrap font-sans text-xs leading-relaxed text-slate-800">
              {samplePreview}
            </pre>
          </div>
        </div>
      </section>

      {/* 2. Excel / JSON Backup */}
      <section className="rounded-3xl border border-slate-200/80 bg-white p-4 shadow-xs space-y-3">
        <div className="flex items-center gap-2">
          <Database className="h-4 w-4 text-blue-600" />
          <h3 className="text-sm font-bold text-slate-900">데이터 내보내기 및 백업</h3>
        </div>
        <p className="text-xs text-slate-500">
          현재 기기에 접수 기록 {orders.length}건, 기사님 {technicians.length}명이 로컬 저장되어
          있습니다.
        </p>

        <div className="space-y-2">
          <button
            type="button"
            onClick={handleExportCsv}
            className="flex w-full items-center justify-center gap-2 rounded-2xl bg-emerald-600 py-3 text-xs font-bold text-white shadow-xs active:bg-emerald-700"
          >
            <FileSpreadsheet className="h-4 w-4" />
            엑셀(CSV)로 전체 기록 내보내기
          </button>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={handleExportJson}
              className="flex items-center justify-center gap-1.5 rounded-2xl bg-slate-900 py-2.5 text-xs font-bold text-white active:bg-slate-800"
            >
              <Download className="h-3.5 w-3.5" />
              JSON 백업 저장
            </button>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="flex items-center justify-center gap-1.5 rounded-2xl border border-slate-300 bg-white py-2.5 text-xs font-bold text-slate-800 active:bg-slate-50"
            >
              <Upload className="h-3.5 w-3.5" />
              JSON 백업 복원
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept=".json,application/json"
              onChange={handleImportJsonFile}
              className="hidden"
            />
          </div>
        </div>
      </section>

      {/* 3. Android Permissions Status */}
      <section className="rounded-3xl border border-slate-200/80 bg-white p-4 shadow-xs space-y-2.5">
        <div className="flex items-center gap-2">
          <ShieldCheck className="h-4 w-4 text-indigo-600" />
          <h3 className="text-sm font-bold text-slate-900">안드로이드 연동 상태</h3>
        </div>
        <div className="rounded-2xl bg-slate-50 p-3 text-xs space-y-1.5">
          <div className="flex justify-between">
            <span className="text-slate-600">실행 환경</span>
            <span className="font-bold text-slate-900">
              {permissions.isNativeAndroid ? '안드로이드 네이티브 앱' : '웹 브라우저 미리보기'}
            </span>
          </div>
          <div className="flex justify-between">
            <span className="text-slate-600">통화목록(CallLog) 권한</span>
            <span
              className={`font-bold ${
                permissions.callLog === 'granted' ? 'text-emerald-600' : 'text-amber-600'
              }`}
            >
              {permissions.callLog === 'granted' ? '허용됨' : '미허용'}
            </span>
          </div>
          <div className="flex justify-between">
            <span className="text-slate-600">문자(SMS/LMS) 읽기 권한</span>
            <span
              className={`font-bold ${
                permissions.sms === 'granted' ? 'text-emerald-600' : 'text-amber-600'
              }`}
            >
              {permissions.sms === 'granted' ? '허용됨' : '미허용'}
            </span>
          </div>
          <div className="flex justify-between">
            <span className="text-slate-600">채팅+(RCS)·카톡 알림 수집</span>
            <span
              className={`font-bold ${
                permissions.notificationAccess ? 'text-emerald-600' : 'text-amber-600'
              }`}
            >
              {permissions.notificationAccess ? '허용됨' : '미허용'}
            </span>
          </div>
        </div>
        {permissions.isNativeAndroid && (
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={onRequestPermissions}
              className="rounded-xl border border-indigo-200 bg-indigo-50 py-2 text-xs font-bold text-indigo-700"
            >
              통화·문자 권한 요청
            </button>
            <button
              type="button"
              onClick={onOpenNotificationAccess}
              className="rounded-xl border border-violet-200 bg-violet-50 py-2 text-xs font-bold text-violet-700"
            >
              채팅+ 알림접근 설정
            </button>
          </div>
        )}
      </section>

      {/* 4. Demo / Reset */}
      <section className="rounded-3xl border border-slate-200/80 bg-white p-4 shadow-xs space-y-2">
        <h3 className="text-xs font-bold text-slate-500">테스트 / 초기화</h3>
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => {
              if (window.confirm('체험용 샘플 오더(4건)와 기사님(2명)을 추가할까요?')) {
                onLoadDemoData();
              }
            }}
            className="flex items-center justify-center gap-1.5 rounded-xl bg-slate-100 py-2.5 text-xs font-bold text-slate-700 active:bg-slate-200"
          >
            <Sparkles className="h-3.5 w-3.5" />
            샘플 데이터 넣기
          </button>
          <button
            type="button"
            onClick={() => {
              if (
                window.confirm(
                  '정말 모든 접수 기록과 기사님 데이터를 삭제할까요? 삭제 전 JSON 백업을 권장합니다.',
                )
              ) {
                onClearAllData();
              }
            }}
            className="flex items-center justify-center gap-1.5 rounded-xl bg-rose-50 py-2.5 text-xs font-bold text-rose-600 active:bg-rose-100"
          >
            <Trash2 className="h-3.5 w-3.5" />
            전체 데이터 초기화
          </button>
        </div>
      </section>
    </div>
  );
};
