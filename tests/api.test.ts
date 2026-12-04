import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type http from 'node:http';
import { createDatabase, setDbForTests } from '../server/db.js';
import { createAppServer } from '../server/index.js';

describe('Zehn Bartar Full-Stack API Integration', () => {
  let server: http.Server;
  let baseUrl = '';

  beforeAll(async () => {
    const memDb = createDatabase(':memory:');
    setDbForTests(memDb);

    const created = await createAppServer({ dev: false });
    server = created.httpServer;

    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', () => {
        const addr = server.address();
        if (addr && typeof addr === 'object') {
          baseUrl = `http://127.0.0.1:${addr.port}`;
        }
        resolve();
      });
    });
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it('returns healthy status from /api/health', async () => {
    const res = await fetch(`${baseUrl}/api/health`);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.status).toBe('ok');
  });

  it('logs in via demo account and returns rich dashboard data', async () => {
    const authRes = await fetch(`${baseUrl}/api/auth/demo`, { method: 'POST' });
    expect(authRes.status).toBe(200);
    const authBody = await authRes.json();
    expect(authBody.token).toBeTruthy();
    expect(authBody.user.username).toBe('demo');

    const dashRes = await fetch(`${baseUrl}/api/dashboard`, {
      headers: { Authorization: `Bearer ${authBody.token}` },
    });
    expect(dashRes.status).toBe(200);
    const dash = await dashRes.json();
    expect(dash.radar.overallIndex).toBeGreaterThan(20);
    expect(dash.trend14Days).toHaveLength(14);
    expect(dash.dailyQuests).toHaveLength(3);
    expect(dash.dailyQuests.some((q: { id: string }) => q.id === 'quest_games')).toBe(false);
  });

  it('registers a new user, provisions starter content, and records game, leitner, habit & journal actions', async () => {
    const regRes = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: 'test_reza',
        password: 'password123',
        displayName: 'رضا تست',
        avatarColor: '#10b981',
      }),
    });
    expect(regRes.status).toBe(201);
    const { token, user } = await regRes.json();
    expect(user.username).toBe('test_reza');

    const authHeaders = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    };

    // 1. Submit game score
    const scoreRes = await fetch(`${baseUrl}/api/games/score`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        gameType: 'memory_matrix',
        score: 850,
        accuracy: 96,
        levelReached: 6,
        durationSeconds: 50,
      }),
    });
    expect(scoreRes.status).toBe(201);
    const scoreBody = await scoreRes.json();
    expect(scoreBody.isNewRecord).toBe(true);
    expect(scoreBody.xpEarned).toBeGreaterThan(20);

    // 2. Check starter flashcards & review one card into Box 2
    const cardsRes = await fetch(`${baseUrl}/api/flashcards`, {
      headers: authHeaders,
    });
    const { cards } = await cardsRes.json();
    expect(cards.length).toBeGreaterThanOrEqual(8);

    const firstCardId = cards[0].id;
    const revRes = await fetch(
      `${baseUrl}/api/flashcards/${firstCardId}/review`,
      {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ remembered: true }),
      }
    );
    expect(revRes.status).toBe(200);
    const revBody = await revRes.json();
    expect(revBody.box).toBe(2);

    // 3. Toggle a starter habit
    const habitsRes = await fetch(`${baseUrl}/api/habits`, {
      headers: authHeaders,
    });
    const { habits } = await habitsRes.json();
    expect(habits.length).toBeGreaterThanOrEqual(4);

    const toggleRes = await fetch(
      `${baseUrl}/api/habits/${habits[0].id}/toggle`,
      {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({}),
      }
    );
    expect(toggleRes.status).toBe(200);
    const toggleBody = await toggleRes.json();
    expect(toggleBody.completed).toBe(true);

    // 4. Log speed reading session
    const focusRes = await fetch(`${baseUrl}/api/focus/sessions`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        sessionType: 'speed_reading',
        topic: 'تست تندخوانی',
        durationMinutes: 8,
        wpm: 450,
        comprehension: 100,
      }),
    });
    expect(focusRes.status).toBe(201);

    // 5. Add journal entry
    const journalRes = await fetch(`${baseUrl}/api/journal`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        title: 'یادداشت روز اول',
        content: 'تمرکز عالی در تست سیستم',
        gratitude: 'سپاسگزارم',
        tomorrowGoal: 'ادامه تمرین',
        mood: 5,
      }),
    });
    expect(journalRes.status).toBe(201);

    // 6. Test Supervised Autonomous AI Agent:
    // 6a) Safe goal executes autonomously end-to-end
    const safeGoalRes = await fetch(`${baseUrl}/api/agent/goal`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        goal: 'بررسی سرعت کوئری‌ها و نوشتن تست خودکار بهینه‌سازی',
      }),
    });
    expect(safeGoalRes.status).toBe(201);
    const safeGoalBody = await safeGoalRes.json();
    expect(safeGoalBody.mission.status).toBe('completed_autonomously');

    // 6b) Sensitive financial goal pauses and asks for human approval
    const finGoalRes = await fetch(`${baseUrl}/api/agent/goal`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        goal: 'خرید اشتراک سرور ابری به مبلغ ۹۰۰ هزار تومان',
      }),
    });
    expect(finGoalRes.status).toBe(201);
    const finGoalBody = await finGoalRes.json();
    expect(finGoalBody.mission.status).toBe('paused_for_approval');

    const pendingApproval = finGoalBody.state.approvals.find(
      (a: { missionId: number; status: string }) =>
        a.missionId === finGoalBody.mission.id && a.status === 'pending'
    );
    expect(pendingApproval).toBeTruthy();

    // 6c) Human supervisor approves -> mission completes
    const approveRes = await fetch(
      `${baseUrl}/api/agent/approvals/${pendingApproval.id}/decide`,
      {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ approved: true }),
      }
    );
    expect(approveRes.status).toBe(200);
    const approveBody = await approveRes.json();
    const updatedMission = approveBody.state.missions.find(
      (m: { id: number }) => m.id === finGoalBody.mission.id
    );
    expect(updatedMission.status).toBe('approved_and_completed');
  });
});
