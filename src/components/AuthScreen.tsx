import React, { useState } from 'react';
import {
  Brain,
  Sparkles,
  Target,
  BookOpen,
  Flame,
  ArrowLeft,
  UserPlus,
  LogIn,
  ShieldCheck,
  Download,
  Smartphone,
} from 'lucide-react';
import { apiRequest, isOfflineStandaloneEnv, setStoredToken } from '../api/client';
import type { AuthResponse, UserProfile } from '../../shared/types';

interface AuthScreenProps {
  onAuthenticated: (user: UserProfile) => void;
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

export const AuthScreen: React.FC<AuthScreenProps> = ({
  onAuthenticated,
  darkMode,
}) => {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [avatarColor, setAvatarColor] = useState('#6366f1');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const endpoint =
        mode === 'login' ? '/api/auth/login' : '/api/auth/register';
      const body =
        mode === 'login'
          ? { username, password }
          : { username, password, displayName, avatarColor };

      const res = await apiRequest<AuthResponse>(endpoint, {
        method: 'POST',
        body: JSON.stringify(body),
      });
      setStoredToken(res.token);
      onAuthenticated(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در ورود به برنامه');
    } finally {
      setLoading(false);
    }
  };

  const handleDemoLogin = async () => {
    setError(null);
    setLoading(true);
    try {
      const res = await apiRequest<AuthResponse>('/api/auth/demo', {
        method: 'POST',
      });
      setStoredToken(res.token);
      onAuthenticated(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در ورود به حساب نمونه');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className={`min-h-screen flex items-center justify-center p-4 md:p-8 transition-colors ${
        darkMode
          ? 'bg-[#080c16] text-slate-100'
          : 'bg-slate-50 text-slate-900'
      }`}
    >
      <div className="max-w-5xl w-full grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
        {/* Brand & Features Column */}
        <div className="lg:col-span-7 space-y-6">
          <div className="inline-flex items-center gap-2.5 px-4 py-1.5 rounded-full bg-indigo-500/15 border border-indigo-500/30 text-indigo-400 text-sm font-medium">
            <Sparkles className="w-4 h-4" />
            <span>نسخه جامع فول‌استک • باشگاه شناختی و توسعه فردی</span>
          </div>

          <div className="flex items-center gap-4">
            <div className="w-16 h-16 rounded-2xl bg-gradient-to-br from-indigo-600 via-violet-600 to-cyan-500 flex items-center justify-center shadow-lg shadow-indigo-500/30">
              <Brain className="w-9 h-9 text-white" />
            </div>
            <div>
              <h1 className="text-3xl md:text-4xl font-black tracking-tight">
                پلتفرم جامع{' '}
                <span className="bg-gradient-to-l from-indigo-400 via-violet-400 to-cyan-400 bg-clip-text text-transparent">
                  ذهن برتر
                </span>
              </h1>
              <p
                className={`mt-1 text-sm md:text-base ${
                  darkMode ? 'text-slate-400' : 'text-slate-600'
                }`}
              >
                مهندسی تمرکز، تقویت حافظه کاری، یادگیری هوشمند و ساخت عادت‌های ماندگار
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
            {[
              {
                icon: ShieldCheck,
                title: 'هوش مصنوعی خودمختار با نظارت شما',
                desc: 'شناسایی خطا، نوشتن کد اصلاحی، ساخت و تست قابلیت جدید و انجام کارهای روتین؛ با حفظ اختیار مالی و امنیتی در دست شما',
                color: 'text-cyan-400 bg-cyan-500/10',
              },
              {
                icon: Brain,
                title: '۶ بازی علمی تقویت مغز',
                desc: 'ماتریس حافظه، توالی نور و صدا، استروپ رنگی، محاسبات برق‌آسا، آزمون N-Back و جدول شولته',
                color: 'text-indigo-400 bg-indigo-500/10',
              },
              {
                icon: Target,
                title: 'آزمایشگاه تمرکز و تنفس',
                desc: 'پومودورو حرفه‌ای با تولیدکننده امواج صوتی تمرکز و تمرینات تنفس ۴-۷-۸',
                color: 'text-emerald-400 bg-emerald-500/10',
              },
              {
                icon: BookOpen,
                title: 'جعبه لیتنر ۵ مرحله‌ای و تندخوانی',
                desc: 'مرور هوشمند فاصله‌دار کارت‌ها + موتور تندخوانی RSVP و ژورنال روزانه',
                color: 'text-amber-400 bg-amber-500/10',
              },
            ].map((item, idx) => (
              <div
                key={idx}
                className={`p-4 rounded-2xl border transition-all ${
                  darkMode
                    ? 'bg-slate-900/70 border-slate-800/80 hover:border-slate-700'
                    : 'bg-white border-slate-200 shadow-sm'
                }`}
              >
                <div className="flex items-center gap-3 mb-2">
                  <div className={`p-2.5 rounded-xl ${item.color}`}>
                    <item.icon className="w-5 h-5" />
                  </div>
                  <h3 className="font-bold text-sm">{item.title}</h3>
                </div>
                <p
                  className={`text-xs leading-relaxed ${
                    darkMode ? 'text-slate-400' : 'text-slate-600'
                  }`}
                >
                  {item.desc}
                </p>
              </div>
            ))}
          </div>
        </div>

        {/* Auth Form Column */}
        <div className="lg:col-span-5">
          <div
            className={`rounded-3xl p-6 md:p-8 border shadow-2xl ${
              darkMode
                ? 'bg-slate-900/90 border-slate-800 shadow-indigo-950/30'
                : 'bg-white border-slate-200 shadow-slate-200/70'
            }`}
          >
            {/* Instant Demo CTA */}
            <button
              type="button"
              onClick={handleDemoLogin}
              disabled={loading}
              className="w-full py-3.5 px-4 rounded-2xl bg-gradient-to-l from-indigo-600 via-violet-600 to-cyan-600 hover:from-indigo-500 hover:to-cyan-500 text-white font-bold text-sm flex items-center justify-center gap-2.5 shadow-lg shadow-indigo-600/25 transition-all cursor-pointer disabled:opacity-60"
            >
              <Sparkles className="w-4 h-4" />
              <span>ورود سریع با حساب نمونه (با داده‌های کامل آزمایشی)</span>
              <ArrowLeft className="w-4 h-4" />
            </button>

            <div className="relative my-6 flex items-center justify-center">
              <div
                className={`w-full border-t ${
                  darkMode ? 'border-slate-800' : 'border-slate-200'
                }`}
              />
              <span
                className={`px-3 text-xs whitespace-nowrap ${
                  darkMode
                    ? 'bg-slate-900 text-slate-500'
                    : 'bg-white text-slate-400'
                }`}
              >
                یا ورود / ساخت حساب اختصاصی
              </span>
              <div
                className={`w-full border-t ${
                  darkMode ? 'border-slate-800' : 'border-slate-200'
                }`}
              />
            </div>

            {/* Tabs */}
            <div
              className={`grid grid-cols-2 p-1 rounded-xl mb-5 ${
                darkMode ? 'bg-slate-950' : 'bg-slate-100'
              }`}
            >
              <button
                type="button"
                onClick={() => {
                  setMode('login');
                  setError(null);
                }}
                className={`py-2 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                  mode === 'login'
                    ? 'bg-indigo-600 text-white shadow'
                    : darkMode
                    ? 'text-slate-400 hover:text-slate-200'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <LogIn className="w-3.5 h-3.5" />
                <span>ورود به حساب</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('register');
                  setError(null);
                }}
                className={`py-2 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                  mode === 'register'
                    ? 'bg-indigo-600 text-white shadow'
                    : darkMode
                    ? 'text-slate-400 hover:text-slate-200'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <UserPlus className="w-3.5 h-3.5" />
                <span>ثبت‌نام کاربر جدید</span>
              </button>
            </div>

            {error && (
              <div className="mb-4 p-3 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-400 text-xs font-medium">
                {error}
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-4">
              {mode === 'register' && (
                <div>
                  <label className="block text-xs font-semibold mb-1.5">
                    نام نمایشی شما (فارسی یا انگلیسی)
                  </label>
                  <input
                    type="text"
                    required
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="مثلاً: رضا مددی"
                    className={`w-full px-3.5 py-2.5 rounded-xl border text-sm outline-none focus:ring-2 focus:ring-indigo-500 ${
                      darkMode
                        ? 'bg-slate-950 border-slate-800 text-slate-100'
                        : 'bg-slate-50 border-slate-300 text-slate-900'
                    }`}
                  />
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold mb-1.5">
                  نام کاربری (انگلیسی)
                </label>
                <input
                  type="text"
                  dir="ltr"
                  required
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="reza_bartar"
                  className={`w-full px-3.5 py-2.5 rounded-xl border text-sm text-left outline-none focus:ring-2 focus:ring-indigo-500 ${
                    darkMode
                      ? 'bg-slate-950 border-slate-800 text-slate-100'
                      : 'bg-slate-50 border-slate-300 text-slate-900'
                  }`}
                />
              </div>

              <div>
                <label className="block text-xs font-semibold mb-1.5">
                  رمز عبور
                </label>
                <input
                  type="password"
                  dir="ltr"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className={`w-full px-3.5 py-2.5 rounded-xl border text-sm text-left outline-none focus:ring-2 focus:ring-indigo-500 ${
                    darkMode
                      ? 'bg-slate-950 border-slate-800 text-slate-100'
                      : 'bg-slate-50 border-slate-300 text-slate-900'
                  }`}
                />
              </div>

              {mode === 'register' && (
                <div>
                  <label className="block text-xs font-semibold mb-1.5">
                    رنگ نشان پروفایل
                  </label>
                  <div className="flex items-center gap-2.5">
                    {AVATAR_COLORS.map((c) => (
                      <button
                        key={c}
                        type="button"
                        onClick={() => setAvatarColor(c)}
                        style={{ backgroundColor: c }}
                        className={`w-7 h-7 rounded-full transition-transform cursor-pointer ${
                          avatarColor === c
                            ? 'scale-115 ring-2 ring-offset-2 ring-indigo-400 ring-offset-slate-900'
                            : 'opacity-75 hover:opacity-100'
                        }`}
                        aria-label={`انتخاب رنگ ${c}`}
                      />
                    ))}
                  </div>
                </div>
              )}

              <button
                type="submit"
                disabled={loading}
                className={`w-full py-3 rounded-xl font-bold text-sm transition-all cursor-pointer disabled:opacity-60 ${
                  darkMode
                    ? 'bg-slate-100 text-slate-900 hover:bg-white'
                    : 'bg-slate-900 text-white hover:bg-slate-800'
                }`}
              >
                {loading
                  ? 'در حال بررسی...'
                  : mode === 'login'
                  ? 'ورود به ذهن برتر'
                  : 'ساخت حساب و شروع تمرین'}
              </button>
            </form>

            <div className="mt-5 flex items-center justify-center gap-2 text-[11px] text-slate-500">
              <ShieldCheck className="w-4 h-4 text-emerald-500" />
              <span>ذخیره دائمی تمام رکوردها، کارت‌های لیتنر و عادت‌ها</span>
            </div>

            {!isOfflineStandaloneEnv() && (
              <div className="mt-4 pt-4 border-t border-slate-800/60">
                <a
                  href="/downloads/ZehnBartar-Android.apk"
                  download="ZehnBartar-Android.apk"
                  className="w-full py-3 px-4 rounded-2xl bg-emerald-600/15 hover:bg-emerald-600/25 border border-emerald-500/40 text-emerald-400 font-bold text-xs flex items-center justify-center gap-2 transition-all"
                >
                  <Smartphone className="w-4 h-4" />
                  <span>دانلود مستقیم فایل نصب اندروید (ZehnBartar-Android.apk)</span>
                  <Download className="w-4 h-4" />
                </a>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
