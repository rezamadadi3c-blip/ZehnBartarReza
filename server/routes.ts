import { Router, type Response } from 'express';
import crypto from 'node:crypto';
import {
  getDb,
  getTodayStr,
  getUserProfileById,
  provisionStarterContentForUser,
  recordDailyActivity,
  computeLevel,
  computeRankTitle,
} from './db.js';
import {
  hashPassword,
  verifyPassword,
  signToken,
  requireAuth,
  type AuthenticatedRequest,
} from './auth.js';
import type {
  AgentMemoryCategory,
  AgentMemoryItem,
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
  WebSearchMode,
} from '../shared/types.js';
import {
  type AgentHostAdapter,
  EmergencyStopActiveError,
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
} from '../shared/agentEngine.js';
import {
  createDefaultAiStudioState,
  normalizeAndHealAiStudioState,
  processRezaAiChatTurn,
} from '../shared/aiStudioEngine.js';
import { probeTorSocks5 } from './socks5.js';
import {
  type WebSearchTestOverrides,
  callOptionalExternalLlm,
  executeServerWebSearch,
  getServerProviderStatus,
  inspectAndCompareSites,
} from './webSearch.js';
import { analyzeAttachmentPayload } from '../shared/documentAnalyzer.js';
import {
  applyApprovedModuleInstall,
  createStarterDynamicModules,
  executeDynamicModule,
  requestModuleInstallApproval,
} from '../shared/moduleRegistry.js';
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
} from '../shared/cryptoEngine.js';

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

export function createApiRouter(options?: {
  searchOverrides?: WebSearchTestOverrides;
}): Router {
  const router = Router();

  router.get('/health', (_req, res) => {
    res.json({ status: 'ok', app: 'ZehnBartarReza', timestamp: new Date().toISOString() });
  });

  // Auth: Register
  router.post('/auth/register', (req, res) => {
    const db = getDb();
    const { username, password, displayName, avatarColor } = req.body ?? {};
    const cleanUsername = String(username || '').trim().toLowerCase();
    const cleanName = String(displayName || '').trim();
    const rawPass = String(password || '');

    if (!cleanUsername || cleanUsername.length < 3) {
      res.status(400).json({ error: 'نام کاربری باید حداقل ۳ کاراکتر باشد.' });
      return;
    }
    if (!/^[a-z0-9_.-]+$/.test(cleanUsername)) {
      res.status(400).json({ error: 'نام کاربری فقط می‌تواند شامل حروف انگلیسی، اعداد و زیرخط باشد.' });
      return;
    }
    if (rawPass.length < 4) {
      res.status(400).json({ error: 'رمز عبور باید حداقل ۴ کاراکتر باشد.' });
      return;
    }
    if (!cleanName) {
      res.status(400).json({ error: 'لطفاً نام نمایشی خود را وارد کنید.' });
      return;
    }

    const exists = db
      .prepare(`SELECT id FROM users WHERE username = ?`)
      .get(cleanUsername);
    if (exists) {
      res.status(409).json({ error: 'این نام کاربری قبلاً ثبت شده است.' });
      return;
    }

    const color = typeof avatarColor === 'string' && avatarColor.startsWith('#')
      ? avatarColor
      : '#6366f1';

    const insertRes = db
      .prepare(
        `INSERT INTO users (username, password_hash, display_name, avatar_color, daily_goal_minutes, xp)
         VALUES (?, ?, ?, ?, 30, 50)`
      )
      .run(cleanUsername, hashPassword(rawPass), cleanName, color);

    const userId = Number(insertRes.lastInsertRowid);
    provisionStarterContentForUser(db, userId);
    recordDailyActivity(db, userId, { xp: 0 });

    const user = getUserProfileById(db, userId)!;
    const token = signToken(user.id, user.username);
    res.status(201).json({ token, user });
  });

  // Auth: Login
  router.post('/auth/login', (req, res) => {
    const db = getDb();
    const cleanUsername = String(req.body?.username || '').trim().toLowerCase();
    const rawPass = String(req.body?.password || '');

    const row = db
      .prepare(`SELECT id, username, password_hash FROM users WHERE username = ?`)
      .get(cleanUsername) as
      | { id: number; username: string; password_hash: string }
      | undefined;

    if (!row || !verifyPassword(rawPass, row.password_hash)) {
      res.status(401).json({ error: 'نام کاربری یا رمز عبور نادرست است.' });
      return;
    }

    const user = getUserProfileById(db, row.id)!;
    const token = signToken(user.id, user.username);
    res.json({ token, user });
  });

  // Auth: Instant Demo Login
  router.post('/auth/demo', (_req, res) => {
    const db = getDb();
    const row = db
      .prepare(`SELECT id, username FROM users WHERE username = 'demo'`)
      .get() as { id: number; username: string } | undefined;

    if (!row) {
      res.status(404).json({ error: 'حساب نمونه یافت نشد.' });
      return;
    }
    const user = getUserProfileById(db, row.id)!;
    const token = signToken(user.id, user.username);
    res.json({ token, user });
  });

  // Auth: Current User
  router.get('/auth/me', requireAuth, (req: AuthenticatedRequest, res) => {
    const db = getDb();
    const user = getUserProfileById(db, req.user!.userId);
    if (!user) {
      res.status(404).json({ error: 'کاربر یافت نشد.' });
      return;
    }
    res.json({ user });
  });

  // Auth: Update Profile
  router.put('/auth/profile', requireAuth, (req: AuthenticatedRequest, res) => {
    const db = getDb();
    const userId = req.user!.userId;
    const { displayName, avatarColor, dailyGoalMinutes } = req.body ?? {};

    const current = getUserProfileById(db, userId);
    if (!current) {
      res.status(404).json({ error: 'کاربر یافت نشد.' });
      return;
    }

    const nextName = String(displayName || current.displayName).trim() || current.displayName;
    const nextColor =
      typeof avatarColor === 'string' && avatarColor.startsWith('#')
        ? avatarColor
        : current.avatarColor;
    const nextGoal = Math.max(
      10,
      Math.min(240, Number(dailyGoalMinutes) || current.dailyGoalMinutes)
    );

    db.prepare(
      `UPDATE users SET display_name = ?, avatar_color = ?, daily_goal_minutes = ? WHERE id = ?`
    ).run(nextName, nextColor, nextGoal, userId);

    res.json({ user: getUserProfileById(db, userId)! });
  });

  // Helper to build leaderboard
  function buildLeaderboard(): LeaderboardEntry[] {
    const db = getDb();
    const rows = db
      .prepare(
        `SELECT u.id, u.username, u.display_name, u.avatar_color, u.xp,
                COALESCE((
                  SELECT SUM(max_score) FROM (
                    SELECT MAX(score) as max_score
                    FROM game_scores gs
                    WHERE gs.user_id = u.id
                    GROUP BY gs.game_type
                  )
                ), 0) as best_total
         FROM users u
         ORDER BY u.xp DESC, best_total DESC
         LIMIT 15`
      )
      .all() as Array<{
      id: number;
      username: string;
      display_name: string;
      avatar_color: string;
      xp: number;
      best_total: number;
    }>;

    return rows.map((r) => {
      const lvl = computeLevel(r.xp);
      return {
        userId: r.id,
        username: r.username,
        displayName: r.display_name,
        avatarColor: r.avatar_color,
        xp: r.xp,
        level: lvl,
        rankTitle: computeRankTitle(lvl),
        bestTotalScore: Number(r.best_total || 0),
      };
    });
  }

  // Dashboard summary
  router.get('/dashboard', requireAuth, (req: AuthenticatedRequest, res) => {
    const db = getDb();
    const userId = req.user!.userId;
    const user = getUserProfileById(db, userId);
    if (!user) {
      res.status(404).json({ error: 'کاربر یافت نشد.' });
      return;
    }

    const today = getTodayStr(0);

    // Game summaries
    const summaryRows = db
      .prepare(
        `SELECT game_type,
                MAX(score) as best_score,
                ROUND(AVG(score)) as avg_score,
                COUNT(*) as play_count,
                ROUND(AVG(accuracy), 1) as avg_accuracy,
                MAX(created_at) as last_played_at
         FROM game_scores
         WHERE user_id = ?
         GROUP BY game_type`
      )
      .all(userId) as Array<{
      game_type: GameType;
      best_score: number;
      avg_score: number;
      play_count: number;
      avg_accuracy: number;
      last_played_at: string;
    }>;

    const summaryMap = new Map<GameType, GameStatsSummary>();
    for (const r of summaryRows) {
      summaryMap.set(r.game_type, {
        gameType: r.game_type,
        bestScore: Number(r.best_score || 0),
        avgScore: Number(r.avg_score || 0),
        playCount: Number(r.play_count || 0),
        avgAccuracy: Number(r.avg_accuracy || 0),
        lastPlayedAt: r.last_played_at,
      });
    }

    const gameSummaries: GameStatsSummary[] = VALID_GAMES.map(
      (gt) =>
        summaryMap.get(gt) || {
          gameType: gt,
          bestScore: 0,
          avgScore: 0,
          playCount: 0,
          avgAccuracy: 0,
          lastPlayedAt: null,
        }
    );

    // Recent scores
    const recentScoreRows = db
      .prepare(
        `SELECT id, user_id, game_type, score, accuracy, level_reached, duration_seconds, metadata, created_at
         FROM game_scores
         WHERE user_id = ?
         ORDER BY id DESC
         LIMIT 8`
      )
      .all(userId) as Array<{
      id: number;
      user_id: number;
      game_type: GameType;
      score: number;
      accuracy: number;
      level_reached: number;
      duration_seconds: number;
      metadata: string | null;
      created_at: string;
    }>;

    const recentScores: GameScoreRecord[] = recentScoreRows.map((r) => ({
      id: r.id,
      userId: r.user_id,
      gameType: r.game_type,
      score: r.score,
      accuracy: r.accuracy,
      levelReached: r.level_reached,
      durationSeconds: r.duration_seconds,
      metadata: r.metadata || undefined,
      createdAt: r.created_at,
    }));

    // Due flashcards
    const dueRow = db
      .prepare(
        `SELECT COUNT(*) as cnt FROM flashcards WHERE user_id = ? AND next_review_date <= ?`
      )
      .get(userId, today) as { cnt: number };

    const masteredCardsRow = db
      .prepare(
        `SELECT COUNT(*) as cnt, COALESCE(SUM(review_count), 0) as reviews FROM flashcards WHERE user_id = ? AND box >= 2`
      )
      .get(userId) as { cnt: number; reviews: number };

    // Habits status today
    const totalHabitsRow = db
      .prepare(`SELECT COUNT(*) as cnt FROM habits WHERE user_id = ?`)
      .get(userId) as { cnt: number };
    const completedHabitsRow = db
      .prepare(
        `SELECT COUNT(*) as cnt FROM habit_logs WHERE user_id = ? AND completed_date = ?`
      )
      .get(userId, today) as { cnt: number };

    // Focus & Speed Reading metrics
    const todayFocusRow = db
      .prepare(
        `SELECT COALESCE(SUM(duration_minutes), 0) as mins FROM focus_sessions WHERE user_id = ? AND activity_date = ?`
      )
      .get(userId, today) as { mins: number };
    const totalFocusRow = db
      .prepare(
        `SELECT COALESCE(SUM(duration_minutes), 0) as mins FROM focus_sessions WHERE user_id = ?`
      )
      .get(userId) as { mins: number };
    const bestWpmRow = db
      .prepare(
        `SELECT COALESCE(MAX(wpm), 0) as best_wpm FROM focus_sessions WHERE user_id = ? AND wpm IS NOT NULL`
      )
      .get(userId) as { best_wpm: number };

    // 14-day trend
    const start14 = getTodayStr(-13);
    const activityRows = db
      .prepare(
        `SELECT activity_date, xp_earned, focus_minutes, games_played, cards_reviewed
         FROM daily_activity
         WHERE user_id = ? AND activity_date >= ?`
      )
      .all(userId, start14) as Array<{
      activity_date: string;
      xp_earned: number;
      focus_minutes: number;
      games_played: number;
      cards_reviewed: number;
    }>;
    const activityMap = new Map(activityRows.map((a) => [a.activity_date, a]));

    const trend14Days: DailyTrendPoint[] = [];
    for (let offset = -13; offset <= 0; offset++) {
      const dStr = getTodayStr(offset);
      const found = activityMap.get(dStr);
      trend14Days.push({
        date: dStr,
        xpEarned: found ? Number(found.xp_earned) : 0,
        focusMinutes: found ? Number(found.focus_minutes) : 0,
        gamesPlayed: found ? Number(found.games_played) : 0,
        cardsReviewed: found ? Number(found.cards_reviewed) : 0,
      });
    }

    const todayActivity = activityMap.get(today) || {
      xp_earned: 0,
      focus_minutes: 0,
      games_played: 0,
      cards_reviewed: 0,
    };

    // Compute Cognitive Radar (0..100 normalized per cognitive domain)
    const clamp100 = (val: number) => Math.max(18, Math.min(100, Math.round(val)));
    const memBest = summaryMap.get('memory_matrix')?.bestScore || 0;
    const seqBest = summaryMap.get('sequence_recall')?.bestScore || 0;
    const nbackBest = summaryMap.get('n_back')?.bestScore || 0;
    const stroopBest = summaryMap.get('color_stroop')?.bestScore || 0;
    const schulteBest = summaryMap.get('schulte_table')?.bestScore || 0;
    const mathBest = summaryMap.get('speed_math')?.bestScore || 0;
    const bestWpm = Number(bestWpmRow.best_wpm || 0);

    const memoryScore = clamp100(
      22 + (Math.max(memBest, seqBest) / 1200) * 48 + (nbackBest / 1000) * 30
    );
    const focusScore = clamp100(
      24 + (stroopBest / 1100) * 46 + Math.min(30, Number(totalFocusRow.mins) / 6)
    );
    const speedScore = clamp100(22 + (schulteBest / 1000) * 52 + (stroopBest / 1200) * 26);
    const mathScore = clamp100(20 + (mathBest / 1150) * 80);
    const readingScore = clamp100(
      22 +
        (bestWpm > 0 ? Math.min(55, (bestWpm / 550) * 55) : 0) +
        Math.min(23, Number(masteredCardsRow.cnt) * 4)
    );
    const habitRatio =
      totalHabitsRow.cnt > 0 ? completedHabitsRow.cnt / totalHabitsRow.cnt : 0;
    const disciplineScore = clamp100(
      25 + Math.min(45, user.streakDays * 7) + habitRatio * 30
    );

    const overallIndex = Math.round(
      (memoryScore + focusScore + speedScore + mathScore + readingScore + disciplineScore) /
        6
    );

    const radar: CognitiveRadar = {
      memory: memoryScore,
      focus: focusScore,
      speed: speedScore,
      math: mathScore,
      reading: readingScore,
      discipline: disciplineScore,
      overallIndex,
    };

    const dailyQuests: DailyQuest[] = [
      {
        id: 'quest_focus',
        title: 'کار عمیق: ۲۵ دقیقه تمرکز متمرکز',
        description: 'یک جلسه پومودورو یا تمرین تنفس و تمرکز را به پایان برسانید.',
        completed: Number(todayFocusRow.mins) >= 25,
        progress: Math.min(25, Number(todayFocusRow.mins)),
        target: 25,
        xpReward: 60,
        targetTab: 'focus',
      },
      {
        id: 'quest_leitner',
        title: 'مرور هوشمند: ۵ کارت جعبه لیتنر',
        description: 'کارت‌های سررسید امروز خود را در سیستم لیتنر مرور کنید.',
        completed:
          Number(todayActivity.cards_reviewed) >= 5 || Number(dueRow.cnt) === 0,
        progress:
          Number(dueRow.cnt) === 0
            ? 5
            : Math.min(5, Number(todayActivity.cards_reviewed)),
        target: 5,
        xpReward: 50,
        targetTab: 'study',
      },
      {
        id: 'quest_habits',
        title: 'نظم شخصی: تکمیل ۳ عادت روزانه',
        description: 'عادت‌های کلیدی امروز را اجرا و در ردیاب ثبت کنید.',
        completed: Number(completedHabitsRow.cnt) >= Math.min(3, Math.max(1, totalHabitsRow.cnt)),
        progress: Math.min(3, Number(completedHabitsRow.cnt)),
        target: Math.min(3, Math.max(1, totalHabitsRow.cnt)),
        xpReward: 45,
        targetTab: 'growth',
      },
    ];

    const agentState = loadUserAgentState(userId);
    const pendingAgentApprovalsCount = agentState.approvals.filter(
      (a) => a.status === 'pending'
    ).length;

    const payload: DashboardData = {
      user,
      radar,
      gameSummaries,
      recentScores,
      trend14Days,
      dailyQuests,
      dueFlashcardsCount: Number(dueRow.cnt),
      completedHabitsToday: Number(completedHabitsRow.cnt),
      totalHabitsCount: Number(totalHabitsRow.cnt),
      todayFocusMinutes: Number(todayFocusRow.mins),
      bestSpeedReadingWpm: bestWpm,
      pendingAgentApprovalsCount,
      agentQuickStatus: buildAgentQuickStatus(agentState),
      leaderboard: buildLeaderboard(),
    };

    res.json(payload);
  });

  // Games: Submit Score
  router.post('/games/score', requireAuth, (req: AuthenticatedRequest, res) => {
    const db = getDb();
    const userId = req.user!.userId;
    const { gameType, score, accuracy, levelReached, durationSeconds, metadata } =
      req.body ?? {};

    if (!VALID_GAMES.includes(gameType)) {
      res.status(400).json({ error: 'نوع بازی معتبر نیست.' });
      return;
    }

    const cleanScore = Math.max(0, Math.min(50000, Math.round(Number(score) || 0)));
    const cleanAccuracy = Math.max(
      0,
      Math.min(100, Math.round((Number(accuracy) || 0) * 10) / 10)
    );
    const cleanLevel = Math.max(1, Math.min(50, Math.round(Number(levelReached) || 1)));
    const cleanDuration = Math.max(
      5,
      Math.min(3600, Math.round(Number(durationSeconds) || 60))
    );

    const prevBestRow = db
      .prepare(
        `SELECT COALESCE(MAX(score), 0) as best FROM game_scores WHERE user_id = ? AND game_type = ?`
      )
      .get(userId, gameType) as { best: number };
    const isNewRecord = cleanScore > Number(prevBestRow.best);

    const today = getTodayStr(0);
    const insertRes = db
      .prepare(
        `INSERT INTO game_scores (user_id, game_type, score, accuracy, level_reached, duration_seconds, metadata, activity_date)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        userId,
        gameType,
        cleanScore,
        cleanAccuracy,
        cleanLevel,
        cleanDuration,
        metadata ? JSON.stringify(metadata) : null,
        today
      );

    const xpEarned =
      Math.max(15, Math.round(cleanScore / 12)) + (isNewRecord ? 35 : 10);
    recordDailyActivity(db, userId, { xp: xpEarned, gamesPlayed: 1 }, today);

    res.status(201).json({
      id: Number(insertRes.lastInsertRowid),
      xpEarned,
      isNewRecord,
      user: getUserProfileById(db, userId)!,
    });
  });

  // Games: History
  router.get('/games/history', requireAuth, (req: AuthenticatedRequest, res) => {
    const db = getDb();
    const userId = req.user!.userId;
    const rows = db
      .prepare(
        `SELECT id, user_id, game_type, score, accuracy, level_reached, duration_seconds, created_at
         FROM game_scores WHERE user_id = ? ORDER BY id DESC LIMIT 30`
      )
      .all(userId) as Array<{
      id: number;
      user_id: number;
      game_type: GameType;
      score: number;
      accuracy: number;
      level_reached: number;
      duration_seconds: number;
      created_at: string;
    }>;

    res.json({
      scores: rows.map((r) => ({
        id: r.id,
        userId: r.user_id,
        gameType: r.game_type,
        score: r.score,
        accuracy: r.accuracy,
        levelReached: r.level_reached,
        durationSeconds: r.duration_seconds,
        createdAt: r.created_at,
      })),
    });
  });

  // Games: Leaderboard
  router.get('/games/leaderboard', requireAuth, (_req, res) => {
    res.json({ leaderboard: buildLeaderboard() });
  });

  // Flashcards (Leitner System)
  router.get('/flashcards', requireAuth, (req: AuthenticatedRequest, res) => {
    const db = getDb();
    const userId = req.user!.userId;
    const today = getTodayStr(0);

    const rows = db
      .prepare(
        `SELECT id, user_id, front, back, category, hint, box, next_review_date, review_count, correct_count, created_at
         FROM flashcards
         WHERE user_id = ?
         ORDER BY next_review_date ASC, box ASC, id DESC`
      )
      .all(userId) as Array<{
      id: number;
      user_id: number;
      front: string;
      back: string;
      category: string;
      hint: string;
      box: number;
      next_review_date: string;
      review_count: number;
      correct_count: number;
      created_at: string;
    }>;

    const cards: Flashcard[] = rows.map((r) => ({
      id: r.id,
      userId: r.user_id,
      front: r.front,
      back: r.back,
      category: r.category,
      hint: r.hint,
      box: r.box,
      nextReviewDate: r.next_review_date,
      reviewCount: r.review_count,
      correctCount: r.correct_count,
      isDue: r.next_review_date <= today,
      createdAt: r.created_at,
    }));

    res.json({ cards });
  });

  router.post('/flashcards', requireAuth, (req: AuthenticatedRequest, res) => {
    const db = getDb();
    const userId = req.user!.userId;
    const front = String(req.body?.front || '').trim();
    const back = String(req.body?.back || '').trim();
    const category = String(req.body?.category || 'عمومی').trim() || 'عمومی';
    const hint = String(req.body?.hint || '').trim();

    if (!front || !back) {
      res.status(400).json({ error: 'متن روی کارت و پشت کارت الزامی است.' });
      return;
    }

    const today = getTodayStr(0);
    const result = db
      .prepare(
        `INSERT INTO flashcards (user_id, front, back, category, hint, box, next_review_date)
         VALUES (?, ?, ?, ?, ?, 1, ?)`
      )
      .run(userId, front, back, category, hint, today);

    recordDailyActivity(db, userId, { xp: 10 }, today);

    const card: Flashcard = {
      id: Number(result.lastInsertRowid),
      userId,
      front,
      back,
      category,
      hint,
      box: 1,
      nextReviewDate: today,
      reviewCount: 0,
      correctCount: 0,
      isDue: true,
      createdAt: new Date().toISOString(),
    };

    res.status(201).json({ card });
  });

  router.post(
    '/flashcards/:id/review',
    requireAuth,
    (req: AuthenticatedRequest, res) => {
      const db = getDb();
      const userId = req.user!.userId;
      const cardId = Number(req.params.id);
      const remembered = Boolean(req.body?.remembered);

      const existing = db
        .prepare(`SELECT id, box, review_count, correct_count FROM flashcards WHERE id = ? AND user_id = ?`)
        .get(cardId, userId) as
        | { id: number; box: number; review_count: number; correct_count: number }
        | undefined;

      if (!existing) {
        res.status(404).json({ error: 'کارت مورد نظر یافت نشد.' });
        return;
      }

      const nextBox = remembered ? Math.min(5, existing.box + 1) : 1;
      const intervalDays = remembered ? LEITNER_INTERVAL_DAYS[nextBox] || 1 : 0;
      const nextReviewDate = remembered ? getTodayStr(intervalDays) : getTodayStr(0);

      db.prepare(
        `UPDATE flashcards
         SET box = ?,
             next_review_date = ?,
             review_count = review_count + 1,
             correct_count = correct_count + ?
         WHERE id = ? AND user_id = ?`
      ).run(nextBox, nextReviewDate, remembered ? 1 : 0, cardId, userId);

      const xpEarned = remembered ? 12 : 4;
      recordDailyActivity(db, userId, { xp: xpEarned, cardsReviewed: 1 });

      res.json({
        box: nextBox,
        nextReviewDate,
        xpEarned,
        user: getUserProfileById(db, userId)!,
      });
    }
  );

  router.delete(
    '/flashcards/:id',
    requireAuth,
    (req: AuthenticatedRequest, res) => {
      const db = getDb();
      const userId = req.user!.userId;
      const cardId = Number(req.params.id);
      db.prepare(`DELETE FROM flashcards WHERE id = ? AND user_id = ?`).run(
        cardId,
        userId
      );
      res.json({ deleted: true });
    }
  );

  // Focus & Speed Reading Sessions
  router.get('/focus/sessions', requireAuth, (req: AuthenticatedRequest, res) => {
    const db = getDb();
    const userId = req.user!.userId;
    const rows = db
      .prepare(
        `SELECT id, user_id, session_type, topic, duration_minutes, wpm, comprehension, created_at
         FROM focus_sessions
         WHERE user_id = ?
         ORDER BY id DESC
         LIMIT 25`
      )
      .all(userId) as Array<{
      id: number;
      user_id: number;
      session_type: FocusSessionRecord['sessionType'];
      topic: string;
      duration_minutes: number;
      wpm: number | null;
      comprehension: number | null;
      created_at: string;
    }>;

    res.json({
      sessions: rows.map((r) => ({
        id: r.id,
        userId: r.user_id,
        sessionType: r.session_type,
        topic: r.topic,
        durationMinutes: r.duration_minutes,
        wpm: r.wpm,
        comprehension: r.comprehension,
        createdAt: r.created_at,
      })),
    });
  });

  router.post('/focus/sessions', requireAuth, (req: AuthenticatedRequest, res) => {
    const db = getDb();
    const userId = req.user!.userId;
    const validTypes = ['pomodoro', 'deep_work', 'breathing', 'speed_reading'];
    const sessionType = validTypes.includes(req.body?.sessionType)
      ? req.body.sessionType
      : 'pomodoro';
    const topic = String(req.body?.topic || 'تمرکز عمیق').trim() || 'تمرکز عمیق';
    const durationMinutes = Math.max(
      1,
      Math.min(240, Math.round(Number(req.body?.durationMinutes) || 25))
    );
    const wpm = req.body?.wpm ? Math.round(Number(req.body.wpm)) : null;
    const comprehension =
      req.body?.comprehension !== undefined && req.body?.comprehension !== null
        ? Math.round(Number(req.body.comprehension))
        : null;

    const today = getTodayStr(0);
    const result = db
      .prepare(
        `INSERT INTO focus_sessions (user_id, session_type, topic, duration_minutes, wpm, comprehension, activity_date)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .run(userId, sessionType, topic, durationMinutes, wpm, comprehension, today);

    const xpEarned =
      sessionType === 'speed_reading'
        ? 35 + Math.round((wpm || 250) / 20)
        : Math.max(15, durationMinutes * 2);

    recordDailyActivity(
      db,
      userId,
      { xp: xpEarned, focusMinutes: durationMinutes },
      today
    );

    res.status(201).json({
      id: Number(result.lastInsertRowid),
      xpEarned,
      user: getUserProfileById(db, userId)!,
    });
  });

  // Habits
  router.get('/habits', requireAuth, (req: AuthenticatedRequest, res) => {
    const db = getDb();
    const userId = req.user!.userId;
    const today = getTodayStr(0);

    const habitRows = db
      .prepare(
        `SELECT id, user_id, title, category, icon, color, created_at
         FROM habits WHERE user_id = ? ORDER BY id ASC`
      )
      .all(userId) as Array<{
      id: number;
      user_id: number;
      title: string;
      category: string;
      icon: string;
      color: string;
      created_at: string;
    }>;

    const logRows = db
      .prepare(
        `SELECT habit_id, completed_date FROM habit_logs WHERE user_id = ? ORDER BY completed_date DESC`
      )
      .all(userId) as Array<{ habit_id: number; completed_date: string }>;

    const logsByHabit = new Map<number, Set<string>>();
    for (const l of logRows) {
      if (!logsByHabit.has(l.habit_id)) {
        logsByHabit.set(l.habit_id, new Set());
      }
      logsByHabit.get(l.habit_id)!.add(l.completed_date);
    }

    const habits: HabitItem[] = habitRows.map((h) => {
      const dates = logsByHabit.get(h.id) || new Set<string>();
      const last7Days: { date: string; completed: boolean }[] = [];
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
        id: h.id,
        userId: h.user_id,
        title: h.title,
        category: h.category,
        icon: h.icon,
        color: h.color,
        completedToday: dates.has(today),
        streak,
        last7Days,
        createdAt: h.created_at,
      };
    });

    res.json({ habits });
  });

  router.post('/habits', requireAuth, (req: AuthenticatedRequest, res) => {
    const db = getDb();
    const userId = req.user!.userId;
    const title = String(req.body?.title || '').trim();
    const category = String(req.body?.category || 'توسعه فردی').trim() || 'توسعه فردی';
    const icon = String(req.body?.icon || 'sparkles').trim();
    const color =
      typeof req.body?.color === 'string' && req.body.color.startsWith('#')
        ? req.body.color
        : '#6366f1';

    if (!title) {
      res.status(400).json({ error: 'عنوان عادت الزامی است.' });
      return;
    }

    const result = db
      .prepare(
        `INSERT INTO habits (user_id, title, category, icon, color) VALUES (?, ?, ?, ?, ?)`
      )
      .run(userId, title, category, icon, color);

    res.status(201).json({ id: Number(result.lastInsertRowid) });
  });

  router.post(
    '/habits/:id/toggle',
    requireAuth,
    (req: AuthenticatedRequest, res) => {
      const db = getDb();
      const userId = req.user!.userId;
      const habitId = Number(req.params.id);
      const targetDate =
        typeof req.body?.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.body.date)
          ? req.body.date
          : getTodayStr(0);

      const habit = db
        .prepare(`SELECT id FROM habits WHERE id = ? AND user_id = ?`)
        .get(habitId, userId);
      if (!habit) {
        res.status(404).json({ error: 'عادت یافت نشد.' });
        return;
      }

      const existing = db
        .prepare(
          `SELECT id FROM habit_logs WHERE habit_id = ? AND user_id = ? AND completed_date = ?`
        )
        .get(habitId, userId, targetDate) as { id: number } | undefined;

      let completed = false;
      if (existing) {
        db.prepare(`DELETE FROM habit_logs WHERE id = ?`).run(existing.id);
        completed = false;
      } else {
        db.prepare(
          `INSERT INTO habit_logs (habit_id, user_id, completed_date) VALUES (?, ?, ?)`
        ).run(habitId, userId, targetDate);
        completed = true;
        recordDailyActivity(db, userId, { xp: 15 }, targetDate);
      }

      res.json({
        completed,
        date: targetDate,
        user: getUserProfileById(db, userId)!,
      });
    }
  );

  router.delete('/habits/:id', requireAuth, (req: AuthenticatedRequest, res) => {
    const db = getDb();
    const userId = req.user!.userId;
    const habitId = Number(req.params.id);
    db.prepare(`DELETE FROM habits WHERE id = ? AND user_id = ?`).run(habitId, userId);
    res.json({ deleted: true });
  });

  // Journal Entries
  router.get('/journal', requireAuth, (req: AuthenticatedRequest, res) => {
    const db = getDb();
    const userId = req.user!.userId;
    const rows = db
      .prepare(
        `SELECT id, user_id, title, content, gratitude, tomorrow_goal, mood, created_at
         FROM journal_entries WHERE user_id = ? ORDER BY id DESC LIMIT 50`
      )
      .all(userId) as Array<{
      id: number;
      user_id: number;
      title: string;
      content: string;
      gratitude: string;
      tomorrow_goal: string;
      mood: number;
      created_at: string;
    }>;

    const entries: JournalEntry[] = rows.map((r) => ({
      id: r.id,
      userId: r.user_id,
      title: r.title,
      content: r.content,
      gratitude: r.gratitude,
      tomorrowGoal: r.tomorrow_goal,
      mood: r.mood,
      createdAt: r.created_at,
    }));

    res.json({ entries });
  });

  router.post('/journal', requireAuth, (req: AuthenticatedRequest, res) => {
    const db = getDb();
    const userId = req.user!.userId;
    const title = String(req.body?.title || '').trim();
    const content = String(req.body?.content || '').trim();
    const gratitude = String(req.body?.gratitude || '').trim();
    const tomorrowGoal = String(req.body?.tomorrowGoal || '').trim();
    const mood = Math.max(1, Math.min(5, Math.round(Number(req.body?.mood) || 4)));

    if (!title || !content) {
      res.status(400).json({ error: 'عنوان و متن یادداشت الزامی است.' });
      return;
    }

    const result = db
      .prepare(
        `INSERT INTO journal_entries (user_id, title, content, gratitude, tomorrow_goal, mood)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .run(userId, title, content, gratitude, tomorrowGoal, mood);

    recordDailyActivity(db, userId, { xp: 20 });

    res.status(201).json({
      id: Number(result.lastInsertRowid),
      xpEarned: 20,
      user: getUserProfileById(db, userId)!,
    });
  });

  router.delete('/journal/:id', requireAuth, (req: AuthenticatedRequest, res) => {
    const db = getDb();
    const userId = req.user!.userId;
    const entryId = Number(req.params.id);
    db.prepare(`DELETE FROM journal_entries WHERE id = ? AND user_id = ?`).run(
      entryId,
      userId
    );
    res.json({ deleted: true });
  });

  // ========================================================
  // SUPERVISED AUTONOMOUS AI AGENT ROUTES (/api/agent/*)
  // ========================================================
  const REQUIRED_DB_INDEXES: Array<{ name: string; ddl: string }> = [
    {
      name: 'idx_scores_user_game_best',
      ddl: `CREATE INDEX IF NOT EXISTS idx_scores_user_game_best ON game_scores (user_id, game_type, score DESC);`,
    },
    {
      name: 'idx_flashcards_user_due',
      ddl: `CREATE INDEX IF NOT EXISTS idx_flashcards_user_due ON flashcards (user_id, next_review_date, box);`,
    },
    {
      name: 'idx_habit_logs_user_date',
      ddl: `CREATE INDEX IF NOT EXISTS idx_habit_logs_user_date ON habit_logs (user_id, completed_date);`,
    },
  ];

  function createSqliteAgentHost(userId: number): AgentHostAdapter {
    const db = getDb();
    return {
      getCognitiveSnapshot() {
        const today = getTodayStr(0);
        const userRow = db
          .prepare(`SELECT daily_goal_minutes, xp FROM users WHERE id = ?`)
          .get(userId) as { daily_goal_minutes: number; xp: number } | undefined;

        const scoreCountRow = db
          .prepare(`SELECT COUNT(*) as cnt FROM game_scores WHERE user_id = ?`)
          .get(userId) as { cnt: number };

        const bestRows = db
          .prepare(
            `SELECT game_type, MAX(score) as best FROM game_scores WHERE user_id = ? GROUP BY game_type`
          )
          .all(userId) as Array<{ game_type: GameType; best: number }>;

        const bestByGame: Record<GameType, number> = {
          memory_matrix: 0,
          color_stroop: 0,
          speed_math: 0,
          n_back: 0,
          schulte_table: 0,
          sequence_recall: 0,
        };
        for (const r of bestRows) {
          if (VALID_GAMES.includes(r.game_type)) {
            bestByGame[r.game_type] = Number(r.best || 0);
          }
        }

        const dueRow = db
          .prepare(
            `SELECT COUNT(*) as cnt FROM flashcards WHERE user_id = ? AND next_review_date <= ?`
          )
          .get(userId, today) as { cnt: number };
        const totalCardsRow = db
          .prepare(`SELECT COUNT(*) as cnt FROM flashcards WHERE user_id = ?`)
          .get(userId) as { cnt: number };
        const box1DueRow = db
          .prepare(
            `SELECT COUNT(*) as cnt FROM flashcards WHERE user_id = ? AND box = 1 AND next_review_date <= ?`
          )
          .get(userId, today) as { cnt: number };
        const habitsCountRow = db
          .prepare(`SELECT COUNT(*) as cnt FROM habits WHERE user_id = ?`)
          .get(userId) as { cnt: number };
        const habitsDoneRow = db
          .prepare(
            `SELECT COUNT(*) as cnt FROM habit_logs WHERE user_id = ? AND completed_date = ?`
          )
          .get(userId, today) as { cnt: number };
        const focusTodayRow = db
          .prepare(
            `SELECT COALESCE(SUM(duration_minutes), 0) as mins FROM focus_sessions WHERE user_id = ? AND activity_date = ?`
          )
          .get(userId, today) as { mins: number };

        return {
          scoresCount: Number(scoreCountRow.cnt),
          bestByGame,
          dueFlashcardsCount: Number(dueRow.cnt),
          totalFlashcardsCount: Number(totalCardsRow.cnt),
          box1OverloadCount: Math.max(0, Number(box1DueRow.cnt) - 6),
          habitsCount: Number(habitsCountRow.cnt),
          completedHabitsToday: Number(habitsDoneRow.cnt),
          todayFocusMinutes: Number(focusTodayRow.mins),
          dailyGoalMinutes: Number(userRow?.daily_goal_minutes || 30),
          xp: Number(userRow?.xp || 0),
        };
      },

      createFlashcards(cards) {
        const today = getTodayStr(0);
        const checkStmt = db.prepare(
          `SELECT id FROM flashcards WHERE user_id = ? AND front = ? LIMIT 1`
        );
        const insertStmt = db.prepare(
          `INSERT INTO flashcards (user_id, front, back, category, hint, box, next_review_date)
           VALUES (?, ?, ?, ?, ?, 1, ?)`
        );
        let insertedCount = 0;
        const titles: string[] = [];
        for (const c of cards) {
          const front = c.front.trim();
          const back = c.back.trim();
          if (!front || !back) continue;
          const dup = checkStmt.get(userId, front);
          if (!dup) {
            insertStmt.run(
              userId,
              front,
              back,
              c.category || 'هوشمند',
              c.hint || '',
              today
            );
            insertedCount += 1;
            titles.push(front.slice(0, 40));
          }
        }
        return { insertedCount, titles };
      },

      createHabit(habit) {
        const existing = db
          .prepare(
            `SELECT id, title FROM habits WHERE user_id = ? AND title = ? LIMIT 1`
          )
          .get(userId, habit.title) as { id: number; title: string } | undefined;
        if (existing) {
          return {
            created: false,
            habitId: existing.id,
            title: existing.title,
          };
        }
        const res = db
          .prepare(
            `INSERT INTO habits (user_id, title, category, icon, color) VALUES (?, ?, ?, 'sparkles', ?)`
          )
          .run(userId, habit.title, habit.category, habit.color);
        return {
          created: true,
          habitId: Number(res.lastInsertRowid),
          title: habit.title,
        };
      },

      logFocusPlanSession(topic, durationMinutes) {
        const today = getTodayStr(0);
        const mins = Math.max(5, Math.min(120, Math.round(durationMinutes)));
        const res = db
          .prepare(
            `INSERT INTO focus_sessions (user_id, session_type, topic, duration_minutes, activity_date)
             VALUES (?, 'deep_work', ?, ?, ?)`
          )
          .run(userId, topic, mins, today);
        recordDailyActivity(db, userId, { xp: mins, focusMinutes: mins }, today);
        return {
          sessionId: Number(res.lastInsertRowid),
          durationMinutes: mins,
        };
      },

      rebalanceLeitnerQueue() {
        const today = getTodayStr(0);
        const dueBox1 = db
          .prepare(
            `SELECT id, review_count, correct_count
             FROM flashcards
             WHERE user_id = ? AND box = 1 AND next_review_date <= ?
             ORDER BY id ASC`
          )
          .all(userId, today) as Array<{
          id: number;
          review_count: number;
          correct_count: number;
        }>;
        if (dueBox1.length <= 6) {
          return { rebalancedCount: 0 };
        }
        // Keep highest error-rate 6 cards due today; stagger remaining to tomorrow
        const sorted = [...dueBox1].sort((a, b) => {
          const errA =
            a.review_count > 0 ? 1 - a.correct_count / a.review_count : 0.4;
          const errB =
            b.review_count > 0 ? 1 - b.correct_count / b.review_count : 0.4;
          return errB - errA;
        });
        const overflow = sorted.slice(6);
        const tomorrow = getTodayStr(1);
        const upd = db.prepare(
          `UPDATE flashcards SET next_review_date = ? WHERE id = ? AND user_id = ?`
        );
        for (const item of overflow) {
          upd.run(tomorrow, item.id, userId);
        }
        return { rebalancedCount: overflow.length };
      },

      scanSystemHealth() {
        const today = getTodayStr(0);
        const idxRows = db
          .prepare(`SELECT name FROM sqlite_master WHERE type = 'index'`)
          .all() as Array<{ name: string }>;
        const idxSet = new Set(idxRows.map((r) => r.name));
        const missingIndexes = REQUIRED_DB_INDEXES.filter(
          (i) => !idxSet.has(i.name)
        ).map((i) => i.name);

        const corruptCardsRow = db
          .prepare(
            `SELECT COUNT(*) as cnt FROM flashcards
             WHERE user_id = ? AND (box < 1 OR box > 5 OR correct_count > review_count OR correct_count < 0 OR next_review_date = '')`
          )
          .get(userId) as { cnt: number };

        const corruptScoresRow = db
          .prepare(
            `SELECT COUNT(*) as cnt FROM game_scores
             WHERE user_id = ? AND (accuracy < 0 OR accuracy > 100 OR score < 0 OR level_reached < 1)`
          )
          .get(userId) as { cnt: number };

        const gapRows = db
          .prepare(
            `SELECT gs.activity_date as d, COUNT(*) as actual_games,
                    COALESCE(da.games_played, 0) as recorded_games
             FROM game_scores gs
             LEFT JOIN daily_activity da
               ON da.user_id = gs.user_id AND da.activity_date = gs.activity_date
             WHERE gs.user_id = ?
             GROUP BY gs.activity_date
             HAVING recorded_games < actual_games`
          )
          .all(userId) as Array<{ d: string }>;

        const box1DueRow = db
          .prepare(
            `SELECT COUNT(*) as cnt FROM flashcards WHERE user_id = ? AND box = 1 AND next_review_date <= ?`
          )
          .get(userId, today) as { cnt: number };

        return {
          missingIndexes,
          corruptFlashcards: Number(corruptCardsRow.cnt),
          outOfBoundsScores: Number(corruptScoresRow.cnt),
          activitySyncGaps: gapRows.length,
          box1Overload: Math.max(0, Number(box1DueRow.cnt) - 6),
        };
      },

      repairSystemHealth(target?: DiagnosticCheckType) {
        const indexesCreated: string[] = [];
        let repairedFlashcards = 0;
        let repairedScores = 0;
        let syncedActivityDays = 0;
        let rebalancedCards = 0;

        if (!target || target === 'db_indexes') {
          const existingIdx = new Set(
            (
              db
                .prepare(`SELECT name FROM sqlite_master WHERE type = 'index'`)
                .all() as Array<{ name: string }>
            ).map((r) => r.name)
          );
          for (const idx of REQUIRED_DB_INDEXES) {
            if (!existingIdx.has(idx.name)) {
              db.exec(idx.ddl);
              indexesCreated.push(idx.name);
            }
          }
        }

        if (!target || target === 'data_anomalies') {
          const today = getTodayStr(0);
          const cardFix = db
            .prepare(
              `UPDATE flashcards
               SET box = MIN(5, MAX(1, box)),
                   review_count = MAX(0, review_count),
                   correct_count = MIN(MAX(0, review_count), MAX(0, correct_count)),
                   next_review_date = CASE WHEN next_review_date = '' THEN ? ELSE next_review_date END
               WHERE user_id = ? AND (box < 1 OR box > 5 OR correct_count > review_count OR correct_count < 0 OR next_review_date = '')`
            )
            .run(today, userId);
          repairedFlashcards = Number(cardFix.changes || 0);

          const scoreFix = db
            .prepare(
              `UPDATE game_scores
               SET accuracy = MIN(100, MAX(0, accuracy)),
                   score = MAX(0, score),
                   level_reached = MAX(1, level_reached)
               WHERE user_id = ? AND (accuracy < 0 OR accuracy > 100 OR score < 0 OR level_reached < 1)`
            )
            .run(userId);
          repairedScores = Number(scoreFix.changes || 0);
        }

        if (!target || target === 'activity_sync') {
          const gameDays = db
            .prepare(
              `SELECT activity_date, COUNT(*) as cnt FROM game_scores WHERE user_id = ? GROUP BY activity_date`
            )
            .all(userId) as Array<{ activity_date: string; cnt: number }>;
          for (const gd of gameDays) {
            const cur = db
              .prepare(
                `SELECT games_played FROM daily_activity WHERE user_id = ? AND activity_date = ?`
              )
              .get(userId, gd.activity_date) as
              | { games_played: number }
              | undefined;
            if (!cur || cur.games_played < gd.cnt) {
              db.prepare(
                `INSERT INTO daily_activity (user_id, activity_date, xp_earned, focus_minutes, games_played, cards_reviewed)
                 VALUES (?, ?, 20, 0, ?, 0)
                 ON CONFLICT(user_id, activity_date) DO UPDATE SET
                   games_played = MAX(games_played, excluded.games_played)`
              ).run(userId, gd.activity_date, gd.cnt);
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
        const cardRes = db
          .prepare(
            `INSERT INTO flashcards (user_id, front, back, category, hint, box, next_review_date, review_count, correct_count)
             VALUES (?, 'کارت تست تشخیص خطای خودکار', 'این رکورد با مقادیر مرزی نامعتبر برای آزمایش موتور خودترمیمی ساخته شد.', 'تست خطا', '', 99, '', 2, 14)`
          )
          .run(userId);

        const scoreRes = db
          .prepare(
            `INSERT INTO game_scores (user_id, game_type, score, accuracy, level_reached, duration_seconds, activity_date)
             VALUES (?, 'memory_matrix', 420, 148.5, 0, 30, ?)`
          )
          .run(userId, getTodayStr(0));

        return {
          injectedFlashcardId: Number(cardRes.lastInsertRowid),
          injectedScoreId: Number(scoreRes.lastInsertRowid),
          description:
            '۲ ناهنجاری واقعی (فلش‌کارت با box=99 و امتیاز با accuracy=148.5%) در SQLite تزریق شد.',
        };
      },

      exportSensitiveSnapshot() {
        const user = getUserProfileById(db, userId);
        const cards = db
          .prepare(`SELECT id, front, box, next_review_date FROM flashcards WHERE user_id = ?`)
          .all(userId);
        const habits = db
          .prepare(`SELECT id, title, category FROM habits WHERE user_id = ?`)
          .all(userId);
        const journals = db
          .prepare(`SELECT id, title, mood, created_at FROM journal_entries WHERE user_id = ?`)
          .all(userId);
        const scores = db
          .prepare(`SELECT id, game_type, score, accuracy FROM game_scores WHERE user_id = ?`)
          .all(userId);

        const payloadJson = JSON.stringify({
          exportedAt: new Date().toISOString(),
          user,
          counts: {
            flashcards: cards.length,
            habits: habits.length,
            journals: journals.length,
            scores: scores.length,
          },
          cards,
          habits,
          journals,
          scores,
        });
        const digest = crypto
          .createHash('sha256')
          .update(payloadJson)
          .digest('hex')
          .slice(0, 12);
        const totalRecords =
          cards.length + habits.length + journals.length + scores.length;

        return {
          snapshotId: `SNAP-${digest.toUpperCase()}`,
          bytesSize: Buffer.byteLength(payloadJson, 'utf8'),
          recordsExported: totalRecords,
          summary: `اسنپ‌شات کامل شامل ${cards.length} کارت، ${habits.length} عادت، ${journals.length} یادداشت و ${scores.length} رکورد بازی (SHA256: ${digest})`,
        };
      },

      rotateSecurityKey(nextVersion: number) {
        const rotatedAt = new Date().toISOString();
        const fp =
          'sha256:' +
          crypto
            .createHash('sha256')
            .update(`${userId}:v${nextVersion}:${rotatedAt}:${crypto.randomBytes(8).toString('hex')}`)
            .digest('hex')
            .slice(0, 20);

        db.prepare(
          `INSERT INTO user_security_keys (user_id, key_version, fingerprint, rotated_at)
           VALUES (?, ?, ?, ?)
           ON CONFLICT(user_id) DO UPDATE SET
             key_version = excluded.key_version,
             fingerprint = excluded.fingerprint,
             rotated_at = excluded.rotated_at`
        ).run(userId, nextVersion, fp, rotatedAt);

        return { newKeyVersion: nextVersion, rotatedAt, fingerprint: fp };
      },

      purgeLowScoreRecords(thresholdScore: number) {
        const res = db
          .prepare(`DELETE FROM game_scores WHERE user_id = ? AND score < ?`)
          .run(userId, thresholdScore);
        return { deletedCount: Number(res.changes || 0) };
      },
    };
  }

  function syncMemoriesFromTable(userId: number, fallbackMemories: AgentMemoryItem[]): AgentMemoryItem[] {
    const db = getDb();
    const rows = db
      .prepare(
        `SELECT id, mem_key, category, content, importance, pinned, recall_count, source, created_at, updated_at
         FROM agent_memories
         WHERE user_id = ?
         ORDER BY pinned DESC, importance DESC, updated_at DESC`
      )
      .all(userId) as Array<{
      id: number;
      mem_key: string;
      category: AgentMemoryCategory;
      content: string;
      importance: number;
      pinned: number;
      recall_count: number;
      source: string;
      created_at: string;
      updated_at: string;
    }>;

    if (rows.length === 0 && fallbackMemories.length > 0) {
      persistMemoriesToTable(userId, fallbackMemories);
      return fallbackMemories;
    }

    return rows.map((r) => ({
      id: r.id,
      key: r.mem_key,
      category: r.category,
      content: r.content,
      importance: r.importance,
      pinned: Boolean(r.pinned),
      recallCount: r.recall_count,
      source: r.source,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    }));
  }

  function persistMemoriesToTable(userId: number, memories: AgentMemoryItem[]): void {
    const db = getDb();
    const keepKeys = new Set(memories.map((m) => m.key));
    const existingRows = db
      .prepare(`SELECT mem_key FROM agent_memories WHERE user_id = ?`)
      .all(userId) as Array<{ mem_key: string }>;

    const delStmt = db.prepare(
      `DELETE FROM agent_memories WHERE user_id = ? AND mem_key = ?`
    );
    for (const r of existingRows) {
      if (!keepKeys.has(r.mem_key)) {
        delStmt.run(userId, r.mem_key);
      }
    }

    const upsertStmt = db.prepare(
      `INSERT INTO agent_memories (user_id, mem_key, category, content, importance, pinned, recall_count, source, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(user_id, mem_key) DO UPDATE SET
         category = excluded.category,
         content = excluded.content,
         importance = excluded.importance,
         pinned = excluded.pinned,
         recall_count = excluded.recall_count,
         source = excluded.source,
         updated_at = excluded.updated_at`
    );
    const getRowIdStmt = db.prepare(
      `SELECT id FROM agent_memories WHERE user_id = ? AND mem_key = ?`
    );
    for (const m of memories) {
      upsertStmt.run(
        userId,
        m.key,
        m.category,
        m.content,
        m.importance,
        m.pinned ? 1 : 0,
        m.recallCount,
        m.source,
        m.createdAt,
        m.updatedAt
      );
      const saved = getRowIdStmt.get(userId, m.key) as { id: number } | undefined;
      if (saved) {
        m.id = saved.id;
      }
    }
  }

  function loadUserAgentState(userId: number): AgentSystemState {
    const db = getDb();
    const row = db
      .prepare(`SELECT state_json FROM agent_states WHERE user_id = ?`)
      .get(userId) as { state_json: string } | undefined;

    let state: AgentSystemState;
    if (row?.state_json) {
      try {
        state = normalizeAgentState(JSON.parse(row.state_json));
      } catch {
        state = createDefaultAgentState();
      }
    } else {
      state = createDefaultAgentState();
    }

    state.memories = syncMemoriesFromTable(userId, state.memories);

    const secRow = db
      .prepare(
        `SELECT key_version, fingerprint FROM user_security_keys WHERE user_id = ?`
      )
      .get(userId) as { key_version: number; fingerprint: string } | undefined;
    if (secRow) {
      state.telemetry.securityKeyVersion = secRow.key_version;
      state.telemetry.lastRotatedFingerprint = secRow.fingerprint;
    }

    const host = createSqliteAgentHost(userId);
    runLiveSystemDiagnostics(state, host);
    saveUserAgentState(userId, state);
    return state;
  }

  function saveUserAgentState(userId: number, state: AgentSystemState): void {
    const db = getDb();
    persistMemoriesToTable(userId, state.memories);
    db.prepare(
      `INSERT INTO agent_states (user_id, state_json, updated_at)
       VALUES (?, ?, datetime('now'))
       ON CONFLICT(user_id) DO UPDATE SET
         state_json = excluded.state_json,
         updated_at = datetime('now')`
    ).run(userId, JSON.stringify(state));
  }

  function sendAgentError(res: Response, err: unknown): void {
    if (err instanceof EmergencyStopActiveError) {
      res.status(423).json({
        error: err.message,
        emergencyStopActive: true,
      });
      return;
    }
    res.status(400).json({
      error: err instanceof Error ? err.message : 'خطای اجرای عملیات عامل',
    });
  }

  router.get('/agent/state', requireAuth, (req: AuthenticatedRequest, res) => {
    const userId = req.user!.userId;
    const host = createSqliteAgentHost(userId);
    const state = loadUserAgentState(userId);
    const report = buildAgentProgressReport(state, host);
    res.json({ state, report });
  });

  router.get('/agent/report', requireAuth, (req: AuthenticatedRequest, res) => {
    const userId = req.user!.userId;
    const host = createSqliteAgentHost(userId);
    const state = loadUserAgentState(userId);
    res.json({ report: buildAgentProgressReport(state, host) });
  });

  router.post('/agent/goal', requireAuth, (req: AuthenticatedRequest, res) => {
    const db = getDb();
    const userId = req.user!.userId;
    const goal = String(req.body?.goal || '').trim();
    if (!goal) {
      res.status(400).json({ error: 'لطفاً دستور یا هدف ماموریت را وارد کنید.' });
      return;
    }
    try {
      const host = createSqliteAgentHost(userId);
      const current = loadUserAgentState(userId);
      const { state, mission } = planAndExecuteGoal(current, host, goal, {
        simulateStepFault: Boolean(req.body?.simulateStepFault),
      });
      runLiveSystemDiagnostics(state, host);
      saveUserAgentState(userId, state);
      recordDailyActivity(db, userId, { xp: 25 });
      res.status(201).json({
        state,
        mission,
        report: buildAgentProgressReport(state, host),
        user: getUserProfileById(db, userId)!,
      });
    } catch (err) {
      sendAgentError(res, err);
    }
  });

  router.post(
    '/agent/approvals/:id/decide',
    requireAuth,
    (req: AuthenticatedRequest, res) => {
      const db = getDb();
      const userId = req.user!.userId;
      const approvalId = Number(req.params.id);
      const approved =
        req.body?.approved !== undefined
          ? Boolean(req.body.approved)
          : req.body?.decision === 'approved';
      try {
        const host = createSqliteAgentHost(userId);
        const currentState = loadUserAgentState(userId);
        const targetApproval = currentState.approvals.find(
          (a) => a.id === approvalId
        );
        const next = decideApproval(currentState, host, approvalId, approved);

        // If owner approved a dynamic hot-swappable module install/update, persist it immediately
        if (
          approved &&
          targetApproval?.tool === 'gated_module_install' &&
          targetApproval.payload
        ) {
          const mods = loadUserDynamicModules(userId);
          const applied = applyApprovedModuleInstall(
            mods,
            targetApproval.payload
          );
          saveUserDynamicModules(userId, applied.modules);
        }

        saveUserAgentState(userId, next);
        recordDailyActivity(db, userId, { xp: 15 });
        res.json({
          state: next,
          report: buildAgentProgressReport(next, host),
          user: getUserProfileById(db, userId)!,
        });
      } catch (err) {
        sendAgentError(res, err);
      }
    }
  );

  router.post(
    '/agent/diagnostics/scan',
    requireAuth,
    (req: AuthenticatedRequest, res) => {
      const userId = req.user!.userId;
      const host = createSqliteAgentHost(userId);
      const state = runLiveSystemDiagnostics(loadUserAgentState(userId), host);
      saveUserAgentState(userId, state);
      res.json({
        state,
        report: buildAgentProgressReport(state, host),
      });
    }
  );

  router.post(
    '/agent/diagnostics/fault-test',
    requireAuth,
    (req: AuthenticatedRequest, res) => {
      const db = getDb();
      const userId = req.user!.userId;
      try {
        const host = createSqliteAgentHost(userId);
        const result = injectAndVerifyFaultSelfTest(
          loadUserAgentState(userId),
          host
        );
        saveUserAgentState(userId, result.state);
        recordDailyActivity(db, userId, { xp: 20 });
        res.json({
          ...result,
          report: buildAgentProgressReport(result.state, host),
          user: getUserProfileById(db, userId)!,
        });
      } catch (err) {
        sendAgentError(res, err);
      }
    }
  );

  router.post(
    '/agent/diagnostics/fix-all',
    requireAuth,
    (req: AuthenticatedRequest, res) => {
      const db = getDb();
      const userId = req.user!.userId;
      try {
        const host = createSqliteAgentHost(userId);
        const { state, outcome } = autoFixDiagnosticIssue(
          loadUserAgentState(userId),
          host
        );
        saveUserAgentState(userId, state);
        recordDailyActivity(db, userId, { xp: 30 });
        res.json({
          state,
          outcome,
          report: buildAgentProgressReport(state, host),
          user: getUserProfileById(db, userId)!,
        });
      } catch (err) {
        sendAgentError(res, err);
      }
    }
  );

  router.post(
    '/agent/diagnostics/:id/fix',
    requireAuth,
    (req: AuthenticatedRequest, res) => {
      const db = getDb();
      const userId = req.user!.userId;
      const issueId = Number(req.params.id);
      try {
        const host = createSqliteAgentHost(userId);
        const { state, outcome } = autoFixDiagnosticIssue(
          loadUserAgentState(userId),
          host,
          issueId
        );
        saveUserAgentState(userId, state);
        recordDailyActivity(db, userId, { xp: 30 });
        res.json({
          state,
          outcome,
          report: buildAgentProgressReport(state, host),
          user: getUserProfileById(db, userId)!,
        });
      } catch (err) {
        sendAgentError(res, err);
      }
    }
  );

  router.post(
    '/agent/emergency-stop',
    requireAuth,
    (req: AuthenticatedRequest, res) => {
      const userId = req.user!.userId;
      const host = createSqliteAgentHost(userId);
      const reason =
        String(req.body?.reason || '').trim() ||
        'توقف اضطراری به دستور مستقیم مالک سامانه';
      const next = triggerEmergencyStop(loadUserAgentState(userId), reason);
      saveUserAgentState(userId, next);
      res.json({
        state: next,
        report: buildAgentProgressReport(next, host),
      });
    }
  );

  router.post(
    '/agent/resume',
    requireAuth,
    (req: AuthenticatedRequest, res) => {
      const userId = req.user!.userId;
      const host = createSqliteAgentHost(userId);
      const note =
        String(req.body?.note || '').trim() ||
        'بازگشایی هسته عامل توسط مالک';
      const next = releaseEmergencyStop(loadUserAgentState(userId), note);
      saveUserAgentState(userId, next);
      res.json({
        state: next,
        report: buildAgentProgressReport(next, host),
      });
    }
  );

  router.get(
    '/agent/memories',
    requireAuth,
    (req: AuthenticatedRequest, res) => {
      const userId = req.user!.userId;
      const q = String(req.query?.q || '').trim().toLowerCase();
      const state = loadUserAgentState(userId);
      const memories = q
        ? state.memories.filter(
            (m) =>
              m.key.toLowerCase().includes(q) ||
              m.content.toLowerCase().includes(q)
          )
        : state.memories;
      res.json({ memories });
    }
  );

  router.post(
    '/agent/memories',
    requireAuth,
    (req: AuthenticatedRequest, res) => {
      const userId = req.user!.userId;
      const content = String(req.body?.content || '').trim();
      const key =
        String(req.body?.key || '').trim() ||
        `owner_note_${Date.now().toString(36)}`;
      const validCats: AgentMemoryCategory[] = [
        'user_preference',
        'cognitive_insight',
        'learned_rule',
        'execution_fact',
        'error_resolution',
      ];
      const category: AgentMemoryCategory = validCats.includes(
        req.body?.category
      )
        ? req.body.category
        : 'user_preference';

      if (!content) {
        res.status(400).json({ error: 'متن حافظه پایدار الزامی است.' });
        return;
      }

      const host = createSqliteAgentHost(userId);
      const state = loadUserAgentState(userId);
      const memory = upsertAgentMemory(state, {
        key,
        category,
        content,
        importance: Number(req.body?.importance) || 4,
        pinned: Boolean(req.body?.pinned ?? true),
        source: 'ثبت مستقیم مالک',
      });
      saveUserAgentState(userId, state);
      res.status(201).json({
        memory,
        state,
        report: buildAgentProgressReport(state, host),
      });
    }
  );

  router.post(
    '/agent/memories/:id/pin',
    requireAuth,
    (req: AuthenticatedRequest, res) => {
      const userId = req.user!.userId;
      const memId = Number(req.params.id);
      const state = togglePinAgentMemory(loadUserAgentState(userId), memId);
      saveUserAgentState(userId, state);
      res.json({ state });
    }
  );

  router.delete(
    '/agent/memories/:id',
    requireAuth,
    (req: AuthenticatedRequest, res) => {
      const userId = req.user!.userId;
      const host = createSqliteAgentHost(userId);
      const memId = Number(req.params.id);
      const state = deleteAgentMemory(loadUserAgentState(userId), memId);
      saveUserAgentState(userId, state);
      res.json({
        state,
        report: buildAgentProgressReport(state, host),
      });
    }
  );

  router.post(
    '/agent/features/synthesize',
    requireAuth,
    (req: AuthenticatedRequest, res) => {
      const db = getDb();
      const userId = req.user!.userId;
      const title = String(req.body?.title || '').trim();
      const spec = String(req.body?.spec || '').trim();
      if (!title) {
        res.status(400).json({ error: 'عنوان قابلیت جدید را وارد کنید.' });
        return;
      }
      try {
        const host = createSqliteAgentHost(userId);
        const { state, synthesizedCode, testReport } = synthesizeAndTestFeature(
          loadUserAgentState(userId),
          title,
          spec
        );
        saveUserAgentState(userId, state);
        recordDailyActivity(db, userId, { xp: 35 });
        res.status(201).json({
          state,
          synthesizedCode,
          testReport,
          report: buildAgentProgressReport(state, host),
          user: getUserProfileById(db, userId)!,
        });
      } catch (err) {
        sendAgentError(res, err);
      }
    }
  );

  router.post(
    '/agent/automations/run',
    requireAuth,
    (req: AuthenticatedRequest, res) => {
      const db = getDb();
      const userId = req.user!.userId;
      const automationId =
        req.body?.automationId !== undefined
          ? Number(req.body.automationId)
          : undefined;
      try {
        const host = createSqliteAgentHost(userId);
        const next = runAutomationTask(
          loadUserAgentState(userId),
          host,
          automationId
        );
        saveUserAgentState(userId, next);
        recordDailyActivity(db, userId, { xp: 20 });
        res.json({
          state: next,
          report: buildAgentProgressReport(next, host),
          user: getUserProfileById(db, userId)!,
        });
      } catch (err) {
        sendAgentError(res, err);
      }
    }
  );

  router.post(
    '/agent/automations/:id/toggle',
    requireAuth,
    (req: AuthenticatedRequest, res) => {
      const userId = req.user!.userId;
      const automationId = Number(req.params.id);
      const state = loadUserAgentState(userId);
      const found = state.automations.find((a) => a.id === automationId);
      if (found) {
        found.enabled = !found.enabled;
      }
      saveUserAgentState(userId, state);
      res.json({ state });
    }
  );

  router.put('/agent/policy', requireAuth, (req: AuthenticatedRequest, res) => {
    const userId = req.user!.userId;
    const host = createSqliteAgentHost(userId);
    const next = updateAgentPolicy(loadUserAgentState(userId), req.body ?? {});
    saveUserAgentState(userId, next);
    res.json({
      state: next,
      report: buildAgentProgressReport(next, host),
    });
  });

  // ========================================================
  // REZA EXCLUSIVE AI STUDIO ROUTES (/api/ai/*)
  // ========================================================
  function loadUserAiStudioState(
    userId: number,
    agentState?: AgentSystemState
  ): AiStudioState {
    const db = getDb();
    const userProfile = getUserProfileById(db, userId);
    const ownerFirst = userProfile?.displayName?.split(/\s+/)[0] || 'رضا';

    const row = db
      .prepare(`SELECT state_json FROM ai_studio_states WHERE user_id = ?`)
      .get(userId) as { state_json: string } | undefined;

    if (!row) {
      const fresh = createDefaultAiStudioState(ownerFirst);
      db.prepare(
        `INSERT INTO ai_studio_states (user_id, state_json, updated_at) VALUES (?, ?, datetime('now'))`
      ).run(userId, JSON.stringify(fresh));
      return fresh;
    }

    try {
      const parsed = JSON.parse(row.state_json) as Partial<AiStudioState>;
      const healed = normalizeAndHealAiStudioState(parsed, ownerFirst, agentState);
      if (healed.healthCheck.repairedCount > 0) {
        saveUserAiStudioState(userId, healed.state);
      }
      return healed.state;
    } catch {
      const recovered = createDefaultAiStudioState(ownerFirst);
      recovered.lastHealthCheck = {
        healthy: false,
        issuesDetected: ['فایل JSON وضعیت استودیو آسیب‌دیده بود و به‌صورت خودکار بازسازی شد.'],
        repairedCount: 1,
        checkedAt: new Date().toISOString(),
      };
      if (agentState) {
        agentState.telemetry.selfHealedErrorsCount += 1;
      }
      saveUserAiStudioState(userId, recovered);
      return recovered;
    }
  }

  function saveUserAiStudioState(userId: number, studio: AiStudioState): void {
    const db = getDb();
    db.prepare(
      `INSERT INTO ai_studio_states (user_id, state_json, updated_at)
       VALUES (?, ?, datetime('now'))
       ON CONFLICT(user_id) DO UPDATE SET
         state_json = excluded.state_json,
         updated_at = datetime('now')`
    ).run(userId, JSON.stringify(studio));
  }

  function loadUserDynamicModules(userId: number): DynamicCapabilityModule[] {
    const db = getDb();
    const row = db
      .prepare(
        `SELECT modules_json FROM dynamic_modules_states WHERE user_id = ?`
      )
      .get(userId) as { modules_json: string } | undefined;
    if (!row) {
      const starter = createStarterDynamicModules();
      saveUserDynamicModules(userId, starter);
      return starter;
    }
    try {
      const parsed = JSON.parse(row.modules_json);
      return Array.isArray(parsed) ? parsed : createStarterDynamicModules();
    } catch {
      return createStarterDynamicModules();
    }
  }

  function saveUserDynamicModules(
    userId: number,
    modules: DynamicCapabilityModule[]
  ): void {
    const db = getDb();
    db.prepare(
      `INSERT INTO dynamic_modules_states (user_id, modules_json, updated_at)
       VALUES (?, ?, datetime('now'))
       ON CONFLICT(user_id) DO UPDATE SET
         modules_json = excluded.modules_json,
         updated_at = datetime('now')`
    ).run(userId, JSON.stringify(modules));
  }

  function loadUserCryptoPortfolio(userId: number): CryptoPortfolioState {
    const db = getDb();
    const privOk = getServerProviderStatus().tabdealApiConfigured;
    const row = db
      .prepare(
        `SELECT portfolio_json FROM crypto_portfolio_states WHERE user_id = ?`
      )
      .get(userId) as { portfolio_json: string } | undefined;
    if (!row) {
      const fresh = createDefaultCryptoPortfolio(privOk);
      saveUserCryptoPortfolio(userId, fresh);
      return fresh;
    }
    try {
      const parsed = JSON.parse(row.portfolio_json) as CryptoPortfolioState;
      parsed.tabdealConnectionStatus = {
        publicMarketApiAvailable: true,
        privateAuthConfiguredOnServer: privOk,
        liveTradingLockedByOwnerGate: true,
      };
      return parsed;
    } catch {
      return createDefaultCryptoPortfolio(privOk);
    }
  }

  function saveUserCryptoPortfolio(
    userId: number,
    portfolio: CryptoPortfolioState
  ): void {
    const db = getDb();
    db.prepare(
      `INSERT INTO crypto_portfolio_states (user_id, portfolio_json, updated_at)
       VALUES (?, ?, datetime('now'))
       ON CONFLICT(user_id) DO UPDATE SET
         portfolio_json = excluded.portfolio_json,
         updated_at = datetime('now')`
    ).run(userId, JSON.stringify(portfolio));
  }

  router.get('/ai/state', requireAuth, (req: AuthenticatedRequest, res) => {
    const userId = req.user!.userId;
    const host = createSqliteAgentHost(userId);
    const agentState = loadUserAgentState(userId);
    const studioState = loadUserAiStudioState(userId, agentState);
    saveUserAgentState(userId, agentState);
    res.json({
      studioState,
      agentState,
      providerStatus: getServerProviderStatus(),
      dynamicModules: loadUserDynamicModules(userId),
      report: buildAgentProgressReport(agentState, host),
    });
  });

  router.put('/ai/config', requireAuth, (req: AuthenticatedRequest, res) => {
    const userId = req.user!.userId;
    try {
      const agentState = loadUserAgentState(userId);
      assertNotEmergencyStopped(agentState);
      const current = loadUserAiStudioState(userId, agentState);
      const merged: AiStudioState = {
        ...current,
        config: {
          ...current.config,
          ...(req.body ?? {}),
        },
      };
      const healed = normalizeAndHealAiStudioState(
        merged,
        merged.config.ownerName || 'رضا',
        agentState
      );
      saveUserAiStudioState(userId, healed.state);
      saveUserAgentState(userId, agentState);
      res.json({
        studioState: healed.state,
        healthCheck: healed.healthCheck,
        agentState,
      });
    } catch (err) {
      sendAgentError(res, err);
    }
  });

  router.post(
    '/ai/conversations',
    requireAuth,
    (req: AuthenticatedRequest, res) => {
      const userId = req.user!.userId;
      try {
        const agentState = loadUserAgentState(userId);
        assertNotEmergencyStopped(agentState);
        const studio = loadUserAiStudioState(userId, agentState);
        const now = new Date().toISOString();
        const validPersonas: AiPersonaMode[] = [
          'hybrid_flagship',
          'claude_architect',
          'chatgpt_reasoner',
          'voice_companion',
        ];
        const personaMode: AiPersonaMode = validPersonas.includes(
          req.body?.personaMode
        )
          ? req.body.personaMode
          : 'hybrid_flagship';

        const conv: AiConversation = {
          id: `conv_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          title: String(req.body?.title || 'گفتگوی هوشمند جدید').trim(),
          pinned: false,
          personaMode,
          messages: [],
          createdAt: now,
          updatedAt: now,
        };
        studio.conversations.unshift(conv);
        studio.activeConversationId = conv.id;
        saveUserAiStudioState(userId, studio);
        res.status(201).json({ studioState: studio, conversation: conv });
      } catch (err) {
        sendAgentError(res, err);
      }
    }
  );

  router.post(
    '/ai/conversations/:id/select',
    requireAuth,
    (req: AuthenticatedRequest, res) => {
      const userId = req.user!.userId;
      const convId = String(req.params.id);
      const studio = loadUserAiStudioState(userId);
      if (studio.conversations.some((c) => c.id === convId)) {
        studio.activeConversationId = convId;
        saveUserAiStudioState(userId, studio);
      }
      res.json({ studioState: studio });
    }
  );

  router.post(
    '/ai/conversations/:id/pin',
    requireAuth,
    (req: AuthenticatedRequest, res) => {
      const userId = req.user!.userId;
      const convId = String(req.params.id);
      const studio = loadUserAiStudioState(userId);
      const found = studio.conversations.find((c) => c.id === convId);
      if (found) {
        found.pinned = !found.pinned;
        saveUserAiStudioState(userId, studio);
      }
      res.json({ studioState: studio });
    }
  );

  router.delete(
    '/ai/conversations/:id',
    requireAuth,
    (req: AuthenticatedRequest, res) => {
      const userId = req.user!.userId;
      const convId = String(req.params.id);
      const agentState = loadUserAgentState(userId);
      const studio = loadUserAiStudioState(userId, agentState);
      studio.conversations = studio.conversations.filter((c) => c.id !== convId);
      const healed = normalizeAndHealAiStudioState(
        studio,
        studio.config.ownerName,
        agentState
      );
      saveUserAiStudioState(userId, healed.state);
      res.json({ studioState: healed.state });
    }
  );

  router.post(
    '/ai/tor/probe',
    requireAuth,
    async (req: AuthenticatedRequest, res) => {
      const userId = req.user!.userId;
      const studio = loadUserAiStudioState(userId);
      const host = String(
        req.body?.host || studio.config.torSocksHost || '127.0.0.1'
      ).trim();
      const port = Number(req.body?.port || studio.config.torSocksPort || 9050);
      const status = await probeTorSocks5(host, port, 1500);
      res.json({ torProxyStatus: status });
    }
  );

  router.post(
    '/ai/search',
    requireAuth,
    async (req: AuthenticatedRequest, res) => {
      const userId = req.user!.userId;
      const query = String(req.body?.query || '').trim();
      const mode: WebSearchMode =
        req.body?.mode === 'hybrid_tor_onion'
          ? 'hybrid_tor_onion'
          : 'surface_google';

      if (!query) {
        res.status(400).json({ error: 'عبارت جستجو الزامی است.' });
        return;
      }

      try {
        const host = createSqliteAgentHost(userId);
        const agentState = loadUserAgentState(userId);
        const studioState = loadUserAiStudioState(userId, agentState);

        const search = await executeServerWebSearch({
          query,
          mode,
          config: studioState.config,
          agentState,
          overrides: options?.searchOverrides,
        });

        studioState.searchHistory = [search, ...studioState.searchHistory];
        saveUserAiStudioState(userId, studioState);
        saveUserAgentState(userId, agentState);

        res.json({
          search,
          studioState,
          agentState,
          report: buildAgentProgressReport(agentState, host),
        });
      } catch (err) {
        sendAgentError(res, err);
      }
    }
  );

  router.post(
    '/ai/chat',
    requireAuth,
    async (req: AuthenticatedRequest, res) => {
      const db = getDb();
      const userId = req.user!.userId;
      const prompt = String(req.body?.prompt || '').trim();

      if (!prompt) {
        res.status(400).json({ error: 'متن پیام یا فرمان صوتی الزامی است.' });
        return;
      }

      try {
        const host = createSqliteAgentHost(userId);
        const agentState = loadUserAgentState(userId);
        assertNotEmergencyStopped(agentState);
        const studioState = loadUserAiStudioState(userId, agentState);

        const searchMode: WebSearchMode =
          req.body?.searchMode === 'hybrid_tor_onion'
            ? 'hybrid_tor_onion'
            : req.body?.searchMode === 'surface_google'
            ? 'surface_google'
            : 'off';

        let searchRes = null;
        if (searchMode !== 'off') {
          searchRes = await executeServerWebSearch({
            query: prompt,
            mode: searchMode,
            config: studioState.config,
            agentState,
            overrides: options?.searchOverrides,
          });
        }

        // Optional Multimodal File/Image/Document Attachment Analysis
        let attachmentSummary = null;
        if (req.body?.attachment && req.body.attachment.fileName) {
          attachmentSummary = analyzeAttachmentPayload({
            fileName: String(req.body.attachment.fileName),
            mimeType: String(req.body.attachment.mimeType || ''),
            base64Data: req.body.attachment.base64Data
              ? String(req.body.attachment.base64Data)
              : undefined,
            textContent: req.body.attachment.textContent
              ? String(req.body.attachment.textContent)
              : undefined,
            userPrompt: prompt,
          });
        }

        // Optional Automatic Multi-Site Comparison when 2+ URLs appear with comparison intent
        const extractedUrls = prompt.match(/https?:\/\/[^\s"'<>]+/gi) || [];
        let siteComparison = null;
        if (
          extractedUrls.length >= 2 ||
          (Array.isArray(req.body?.compareUrls) &&
            req.body.compareUrls.length >= 1)
        ) {
          const urlsToInspect = Array.isArray(req.body?.compareUrls)
            ? req.body.compareUrls.map(String)
            : extractedUrls;
          siteComparison = await inspectAndCompareSites(
            urlsToInspect,
            agentState
          );
        }

        const activeConv = studioState.conversations.find(
          (c) =>
            c.id === (req.body?.conversationId || studioState.activeConversationId)
        );

        const externalLlmReply = await callOptionalExternalLlm({
          config: studioState.config,
          prompt,
          conversationMessages: activeConv?.messages,
          searchContext: searchRes,
        });

        const turn = processRezaAiChatTurn({
          studioState,
          agentState,
          host,
          conversationId: req.body?.conversationId
            ? String(req.body.conversationId)
            : undefined,
          prompt,
          voiceInput: Boolean(req.body?.voiceInput),
          personaMode: req.body?.personaMode,
          searchMode,
          precomputedSearch: searchRes,
          attachmentSummary,
          siteComparison,
          externalLlmReply,
        });

        saveUserAiStudioState(userId, turn.studioState);
        saveUserAgentState(userId, turn.agentState);
        recordDailyActivity(db, userId, { xp: 15 });

        res.status(201).json({
          studioState: turn.studioState,
          agentState: turn.agentState,
          conversation: turn.conversation,
          userMessage: turn.userMessage,
          assistantMessage: turn.assistantMessage,
          triggeredMissionId: turn.triggeredMissionId,
          pendingApprovalId: turn.pendingApprovalId,
          report: buildAgentProgressReport(turn.agentState, host),
          user: getUserProfileById(db, userId)!,
        });
      } catch (err) {
        sendAgentError(res, err);
      }
    }
  );

  router.post('/ai/heal', requireAuth, (req: AuthenticatedRequest, res) => {
    const db = getDb();
    const userId = req.user!.userId;
    try {
      const host = createSqliteAgentHost(userId);
      const agentState = loadUserAgentState(userId);
      assertNotEmergencyStopped(agentState);
      const rawStudio = loadUserAiStudioState(userId);

      if (req.body?.injectFault) {
        // Inject real structural faults to verify automatic error detection & self-healing
        rawStudio.config.voiceRate = 99.9;
        rawStudio.config.torSocksPort = -50;
        rawStudio.activeConversationId = 'non_existent_orphan_id';
        if (rawStudio.conversations[0]?.messages.length >= 1) {
          const dupId = rawStudio.conversations[0].messages[0].id;
          rawStudio.conversations[0].messages.push({
            id: dupId,
            role: 'system',
            content: '   ',
            modelUsed: 'fault-test',
            createdAt: new Date().toISOString(),
          });
        }
      }

      const healed = normalizeAndHealAiStudioState(
        rawStudio,
        rawStudio.config.ownerName || 'رضا',
        agentState
      );
      saveUserAiStudioState(userId, healed.state);
      saveUserAgentState(userId, agentState);
      if (healed.healthCheck.repairedCount > 0) {
        recordDailyActivity(db, userId, { xp: 20 });
      }

      res.json({
        studioState: healed.state,
        healthCheck: healed.healthCheck,
        agentState,
        report: buildAgentProgressReport(agentState, host),
        user: getUserProfileById(db, userId)!,
      });
    } catch (err) {
      sendAgentError(res, err);
    }
  });

  // Multimodal File / Image / PDF / CSV / JSON Standalone Analysis Route
  router.post(
    '/ai/analyze-attachment',
    requireAuth,
    (req: AuthenticatedRequest, res) => {
      const userId = req.user!.userId;
      try {
        const agentState = loadUserAgentState(userId);
        assertNotEmergencyStopped(agentState);
        const fileName = String(req.body?.fileName || '').trim();
        if (!fileName) {
          res.status(400).json({ error: 'نام فایل الزامی است.' });
          return;
        }
        const summary = analyzeAttachmentPayload({
          fileName,
          mimeType: String(req.body?.mimeType || ''),
          base64Data: req.body?.base64Data ? String(req.body.base64Data) : undefined,
          textContent: req.body?.textContent ? String(req.body.textContent) : undefined,
          userPrompt: req.body?.prompt ? String(req.body.prompt) : undefined,
        });
        res.json({ summary, analysis: summary });
      } catch (err) {
        sendAgentError(res, err);
      }
    }
  );

  // Website Inspection & Multi-Site Comparison Route
  router.post(
    '/ai/compare-sites',
    requireAuth,
    async (req: AuthenticatedRequest, res) => {
      const userId = req.user!.userId;
      try {
        const agentState = loadUserAgentState(userId);
        const urls = Array.isArray(req.body?.urls)
          ? req.body.urls.map(String).filter(Boolean)
          : [];
        if (urls.length === 0) {
          res.status(400).json({ error: 'حداقل یک آدرس وب‌سایت وارد کنید.' });
          return;
        }
        const comparison = await inspectAndCompareSites(urls, agentState);
        res.json({ comparison });
      } catch (err) {
        sendAgentError(res, err);
      }
    }
  );

  // ========================================================
  // PERSISTENT CLOUD BACKUP, RESTORE & GOOGLE DRIVE SYNC
  // ========================================================
  router.get('/backup/export', requireAuth, (req: AuthenticatedRequest, res) => {
    const userId = req.user!.userId;
    const agentState = loadUserAgentState(userId);
    const studioState = loadUserAiStudioState(userId, agentState);
    const bundle: FullSystemBackupBundle = {
      backupVersion: '4.0.0',
      exportedAt: new Date().toISOString(),
      ownerName: studioState.config.ownerName,
      agentState,
      studioState,
      dynamicModules: loadUserDynamicModules(userId),
      cryptoPortfolio: loadUserCryptoPortfolio(userId),
    };
    res.json({ bundle });
  });

  router.post('/backup/import', requireAuth, (req: AuthenticatedRequest, res) => {
    const userId = req.user!.userId;
    try {
      const currentAgent = loadUserAgentState(userId);
      assertNotEmergencyStopped(currentAgent);
      const bundle = req.body?.bundle as Partial<FullSystemBackupBundle> | undefined;
      if (!bundle || typeof bundle !== 'object') {
        res.status(400).json({ error: 'ساختار فایل پشتیبان نامعتبر است.' });
        return;
      }

      const nextAgent = bundle.agentState
        ? normalizeAgentState(bundle.agentState)
        : currentAgent;
      const healedStudio = normalizeAndHealAiStudioState(
        bundle.studioState,
        bundle.ownerName || 'رضا مددی',
        nextAgent
      );

      saveUserAgentState(userId, nextAgent);
      saveUserAiStudioState(userId, healedStudio.state);
      if (Array.isArray(bundle.dynamicModules)) {
        saveUserDynamicModules(userId, bundle.dynamicModules);
      }
      if (bundle.cryptoPortfolio) {
        saveUserCryptoPortfolio(userId, bundle.cryptoPortfolio);
      }

      const host = createSqliteAgentHost(userId);
      res.json({
        restored: true,
        studioState: healedStudio.state,
        agentState: nextAgent,
        report: buildAgentProgressReport(nextAgent, host),
      });
    } catch (err) {
      sendAgentError(res, err);
    }
  });

  // Cloud / Server Persian Neural TTS Endpoint (/api/ai/tts)
  router.post('/ai/tts', async (req, res) => {
    try {
      const text = String(req.body?.text || '').trim().slice(0, 220);
      if (!text) {
        res.status(400).json({ ok: false, error: 'متن گفتار الزامی است.' });
        return;
      }
      const tl = String(req.body?.lang || 'fa')
        .toLowerCase()
        .startsWith('en')
        ? 'en'
        : 'fa';
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 3500);
      const upstream = await fetch(
        `https://translate.google.com/translate_tts?ie=UTF-8&tl=${tl}&client=tw-ob&q=${encodeURIComponent(
          text
        )}`,
        {
          headers: {
            'User-Agent':
              'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36',
          },
          signal: ctrl.signal,
        }
      );
      clearTimeout(t);
      if (!upstream.ok) {
        res.status(503).json({ ok: false });
        return;
      }
      const buf = Buffer.from(await upstream.arrayBuffer());
      if (buf.byteLength < 200) {
        res.status(503).json({ ok: false });
        return;
      }
      res.json({
        ok: true,
        mimeType: 'audio/mpeg',
        audioBase64: `data:audio/mpeg;base64,${buf.toString('base64')}`,
        byteLength: buf.byteLength,
        engine: 'server_persian_neural_tts',
      });
    } catch {
      res.status(503).json({ ok: false });
    }
  });

  router.post(
    '/backup/google-drive',
    requireAuth,
    async (req: AuthenticatedRequest, res) => {
      const userId = req.user!.userId;
      try {
        const host = createSqliteAgentHost(userId);
        const agentState = loadUserAgentState(userId);
        assertNotEmergencyStopped(agentState);

        const isApproved = agentState.memories.some(
          (m) => m.key === 'owner_approved_gdrive_backup'
        );
        if (!isApproved && agentState.policy.requireApprovalSensitiveAccess) {
          const maxId = agentState.approvals.reduce(
            (m, a) => Math.max(m, a.id),
            400
          );
          const approval = {
            id: maxId + 1,
            missionId: null,
            tool: 'gated_cloud_drive_backup' as const,
            payload: { target: 'google_drive' },
            title: 'درخواست مجوز مالک: ارسال پشتیبان کامل به Google Drive',
            description:
              'ارسال نسخه پشتیبان حافظه، گفتگوها و پورتفولیو به فضای ابری خارجی نیازمند تأیید صریح مالک است.',
            category: 'sensitive_access' as const,
            impactLabel: 'انتقال داده به Google Drive مالک',
            proposedAction: 'آپلود فایل ZehnBartarReza-Backup.json در Google Drive',
            status: 'pending' as const,
            createdAt: new Date().toISOString(),
          };
          agentState.approvals.unshift(approval);
          saveUserAgentState(userId, agentState);
          res.status(202).json({
            status: 'awaiting_owner_approval',
            approvalId: approval.id,
            agentState,
            report: buildAgentProgressReport(agentState, host),
          });
          return;
        }

        const studioState = loadUserAiStudioState(userId, agentState);
        const bundle: FullSystemBackupBundle = {
          backupVersion: '4.0.0',
          exportedAt: new Date().toISOString(),
          ownerName: studioState.config.ownerName,
          agentState,
          studioState,
          dynamicModules: loadUserDynamicModules(userId),
          cryptoPortfolio: loadUserCryptoPortfolio(userId),
        };

        const gdriveToken = process.env.GOOGLE_DRIVE_ACCESS_TOKEN?.trim();
        if (!gdriveToken) {
          res.json({
            status: 'ready_for_client_share',
            message:
              'مجوز مالک تأیید شد. بسته پشتیبان تولید گردید و آماده ذخیره مستقیم در اپلیکیشن Google Drive دستگاه شماست.',
            bundle,
          });
          return;
        }

        const metadata = {
          name: `ZehnBartarReza-Backup-${new Date().toISOString().slice(0, 10)}.json`,
          mimeType: 'application/json',
        };
        const boundary = 'zehnbartar_drive_boundary';
        const multipartBody =
          `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n` +
          JSON.stringify(metadata) +
          `\r\n--${boundary}\r\nContent-Type: application/json\r\n\r\n` +
          JSON.stringify(bundle, null, 2) +
          `\r\n--${boundary}--`;

        const upRes = await fetch(
          'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart',
          {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${gdriveToken}`,
              'Content-Type': `multipart/related; boundary=${boundary}`,
            },
            body: multipartBody,
          }
        );

        if (!upRes.ok) {
          res.json({
            status: 'ready_for_client_share',
            message: 'بسته پشتیبان آماده ذخیره مستقیم در Google Drive دستگاه است.',
            bundle,
          });
          return;
        }

        const fileInfo = (await upRes.json()) as { id?: string; name?: string };
        res.json({
          status: 'uploaded_to_google_drive',
          driveFileId: fileInfo.id,
          driveFileName: fileInfo.name,
          bundle,
        });
      } catch (err) {
        sendAgentError(res, err);
      }
    }
  );

  // ========================================================
  // HOT-SWAPPABLE DYNAMIC MODULE REGISTRY (/api/modules/*)
  // ========================================================
  router.get('/modules', requireAuth, (req: AuthenticatedRequest, res) => {
    const userId = req.user!.userId;
    res.json({ modules: loadUserDynamicModules(userId) });
  });

  router.post(
    '/modules/install',
    requireAuth,
    (req: AuthenticatedRequest, res) => {
      const userId = req.user!.userId;
      try {
        const host = createSqliteAgentHost(userId);
        const agentState = loadUserAgentState(userId);
        const slug = String(req.body?.slug || '').trim();
        const name = String(req.body?.name || '').trim();
        const actionScript = String(req.body?.actionScript || '').trim();

        if (!slug || !name || !actionScript) {
          res
            .status(400)
            .json({ error: 'شناسه (slug)، نام و اسکریپت ماژول الزامی است.' });
          return;
        }

        const approval = requestModuleInstallApproval(agentState, {
          slug,
          name,
          version: String(req.body?.version || '1.0.0'),
          category: req.body?.category || 'custom',
          description: String(req.body?.description || ''),
          enabled: true,
          triggerPattern: String(req.body?.triggerPattern || slug),
          actionScript,
        });
        saveUserAgentState(userId, agentState);

        res.status(202).json({
          status: 'awaiting_owner_approval',
          approvalId: approval.id,
          agentState,
          report: buildAgentProgressReport(agentState, host),
        });
      } catch (err) {
        sendAgentError(res, err);
      }
    }
  );

  router.post(
    '/modules/:id/toggle',
    requireAuth,
    (req: AuthenticatedRequest, res) => {
      const userId = req.user!.userId;
      const modId = String(req.params.id);
      const mods = loadUserDynamicModules(userId);
      const found = mods.find((m) => m.id === modId || m.slug === modId);
      if (found) {
        found.enabled = !found.enabled;
        found.lastUpdatedAt = new Date().toISOString();
        saveUserDynamicModules(userId, mods);
      }
      res.json({ modules: mods });
    }
  );

  router.post(
    '/modules/:id/run',
    requireAuth,
    (req: AuthenticatedRequest, res) => {
      const userId = req.user!.userId;
      const modId = String(req.params.id);
      try {
        const host = createSqliteAgentHost(userId);
        const agentState = loadUserAgentState(userId);
        const mods = loadUserDynamicModules(userId);
        const { module, result } = executeDynamicModule(
          mods,
          agentState,
          modId,
          req.body?.input || {}
        );
        saveUserDynamicModules(userId, mods);
        saveUserAgentState(userId, agentState);
        res.json({
          module,
          result,
          modules: mods,
          report: buildAgentProgressReport(agentState, host),
        });
      } catch (err) {
        sendAgentError(res, err);
      }
    }
  );

  // ========================================================
  // CRYPTO QUANT, BACKTEST, PAPER TRADING & TABDEAL GATE
  // ========================================================
  const VALID_CRYPTO_SYMBOLS: CryptoSymbol[] = [
    'BTCUSDT',
    'ETHUSDT',
    'SOLUSDT',
    'TONUSDT',
  ];

  router.get(
    '/crypto/overview',
    requireAuth,
    async (req: AuthenticatedRequest, res) => {
      const userId = req.user!.userId;
      const rawSym = String(req.query?.symbol || 'BTCUSDT').toUpperCase();
      const symbol: CryptoSymbol = VALID_CRYPTO_SYMBOLS.includes(
        rawSym as CryptoSymbol
      )
        ? (rawSym as CryptoSymbol)
        : 'BTCUSDT';

      const portfolio = loadUserCryptoPortfolio(userId);
      const market = await fetchLiveCryptoMarketData(
        symbol,
        portfolio.usdtIrtRate
      );
      portfolio.usdtIrtRate = market.usdtIrtRate;
      const technical = computeTechnicalIndicators(
        market.candles,
        market.usdtIrtRate
      );
      const fundamental = getFundamentalAndOnChainAnalysis(symbol);
      const backtest = runStrategyBacktest({
        symbol,
        candles: market.candles,
        strategy: 'rsi_mean_reversion',
      });

      res.json({
        symbol,
        dataSource: market.dataSource,
        candles: market.candles.slice(-48),
        technical,
        fundamental,
        backtest,
        portfolio,
      });
    }
  );

  router.post('/crypto/risk', requireAuth, (req: AuthenticatedRequest, res) => {
    const calc = calculatePositionRisk({
      accountBalanceUsdt: Number(req.body?.accountBalanceUsdt) || 10000,
      riskPercent: Number(req.body?.riskPercent) || 1,
      entryPrice: Number(req.body?.entryPrice) || 96000,
      stopLossPrice: Number(req.body?.stopLossPrice) || 93500,
      takeProfitPrice: Number(req.body?.takeProfitPrice) || 102000,
      estimatedWinRatePercent: Number(req.body?.estimatedWinRatePercent) || 55,
    });
    res.json({ riskCalculation: calc });
  });

  router.post(
    '/crypto/backtest',
    requireAuth,
    async (req: AuthenticatedRequest, res) => {
      const rawSym = String(req.body?.symbol || 'BTCUSDT').toUpperCase();
      const symbol: CryptoSymbol = VALID_CRYPTO_SYMBOLS.includes(
        rawSym as CryptoSymbol
      )
        ? (rawSym as CryptoSymbol)
        : 'BTCUSDT';
      const strategy =
        req.body?.strategy === 'ema_crossover'
          ? 'ema_crossover'
          : 'rsi_mean_reversion';
      const market = await fetchLiveCryptoMarketData(symbol);
      const backtest = runStrategyBacktest({
        symbol,
        candles: market.candles,
        strategy,
        initialEquityUsdt: Number(req.body?.initialEquityUsdt) || 1000,
        feePercentPerSide:
          req.body?.feePercentPerSide !== undefined
            ? Number(req.body.feePercentPerSide)
            : 0.25,
      });
      res.json({ backtest, dataSource: market.dataSource });
    }
  );

  router.post(
    '/crypto/paper/open',
    requireAuth,
    (req: AuthenticatedRequest, res) => {
      const userId = req.user!.userId;
      try {
        const agentState = loadUserAgentState(userId);
        const portfolio = loadUserCryptoPortfolio(userId);
        const rawSym = String(req.body?.symbol || 'BTCUSDT').toUpperCase();
        const symbol: CryptoSymbol = VALID_CRYPTO_SYMBOLS.includes(
          rawSym as CryptoSymbol
        )
          ? (rawSym as CryptoSymbol)
          : 'BTCUSDT';

        const position = openPaperTradePosition(portfolio, agentState, {
          symbol,
          side: req.body?.side === 'SHORT' ? 'SHORT' : 'LONG',
          entryPrice: Number(req.body?.entryPrice),
          quantity: Number(req.body?.quantity),
          stopLoss: req.body?.stopLoss ? Number(req.body.stopLoss) : null,
          takeProfit: req.body?.takeProfit ? Number(req.body.takeProfit) : null,
        });

        saveUserCryptoPortfolio(userId, portfolio);
        saveUserAgentState(userId, agentState);
        res.status(201).json({ position, portfolio });
      } catch (err) {
        sendAgentError(res, err);
      }
    }
  );

  router.post(
    '/crypto/paper/close',
    requireAuth,
    (req: AuthenticatedRequest, res) => {
      const userId = req.user!.userId;
      try {
        const agentState = loadUserAgentState(userId);
        const portfolio = loadUserCryptoPortfolio(userId);
        const position = closePaperTradePosition(
          portfolio,
          agentState,
          String(req.body?.positionId || ''),
          Number(req.body?.exitPrice)
        );
        saveUserCryptoPortfolio(userId, portfolio);
        saveUserAgentState(userId, agentState);
        res.json({ position, portfolio });
      } catch (err) {
        sendAgentError(res, err);
      }
    }
  );

  router.post(
    '/crypto/tabdeal/live-order',
    requireAuth,
    (req: AuthenticatedRequest, res) => {
      const userId = req.user!.userId;
      try {
        const host = createSqliteAgentHost(userId);
        const agentState = loadUserAgentState(userId);
        const rawSym = String(req.body?.symbol || 'BTCUSDT').toUpperCase();
        const symbol: CryptoSymbol = VALID_CRYPTO_SYMBOLS.includes(
          rawSym as CryptoSymbol
        )
          ? (rawSym as CryptoSymbol)
          : 'BTCUSDT';

        const approval = requestGatedLiveTabdealOrder(agentState, {
          symbol,
          side: req.body?.side === 'SELL' ? 'SELL' : 'BUY',
          quantity: Math.max(0.0001, Number(req.body?.quantity) || 0.01),
          limitPriceUsdt: Math.max(0.01, Number(req.body?.limitPriceUsdt) || 96000),
        });
        saveUserAgentState(userId, agentState);

        res.status(202).json({
          status: 'blocked_until_owner_approval',
          message:
            'هیچ معامله واقعی بدون اجازه صریح مالک اجرا نمی‌شود. سفارش در دروازه مجوز مالک ثبت شد.',
          approvalId: approval.id,
          approval,
          agentState,
          report: buildAgentProgressReport(agentState, host),
        });
      } catch (err) {
        sendAgentError(res, err);
      }
    }
  );

  return router;
}
