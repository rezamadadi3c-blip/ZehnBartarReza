import React, { useEffect, useState } from 'react';
import {
  Sparkles,
  Bot,
  TrendingUp,
  Target,
  BookOpen,
  CheckCircle2,
  ArrowLeft,
  Clock,
  ShieldAlert,
  ShieldCheck,
  Database,
  Blocks,
  Cloud,
  UserCheck,
} from 'lucide-react';
import type {
  AppTab,
  DashboardData,
  DynamicCapabilityModule,
  TechnicalIndicatorsSnapshot,
  UserProfile,
} from '../../shared/types';
import { apiRequest } from '../api/client';
import { formatNumber, formatPersianDate, toPersianDigits } from '../utils/format';

interface DashboardViewProps {
  data: DashboardData;
  onNavigate: (tab: AppTab) => void;
  onUserUpdated?: (user: UserProfile) => void;
  darkMode: boolean;
}

const AVATAR_COLORS = [
  '#6366f1',
  '#10b981',
  '#f59e0b',
  '#ec4899',
  '#06b6d4',
  '#8b5cf6',
];

export const DashboardView: React.FC<DashboardViewProps> = ({
  data,
  onNavigate,
  onUserUpdated,
  darkMode,
}) => {
  const [btcSnapshot, setBtcSnapshot] =
    useState<TechnicalIndicatorsSnapshot | null>(null);
  const [cryptoSource, setCryptoSource] = useState<string>('offline_deterministic');
  const [modulesCount, setModulesCount] = useState<number>(2);
  const [memoriesCount, setMemoriesCount] = useState<number>(0);

  // Profile editor
  const [editingProfile, setEditingProfile] = useState(false);
  const [displayName, setDisplayName] = useState(data.user.displayName);
  const [dailyGoal, setDailyGoal] = useState(String(data.user.dailyGoalMinutes));
  const [avatarColor, setAvatarColor] = useState(data.user.avatarColor);
  const [profileSavedMsg, setProfileSavedMsg] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const [cryptoRes, modsRes, aiRes] = await Promise.all([
          apiRequest<{
            technical: TechnicalIndicatorsSnapshot;
            dataSource?: string;
          }>('/api/crypto/overview?symbol=BTCUSDT'),
          apiRequest<{ modules: DynamicCapabilityModule[] }>('/api/modules'),
          apiRequest<{ agentState: { memories: unknown[] } }>('/api/ai/state'),
        ]);
        if (!active) return;
        setBtcSnapshot(cryptoRes.technical);
        if (cryptoRes.dataSource) setCryptoSource(cryptoRes.dataSource);
        setModulesCount(modsRes.modules.length);
        setMemoriesCount(aiRes.agentState.memories.length);
      } catch {
        // ignore
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiRequest<{ user: UserProfile }>('/api/auth/profile', {
        method: 'PUT',
        body: JSON.stringify({
          displayName: displayName.trim() || data.user.displayName,
          avatarColor,
          dailyGoalMinutes: Math.max(5, Number(dailyGoal) || 30),
        }),
      });
      onUserUpdated?.(res.user);
      setEditingProfile(false);
      setProfileSavedMsg('مشخصات مالک با موفقیت به‌روزرسانی شد.');
      setTimeout(() => setProfileSavedMsg(null), 3500);
    } catch {
      // ignore
    }
  };

  const cardBg = darkMode
    ? 'bg-slate-900/80 border-slate-800/90'
    : 'bg-white border-slate-200 shadow-sm';
  const subBg = darkMode
    ? 'bg-slate-950/70 border-slate-800'
    : 'bg-slate-50 border-slate-200';

  const agentQuick = data.agentQuickStatus;
  const isEmergency = agentQuick?.emergencyStopActive || false;
  const pendingApprovals = data.pendingAgentApprovalsCount ?? 0;

  return (
    <div className="space-y-6">
      {/* Executive Welcome Banner */}
      <div className={`rounded-3xl border p-6 ${cardBg}`}>
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <div
              style={{ backgroundColor: data.user.avatarColor }}
              className="w-14 h-14 rounded-2xl text-white font-black text-xl flex items-center justify-center shadow-lg"
            >
              {data.user.displayName.slice(0, 1)}
            </div>
            <div>
              <div className="text-xs text-indigo-400 font-bold">
                {formatPersianDate(new Date().toISOString())} • مرکز فرماندهی دستیار شخصی
              </div>
              <h2 className="text-xl md:text-2xl font-black mt-0.5">
                خوش آمدید، {data.user.displayName}
              </h2>
              <p className="text-xs text-slate-400 mt-1">
                تمام ماژول‌های هوش ابری، مکالمه بدون دست، تحلیل اسناد، عامل خودمختار و ترمینال رمزارز آماده فرمان شماست.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onNavigate('studio')}
              className="px-4 py-2.5 rounded-xl bg-gradient-to-l from-indigo-600 to-violet-600 hover:opacity-95 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer shadow-lg shadow-indigo-600/20"
            >
              <Sparkles className="w-4 h-4" />
              <span>ورود به گفتگوی هوشمند و صوتی</span>
            </button>
            <button
              type="button"
              onClick={() => setEditingProfile((v) => !v)}
              className={`px-3.5 py-2.5 rounded-xl border text-xs font-bold flex items-center gap-1.5 cursor-pointer ${subBg}`}
            >
              <UserCheck className="w-4 h-4 text-cyan-400" />
              <span>تنظیمات پروفایل مالک</span>
            </button>
          </div>
        </div>

        {profileSavedMsg && (
          <div className="mt-4 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 px-4 py-2 text-xs font-bold">
            ✓ {profileSavedMsg}
          </div>
        )}

        {editingProfile && (
          <form
            onSubmit={handleSaveProfile}
            className={`mt-4 p-4 rounded-2xl border grid grid-cols-1 md:grid-cols-4 gap-3 items-end text-xs ${subBg}`}
          >
            <div>
              <label className="block text-slate-400 mb-1 font-bold">
                نام نمایشی مالک
              </label>
              <input
                type="text"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                className={`w-full rounded-xl border px-3 py-2 ${cardBg}`}
              />
            </div>
            <div>
              <label className="block text-slate-400 mb-1 font-bold">
                هدف کار عمیق روزانه (دقیقه)
              </label>
              <input
                type="number"
                value={dailyGoal}
                onChange={(e) => setDailyGoal(e.target.value)}
                className={`w-full rounded-xl border px-3 py-2 ${cardBg}`}
              />
            </div>
            <div>
              <label className="block text-slate-400 mb-1 font-bold">
                رنگ نشان
              </label>
              <div className="flex items-center gap-2 py-1">
                {AVATAR_COLORS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setAvatarColor(c)}
                    style={{ backgroundColor: c }}
                    className={`w-6 h-6 rounded-full cursor-pointer ${
                      avatarColor === c ? 'ring-2 ring-white scale-110' : 'opacity-70'
                    }`}
                  />
                ))}
              </div>
            </div>
            <button
              type="submit"
              className="py-2.5 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-bold cursor-pointer"
            >
              ذخیره تغییرات
            </button>
          </form>
        )}
      </div>

      {/* Key Operational Status Cards (Zero Gamification / Zero Points) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div
          onClick={() => onNavigate('studio')}
          className={`rounded-2xl border p-5 space-y-2 cursor-pointer hover:border-indigo-500/50 transition ${cardBg}`}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs text-slate-400 font-bold">
              هوش ابری و حافظه پایدار
            </span>
            <Cloud className="w-5 h-5 text-indigo-400" />
          </div>
          <div className="text-lg font-black text-indigo-400">
            {toPersianDigits(memoriesCount)} رکورد حافظه فعال
          </div>
          <div className="text-[11px] text-slate-400">
            متصل به Cloudflare Workers AI • بدون سقف پیام
          </div>
        </div>

        <div
          onClick={() => onNavigate('agent')}
          className={`rounded-2xl border p-5 space-y-2 cursor-pointer hover:border-emerald-500/50 transition ${cardBg}`}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs text-slate-400 font-bold">
              عامل خودمختار و دروازه مجوز
            </span>
            {isEmergency ? (
              <ShieldAlert className="w-5 h-5 text-rose-400" />
            ) : (
              <ShieldCheck className="w-5 h-5 text-emerald-400" />
            )}
          </div>
          <div className="text-lg font-black">
            {isEmergency ? (
              <span className="text-rose-400">توقف اضطراری فعال</span>
            ) : pendingApprovals > 0 ? (
              <span className="text-amber-400">
                {toPersianDigits(pendingApprovals)} مجوز منتظر مالک
              </span>
            ) : (
              <span className="text-emerald-400">ایمن و تحت نظارت مالک</span>
            )}
          </div>
          <div className="text-[11px] text-slate-400">
            {toPersianDigits(modulesCount)} ماژول پویا بدون نیاز به نصب مجدد
          </div>
        </div>

        <div
          onClick={() => onNavigate('crypto')}
          className={`rounded-2xl border p-5 space-y-2 cursor-pointer hover:border-amber-500/50 transition ${cardBg}`}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs text-slate-400 font-bold">
              بازار رمزارز و صرافی تبدیل
            </span>
            <TrendingUp className="w-5 h-5 text-amber-400" />
          </div>
          <div className="text-lg font-black font-mono" dir="ltr">
            {btcSnapshot
              ? `$${btcSnapshot.lastPrice.toLocaleString('en-US')}`
              : 'BTC / USDT'}
          </div>
          <div className="text-[11px] text-slate-400">
            {btcSnapshot
              ? `معادل ~${formatNumber(btcSnapshot.tomanEstimate)} تومان (${
                  cryptoSource === 'live_market' ? 'نرخ زنده' : 'آفلاین'
                })`
              : 'تحلیل تکنیکال، بک‌تست و قفل ایمنی تبدیل'}
          </div>
        </div>

        <div
          onClick={() => onNavigate('focus')}
          className={`rounded-2xl border p-5 space-y-2 cursor-pointer hover:border-cyan-500/50 transition ${cardBg}`}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs text-slate-400 font-bold">
              کار عمیق و برنامه روزانه
            </span>
            <Clock className="w-5 h-5 text-cyan-400" />
          </div>
          <div className="text-lg font-black text-cyan-400">
            {toPersianDigits(data.todayFocusMinutes)} از{' '}
            {toPersianDigits(data.user.dailyGoalMinutes)} دقیقه
          </div>
          <div className="text-[11px] text-slate-400">
            عادت‌های انجام‌شده امروز: {toPersianDigits(data.completedHabitsToday)} از{' '}
            {toPersianDigits(data.totalHabitsCount)}
          </div>
        </div>
      </div>

      {/* Executive Quick Shortcuts Grid */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className={`rounded-2xl border p-5 space-y-3 ${cardBg}`}>
          <div className="flex items-center gap-2 font-black text-sm">
            <Bot className="w-4 h-4 text-indigo-400" />
            <span>چرخه مهندسی عامل خودمختار</span>
          </div>
          <p className="text-xs text-slate-400 leading-6">
            تشخیص خودکار ناهنجاری‌ها، برنامه‌ریزی چندمرحله‌ای، تولید کد، تست در سندباکس ایزوله و گزارش واقعی عملکرد همراه با کلید توقف اضطراری.
          </p>
          <button
            type="button"
            onClick={() => onNavigate('agent')}
            className="text-xs font-bold text-indigo-400 flex items-center gap-1 cursor-pointer"
          >
            <span>مدیریت عامل و مجوزهای مالک</span>
            <ArrowLeft className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className={`rounded-2xl border p-5 space-y-3 ${cardBg}`}>
          <div className="flex items-center gap-2 font-black text-sm">
            <Blocks className="w-4 h-4 text-violet-400" />
            <span>ماژول‌های پویا و پشتیبان Google Drive</span>
          </div>
          <p className="text-xs text-slate-400 leading-6">
            افزودن یا ارتقای قابلیت‌های جدید در زمان اجرا بدون نصب مجدد APK، به‌همراه خروجی و بازیابی کامل حافظه در Google Drive.
          </p>
          <button
            type="button"
            onClick={() => onNavigate('studio')}
            className="text-xs font-bold text-violet-400 flex items-center gap-1 cursor-pointer"
          >
            <span>باز کردن مرکز ماژول‌ها و پشتیبان‌گیری</span>
            <ArrowLeft className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className={`rounded-2xl border p-5 space-y-3 ${cardBg}`}>
          <div className="flex items-center gap-2 font-black text-sm">
            <Database className="w-4 h-4 text-emerald-400" />
            <span>سازمان‌دهی کارها، عادت‌ها و مرور اسناد</span>
          </div>
          <p className="text-xs text-slate-400 leading-6">
            مدیریت عادت‌های روزانه، ژورنال یادداشت‌های کاری، تایمر تمرکز عمیق و مرور کارت‌های دانش شخصی ({toPersianDigits(data.dueFlashcardsCount)} کارت آماده مرور).
          </p>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => onNavigate('growth')}
              className="text-xs font-bold text-emerald-400 flex items-center gap-1 cursor-pointer"
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>عادت‌ها و یادداشت‌ها</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('study')}
              className="text-xs font-bold text-cyan-400 flex items-center gap-1 cursor-pointer"
            >
              <BookOpen className="w-3.5 h-3.5" />
              <span>فلش‌کارت و مطالعه</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('focus')}
              className="text-xs font-bold text-amber-400 flex items-center gap-1 cursor-pointer"
            >
              <Target className="w-3.5 h-3.5" />
              <span>کار عمیق</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
