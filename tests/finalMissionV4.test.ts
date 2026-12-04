import { describe, expect, it, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type http from 'node:http';
import { createDatabase, setDbForTests } from '../server/db.js';
import { createAppServer } from '../server/index.js';
import {
  createDefaultAiStudioState,
  normalizeAndHealAiStudioState,
} from '../shared/aiStudioEngine.js';
import { analyzeAttachmentPayload } from '../shared/documentAnalyzer.js';
import {
  calculatePositionRisk,
  computeTechnicalIndicators,
  generateDeterministicCandles,
  getFundamentalAndOnChainAnalysis,
  runStrategyBacktest,
} from '../shared/cryptoEngine.js';

describe('Final Mission v4.0.0 — Full End-to-End Verification (Security, Multimodal, Modules, Backup & Crypto/Tabdeal Gate)', () => {
  let server: http.Server;
  let baseUrl = '';
  let tmpDbFile = '';
  let authHeaders: Record<string, string> = {};

  beforeAll(async () => {
    tmpDbFile = path.join(
      os.tmpdir(),
      `zehnbartar-v4-test-${Date.now()}-${Math.random().toString(36).slice(2)}.db`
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
        username: 'reza_v4_owner',
        displayName: 'رضا مددی',
        password: 'StrongOwnerPassword!2026',
      }),
    });
    const regJson = (await regRes.json()) as { token: string };
    authHeaders = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${regJson.token}`,
    };
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    try {
      fs.unlinkSync(tmpDbFile);
    } catch {
      // ignore
    }
  });

  it('enforces Zero Client Secrets and Unlimited Message History (no artificial caps)', () => {
    const base = createDefaultAiStudioState('رضا مددی');
    const manyMessages = Array.from({ length: 140 }, (_, idx) => ({
      id: `msg-${idx}`,
      role: idx % 2 === 0 ? ('user' as const) : ('assistant' as const),
      content: `پیام آزمایشی شماره ${idx + 1}`,
      modelUsed: 'Cloudflare Workers AI',
      createdAt: new Date().toISOString(),
    }));

    const polluted = {
      ...base,
      config: {
        ...base.config,
        openaiApiKey: 'sk-proj-SHOULD_BE_SCRUBBED_IMMEDIATELY',
        anthropicApiKey: 'sk-ant-SHOULD_BE_SCRUBBED_IMMEDIATELY',
      } as unknown as typeof base.config,
      conversations: [
        {
          ...base.conversations[0],
          messages: manyMessages,
        },
      ],
    };

    const { state, healthCheck } = normalizeAndHealAiStudioState(polluted);
    expect(healthCheck.repairedCount).toBeGreaterThan(0);
    expect(
      (state.config as unknown as Record<string, unknown>).openaiApiKey
    ).toBeUndefined();
    expect(
      (state.config as unknown as Record<string, unknown>).anthropicApiKey
    ).toBeUndefined();
    // All 140 messages remain intact (no artificial message cap!)
    expect(state.conversations[0].messages.length).toBe(140);
  });

  it('analyzes PNG images, CSV tables, and JSON documents via Multimodal Analyzer + HTTP API', async () => {
    const pngHeader = Buffer.alloc(32);
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(
      pngHeader,
      0
    );
    pngHeader.writeUInt32BE(640, 16);
    pngHeader.writeUInt32BE(480, 20);

    const imgSummary = analyzeAttachmentPayload({
      fileName: 'chart-btc.png',
      mimeType: 'image/png',
      base64Data: pngHeader.toString('base64'),
    });
    expect(imgSummary.category).toBe('image');
    expect(imgSummary.dimensions).toEqual({
      width: 640,
      height: 480,
      aspectRatio: '4:3',
    });

    const csvRes = await fetch(`${baseUrl}/api/ai/analyze-attachment`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        fileName: 'trades.csv',
        mimeType: 'text/csv',
        textContent:
          'symbol,pnl,win\nBTCUSDT,120.5,1\nETHUSDT,-35.0,0\nSOLUSDT,84.5,1',
      }),
    });
    expect(csvRes.status).toBe(200);
    const csvJson = await csvRes.json();
    expect(csvJson.analysis.category).toBe('csv');
    expect(csvJson.analysis.documentStats.csvRows).toBe(3);

    const jsonSummary = analyzeAttachmentPayload({
      fileName: 'backup-meta.json',
      mimeType: 'application/json',
      textContent: JSON.stringify({
        owner: 'رضا مددی',
        version: '4.0.0',
        active: true,
      }),
    });
    expect(jsonSummary.category).toBe('json');
    expect(jsonSummary.extractedPreview).toContain('رضا مددی');
  });

  it('gates Dynamic Module installation behind Owner Approval over real HTTP + SQLite and executes hot-swapped modules', async () => {
    const installRes = await fetch(`${baseUrl}/api/modules/install`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        slug: 'tabdeal-fee-calc',
        name: 'محاسبه‌گر کارمزد صرافی تبدیل',
        version: '1.2.0',
        category: 'crypto',
        description: 'محاسبه دقیق کارمزد میکر و تیکر در صرافی تبدیل',
        actionScript:
          "const vol = Number(input.volumeUsdt || 500); return { feeUsdt: vol * 0.0025, summary: 'کارمزد محاسبه شد' };",
      }),
    });
    expect(installRes.status).toBe(202);
    const installJson = await installRes.json();
    expect(installJson.status).toBe('awaiting_owner_approval');
    expect(installJson.approvalId).toBeGreaterThan(0);

    // Approve via Owner Approval endpoint -> persists into SQLite without APK reinstall!
    const approveRes = await fetch(
      `${baseUrl}/api/agent/approvals/${installJson.approvalId}/decide`,
      {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ approved: true }),
      }
    );
    expect(approveRes.status).toBe(200);

    const runRes = await fetch(
      `${baseUrl}/api/modules/tabdeal-fee-calc/run`,
      {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ input: { volumeUsdt: 1000 } }),
      }
    );
    expect(runRes.status).toBe(200);
    const runJson = await runRes.json();
    expect(runJson.result.feeUsdt).toBe(2.5);
  });

  it('verifies Crypto Quant Engine, Paper Trading, Full Backup & STRICT Tabdeal Live Order Safety Gate', async () => {
    const candles = generateDeterministicCandles('BTCUSDT', 120);
    const tech = computeTechnicalIndicators(candles, 68500);
    expect(tech.rsi14).toBeGreaterThan(0);
    expect(tech.rsi14).toBeLessThan(100);
    expect(tech.bollingerUpper).toBeGreaterThan(tech.bollingerLower);

    const fund = getFundamentalAndOnChainAnalysis('BTCUSDT');
    expect(fund.fundamentalScoreOutOf100).toBeGreaterThan(80);

    const risk = calculatePositionRisk({
      accountBalanceUsdt: 2000,
      riskPercent: 1.5,
      entryPrice: 90000,
      stopLossPrice: 87300,
      takeProfitPrice: 96000,
    });
    expect(risk.maxRiskAmountUsdt).toBe(30);
    expect(risk.rewardToRiskRatio).toBeGreaterThan(2);

    const bt = runStrategyBacktest({
      symbol: 'BTCUSDT',
      candles,
      strategy: 'rsi_mean_reversion',
      initialEquityUsdt: 1000,
      feePercentPerSide: 0.25,
    });
    expect(bt.candlesTested).toBe(120);

    // Paper Trading over HTTP
    const openPaperRes = await fetch(`${baseUrl}/api/crypto/paper/open`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        symbol: 'ETHUSDT',
        side: 'LONG',
        entryPrice: 3000,
        quantity: 0.5,
      }),
    });
    expect(openPaperRes.status).toBe(201);
    const openPaperJson = await openPaperRes.json();
    expect(openPaperJson.position.status).toBe('OPEN');

    const closePaperRes = await fetch(`${baseUrl}/api/crypto/paper/close`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        positionId: openPaperJson.position.id,
        exitPrice: 3200,
      }),
    });
    expect(closePaperRes.status).toBe(200);
    const closePaperJson = await closePaperRes.json();
    expect(closePaperJson.position.status).toBe('CLOSED');
    expect(closePaperJson.position.realizedPnlUsdt).toBeGreaterThan(90);

    // STRICT TABDEAL LIVE ORDER GATE: Must block until explicit Owner Approval!
    const liveOrderRes = await fetch(
      `${baseUrl}/api/crypto/tabdeal/live-order`,
      {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          symbol: 'BTCUSDT',
          side: 'BUY',
          quantity: 0.01,
          limitPriceUsdt: 92000,
        }),
      }
    );
    expect(liveOrderRes.status).toBe(202);
    const liveOrderJson = await liveOrderRes.json();
    expect(liveOrderJson.status).toBe('blocked_until_owner_approval');
    expect(liveOrderJson.approvalId).toBeGreaterThan(0);

    // Full System Backup Export
    const backupRes = await fetch(`${baseUrl}/api/backup/export`, {
      headers: authHeaders,
    });
    expect(backupRes.status).toBe(200);
    const backupJson = await backupRes.json();
    expect(backupJson.bundle.backupVersion).toBe('4.0.0');
    expect(backupJson.bundle.dynamicModules.length).toBeGreaterThan(0);
  });
});
