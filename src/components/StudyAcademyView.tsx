import React, { useEffect, useState } from 'react';
import {
  BookOpen,
  Layers,
  Zap,
  Plus,
  Trash2,
  RotateCw,
  Check,
  X,
  Play,
  Pause,
  RotateCcw,
  Lightbulb,
  Sparkles,
} from 'lucide-react';
import type { Flashcard, UserProfile } from '../../shared/types';
import { apiRequest } from '../api/client';
import { toPersianDigits } from '../utils/format';
import { playFeedbackTone } from '../utils/sound';

interface StudyAcademyViewProps {
  soundEnabled: boolean;
  onUserUpdated: (user: UserProfile) => void;
  darkMode: boolean;
}

interface ReadingArticle {
  id: string;
  title: string;
  category: string;
  text: string;
  question: string;
  options: string[];
  correctIndex: number;
}

const SPEED_READING_ARTICLES: ReadingArticle[] = [
  {
    id: 'neuro',
    title: 'راز نوروپلاستیسیته و بازآفرینی مغز',
    category: 'علوم اعصاب',
    text: 'تا چند دهه پیش دانشمندان تصور می‌کردند ساختار مغز انسان پس از دوران کودکی ثابت می‌ماند و تغییر نمی‌کند. اما پژوهش‌های نوین علوم اعصاب ثابت کرده‌اند که مغز در تمام طول عمر دارای خاصیت نوروپلاستیسیته یا انعطاف‌پذیری عصبی است. هر زمان که مهارت تازه‌ای می‌آموزید، زبان جدیدی تمرین می‌کنید یا مسأله دشواری را با تمرکز عمیق حل می‌کنید، رشته‌های عصبی ارتباطات سیناپسی جدیدی می‌سازند و غلاف میلین اطراف مسیرهای پرکاربرد ضخیم‌تر می‌شود. این فرآیند سرعت انتقال پیام‌های الکتریکی را چندین برابر افزایش می‌دهد. رمز اصلی فعال‌سازی نوروپلاستیسیته در بزرگسالی دو عامل کلیدی است: توجه آگاهانه بدون حواس‌پرتی در هنگام تمرین و استراحت کافی برای تثبیت شبکه‌های عصبی تازه شکل‌گرفته.',
    question: 'کدام دو عامل کلیدی باعث فعال‌سازی بهینه نوروپلاستیسیته در بزرگسالی می‌شوند؟',
    options: [
      'مطالعه سطحی طولانی و چندوظیفگی همزمان',
      'توجه آگاهانه هنگام تمرین و استراحت کافی برای تثبیت سیناپس‌ها',
      'صرفاً استعداد ژنتیکی در دوران کودکی',
      'حفظ کردن طوطی‌وار مطالب بدون مرور',
    ],
    correctIndex: 1,
  },
  {
    id: 'deepwork',
    title: 'معجزه کار عمیق در دنیای پرهیاهو',
    category: 'بهره‌وری شناختی',
    text: 'در دنیای دیجیتال امروز، توجه انسان به کمیاب‌ترین و ارزشمندترین سرمایه تبدیل شده است. هر بار که هنگام مطالعه یا کار فکری نگاهی کوتاه به اعلان‌های تلفن همراه می‌اندازید، پدیده‌ای به نام پسماند توجه در مغز رخ می‌دهد. یعنی بخشی از ظرفیت حافظه کاری شما تا پانزده الی بیست دقیقه همچنان درگیر موضوع قبلی باقی می‌ماند و توان پردازش تحلیلی شما به شدت افت می‌کند. کار عمیق به معنای اختصاص بازه‌های زمانی مشخص و کاملاً ایزوله از هرگونه محرک بیرونی برای تمرکز روی یک هدف واحد است. تمرین روزانه حتی دو جلسه سی دقیقه‌ای کار عمیق می‌تواند خروجی فکری یک هفته کاری پراکنده را در چند ساعت محقق سازد.',
    question: 'پدیده «پسماند توجه» (Attention Residue) چه اثری بر عملکرد ذهن دارد؟',
    options: [
      'باعث افزایش سرعت تایپ می‌شود',
      'حافظه بلندمدت را بلافاصله پاک می‌کند',
      'بخشی از ظرفیت حافظه کاری را پس از تعویض کار درگیر نگه داشته و تمرکز را کاهش می‌دهد',
      'فقط هنگام خواب شبانه اتفاق می‌افتد',
    ],
    correctIndex: 2,
  },
  {
    id: 'memory_sleep',
    title: 'نقش خواب و بازیابی فعال در حافظه پایدار',
    category: 'مهندسی یادگیری',
    text: 'بسیاری از افراد تصور می‌کنند بازخوانی چندباره یک متن بهترین روش یادگیری است، در حالی که آزمایش‌های روان‌شناسی شناختی نشان می‌دهد تلاش فعال برای به یاد آوردن مطالب بدون نگاه کردن به جزوه، اثرگذاری سه برابری در ماندگاری اطلاعات دارد. این روش که بازیابی فعال نامیده می‌شود در ترکیب با جعبه لیتنر از فراموشی جلوگیری می‌کند. علاوه بر آن، در طول خواب عمیق شبانه، بخش هیپوکامپ مغز اطلاعات آموخته‌شده در طول روز را با سرعت بالا بازپخش کرده و آن‌ها را به قشر نئوکورتکس برای ذخیره‌سازی دائمی منتقل می‌کند.',
    question: 'در طول خواب عمیق شبانه کدام بخش مغز اطلاعات روز را به قشر نئوکورتکس منتقل می‌کند؟',
    options: ['مخچه', 'هیپوکامپ', 'عصب بینایی', 'ساقه مغز'],
    correctIndex: 1,
  },
];

const BOX_LABELS = [
  { box: 1, title: 'خانه ۱', desc: 'مرور روزانه' },
  { box: 2, title: 'خانه ۲', desc: 'هر ۲ روز' },
  { box: 3, title: 'خانه ۳', desc: 'هر ۴ روز' },
  { box: 4, title: 'خانه ۴', desc: 'هر ۸ روز' },
  { box: 5, title: 'خانه ۵', desc: 'تثبیت ۱۶ روزه' },
];

export const StudyAcademyView: React.FC<StudyAcademyViewProps> = ({
  soundEnabled,
  onUserUpdated,
  darkMode,
}) => {
  const [subTab, setSubTab] = useState<'leitner' | 'speed_reading'>('leitner');

  // Leitner state
  const [cards, setCards] = useState<Flashcard[]>([]);
  const [practiceAll, setPracticeAll] = useState(false);
  const [flipped, setFlipped] = useState(false);
  const [showHint, setShowHint] = useState(false);
  const [showAddForm, setShowAddForm] = useState(false);
  const [newFront, setNewFront] = useState('');
  const [newBack, setNewBack] = useState('');
  const [newCategory, setNewCategory] = useState('یادگیری');
  const [newHint, setNewHint] = useState('');
  const [filterBox, setFilterBox] = useState<number | null>(null);

  // Speed Reading RSVP state
  const [selectedArticleId, setSelectedArticleId] = useState<string>('neuro');
  const [customText, setCustomText] = useState('');
  const [wpm, setWpm] = useState(320);
  const [chunkSize, setChunkSize] = useState(1);
  const [rsvpRunning, setRsvpRunning] = useState(false);
  const [wordIndex, setWordIndex] = useState(0);
  const [quizStage, setQuizStage] = useState(false);
  const [quizFeedback, setQuizFeedback] = useState<string | null>(null);

  const loadCards = async () => {
    try {
      const res = await apiRequest<{ cards: Flashcard[] }>('/api/flashcards');
      setCards(res.cards);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    loadCards();
  }, []);

  const dueCards = cards.filter((c) => c.isDue);
  const reviewQueue = practiceAll ? cards : dueCards;
  const activeCard = reviewQueue[0] || null;

  const handleReviewCard = async (remembered: boolean) => {
    if (!activeCard) return;
    playFeedbackTone(remembered ? 'correct' : 'wrong', soundEnabled);
    try {
      const res = await apiRequest<{
        box: number;
        nextReviewDate: string;
        xpEarned: number;
        user: UserProfile;
      }>(`/api/flashcards/${activeCard.id}/review`, {
        method: 'POST',
        body: JSON.stringify({ remembered }),
      });
      onUserUpdated(res.user);
      setFlipped(false);
      setShowHint(false);
      if (practiceAll) {
        // Rotate card to end of practice list
        setCards((prev) => {
          const rest = prev.filter((c) => c.id !== activeCard.id);
          const updated: Flashcard = {
            ...activeCard,
            box: res.box,
            nextReviewDate: res.nextReviewDate,
            isDue: !remembered,
            reviewCount: activeCard.reviewCount + 1,
          };
          return [...rest, updated];
        });
      } else {
        await loadCards();
      }
    } catch {
      // ignore
    }
  };

  const handleCreateCard = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newFront.trim() || !newBack.trim()) return;
    try {
      await apiRequest('/api/flashcards', {
        method: 'POST',
        body: JSON.stringify({
          front: newFront,
          back: newBack,
          category: newCategory,
          hint: newHint,
        }),
      });
      setNewFront('');
      setNewBack('');
      setNewHint('');
      setShowAddForm(false);
      playFeedbackTone('correct', soundEnabled);
      loadCards();
    } catch {
      // ignore
    }
  };

  const handleDeleteCard = async (id: number) => {
    try {
      await apiRequest(`/api/flashcards/${id}`, { method: 'DELETE' });
      setCards((prev) => prev.filter((c) => c.id !== id));
    } catch {
      // ignore
    }
  };

  // Speed Reading words computation
  const currentArticle =
    SPEED_READING_ARTICLES.find((a) => a.id === selectedArticleId) || null;
  const activeSourceText =
    selectedArticleId === 'custom'
      ? customText.trim() ||
        'لطفاً متن دلخواه خود را در کادر پایین وارد کنید تا موتور تندخوانی کلمات را با سرعت انتخابی شما نمایش دهد.'
      : currentArticle?.text || '';

  const words = activeSourceText.split(/\s+/).filter(Boolean);

  useEffect(() => {
    if (!rsvpRunning) return;
    if (wordIndex >= words.length) {
      setRsvpRunning(false);
      playFeedbackTone('complete', soundEnabled);
      if (selectedArticleId !== 'custom' && currentArticle) {
        setQuizStage(true);
      } else {
        // Save custom speed reading session directly
        apiRequest<{ user: UserProfile }>('/api/focus/sessions', {
          method: 'POST',
          body: JSON.stringify({
            sessionType: 'speed_reading',
            topic: 'تمرین تندخوانی متن آزاد',
            durationMinutes: Math.max(2, Math.round(words.length / Math.max(100, wpm))),
            wpm,
            comprehension: 100,
          }),
        })
          .then((r) => {
            onUserUpdated(r.user);
            setQuizFeedback(
              `تبریک! مطالعه با سرعت ${toPersianDigits(wpm)} کلمه بر دقیقه در پروفایل شما ثبت شد.`
            );
          })
          .catch(() => {});
      }
      return;
    }

    const intervalMs = Math.max(
      55,
      Math.round((60000 / wpm) * chunkSize)
    );
    const id = setTimeout(() => {
      setWordIndex((idx) => idx + chunkSize);
    }, intervalMs);

    return () => clearTimeout(id);
  }, [rsvpRunning, wordIndex, words.length, wpm, chunkSize]);

  const currentChunk = words.slice(wordIndex, wordIndex + chunkSize).join(' ');

  const renderHighlightedChunk = (text: string) => {
    if (!text) return 'آماده شروع';
    const mid = Math.floor((text.length - 1) / 2);
    return (
      <span>
        <span>{text.slice(0, mid)}</span>
        <span className="text-amber-400 underline decoration-amber-400/50 underline-offset-8">
          {text[mid]}
        </span>
        <span>{text.slice(mid + 1)}</span>
      </span>
    );
  };

  const handleAnswerQuiz = async (chosenIdx: number) => {
    if (!currentArticle) return;
    const isCorrect = chosenIdx === currentArticle.correctIndex;
    playFeedbackTone(isCorrect ? 'levelup' : 'wrong', soundEnabled);
    const compScore = isCorrect ? 100 : 50;

    try {
      const res = await apiRequest<{ xpEarned: number; user: UserProfile }>(
        '/api/focus/sessions',
        {
          method: 'POST',
          body: JSON.stringify({
            sessionType: 'speed_reading',
            topic: `تندخوانی: ${currentArticle.title}`,
            durationMinutes: 5,
            wpm,
            comprehension: compScore,
          }),
        }
      );
      onUserUpdated(res.user);
      setQuizStage(false);
      setQuizFeedback(
        isCorrect
          ? `پاسخ صحیح! رکورد ${toPersianDigits(wpm)} کلمه بر دقیقه با درک مطلب کامل ثبت شد (+${toPersianDigits(
              res.xpEarned
            )} XP).`
          : `پاسخ نادرست بود، اما تمرین سرعت ${toPersianDigits(wpm)} کلمه بر دقیقه ثبت شد. پیشنهاد می‌شود سرعت را کمی کاهش دهید.`
      );
    } catch {
      setQuizStage(false);
    }
  };

  const filteredLibraryCards =
    filterBox === null ? cards : cards.filter((c) => c.box === filterBox);

  return (
    <div className="space-y-6">
      {/* Header & Sub-navigation */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-black flex items-center gap-2.5">
            <BookOpen className="w-7 h-7 text-amber-500" />
            <span>آکادمی یادگیری و تندخوانی هوشمند</span>
          </h2>
          <p
            className={`text-xs md:text-sm mt-1 ${
              darkMode ? 'text-slate-400' : 'text-slate-600'
            }`}
          >
            سیستم مرور فاصله‌دار ۵ مرحله‌ای لیتنر + مربی تندخوانی RSVP با سنجش درک مطلب
          </p>
        </div>

        <div
          className={`inline-grid grid-cols-2 p-1 rounded-2xl border ${
            darkMode
              ? 'bg-slate-900 border-slate-800'
              : 'bg-slate-100 border-slate-200'
          }`}
        >
          <button
            type="button"
            onClick={() => setSubTab('leitner')}
            className={`px-4 py-2.5 rounded-xl text-xs font-bold flex items-center justify-center gap-2 cursor-pointer transition-all ${
              subTab === 'leitner'
                ? 'bg-indigo-600 text-white shadow'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Layers className="w-4 h-4" />
            <span>جعبه لیتنر هوشمند ({toPersianDigits(dueCards.length)})</span>
          </button>
          <button
            type="button"
            onClick={() => setSubTab('speed_reading')}
            className={`px-4 py-2.5 rounded-xl text-xs font-bold flex items-center justify-center gap-2 cursor-pointer transition-all ${
              subTab === 'speed_reading'
                ? 'bg-amber-500 text-slate-950 shadow'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Zap className="w-4 h-4" />
            <span>مربی تندخوانی RSVP</span>
          </button>
        </div>
      </div>

      {/* ========================================== */}
      {/* SUBTAB 1: LEITNER 5-BOX SYSTEM             */}
      {/* ========================================== */}
      {subTab === 'leitner' && (
        <div className="space-y-6">
          {/* 5 Leitner Boxes Visual Shelf */}
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
            {BOX_LABELS.map((b) => {
              const count = cards.filter((c) => c.box === b.box).length;
              const activeFilter = filterBox === b.box;
              return (
                <button
                  key={b.box}
                  type="button"
                  onClick={() => setFilterBox(activeFilter ? null : b.box)}
                  className={`p-4 rounded-2xl border text-right transition-all cursor-pointer ${
                    activeFilter
                      ? 'bg-indigo-600/20 border-indigo-500'
                      : darkMode
                      ? 'bg-slate-900/80 border-slate-800 hover:border-slate-700'
                      : 'bg-white border-slate-200 shadow-sm'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-extrabold text-indigo-400">
                      {b.title}
                    </span>
                    <span className="text-lg font-black">
                      {toPersianDigits(count)}
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-400 mt-1">{b.desc}</div>
                </button>
              );
            })}
          </div>

          {/* Interactive 3D Flashcard Deck */}
          <div
            className={`rounded-3xl p-6 md:p-8 border ${
              darkMode
                ? 'bg-slate-900/85 border-slate-800'
                : 'bg-white border-slate-200 shadow-sm'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
              <div>
                <h3 className="text-lg font-extrabold">
                  میز مرور فعال کارت‌ها{' '}
                  <span className="text-xs font-normal text-indigo-400 mr-1">
                    ({toPersianDigits(dueCards.length)} کارت سررسید امروز)
                  </span>
                </h3>
              </div>

              <button
                type="button"
                onClick={() => setShowAddForm((s) => !s)}
                className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>افزودن فلش‌کارت جدید</span>
              </button>
            </div>

            {showAddForm && (
              <form
                onSubmit={handleCreateCard}
                className={`mb-6 p-5 rounded-2xl border space-y-4 ${
                  darkMode
                    ? 'bg-slate-950 border-slate-800'
                    : 'bg-slate-50 border-slate-200'
                }`}
              >
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-bold mb-1">
                      روی کارت (پرسش یا واژه)
                    </label>
                    <input
                      type="text"
                      required
                      value={newFront}
                      onChange={(e) => setNewFront(e.target.value)}
                      placeholder="مثلاً: قانون پارتو ۸۰/۲۰ چیست؟"
                      className={`w-full px-3.5 py-2.5 rounded-xl border text-xs outline-none ${
                        darkMode
                          ? 'bg-slate-900 border-slate-700 text-white'
                          : 'bg-white border-slate-300 text-slate-900'
                      }`}
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold mb-1">
                      دسته‌بندی موضوعی
                    </label>
                    <input
                      type="text"
                      value={newCategory}
                      onChange={(e) => setNewCategory(e.target.value)}
                      placeholder="مثلاً: زبان تخصصی / علوم اعصاب"
                      className={`w-full px-3.5 py-2.5 rounded-xl border text-xs outline-none ${
                        darkMode
                          ? 'bg-slate-900 border-slate-700 text-white'
                          : 'bg-white border-slate-300 text-slate-900'
                      }`}
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold mb-1">
                    پشت کارت (پاسخ تشریحی و دقیق)
                  </label>
                  <textarea
                    rows={2}
                    required
                    value={newBack}
                    onChange={(e) => setNewBack(e.target.value)}
                    placeholder="پاسخ کامل را بنویسید..."
                    className={`w-full px-3.5 py-2.5 rounded-xl border text-xs outline-none ${
                      darkMode
                        ? 'bg-slate-900 border-slate-700 text-white'
                        : 'bg-white border-slate-300 text-slate-900'
                    }`}
                  />
                </div>

                <div className="flex flex-col sm:flex-row gap-3 items-end">
                  <div className="flex-1 w-full">
                    <label className="block text-xs font-bold mb-1">
                      راهنمای کوتاه (اختیاری)
                    </label>
                    <input
                      type="text"
                      value={newHint}
                      onChange={(e) => setNewHint(e.target.value)}
                      placeholder="کلیدواژه یادآوری..."
                      className={`w-full px-3.5 py-2.5 rounded-xl border text-xs outline-none ${
                        darkMode
                          ? 'bg-slate-900 border-slate-700 text-white'
                          : 'bg-white border-slate-300 text-slate-900'
                      }`}
                    />
                  </div>
                  <button
                    type="submit"
                    className="px-6 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold cursor-pointer shrink-0"
                  >
                    ذخیره در خانه ۱ لیتنر
                  </button>
                </div>
              </form>
            )}

            {activeCard ? (
              <div className="max-w-xl mx-auto space-y-5">
                <div
                  onClick={() => setFlipped((f) => !f)}
                  className={`min-h-[220px] p-7 rounded-3xl border-2 flex flex-col justify-between cursor-pointer transition-all select-none ${
                    flipped
                      ? 'bg-gradient-to-br from-indigo-950 to-slate-900 border-indigo-500/60 text-white'
                      : darkMode
                      ? 'bg-slate-950 border-slate-800 hover:border-indigo-500/40'
                      : 'bg-slate-50 border-slate-200 hover:border-indigo-400'
                  }`}
                >
                  <div className="flex items-center justify-between text-xs">
                    <span className="px-2.5 py-1 rounded-full bg-indigo-500/15 text-indigo-400 font-bold">
                      {activeCard.category} • خانه {toPersianDigits(activeCard.box)}
                    </span>
                    <span className="text-slate-400 flex items-center gap-1">
                      <RotateCw className="w-3.5 h-3.5" />
                      <span>{flipped ? 'پشت کارت (پاسخ)' : 'برای مشاهده پاسخ کلیک کنید'}</span>
                    </span>
                  </div>

                  <div className="my-6 text-center">
                    <p className="text-lg md:text-xl font-extrabold leading-relaxed">
                      {flipped ? activeCard.back : activeCard.front}
                    </p>

                    {!flipped && showHint && activeCard.hint && (
                      <p className="mt-3 text-xs text-amber-400 font-medium">
                        💡 راهنما: {activeCard.hint}
                      </p>
                    )}
                  </div>

                  <div className="flex items-center justify-between text-[11px] text-slate-400">
                    <span>
                      تعداد مرور قبلی: {toPersianDigits(activeCard.reviewCount)} بار
                    </span>
                    {!flipped && activeCard.hint && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setShowHint((h) => !h);
                        }}
                        className="inline-flex items-center gap-1 text-amber-400 hover:underline cursor-pointer"
                      >
                        <Lightbulb className="w-3.5 h-3.5" />
                        <span>نمایش راهنما</span>
                      </button>
                    )}
                  </div>
                </div>

                {!flipped ? (
                  <button
                    type="button"
                    onClick={() => setFlipped(true)}
                    className="w-full py-3.5 rounded-2xl bg-indigo-600 hover:bg-indigo-500 text-white font-bold text-sm cursor-pointer"
                  >
                    نمایش پاسخ کارت
                  </button>
                ) : (
                  <div className="grid grid-cols-2 gap-3">
                    <button
                      type="button"
                      onClick={() => handleReviewCard(true)}
                      className="py-3.5 px-4 rounded-2xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs md:text-sm flex items-center justify-center gap-2 cursor-pointer"
                    >
                      <Check className="w-4 h-4" />
                      <span>بلد بودم (ارتقا به خانه بعد)</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleReviewCard(false)}
                      className="py-3.5 px-4 rounded-2xl bg-rose-600/90 hover:bg-rose-500 text-white font-bold text-xs md:text-sm flex items-center justify-center gap-2 cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                      <span>نیاز به مرور مجدد (خانه ۱)</span>
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <div className="text-center py-10 space-y-4">
                <div className="text-emerald-400 font-extrabold text-base">
                  🎉 فوق‌العاده! تمام کارت‌های سررسید امروز مرور شدند.
                </div>
                {cards.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setPracticeAll(true)}
                    className="px-5 py-2.5 rounded-xl bg-indigo-500/20 border border-indigo-500/40 text-indigo-300 text-xs font-bold cursor-pointer"
                  >
                    مرور آزاد تمام {toPersianDigits(cards.length)} کارت موجود
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Card Library */}
          <div
            className={`rounded-3xl p-6 border ${
              darkMode
                ? 'bg-slate-900/80 border-slate-800'
                : 'bg-white border-slate-200 shadow-sm'
            }`}
          >
            <div className="flex items-center justify-between mb-4">
              <h4 className="font-extrabold text-sm">
                بانک کارت‌های شما ({toPersianDigits(filteredLibraryCards.length)} کارت)
              </h4>
              {filterBox !== null && (
                <button
                  type="button"
                  onClick={() => setFilterBox(null)}
                  className="text-xs text-indigo-400 hover:underline cursor-pointer"
                >
                  نمایش همه خانه‌ها
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {filteredLibraryCards.map((c) => (
                <div
                  key={c.id}
                  className={`p-4 rounded-2xl border flex items-start justify-between gap-3 ${
                    darkMode
                      ? 'bg-slate-950/60 border-slate-800/80'
                      : 'bg-slate-50 border-slate-200/80'
                  }`}
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-indigo-500/15 text-indigo-400">
                        خانه {toPersianDigits(c.box)}
                      </span>
                      <span className="text-[11px] text-slate-400">{c.category}</span>
                    </div>
                    <div className="font-bold text-xs">{c.front}</div>
                    <div className="text-[11px] text-slate-400 line-clamp-2">
                      {c.back}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleDeleteCard(c.id)}
                    className="p-1.5 rounded-lg text-slate-500 hover:text-rose-400 cursor-pointer shrink-0"
                    title="حذف کارت"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* ========================================== */}
      {/* SUBTAB 2: RSVP SPEED READING COACH         */}
      {/* ========================================== */}
      {subTab === 'speed_reading' && (
        <div className="space-y-6">
          {quizFeedback && (
            <div className="p-4 rounded-2xl bg-amber-500/15 border border-amber-500/35 text-amber-300 text-xs font-bold flex items-center gap-2">
              <Sparkles className="w-4 h-4 shrink-0" />
              <span>{quizFeedback}</span>
            </div>
          )}

          {/* Article Picker */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {SPEED_READING_ARTICLES.map((art) => (
              <button
                key={art.id}
                type="button"
                onClick={() => {
                  setRsvpRunning(false);
                  setSelectedArticleId(art.id);
                  setWordIndex(0);
                  setQuizStage(false);
                  setQuizFeedback(null);
                }}
                className={`p-4 rounded-2xl border text-right transition-all cursor-pointer ${
                  selectedArticleId === art.id
                    ? 'bg-amber-500/15 border-amber-500 text-amber-300'
                    : darkMode
                    ? 'bg-slate-900/80 border-slate-800 text-slate-300'
                    : 'bg-white border-slate-200 text-slate-700'
                }`}
              >
                <div className="text-[11px] text-amber-400 font-bold">
                  {art.category}
                </div>
                <div className="font-extrabold text-xs mt-1">{art.title}</div>
              </button>
            ))}

            <button
              type="button"
              onClick={() => {
                setRsvpRunning(false);
                setSelectedArticleId('custom');
                setWordIndex(0);
                setQuizStage(false);
                setQuizFeedback(null);
              }}
              className={`p-4 rounded-2xl border text-right transition-all cursor-pointer ${
                selectedArticleId === 'custom'
                  ? 'bg-indigo-500/15 border-indigo-500 text-indigo-300'
                  : darkMode
                  ? 'bg-slate-900/80 border-slate-800 text-slate-300'
                  : 'bg-white border-slate-200 text-slate-700'
              }`}
            >
              <div className="text-[11px] text-indigo-400 font-bold">متن آزاد</div>
              <div className="font-extrabold text-xs mt-1">
                ورود متن دلخواه توسط شما
              </div>
            </button>
          </div>

          {selectedArticleId === 'custom' && (
            <textarea
              rows={3}
              value={customText}
              onChange={(e) => {
                setCustomText(e.target.value);
                setWordIndex(0);
              }}
              placeholder="متن مقاله، کتاب یا جزوه خود را اینجا جای‌گذاری کنید تا با سرعت دلخواه نمایش داده شود..."
              className={`w-full p-4 rounded-2xl border text-xs outline-none ${
                darkMode
                  ? 'bg-slate-900 border-slate-800 text-slate-100'
                  : 'bg-white border-slate-300 text-slate-900'
              }`}
            />
          )}

          {/* RSVP Focal Reader Screen */}
          <div
            className={`rounded-3xl p-6 md:p-8 border space-y-6 ${
              darkMode
                ? 'bg-slate-900/90 border-slate-800'
                : 'bg-white border-slate-200 shadow-sm'
            }`}
          >
            {/* WPM & Chunk Controls */}
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-4 flex-1 min-w-[240px]">
                <label className="text-xs font-bold whitespace-nowrap">
                  سرعت: <span className="text-amber-400 text-sm">{toPersianDigits(wpm)}</span> کلمه/دقیقه
                </label>
                <input
                  type="range"
                  min={150}
                  max={900}
                  step={25}
                  value={wpm}
                  onChange={(e) => setWpm(Number(e.target.value))}
                  className="flex-1 accent-amber-500 cursor-pointer"
                />
              </div>

              <div className="flex items-center gap-2">
                <span className="text-xs text-slate-400">حوزه دید:</span>
                {[1, 2, 3].map((ch) => (
                  <button
                    key={ch}
                    type="button"
                    onClick={() => setChunkSize(ch)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold cursor-pointer ${
                      chunkSize === ch
                        ? 'bg-amber-500 text-slate-950'
                        : 'bg-slate-800 text-slate-300'
                    }`}
                  >
                    {toPersianDigits(ch)} کلمه‌ای
                  </button>
                ))}
              </div>
            </div>

            {quizStage && currentArticle ? (
              <div className="max-w-xl mx-auto py-6 space-y-4">
                <div className="text-xs font-bold text-amber-400">
                  آزمون سنجش درک مطلب (برای ثبت رکورد نهایی WPM)
                </div>
                <h4 className="text-base font-extrabold">{currentArticle.question}</h4>
                <div className="space-y-2.5">
                  {currentArticle.options.map((opt, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => handleAnswerQuiz(idx)}
                      className={`w-full text-right p-3.5 rounded-2xl border text-xs font-semibold transition-all cursor-pointer ${
                        darkMode
                          ? 'bg-slate-950 border-slate-800 hover:border-amber-500 text-slate-200'
                          : 'bg-slate-50 border-slate-200 hover:border-amber-500 text-slate-800'
                      }`}
                    >
                      {toPersianDigits(idx + 1)}. {opt}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <>
                <div className="relative py-14 px-6 rounded-3xl bg-slate-950 border border-slate-800 text-center overflow-hidden">
                  {/* Top & bottom focal alignment markers */}
                  <div className="absolute top-3 left-1/2 -translate-x-1/2 w-0.5 h-3 bg-amber-500/50" />
                  <div className="absolute bottom-3 left-1/2 -translate-x-1/2 w-0.5 h-3 bg-amber-500/50" />

                  <div className="text-3xl md:text-5xl font-black text-white tracking-normal min-h-[56px] flex items-center justify-center">
                    {renderHighlightedChunk(currentChunk)}
                  </div>
                </div>

                {/* Progress & Playback */}
                <div className="space-y-4">
                  <div className="w-full h-2 rounded-full bg-slate-800 overflow-hidden">
                    <div
                      className="h-full bg-amber-500 transition-all duration-150"
                      style={{
                        width: `${Math.min(
                          100,
                          Math.round((wordIndex / Math.max(1, words.length)) * 100)
                        )}%`,
                      }}
                    />
                  </div>

                  <div className="flex items-center justify-between">
                    <span className="text-xs text-slate-400">
                      کلمه {toPersianDigits(Math.min(words.length, wordIndex))} از{' '}
                      {toPersianDigits(words.length)}
                    </span>

                    <div className="flex items-center gap-2.5">
                      <button
                        type="button"
                        onClick={() => {
                          if (wordIndex >= words.length) {
                            setWordIndex(0);
                          }
                          setQuizFeedback(null);
                          setRsvpRunning((r) => !r);
                        }}
                        className="px-6 py-2.5 rounded-2xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-extrabold text-xs flex items-center gap-2 cursor-pointer"
                      >
                        {rsvpRunning ? (
                          <>
                            <Pause className="w-4 h-4" />
                            <span>توقف</span>
                          </>
                        ) : (
                          <>
                            <Play className="w-4 h-4 fill-current" />
                            <span>شروع تندخوانی</span>
                          </>
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setRsvpRunning(false);
                          setWordIndex(0);
                        }}
                        className="p-2.5 rounded-xl bg-slate-800 text-slate-300 hover:text-white cursor-pointer"
                        title="از ابتدای متن"
                      >
                        <RotateCcw className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
