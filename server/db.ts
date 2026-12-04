import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { hashPassword } from './auth.js';
import type { UserProfile } from '../shared/types.js';

export function getTodayStr(offsetDays = 0): string {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + offsetDays);
  return d.toISOString().slice(0, 10);
}

export function computeLevel(xp: number): number {
  return Math.max(1, Math.floor(xp / 250) + 1);
}

export function computeRankTitle(level: number): string {
  if (level >= 15) return 'ذهن برتر افسانه‌ای';
  if (level >= 11) return 'نخبه شناختی';
  if (level >= 8) return 'استاد فراشناخت';
  if (level >= 6) return 'معمار حافظه';
  if (level >= 4) return 'کاوشگر تمرکز';
  if (level >= 2) return 'پژوهشگر ذهن';
  return 'جوینده تمرکز';
}

export const STARTER_FLASHCARDS = [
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

export const STARTER_HABITS = [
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

let dbInstance: DatabaseSync | null = null;

export function createDatabase(dbPath?: string): DatabaseSync {
  const resolvedPath =
    dbPath ||
    process.env.DB_PATH ||
    path.join(process.cwd(), 'data', 'zehnbartar.db');

  if (resolvedPath !== ':memory:') {
    const dir = path.dirname(resolvedPath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
  }

  const db = new DatabaseSync(resolvedPath);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');

  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      display_name TEXT NOT NULL,
      avatar_color TEXT NOT NULL DEFAULT '#6366f1',
      daily_goal_minutes INTEGER NOT NULL DEFAULT 30,
      xp INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS game_scores (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      game_type TEXT NOT NULL,
      score INTEGER NOT NULL,
      accuracy REAL NOT NULL DEFAULT 100,
      level_reached INTEGER NOT NULL DEFAULT 1,
      duration_seconds INTEGER NOT NULL DEFAULT 60,
      metadata TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      activity_date TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS flashcards (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      front TEXT NOT NULL,
      back TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'عمومی',
      hint TEXT NOT NULL DEFAULT '',
      box INTEGER NOT NULL DEFAULT 1,
      next_review_date TEXT NOT NULL,
      review_count INTEGER NOT NULL DEFAULT 0,
      correct_count INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS focus_sessions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      session_type TEXT NOT NULL,
      topic TEXT NOT NULL DEFAULT 'تمرکز عمیق',
      duration_minutes INTEGER NOT NULL,
      wpm INTEGER,
      comprehension INTEGER,
      activity_date TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS habits (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      title TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'توسعه فردی',
      icon TEXT NOT NULL DEFAULT 'sparkles',
      color TEXT NOT NULL DEFAULT '#6366f1',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS habit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      habit_id INTEGER NOT NULL,
      user_id INTEGER NOT NULL,
      completed_date TEXT NOT NULL,
      UNIQUE(habit_id, completed_date),
      FOREIGN KEY (habit_id) REFERENCES habits(id) ON DELETE CASCADE,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS journal_entries (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      title TEXT NOT NULL,
      content TEXT NOT NULL,
      gratitude TEXT NOT NULL DEFAULT '',
      tomorrow_goal TEXT NOT NULL DEFAULT '',
      mood INTEGER NOT NULL DEFAULT 4,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS daily_activity (
      user_id INTEGER NOT NULL,
      activity_date TEXT NOT NULL,
      xp_earned INTEGER NOT NULL DEFAULT 0,
      focus_minutes INTEGER NOT NULL DEFAULT 0,
      games_played INTEGER NOT NULL DEFAULT 0,
      cards_reviewed INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (user_id, activity_date),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS agent_states (
      user_id INTEGER PRIMARY KEY,
      state_json TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS agent_memories (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      mem_key TEXT NOT NULL,
      category TEXT NOT NULL,
      content TEXT NOT NULL,
      importance INTEGER NOT NULL DEFAULT 3,
      pinned INTEGER NOT NULL DEFAULT 0,
      recall_count INTEGER NOT NULL DEFAULT 0,
      source TEXT NOT NULL DEFAULT 'agent',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(user_id, mem_key),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS user_security_keys (
      user_id INTEGER PRIMARY KEY,
      key_version INTEGER NOT NULL DEFAULT 1,
      fingerprint TEXT NOT NULL,
      rotated_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS ai_studio_states (
      user_id INTEGER PRIMARY KEY,
      state_json TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS dynamic_modules_states (
      user_id INTEGER PRIMARY KEY,
      modules_json TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS crypto_portfolio_states (
      user_id INTEGER PRIMARY KEY,
      portfolio_json TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );
  `);

  seedInitialData(db);
  return db;
}

export function getDb(): DatabaseSync {
  if (!dbInstance) {
    dbInstance = createDatabase();
  }
  return dbInstance;
}

export function setDbForTests(db: DatabaseSync): void {
  dbInstance = db;
}

export function provisionStarterContentForUser(
  db: DatabaseSync,
  userId: number
): void {
  const today = getTodayStr(0);
  const insertCard = db.prepare(`
    INSERT INTO flashcards (user_id, front, back, category, hint, box, next_review_date)
    VALUES (?, ?, ?, ?, ?, 1, ?)
  `);
  for (const card of STARTER_FLASHCARDS) {
    insertCard.run(userId, card.front, card.back, card.category, card.hint, today);
  }

  const insertHabit = db.prepare(`
    INSERT INTO habits (user_id, title, category, icon, color)
    VALUES (?, ?, ?, ?, ?)
  `);
  for (const habit of STARTER_HABITS) {
    insertHabit.run(userId, habit.title, habit.category, habit.icon, habit.color);
  }
}

export function recordDailyActivity(
  db: DatabaseSync,
  userId: number,
  deltas: {
    xp?: number;
    focusMinutes?: number;
    gamesPlayed?: number;
    cardsReviewed?: number;
  },
  dateOverride?: string
): void {
  const dateStr = dateOverride || getTodayStr(0);
  const xp = deltas.xp ?? 0;
  const focus = deltas.focusMinutes ?? 0;
  const games = deltas.gamesPlayed ?? 0;
  const cards = deltas.cardsReviewed ?? 0;

  db.prepare(`
    INSERT INTO daily_activity (user_id, activity_date, xp_earned, focus_minutes, games_played, cards_reviewed)
    VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(user_id, activity_date) DO UPDATE SET
      xp_earned = xp_earned + excluded.xp_earned,
      focus_minutes = focus_minutes + excluded.focus_minutes,
      games_played = games_played + excluded.games_played,
      cards_reviewed = cards_reviewed + excluded.cards_reviewed
  `).run(userId, dateStr, xp, focus, games, cards);

  if (xp > 0) {
    db.prepare(`UPDATE users SET xp = xp + ? WHERE id = ?`).run(xp, userId);
  }
}

export function calculateUserStreak(db: DatabaseSync, userId: number): number {
  const rows = db
    .prepare(
      `SELECT activity_date FROM daily_activity
       WHERE user_id = ? AND (xp_earned > 0 OR focus_minutes > 0 OR games_played > 0 OR cards_reviewed > 0)
       ORDER BY activity_date DESC`
    )
    .all(userId) as { activity_date: string }[];

  if (rows.length === 0) return 0;
  const activeDates = new Set(rows.map((r) => r.activity_date));
  const today = getTodayStr(0);
  const yesterday = getTodayStr(-1);

  if (!activeDates.has(today) && !activeDates.has(yesterday)) {
    return 0;
  }

  let streak = 0;
  let cursorOffset = activeDates.has(today) ? 0 : -1;
  while (activeDates.has(getTodayStr(cursorOffset))) {
    streak++;
    cursorOffset--;
  }
  return streak;
}

export function getUserProfileById(
  db: DatabaseSync,
  userId: number
): UserProfile | null {
  const row = db
    .prepare(
      `SELECT id, username, display_name, avatar_color, daily_goal_minutes, xp, created_at
       FROM users WHERE id = ?`
    )
    .get(userId) as
    | {
        id: number;
        username: string;
        display_name: string;
        avatar_color: string;
        daily_goal_minutes: number;
        xp: number;
        created_at: string;
      }
    | undefined;

  if (!row) return null;
  const level = computeLevel(row.xp);
  return {
    id: row.id,
    username: row.username,
    displayName: row.display_name,
    avatarColor: row.avatar_color,
    dailyGoalMinutes: row.daily_goal_minutes,
    xp: row.xp,
    level,
    rankTitle: computeRankTitle(level),
    streakDays: calculateUserStreak(db, row.id),
    createdAt: row.created_at,
  };
}

function seedInitialData(db: DatabaseSync): void {
  const existing = db
    .prepare(`SELECT COUNT(*) as cnt FROM users`)
    .get() as { cnt: number };
  if (existing.cnt > 0) return;

  // Create Demo User ("reza_demo") + Community Leaderboard Members
  const insertUser = db.prepare(`
    INSERT INTO users (username, password_hash, display_name, avatar_color, daily_goal_minutes, xp)
    VALUES (?, ?, ?, ?, ?, ?)
  `);

  const demoResult = insertUser.run(
    'demo',
    hashPassword('demo1234'),
    'رضا — کاوشگر ذهن برتر',
    '#6366f1',
    45,
    0
  );
  const demoId = Number(demoResult.lastInsertRowid);

  provisionStarterContentForUser(db, demoId);

  // Advance a few flashcards into higher boxes so Leitner visualization looks alive while keeping 5 due today
  const demoCards = db
    .prepare(`SELECT id FROM flashcards WHERE user_id = ? ORDER BY id ASC`)
    .all(demoId) as { id: number }[];
  if (demoCards.length >= 8) {
    db.prepare(
      `UPDATE flashcards SET box = 3, review_count = 4, correct_count = 4, next_review_date = ? WHERE id = ?`
    ).run(getTodayStr(2), demoCards[0].id);
    db.prepare(
      `UPDATE flashcards SET box = 2, review_count = 2, correct_count = 2, next_review_date = ? WHERE id = ?`
    ).run(getTodayStr(1), demoCards[1].id);
    db.prepare(
      `UPDATE flashcards SET box = 4, review_count = 5, correct_count = 5, next_review_date = ? WHERE id = ?`
    ).run(getTodayStr(5), demoCards[2].id);
  }

  // Seed 7 days of realistic history for Demo User
  const sampleGames: Array<{
    offset: number;
    gameType: string;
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

  const insertScore = db.prepare(`
    INSERT INTO game_scores (user_id, game_type, score, accuracy, level_reached, duration_seconds, activity_date)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);

  for (const g of sampleGames) {
    const dStr = getTodayStr(g.offset);
    insertScore.run(demoId, g.gameType, g.score, g.accuracy, g.level, g.duration, dStr);
    recordDailyActivity(
      db,
      demoId,
      { xp: Math.round(g.score / 10) + 35, gamesPlayed: 1, cardsReviewed: 3 },
      dStr
    );
  }

  // Seed focus & speed reading sessions for Demo User
  const insertFocus = db.prepare(`
    INSERT INTO focus_sessions (user_id, session_type, topic, duration_minutes, wpm, comprehension, activity_date)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);
  const focusHistory = [
    { offset: -5, type: 'pomodoro', topic: 'مطالعه عمیق معماری نرم‌افزار', mins: 25, wpm: null, comp: null },
    { offset: -4, type: 'speed_reading', topic: 'تمرین تندخوانی نوروپلاستیسیته', mins: 10, wpm: 340, comp: 85 },
    { offset: -3, type: 'deep_work', topic: 'حل مسائل الگوریتمی', mins: 50, wpm: null, comp: null },
    { offset: -2, type: 'pomodoro', topic: 'مرور جعبه لیتنر و یادداشت‌برداری', mins: 25, wpm: null, comp: null },
    { offset: -1, type: 'speed_reading', topic: 'تمرین تندخوانی تمرکز عمیق', mins: 12, wpm: 410, comp: 90 },
    { offset: 0, type: 'pomodoro', topic: 'برنامه‌ریزی و تمرکز صبحگاهی', mins: 25, wpm: null, comp: null },
  ];
  for (const f of focusHistory) {
    const dStr = getTodayStr(f.offset);
    insertFocus.run(demoId, f.type, f.topic, f.mins, f.wpm, f.comp, dStr);
    recordDailyActivity(
      db,
      demoId,
      { xp: f.mins * 2, focusMinutes: f.mins },
      dStr
    );
  }

  // Seed habit completions for last few days
  const demoHabits = db
    .prepare(`SELECT id FROM habits WHERE user_id = ?`)
    .all(demoId) as { id: number }[];
  const insertHabitLog = db.prepare(`
    INSERT OR IGNORE INTO habit_logs (habit_id, user_id, completed_date)
    VALUES (?, ?, ?)
  `);
  for (let offset = -4; offset <= -1; offset++) {
    for (const h of demoHabits) {
      insertHabitLog.run(h.id, demoId, getTodayStr(offset));
    }
  }
  if (demoHabits.length >= 2) {
    insertHabitLog.run(demoHabits[0].id, demoId, getTodayStr(0));
    insertHabitLog.run(demoHabits[1].id, demoId, getTodayStr(0));
  }

  // Seed 2 inspiring journal entries
  const insertJournal = db.prepare(`
    INSERT INTO journal_entries (user_id, title, content, gratitude, tomorrow_goal, mood)
    VALUES (?, ?, ?, ?, ?, ?)
  `);
  insertJournal.run(
    demoId,
    'شروع طوفانی تمرینات شناختی',
    'امروز تمرکزم در بازی استروپ رنگی و ماتریس حافظه خیلی بهتر از هفته قبل بود. حذف اعلان‌های گوشی هنگام پومودورو تاثیر فوق‌العاده‌ای روی آرامش ذهنم گذاشت.',
    'سپاسگزارم بابت سلامتی، ذهن کنجکاو و فرصت یادگیری روزانه.',
    'رسیدن به سرعت ۴۵۰ کلمه بر دقیقه در تندخوانی و تکمیل همه کارت‌های لیتنر',
    5
  );

  // Seed community competitors for Leaderboard
  const communityMembers = [
    { username: 'sara_mind', name: 'سارا احمدی', color: '#ec4899', xp: 2480, best: 4920 },
    { username: 'kaveh_iq', name: 'کاوه رادمنش', color: '#10b981', xp: 1960, best: 4310 },
    { username: 'niki_focus', name: 'نیکی فرهمند', color: '#f59e0b', xp: 1420, best: 3650 },
    { username: 'arman_neuro', name: 'آرمان پارسا', color: '#06b6d4', xp: 980, best: 2890 },
  ];

  for (const m of communityMembers) {
    const res = insertUser.run(
      m.username,
      hashPassword('community1234'),
      m.name,
      m.color,
      30,
      m.xp
    );
    const uid = Number(res.lastInsertRowid);
    insertScore.run(uid, 'memory_matrix', Math.round(m.best * 0.28), 94, 6, 55, getTodayStr(-1));
    insertScore.run(uid, 'speed_math', Math.round(m.best * 0.25), 92, 5, 60, getTodayStr(-1));
    insertScore.run(uid, 'color_stroop', Math.round(m.best * 0.24), 95, 6, 45, getTodayStr(0));
    insertScore.run(uid, 'schulte_table', Math.round(m.best * 0.23), 97, 5, 30, getTodayStr(0));
  }
}
