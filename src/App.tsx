import React, { useCallback, useEffect, useState } from 'react';
import {
  Brain,
  Bot,
  LayoutDashboard,
  Gamepad2,
  Target,
  BookOpen,
  Sparkles,
  Trophy,
  Sun,
  Moon,
  LogOut,
  Flame,
  Download,
  TrendingUp,
} from 'lucide-react';
import type { AppTab, DashboardData, UserProfile } from '../shared/types';
import {
  apiRequest,
  getStoredToken,
  isOfflineStandaloneEnv,
  setStoredToken,
} from './api/client';
import { AuthScreen } from './components/AuthScreen';
import { RezaAiStudioView } from './components/RezaAiStudioView';
import { AutonomousAgentView } from './components/AutonomousAgentView';
import { CryptoQuantView } from './components/CryptoQuantView';
import { DashboardView } from './components/DashboardView';
import { GamesHub } from './components/GamesHub';
import { FocusLabView } from './components/FocusLabView';
import { StudyAcademyView } from './components/StudyAcademyView';
import { PersonalGrowthView } from './components/PersonalGrowthView';
import { LeaderboardView } from './components/LeaderboardView';
import { formatNumber, toPersianDigits } from './utils/format';

const NAV_ITEMS: Array<{
  id: AppTab;
  label: string;
  shortLabel: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  {
    id: 'studio',
    label: 'هوش مصنوعی رضا (صوت + وب)',
    shortLabel: 'هوش رضا',
    icon: Sparkles,
  },
  {
    id: 'agent',
    label: 'عامل هوشمند (خودمختار)',
    shortLabel: 'عامل',
    icon: Bot,
  },
  {
    id: 'crypto',
    label: 'تحلیل ارز دیجیتال و تبدیل',
    shortLabel: 'رمزارز',
    icon: TrendingUp,
  },
  {
    id: 'dashboard',
    label: 'داشبورد شناختی',
    shortLabel: 'داشبورد',
    icon: LayoutDashboard,
  },
  {
    id: 'games',
    label: 'باشگاه مغز (۶ بازی)',
    shortLabel: 'بازی‌ها',
    icon: Gamepad2,
  },
  {
    id: 'focus',
    label: 'تمرکز و ذهن‌آگاهی',
    shortLabel: 'تمرکز',
    icon: Target,
  },
  {
    id: 'study',
    label: 'لیتنر و تندخوانی',
    shortLabel: 'یادگیری',
    icon: BookOpen,
  },
  {
    id: 'growth',
    label: 'عادت‌ها و ژورنال',
    shortLabel: 'عادت‌ها',
    icon: Sparkles,
  },
  {
    id: 'leaderboard',
    label: 'افتخارات و پروفایل',
    shortLabel: 'افتخارات',
    icon: Trophy,
  },
];

export const App: React.FC = () => {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [dashboard, setDashboard] = useState<DashboardData | null>(null);
  const [activeTab, setActiveTab] = useState<AppTab>('studio');
  const [bootLoading, setBootLoading] = useState(true);
  const [darkMode, setDarkMode] = useState(true);
  const [soundEnabled, setSoundEnabled] = useState(true);

  const fetchDashboard = useCallback(async () => {
    try {
      const data = await apiRequest<DashboardData>('/api/dashboard');
      setDashboard(data);
      setUser(data.user);
    } catch {
      setStoredToken(null);
      setUser(null);
      setDashboard(null);
    }
  }, []);

  useEffect(() => {
    const token = getStoredToken();
    if (!token) {
      setBootLoading(false);
      return;
    }
    fetchDashboard().finally(() => setBootLoading(false));
  }, [fetchDashboard]);

  const handleAuthenticated = async (loggedInUser: UserProfile) => {
    setUser(loggedInUser);
    await fetchDashboard();
  };

  const handleUserUpdated = (updatedUser: UserProfile) => {
    setUser(updatedUser);
    fetchDashboard();
  };

  const handleLogout = () => {
    setStoredToken(null);
    setUser(null);
    setDashboard(null);
    setActiveTab('dashboard');
  };

  if (bootLoading) {
    return (
      <div className="min-h-screen bg-[#080c16] text-white flex flex-col items-center justify-center gap-4">
        <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-indigo-600 to-cyan-500 flex items-center justify-center animate-pulse">
          <Brain className="w-8 h-8 text-white" />
        </div>
        <div className="text-sm font-bold text-slate-300">
          در حال بارگذاری پلتفرم ذهن برتر...
        </div>
      </div>
    );
  }

  if (!user || !dashboard) {
    return (
      <AuthScreen
        onAuthenticated={handleAuthenticated}
        darkMode={darkMode}
      />
    );
  }

  return (
    <div
      className={`min-h-screen flex flex-col lg:flex-row transition-colors ${
        darkMode
          ? 'bg-[#080c16] text-slate-100'
          : 'bg-slate-50 text-slate-900'
      }`}
    >
      {/* Desktop Right Sidebar */}
      <aside
        className={`hidden lg:flex lg:w-68 shrink-0 flex-col justify-between p-5 border-l sticky top-0 h-screen ${
          darkMode
            ? 'bg-slate-950/90 border-slate-800/80'
            : 'bg-white border-slate-200'
        }`}
      >
        <div className="space-y-6">
          {/* Logo */}
          <div className="flex items-center gap-3 px-2 pt-1">
            <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-indigo-600 via-violet-600 to-cyan-500 flex items-center justify-center shadow-lg shadow-indigo-500/25">
              <Brain className="w-6 h-6 text-white" />
            </div>
            <div>
              <div className="font-black text-lg leading-tight">ذهن برتر</div>
              <div className="text-[11px] text-indigo-400 font-semibold">
                باشگاه جامع شناختی
              </div>
            </div>
          </div>

          {/* Navigation Items */}
          <nav className="space-y-1.5">
            {NAV_ITEMS.map((item) => {
              const active = activeTab === item.id;
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`w-full px-4 py-3 rounded-2xl text-xs font-bold flex items-center justify-between transition-all cursor-pointer ${
                    active
                      ? 'bg-gradient-to-l from-indigo-600 to-violet-600 text-white shadow-lg shadow-indigo-600/25'
                      : darkMode
                      ? 'text-slate-400 hover:bg-slate-900 hover:text-slate-100'
                      : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <Icon className="w-4 h-4" />
                    <span>{item.label}</span>
                  </div>
                  {item.id === 'agent' &&
                    (dashboard.pendingAgentApprovalsCount || 0) > 0 && (
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-black ${
                          active
                            ? 'bg-amber-400 text-slate-950'
                            : 'bg-amber-500/20 text-amber-400'
                        }`}
                      >
                        {toPersianDigits(dashboard.pendingAgentApprovalsCount)}
                      </span>
                    )}
                  {item.id === 'study' && dashboard.dueFlashcardsCount > 0 && (
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-black ${
                        active
                          ? 'bg-white/25 text-white'
                          : 'bg-amber-500/20 text-amber-400'
                      }`}
                    >
                      {toPersianDigits(dashboard.dueFlashcardsCount)}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        {/* Sidebar Bottom User Card */}
        <div
          className={`p-4 rounded-2xl border space-y-3 ${
            darkMode
              ? 'bg-slate-900/80 border-slate-800'
              : 'bg-slate-50 border-slate-200'
          }`}
        >
          <div className="flex items-center gap-3">
            <div
              style={{ backgroundColor: user.avatarColor }}
              className="w-10 h-10 rounded-xl text-white font-black flex items-center justify-center text-sm shrink-0"
            >
              {user.displayName.slice(0, 1)}
            </div>
            <div className="min-w-0">
              <div className="font-bold text-xs truncate">{user.displayName}</div>
              <div className="text-[11px] text-indigo-400 truncate">
                سطح {toPersianDigits(user.level)} • {user.rankTitle}
              </div>
            </div>
          </div>

          <div className="flex items-center justify-between pt-2 border-t border-slate-800/50">
            <button
              type="button"
              onClick={() => setDarkMode((d) => !d)}
              className={`p-2 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer ${
                darkMode
                  ? 'bg-slate-800 text-amber-300 hover:bg-slate-700'
                  : 'bg-slate-200 text-slate-700 hover:bg-slate-300'
              }`}
              title="تغییر پوسته شب / روز"
            >
              {darkMode ? (
                <>
                  <Sun className="w-3.5 h-3.5" />
                  <span>روز</span>
                </>
              ) : (
                <>
                  <Moon className="w-3.5 h-3.5" />
                  <span>شب</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={handleLogout}
              className="p-2 rounded-xl text-xs font-bold text-rose-400 hover:bg-rose-500/15 flex items-center gap-1 cursor-pointer"
              title="خروج از حساب"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>خروج</span>
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0 pb-20 lg:pb-0">
        {/* Top Bar */}
        <header
          className={`sticky top-0 z-20 backdrop-blur-md border-b px-4 md:px-8 py-3.5 flex items-center justify-between ${
            darkMode
              ? 'bg-[#080c16]/85 border-slate-800/80'
              : 'bg-white/85 border-slate-200'
          }`}
        >
          <div className="flex items-center gap-3 lg:hidden">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-indigo-600 to-cyan-500 flex items-center justify-center">
              <Brain className="w-5 h-5 text-white" />
            </div>
            <span className="font-black text-base">ذهن برتر</span>
          </div>

          <div className="hidden lg:block text-xs text-slate-400">
            شاخص کل ذهن برتر:{' '}
            <b className="text-indigo-400">
              {toPersianDigits(dashboard.radar.overallIndex)} از ۱۰۰
            </b>{' '}
            • عادت‌های امروز:{' '}
            <b className="text-emerald-400">
              {toPersianDigits(dashboard.completedHabitsToday)} از{' '}
              {toPersianDigits(dashboard.totalHabitsCount)}
            </b>
          </div>

          <div className="flex items-center gap-2.5">
            {!isOfflineStandaloneEnv() && (
              <a
                href="/downloads/ZehnBartar-Android.apk"
                download="ZehnBartar-Android.apk"
                className="px-3 py-1.5 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-emerald-400 text-xs font-bold flex items-center gap-1.5 transition-all"
                title="دانلود فایل نصبی اندروید"
              >
                <Download className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">نصب اندروید (APK)</span>
                <span className="sm:hidden">APK</span>
              </a>
            )}
            <div className="px-3 py-1.5 rounded-xl bg-orange-500/15 text-orange-400 text-xs font-bold flex items-center gap-1.5">
              <Flame className="w-3.5 h-3.5" />
              <span>{toPersianDigits(user.streakDays)} روز</span>
            </div>
            <div className="px-3 py-1.5 rounded-xl bg-indigo-500/15 text-indigo-400 text-xs font-bold">
              {formatNumber(user.xp)} XP
            </div>
            <button
              type="button"
              onClick={() => setDarkMode((d) => !d)}
              className="lg:hidden p-2 rounded-xl bg-slate-800/40 text-amber-400 cursor-pointer"
              aria-label="تغییر تم"
            >
              {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={handleLogout}
              className="lg:hidden p-2 rounded-xl bg-rose-500/15 text-rose-400 cursor-pointer"
              aria-label="خروج"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </header>

        {/* Page View Container */}
        <main className="flex-1 p-4 md:p-6 max-w-7xl w-full mx-auto">
          {activeTab === 'studio' && (
            <RezaAiStudioView
              darkMode={darkMode}
              onUserUpdate={setUser}
              onRefreshDashboard={fetchDashboard}
              onOpenAgentConsole={() => setActiveTab('agent')}
            />
          )}
          {activeTab === 'agent' && (
            <AutonomousAgentView
              soundEnabled={soundEnabled}
              onUserUpdated={handleUserUpdated}
              darkMode={darkMode}
            />
          )}
          {activeTab === 'crypto' && (
            <CryptoQuantView
              darkMode={darkMode}
              onOpenApprovalsGate={() => setActiveTab('agent')}
            />
          )}
          {activeTab === 'dashboard' && (
            <DashboardView
              data={dashboard}
              onNavigate={setActiveTab}
              darkMode={darkMode}
            />
          )}
          {activeTab === 'games' && (
            <GamesHub
              summaries={dashboard.gameSummaries}
              soundEnabled={soundEnabled}
              onToggleSound={() => setSoundEnabled((s) => !s)}
              onScoreSaved={handleUserUpdated}
              darkMode={darkMode}
            />
          )}
          {activeTab === 'focus' && (
            <FocusLabView
              soundEnabled={soundEnabled}
              onSessionLogged={handleUserUpdated}
              darkMode={darkMode}
            />
          )}
          {activeTab === 'study' && (
            <StudyAcademyView
              soundEnabled={soundEnabled}
              onUserUpdated={handleUserUpdated}
              darkMode={darkMode}
            />
          )}
          {activeTab === 'growth' && (
            <PersonalGrowthView
              soundEnabled={soundEnabled}
              onUserUpdated={handleUserUpdated}
              darkMode={darkMode}
            />
          )}
          {activeTab === 'leaderboard' && (
            <LeaderboardView
              leaderboard={dashboard.leaderboard}
              currentUser={user}
              onUserUpdated={handleUserUpdated}
              darkMode={darkMode}
            />
          )}
        </main>
      </div>

      {/* Mobile Bottom Navigation */}
      <nav
        className={`lg:hidden fixed bottom-0 inset-x-0 z-30 border-t grid grid-cols-9 px-0.5 py-1.5 backdrop-blur-lg ${
          darkMode
            ? 'bg-slate-950/95 border-slate-800'
            : 'bg-white/95 border-slate-200'
        }`}
      >
        {NAV_ITEMS.map((item) => {
          const active = activeTab === item.id;
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveTab(item.id)}
              className={`py-1.5 rounded-xl flex flex-col items-center justify-center gap-1 text-[10px] font-bold cursor-pointer ${
                active ? 'text-indigo-400' : 'text-slate-500'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span className="truncate max-w-full">{item.shortLabel}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
};

export default App;
