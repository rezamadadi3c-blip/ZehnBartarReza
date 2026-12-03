import React, { useEffect, useState } from 'react';
import {
  Flame,
  Plus,
  Trash2,
  Check,
  NotebookPen,
  Sparkles,
  Calendar,
  Search,
} from 'lucide-react';
import type { HabitItem, JournalEntry, UserProfile } from '../../shared/types';
import { apiRequest } from '../api/client';
import {
  formatPersianDate,
  formatPersianWeekday,
  toPersianDigits,
} from '../utils/format';
import { playFeedbackTone } from '../utils/sound';

interface PersonalGrowthViewProps {
  soundEnabled: boolean;
  onUserUpdated: (user: UserProfile) => void;
  darkMode: boolean;
}

const HABIT_COLORS = ['#6366f1', '#10b981', '#f59e0b', '#ec4899', '#06b6d4'];

const MOOD_OPTIONS = [
  { value: 5, emoji: '🤩', label: 'عالی و پرانرژی' },
  { value: 4, emoji: '😊', label: 'خوب و متمرکز' },
  { value: 3, emoji: '😌', label: 'متعادل و آرام' },
  { value: 2, emoji: '😕', label: 'کمی خسته' },
  { value: 1, emoji: '😣', label: 'نیازمند استراحت' },
];

export const PersonalGrowthView: React.FC<PersonalGrowthViewProps> = ({
  soundEnabled,
  onUserUpdated,
  darkMode,
}) => {
  const [habits, setHabits] = useState<HabitItem[]>([]);
  const [entries, setEntries] = useState<JournalEntry[]>([]);

  // New Habit state
  const [newHabitTitle, setNewHabitTitle] = useState('');
  const [newHabitCategory, setNewHabitCategory] = useState('توسعه فردی');
  const [newHabitColor, setNewHabitColor] = useState('#6366f1');

  // New Journal state
  const [jTitle, setJTitle] = useState('');
  const [jContent, setJContent] = useState('');
  const [jGratitude, setJGratitude] = useState('');
  const [jGoal, setJGoal] = useState('');
  const [jMood, setJMood] = useState(5);
  const [searchQuery, setSearchQuery] = useState('');

  const loadData = async () => {
    try {
      const [hRes, jRes] = await Promise.all([
        apiRequest<{ habits: HabitItem[] }>('/api/habits'),
        apiRequest<{ entries: JournalEntry[] }>('/api/journal'),
      ]);
      setHabits(hRes.habits);
      setEntries(jRes.entries);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const handleToggleHabit = async (habitId: number, dateStr?: string) => {
    try {
      const res = await apiRequest<{
        completed: boolean;
        user: UserProfile;
      }>(`/api/habits/${habitId}/toggle`, {
        method: 'POST',
        body: JSON.stringify(dateStr ? { date: dateStr } : {}),
      });
      if (res.completed) {
        playFeedbackTone('correct', soundEnabled);
      }
      onUserUpdated(res.user);
      loadData();
    } catch {
      // ignore
    }
  };

  const handleAddHabit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newHabitTitle.trim()) return;
    try {
      await apiRequest('/api/habits', {
        method: 'POST',
        body: JSON.stringify({
          title: newHabitTitle,
          category: newHabitCategory,
          color: newHabitColor,
        }),
      });
      setNewHabitTitle('');
      playFeedbackTone('correct', soundEnabled);
      loadData();
    } catch {
      // ignore
    }
  };

  const handleDeleteHabit = async (habitId: number) => {
    try {
      await apiRequest(`/api/habits/${habitId}`, { method: 'DELETE' });
      setHabits((prev) => prev.filter((h) => h.id !== habitId));
    } catch {
      // ignore
    }
  };

  const handleAddJournal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!jTitle.trim() || !jContent.trim()) return;
    try {
      const res = await apiRequest<{ user: UserProfile }>('/api/journal', {
        method: 'POST',
        body: JSON.stringify({
          title: jTitle,
          content: jContent,
          gratitude: jGratitude,
          tomorrowGoal: jGoal,
          mood: jMood,
        }),
      });
      onUserUpdated(res.user);
      playFeedbackTone('levelup', soundEnabled);
      setJTitle('');
      setJContent('');
      setJGratitude('');
      setJGoal('');
      loadData();
    } catch {
      // ignore
    }
  };

  const handleDeleteJournal = async (id: number) => {
    try {
      await apiRequest(`/api/journal/${id}`, { method: 'DELETE' });
      setEntries((prev) => prev.filter((item) => item.id !== id));
    } catch {
      // ignore
    }
  };

  const filteredEntries = entries.filter(
    (e) =>
      !searchQuery.trim() ||
      e.title.includes(searchQuery) ||
      e.content.includes(searchQuery) ||
      e.gratitude.includes(searchQuery)
  );

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-black flex items-center gap-2.5">
          <Sparkles className="w-7 h-7 text-rose-500" />
          <span>مهندسی عادت‌ها و ژورنال ذهن‌آگاهی</span>
        </h2>
        <p
          className={`text-xs md:text-sm mt-1 ${
            darkMode ? 'text-slate-400' : 'text-slate-600'
          }`}
        >
          ساخت انضباط فردی پایدار با ردیاب هفتگی عادت‌ها، ثبت شکرگزاری و هدف‌گذاری روزانه
        </p>
      </div>

      {/* HABIT TRACKER SECTION */}
      <div
        className={`rounded-3xl p-6 border space-y-5 ${
          darkMode
            ? 'bg-slate-900/85 border-slate-800'
            : 'bg-white border-slate-200 shadow-sm'
        }`}
      >
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <h3 className="text-lg font-extrabold flex items-center gap-2">
              <Calendar className="w-5 h-5 text-indigo-400" />
              <span>ردیاب عادت‌های کلیدی (۷ روز اخیر)</span>
            </h3>
            <p className="text-xs text-slate-400 mt-0.5">
              روی هر دایره کلیک کنید تا وضعیت انجام عادت در آن روز ثبت یا ویرایش شود
            </p>
          </div>

          <form
            onSubmit={handleAddHabit}
            className="flex flex-wrap items-center gap-2"
          >
            <input
              type="text"
              value={newHabitTitle}
              onChange={(e) => setNewHabitTitle(e.target.value)}
              placeholder="عنوان عادت جدید..."
              className={`px-3.5 py-2 rounded-xl border text-xs outline-none w-48 sm:w-56 ${
                darkMode
                  ? 'bg-slate-950 border-slate-800 text-white'
                  : 'bg-slate-50 border-slate-300 text-slate-900'
              }`}
            />
            <select
              value={newHabitCategory}
              onChange={(e) => setNewHabitCategory(e.target.value)}
              className={`px-2.5 py-2 rounded-xl border text-xs outline-none ${
                darkMode
                  ? 'bg-slate-950 border-slate-800 text-slate-200'
                  : 'bg-slate-50 border-slate-300 text-slate-800'
              }`}
            >
              <option value="تقویت ذهن">تقویت ذهن</option>
              <option value="تمرکز">تمرکز</option>
              <option value="یادگیری">یادگیری</option>
              <option value="سلامت">سلامت</option>
              <option value="آرامش">آرامش</option>
            </select>

            <div className="flex items-center gap-1">
              {HABIT_COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setNewHabitColor(c)}
                  style={{ backgroundColor: c }}
                  className={`w-5 h-5 rounded-full cursor-pointer ${
                    newHabitColor === c ? 'ring-2 ring-white scale-110' : 'opacity-65'
                  }`}
                />
              ))}
            </div>

            <button
              type="submit"
              className="px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold flex items-center gap-1 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>افزودن</span>
            </button>
          </form>
        </div>

        <div className="space-y-3">
          {habits.map((h) => (
            <div
              key={h.id}
              className={`p-4 rounded-2xl border flex flex-col lg:flex-row lg:items-center justify-between gap-4 ${
                darkMode
                  ? 'bg-slate-950/65 border-slate-800/80'
                  : 'bg-slate-50 border-slate-200/80'
              }`}
            >
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => handleToggleHabit(h.id)}
                  style={{
                    backgroundColor: h.completedToday ? h.color : 'transparent',
                    borderColor: h.color,
                  }}
                  className="w-8 h-8 rounded-xl border-2 flex items-center justify-center transition-transform hover:scale-105 cursor-pointer shrink-0"
                  title="ثبت انجام امروز"
                >
                  {h.completedToday && <Check className="w-4 h-4 text-white" />}
                </button>

                <div>
                  <div className="font-bold text-sm flex items-center gap-2">
                    <span
                      className={
                        h.completedToday ? 'line-through opacity-75' : ''
                      }
                    >
                      {h.title}
                    </span>
                    <span className="text-[10px] px-2 py-0.5 rounded-full bg-slate-800 text-slate-300">
                      {h.category}
                    </span>
                  </div>
                  <div className="text-[11px] text-orange-400 font-semibold flex items-center gap-1 mt-0.5">
                    <Flame className="w-3.5 h-3.5" />
                    <span>زنجیره تداوم: {toPersianDigits(h.streak)} روز</span>
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-between lg:justify-end gap-3">
                <div className="flex items-center gap-1.5">
                  {h.last7Days.map((day) => (
                    <button
                      key={day.date}
                      type="button"
                      onClick={() => handleToggleHabit(h.id, day.date)}
                      className="flex flex-col items-center gap-1 group cursor-pointer"
                      title={formatPersianDate(day.date)}
                    >
                      <span className="text-[10px] text-slate-500">
                        {formatPersianWeekday(day.date)}
                      </span>
                      <span
                        style={{
                          backgroundColor: day.completed ? h.color : undefined,
                        }}
                        className={`w-7 h-7 rounded-lg flex items-center justify-center text-[10px] font-bold transition-all ${
                          day.completed
                            ? 'text-white shadow-sm'
                            : darkMode
                            ? 'bg-slate-900 border border-slate-800 text-slate-500 group-hover:border-slate-600'
                            : 'bg-white border border-slate-200 text-slate-400'
                        }`}
                      >
                        {day.completed ? '✓' : '·'}
                      </span>
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={() => handleDeleteHabit(h.id)}
                  className="p-1.5 rounded-lg text-slate-500 hover:text-rose-400 cursor-pointer"
                  title="حذف عادت"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* MINDSET JOURNAL SECTION */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* New Journal Entry Form */}
        <form
          onSubmit={handleAddJournal}
          className={`lg:col-span-5 rounded-3xl p-6 border space-y-4 self-start ${
            darkMode
              ? 'bg-slate-900/85 border-slate-800'
              : 'bg-white border-slate-200 shadow-sm'
          }`}
        >
          <h3 className="text-base font-extrabold flex items-center gap-2">
            <NotebookPen className="w-5 h-5 text-rose-400" />
            <span>ثبت بازتاب روزانه و هدف فردا</span>
          </h3>

          <div>
            <label className="block text-xs font-bold mb-1.5">
              سطح انرژی و حال ذهنی امروز
            </label>
            <div className="grid grid-cols-5 gap-1.5">
              {MOOD_OPTIONS.map((m) => (
                <button
                  key={m.value}
                  type="button"
                  onClick={() => setJMood(m.value)}
                  className={`p-2 rounded-xl border text-center cursor-pointer transition-all ${
                    jMood === m.value
                      ? 'bg-rose-500/20 border-rose-500 scale-105'
                      : darkMode
                      ? 'bg-slate-950 border-slate-800 opacity-70 hover:opacity-100'
                      : 'bg-slate-50 border-slate-200 opacity-75 hover:opacity-100'
                  }`}
                  title={m.label}
                >
                  <div className="text-lg">{m.emoji}</div>
                  <div className="text-[9px] text-slate-400 truncate mt-0.5">
                    {m.label.split(' ')[0]}
                  </div>
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold mb-1">عنوان یادداشت</label>
            <input
              type="text"
              required
              value={jTitle}
              onChange={(e) => setJTitle(e.target.value)}
              placeholder="مثلاً: دستاوردهای تمرکز امروز"
              className={`w-full px-3.5 py-2.5 rounded-xl border text-xs outline-none ${
                darkMode
                  ? 'bg-slate-950 border-slate-800 text-white'
                  : 'bg-slate-50 border-slate-300 text-slate-900'
              }`}
            />
          </div>

          <div>
            <label className="block text-xs font-bold mb-1">
              بازتاب ذهنی و آموخته‌های امروز
            </label>
            <textarea
              rows={3}
              required
              value={jContent}
              onChange={(e) => setJContent(e.target.value)}
              placeholder="امروز چه چیزی آموختم و چه عاملی تمرکزم را تقویت کرد؟"
              className={`w-full px-3.5 py-2.5 rounded-xl border text-xs outline-none ${
                darkMode
                  ? 'bg-slate-950 border-slate-800 text-white'
                  : 'bg-slate-50 border-slate-300 text-slate-900'
              }`}
            />
          </div>

          <div>
            <label className="block text-xs font-bold mb-1">
              شکرگزاری امروز (تقویت مدارهای مثبت مغز)
            </label>
            <input
              type="text"
              value={jGratitude}
              onChange={(e) => setJGratitude(e.target.value)}
              placeholder="امروز بابت چه چیزی عمیقاً سپاسگزارم؟"
              className={`w-full px-3.5 py-2.5 rounded-xl border text-xs outline-none ${
                darkMode
                  ? 'bg-slate-950 border-slate-800 text-white'
                  : 'bg-slate-50 border-slate-300 text-slate-900'
              }`}
            />
          </div>

          <div>
            <label className="block text-xs font-bold mb-1">
              مهم‌ترین هدف فردا (اولویت شماره ۱)
            </label>
            <input
              type="text"
              value={jGoal}
              onChange={(e) => setJGoal(e.target.value)}
              placeholder="مهم‌ترین کاری که فردا به سرانجام می‌رسانم..."
              className={`w-full px-3.5 py-2.5 rounded-xl border text-xs outline-none ${
                darkMode
                  ? 'bg-slate-950 border-slate-800 text-white'
                  : 'bg-slate-50 border-slate-300 text-slate-900'
              }`}
            />
          </div>

          <button
            type="submit"
            className="w-full py-3 rounded-2xl bg-gradient-to-l from-rose-600 to-indigo-600 hover:opacity-95 text-white font-bold text-xs cursor-pointer"
          >
            ذخیره در ژورنال ذهن برتر (+۲۰ XP)
          </button>
        </form>

        {/* Journal Archive */}
        <div
          className={`lg:col-span-7 rounded-3xl p-6 border space-y-4 ${
            darkMode
              ? 'bg-slate-900/85 border-slate-800'
              : 'bg-white border-slate-200 shadow-sm'
          }`}
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <h3 className="text-base font-extrabold">
              دفترچه خاطرات شناختی و اهداف ({toPersianDigits(filteredEntries.length)})
            </h3>
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="جستجو در یادداشت‌ها..."
                className={`pr-8 pl-3 py-1.5 rounded-xl border text-xs outline-none ${
                  darkMode
                    ? 'bg-slate-950 border-slate-800 text-slate-200'
                    : 'bg-slate-50 border-slate-300 text-slate-800'
                }`}
              />
            </div>
          </div>

          {filteredEntries.length === 0 ? (
            <div className="py-12 text-center text-xs text-slate-400">
              هنوز یادداشتی مطابق جستجو ثبت نشده است.
            </div>
          ) : (
            <div className="space-y-3">
              {filteredEntries.map((item) => {
                const moodObj =
                  MOOD_OPTIONS.find((m) => m.value === item.mood) ||
                  MOOD_OPTIONS[1];
                return (
                  <div
                    key={item.id}
                    className={`p-4 rounded-2xl border space-y-2.5 ${
                      darkMode
                        ? 'bg-slate-950/70 border-slate-800'
                        : 'bg-slate-50 border-slate-200'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="text-lg">{moodObj.emoji}</span>
                        <div>
                          <h4 className="font-extrabold text-sm">{item.title}</h4>
                          <span className="text-[11px] text-slate-400">
                            {formatPersianDate(item.createdAt)} • {moodObj.label}
                          </span>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleDeleteJournal(item.id)}
                        className="p-1 text-slate-500 hover:text-rose-400 cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>

                    <p
                      className={`text-xs leading-relaxed ${
                        darkMode ? 'text-slate-300' : 'text-slate-700'
                      }`}
                    >
                      {item.content}
                    </p>

                    {(item.gratitude || item.tomorrowGoal) && (
                      <div className="pt-2 border-t border-slate-800/50 grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px]">
                        {item.gratitude && (
                          <div className="text-emerald-400">
                            🌱 <b>شکرگزاری:</b> {item.gratitude}
                          </div>
                        )}
                        {item.tomorrowGoal && (
                          <div className="text-indigo-400">
                            🎯 <b>هدف فردا:</b> {item.tomorrowGoal}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
