import React, { useState } from 'react';
import {
  Brain,
  Sparkles,
  Bot,
  Mic,
  FileText,
  TrendingUp,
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

  const handleOwnerQuickStart = async () => {
    setError(null);
    setLoading(true);
    try {
      const res = await apiRequest<AuthResponse>('/api/auth/demo', {
        method: 'POST',
      });
      setStoredToken(res.token);
      onAuthenticated(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در ورود سریع');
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
        {/* Brand & Executive Capabilities Column */}
        <div className="lg:col-span-7 space-y-6">
          <div className="inline-flex items-center gap-2.5 px-4 py-1.5 rounded-full bg-indigo-500/15 border border-indigo-500/30 text-indigo-400 text-xs md:text-sm font-bold">
            <Sparkles className="w-4 h-4" />
            <span>دستیار هوشمند شخصی و اجرایی • همگام در اندروید (APK) و وب (PWA)</span>
          </div>

          <div className="flex items-center gap-4">
            <div className="w-16 h-16 rounded-2xl bg-gradient-to-br from-indigo-600 via-violet-600 to-cyan-500 flex items-center justify-center shadow-lg shadow-indigo-500/30">
              <Brain className="w-9 h-9 text-white" />
            </div>
            <div>
              <h1 className="text-3xl md:text-4xl font-black tracking-tight">
                دستیار هوشمند{' '}
                <span className="bg-gradient-to-l from-indigo-400 via-violet-400 to-cyan-400 bg-clip-text text-transparent">
                  ذهن برتر رضا
                </span>
              </h1>
              <p
                className={`mt-1 text-sm md:text-base ${
                  darkMode ? 'text-slate-400' : 'text-slate-600'
                }`}
              >
                گفتگوی هوشمند فارسی متصل به Cloud AI، مکالمه صوتی بدون دخالت دست، تحلیل اسناد و عامل خودمختار تحت نظارت مالک
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 pt-2">
            {[
              {
                icon: Mic,
                title: 'گفتگوی ابری فارسی + مکالمه بدون دست',
                desc: 'پاسخ‌گویی پیوسته با Cloudflare Workers AI، تشخیص گفتار و خوانش صوتی خودکار',
                color: 'text-indigo-400 bg-indigo-500/10',
              },
              {
                icon: FileText,
                title: 'تحلیل تصویر، سند و مقایسه سایت‌ها',
                desc: 'واکاوی تصاویر، PDF، CSV، JSON، کد و بررسی همزمان وب‌سایت‌ها با منابع معتبر',
                color: 'text-cyan-400 bg-cyan-500/10',
              },
              {
                icon: Bot,
                title: 'عامل خودمختار و ماژول‌های پویا',
                desc: 'تشخیص خطا، برنامه‌ریزی، تولید کد، تست ایزوله و ارتقای ماژول‌ها بدون نصب مجدد برنامه',
                color: 'text-emerald-400 bg-emerald-500/10',
              },
              {
                icon: TrendingUp,
                title: 'کوانت ارز دیجیتال و دروازه صرافی تبدیل',
                desc: 'تحلیل تکنیکال، بنیادی، آن‌چین، بک‌تست، Paper Trading و قفل ایمنی مطلق مالک',
                color: 'text-amber-400 bg-amber-500/10',
              },
            ].map((item, idx) => (
              <div
                key={idx}
                className={`p-4 rounded-2xl border ${
                  darkMode
                    ? 'bg-slate-900/70 border-slate-800/80'
                    : 'bg-white border-slate-200 shadow-sm'
                }`}
              >
                <div className="flex items-start gap-3">
                  <div className={`p-2.5 rounded-xl ${item.color}`}>
                    <item.icon className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="font-bold text-sm">{item.title}</h3>
                    <p
                      className={`text-xs mt-1 leading-5 ${
                        darkMode ? 'text-slate-400' : 'text-slate-500'
                      }`}
                    >
                      {item.desc}
                    </p>
                  </div>
                </div>
              </div>
            ))}
          </div>

          {!isOfflineStandaloneEnv() && (
            <div
              className={`p-4 rounded-2xl border flex flex-wrap items-center justify-between gap-3 ${
                darkMode
                  ? 'bg-emerald-950/30 border-emerald-500/30'
                  : 'bg-emerald-50 border-emerald-200'
              }`}
            >
              <div className="flex items-center gap-3">
                <div className="p-2.5 rounded-xl bg-emerald-500/20 text-emerald-400">
                  <Smartphone className="w-5 h-5" />
                </div>
                <div>
                  <div className="font-bold text-xs md:text-sm text-emerald-400">
                    نسخه نصبی اندروید (APK امضاشده V1+V2 — بدون هیچ کلید محرمانه در کلاینت)
                  </div>
                  <div className="text-[11px] text-slate-400">
                    نصب مستقیم روی موبایل با فونت فارسی توکار و همگام با سرویس ابری
                  </div>
                </div>
              </div>
              <a
                href="/downloads/ZehnBartar-Android.apk"
                download="ZehnBartar-Android.apk"
                className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center gap-1.5 transition-all"
              >
                <Download className="w-4 h-4" />
                <span>دانلود فایل APK</span>
              </a>
            </div>
          )}
        </div>

        {/* Login / Register Card */}
        <div className="lg:col-span-5">
          <div
            className={`rounded-3xl p-6 md:p-8 border shadow-2xl ${
              darkMode
                ? 'bg-slate-900/90 border-slate-800 shadow-black/40'
                : 'bg-white border-slate-200 shadow-slate-200/70'
            }`}
          >
            <div className="flex rounded-xl p-1 mb-6 bg-slate-800/50">
              <button
                type="button"
                onClick={() => {
                  setMode('login');
                  setError(null);
                }}
                className={`flex-1 py-2.5 text-sm font-bold rounded-lg transition-all flex items-center justify-center gap-2 cursor-pointer ${
                  mode === 'login'
                    ? 'bg-indigo-600 text-white shadow'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <LogIn className="w-4 h-4" />
                ورود به حساب
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('register');
                  setError(null);
                }}
                className={`flex-1 py-2.5 text-sm font-bold rounded-lg transition-all flex items-center justify-center gap-2 cursor-pointer ${
                  mode === 'register'
                    ? 'bg-indigo-600 text-white shadow'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <UserPlus className="w-4 h-4" />
                ایجاد پروفایل جدید
              </button>
            </div>

            {error && (
              <div className="mb-4 p-3.5 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-400 text-xs font-medium">
                {error}
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-4">
              {mode === 'register' && (
                <div>
                  <label className="block text-xs font-semibold mb-1.5 opacity-80">
                    نام نمایشی مالک
                  </label>
                  <input
                    type="text"
                    required
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="مثلاً: رضا مددی"
                    className={`w-full px-4 py-3 rounded-xl border text-sm outline-none transition ${
                      darkMode
                        ? 'bg-slate-950 border-slate-800 focus:border-indigo-500 text-white'
                        : 'bg-slate-50 border-slate-300 focus:border-indigo-500 text-slate-900'
                    }`}
                  />
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold mb-1.5 opacity-80">
                  نام کاربری (انگلیسی)
                </label>
                <input
                  type="text"
                  required
                  dir="ltr"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="reza_madadi"
                  className={`w-full px-4 py-3 rounded-xl border text-sm outline-none transition text-left ${
                    darkMode
                      ? 'bg-slate-950 border-slate-800 focus:border-indigo-500 text-white'
                      : 'bg-slate-50 border-slate-300 focus:border-indigo-500 text-slate-900'
                  }`}
                />
              </div>

              <div>
                <label className="block text-xs font-semibold mb-1.5 opacity-80">
                  رمز عبور
                </label>
                <input
                  type="password"
                  required
                  dir="ltr"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className={`w-full px-4 py-3 rounded-xl border text-sm outline-none transition text-left ${
                    darkMode
                      ? 'bg-slate-950 border-slate-800 focus:border-indigo-500 text-white'
                      : 'bg-slate-50 border-slate-300 focus:border-indigo-500 text-slate-900'
                  }`}
                />
              </div>

              {mode === 'register' && (
                <div>
                  <label className="block text-xs font-semibold mb-2 opacity-80">
                    رنگ نشان شخصی
                  </label>
                  <div className="flex items-center gap-2.5">
                    {AVATAR_COLORS.map((c) => (
                      <button
                        key={c}
                        type="button"
                        onClick={() => setAvatarColor(c)}
                        style={{ backgroundColor: c }}
                        className={`w-8 h-8 rounded-full transition-transform cursor-pointer ${
                          avatarColor === c
                            ? 'scale-115 ring-2 ring-white ring-offset-2 ring-offset-slate-900'
                            : 'opacity-75 hover:opacity-100'
                        }`}
                      />
                    ))}
                  </div>
                </div>
              )}

              <button
                type="submit"
                disabled={loading}
                className="w-full py-3.5 px-4 rounded-xl bg-gradient-to-l from-indigo-600 to-violet-600 hover:from-indigo-500 hover:to-violet-500 text-white font-bold text-sm shadow-lg shadow-indigo-600/25 transition flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
              >
                <span>
                  {loading
                    ? 'در حال برقراری ارتباط...'
                    : mode === 'login'
                    ? 'ورود به دستیار هوشمند'
                    : 'ساخت حساب و ورود'}
                </span>
                <ArrowLeft className="w-4 h-4" />
              </button>
            </form>

            <div className="relative my-6">
              <div className="absolute inset-0 flex items-center">
                <div
                  className={`w-full border-t ${
                    darkMode ? 'border-slate-800' : 'border-slate-200'
                  }`}
                />
              </div>
              <div className="relative flex justify-center text-xs">
                <span
                  className={`px-3 ${
                    darkMode
                      ? 'bg-slate-900 text-slate-500'
                      : 'bg-white text-slate-400'
                  }`}
                >
                  یا شروع فوری
                </span>
              </div>
            </div>

            <button
              type="button"
              onClick={handleOwnerQuickStart}
              disabled={loading}
              className={`w-full py-3 px-4 rounded-xl border text-xs md:text-sm font-bold transition flex items-center justify-center gap-2 cursor-pointer ${
                darkMode
                  ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20'
                  : 'border-emerald-300 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
              }`}
            >
              <ShieldCheck className="w-4 h-4" />
              <span>ورود فوری به فضای کاری رضا مددی (آماده استفاده)</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
