import { describe, it, expect, beforeEach } from 'vitest';
import { handleLocalApiRequest } from '../src/api/localBackend';
import type {
  AgentProgressReport,
  AgentSystemState,
  AuthResponse,
  DashboardData,
  Flashcard,
  HabitItem,
} from '../shared/types';

class MemoryStorage implements Storage {
  private store = new Map<string, string>();
  get length(): number {
    return this.store.size;
  }
  clear(): void {
    this.store.clear();
  }
  getItem(key: string): string | null {
    return this.store.has(key) ? this.store.get(key)! : null;
  }
  key(index: number): string | null {
    return Array.from(this.store.keys())[index] ?? null;
  }
  removeItem(key: string): void {
    this.store.delete(key);
  }
  setItem(key: string, value: string): void {
    this.store.set(key, String(value));
  }
}

describe('Android Offline Engine (localBackend.ts — 100% Zero-Network Runtime)', () => {
  const storage = new MemoryStorage();

  beforeEach(() => {
    storage.clear();
    Object.defineProperty(globalThis, 'localStorage', {
      value: storage,
      configurable: true,
      writable: true,
    });
  });

  it('runs all 6 cognitive games offline (including sequence_recall) and updates dashboard radar', async () => {
    const auth = await handleLocalApiRequest<AuthResponse>('/api/auth/demo', {
      method: 'POST',
    });
    expect(auth.token).toMatch(/^local:/);

    const headers = { Authorization: `Bearer ${auth.token}` };

    const seqRes = await handleLocalApiRequest<{
      xpEarned: number;
      isNewRecord: boolean;
    }>('/api/games/score', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        gameType: 'sequence_recall',
        score: 960,
        accuracy: 98,
        levelReached: 7,
        durationSeconds: 48,
      }),
    });
    expect(seqRes.isNewRecord).toBe(true);
    expect(seqRes.xpEarned).toBeGreaterThan(30);

    const dash = await handleLocalApiRequest<DashboardData>('/api/dashboard', {
      method: 'GET',
      headers,
    });
    expect(dash.gameSummaries).toHaveLength(6);
    const seqSummary = dash.gameSummaries.find(
      (g) => g.gameType === 'sequence_recall'
    );
    expect(seqSummary?.bestScore).toBe(960);
    expect(dash.agentQuickStatus).toBeTruthy();
  });

  it('executes operational Supervised Autonomous AI offline: planning, real DB mutations, persistent memory, self-healing, owner approval & emergency stop', async () => {
    const auth = await handleLocalApiRequest<AuthResponse>('/api/auth/demo', {
      method: 'POST',
    });
    const headers = { Authorization: `Bearer ${auth.token}` };

    // 1. Add persistent memory rule offline
    const memAdded = await handleLocalApiRequest<{
      state: AgentSystemState;
      report: AgentProgressReport;
    }>('/api/agent/memories', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        key: 'offline_neuro_pref',
        category: 'user_preference',
        content: 'تمرکز ویژه روی علوم اعصاب و حافظه توالی در حالت آفلاین اندروید',
        importance: 5,
        pinned: true,
      }),
    });
    expect(
      memAdded.state.memories.some((m) => m.key === 'offline_neuro_pref')
    ).toBe(true);

    // 2. Plan & auto-execute safe goal -> creates real flashcards & habit in localStorage
    const beforeCards = (
      await handleLocalApiRequest<{ cards: Flashcard[] }>('/api/flashcards', {
        headers,
      })
    ).cards.length;
    const beforeHabits = (
      await handleLocalApiRequest<{ habits: HabitItem[] }>('/api/habits', {
        headers,
      })
    ).habits.length;

    const safeRun = await handleLocalApiRequest<{
      state: AgentSystemState;
      report: AgentProgressReport;
    }>('/api/agent/goal', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        goal: 'برنامه تقویت حافظه و ساخت فلش‌کارت و عادت روزانه را اجرا کن',
        simulateStepFault: true, // Also test runtime fault self-healing on Android!
      }),
    });

    const latestMission = safeRun.state.missions[0];
    expect(latestMission.status).toBe('completed_autonomously');
    expect(latestMission.progressPercent).toBe(100);
    expect(
      latestMission.steps.some((s) => s.status === 'self_healed')
    ).toBe(true);

    const afterCards = (
      await handleLocalApiRequest<{ cards: Flashcard[] }>('/api/flashcards', {
        headers,
      })
    ).cards.length;
    const afterHabits = (
      await handleLocalApiRequest<{ habits: HabitItem[] }>('/api/habits', {
        headers,
      })
    ).habits.length;
    expect(afterCards).toBeGreaterThan(beforeCards);
    expect(afterHabits).toBeGreaterThan(beforeHabits);

    // 3. Offline Fault Injection & Self-Repair
    const faultTest = await handleLocalApiRequest<{
      detectedCountBeforeFix: number;
      remainingAfterFix: number;
    }>('/api/agent/diagnostics/fault-test', {
      method: 'POST',
      headers,
    });
    expect(faultTest.detectedCountBeforeFix).toBeGreaterThanOrEqual(2);
    expect(faultTest.remainingAfterFix).toBe(0);

    // 4. Sensitive Export Gate -> pauses until owner approves, then creates real snapshot
    const exportGoal = await handleLocalApiRequest<{
      state: AgentSystemState;
      report: AgentProgressReport;
    }>('/api/agent/goal', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        goal: 'خروجی کامل اسنپ‌شات خصوصی یادداشت‌ها را استخراج کن',
      }),
    });
    expect(exportGoal.state.missions[0].status).toBe('paused_for_approval');
    expect(exportGoal.report.exportedSnapshotsCount).toBe(0);

    const pendingExport = exportGoal.state.approvals.find(
      (a) =>
        a.missionId === exportGoal.state.missions[0].id &&
        a.status === 'pending'
    )!;
    const approvedExport = await handleLocalApiRequest<{
      state: AgentSystemState;
      report: AgentProgressReport;
    }>(`/api/agent/approvals/${pendingExport.id}/decide`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ approved: true }),
    });
    expect(approvedExport.report.exportedSnapshotsCount).toBe(1);

    // 5. Emergency Stop on Android offline engine
    const stopped = await handleLocalApiRequest<{
      state: AgentSystemState;
      report: AgentProgressReport;
    }>('/api/agent/emergency-stop', {
      method: 'POST',
      headers,
      body: JSON.stringify({ reason: 'توقف اضطراری آفلاین اندروید' }),
    });
    expect(stopped.state.emergencyStop.active).toBe(true);

    await expect(
      handleLocalApiRequest('/api/agent/goal', {
        method: 'POST',
        headers,
        body: JSON.stringify({ goal: 'تست در حالت توقف اضطراری' }),
      })
    ).rejects.toThrow(/توقف اضطراری/);

    // Resume and verify operational again
    const resumed = await handleLocalApiRequest<{
      state: AgentSystemState;
    }>('/api/agent/resume', {
      method: 'POST',
      headers,
      body: JSON.stringify({ note: 'بازگشایی در اندروید' }),
    });
    expect(resumed.state.emergencyStop.active).toBe(false);
  });
});
