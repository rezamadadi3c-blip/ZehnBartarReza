import React, { useEffect, useRef, useState } from 'react';
import {
  Target,
  Play,
  Pause,
  RotateCcw,
  Wind,
  CheckCircle2,
  Headphones,
  Clock,
  Sparkles,
} from 'lucide-react';
import type { FocusSessionRecord, UserProfile } from '../../shared/types';
import { formatPersianDate, formatTimer, toPersianDigits } from '../utils/format';
import {
  AmbientSoundController,
  playFeedbackTone,
  type AmbientMode,
} from '../utils/sound';
import { apiRequest } from '../api/client';

interface FocusLabViewProps {
  soundEnabled: boolean;
  onSessionLogged: (updatedUser: UserProfile) => void;
  darkMode: boolean;
}

const POMODORO_PRESETS = [
  { id: 'pomo25', label: 'پومودورو ۲۵ دقیقه', minutes: 25, type: 'pomodoro' as const },
  { id: 'deep50', label: 'کار عمیق ۵۰ دقیقه', minutes: 50, type: 'deep_work' as const },
  { id: 'quick15', label: 'استارت سریع ۱۵ دقیقه', minutes: 15, type: 'pomodoro' as const },
  { id: 'sprint5', label: 'اسپرینت متمرکز ۵ دقیقه', minutes: 5, type: 'pomodoro' as const },
];

interface BreathingPattern {
  id: string;
  title: string;
  subtitle: string;
  phases: Array<{ label: string; seconds: number; scale: number }>;
}

const BREATHING_PATTERNS: BreathingPattern[] = [
  {
    id: '478',
    title: 'تنفس ۴-۷-۸ (آرامش عمیق)',
    subtitle: 'کاهش سریع استرس و ضربان قلب پیش از مطالعه یا خواب',
    phases: [
      { label: 'دم عمیق از بینی', seconds: 4, scale: 1.32 },
      { label: 'نگه‌داشتن آرام نفس', seconds: 7, scale: 1.32 },
      { label: 'بازدم طولانی از دهان', seconds: 8, scale: 0.85 },
    ],
  },
  {
    id: 'box',
    title: 'تنفس مربعی ۴-۴-۴-۴',
    subtitle: 'تثبیت تمرکز و آمادگی ذهنی قبل از آزمون یا کار پیچیده',
    phases: [
      { label: 'دم منظم', seconds: 4, scale: 1.3 },
      { label: 'مکث با ریه پر', seconds: 4, scale: 1.3 },
      { label: 'بازدم یکنواخت', seconds: 4, scale: 0.85 },
      { label: 'مکث آرام', seconds: 4, scale: 0.85 },
    ],
  },
  {
    id: 'energy',
    title: 'تنفس انرژی‌بخش ۶-۲',
    subtitle: 'اکسیژن‌رسانی سریع و رفع خواب‌آلودگی ذهنی',
    phases: [
      { label: 'دم عمیق و پرانرژی', seconds: 6, scale: 1.35 },
      { label: 'بازدم سریع و رهاسازی', seconds: 2, scale: 0.85 },
    ],
  },
];

export const FocusLabView: React.FC<FocusLabViewProps> = ({
  soundEnabled,
  onSessionLogged,
  darkMode,
}) => {
  // Pomodoro state
  const [selectedPreset, setSelectedPreset] = useState(POMODORO_PRESETS[0]);
  const [topic, setTopic] = useState('مطالعه عمیق و حل مسأله');
  const [secondsLeft, setSecondsLeft] = useState(25 * 60);
  const [running, setRunning] = useState(false);
  const [ambientMode, setAmbientMode] = useState<AmbientMode>('off');
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [sessions, setSessions] = useState<FocusSessionRecord[]>([]);

  // Breathing state
  const [breathPattern, setBreathPattern] = useState<BreathingPattern>(
    BREATHING_PATTERNS[0]
  );
  const [breathActive, setBreathActive] = useState(false);
  const [phaseIdx, setPhaseIdx] = useState(0);
  const [phaseSecLeft, setPhaseSecLeft] = useState(BREATHING_PATTERNS[0].phases[0].seconds);
  const [completedCycles, setCompletedCycles] = useState(0);

  const ambientRef = useRef<AmbientSoundController | null>(null);

  const loadSessions = async () => {
    try {
      const data = await apiRequest<{ sessions: FocusSessionRecord[] }>(
        '/api/focus/sessions'
      );
      setSessions(data.sessions);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    loadSessions();
    ambientRef.current = new AmbientSoundController();
    return () => {
      ambientRef.current?.stop();
    };
  }, []);

  useEffect(() => {
    if (running && ambientMode !== 'off') {
      ambientRef.current?.start(ambientMode);
    } else {
      ambientRef.current?.stop();
    }
  }, [running, ambientMode]);

  const logSessionToServer = async (
    sessionType: FocusSessionRecord['sessionType'],
    sessionTopic: string,
    durationMinutes: number
  ) => {
    try {
      const res = await apiRequest<{
        id: number;
        xpEarned: number;
        user: UserProfile;
      }>('/api/focus/sessions', {
        method: 'POST',
        body: JSON.stringify({
          sessionType,
          topic: sessionTopic,
          durationMinutes: Math.max(1, durationMinutes),
        }),
      });
      onSessionLogged(res.user);
      setToastMsg(
        `جلسه «${sessionTopic}» با موفقیت ثبت شد (+${toPersianDigits(
          res.xpEarned
        )} XP)`
      );
      setTimeout(() => setToastMsg(null), 4500);
      loadSessions();
    } catch {
      // ignore
    }
  };

  // Pomodoro tick
  useEffect(() => {
    if (!running) return;
    if (secondsLeft <= 0) {
      setRunning(false);
      ambientRef.current?.stop();
      playFeedbackTone('complete', soundEnabled);
      logSessionToServer(
        selectedPreset.type,
        topic || selectedPreset.label,
        selectedPreset.minutes
      );
      setSecondsLeft(selectedPreset.minutes * 60);
      return;
    }

    const id = setTimeout(() => {
      setSecondsLeft((s) => s - 1);
    }, 1000);
    return () => clearTimeout(id);
  }, [running, secondsLeft]);

  // Breathing tick
  useEffect(() => {
    if (!breathActive) return;
    const id = setTimeout(() => {
      if (phaseSecLeft > 1) {
        setPhaseSecLeft((s) => s - 1);
      } else {
        const nextIdx = (phaseIdx + 1) % breathPattern.phases.length;
        if (nextIdx === 0) {
          setCompletedCycles((c) => c + 1);
          playFeedbackTone('tick', soundEnabled);
        }
        setPhaseIdx(nextIdx);
        setPhaseSecLeft(breathPattern.phases[nextIdx].seconds);
      }
    }, 1000);
    return () => clearTimeout(id);
  }, [breathActive, phaseSecLeft, phaseIdx, breathPattern, soundEnabled]);

  const totalPresetSeconds = selectedPreset.minutes * 60;
  const elapsedSeconds = totalPresetSeconds - secondsLeft;
  const progressRatio = Math.min(
    1,
    Math.max(0, elapsedSeconds / Math.max(1, totalPresetSeconds))
  );
  const circleRadius = 96;
  const circumference = 2 * Math.PI * circleRadius;
  const strokeDashoffset = circumference * (1 - progressRatio);

  const handleEarlyComplete = () => {
    const minsFocused = Math.max(1, Math.round(elapsedSeconds / 60));
    setRunning(false);
    ambientRef.current?.stop();
    playFeedbackTone('complete', soundEnabled);
    logSessionToServer(
      selectedPreset.type,
      topic || selectedPreset.label,
      minsFocused
    );
    setSecondsLeft(selectedPreset.minutes * 60);
  };

  const currentBreathPhase = breathPattern.phases[phaseIdx] || breathPattern.phases[0];

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-black flex items-center gap-2.5">
          <Target className="w-7 h-7 text-emerald-500" />
          <span>آزمایشگاه تمرکز عمیق و ذهن‌آگاهی</span>
        </h2>
        <p
          className={`text-xs md:text-sm mt-1 ${
            darkMode ? 'text-slate-400' : 'text-slate-600'
          }`}
        >
          تایمر کار عمیق پومودورو همراه با تولیدکننده امواج صوتی تمرکز و استودیوی تنفس علمی
        </p>
      </div>

      {toastMsg && (
        <div className="p-4 rounded-2xl bg-emerald-500/15 border border-emerald-500/35 text-emerald-400 text-xs font-bold flex items-center gap-2">
          <Sparkles className="w-4 h-4 shrink-0" />
          <span>{toastMsg}</span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Pomodoro & Deep Work Card */}
        <div
          className={`lg:col-span-7 rounded-3xl p-6 md:p-7 border ${
            darkMode
              ? 'bg-slate-900/85 border-slate-800'
              : 'bg-white border-slate-200 shadow-sm'
          }`}
        >
          <div className="flex flex-wrap gap-2 mb-6">
            {POMODORO_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                onClick={() => {
                  setRunning(false);
                  setSelectedPreset(preset);
                  setSecondsLeft(preset.minutes * 60);
                }}
                className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                  selectedPreset.id === preset.id
                    ? 'bg-emerald-600 text-white shadow'
                    : darkMode
                    ? 'bg-slate-950 text-slate-400 hover:text-slate-200 border border-slate-800'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                {toPersianDigits(preset.label)}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-12 gap-6 items-center">
            {/* Circular SVG Timer */}
            <div className="md:col-span-6 flex flex-col items-center">
              <div className="relative w-56 h-56 flex items-center justify-center">
                <svg className="w-full h-full -rotate-90" viewBox="0 0 220 220">
                  <circle
                    cx="110"
                    cy="110"
                    r={circleRadius}
                    fill="none"
                    stroke={darkMode ? '#1e293b' : '#e2e8f0'}
                    strokeWidth="10"
                  />
                  <circle
                    cx="110"
                    cy="110"
                    r={circleRadius}
                    fill="none"
                    stroke="#10b981"
                    strokeWidth="10"
                    strokeLinecap="round"
                    strokeDasharray={circumference}
                    strokeDashoffset={strokeDashoffset}
                    className="transition-all duration-500"
                  />
                </svg>
                <div className="absolute inset-0 flex flex-col items-center justify-center">
                  <span className="text-4xl font-black tracking-wider">
                    {formatTimer(secondsLeft)}
                  </span>
                  <span className="text-xs text-emerald-400 font-semibold mt-1">
                    {running ? 'در حال تمرکز عمیق...' : 'آماده شروع'}
                  </span>
                </div>
              </div>
            </div>

            {/* Topic, Soundscape & Controls */}
            <div className="md:col-span-6 space-y-4">
              <div>
                <label className="block text-xs font-bold mb-1.5">
                  هدف و موضوع این جلسه تمرکز
                </label>
                <input
                  type="text"
                  value={topic}
                  onChange={(e) => setTopic(e.target.value)}
                  placeholder="مثلاً: مطالعه فصل ۳ یا کدنویسی پروژه"
                  className={`w-full px-3.5 py-2.5 rounded-xl border text-xs outline-none focus:ring-2 focus:ring-emerald-500 ${
                    darkMode
                      ? 'bg-slate-950 border-slate-800 text-slate-100'
                      : 'bg-slate-50 border-slate-300 text-slate-900'
                  }`}
                />
              </div>

              <div>
                <label className="block text-xs font-bold mb-1.5 flex items-center gap-1.5">
                  <Headphones className="w-3.5 h-3.5 text-indigo-400" />
                  <span>صدای پس‌زمینه تقویت تمرکز (تولید زنده صوتی)</span>
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {[
                    { id: 'off' as const, label: 'سکوت' },
                    { id: 'brown_noise' as const, label: 'نویز قهوه‌ای' },
                    { id: 'alpha_waves' as const, label: 'امواج آلفا' },
                  ].map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setAmbientMode(m.id)}
                      className={`py-2 px-2 rounded-xl text-[11px] font-bold border cursor-pointer transition-all ${
                        ambientMode === m.id
                          ? 'bg-indigo-600/20 border-indigo-500 text-indigo-300'
                          : darkMode
                          ? 'bg-slate-950 border-slate-800 text-slate-400'
                          : 'bg-slate-50 border-slate-200 text-slate-600'
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex items-center gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setRunning((r) => !r)}
                  className="flex-1 py-3 rounded-2xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-sm flex items-center justify-center gap-2 cursor-pointer shadow-lg shadow-emerald-600/20"
                >
                  {running ? (
                    <>
                      <Pause className="w-4 h-4" />
                      <span>توقف موقت</span>
                    </>
                  ) : (
                    <>
                      <Play className="w-4 h-4 fill-current" />
                      <span>شروع تمرکز</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setRunning(false);
                    setSecondsLeft(selectedPreset.minutes * 60);
                  }}
                  className={`p-3 rounded-2xl border cursor-pointer ${
                    darkMode
                      ? 'bg-slate-950 border-slate-800 text-slate-300 hover:text-white'
                      : 'bg-slate-100 border-slate-200 text-slate-700'
                  }`}
                  title="بازنشانی زمان"
                >
                  <RotateCcw className="w-4 h-4" />
                </button>
              </div>

              {elapsedSeconds >= 15 && (
                <button
                  type="button"
                  onClick={handleEarlyComplete}
                  className="w-full py-2.5 rounded-xl bg-indigo-500/15 hover:bg-indigo-500/25 border border-indigo-500/30 text-indigo-400 text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>پایان و ثبت زمان سپری‌شده در کارنامه</span>
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Guided Breathing Studio */}
        <div
          className={`lg:col-span-5 rounded-3xl p-6 border flex flex-col justify-between ${
            darkMode
              ? 'bg-slate-900/85 border-slate-800'
              : 'bg-white border-slate-200 shadow-sm'
          }`}
        >
          <div>
            <h3 className="text-lg font-extrabold flex items-center gap-2">
              <Wind className="w-5 h-5 text-cyan-400" />
              <span>استودیوی تنفس آگاهانه</span>
            </h3>
            <p
              className={`text-xs mt-0.5 mb-4 ${
                darkMode ? 'text-slate-400' : 'text-slate-500'
              }`}
            >
              تنظیم سیستم عصبی خودمختار و کاهش تنش ذهنی
            </p>

            <div className="space-y-2 mb-4">
              {BREATHING_PATTERNS.map((bp) => (
                <button
                  key={bp.id}
                  type="button"
                  onClick={() => {
                    setBreathActive(false);
                    setBreathPattern(bp);
                    setPhaseIdx(0);
                    setPhaseSecLeft(bp.phases[0].seconds);
                    setCompletedCycles(0);
                  }}
                  className={`w-full text-right p-3 rounded-2xl border text-xs transition-all cursor-pointer ${
                    breathPattern.id === bp.id
                      ? 'bg-cyan-500/15 border-cyan-500/40 text-cyan-300'
                      : darkMode
                      ? 'bg-slate-950/60 border-slate-800 text-slate-300'
                      : 'bg-slate-50 border-slate-200 text-slate-700'
                  }`}
                >
                  <div className="font-bold">{bp.title}</div>
                  <div className="text-[11px] opacity-75 mt-0.5">{bp.subtitle}</div>
                </button>
              ))}
            </div>
          </div>

          {/* Animated Breathing Sphere */}
          <div className="py-6 flex flex-col items-center justify-center">
            <div className="relative w-40 h-40 flex items-center justify-center">
              <div
                style={{
                  transform: `scale(${breathActive ? currentBreathPhase.scale : 1})`,
                  transitionDuration: `${currentBreathPhase.seconds}s`,
                }}
                className="w-28 h-28 rounded-full bg-gradient-to-br from-cyan-500/35 via-indigo-500/35 to-emerald-500/35 border-2 border-cyan-400/60 transition-transform ease-in-out flex flex-col items-center justify-center text-center p-2 shadow-lg shadow-cyan-500/20"
              >
                <span className="text-xs font-bold text-cyan-200">
                  {breathActive ? currentBreathPhase.label : 'آماده تنفس'}
                </span>
                {breathActive && (
                  <span className="text-xl font-black text-white mt-0.5">
                    {toPersianDigits(phaseSecLeft)}
                  </span>
                )}
              </div>
            </div>

            <div className="text-xs text-slate-400 mt-2">
              چرخه‌های کامل‌شده: {toPersianDigits(completedCycles)}
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setBreathActive((a) => !a)}
              className="flex-1 py-3 rounded-2xl bg-cyan-600 hover:bg-cyan-500 text-white font-bold text-xs cursor-pointer"
            >
              {breathActive ? 'توقف تمرین تنفس' : 'شروع هدایت تنفس'}
            </button>
            {completedCycles >= 1 && (
              <button
                type="button"
                onClick={() => {
                  setBreathActive(false);
                  logSessionToServer(
                    'breathing',
                    breathPattern.title,
                    Math.max(3, completedCycles * 2)
                  );
                  setCompletedCycles(0);
                }}
                className="px-3.5 py-3 rounded-2xl bg-emerald-600/20 border border-emerald-500/40 text-emerald-400 text-xs font-bold cursor-pointer"
              >
                ثبت تمرین
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Recent Focus History */}
      <div
        className={`rounded-3xl p-6 border ${
          darkMode
            ? 'bg-slate-900/80 border-slate-800'
            : 'bg-white border-slate-200 shadow-sm'
        }`}
      >
        <h3 className="text-base font-extrabold flex items-center gap-2 mb-4">
          <Clock className="w-5 h-5 text-indigo-400" />
          <span>سابقه جلسات تمرکز، تنفس و تندخوانی</span>
        </h3>

        {sessions.length === 0 ? (
          <p className="text-xs text-slate-400 py-4">
            هنوز جلسه‌ای ثبت نشده است. اولین پومودورو یا تمرین تنفس خود را آغاز کنید!
          </p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {sessions.slice(0, 9).map((s) => (
              <div
                key={s.id}
                className={`p-3.5 rounded-2xl border flex items-center justify-between ${
                  darkMode
                    ? 'bg-slate-950/60 border-slate-800/80'
                    : 'bg-slate-50 border-slate-200/80'
                }`}
              >
                <div className="min-w-0 pl-2">
                  <div className="font-bold text-xs truncate">{s.topic}</div>
                  <div className="text-[11px] text-slate-400 mt-0.5">
                    {formatPersianDate(s.createdAt)} •{' '}
                    {s.sessionType === 'speed_reading'
                      ? `تندخوانی (${toPersianDigits(s.wpm || 0)} WPM)`
                      : s.sessionType === 'breathing'
                      ? 'تنفس آگاهانه'
                      : 'کار عمیق'}
                  </div>
                </div>
                <span className="px-2.5 py-1 rounded-xl bg-emerald-500/15 text-emerald-400 text-xs font-bold shrink-0">
                  {toPersianDigits(s.durationMinutes)} دقیقه
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
