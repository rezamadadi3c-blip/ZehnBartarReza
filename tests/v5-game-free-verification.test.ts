import { describe, it, expect, beforeEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { handleLocalApiRequest } from '../src/api/localBackend';
import type {
  AgentProgressReport,
  AgentSystemState,
  CryptoPortfolioState,
  CryptoSymbol,
  DynamicCapabilityModule,
  OhlcvCandle,
  TechnicalIndicatorsSnapshot,
  UserProfile,
} from '../shared/types';

// Polyfill browser localStorage for standalone Android localBackend verification
const memoryStore = new Map<string, string>();
(globalThis as unknown as { localStorage: Storage }).localStorage = {
  getItem: (k: string) => (memoryStore.has(k) ? memoryStore.get(k)! : null),
  setItem: (k: string, v: string) => {
    memoryStore.set(k, String(v));
  },
  removeItem: (k: string) => {
    memoryStore.delete(k);
  },
  clear: () => memoryStore.clear(),
  key: (i: number) => Array.from(memoryStore.keys())[i] ?? null,
  get length() {
    return memoryStore.size;
  },
};

describe('Zehn Bartar Reza v5.0.0 — Game-Free Personal AI Assistant & APK Verification', () => {
  beforeEach(() => {
    memoryStore.clear();
  });

  it('completely removes GamesHub and LeaderboardView and ships only executive AI tabs', () => {
    const root = process.cwd();
    expect(fs.existsSync(path.join(root, 'src/components/GamesHub.tsx'))).toBe(
      false
    );
    expect(
      fs.existsSync(path.join(root, 'src/components/LeaderboardView.tsx'))
    ).toBe(false);

    const appTsx = fs.readFileSync(path.join(root, 'src/App.tsx'), 'utf-8');
    expect(appTsx).not.toContain('GamesHub');
    expect(appTsx).not.toContain('LeaderboardView');
    expect(appTsx).not.toContain('باشگاه مغز');
    expect(appTsx).not.toContain('امتیاز (XP)');

    const dashTsx = fs.readFileSync(
      path.join(root, 'src/components/DashboardView.tsx'),
      'utf-8'
    );
    expect(dashTsx).not.toContain('رتبه و امتیاز');
    expect(dashTsx).not.toContain('باشگاه مغز');
  });

  it('switches crypto symbols properly in standalone Android localBackend and enforces Owner Approval on live Tabdeal orders', async () => {
    const auth = await handleLocalApiRequest<{ token: string }>(
      '/api/auth/demo',
      { method: 'POST' }
    );
    const headers = { Authorization: `Bearer ${auth.token}` };

    const btc = await handleLocalApiRequest<{
      symbol: CryptoSymbol;
      candles: OhlcvCandle[];
      technical: TechnicalIndicatorsSnapshot;
      portfolio: CryptoPortfolioState;
    }>('/api/crypto/overview?symbol=BTCUSDT', { headers });
    const eth = await handleLocalApiRequest<{
      symbol: CryptoSymbol;
      candles: OhlcvCandle[];
      technical: TechnicalIndicatorsSnapshot;
      portfolio: CryptoPortfolioState;
    }>('/api/crypto/overview?symbol=ETHUSDT', { headers });

    expect(btc.symbol).toBe('BTCUSDT');
    expect(eth.symbol).toBe('ETHUSDT');
    expect(btc.technical.lastPrice).toBeGreaterThan(eth.technical.lastPrice);

    // Live Tabdeal order MUST block and create a pending Owner Approval
    const liveGate = await handleLocalApiRequest<{
      status: string;
      approvalId: number;
    }>('/api/crypto/tabdeal/live-order', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        symbol: 'ETHUSDT',
        side: 'BUY',
        quantity: 0.5,
      }),
    });
    expect(liveGate.status).toBe('blocked_until_owner_approval');
    expect(liveGate.approvalId).toBeGreaterThan(0);
  });

  it('installs, approves, and executes hot-swappable Dynamic Modules inside standalone Android localBackend', async () => {
    const auth = await handleLocalApiRequest<{ token: string }>(
      '/api/auth/demo',
      { method: 'POST' }
    );
    const headers = { Authorization: `Bearer ${auth.token}` };

    const installRes = await handleLocalApiRequest<{
      status: string;
      approvalId: number;
    }>('/api/modules/install', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        slug: 'reza-toman-converter',
        name: 'مبدل سریع دلار به تومان رضا',
        version: '1.2.0',
        actionScript:
          'return { usd: Number(input.usd || 100), toman: Number(input.usd || 100) * 84500 };',
      }),
    });
    expect(installRes.status).toBe('awaiting_owner_approval');

    await handleLocalApiRequest<{
      state: AgentSystemState;
      report: AgentProgressReport;
      user: UserProfile;
    }>(`/api/agent/approvals/${installRes.approvalId}/decide`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ approved: true, decision: 'approved' }),
    });

    const mods = await handleLocalApiRequest<{
      modules: DynamicCapabilityModule[];
    }>('/api/modules', { headers });
    expect(mods.modules.some((m) => m.slug === 'reza-toman-converter')).toBe(
      true
    );

    const execRes = await handleLocalApiRequest<{
      result: { usd: number; toman: number };
    }>('/api/modules/reza-toman-converter/run', {
      method: 'POST',
      headers,
      body: JSON.stringify({ input: { usd: 200 } }),
    });
    expect(execRes.result.toman).toBe(16_900_000);
  });
});
