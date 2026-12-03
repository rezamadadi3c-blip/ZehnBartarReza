import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type http from 'node:http';
import { createDatabase, setDbForTests } from '../server/db.js';
import { createAppServer } from '../server/index.js';

describe('Operational Human-Supervised Autonomous AI (Server + Disk SQLite)', () => {
  let server: http.Server;
  let baseUrl = '';
  let tmpDbFile = '';
  let authHeaders: Record<string, string> = {};

  beforeAll(async () => {
    tmpDbFile = path.join(
      os.tmpdir(),
      `zehnbartar-agent-test-${Date.now()}-${Math.random().toString(36).slice(2)}.db`
    );
    const diskDb = createDatabase(tmpDbFile);
    setDbForTests(diskDb);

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

    const regRes = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: 'reza_owner',
        password: 'securePass123',
        displayName: 'رضا مالک سامانه',
        avatarColor: '#06b6d4',
      }),
    });
    expect(regRes.status).toBe(201);
    const { token } = await regRes.json();
    authHeaders = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    };
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    for (const suffix of ['', '-wal', '-shm']) {
      if (fs.existsSync(tmpDbFile + suffix)) {
        fs.unlinkSync(tmpDbFile + suffix);
      }
    }
  });

  it('1. Persistent Memory: stores owner preferences in SQLite and recalls them during task planning', async () => {
    const memRes = await fetch(`${baseUrl}/api/agent/memories`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        key: 'owner_study_focus',
        category: 'user_preference',
        content: 'معماری هوش مصنوعی خودمختار',
        importance: 5,
        pinned: true,
      }),
    });
    expect(memRes.status).toBe(201);
    const memBody = await memRes.json();
    expect(memBody.memory.key).toBe('owner_study_focus');

    // Search memory via query parameter
    const searchRes = await fetch(
      `${baseUrl}/api/agent/memories?q=${encodeURIComponent('معماری هوش')}`,
      { headers: authHeaders }
    );
    expect(searchRes.status).toBe(200);
    const searchBody = await searchRes.json();
    expect(searchBody.memories.length).toBeGreaterThanOrEqual(1);
    expect(searchBody.memories[0].key).toBe('owner_study_focus');
  });

  it('2. Task Planning & Autonomous Step Execution: creates REAL flashcards, habits & focus records in SQLite', async () => {
    const beforeCardsRes = await fetch(`${baseUrl}/api/flashcards`, {
      headers: authHeaders,
    });
    const beforeCards = (await beforeCardsRes.json()).cards;

    const beforeHabitsRes = await fetch(`${baseUrl}/api/habits`, {
      headers: authHeaders,
    });
    const beforeHabits = (await beforeHabitsRes.json()).habits;

    const goalRes = await fetch(`${baseUrl}/api/agent/goal`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        goal: 'پروفایل شناختی را تحلیل کن، برنامه تقویت حافظه با فلش‌کارت لیتنر، عادت روزانه و تمرکز عمیق بساز',
      }),
    });
    expect(goalRes.status).toBe(201);
    const goalBody = await goalRes.json();

    expect(goalBody.mission.status).toBe('completed_autonomously');
    expect(goalBody.mission.progressPercent).toBe(100);
    expect(goalBody.mission.completedSteps).toBe(goalBody.mission.totalSteps);
    expect(goalBody.mission.memoriesUsed).toContain('owner_study_focus');
    expect(goalBody.mission.sideEffects.length).toBeGreaterThanOrEqual(2);

    // Verify REAL side effects in flashcards & habits tables!
    const afterCardsRes = await fetch(`${baseUrl}/api/flashcards`, {
      headers: authHeaders,
    });
    const afterCards = (await afterCardsRes.json()).cards;
    expect(afterCards.length).toBeGreaterThan(beforeCards.length);

    const afterHabitsRes = await fetch(`${baseUrl}/api/habits`, {
      headers: authHeaders,
    });
    const afterHabits = (await afterHabitsRes.json()).habits;
    expect(afterHabits.length).toBeGreaterThan(beforeHabits.length);
  });

  it('3. Error Detection & Self-Healing: detects real DB corruption + missing SQLite indexes and repairs them, plus heals runtime step faults', async () => {
    // Part A: Inject real DB corruption (box=99, accuracy=148.5) & verify automatic detection + repair
    const faultRes = await fetch(`${baseUrl}/api/agent/diagnostics/fault-test`, {
      method: 'POST',
      headers: authHeaders,
    });
    expect(faultRes.status).toBe(200);
    const faultBody = await faultRes.json();
    expect(faultBody.detectedCountBeforeFix).toBeGreaterThanOrEqual(2);
    expect(faultBody.remainingAfterFix).toBe(0);

    // Verify no flashcard in DB has out-of-bounds box > 5 anymore
    const cardsRes = await fetch(`${baseUrl}/api/flashcards`, {
      headers: authHeaders,
    });
    const { cards } = await cardsRes.json();
    for (const c of cards) {
      expect(c.box).toBeGreaterThanOrEqual(1);
      expect(c.box).toBeLessThanOrEqual(5);
      expect(c.correctCount).toBeLessThanOrEqual(c.reviewCount);
    }

    // Part B: Runtime step fault injection -> self-healing retry completes mission
    const runtimeGoalRes = await fetch(`${baseUrl}/api/agent/goal`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        goal: 'بررسی سلامت و اجرای گام تحلیلی با ترمیم خودکار خطا',
        simulateStepFault: true,
      }),
    });
    expect(runtimeGoalRes.status).toBe(201);
    const runtimeBody = await runtimeGoalRes.json();
    expect(runtimeBody.mission.status).toBe('completed_autonomously');
    expect(runtimeBody.mission.progressPercent).toBe(100);
    const healedStep = runtimeBody.mission.steps.find(
      (s: { status: string }) => s.status === 'self_healed'
    );
    expect(healedStep).toBeTruthy();
    expect(healedStep.recoveryApplied).toBeTruthy();
  });

  it('4. Sensitive Actions Require Owner Approval: blocks financial, security & private export until owner approves, and executes real side effect ONLY upon approval', async () => {
    // 4a. Financial gate: 720,000 Toman
    const finRes = await fetch(`${baseUrl}/api/agent/goal`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        goal: 'خرید اشتراک پردازشی به مبلغ ۷۲۰ هزار تومان',
      }),
    });
    expect(finRes.status).toBe(201);
    const finBody = await finRes.json();
    expect(finBody.mission.status).toBe('paused_for_approval');
    expect(finBody.report.approvedFinancialLedgerTotalToman).toBe(0);

    const finApproval = finBody.state.approvals.find(
      (a: { missionId: number; status: string }) =>
        a.missionId === finBody.mission.id && a.status === 'pending'
    );
    expect(finApproval).toBeTruthy();

    // Owner approves -> ledger updates to 720,000!
    const finDecideRes = await fetch(
      `${baseUrl}/api/agent/approvals/${finApproval.id}/decide`,
      {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ approved: true }),
      }
    );
    expect(finDecideRes.status).toBe(200);
    const finDecideBody = await finDecideRes.json();
    expect(finDecideBody.report.approvedFinancialLedgerTotalToman).toBe(720000);

    // 4b. Security gate: Owner REJECTS first -> key version MUST stay 1; then APPROVES second -> key version becomes 2
    const secRes1 = await fetch(`${baseUrl}/api/agent/goal`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        goal: 'تغییر کلید امنیتی و چرخش رمز هسته',
      }),
    });
    const secBody1 = await secRes1.json();
    expect(secBody1.mission.status).toBe('paused_for_approval');
    expect(secBody1.report.securityKeyVersion).toBe(1);

    const secApp1 = secBody1.state.approvals.find(
      (a: { missionId: number; status: string }) =>
        a.missionId === secBody1.mission.id && a.status === 'pending'
    );
    const rejectRes = await fetch(
      `${baseUrl}/api/agent/approvals/${secApp1.id}/decide`,
      {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ approved: false }),
      }
    );
    const rejectBody = await rejectRes.json();
    expect(rejectBody.report.securityKeyVersion).toBe(1);

    // Second security request -> Owner APPROVES -> key version increments to 2!
    const secRes2 = await fetch(`${baseUrl}/api/agent/goal`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        goal: 'چرخش کلید امنیتی نشست‌های فعال',
      }),
    });
    const secBody2 = await secRes2.json();
    const secApp2 = secBody2.state.approvals.find(
      (a: { missionId: number; status: string }) =>
        a.missionId === secBody2.mission.id && a.status === 'pending'
    );
    const approveSecRes = await fetch(
      `${baseUrl}/api/agent/approvals/${secApp2.id}/decide`,
      {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ approved: true }),
      }
    );
    const approveSecBody = await approveSecRes.json();
    expect(approveSecBody.report.securityKeyVersion).toBe(2);
  });

  it('5. Emergency Stop (Kill Switch) & Progress Report + Cross-Restart Persistence', async () => {
    // Create a paused mission first so we can verify emergency stop halts open missions
    const sensRes = await fetch(`${baseUrl}/api/agent/goal`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        goal: 'ارسال به ایمیل و استخراج خروجی کامل داده‌ها',
      }),
    });
    const sensBody = await sensRes.json();
    expect(sensBody.mission.status).toBe('paused_for_approval');

    // Trigger Emergency Stop!
    const stopRes = await fetch(`${baseUrl}/api/agent/emergency-stop`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ reason: 'تست توقف اضطراری فوری مالک' }),
    });
    expect(stopRes.status).toBe(200);
    const stopBody = await stopRes.json();
    expect(stopBody.state.emergencyStop.active).toBe(true);
    expect(stopBody.report.emergencyStopActive).toBe(true);

    const haltedMission = stopBody.state.missions.find(
      (m: { id: number }) => m.id === sensBody.mission.id
    );
    expect(haltedMission.status).toBe('halted_by_emergency');

    // Attempt autonomous goal while Emergency Stop is active -> MUST return 423 Locked!
    const blockedGoalRes = await fetch(`${baseUrl}/api/agent/goal`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ goal: 'ساخت فلش‌کارت جدید در حالت قفل' }),
    });
    expect(blockedGoalRes.status).toBe(423);

    const blockedAutoRes = await fetch(`${baseUrl}/api/agent/automations/run`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({}),
    });
    expect(blockedAutoRes.status).toBe(423);

    // Simulate server DB reconnect from disk file to verify true persistence!
    const reopenedDb = createDatabase(tmpDbFile);
    setDbForTests(reopenedDb);

    const afterRestartStateRes = await fetch(`${baseUrl}/api/agent/state`, {
      headers: authHeaders,
    });
    expect(afterRestartStateRes.status).toBe(200);
    const afterRestartBody = await afterRestartStateRes.json();
    // Emergency stop & security key v2 & memories must still be intact after DB reopen!
    expect(afterRestartBody.state.emergencyStop.active).toBe(true);
    expect(afterRestartBody.report.securityKeyVersion).toBe(2);
    expect(afterRestartBody.report.approvedFinancialLedgerTotalToman).toBe(
      720000
    );
    expect(
      afterRestartBody.state.memories.some(
        (m: { key: string }) => m.key === 'owner_study_focus'
      )
    ).toBe(true);

    // Owner releases Emergency Stop -> agent resumes cleanly
    const resumeRes = await fetch(`${baseUrl}/api/agent/resume`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ note: 'پایان تست اضطراری' }),
    });
    expect(resumeRes.status).toBe(200);
    const resumeBody = await resumeRes.json();
    expect(resumeBody.state.emergencyStop.active).toBe(false);

    const postResumeGoal = await fetch(`${baseUrl}/api/agent/goal`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ goal: 'بهینه‌سازی جعبه لیتنر پس از رفع توقف' }),
    });
    expect(postResumeGoal.status).toBe(201);
  });
});
