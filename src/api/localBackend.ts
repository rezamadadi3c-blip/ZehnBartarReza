import type {
  AgentMemoryCategory,
  AgentSystemState,
  AiConversation,
  AiPersonaMode,
  AiStudioState,
  CognitiveRadar,
  CryptoPortfolioState,
  CryptoSymbol,
  DailyQuest,
  DailyTrendPoint,
  DashboardData,
  DiagnosticCheckType,
  DynamicCapabilityModule,
  Flashcard,
  FocusSessionRecord,
  FullSystemBackupBundle,
  GameScoreRecord,
  GameStatsSummary,
  GameType,
  HabitItem,
  JournalEntry,
  LeaderboardEntry,
  UserProfile,
  WebSearchCitation,
  WebSearchMode,
  WebSearchResponse,
} from '../../shared/types';
import {
  type AgentHostAdapter,
  assertNotEmergencyStopped,
  autoFixDiagnosticIssue,
  buildAgentProgressReport,
  buildAgentQuickStatus,
  createDefaultAgentState,
  decideApproval,
  deleteAgentMemory,
  injectAndVerifyFaultSelfTest,
  normalizeAgentState,
  planAndExecuteGoal,
  releaseEmergencyStop,
  runAutomationTask,
  runLiveSystemDiagnostics,
  synthesizeAndTestFeature,
  togglePinAgentMemory,
  triggerEmergencyStop,
  updateAgentPolicy,
  upsertAgentMemory,
} from '../../shared/agentEngine';
import {
  buildGoogleAppDeepLinks,
  buildLocalRagCitations,
  createDefaultAiStudioState,
  ensureTorApprovalRequest,
  evaluateSearchSafety,
  isTorSessionApprovedByOwner,
  normalizeAndHealAiStudioState,
  processRezaAiChatTurn,
} from '../../shared/aiStudioEngine';
import { analyzeAttachmentPayload } from '../../shared/documentAnalyzer';
import {
  applyApprovedModuleInstall,
  createStarterDynamicModules,
  executeDynamicModule,
  requestModuleInstallApproval,
} from '../../shared/moduleRegistry';
import {
  calculatePositionRisk,
  closePaperTradePosition,
  computeTechnicalIndicators,
  createDefaultCryptoPortfolio,
  fetchLiveCryptoMarketData,
  generateDeterministicCandles,
  getFundamentalAndOnChainAnalysis,
  openPaperTradePosition,
  requestGatedLiveTabdealOrder,
  runStrategyBacktest,
} from '../../shared/cryptoEngine';

const STORAGE_KEY = 'zehnbartar_android_db_v1';

const VALID_GAMES: GameType[] = [
  'memory_matrix',
  'color_stroop',
  'speed_math',
  'n_back',
  'schulte_table',
  'sequence_recall',
];

const LEITNER_INTERVAL_DAYS: Record<number, number> = {
  1: 1,
  2: 2,
  3: 4,
  4: 8,
  5: 16,
};

interface StoredUser {
  id: number;
  username: string;
  password: string;
  displayName: string;
  avatarColor: string;
  dailyGoalMinutes: number;
  xp: number;
  createdAt: string;
}

interface StoredScore extends GameScoreRecord {
  activityDate: string;
}

interface StoredFocus extends FocusSessionRecord {
  activityDate: string;
}

interface StoredHabit {
  id: number;
  userId: number;
  title: string;
  category: string;
  icon: string;
  color: string;
  createdAt: string;
}

interface StoredHabitLog {
  habitId: number;
  userId: number;
  completedDate: string;
}

interface StoredDailyActivity {
  userId: number;
  activityDate: string;
  xpEarned: number;
  focusMinutes: number;
  gamesPlayed: number;
  cardsReviewed: number;
}

interface LocalDbSchema {
  nextId: number;
  users: StoredUser[];
  scores: StoredScore[];
  flashcards: Omit<Flashcard, 'isDue'>[];
  focusSessions: StoredFocus[];
  habits: StoredHabit[];
  habitLogs: StoredHabitLog[];
  journals: JournalEntry[];
  dailyActivity: StoredDailyActivity[];
  agentStates?: Record<string, AgentSystemState>;
  aiStudioStates?: Record<string, AiStudioState>;
  dynamicModules?: Record<string, DynamicCapabilityModule[]>;
  cryptoPortfolios?: Record<string, CryptoPortfolioState>;
  storageIndexes?: string[];
  securityKeys?: Record<string, { version: number; fingerprint: string; rotatedAt: string }>;
}

function getTodayStr(offsetDays = 0): string {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + offsetDays);
  return d.toISOString().slice(0, 10);
}

function computeLevel(xp: number): number {
  return Math.max(1, Math.floor(xp / 250) + 1);
}

function computeRankTitle(level: number): string {
  if (level >= 15) return 'ذهن برتر افسانه‌ای';
  if (level >= 11) return 'نخبه شناختی';
  if (level >= 8) return 'استاد فراشناخت';
  if (level >= 6) return 'معمار حافظه';
  if (level >= 4) return 'کاوشگر تمرکز';
  if (level >= 2) return 'پژوهشگر ذهن';
  return 'جوینده تمرکز';
}

const STARTER_FLASHCARDS = [
  {
    front: 'نوروپلاستیسیته (Neuroplasticity) چیست؟',
    back: 'توانایی شگفت‌انگیز مغز برای بازسازمان‌دهی مسیرهای عصبی و ایجاد سیناپس‌های جدید در اثر یادگیری و تمرین مستمر.',
    category: 'علوم اعصاب',
    hint: 'انعطاف‌پذیری عصبی مغز در طول زندگی',
  },
  {
    front: 'سیستم جعبه لیتنر بر چه اصلی از حافظه استوار است؟',
    back: 'تکرار با فاصله زمانی افزایشی (Spaced Repetition) و بازیابی فعال (Active Recall) برای انتقال اطلاعات از حافظه کوتاه‌مدت به بلندمدت.',
    category: 'تکنیک یادگیری',
    hint: 'مرور هوشمند قبل از منحنی فراموشی ابینگهاوس',
  },
  {
    front: 'اثر استروپ (Stroop Effect) کدام بخش مغز را به چالش می‌کشد؟',
    back: 'قشر پیش‌پیشانی (Prefrontal Cortex) و سیستم مهار شناختی که باید واکنش خودکار خواندن کلمه را مهار و رنگ واقعی را تشخیص دهد.',
    category: 'روان‌شناسی شناختی',
    hint: 'تداخل رنگ فونت با معنای کلمه',
  },
  {
    front: 'حالت کار عمیق (Deep Work) به تعریف کال نیوپورت چیست؟',
    back: 'فعالیت‌های حرفه‌ای انجام‌شده در حالت تمرکز کامل و بدون حواس‌پرتی که توانایی‌های شناختی شما را به حداکثر ظرفیت می‌رساند.',
    category: 'تمرکز و بهره‌وری',
    hint: 'تمرکز بی‌وقفه روی یک مسأله ارزشمند',
  },
  {
    front: 'حافظه کاری (Working Memory) چه تفاوتی با حافظه کوتاه‌مدت دارد؟',
    back: 'حافظه کاری علاوه بر نگهداری موقت اطلاعات، امکان پردازش، دستکاری و ترکیب همزمان داده‌ها را برای حل مسأله فراهم می‌کند.',
    category: 'علوم اعصاب',
    hint: 'میز کار فعال ذهن هنگام محاسبه یا استدلال',
  },
  {
    front: 'در تندخوانی، حذف «درون‌خوانی» (Subvocalization) چه فایده‌ای دارد؟',
    back: 'سرعت خواندن را از محدودیت سرعت گفتار (حدود ۲۰۰ کلمه در دقیقه) فراتر برده و به درک مستقیم تصویری-مفهومی مغز می‌رساند.',
    category: 'تندخوانی',
    hint: 'تلفظ نکردن ذهنی تک‌تک کلمات',
  },
  {
    front: 'تکنیک تنفس ۴-۷-۸ چگونه استرس را کاهش می‌دهد؟',
    back: 'با طولانی کردن بازدم نسبت به دم، عصب واگ و سیستم عصبی پاراسمپاتیک را فعال کرده و ضربان قلب و کورتیزول را کاهش می‌دهد.',
    category: 'ذهن‌آگاهی',
    hint: '۴ ثانیه دم، ۷ ثانیه مکث، ۸ ثانیه بازدم آرام',
  },
  {
    front: 'قانون ۲ دقیقه در شکل‌گیری عادت‌های پایدار (جیمز کلیر) چیست؟',
    back: 'هر عادت جدید را طوری کوچک کنید که شروع آن کمتر از ۲ دقیقه زمان ببرد؛ مهم‌ترین قدم، غلبه بر اصطکاک شروع است.',
    category: 'توسعه فردی',
    hint: 'عادت‌های اتمی و ساده‌سازی نقطه شروع',
  },
];

const STARTER_HABITS = [
  {
    title: '۱۵ دقیقه بازی و تمرین شناختی مغز',
    category: 'تقویت ذهن',
    icon: 'brain',
    color: '#6366f1',
  },
  {
    title: '۲ جلسه تمرکز عمیق (پومودورو بدون موبایل)',
    category: 'تمرکز',
    icon: 'target',
    color: '#10b981',
  },
  {
    title: 'مطالعه ۲۰ صفحه کتاب مفید یا تندخوانی',
    category: 'یادگیری',
    icon: 'book',
    color: '#f59e0b',
  },
  {
    title: '۵ دقیقه تنفس آگاهانه و آرام‌سازی ذهن',
    category: 'آرامش',
    icon: 'wind',
    color: '#06b6d4',
  },
];

function recordActivity(
  db: LocalDbSchema,
  userId: number,
  deltas: {
    xp?: number;
    focusMinutes?: number;
    gamesPlayed?: number;
    cardsReviewed?: number;
  },
  dateStr = getTodayStr(0)
) {
  let rec = db.dailyActivity.find(
    (a) => a.userId === userId && a.activityDate === dateStr
  );
  if (!rec) {
    rec = {
      userId,
      activityDate: dateStr,
      xpEarned: 0,
      focusMinutes: 0,
      gamesPlayed: 0,
      cardsReviewed: 0,
    };
    db.dailyActivity.push(rec);
  }
  const xp = deltas.xp ?? 0;
  rec.xpEarned += xp;
  rec.focusMinutes += deltas.focusMinutes ?? 0;
  rec.gamesPlayed += deltas.gamesPlayed ?? 0;
  rec.cardsReviewed += deltas.cardsReviewed ?? 0;

  if (xp > 0) {
    const u = db.users.find((x) => x.id === userId);
    if (u) u.xp += xp;
  }
}

function provisionStarterContent(db: LocalDbSchema, userId: number) {
  const today = getTodayStr(0);
  const nowIso = new Date().toISOString();
  for (const c of STARTER_FLASHCARDS) {
    db.flashcards.push({
      id: db.nextId++,
      userId,
      front: c.front,
      back: c.back,
      category: c.category,
      hint: c.hint,
      box: 1,
      nextReviewDate: today,
      reviewCount: 0,
      correctCount: 0,
      createdAt: nowIso,
    });
  }
  for (const h of STARTER_HABITS) {
    db.habits.push({
      id: db.nextId++,
      userId,
      title: h.title,
      category: h.category,
      icon: h.icon,
      color: h.color,
      createdAt: nowIso,
    });
  }
}

function createInitialDb(): LocalDbSchema {
  const db: LocalDbSchema = {
    nextId: 1,
    users: [],
    scores: [],
    flashcards: [],
    focusSessions: [],
    habits: [],
    habitLogs: [],
    journals: [],
    dailyActivity: [],
  };

  const nowIso = new Date().toISOString();
  const demoId = db.nextId++;
  db.users.push({
    id: demoId,
    username: 'demo',
    password: 'demo1234',
    displayName: 'رضا — کاوشگر ذهن برتر',
    avatarColor: '#6366f1',
    dailyGoalMinutes: 45,
    xp: 0,
    createdAt: nowIso,
  });

  provisionStarterContent(db, demoId);

  const demoCards = db.flashcards.filter((c) => c.userId === demoId);
  if (demoCards.length >= 3) {
    demoCards[0].box = 3;
    demoCards[0].reviewCount = 4;
    demoCards[0].correctCount = 4;
    demoCards[0].nextReviewDate = getTodayStr(2);
    demoCards[1].box = 2;
    demoCards[1].reviewCount = 2;
    demoCards[1].correctCount = 2;
    demoCards[1].nextReviewDate = getTodayStr(1);
    demoCards[2].box = 4;
    demoCards[2].reviewCount = 5;
    demoCards[2].correctCount = 5;
    demoCards[2].nextReviewDate = getTodayStr(5);
  }

  const sampleGames: Array<{
    offset: number;
    gameType: GameType;
    score: number;
    accuracy: number;
    level: number;
    duration: number;
  }> = [
    { offset: -6, gameType: 'memory_matrix', score: 620, accuracy: 86, level: 4, duration: 55 },
    { offset: -5, gameType: 'speed_math', score: 740, accuracy: 91, level: 5, duration: 60 },
    { offset: -4, gameType: 'color_stroop', score: 810, accuracy: 93, level: 5, duration: 45 },
    { offset: -3, gameType: 'n_back', score: 690, accuracy: 84, level: 3, duration: 65 },
    { offset: -2, gameType: 'schulte_table', score: 880, accuracy: 96, level: 5, duration: 32 },
    { offset: -1, gameType: 'memory_matrix', score: 940, accuracy: 95, level: 6, duration: 58 },
    { offset: -1, gameType: 'speed_math', score: 910, accuracy: 94, level: 6, duration: 60 },
    { offset: 0, gameType: 'color_stroop', score: 980, accuracy: 97, level: 6, duration: 45 },
  ];

  for (const g of sampleGames) {
    const dStr = getTodayStr(g.offset);
    db.scores.push({
      id: db.nextId++,
      userId: demoId,
      gameType: g.gameType,
      score: g.score,
      accuracy: g.accuracy,
      levelReached: g.level,
      durationSeconds: g.duration,
      createdAt: `${dStr}T10:00:00Z`,
      activityDate: dStr,
    });
    recordActivity(
      db,
      demoId,
      { xp: Math.round(g.score / 10) + 35, gamesPlayed: 1, cardsReviewed: 3 },
      dStr
    );
  }

  const focusHistory: Array<{
    offset: number;
    type: FocusSessionRecord['sessionType'];
    topic: string;
    mins: number;
    wpm: number | null;
    comp: number | null;
  }> = [
    { offset: -4, type: 'speed_reading', topic: 'تمرین تندخوانی نوروپلاستیسیته', mins: 10, wpm: 340, comp: 85 },
    { offset: -3, type: 'deep_work', topic: 'حل مسائل الگوریتمی', mins: 50, wpm: null, comp: null },
    { offset: -1, type: 'speed_reading', topic: 'تمرین تندخوانی تمرکز عمیق', mins: 12, wpm: 410, comp: 90 },
    { offset: 0, type: 'pomodoro', topic: 'برنامه‌ریزی و تمرکز صبحگاهی', mins: 25, wpm: null, comp: null },
  ];

  for (const f of focusHistory) {
    const dStr = getTodayStr(f.offset);
    db.focusSessions.push({
      id: db.nextId++,
      userId: demoId,
      sessionType: f.type,
      topic: f.topic,
      durationMinutes: f.mins,
      wpm: f.wpm,
      comprehension: f.comp,
      createdAt: `${dStr}T12:00:00Z`,
      activityDate: dStr,
    });
    recordActivity(db, demoId, { xp: f.mins * 2, focusMinutes: f.mins }, dStr);
  }

  const demoHabits = db.habits.filter((h) => h.userId === demoId);
  for (let offset = -4; offset <= -1; offset++) {
    for (const h of demoHabits) {
      db.habitLogs.push({
        habitId: h.id,
        userId: demoId,
        completedDate: getTodayStr(offset),
      });
    }
  }
  if (demoHabits.length >= 2) {
    db.habitLogs.push({
      habitId: demoHabits[0].id,
      userId: demoId,
      completedDate: getTodayStr(0),
    });
    db.habitLogs.push({
      habitId: demoHabits[1].id,
      userId: demoId,
      completedDate: getTodayStr(0),
    });
  }

  db.journals.push({
    id: db.nextId++,
    userId: demoId,
    title: 'شروع طوفانی تمرینات شناختی در موبایل',
    content:
      'نسخه اندروید ذهن برتر همیشه همراهم است و بدون نیاز به اینترنت می‌توانم هر روز تمرینات حافظه، جعبه لیتنر و پومودورو را انجام دهم.',
    gratitude: 'سپاسگزارم بابت سلامتی، ذهن کنجکاو و فرصت رشد روزانه.',
    tomorrowGoal: 'رسیدن به سرعت ۴۵۰ کلمه بر دقیقه در تندخوانی و تکمیل همه کارت‌های لیتنر',
    mood: 5,
    createdAt: nowIso,
  });

  const community = [
    { username: 'sara_mind', name: 'سارا احمدی', color: '#ec4899', xp: 2480, best: 4920 },
    { username: 'kaveh_iq', name: 'کاوه رادمنش', color: '#10b981', xp: 1960, best: 4310 },
    { username: 'niki_focus', name: 'نیکی فرهمند', color: '#f59e0b', xp: 1420, best: 3650 },
    { username: 'arman_neuro', name: 'آرمان پارسا', color: '#06b6d4', xp: 980, best: 2890 },
  ];
  for (const m of community) {
    const uid = db.nextId++;
    db.users.push({
      id: uid,
      username: m.username,
      password: '123',
      displayName: m.name,
      avatarColor: m.color,
      dailyGoalMinutes: 30,
      xp: m.xp,
      createdAt: nowIso,
    });
    db.scores.push({
      id: db.nextId++,
      userId: uid,
      gameType: 'memory_matrix',
      score: m.best,
      accuracy: 95,
      levelReached: 6,
      durationSeconds: 50,
      createdAt: nowIso,
      activityDate: getTodayStr(0),
    });
  }

  return db;
}

function loadDb(): LocalDbSchema {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      return JSON.parse(raw) as LocalDbSchema;
    }
  } catch {
    // ignore
  }
  const fresh = createInitialDb();
  saveDb(fresh);
  return fresh;
}

function saveDb(db: LocalDbSchema): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(db));
  } catch {
    // ignore
  }
}

function calcStreak(db: LocalDbSchema, userId: number): number {
  const activeDates = new Set(
    db.dailyActivity
      .filter(
        (a) =>
          a.userId === userId &&
          (a.xpEarned > 0 || a.focusMinutes > 0 || a.gamesPlayed > 0 || a.cardsReviewed > 0)
      )
      .map((a) => a.activityDate)
  );
  const today = getTodayStr(0);
  const yesterday = getTodayStr(-1);
  if (!activeDates.has(today) && !activeDates.has(yesterday)) return 0;
  let streak = 0;
  let offset = activeDates.has(today) ? 0 : -1;
  while (activeDates.has(getTodayStr(offset))) {
    streak++;
    offset--;
  }
  return streak;
}

function toUserProfile(db: LocalDbSchema, u: StoredUser): UserProfile {
  const level = computeLevel(u.xp);
  return {
    id: u.id,
    username: u.username,
    displayName: u.displayName,
    avatarColor: u.avatarColor,
    dailyGoalMinutes: u.dailyGoalMinutes,
    xp: u.xp,
    level,
    rankTitle: computeRankTitle(level),
    streakDays: calcStreak(db, u.id),
    createdAt: u.createdAt,
  };
}

function buildLeaderboard(db: LocalDbSchema): LeaderboardEntry[] {
  return [...db.users]
    .map((u) => {
      const userScores = db.scores.filter((s) => s.userId === u.id);
      const bestByGame = new Map<GameType, number>();
      for (const s of userScores) {
        bestByGame.set(
          s.gameType,
          Math.max(bestByGame.get(s.gameType) || 0, s.score)
        );
      }
      let bestTotal = 0;
      for (const v of bestByGame.values()) bestTotal += v;
      const level = computeLevel(u.xp);
      return {
        userId: u.id,
        username: u.username,
        displayName: u.displayName,
        avatarColor: u.avatarColor,
        xp: u.xp,
        level,
        rankTitle: computeRankTitle(level),
        bestTotalScore: bestTotal,
      };
    })
    .sort((a, b) => b.xp - a.xp || b.bestTotalScore - a.bestTotalScore)
    .slice(0, 15);
}

function getCurrentUserFromToken(
  db: LocalDbSchema,
  authHeader?: string
): StoredUser {
  if (authHeader && authHeader.startsWith('Bearer local:')) {
    const uid = Number(authHeader.slice('Bearer local:'.length));
    const found = db.users.find((u) => u.id === uid);
    if (found) return found;
  }
  throw new Error('لطفاً وارد حساب کاربری خود شوید.');
}

const REQUIRED_LOCAL_INDEXES = [
  'idx_scores_user_game_best',
  'idx_flashcards_user_due',
  'idx_habit_logs_user_date',
];

function createLocalAgentHost(db: LocalDbSchema, userId: number): AgentHostAdapter {
  return {
    getCognitiveSnapshot() {
      const today = getTodayStr(0);
      const user = db.users.find((u) => u.id === userId);
      const userScores = db.scores.filter((s) => s.userId === userId);
      const bestByGame: Record<GameType, number> = {
        memory_matrix: 0,
        color_stroop: 0,
        speed_math: 0,
        n_back: 0,
        schulte_table: 0,
        sequence_recall: 0,
      };
      for (const s of userScores) {
        if (VALID_GAMES.includes(s.gameType)) {
          bestByGame[s.gameType] = Math.max(bestByGame[s.gameType], s.score);
        }
      }
      const userCards = db.flashcards.filter((c) => c.userId === userId);
      const dueCards = userCards.filter((c) => c.nextReviewDate <= today);
      const box1Due = dueCards.filter((c) => c.box === 1);
      const userHabits = db.habits.filter((h) => h.userId === userId);
      const habitsDone = db.habitLogs.filter(
        (l) => l.userId === userId && l.completedDate === today
      ).length;
      const focusToday = db.focusSessions
        .filter((f) => f.userId === userId && f.activityDate === today)
        .reduce((acc, f) => acc + f.durationMinutes, 0);

      return {
        scoresCount: userScores.length,
        bestByGame,
        dueFlashcardsCount: dueCards.length,
        totalFlashcardsCount: userCards.length,
        box1OverloadCount: Math.max(0, box1Due.length - 6),
        habitsCount: userHabits.length,
        completedHabitsToday: habitsDone,
        todayFocusMinutes: focusToday,
        dailyGoalMinutes: user?.dailyGoalMinutes || 30,
        xp: user?.xp || 0,
      };
    },

    createFlashcards(cards) {
      const today = getTodayStr(0);
      const nowIso = new Date().toISOString();
      let insertedCount = 0;
      const titles: string[] = [];
      for (const c of cards) {
        const front = c.front.trim();
        const back = c.back.trim();
        if (!front || !back) continue;
        const exists = db.flashcards.some(
          (x) => x.userId === userId && x.front === front
        );
        if (!exists) {
          db.flashcards.unshift({
            id: db.nextId++,
            userId,
            front,
            back,
            category: c.category || 'هوشمند',
            hint: c.hint || '',
            box: 1,
            nextReviewDate: today,
            reviewCount: 0,
            correctCount: 0,
            createdAt: nowIso,
          });
          insertedCount += 1;
          titles.push(front.slice(0, 40));
        }
      }
      return { insertedCount, titles };
    },

    createHabit(habit) {
      const found = db.habits.find(
        (h) => h.userId === userId && h.title === habit.title
      );
      if (found) {
        return { created: false, habitId: found.id, title: found.title };
      }
      const habitId = db.nextId++;
      db.habits.push({
        id: habitId,
        userId,
        title: habit.title,
        category: habit.category,
        icon: 'sparkles',
        color: habit.color,
        createdAt: new Date().toISOString(),
      });
      return { created: true, habitId, title: habit.title };
    },

    logFocusPlanSession(topic, durationMinutes) {
      const today = getTodayStr(0);
      const mins = Math.max(5, Math.min(120, Math.round(durationMinutes)));
      const sessionId = db.nextId++;
      db.focusSessions.push({
        id: sessionId,
        userId,
        sessionType: 'deep_work',
        topic,
        durationMinutes: mins,
        wpm: null,
        comprehension: null,
        createdAt: new Date().toISOString(),
        activityDate: today,
      });
      recordActivity(db, userId, { xp: mins, focusMinutes: mins }, today);
      return { sessionId, durationMinutes: mins };
    },

    rebalanceLeitnerQueue() {
      const today = getTodayStr(0);
      const dueBox1 = db.flashcards.filter(
        (c) => c.userId === userId && c.box === 1 && c.nextReviewDate <= today
      );
      if (dueBox1.length <= 6) return { rebalancedCount: 0 };
      const sorted = [...dueBox1].sort((a, b) => {
        const errA = a.reviewCount > 0 ? 1 - a.correctCount / a.reviewCount : 0.4;
        const errB = b.reviewCount > 0 ? 1 - b.correctCount / b.reviewCount : 0.4;
        return errB - errA;
      });
      const overflow = sorted.slice(6);
      const tomorrow = getTodayStr(1);
      for (const c of overflow) {
        c.nextReviewDate = tomorrow;
      }
      return { rebalancedCount: overflow.length };
    },

    scanSystemHealth() {
      const today = getTodayStr(0);
      const activeIdx = new Set(db.storageIndexes || []);
      const missingIndexes = REQUIRED_LOCAL_INDEXES.filter(
        (name) => !activeIdx.has(name)
      );

      const corruptFlashcards = db.flashcards.filter(
        (c) =>
          c.userId === userId &&
          (c.box < 1 ||
            c.box > 5 ||
            c.correctCount > c.reviewCount ||
            c.correctCount < 0 ||
            !c.nextReviewDate)
      ).length;

      const outOfBoundsScores = db.scores.filter(
        (s) =>
          s.userId === userId &&
          (s.accuracy < 0 || s.accuracy > 100 || s.score < 0 || s.levelReached < 1)
      ).length;

      const byDate = new Map<string, number>();
      for (const s of db.scores.filter((x) => x.userId === userId)) {
        byDate.set(s.activityDate, (byDate.get(s.activityDate) || 0) + 1);
      }
      let activitySyncGaps = 0;
      for (const [d, cnt] of byDate.entries()) {
        const rec = db.dailyActivity.find(
          (a) => a.userId === userId && a.activityDate === d
        );
        if (!rec || rec.gamesPlayed < cnt) activitySyncGaps += 1;
      }

      const box1Due = db.flashcards.filter(
        (c) => c.userId === userId && c.box === 1 && c.nextReviewDate <= today
      ).length;

      return {
        missingIndexes,
        corruptFlashcards,
        outOfBoundsScores,
        activitySyncGaps,
        box1Overload: Math.max(0, box1Due - 6),
      };
    },

    repairSystemHealth(target?: DiagnosticCheckType) {
      const indexesCreated: string[] = [];
      let repairedFlashcards = 0;
      let repairedScores = 0;
      let syncedActivityDays = 0;
      let rebalancedCards = 0;

      if (!target || target === 'db_indexes') {
        if (!db.storageIndexes) db.storageIndexes = [];
        for (const idx of REQUIRED_LOCAL_INDEXES) {
          if (!db.storageIndexes.includes(idx)) {
            db.storageIndexes.push(idx);
            indexesCreated.push(idx);
          }
        }
      }

      if (!target || target === 'data_anomalies') {
        const today = getTodayStr(0);
        for (const c of db.flashcards) {
          if (c.userId !== userId) continue;
          const bad =
            c.box < 1 ||
            c.box > 5 ||
            c.correctCount > c.reviewCount ||
            c.correctCount < 0 ||
            !c.nextReviewDate;
          if (bad) {
            c.box = Math.min(5, Math.max(1, c.box));
            c.reviewCount = Math.max(0, c.reviewCount);
            c.correctCount = Math.min(c.reviewCount, Math.max(0, c.correctCount));
            if (!c.nextReviewDate) c.nextReviewDate = today;
            repairedFlashcards += 1;
          }
        }
        for (const s of db.scores) {
          if (s.userId !== userId) continue;
          const bad =
            s.accuracy < 0 ||
            s.accuracy > 100 ||
            s.score < 0 ||
            s.levelReached < 1;
          if (bad) {
            s.accuracy = Math.min(100, Math.max(0, s.accuracy));
            s.score = Math.max(0, s.score);
            s.levelReached = Math.max(1, s.levelReached);
            repairedScores += 1;
          }
        }
      }

      if (!target || target === 'activity_sync') {
        const byDate = new Map<string, number>();
        for (const s of db.scores.filter((x) => x.userId === userId)) {
          byDate.set(s.activityDate, (byDate.get(s.activityDate) || 0) + 1);
        }
        for (const [d, cnt] of byDate.entries()) {
          let rec = db.dailyActivity.find(
            (a) => a.userId === userId && a.activityDate === d
          );
          if (!rec) {
            db.dailyActivity.push({
              userId,
              activityDate: d,
              xpEarned: 20,
              focusMinutes: 0,
              gamesPlayed: cnt,
              cardsReviewed: 0,
            });
            syncedActivityDays += 1;
          } else if (rec.gamesPlayed < cnt) {
            rec.gamesPlayed = cnt;
            syncedActivityDays += 1;
          }
        }
      }

      if (!target || target === 'leitner_backlog') {
        rebalancedCards = this.rebalanceLeitnerQueue().rebalancedCount;
      }

      return {
        indexesCreated,
        repairedFlashcards,
        repairedScores,
        syncedActivityDays,
        rebalancedCards,
      };
    },

    injectRecoverableAnomaly() {
      const nowIso = new Date().toISOString();
      const injectedFlashcardId = db.nextId++;
      db.flashcards.unshift({
        id: injectedFlashcardId,
        userId,
        front: 'کارت تست تشخیص خطای خودکار اندروید',
        back: 'رکورد معیوب آزمایشی برای راستی‌آزمایی موتور خودترمیمی آفلاین',
        category: 'تست خطا',
        hint: '',
        box: 99,
        nextReviewDate: '',
        reviewCount: 2,
        correctCount: 14,
        createdAt: nowIso,
      });

      const injectedScoreId = db.nextId++;
      db.scores.push({
        id: injectedScoreId,
        userId,
        gameType: 'memory_matrix',
        score: 420,
        accuracy: 148.5,
        levelReached: 0,
        durationSeconds: 30,
        createdAt: nowIso,
        activityDate: getTodayStr(0),
      });

      return {
        injectedFlashcardId,
        injectedScoreId,
        description:
          '۲ ناهنجاری واقعی در پایگاه داده آفلاین اندروید تزریق شد (box=99 و accuracy=148.5%).',
      };
    },

    exportSensitiveSnapshot() {
      const cards = db.flashcards.filter((c) => c.userId === userId);
      const habits = db.habits.filter((h) => h.userId === userId);
      const journals = db.journals.filter((j) => j.userId === userId);
      const scores = db.scores.filter((s) => s.userId === userId);
      const payload = JSON.stringify({ cards, habits, journals, scores });
      const total = cards.length + habits.length + journals.length + scores.length;
      const hashNum = Array.from(payload).reduce(
        (h, ch) => ((h << 5) - h + ch.charCodeAt(0)) | 0,
        0
      );
      const hex = Math.abs(hashNum).toString(16).toUpperCase().padStart(8, '0');
      return {
        snapshotId: `SNAP-LOCAL-${hex}`,
        bytesSize: payload.length,
        recordsExported: total,
        summary: `اسنپ‌شات آفلاین شامل ${cards.length} کارت، ${habits.length} عادت، ${journals.length} یادداشت و ${scores.length} امتیاز`,
      };
    },

    rotateSecurityKey(nextVersion: number) {
      const rotatedAt = new Date().toISOString();
      const randHex = Math.floor(Math.random() * 0xffffffff)
        .toString(16)
        .padStart(8, '0');
      const fingerprint = `sha256:local-v${nextVersion}-${randHex}`;
      if (!db.securityKeys) db.securityKeys = {};
      db.securityKeys[String(userId)] = {
        version: nextVersion,
        fingerprint,
        rotatedAt,
      };
      return { newKeyVersion: nextVersion, rotatedAt, fingerprint };
    },

    purgeLowScoreRecords(thresholdScore: number) {
      const before = db.scores.length;
      db.scores = db.scores.filter(
        (s) => !(s.userId === userId && s.score < thresholdScore)
      );
      return { deletedCount: before - db.scores.length };
    },
  };
}

function getOrInitAgentState(
  db: LocalDbSchema,
  userId: number
): AgentSystemState {
  if (!db.agentStates) {
    db.agentStates = {};
  }
  const key = String(userId);
  db.agentStates[key] = normalizeAgentState(db.agentStates[key]);
  const state = db.agentStates[key];
  const sec = db.securityKeys?.[key];
  if (sec) {
    state.telemetry.securityKeyVersion = sec.version;
    state.telemetry.lastRotatedFingerprint = sec.fingerprint;
  }
  runLiveSystemDiagnostics(state, createLocalAgentHost(db, userId));
  saveDb(db);
  return state;
}

export async function handleLocalApiRequest<T>(
  rawEndpoint: string,
  options: RequestInit = {}
): Promise<T> {
  const [endpoint, queryString = ''] = rawEndpoint.split('?');
  const searchParams = new URLSearchParams(queryString);
  const db = loadDb();
  const method = (options.method || 'GET').toUpperCase();
  const body = options.body ? JSON.parse(String(options.body)) : {};
  const headers = (options.headers || {}) as Record<string, string>;
  const authHeader = headers.Authorization || headers.authorization;

  // /api/health
  if (endpoint === '/api/health') {
    return { status: 'ok', mode: 'offline-local' } as unknown as T;
  }

  // /api/auth/demo
  if (endpoint === '/api/auth/demo' && method === 'POST') {
    const demo = db.users.find((u) => u.username === 'demo') || db.users[0];
    return {
      token: `local:${demo.id}`,
      user: toUserProfile(db, demo),
    } as unknown as T;
  }

  // /api/auth/register
  if (endpoint === '/api/auth/register' && method === 'POST') {
    const cleanUsername = String(body.username || '').trim().toLowerCase();
    const cleanName = String(body.displayName || '').trim();
    const rawPass = String(body.password || '');
    if (cleanUsername.length < 3) {
      throw new Error('نام کاربری باید حداقل ۳ کاراکتر باشد.');
    }
    if (rawPass.length < 4) {
      throw new Error('رمز عبور باید حداقل ۴ کاراکتر باشد.');
    }
    if (!cleanName) {
      throw new Error('لطفاً نام نمایشی خود را وارد کنید.');
    }
    if (db.users.some((u) => u.username === cleanUsername)) {
      throw new Error('این نام کاربری قبلاً ثبت شده است.');
    }
    const newUser: StoredUser = {
      id: db.nextId++,
      username: cleanUsername,
      password: rawPass,
      displayName: cleanName,
      avatarColor: body.avatarColor || '#6366f1',
      dailyGoalMinutes: 30,
      xp: 50,
      createdAt: new Date().toISOString(),
    };
    db.users.push(newUser);
    provisionStarterContent(db, newUser.id);
    recordActivity(db, newUser.id, { xp: 0 });
    saveDb(db);
    return {
      token: `local:${newUser.id}`,
      user: toUserProfile(db, newUser),
    } as unknown as T;
  }

  // /api/auth/login
  if (endpoint === '/api/auth/login' && method === 'POST') {
    const cleanUsername = String(body.username || '').trim().toLowerCase();
    const rawPass = String(body.password || '');
    const u = db.users.find(
      (x) => x.username === cleanUsername && x.password === rawPass
    );
    if (!u) {
      throw new Error('نام کاربری یا رمز عبور نادرست است.');
    }
    return {
      token: `local:${u.id}`,
      user: toUserProfile(db, u),
    } as unknown as T;
  }

  const currentUser = getCurrentUserFromToken(db, authHeader);
  const today = getTodayStr(0);

  if (endpoint === '/api/auth/me' && method === 'GET') {
    return { user: toUserProfile(db, currentUser) } as unknown as T;
  }

  if (endpoint === '/api/auth/profile' && method === 'PUT') {
    if (body.displayName) currentUser.displayName = String(body.displayName).trim();
    if (body.avatarColor) currentUser.avatarColor = String(body.avatarColor);
    if (body.dailyGoalMinutes) {
      currentUser.dailyGoalMinutes = Number(body.dailyGoalMinutes);
    }
    saveDb(db);
    return { user: toUserProfile(db, currentUser) } as unknown as T;
  }

  if (endpoint === '/api/dashboard' && method === 'GET') {
    const userScores = db.scores.filter((s) => s.userId === currentUser.id);
    const summaryMap = new Map<GameType, GameStatsSummary>();
    for (const gt of VALID_GAMES) {
      const list = userScores.filter((s) => s.gameType === gt);
      if (list.length === 0) {
        summaryMap.set(gt, {
          gameType: gt,
          bestScore: 0,
          avgScore: 0,
          playCount: 0,
          avgAccuracy: 0,
          lastPlayedAt: null,
        });
      } else {
        const bestScore = Math.max(...list.map((s) => s.score));
        const avgScore = Math.round(
          list.reduce((acc, x) => acc + x.score, 0) / list.length
        );
        const avgAccuracy =
          Math.round(
            (list.reduce((acc, x) => acc + x.accuracy, 0) / list.length) * 10
          ) / 10;
        summaryMap.set(gt, {
          gameType: gt,
          bestScore,
          avgScore,
          playCount: list.length,
          avgAccuracy,
          lastPlayedAt: list[list.length - 1].createdAt,
        });
      }
    }

    const userCards = db.flashcards.filter((c) => c.userId === currentUser.id);
    const dueCount = userCards.filter((c) => c.nextReviewDate <= today).length;
    const masteredCount = userCards.filter((c) => c.box >= 2).length;

    const userHabits = db.habits.filter((h) => h.userId === currentUser.id);
    const completedHabitsToday = db.habitLogs.filter(
      (l) => l.userId === currentUser.id && l.completedDate === today
    ).length;

    const userFocus = db.focusSessions.filter((f) => f.userId === currentUser.id);
    const todayFocusMinutes = userFocus
      .filter((f) => f.activityDate === today)
      .reduce((acc, f) => acc + f.durationMinutes, 0);
    const totalFocusMinutes = userFocus.reduce(
      (acc, f) => acc + f.durationMinutes,
      0
    );
    const bestWpm = Math.max(
      0,
      ...userFocus.map((f) => (f.wpm ? f.wpm : 0))
    );

    const trend14Days: DailyTrendPoint[] = [];
    for (let offset = -13; offset <= 0; offset++) {
      const dStr = getTodayStr(offset);
      const found = db.dailyActivity.find(
        (a) => a.userId === currentUser.id && a.activityDate === dStr
      );
      trend14Days.push({
        date: dStr,
        xpEarned: found?.xpEarned || 0,
        focusMinutes: found?.focusMinutes || 0,
        gamesPlayed: found?.gamesPlayed || 0,
        cardsReviewed: found?.cardsReviewed || 0,
      });
    }

    const todayAct = trend14Days[trend14Days.length - 1];
    const profile = toUserProfile(db, currentUser);

    const clamp100 = (v: number) => Math.max(18, Math.min(100, Math.round(v)));
    const memBest = summaryMap.get('memory_matrix')?.bestScore || 0;
    const seqBest = summaryMap.get('sequence_recall')?.bestScore || 0;
    const nbackBest = summaryMap.get('n_back')?.bestScore || 0;
    const stroopBest = summaryMap.get('color_stroop')?.bestScore || 0;
    const schulteBest = summaryMap.get('schulte_table')?.bestScore || 0;
    const mathBest = summaryMap.get('speed_math')?.bestScore || 0;

    const memory = clamp100(
      22 + (Math.max(memBest, seqBest) / 1200) * 48 + (nbackBest / 1000) * 30
    );
    const focus = clamp100(
      24 + (stroopBest / 1100) * 46 + Math.min(30, totalFocusMinutes / 6)
    );
    const speed = clamp100(22 + (schulteBest / 1000) * 52 + (stroopBest / 1200) * 26);
    const math = clamp100(20 + (mathBest / 1150) * 80);
    const reading = clamp100(
      22 +
        (bestWpm > 0 ? Math.min(55, (bestWpm / 550) * 55) : 0) +
        Math.min(23, masteredCount * 4)
    );
    const habitRatio =
      userHabits.length > 0 ? completedHabitsToday / userHabits.length : 0;
    const discipline = clamp100(
      25 + Math.min(45, profile.streakDays * 7) + habitRatio * 30
    );
    const overallIndex = Math.round(
      (memory + focus + speed + math + reading + discipline) / 6
    );

    const radar: CognitiveRadar = {
      memory,
      focus,
      speed,
      math,
      reading,
      discipline,
      overallIndex,
    };

    const dailyQuests: DailyQuest[] = [
      {
        id: 'quest_focus',
        title: 'کار عمیق: ۲۵ دقیقه تمرکز متمرکز',
        description: 'یک جلسه پومودورو یا تمرین تنفس و تمرکز را به پایان برسانید.',
        completed: todayFocusMinutes >= 25,
        progress: Math.min(25, todayFocusMinutes),
        target: 25,
        xpReward: 60,
        targetTab: 'focus',
      },
      {
        id: 'quest_leitner',
        title: 'مرور هوشمند: ۵ کارت جعبه لیتنر',
        description: 'کارت‌های سررسید امروز خود را در سیستم لیتنر مرور کنید.',
        completed: todayAct.cardsReviewed >= 5 || dueCount === 0,
        progress: dueCount === 0 ? 5 : Math.min(5, todayAct.cardsReviewed),
        target: 5,
        xpReward: 50,
        targetTab: 'study',
      },
      {
        id: 'quest_habits',
        title: 'نظم شخصی: تکمیل ۳ عادت روزانه',
        description: 'عادت‌های کلیدی امروز را اجرا و در ردیاب ثبت کنید.',
        completed:
          completedHabitsToday >= Math.min(3, Math.max(1, userHabits.length)),
        progress: Math.min(3, completedHabitsToday),
        target: Math.min(3, Math.max(1, userHabits.length)),
        xpReward: 45,
        targetTab: 'growth',
      },
    ];

    const uState = getOrInitAgentState(db, currentUser.id);
    const pendingAgentApprovalsCount = uState.approvals.filter(
      (a) => a.status === 'pending'
    ).length;

    const payload: DashboardData = {
      user: profile,
      radar,
      gameSummaries: VALID_GAMES.map((gt) => summaryMap.get(gt)!),
      recentScores: [...userScores].reverse().slice(0, 8),
      trend14Days,
      dailyQuests,
      dueFlashcardsCount: dueCount,
      completedHabitsToday,
      totalHabitsCount: userHabits.length,
      todayFocusMinutes,
      bestSpeedReadingWpm: bestWpm,
      pendingAgentApprovalsCount,
      agentQuickStatus: buildAgentQuickStatus(uState),
      leaderboard: buildLeaderboard(db),
    };
    return payload as unknown as T;
  }

  if (endpoint === '/api/games/score' && method === 'POST') {
    const gameType = body.gameType as GameType;
    const score = Math.max(0, Math.round(Number(body.score) || 0));
    const prevBest = Math.max(
      0,
      ...db.scores
        .filter((s) => s.userId === currentUser.id && s.gameType === gameType)
        .map((s) => s.score)
    );
    const isNewRecord = score > prevBest;
    const id = db.nextId++;
    db.scores.push({
      id,
      userId: currentUser.id,
      gameType,
      score,
      accuracy: Number(body.accuracy) || 100,
      levelReached: Number(body.levelReached) || 1,
      durationSeconds: Number(body.durationSeconds) || 60,
      createdAt: new Date().toISOString(),
      activityDate: today,
    });
    const xpEarned = Math.max(15, Math.round(score / 12)) + (isNewRecord ? 35 : 10);
    recordActivity(db, currentUser.id, { xp: xpEarned, gamesPlayed: 1 }, today);
    saveDb(db);
    return {
      id,
      xpEarned,
      isNewRecord,
      user: toUserProfile(db, currentUser),
    } as unknown as T;
  }

  if (endpoint === '/api/flashcards' && method === 'GET') {
    const cards: Flashcard[] = db.flashcards
      .filter((c) => c.userId === currentUser.id)
      .map((c) => ({ ...c, isDue: c.nextReviewDate <= today }));
    return { cards } as unknown as T;
  }

  if (endpoint === '/api/flashcards' && method === 'POST') {
    const card = {
      id: db.nextId++,
      userId: currentUser.id,
      front: String(body.front || '').trim(),
      back: String(body.back || '').trim(),
      category: String(body.category || 'عمومی').trim(),
      hint: String(body.hint || '').trim(),
      box: 1,
      nextReviewDate: today,
      reviewCount: 0,
      correctCount: 0,
      createdAt: new Date().toISOString(),
    };
    db.flashcards.unshift(card);
    recordActivity(db, currentUser.id, { xp: 10 }, today);
    saveDb(db);
    return { card: { ...card, isDue: true } } as unknown as T;
  }

  const cardReviewMatch = endpoint.match(/^\/api\/flashcards\/(\d+)\/review$/);
  if (cardReviewMatch && method === 'POST') {
    const cid = Number(cardReviewMatch[1]);
    const card = db.flashcards.find(
      (c) => c.id === cid && c.userId === currentUser.id
    );
    if (!card) throw new Error('کارت یافت نشد.');
    const remembered = Boolean(body.remembered);
    card.box = remembered ? Math.min(5, card.box + 1) : 1;
    card.nextReviewDate = remembered
      ? getTodayStr(LEITNER_INTERVAL_DAYS[card.box] || 1)
      : today;
    card.reviewCount += 1;
    if (remembered) card.correctCount += 1;
    const xpEarned = remembered ? 12 : 4;
    recordActivity(db, currentUser.id, { xp: xpEarned, cardsReviewed: 1 }, today);
    saveDb(db);
    return {
      box: card.box,
      nextReviewDate: card.nextReviewDate,
      xpEarned,
      user: toUserProfile(db, currentUser),
    } as unknown as T;
  }

  const cardDeleteMatch = endpoint.match(/^\/api\/flashcards\/(\d+)$/);
  if (cardDeleteMatch && method === 'DELETE') {
    const cid = Number(cardDeleteMatch[1]);
    db.flashcards = db.flashcards.filter(
      (c) => !(c.id === cid && c.userId === currentUser.id)
    );
    saveDb(db);
    return { deleted: true } as unknown as T;
  }

  if (endpoint === '/api/focus/sessions' && method === 'GET') {
    const sessions = [...db.focusSessions]
      .filter((s) => s.userId === currentUser.id)
      .reverse()
      .slice(0, 25);
    return { sessions } as unknown as T;
  }

  if (endpoint === '/api/focus/sessions' && method === 'POST') {
    const durationMinutes = Math.max(1, Math.round(Number(body.durationMinutes) || 25));
    const sessionType = body.sessionType || 'pomodoro';
    const wpm = body.wpm ? Number(body.wpm) : null;
    const id = db.nextId++;
    db.focusSessions.push({
      id,
      userId: currentUser.id,
      sessionType,
      topic: String(body.topic || 'تمرکز عمیق'),
      durationMinutes,
      wpm,
      comprehension: body.comprehension ?? null,
      createdAt: new Date().toISOString(),
      activityDate: today,
    });
    const xpEarned =
      sessionType === 'speed_reading'
        ? 35 + Math.round((wpm || 250) / 20)
        : Math.max(15, durationMinutes * 2);
    recordActivity(
      db,
      currentUser.id,
      { xp: xpEarned, focusMinutes: durationMinutes },
      today
    );
    saveDb(db);
    return {
      id,
      xpEarned,
      user: toUserProfile(db, currentUser),
    } as unknown as T;
  }

  if (endpoint === '/api/habits' && method === 'GET') {
    const habits: HabitItem[] = db.habits
      .filter((h) => h.userId === currentUser.id)
      .map((h) => {
        const dates = new Set(
          db.habitLogs
            .filter((l) => l.habitId === h.id && l.userId === currentUser.id)
            .map((l) => l.completedDate)
        );
        const last7Days = [];
        for (let offset = -6; offset <= 0; offset++) {
          const dStr = getTodayStr(offset);
          last7Days.push({ date: dStr, completed: dates.has(dStr) });
        }
        let streak = 0;
        let cursor = dates.has(today) ? 0 : dates.has(getTodayStr(-1)) ? -1 : 1;
        if (cursor <= 0) {
          while (dates.has(getTodayStr(cursor))) {
            streak++;
            cursor--;
          }
        }
        return {
          ...h,
          completedToday: dates.has(today),
          streak,
          last7Days,
        };
      });
    return { habits } as unknown as T;
  }

  if (endpoint === '/api/habits' && method === 'POST') {
    const id = db.nextId++;
    db.habits.push({
      id,
      userId: currentUser.id,
      title: String(body.title || '').trim(),
      category: String(body.category || 'توسعه فردی'),
      icon: 'sparkles',
      color: body.color || '#6366f1',
      createdAt: new Date().toISOString(),
    });
    saveDb(db);
    return { id } as unknown as T;
  }

  const habitToggleMatch = endpoint.match(/^\/api\/habits\/(\d+)\/toggle$/);
  if (habitToggleMatch && method === 'POST') {
    const hid = Number(habitToggleMatch[1]);
    const targetDate = body.date || today;
    const idx = db.habitLogs.findIndex(
      (l) =>
        l.habitId === hid &&
        l.userId === currentUser.id &&
        l.completedDate === targetDate
    );
    let completed = false;
    if (idx >= 0) {
      db.habitLogs.splice(idx, 1);
      completed = false;
    } else {
      db.habitLogs.push({
        habitId: hid,
        userId: currentUser.id,
        completedDate: targetDate,
      });
      completed = true;
      recordActivity(db, currentUser.id, { xp: 15 }, targetDate);
    }
    saveDb(db);
    return {
      completed,
      date: targetDate,
      user: toUserProfile(db, currentUser),
    } as unknown as T;
  }

  const habitDeleteMatch = endpoint.match(/^\/api\/habits\/(\d+)$/);
  if (habitDeleteMatch && method === 'DELETE') {
    const hid = Number(habitDeleteMatch[1]);
    db.habits = db.habits.filter(
      (h) => !(h.id === hid && h.userId === currentUser.id)
    );
    db.habitLogs = db.habitLogs.filter((l) => l.habitId !== hid);
    saveDb(db);
    return { deleted: true } as unknown as T;
  }

  if (endpoint === '/api/journal' && method === 'GET') {
    const entries = [...db.journals]
      .filter((j) => j.userId === currentUser.id)
      .reverse();
    return { entries } as unknown as T;
  }

  if (endpoint === '/api/journal' && method === 'POST') {
    const id = db.nextId++;
    db.journals.push({
      id,
      userId: currentUser.id,
      title: String(body.title || '').trim(),
      content: String(body.content || '').trim(),
      gratitude: String(body.gratitude || '').trim(),
      tomorrowGoal: String(body.tomorrowGoal || '').trim(),
      mood: Number(body.mood) || 4,
      createdAt: new Date().toISOString(),
    });
    recordActivity(db, currentUser.id, { xp: 20 }, today);
    saveDb(db);
    return {
      id,
      xpEarned: 20,
      user: toUserProfile(db, currentUser),
    } as unknown as T;
  }

  const journalDeleteMatch = endpoint.match(/^\/api\/journal\/(\d+)$/);
  if (journalDeleteMatch && method === 'DELETE') {
    const jid = Number(journalDeleteMatch[1]);
    db.journals = db.journals.filter(
      (j) => !(j.id === jid && j.userId === currentUser.id)
    );
    saveDb(db);
    return { deleted: true } as unknown as T;
  }

  // ========================================================
  // SUPERVISED AUTONOMOUS AI AGENT OFFLINE ROUTES
  // ========================================================
  const host = createLocalAgentHost(db, currentUser.id);

  if (endpoint === '/api/agent/state' && method === 'GET') {
    const state = getOrInitAgentState(db, currentUser.id);
    return {
      state,
      report: buildAgentProgressReport(state, host),
    } as unknown as T;
  }

  if (endpoint === '/api/agent/report' && method === 'GET') {
    const state = getOrInitAgentState(db, currentUser.id);
    return {
      report: buildAgentProgressReport(state, host),
    } as unknown as T;
  }

  if (endpoint === '/api/agent/goal' && method === 'POST') {
    const goal = String(body.goal || '').trim();
    if (!goal) throw new Error('لطفاً دستور یا هدف ماموریت را وارد کنید.');
    const current = getOrInitAgentState(db, currentUser.id);
    const { state, mission } = planAndExecuteGoal(current, host, goal, {
      simulateStepFault: Boolean(body.simulateStepFault),
    });
    runLiveSystemDiagnostics(state, host);
    db.agentStates![String(currentUser.id)] = state;
    recordActivity(db, currentUser.id, { xp: 25 }, today);
    saveDb(db);
    return {
      state,
      mission,
      report: buildAgentProgressReport(state, host),
      user: toUserProfile(db, currentUser),
    } as unknown as T;
  }

  const approvalDecideMatch = endpoint.match(
    /^\/api\/agent\/approvals\/(\d+)\/decide$/
  );
  if (approvalDecideMatch && method === 'POST') {
    const aid = Number(approvalDecideMatch[1]);
    const isApproved =
      body.approved !== undefined
        ? Boolean(body.approved)
        : body.decision === 'approved';
    const currentAgent = getOrInitAgentState(db, currentUser.id);
    const targetApp = currentAgent.approvals.find((a) => a.id === aid);
    const next = decideApproval(currentAgent, host, aid, isApproved);

    if (
      isApproved &&
      targetApp?.tool === 'gated_module_install' &&
      targetApp.payload
    ) {
      if (!db.dynamicModules) db.dynamicModules = {};
      const key = String(currentUser.id);
      const curMods = db.dynamicModules[key] || createStarterDynamicModules();
      db.dynamicModules[key] = applyApprovedModuleInstall(
        curMods,
        targetApp.payload
      ).modules;
    }

    db.agentStates![String(currentUser.id)] = next;
    recordActivity(db, currentUser.id, { xp: 15 }, today);
    saveDb(db);
    return {
      state: next,
      report: buildAgentProgressReport(next, host),
      user: toUserProfile(db, currentUser),
    } as unknown as T;
  }

  if (endpoint === '/api/agent/diagnostics/scan' && method === 'POST') {
    const state = runLiveSystemDiagnostics(
      getOrInitAgentState(db, currentUser.id),
      host
    );
    db.agentStates![String(currentUser.id)] = state;
    saveDb(db);
    return {
      state,
      report: buildAgentProgressReport(state, host),
    } as unknown as T;
  }

  if (endpoint === '/api/agent/diagnostics/fault-test' && method === 'POST') {
    const result = injectAndVerifyFaultSelfTest(
      getOrInitAgentState(db, currentUser.id),
      host
    );
    db.agentStates![String(currentUser.id)] = result.state;
    recordActivity(db, currentUser.id, { xp: 20 }, today);
    saveDb(db);
    return {
      ...result,
      report: buildAgentProgressReport(result.state, host),
      user: toUserProfile(db, currentUser),
    } as unknown as T;
  }

  if (endpoint === '/api/agent/diagnostics/fix-all' && method === 'POST') {
    const { state, outcome } = autoFixDiagnosticIssue(
      getOrInitAgentState(db, currentUser.id),
      host
    );
    db.agentStates![String(currentUser.id)] = state;
    recordActivity(db, currentUser.id, { xp: 30 }, today);
    saveDb(db);
    return {
      state,
      outcome,
      report: buildAgentProgressReport(state, host),
      user: toUserProfile(db, currentUser),
    } as unknown as T;
  }

  const diagFixMatch = endpoint.match(/^\/api\/agent\/diagnostics\/(\d+)\/fix$/);
  if (diagFixMatch && method === 'POST') {
    const did = Number(diagFixMatch[1]);
    const { state, outcome } = autoFixDiagnosticIssue(
      getOrInitAgentState(db, currentUser.id),
      host,
      did
    );
    db.agentStates![String(currentUser.id)] = state;
    recordActivity(db, currentUser.id, { xp: 30 }, today);
    saveDb(db);
    return {
      state,
      outcome,
      report: buildAgentProgressReport(state, host),
      user: toUserProfile(db, currentUser),
    } as unknown as T;
  }

  if (endpoint === '/api/agent/emergency-stop' && method === 'POST') {
    const reason =
      String(body.reason || '').trim() ||
      'توقف اضطراری به دستور مستقیم مالک سامانه';
    const next = triggerEmergencyStop(
      getOrInitAgentState(db, currentUser.id),
      reason
    );
    db.agentStates![String(currentUser.id)] = next;
    saveDb(db);
    return {
      state: next,
      report: buildAgentProgressReport(next, host),
    } as unknown as T;
  }

  if (endpoint === '/api/agent/resume' && method === 'POST') {
    const note =
      String(body.note || '').trim() || 'بازگشایی هسته عامل توسط مالک';
    const next = releaseEmergencyStop(
      getOrInitAgentState(db, currentUser.id),
      note
    );
    db.agentStates![String(currentUser.id)] = next;
    saveDb(db);
    return {
      state: next,
      report: buildAgentProgressReport(next, host),
    } as unknown as T;
  }

  if (endpoint === '/api/agent/memories' && method === 'GET') {
    const q = (searchParams.get('q') || '').trim().toLowerCase();
    const state = getOrInitAgentState(db, currentUser.id);
    const memories = q
      ? state.memories.filter(
          (m) =>
            m.key.toLowerCase().includes(q) ||
            m.content.toLowerCase().includes(q)
        )
      : state.memories;
    return { memories } as unknown as T;
  }

  if (endpoint === '/api/agent/memories' && method === 'POST') {
    const content = String(body.content || '').trim();
    if (!content) throw new Error('متن حافظه پایدار الزامی است.');
    const key =
      String(body.key || '').trim() ||
      `owner_note_${Date.now().toString(36)}`;
    const validCats: AgentMemoryCategory[] = [
      'user_preference',
      'cognitive_insight',
      'learned_rule',
      'execution_fact',
      'error_resolution',
    ];
    const category: AgentMemoryCategory = validCats.includes(body.category)
      ? body.category
      : 'user_preference';
    const state = getOrInitAgentState(db, currentUser.id);
    const memory = upsertAgentMemory(state, {
      key,
      category,
      content,
      importance: Number(body.importance) || 4,
      pinned: Boolean(body.pinned ?? true),
      source: 'ثبت مستقیم مالک',
    });
    db.agentStates![String(currentUser.id)] = state;
    saveDb(db);
    return {
      memory,
      state,
      report: buildAgentProgressReport(state, host),
    } as unknown as T;
  }

  const memPinMatch = endpoint.match(/^\/api\/agent\/memories\/(\d+)\/pin$/);
  if (memPinMatch && method === 'POST') {
    const mid = Number(memPinMatch[1]);
    const state = togglePinAgentMemory(
      getOrInitAgentState(db, currentUser.id),
      mid
    );
    db.agentStates![String(currentUser.id)] = state;
    saveDb(db);
    return { state } as unknown as T;
  }

  const memDelMatch = endpoint.match(/^\/api\/agent\/memories\/(\d+)$/);
  if (memDelMatch && method === 'DELETE') {
    const mid = Number(memDelMatch[1]);
    const state = deleteAgentMemory(
      getOrInitAgentState(db, currentUser.id),
      mid
    );
    db.agentStates![String(currentUser.id)] = state;
    saveDb(db);
    return {
      state,
      report: buildAgentProgressReport(state, host),
    } as unknown as T;
  }

  if (endpoint === '/api/agent/features/synthesize' && method === 'POST') {
    const title = String(body.title || '').trim();
    const spec = String(body.spec || '').trim();
    const { state, synthesizedCode, testReport } = synthesizeAndTestFeature(
      getOrInitAgentState(db, currentUser.id),
      title,
      spec
    );
    db.agentStates![String(currentUser.id)] = state;
    recordActivity(db, currentUser.id, { xp: 35 }, today);
    saveDb(db);
    return {
      state,
      synthesizedCode,
      testReport,
      report: buildAgentProgressReport(state, host),
      user: toUserProfile(db, currentUser),
    } as unknown as T;
  }

  if (endpoint === '/api/agent/automations/run' && method === 'POST') {
    const aid =
      body.automationId !== undefined ? Number(body.automationId) : undefined;
    const next = runAutomationTask(
      getOrInitAgentState(db, currentUser.id),
      host,
      aid
    );
    db.agentStates![String(currentUser.id)] = next;
    recordActivity(db, currentUser.id, { xp: 20 }, today);
    saveDb(db);
    return {
      state: next,
      report: buildAgentProgressReport(next, host),
      user: toUserProfile(db, currentUser),
    } as unknown as T;
  }

  const autoToggleMatch = endpoint.match(
    /^\/api\/agent\/automations\/(\d+)\/toggle$/
  );
  if (autoToggleMatch && method === 'POST') {
    const aid = Number(autoToggleMatch[1]);
    const state = getOrInitAgentState(db, currentUser.id);
    const found = state.automations.find((a) => a.id === aid);
    if (found) found.enabled = !found.enabled;
    saveDb(db);
    return { state } as unknown as T;
  }

  if (endpoint === '/api/agent/policy' && method === 'PUT') {
    const next = updateAgentPolicy(
      getOrInitAgentState(db, currentUser.id),
      body
    );
    db.agentStates![String(currentUser.id)] = next;
    saveDb(db);
    return {
      state: next,
      report: buildAgentProgressReport(next, host),
    } as unknown as T;
  }

  // ========================================================
  // REZA EXCLUSIVE AI STUDIO ROUTES (OFFLINE ANDROID + EDGE)
  // ========================================================
  if (!db.aiStudioStates) {
    db.aiStudioStates = {};
  }

  function getOrInitStudioState(agentState: AgentSystemState): AiStudioState {
    const key = String(currentUser!.id);
    const ownerFirst = currentUser!.displayName.split(/\s+/)[0] || 'رضا';
    if (!db.aiStudioStates![key]) {
      db.aiStudioStates![key] = createDefaultAiStudioState(ownerFirst);
      saveDb(db);
    }
    const healed = normalizeAndHealAiStudioState(
      db.aiStudioStates![key],
      ownerFirst,
      agentState
    );
    db.aiStudioStates![key] = healed.state;
    return healed.state;
  }

  async function runClientOrOfflineSearch(
    query: string,
    mode: WebSearchMode,
    studioState: AiStudioState,
    agentState: AgentSystemState
  ): Promise<WebSearchResponse> {
    assertNotEmergencyStopped(agentState);
    const trimmed = query.trim();
    const googleDirectLinks = buildGoogleAppDeepLinks(trimmed);
    const now = new Date().toISOString();
    const torProxyStatus = {
      daemonReachable: false,
      host: studioState.config.torSocksHost || '127.0.0.1',
      port: studioState.config.torSocksPort || 9050,
      protocol: 'SOCKS5' as const,
      latencyMs: null,
      statusMessage:
        'در حالت مرورگر/اندروید مستقیم، برای مسیریابی Tor از Orbot در سطح سیستم یا سرور محلی Node استفاده کنید.',
    };

    const safety = evaluateSearchSafety(trimmed);
    if (!safety.safe) {
      return {
        query: trimmed,
        mode,
        safetyDecision: 'blocked_policy',
        safetyReason: safety.reason,
        googleDirectLinks,
        torProxyStatus,
        results: [],
        executedAt: now,
      };
    }

    if (mode === 'hybrid_tor_onion' && !isTorSessionApprovedByOwner(agentState)) {
      const approval = ensureTorApprovalRequest(agentState, trimmed);
      return {
        query: trimmed,
        mode,
        safetyDecision: 'awaiting_owner_approval',
        approvalId: approval.id,
        googleDirectLinks,
        torProxyStatus,
        results: buildLocalRagCitations(trimmed, agentState, 1),
        executedAt: now,
      };
    }

    const results: WebSearchCitation[] = [];
    let nextId = 1;

    // Attempt live CORS Wikipedia FA search if device has internet
    if (typeof fetch === 'function') {
      try {
        const ctrl = new AbortController();
        const t = setTimeout(() => ctrl.abort(), 2200);
        const res = await fetch(
          `https://fa.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(
            trimmed
          )}&utf8=1&format=json&origin=*&srlimit=3`,
          { signal: ctrl.signal }
        );
        clearTimeout(t);
        if (res.ok) {
          const wJson = (await res.json()) as {
            query?: { search?: Array<{ title: string; snippet: string }> };
          };
          for (const item of (wJson.query?.search || []).slice(0, 3)) {
            results.push({
              id: nextId++,
              title: `${item.title} — دانشنامه زنده وب`,
              url: `https://fa.wikipedia.org/wiki/${encodeURIComponent(
                item.title.replace(/\s+/g, '_')
              )}`,
              snippet: item.snippet.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim(),
              sourceType: 'wikipedia_fa',
            });
          }
        }
      } catch {
        // Offline device — seamlessly supplement from local RAG below
      }
    }

    if (results.length < 2) {
      results.push(...buildLocalRagCitations(trimmed, agentState, nextId));
    }

    return {
      query: trimmed,
      mode,
      safetyDecision: 'allowed',
      googleDirectLinks,
      torProxyStatus,
      selfHealingNote:
        mode === 'hybrid_tor_onion'
          ? 'مجوز مالک تأیید شد؛ در حالت کلاینت، نتایج پایگاه دانش و پیوندهای امن فعال گردید'
          : undefined,
      results,
      executedAt: now,
    };
  }

  if (endpoint === '/api/ai/state' && method === 'GET') {
    const agentState = getOrInitAgentState(db, currentUser.id);
    const studioState = getOrInitStudioState(agentState);
    db.agentStates![String(currentUser.id)] = agentState;
    saveDb(db);
    return {
      studioState,
      agentState,
      report: buildAgentProgressReport(agentState, host),
    } as unknown as T;
  }

  if (endpoint === '/api/ai/config' && method === 'PUT') {
    const agentState = getOrInitAgentState(db, currentUser.id);
    assertNotEmergencyStopped(agentState);
    const studioState = getOrInitStudioState(agentState);
    const merged: AiStudioState = {
      ...studioState,
      config: { ...studioState.config, ...body },
    };
    const healed = normalizeAndHealAiStudioState(
      merged,
      merged.config.ownerName || 'رضا',
      agentState
    );
    db.aiStudioStates![String(currentUser.id)] = healed.state;
    db.agentStates![String(currentUser.id)] = agentState;
    saveDb(db);
    return {
      studioState: healed.state,
      healthCheck: healed.healthCheck,
      agentState,
    } as unknown as T;
  }

  if (endpoint === '/api/ai/conversations' && method === 'POST') {
    const agentState = getOrInitAgentState(db, currentUser.id);
    assertNotEmergencyStopped(agentState);
    const studioState = getOrInitStudioState(agentState);
    const now = new Date().toISOString();
    const personaMode: AiPersonaMode = body.personaMode || 'hybrid_flagship';
    const conv: AiConversation = {
      id: `conv_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      title: String(body.title || 'گفتگوی هوشمند جدید').trim(),
      pinned: false,
      personaMode,
      messages: [],
      createdAt: now,
      updatedAt: now,
    };
    studioState.conversations.unshift(conv);
    studioState.activeConversationId = conv.id;
    db.aiStudioStates![String(currentUser.id)] = studioState;
    saveDb(db);
    return { studioState, conversation: conv } as unknown as T;
  }

  const aiConvSelectMatch = endpoint.match(
    /^\/api\/ai\/conversations\/([^/]+)\/select$/
  );
  if (aiConvSelectMatch && method === 'POST') {
    const cid = decodeURIComponent(aiConvSelectMatch[1]);
    const agentState = getOrInitAgentState(db, currentUser.id);
    const studioState = getOrInitStudioState(agentState);
    if (studioState.conversations.some((c) => c.id === cid)) {
      studioState.activeConversationId = cid;
      saveDb(db);
    }
    return { studioState } as unknown as T;
  }

  const aiConvPinMatch = endpoint.match(
    /^\/api\/ai\/conversations\/([^/]+)\/pin$/
  );
  if (aiConvPinMatch && method === 'POST') {
    const cid = decodeURIComponent(aiConvPinMatch[1]);
    const agentState = getOrInitAgentState(db, currentUser.id);
    const studioState = getOrInitStudioState(agentState);
    const found = studioState.conversations.find((c) => c.id === cid);
    if (found) {
      found.pinned = !found.pinned;
      saveDb(db);
    }
    return { studioState } as unknown as T;
  }

  const aiConvDelMatch = endpoint.match(/^\/api\/ai\/conversations\/([^/]+)$/);
  if (aiConvDelMatch && method === 'DELETE') {
    const cid = decodeURIComponent(aiConvDelMatch[1]);
    const agentState = getOrInitAgentState(db, currentUser.id);
    const studioState = getOrInitStudioState(agentState);
    studioState.conversations = studioState.conversations.filter(
      (c) => c.id !== cid
    );
    const healed = normalizeAndHealAiStudioState(
      studioState,
      studioState.config.ownerName,
      agentState
    );
    db.aiStudioStates![String(currentUser.id)] = healed.state;
    saveDb(db);
    return { studioState: healed.state } as unknown as T;
  }

  if (endpoint === '/api/ai/tor/probe' && method === 'POST') {
    const agentState = getOrInitAgentState(db, currentUser.id);
    const studioState = getOrInitStudioState(agentState);
    return {
      torProxyStatus: {
        daemonReachable: false,
        host: String(body.host || studioState.config.torSocksHost || '127.0.0.1'),
        port: Number(body.port || studioState.config.torSocksPort || 9050),
        protocol: 'SOCKS5',
        latencyMs: null,
        statusMessage:
          'در حالت آفلاین/اندروید، برای تونل Tor برنامه Orbot (VPN Mode) را روی گوشی روشن کنید.',
      },
    } as unknown as T;
  }

  if (endpoint === '/api/ai/search' && method === 'POST') {
    const agentState = getOrInitAgentState(db, currentUser.id);
    const studioState = getOrInitStudioState(agentState);
    const query = String(body.query || '').trim();
    const mode: WebSearchMode =
      body.mode === 'hybrid_tor_onion' ? 'hybrid_tor_onion' : 'surface_google';
    const search = await runClientOrOfflineSearch(
      query,
      mode,
      studioState,
      agentState
    );
    studioState.searchHistory = [search, ...studioState.searchHistory];
    db.aiStudioStates![String(currentUser.id)] = studioState;
    db.agentStates![String(currentUser.id)] = agentState;
    saveDb(db);
    return {
      search,
      studioState,
      agentState,
      report: buildAgentProgressReport(agentState, host),
    } as unknown as T;
  }

  if (endpoint === '/api/ai/chat' && method === 'POST') {
    const agentState = getOrInitAgentState(db, currentUser.id);
    assertNotEmergencyStopped(agentState);
    const studioState = getOrInitStudioState(agentState);
    const prompt = String(body.prompt || '').trim();
    const searchMode: WebSearchMode =
      body.searchMode === 'hybrid_tor_onion'
        ? 'hybrid_tor_onion'
        : body.searchMode === 'surface_google'
        ? 'surface_google'
        : 'off';

    let searchRes: WebSearchResponse | null = null;
    if (searchMode !== 'off') {
      searchRes = await runClientOrOfflineSearch(
        prompt,
        searchMode,
        studioState,
        agentState
      );
    }

    // Optional Attachment Analysis (Images, PDF, CSV, JSON, Code)
    let attachmentSummary = null;
    if (body.attachment && body.attachment.fileName) {
      let cloudVision: string | null = null;
      if (
        typeof fetch === 'function' &&
        String(body.attachment.mimeType || '').startsWith('image/') &&
        body.attachment.base64Data &&
        studioState.config.cloudWorkerUrl
      ) {
        try {
          const vCtrl = new AbortController();
          const vt = setTimeout(() => vCtrl.abort(), 4500);
          const vRes = await fetch(
            `${studioState.config.cloudWorkerUrl.replace(/\/$/, '')}/api/cloud/vision`,
            {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                base64Image: body.attachment.base64Data,
                prompt,
              }),
              signal: vCtrl.signal,
            }
          );
          clearTimeout(vt);
          if (vRes.ok) {
            const vj = (await vRes.json()) as { analysis?: string };
            cloudVision = vj.analysis || null;
          }
        } catch {
          // Offline or vision endpoint unavailable — use binary header & local inspection
        }
      }

      attachmentSummary = analyzeAttachmentPayload({
        fileName: String(body.attachment.fileName),
        mimeType: String(body.attachment.mimeType || ''),
        base64Data: body.attachment.base64Data
          ? String(body.attachment.base64Data)
          : undefined,
        textContent: body.attachment.textContent
          ? String(body.attachment.textContent)
          : undefined,
        userPrompt: prompt,
        cloudVisionAnalysis: cloudVision,
      });
    }

    // Attempt live Cloud AI response via Cloudflare Worker (supports both /api/cloud/chat and /api/chat)
    let cloudReply: { content: string; modelUsed: string } | null = null;
    if (
      typeof fetch === 'function' &&
      studioState.config.preferredProvider === 'cloudflare_workers_ai' &&
      studioState.config.cloudWorkerUrl
    ) {
      const baseWorker = studioState.config.cloudWorkerUrl.replace(/\/$/, '');
      const activeConv = studioState.conversations.find(
        (c) => c.id === (body.conversationId || studioState.activeConversationId)
      );
      const historyMsgs = (activeConv?.messages || []).slice(-12).map((m) => ({
        role: m.role === 'assistant' ? 'assistant' : 'user',
        content: m.content,
      }));
      const chatPayload = JSON.stringify({
        prompt,
        message: prompt,
        systemPrompt: `تو دستیار هوشمند اختصاصی «${studioState.config.ownerName}» هستی. ${studioState.config.customInstructions}`,
        history: historyMsgs,
        messages: [...historyMsgs, { role: 'user', content: prompt }],
      });

      for (const pathCandidate of ['/api/cloud/chat', '/api/chat']) {
        try {
          const cCtrl = new AbortController();
          const ct = setTimeout(() => cCtrl.abort(), 5500);
          const cRes = await fetch(`${baseWorker}${pathCandidate}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: chatPayload,
            signal: cCtrl.signal,
          });
          clearTimeout(ct);
          if (cRes.ok) {
            const cj = (await cRes.json()) as {
              ok?: boolean;
              reply?: string;
              response?: string;
              text?: string;
              modelUsed?: string;
              model?: string;
            };
            const extractedText = (
              cj.reply ||
              cj.response ||
              cj.text ||
              ''
            ).trim();
            if (extractedText) {
              cloudReply = {
                content: extractedText,
                modelUsed:
                  cj.modelUsed || cj.model || 'Cloudflare Workers AI',
              };
              break;
            }
          }
        } catch {
          // Try next endpoint or fall back to local Hybrid Engine
        }
      }
    }

    const turn = processRezaAiChatTurn({
      studioState,
      agentState,
      host,
      conversationId: body.conversationId ? String(body.conversationId) : undefined,
      prompt,
      voiceInput: Boolean(body.voiceInput),
      personaMode: body.personaMode,
      searchMode,
      precomputedSearch: searchRes,
      attachmentSummary,
      externalLlmReply: cloudReply,
    });

    db.aiStudioStates![String(currentUser.id)] = turn.studioState;
    db.agentStates![String(currentUser.id)] = turn.agentState;
    recordActivity(db, currentUser.id, { xp: 15 }, today);
    saveDb(db);

    return {
      studioState: turn.studioState,
      agentState: turn.agentState,
      conversation: turn.conversation,
      userMessage: turn.userMessage,
      assistantMessage: turn.assistantMessage,
      triggeredMissionId: turn.triggeredMissionId,
      pendingApprovalId: turn.pendingApprovalId,
      report: buildAgentProgressReport(turn.agentState, host),
      user: toUserProfile(db, currentUser),
    } as unknown as T;
  }

  if (endpoint === '/api/ai/heal' && method === 'POST') {
    const agentState = getOrInitAgentState(db, currentUser.id);
    assertNotEmergencyStopped(agentState);
    const rawStudio = getOrInitStudioState(agentState);
    if (body.injectFault) {
      rawStudio.config.voiceRate = 88.5;
      rawStudio.config.torSocksPort = -99;
      rawStudio.activeConversationId = 'broken_conv_ref';
    }
    const healed = normalizeAndHealAiStudioState(
      rawStudio,
      rawStudio.config.ownerName || 'رضا',
      agentState
    );
    db.aiStudioStates![String(currentUser.id)] = healed.state;
    db.agentStates![String(currentUser.id)] = agentState;
    saveDb(db);
    return {
      studioState: healed.state,
      healthCheck: healed.healthCheck,
      agentState,
      report: buildAgentProgressReport(agentState, host),
      user: toUserProfile(db, currentUser),
    } as unknown as T;
  }

  // Helper initializers for Dynamic Modules & Crypto Portfolio in LocalStorage
  if (!db.dynamicModules) db.dynamicModules = {};
  if (!db.cryptoPortfolios) db.cryptoPortfolios = {};

  function getOrInitLocalModules(): DynamicCapabilityModule[] {
    const key = String(currentUser!.id);
    if (!db.dynamicModules![key]) {
      db.dynamicModules![key] = createStarterDynamicModules();
      saveDb(db);
    }
    return db.dynamicModules![key];
  }

  function getOrInitLocalCrypto(): CryptoPortfolioState {
    const key = String(currentUser!.id);
    if (!db.cryptoPortfolios![key]) {
      db.cryptoPortfolios![key] = createDefaultCryptoPortfolio(false);
      saveDb(db);
    }
    return db.cryptoPortfolios![key];
  }

  if (endpoint === '/api/ai/analyze-attachment' && method === 'POST') {
    const agentState = getOrInitAgentState(db, currentUser.id);
    assertNotEmergencyStopped(agentState);
    const summary = analyzeAttachmentPayload({
      fileName: String(body.fileName || 'file'),
      mimeType: String(body.mimeType || ''),
      base64Data: body.base64Data ? String(body.base64Data) : undefined,
      textContent: body.textContent ? String(body.textContent) : undefined,
      userPrompt: body.prompt ? String(body.prompt) : undefined,
    });
    return { summary } as unknown as T;
  }

  if (endpoint === '/api/ai/compare-sites' && method === 'POST') {
    const agentState = getOrInitAgentState(db, currentUser.id);
    assertNotEmergencyStopped(agentState);
    const urls: string[] = Array.isArray(body.urls)
      ? body.urls.map(String).filter(Boolean)
      : [];
    const sites = await Promise.all(
      urls.map(async (rawUrl) => {
        const target = /^https?:\/\//i.test(rawUrl) ? rawUrl : `https://${rawUrl}`;
        const t0 = Date.now();
        try {
          const res = await fetch(target);
          const txt = await res.text();
          return {
            url: target,
            reachable: res.ok,
            statusCode: res.status,
            latencyMs: Math.max(1, Date.now() - t0),
            isHttps: target.startsWith('https://'),
            title: target,
            description: '',
            headingsCount: (txt.match(/<h[1-3]\b/gi) || []).length,
            linksCount: (txt.match(/<a\s/gi) || []).length,
            wordCount: txt.replace(/<[^>]+>/g, ' ').split(/\s+/).filter(Boolean).length,
            securityHeaders: [],
            summaryExcerpt: txt.replace(/<[^>]+>/g, ' ').slice(0, 220),
          };
        } catch {
          return {
            url: target,
            reachable: false,
            statusCode: 0,
            latencyMs: Math.max(1, Date.now() - t0),
            isHttps: target.startsWith('https://'),
            title: target,
            description: 'بررسی از مرورگر محدود به سیاست CORS سایت مقصد است؛ روی سرور بدون محدودیت واکاوی می‌شود.',
            headingsCount: 0,
            linksCount: 0,
            wordCount: 0,
            securityHeaders: [],
            summaryExcerpt: 'نیازمند بررسی سمت سرور به دلیل سیاست CORS دامنه مقصد.',
          };
        }
      })
    );
    return {
      comparison: {
        sites,
        verdictSummary: `بررسی ${sites.length} وب‌سایت انجام و جدول مقایسه آماده شد.`,
        comparedAt: new Date().toISOString(),
      },
    } as unknown as T;
  }

  // Backup & Google Drive Sync
  if (endpoint === '/api/backup/export' && method === 'GET') {
    const agentState = getOrInitAgentState(db, currentUser.id);
    const studioState = getOrInitStudioState(agentState);
    const bundle: FullSystemBackupBundle = {
      backupVersion: '4.0.0',
      exportedAt: new Date().toISOString(),
      ownerName: studioState.config.ownerName,
      agentState,
      studioState,
      dynamicModules: getOrInitLocalModules(),
      cryptoPortfolio: getOrInitLocalCrypto(),
    };
    return { bundle } as unknown as T;
  }

  if (endpoint === '/api/backup/import' && method === 'POST') {
    const currentAgent = getOrInitAgentState(db, currentUser.id);
    assertNotEmergencyStopped(currentAgent);
    const bundle = body.bundle as Partial<FullSystemBackupBundle>;
    const key = String(currentUser.id);
    const nextAgent = bundle.agentState
      ? normalizeAgentState(bundle.agentState)
      : currentAgent;
    const healedStudio = normalizeAndHealAiStudioState(
      bundle.studioState,
      bundle.ownerName || 'رضا مددی',
      nextAgent
    );
    db.agentStates![key] = nextAgent;
    db.aiStudioStates![key] = healedStudio.state;
    if (Array.isArray(bundle.dynamicModules)) {
      db.dynamicModules![key] = bundle.dynamicModules;
    }
    if (bundle.cryptoPortfolio) {
      db.cryptoPortfolios![key] = bundle.cryptoPortfolio;
    }
    saveDb(db);
    return {
      restored: true,
      studioState: healedStudio.state,
      agentState: nextAgent,
      report: buildAgentProgressReport(nextAgent, host),
    } as unknown as T;
  }

  if (endpoint === '/api/backup/google-drive' && method === 'POST') {
    const agentState = getOrInitAgentState(db, currentUser.id);
    assertNotEmergencyStopped(agentState);
    const approved = agentState.memories.some(
      (m) => m.key === 'owner_approved_gdrive_backup'
    );
    if (!approved && agentState.policy.requireApprovalSensitiveAccess) {
      const maxId = agentState.approvals.reduce((m, a) => Math.max(m, a.id), 400);
      const approval = {
        id: maxId + 1,
        missionId: null,
        tool: 'gated_cloud_drive_backup' as const,
        payload: { target: 'google_drive' },
        title: 'درخواست مجوز مالک: ارسال پشتیبان کامل به Google Drive',
        description:
          'ارسال نسخه پشتیبان حافظه، گفتگوها و پورتفولیو به فضای ابری نیازمند تأیید مالک است.',
        category: 'sensitive_access' as const,
        impactLabel: 'انتقال داده به Google Drive مالک',
        proposedAction: 'اشتراک/آپلود فایل ZehnBartarReza-Backup.json در Google Drive',
        status: 'pending' as const,
        createdAt: new Date().toISOString(),
      };
      agentState.approvals.unshift(approval);
      db.agentStates![String(currentUser.id)] = agentState;
      saveDb(db);
      return {
        status: 'awaiting_owner_approval',
        approvalId: approval.id,
        agentState,
        report: buildAgentProgressReport(agentState, host),
      } as unknown as T;
    }

    const studioState = getOrInitStudioState(agentState);
    const bundle: FullSystemBackupBundle = {
      backupVersion: '4.0.0',
      exportedAt: new Date().toISOString(),
      ownerName: studioState.config.ownerName,
      agentState,
      studioState,
      dynamicModules: getOrInitLocalModules(),
      cryptoPortfolio: getOrInitLocalCrypto(),
    };
    return {
      status: 'ready_for_client_share',
      message:
        'مجوز مالک تأیید شد؛ فایل پشتیبان آماده ذخیره مستقیم در Google Drive گوشی شماست.',
      bundle,
    } as unknown as T;
  }

  // Hot-Swappable Dynamic Modules
  if (endpoint === '/api/modules' && method === 'GET') {
    return { modules: getOrInitLocalModules() } as unknown as T;
  }

  if (endpoint === '/api/modules/install' && method === 'POST') {
    const agentState = getOrInitAgentState(db, currentUser.id);
    const approval = requestModuleInstallApproval(agentState, {
      slug: String(body.slug || '').trim(),
      name: String(body.name || '').trim(),
      version: String(body.version || '1.0.0'),
      category: body.category || 'custom',
      description: String(body.description || ''),
      enabled: true,
      triggerPattern: String(body.triggerPattern || body.slug || ''),
      actionScript: String(body.actionScript || ''),
    });
    db.agentStates![String(currentUser.id)] = agentState;
    saveDb(db);
    return {
      status: 'awaiting_owner_approval',
      approvalId: approval.id,
      agentState,
      report: buildAgentProgressReport(agentState, host),
    } as unknown as T;
  }

  const modToggleMatch = endpoint.match(/^\/api\/modules\/([^/]+)\/toggle$/);
  if (modToggleMatch && method === 'POST') {
    const mid = decodeURIComponent(modToggleMatch[1]);
    const mods = getOrInitLocalModules();
    const found = mods.find((m) => m.id === mid || m.slug === mid);
    if (found) found.enabled = !found.enabled;
    saveDb(db);
    return { modules: mods } as unknown as T;
  }

  const modRunMatch = endpoint.match(/^\/api\/modules\/([^/]+)\/run$/);
  if (modRunMatch && method === 'POST') {
    const mid = decodeURIComponent(modRunMatch[1]);
    const agentState = getOrInitAgentState(db, currentUser.id);
    const mods = getOrInitLocalModules();
    const { module, result } = executeDynamicModule(
      mods,
      agentState,
      mid,
      body.input || {}
    );
    db.agentStates![String(currentUser.id)] = agentState;
    saveDb(db);
    return {
      module,
      result,
      modules: mods,
      report: buildAgentProgressReport(agentState, host),
    } as unknown as T;
  }

  // Crypto Quant, Backtest, Paper Trading & Tabdeal Gate
  if (endpoint === '/api/crypto/overview' && method === 'GET') {
    const rawSym = (
      searchParams.get('symbol') || 'BTCUSDT'
    ).toUpperCase() as CryptoSymbol;
    const validSyms: CryptoSymbol[] = [
      'BTCUSDT',
      'ETHUSDT',
      'SOLUSDT',
      'TONUSDT',
    ];
    const sym: CryptoSymbol = validSyms.includes(rawSym) ? rawSym : 'BTCUSDT';
    const portfolio = getOrInitLocalCrypto();
    const market = await fetchLiveCryptoMarketData(sym, portfolio.usdtIrtRate);
    portfolio.usdtIrtRate = market.usdtIrtRate;
    saveDb(db);
    const technical = computeTechnicalIndicators(
      market.candles,
      market.usdtIrtRate
    );
    const fundamental = getFundamentalAndOnChainAnalysis(sym);
    const backtest = runStrategyBacktest({
      symbol: sym,
      candles: market.candles,
      strategy: 'rsi_mean_reversion',
    });
    return {
      symbol: sym,
      dataSource: market.dataSource,
      candles: market.candles.slice(-48),
      technical,
      fundamental,
      backtest,
      portfolio,
    } as unknown as T;
  }

  if (endpoint === '/api/crypto/risk' && method === 'POST') {
    return {
      riskCalculation: calculatePositionRisk({
        accountBalanceUsdt: Number(body.accountBalanceUsdt) || 10000,
        riskPercent: Number(body.riskPercent) || 1,
        entryPrice: Number(body.entryPrice) || 96000,
        stopLossPrice: Number(body.stopLossPrice) || 93500,
        takeProfitPrice: Number(body.takeProfitPrice) || 102000,
        estimatedWinRatePercent: Number(body.estimatedWinRatePercent) || 55,
      }),
    } as unknown as T;
  }

  if (endpoint === '/api/crypto/backtest' && method === 'POST') {
    const sym = (String(body.symbol || 'BTCUSDT').toUpperCase() ||
      'BTCUSDT') as CryptoSymbol;
    const market = await fetchLiveCryptoMarketData(sym);
    return {
      dataSource: market.dataSource,
      backtest: runStrategyBacktest({
        symbol: sym,
        candles: market.candles,
        strategy:
          body.strategy === 'ema_crossover'
            ? 'ema_crossover'
            : 'rsi_mean_reversion',
        initialEquityUsdt: Number(body.initialEquityUsdt) || 1000,
        feePercentPerSide:
          body.feePercentPerSide !== undefined
            ? Number(body.feePercentPerSide)
            : 0.25,
      }),
    } as unknown as T;
  }

  if (endpoint === '/api/crypto/paper/open' && method === 'POST') {
    const agentState = getOrInitAgentState(db, currentUser.id);
    const portfolio = getOrInitLocalCrypto();
    const sym = (String(body.symbol || 'BTCUSDT').toUpperCase() ||
      'BTCUSDT') as CryptoSymbol;
    const position = openPaperTradePosition(portfolio, agentState, {
      symbol: sym,
      side: body.side === 'SHORT' ? 'SHORT' : 'LONG',
      entryPrice: Number(body.entryPrice),
      quantity: Number(body.quantity),
      stopLoss: body.stopLoss ? Number(body.stopLoss) : null,
      takeProfit: body.takeProfit ? Number(body.takeProfit) : null,
    });
    db.agentStates![String(currentUser.id)] = agentState;
    saveDb(db);
    return { position, portfolio } as unknown as T;
  }

  if (endpoint === '/api/crypto/paper/close' && method === 'POST') {
    const agentState = getOrInitAgentState(db, currentUser.id);
    const portfolio = getOrInitLocalCrypto();
    const position = closePaperTradePosition(
      portfolio,
      agentState,
      String(body.positionId || ''),
      Number(body.exitPrice)
    );
    db.agentStates![String(currentUser.id)] = agentState;
    saveDb(db);
    return { position, portfolio } as unknown as T;
  }

  if (endpoint === '/api/crypto/tabdeal/live-order' && method === 'POST') {
    const agentState = getOrInitAgentState(db, currentUser.id);
    const sym = (String(body.symbol || 'BTCUSDT').toUpperCase() ||
      'BTCUSDT') as CryptoSymbol;
    const approval = requestGatedLiveTabdealOrder(agentState, {
      symbol: sym,
      side: body.side === 'SELL' ? 'SELL' : 'BUY',
      quantity: Math.max(0.0001, Number(body.quantity) || 0.01),
      limitPriceUsdt: Math.max(0.01, Number(body.limitPriceUsdt) || 96000),
    });
    db.agentStates![String(currentUser.id)] = agentState;
    saveDb(db);
    return {
      status: 'blocked_until_owner_approval',
      message:
        'هیچ معامله واقعی بدون اجازه صریح مالک اجرا نمی‌شود. سفارش در دروازه مجوز مالک ثبت شد.',
      approvalId: approval.id,
      approval,
      agentState,
      report: buildAgentProgressReport(agentState, host),
    } as unknown as T;
  }

  throw new Error(`مسیر پشتیبانی نشده: ${endpoint}`);
}
