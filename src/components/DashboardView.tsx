import React from 'react';
import {
  Flame,
  Trophy,
  Zap,
  Target,
  BookOpen,
  CheckCircle2,
  Circle,
  ArrowLeft,
  Sparkles,
  Award,
  Clock,
  Activity,
  Bot,
  OctagonAlert,
} from 'lucide-react';
import type { AppTab, CognitiveRadar, DashboardData } from '../../shared/types';
import {
  DAILY_INSIGHTS,
  GAME_META,
  formatNumber,
  formatPersianDate,
  toPersianDigits,
} from '../utils/format';

interface DashboardViewProps {
  data: DashboardData;
  onNavigate: (tab: AppTab) => void;
  darkMode: boolean;
}

const RADAR_AXES: Array<{ key: keyof Omit<CognitiveRadar, 'overallIndex'>; label: string }> = [
  { key: 'memory', label: 'حافظه کاری' },
  { key: 'focus', label: 'تمرکز عمیق' },
  { key: 'speed', label: 'سرعت پردازش' },
  { key: 'math', label: 'محاسبات' },
  { key: 'reading', label: 'تندخوانی' },
  { key: 'discipline', label: 'نظم فردی' },
];

const CognitiveRadarChart: React.FC<{
  radar: CognitiveRadar;
  darkMode: boolean;
}> = ({ radar, darkMode }) => {
  const size = 280;
  const center = size / 2;
  const maxRadius = 92;

  const getPoint = (index: number, valuePercent: number) => {
    const angle = (Math.PI * 2 * index) / RADAR_AXES.length - Math.PI / 2;
    const r = (valuePercent / 100) * maxRadius;
    return {
      x: center + r * Math.cos(angle),
      y: center + r * Math.sin(angle),
    };
  };

  const rings = [25, 50, 75, 100];
  const dataPoints = RADAR_AXES.map((axis, idx) =>
    getPoint(idx, radar[axis.key])
  );
  const polygonStr = dataPoints.map((p) => `${p.x},${p.y}`).join(' ');

  return (
    <div className="flex flex-col items-center">
      <svg
        viewBox={`0 0 ${size} ${size}`}
        className="w-full max-w-[290px] overflow-visible"
      >
        {/* Concentric hexagons */}
        {rings.map((ring) => {
          const pts = RADAR_AXES.map((_, idx) => getPoint(idx, ring))
            .map((p) => `${p.x},${p.y}`)
            .join(' ');
          return (
            <polygon
              key={ring}
              points={pts}
              fill="none"
              stroke={darkMode ? '#1e293b' : '#e2e8f0'}
              strokeWidth="1.2"
            />
          );
        })}

        {/* Axis lines */}
        {RADAR_AXES.map((_, idx) => {
          const outer = getPoint(idx, 100);
          return (
            <line
              key={idx}
              x1={center}
              y1={center}
              x2={outer.x}
              y2={outer.y}
              stroke={darkMode ? '#1e293b' : '#e2e8f0'}
              strokeWidth="1"
            />
          );
        })}

        {/* User score polygon */}
        <polygon
          points={polygonStr}
          fill="rgba(99, 102, 241, 0.28)"
          stroke="#6366f1"
          strokeWidth="2.5"
        />

        {/* Vertices & Labels */}
        {RADAR_AXES.map((axis, idx) => {
          const pt = dataPoints[idx];
          const labelPt = getPoint(idx, 126);
          const val = radar[axis.key];
          return (
            <g key={axis.key}>
              <circle
                cx={pt.x}
                cy={pt.y}
                r="4.5"
                fill="#818cf8"
                stroke={darkMode ? '#0f172a' : '#ffffff'}
                strokeWidth="2"
              />
              <text
                x={labelPt.x}
                y={labelPt.y - 4}
                textAnchor="middle"
                dominantBaseline="middle"
                className={`text-[11px] font-bold ${
                  darkMode ? 'fill-slate-300' : 'fill-slate-700'
                }`}
              >
                {axis.label}
              </text>
              <text
                x={labelPt.x}
                y={labelPt.y + 11}
                textAnchor="middle"
                dominantBaseline="middle"
                className="text-[10px] font-bold fill-indigo-400"
              >
                {toPersianDigits(val)}٪
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
};

export const DashboardView: React.FC<DashboardViewProps> = ({
  data,
  onNavigate,
  darkMode,
}) => {
  const { user, radar } = data;
  const currentLevelStartXp = (user.level - 1) * 250;
  const xpIntoLevel = user.xp - currentLevelStartXp;
  const levelProgressPct = Math.min(
    100,
    Math.round((xpIntoLevel / 250) * 100)
  );

  const dayOfYear = new Date().getUTCDate();
  const dailyInsight = DAILY_INSIGHTS[dayOfYear % DAILY_INSIGHTS.length];

  const maxTrendXp = Math.max(
    100,
    ...data.trend14Days.map((d) => d.xpEarned)
  );

  const completedQuestsCount = data.dailyQuests.filter((q) => q.completed).length;

  return (
    <div className="space-y-6">
      {/* Hero Banner */}
      <div className="relative overflow-hidden rounded-3xl bg-gradient-to-l from-indigo-950 via-slate-900 to-violet-950 border border-indigo-500/25 p-6 md:p-8 text-white shadow-xl">
        <div className="absolute -left-16 -top-16 w-64 h-64 rounded-full bg-indigo-500/15 blur-3xl pointer-events-none" />
        <div className="absolute right-20 -bottom-20 w-64 h-64 rounded-full bg-cyan-500/10 blur-3xl pointer-events-none" />

        <div className="relative grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
          <div className="lg:col-span-7 space-y-4">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/10 text-indigo-200 text-xs font-semibold">
              <Sparkles className="w-3.5 h-3.5 text-amber-400" />
              <span>رتبه شناختی: {user.rankTitle}</span>
            </div>

            <h2 className="text-2xl md:text-3xl font-black">
              خوش آمدی، {user.displayName}!
            </h2>

            <p className="text-xs md:text-sm text-slate-300 leading-relaxed max-w-2xl border-r-2 border-indigo-400 pr-3">
              «{dailyInsight.quote}» —{' '}
              <span className="text-indigo-300 font-semibold">
                {dailyInsight.source}
              </span>
            </p>

            {/* Level XP Bar */}
            <div className="pt-1 max-w-lg">
              <div className="flex items-center justify-between text-xs mb-1.5">
                <span className="font-bold text-indigo-200">
                  سطح {toPersianDigits(user.level)} • {formatNumber(user.xp)} امتیاز کل (XP)
                </span>
                <span className="text-slate-300">
                  {toPersianDigits(xpIntoLevel)} از {toPersianDigits(250)} تا سطح بعدی
                </span>
              </div>
              <div className="w-full h-2.5 rounded-full bg-white/10 overflow-hidden">
                <div
                  className="h-full rounded-full bg-gradient-to-l from-indigo-400 via-violet-400 to-cyan-400 transition-all duration-500"
                  style={{ width: `${levelProgressPct}%` }}
                />
              </div>
            </div>
          </div>

          {/* Key KPI Pills */}
          <div className="lg:col-span-5 grid grid-cols-2 gap-3">
            <div className="p-4 rounded-2xl bg-white/8 backdrop-blur-sm border border-white/10">
              <div className="flex items-center justify-between mb-1">
                <span className="text-xs text-slate-300">شاخص ذهن برتر</span>
                <Zap className="w-4 h-4 text-amber-400" />
              </div>
              <div className="text-2xl font-black text-white">
                {toPersianDigits(radar.overallIndex)}
                <span className="text-xs font-normal text-slate-400 mr-1">/ ۱۰۰</span>
              </div>
              <div className="text-[11px] text-emerald-300 mt-1">
                میانگین ۶ بُعد شناختی
              </div>
            </div>

            <div className="p-4 rounded-2xl bg-white/8 backdrop-blur-sm border border-white/10">
              <div className="flex items-center justify-between mb-1">
                <span className="text-xs text-slate-300">زنجیره تداوم</span>
                <Flame className="w-4 h-4 text-orange-400" />
              </div>
              <div className="text-2xl font-black text-white">
                {toPersianDigits(user.streakDays)}{' '}
                <span className="text-xs font-normal text-slate-300">روز پیاپی</span>
              </div>
              <div className="text-[11px] text-orange-300 mt-1">
                حفظ استمرار روزانه
              </div>
            </div>

            <div className="p-4 rounded-2xl bg-white/8 backdrop-blur-sm border border-white/10">
              <div className="flex items-center justify-between mb-1">
                <span className="text-xs text-slate-300">تمرکز امروز</span>
                <Clock className="w-4 h-4 text-cyan-400" />
              </div>
              <div className="text-2xl font-black text-white">
                {toPersianDigits(data.todayFocusMinutes)}{' '}
                <span className="text-xs font-normal text-slate-300">دقیقه</span>
              </div>
              <div className="text-[11px] text-cyan-300 mt-1">
                هدف روزانه: {toPersianDigits(user.dailyGoalMinutes)} دقیقه
              </div>
            </div>

            <div className="p-4 rounded-2xl bg-white/8 backdrop-blur-sm border border-white/10">
              <div className="flex items-center justify-between mb-1">
                <span className="text-xs text-slate-300">رکورد تندخوانی</span>
                <BookOpen className="w-4 h-4 text-emerald-400" />
              </div>
              <div className="text-2xl font-black text-white">
                {data.bestSpeedReadingWpm > 0
                  ? toPersianDigits(data.bestSpeedReadingWpm)
                  : '—'}
              </div>
              <div className="text-[11px] text-emerald-300 mt-1">
                کلمه بر دقیقه (WPM)
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Live Supervised Autonomous AI Status Card */}
      {data.agentQuickStatus && (
        <div
          className={`rounded-3xl p-5 border flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${
            data.agentQuickStatus.emergencyStopActive
              ? 'bg-rose-950/60 border-rose-500/50 text-rose-100'
              : darkMode
              ? 'bg-slate-900/90 border-indigo-500/30'
              : 'bg-indigo-50/70 border-indigo-200'
          }`}
        >
          <div className="flex items-start gap-3">
            <div
              className={`p-3 rounded-2xl shrink-0 ${
                data.agentQuickStatus.emergencyStopActive
                  ? 'bg-rose-500/20 text-rose-400'
                  : 'bg-cyan-500/15 text-cyan-400'
              }`}
            >
              {data.agentQuickStatus.emergencyStopActive ? (
                <OctagonAlert className="w-6 h-6" />
              ) : (
                <Bot className="w-6 h-6" />
              )}
            </div>
            <div>
              <div className="font-extrabold text-sm md:text-base flex items-center gap-2 flex-wrap">
                <span>
                  {data.agentQuickStatus.emergencyStopActive
                    ? '⛔ عامل هوشمند در وضعیت توقف اضطراری است'
                    : 'عامل هوشمند خودمختار با نظارت شما فعال است'}
                </span>
                <span className="text-[11px] px-2.5 py-0.5 rounded-full bg-indigo-500/20 text-indigo-300">
                  خودمختاری: {toPersianDigits(data.agentQuickStatus.autonomyRatePercent)}٪
                </span>
              </div>
              <p className="text-xs text-slate-400 mt-1">
                {toPersianDigits(data.agentQuickStatus.completedMissionsCount)} ماموریت تکمیل‌شده •{' '}
                {toPersianDigits(data.agentQuickStatus.persistentMemoriesCount)} رکورد حافظه پایدار •{' '}
                {toPersianDigits(data.agentQuickStatus.pendingApprovalsCount)} درخواست منتظر تأیید مالک
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => onNavigate('agent')}
            className="px-4 py-2.5 rounded-2xl bg-indigo-600 hover:bg-indigo-500 text-white font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer shrink-0"
          >
            <span>مدیریت عامل هوشمند</span>
            <ArrowLeft className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Main Middle Row: Daily Brain Workout + Cognitive Radar */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Daily Quests */}
        <div
          className={`lg:col-span-7 rounded-3xl p-6 border ${
            darkMode
              ? 'bg-slate-900/80 border-slate-800'
              : 'bg-white border-slate-200 shadow-sm'
          }`}
        >
          <div className="flex items-center justify-between mb-5">
            <div>
              <h3 className="text-lg font-extrabold flex items-center gap-2">
                <Target className="w-5 h-5 text-indigo-500" />
                <span>برنامه تمرین روزانه ذهن برتر</span>
              </h3>
              <p
                className={`text-xs mt-0.5 ${
                  darkMode ? 'text-slate-400' : 'text-slate-500'
                }`}
              >
                تکمیل این ۴ ماموریت روزانه تمام بخش‌های شناختی مغز شما را فعال نگه می‌دارد
              </p>
            </div>
            <div className="px-3 py-1.5 rounded-xl bg-indigo-500/15 text-indigo-400 text-xs font-bold">
              {toPersianDigits(completedQuestsCount)} از{' '}
              {toPersianDigits(data.dailyQuests.length)} تکمیل‌شده
            </div>
          </div>

          <div className="space-y-3">
            {data.dailyQuests.map((quest) => {
              const pct = Math.min(
                100,
                Math.round((quest.progress / Math.max(1, quest.target)) * 100)
              );
              return (
                <div
                  key={quest.id}
                  className={`p-4 rounded-2xl border transition-all flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${
                    quest.completed
                      ? darkMode
                        ? 'bg-emerald-950/25 border-emerald-500/30'
                        : 'bg-emerald-50/70 border-emerald-200'
                      : darkMode
                      ? 'bg-slate-950/60 border-slate-800/80 hover:border-slate-700'
                      : 'bg-slate-50 border-slate-200/80'
                  }`}
                >
                  <div className="flex items-start gap-3 flex-1">
                    {quest.completed ? (
                      <CheckCircle2 className="w-5 h-5 text-emerald-500 shrink-0 mt-0.5" />
                    ) : (
                      <Circle className="w-5 h-5 text-slate-500 shrink-0 mt-0.5" />
                    )}
                    <div className="flex-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-bold text-sm">{quest.title}</span>
                        <span className="text-[11px] px-2 py-0.5 rounded-md bg-amber-500/15 text-amber-400 font-semibold">
                          +{toPersianDigits(quest.xpReward)} XP
                        </span>
                      </div>
                      <p
                        className={`text-xs mt-1 ${
                          darkMode ? 'text-slate-400' : 'text-slate-600'
                        }`}
                      >
                        {quest.description}
                      </p>
                      <div className="mt-2.5 flex items-center gap-3">
                        <div
                          className={`flex-1 h-1.5 rounded-full overflow-hidden ${
                            darkMode ? 'bg-slate-800' : 'bg-slate-200'
                          }`}
                        >
                          <div
                            className={`h-full rounded-full transition-all ${
                              quest.completed ? 'bg-emerald-500' : 'bg-indigo-500'
                            }`}
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                        <span className="text-[11px] font-bold text-slate-400">
                          {toPersianDigits(quest.progress)} /{' '}
                          {toPersianDigits(quest.target)}
                        </span>
                      </div>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => onNavigate(quest.targetTab)}
                    className={`px-3.5 py-2 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 shrink-0 cursor-pointer transition-all ${
                      quest.completed
                        ? 'bg-emerald-500/15 text-emerald-400 hover:bg-emerald-500/25'
                        : 'bg-indigo-600 text-white hover:bg-indigo-500'
                    }`}
                  >
                    <span>{quest.completed ? 'ادامه تمرین' : 'شروع کن'}</span>
                    <ArrowLeft className="w-3.5 h-3.5" />
                  </button>
                </div>
              );
            })}
          </div>
        </div>

        {/* Cognitive 6-Axis Radar */}
        <div
          className={`lg:col-span-5 rounded-3xl p-6 border flex flex-col justify-between ${
            darkMode
              ? 'bg-slate-900/80 border-slate-800'
              : 'bg-white border-slate-200 shadow-sm'
          }`}
        >
          <div>
            <h3 className="text-lg font-extrabold flex items-center gap-2">
              <Activity className="w-5 h-5 text-indigo-500" />
              <span>نیم‌رخ ۶بُعدی توانمندی ذهن</span>
            </h3>
            <p
              className={`text-xs mt-0.5 mb-3 ${
                darkMode ? 'text-slate-400' : 'text-slate-500'
              }`}
            >
              محاسبه‌شده بر اساس رکوردهای واقعی بازی‌ها، تندخوانی، لیتنر و نظم روزانه
            </p>
          </div>

          <CognitiveRadarChart radar={radar} darkMode={darkMode} />

          <div
            className={`mt-3 p-3 rounded-2xl text-xs flex items-center justify-between ${
              darkMode ? 'bg-slate-950/70 text-slate-300' : 'bg-slate-50 text-slate-700'
            }`}
          >
            <span>کارت‌های لیتنر آماده مرور امروز:</span>
            <button
              type="button"
              onClick={() => onNavigate('study')}
              className="font-bold text-indigo-400 hover:underline cursor-pointer"
            >
              {toPersianDigits(data.dueFlashcardsCount)} کارت ← مرور
            </button>
          </div>
        </div>
      </div>

      {/* Bottom Row: 14-Day Activity Chart + Recent Game Scores & Mini Leaderboard */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* 14-Day XP & Focus Bar Chart */}
        <div
          className={`lg:col-span-7 rounded-3xl p-6 border ${
            darkMode
              ? 'bg-slate-900/80 border-slate-800'
              : 'bg-white border-slate-200 shadow-sm'
          }`}
        >
          <div className="flex items-center justify-between mb-5">
            <div>
              <h3 className="text-base font-extrabold">
                روند پیشرفت و فعالیت ۱۴ روز اخیر
              </h3>
              <p
                className={`text-xs mt-0.5 ${
                  darkMode ? 'text-slate-400' : 'text-slate-500'
                }`}
              >
                امتیاز شناختی کسب‌شده (XP) و تداوم روزانه
              </p>
            </div>
            <span className="text-xs text-indigo-400 font-semibold">
              نمودار زنده پایگاه داده
            </span>
          </div>

          <div className="h-44 flex items-end gap-2 pt-6 pb-2">
            {data.trend14Days.map((pt) => {
              const heightPct =
                pt.xpEarned > 0
                  ? Math.max(12, Math.round((pt.xpEarned / maxTrendXp) * 100))
                  : 4;
              return (
                <div
                  key={pt.date}
                  className="flex-1 flex flex-col items-center gap-1.5 group h-full justify-end"
                >
                  <div className="opacity-0 group-hover:opacity-100 transition-opacity text-[10px] font-bold text-indigo-400 whitespace-nowrap">
                    {toPersianDigits(pt.xpEarned)} XP
                  </div>
                  <div className="w-full flex items-end justify-center h-28">
                    <div
                      style={{ height: `${heightPct}%` }}
                      className={`w-full max-w-[24px] rounded-t-lg transition-all ${
                        pt.xpEarned > 0
                          ? 'bg-gradient-to-t from-indigo-600 to-cyan-400 group-hover:from-indigo-500 group-hover:to-cyan-300'
                          : darkMode
                          ? 'bg-slate-800'
                          : 'bg-slate-200'
                      }`}
                    />
                  </div>
                  <span className="text-[10px] text-slate-500 truncate max-w-full">
                    {formatPersianDate(pt.date)}
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        {/* Recent Scores & Top Rivals */}
        <div
          className={`lg:col-span-5 rounded-3xl p-6 border ${
            darkMode
              ? 'bg-slate-900/80 border-slate-800'
              : 'bg-white border-slate-200 shadow-sm'
          }`}
        >
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-base font-extrabold flex items-center gap-2">
              <Trophy className="w-5 h-5 text-amber-400" />
              <span>آخرین رکوردهای بازی شما</span>
            </h3>
            <button
              type="button"
              onClick={() => onNavigate('games')}
              className="text-xs font-bold text-indigo-400 hover:underline cursor-pointer"
            >
              باشگاه مغز ←
            </button>
          </div>

          {data.recentScores.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-400">
              هنوز نوبتی ثبت نشده است. اولین بازی خود را در باشگاه مغز آغاز کنید!
            </div>
          ) : (
            <div className="space-y-2.5">
              {data.recentScores.slice(0, 4).map((rec) => {
                const meta = GAME_META[rec.gameType];
                return (
                  <div
                    key={rec.id}
                    className={`p-3 rounded-2xl border flex items-center justify-between ${
                      darkMode
                        ? 'bg-slate-950/60 border-slate-800/80'
                        : 'bg-slate-50 border-slate-200/80'
                    }`}
                  >
                    <div>
                      <div className="font-bold text-xs">
                        {meta?.title || rec.gameType}
                      </div>
                      <div className="text-[11px] text-slate-400 mt-0.5">
                        دقت {toPersianDigits(rec.accuracy)}٪ • مرحله{' '}
                        {toPersianDigits(rec.levelReached)}
                      </div>
                    </div>
                    <div className="text-left">
                      <div className="font-black text-sm text-indigo-400">
                        {formatNumber(rec.score)}
                      </div>
                      <div className="text-[10px] text-slate-500">امتیاز</div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Mini Leaderboard CTA */}
          <div className="mt-4 pt-4 border-t border-slate-800/50 flex items-center justify-between">
            <div className="flex items-center gap-2 text-xs">
              <Award className="w-4 h-4 text-amber-400" />
              <span className={darkMode ? 'text-slate-300' : 'text-slate-700'}>
                رتبه شما در میان {toPersianDigits(data.leaderboard.length)} کاوشگر برتر
              </span>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('leaderboard')}
              className="text-xs font-bold text-amber-400 hover:underline cursor-pointer"
            >
              مشاهده جدول برترین‌ها
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
