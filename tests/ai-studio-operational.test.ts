import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import express from 'express';
import http from 'node:http';
import net from 'node:net';
import type { AddressInfo } from 'node:net';
import { createDatabase, setDbForTests } from '../server/db';
import { createApiRouter } from '../server/routes';
import { handleLocalApiRequest } from '../src/api/localBackend';
import type {
  AgentProgressReport,
  AgentSystemState,
  AiChatMessage,
  AiStudioState,
  TorProxyStatus,
  WebSearchResponse,
} from '../shared/types';

describe('Reza Exclusive AI Studio — Full Operational Verification (ChatGPT + Claude + Voice + Google + Tor SOCKS5 + Supervised Autonomy)', () => {
  let apiServer: http.Server;
  let apiBaseUrl = '';

  let mockWebServer: http.Server;
  let mockWebPort = 0;

  let mockSocksServer: net.Server;
  let mockSocksPort = 0;
  let socksDomainsRequested: string[] = [];

  beforeAll(async () => {
    const memDb = createDatabase(':memory:');
    setDbForTests(memDb);

    // 1. Real Local HTTP Server serving Google CSE JSON, Wikipedia JSON, and simulated .onion Research Index
    mockWebServer = http.createServer((req, res) => {
      const url = new URL(req.url || '/', 'http://127.0.0.1');
      if (url.pathname === '/customsearch') {
        const q = url.searchParams.get('q') || '';
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(
          JSON.stringify({
            items: [
              {
                title: `نتیجه رسمی Google برای: ${q}`,
                link: `https://www.google.com/search?q=${encodeURIComponent(q)}`,
                snippet:
                  'یافته بازیابی‌شده از درگاه Google Custom Search JSON API با شاخص ارتباط بالا.',
              },
            ],
          })
        );
        return;
      }

      if (url.pathname === '/wiki') {
        const q = url.searchParams.get('srsearch') || '';
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(
          JSON.stringify({
            query: {
              search: [
                {
                  title: `مقاله علمی ${q}`,
                  snippet: 'خلاصه استخراج‌شده از دانشنامه آزاد وب.',
                },
              ],
            },
          })
        );
        return;
      }

      if (url.pathname === '/onion-research') {
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(
          JSON.stringify({
            results: [
              {
                title: 'فهرست پژوهشی سرویس پیازی رمزنگاری (Tor v3 Onion)',
                url: 'http://privacyresearch7v3xyz.onion/docs/zero-knowledge',
                snippet:
                  'مستندات فنی پروتکل‌های حفظ حریم خصوصی و رمزنگاری لایه‌ای دریافت‌شده از تونل SOCKS5.',
              },
            ],
          })
        );
        return;
      }

      res.writeHead(404);
      res.end('Not Found');
    });

    await new Promise<void>((resolve) =>
      mockWebServer.listen(0, '127.0.0.1', () => resolve())
    );
    mockWebPort = (mockWebServer.address() as AddressInfo).port;

    // 2. Real RFC 1928 Binary TCP SOCKS5 Proxy Server (simulating local Tor daemon 127.0.0.1:9050)
    mockSocksServer = net.createServer((clientSocket) => {
      let stage: 'greeting' | 'connect' | 'piping' = 'greeting';
      let buf = Buffer.alloc(0);

      clientSocket.on('data', (chunk: Buffer) => {
        if (stage === 'piping') return;
        buf = Buffer.concat([buf, chunk]);

        if (stage === 'greeting') {
          if (buf.length < 3) return;
          // Verify client speaks SOCKS v5
          if (buf[0] !== 0x05) {
            clientSocket.destroy();
            return;
          }
          buf = buf.subarray(2 + buf[1]);
          stage = 'connect';
          clientSocket.write(Buffer.from([0x05, 0x00]));
        }

        if (stage === 'connect') {
          if (buf.length < 5) return;
          const atyp = buf[3];
          if (atyp === 0x03) {
            const domainLen = buf[4];
            if (buf.length < 5 + domainLen + 2) return;
            const domain = buf.subarray(5, 5 + domainLen).toString('utf8');
            socksDomainsRequested.push(domain);
            stage = 'piping';

            // Connect upstream to our local HTTP server (resolving .onion inside the proxy tunnel!)
            const upstream = net.connect(mockWebPort, '127.0.0.1', () => {
              // Reply SOCKS5 success: VER=5, REP=0, RSV=0, ATYP=1, BND.ADDR=127.0.0.1, BND.PORT=0
              clientSocket.write(
                Buffer.from([0x05, 0x00, 0x00, 0x01, 127, 0, 0, 1, 0, 0])
              );
              clientSocket.pipe(upstream);
              upstream.pipe(clientSocket);
            });
            upstream.on('error', () => clientSocket.destroy());
          }
        }
      });
    });

    await new Promise<void>((resolve) =>
      mockSocksServer.listen(0, '127.0.0.1', () => resolve())
    );
    mockSocksPort = (mockSocksServer.address() as AddressInfo).port;

    // 3. Express Full-Stack API Server wired with deterministic upstream URLs
    const app = express();
    app.use(express.json());
    app.use(
      '/api',
      createApiRouter({
        searchOverrides: {
          googleApiBaseUrl: `http://127.0.0.1:${mockWebPort}/customsearch`,
          publicSearchBaseUrl: `http://127.0.0.1:${mockWebPort}/wiki`,
          torTargetSearchUrl: `http://privacyresearch7v3xyz.onion/onion-research`,
        },
      })
    );

    apiServer = app.listen(0, '127.0.0.1');
    await new Promise<void>((resolve) => apiServer.once('listening', resolve));
    const port = (apiServer.address() as AddressInfo).port;
    apiBaseUrl = `http://127.0.0.1:${port}`;
  });

  afterAll(async () => {
    await Promise.all([
      new Promise<void>((r) => apiServer.close(() => r())),
      new Promise<void>((r) => mockWebServer.close(() => r())),
      new Promise<void>((r) => mockSocksServer.close(() => r())),
    ]);
  });

  async function apiCall<T>(
    path: string,
    token: string,
    init: RequestInit = {}
  ): Promise<{ status: number; data: T }> {
    const res = await fetch(`${apiBaseUrl}${path}`, {
      ...init,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
        ...(init.headers as Record<string, string>),
      },
    });
    const data = (await res.json()) as T;
    return { status: res.status, data };
  }

  it('1) Persists personal memories from chat, recalls across new conversations, builds Claude Artifacts, and handles Voice turns', async () => {
    const authRes = await fetch(`${apiBaseUrl}/api/auth/demo`, { method: 'POST' });
    const { token } = (await authRes.json()) as { token: string };

    // Teach Reza's AI a personal preference
    const turn1 = await apiCall<{
      studioState: AiStudioState;
      agentState: AgentSystemState;
      assistantMessage: AiChatMessage;
    }>('/api/ai/chat', token, {
      method: 'POST',
      body: JSON.stringify({
        prompt:
          'یادت بمونه هدف من تسلط بر معماری سیستم‌های توزیع‌شده و مطالعه روزانه ۹۰ دقیقه است',
        searchMode: 'off',
      }),
    });

    expect(turn1.status).toBe(201);
    expect(turn1.data.assistantMessage.memoriesStored?.length).toBeGreaterThan(0);
    expect(
      turn1.data.agentState.memories.some((m) =>
        m.content.includes('معماری سیستم‌های توزیع‌شده')
      )
    ).toBe(true);

    // Create a brand new conversation and verify cross-conversation persistent memory recall + Claude HTML Artifact
    const newConv = await apiCall<{
      conversation: { id: string };
    }>('/api/ai/conversations', token, {
      method: 'POST',
      body: JSON.stringify({
        title: 'کارگاه ساخت ابزار',
        personaMode: 'claude_architect',
      }),
    });
    expect(newConv.status).toBe(201);

    const turn2 = await apiCall<{
      assistantMessage: AiChatMessage;
    }>('/api/ai/chat', token, {
      method: 'POST',
      body: JSON.stringify({
        conversationId: newConv.data.conversation.id,
        prompt:
          'بر اساس معماری سیستم‌های توزیع‌شده یک ماشین حساب مهندسی تعاملی به صورت آرتیفکت بساز',
        voiceInput: true,
        searchMode: 'off',
      }),
    });

    expect(turn2.status).toBe(201);
    expect(turn2.data.assistantMessage.artifacts?.length).toBe(1);
    expect(turn2.data.assistantMessage.artifacts?.[0].type).toBe('html');
    expect(turn2.data.assistantMessage.artifacts?.[0].content).toContain('<html');
    expect(turn2.data.assistantMessage.reasoningSteps?.length).toBeGreaterThanOrEqual(2);
    expect(
      turn2.data.assistantMessage.memoriesRecalled?.some((c) =>
        c.includes('معماری سیستم‌های توزیع‌شده')
      )
    ).toBe(true);
  });

  it('2) Triggers real autonomous multi-step planning & SQLite mutations directly from AI Chat', async () => {
    const authRes = await fetch(`${apiBaseUrl}/api/auth/demo`, { method: 'POST' });
    const { token } = (await authRes.json()) as { token: string };

    const beforeCards = await apiCall<{ cards: unknown[] }>(
      '/api/flashcards',
      token
    );

    const chatMission = await apiCall<{
      triggeredMissionId?: number;
      report: AgentProgressReport;
      assistantMessage: AiChatMessage;
    }>('/api/ai/chat', token, {
      method: 'POST',
      body: JSON.stringify({
        prompt:
          'یک ماموریت اجرا کن و فلش‌کارت لیتنر و عادت روزانه برای تقویت حافظه بساز',
        searchMode: 'off',
      }),
    });

    expect(chatMission.status).toBe(201);
    expect(chatMission.data.triggeredMissionId).toBeDefined();
    expect(chatMission.data.report.realDbMutationsCount).toBeGreaterThan(0);

    const afterCards = await apiCall<{ cards: unknown[] }>(
      '/api/flashcards',
      token
    );
    expect(afterCards.data.cards.length).toBeGreaterThan(
      beforeCards.data.cards.length
    );
  });

  it('3) Executes Google + Web search, enforces Owner Approval Gate before SOCKS5 Tor .onion routing, tunnels over real binary SOCKS5 after owner approval, and blocks illegal queries', async () => {
    const authRes = await fetch(`${apiBaseUrl}/api/auth/demo`, { method: 'POST' });
    const { token } = (await authRes.json()) as { token: string };

    // Configure local SOCKS5 Tor port to our real test SOCKS5 server
    await apiCall('/api/ai/config', token, {
      method: 'PUT',
      body: JSON.stringify({
        torSocksHost: '127.0.0.1',
        torSocksPort: mockSocksPort,
      }),
    });

    // Probe live SOCKS5 handshake
    const probe = await apiCall<{ torProxyStatus: TorProxyStatus }>(
      '/api/ai/tor/probe',
      token,
      { method: 'POST', body: JSON.stringify({}) }
    );
    expect(probe.data.torProxyStatus.daemonReachable).toBe(true);
    expect(probe.data.torProxyStatus.latencyMs).toBeGreaterThanOrEqual(1);

    // Surface Google + Wikipedia search works immediately without owner gate
    const googleSearch = await apiCall<{ search: WebSearchResponse }>(
      '/api/ai/search',
      token,
      {
        method: 'POST',
        body: JSON.stringify({
          query: 'هوش مصنوعی خودمختار',
          mode: 'surface_google',
        }),
      }
    );
    expect(googleSearch.data.search.safetyDecision).toBe('allowed');
    expect(
      googleSearch.data.search.results.some((r) => r.sourceType === 'google_cse')
    ).toBe(true);
    expect(googleSearch.data.search.googleDirectLinks.intentUri).toContain(
      'com.google.android.googlequicksearchbox'
    );

    // Ethical safety policy blocks illegal dark-web requests
    const blocked = await apiCall<{ search: WebSearchResponse }>(
      '/api/ai/search',
      token,
      {
        method: 'POST',
        body: JSON.stringify({
          query: 'خرید مواد مخدر و کارت دزدی',
          mode: 'hybrid_tor_onion',
        }),
      }
    );
    expect(blocked.data.search.safetyDecision).toBe('blocked_policy');
    expect(blocked.data.search.results).toHaveLength(0);

    // Legitimate Tor onion research MUST pause at Owner Approval Gate first!
    socksDomainsRequested = [];
    const gatedTor = await apiCall<{
      search: WebSearchResponse;
      agentState: AgentSystemState;
    }>('/api/ai/search', token, {
      method: 'POST',
      body: JSON.stringify({
        query: 'پروتکل رمزنگاری دانش صفر و حریم خصوصی',
        mode: 'hybrid_tor_onion',
      }),
    });

    expect(gatedTor.data.search.safetyDecision).toBe('awaiting_owner_approval');
    expect(gatedTor.data.search.approvalId).toBeDefined();
    // Crucial proof: zero SOCKS5 CONNECT requests were sent before Owner Approval!
    expect(socksDomainsRequested).toHaveLength(0);

    // Owner approves the Tor session gate
    const approveRes = await apiCall<{ state: AgentSystemState }>(
      `/api/agent/approvals/${gatedTor.data.search.approvalId}/decide`,
      token,
      {
        method: 'POST',
        body: JSON.stringify({ decision: 'approved' }),
      }
    );
    expect(approveRes.status).toBe(200);

    // Re-run Tor research search -> now tunnels through real binary SOCKS5 with ATYP=0x03 (.onion)!
    const approvedTor = await apiCall<{ search: WebSearchResponse }>(
      '/api/ai/search',
      token,
      {
        method: 'POST',
        body: JSON.stringify({
          query: 'پروتکل رمزنگاری دانش صفر و حریم خصوصی',
          mode: 'hybrid_tor_onion',
        }),
      }
    );

    expect(approvedTor.data.search.safetyDecision).toBe('allowed');
    expect(socksDomainsRequested).toContain('privacyresearch7v3xyz.onion');
    expect(
      approvedTor.data.search.results.some(
        (r) => r.sourceType === 'tor_socks5_onion' && r.verifiedViaProxy === true
      )
    ).toBe(true);
  });

  it('4) Detects & self-heals injected AI Studio faults and enforces Emergency Stop (HTTP 423) across all AI & search endpoints', async () => {
    const authRes = await fetch(`${apiBaseUrl}/api/auth/demo`, { method: 'POST' });
    const { token } = (await authRes.json()) as { token: string };

    // Fault injection + automated self-healing verification
    const healRes = await apiCall<{
      studioState: AiStudioState;
      healthCheck: { repairedCount: number; issuesDetected: string[] };
      report: AgentProgressReport;
    }>('/api/ai/heal', token, {
      method: 'POST',
      body: JSON.stringify({ injectFault: true }),
    });

    expect(healRes.status).toBe(200);
    expect(healRes.data.healthCheck.repairedCount).toBeGreaterThanOrEqual(3);
    expect(healRes.data.studioState.config.voiceRate).toBe(1.05);
    expect(healRes.data.studioState.config.torSocksPort).toBe(9050);
    expect(healRes.data.report.selfHealedErrorsCount).toBeGreaterThanOrEqual(3);

    // Activate Emergency Stop Kill Switch
    await apiCall('/api/agent/emergency-stop', token, {
      method: 'POST',
      body: JSON.stringify({ reason: 'تست قفل اضطراری کل سامانه' }),
    });

    const lockedChat = await apiCall<{ error: string }>('/api/ai/chat', token, {
      method: 'POST',
      body: JSON.stringify({ prompt: 'آیا در حالت قفل اجرا می‌شوی؟' }),
    });
    expect(lockedChat.status).toBe(423);

    const lockedSearch = await apiCall<{ error: string }>(
      '/api/ai/search',
      token,
      {
        method: 'POST',
        body: JSON.stringify({ query: 'تست قفل', mode: 'surface_google' }),
      }
    );
    expect(lockedSearch.status).toBe(423);

    // Release Emergency Stop and verify instant recovery
    await apiCall('/api/agent/resume', token, {
      method: 'POST',
      body: JSON.stringify({ note: 'پایان تست اضطراری' }),
    });

    const unlockedChat = await apiCall<{ assistantMessage: AiChatMessage }>(
      '/api/ai/chat',
      token,
      {
        method: 'POST',
        body: JSON.stringify({ prompt: 'سلام دوباره پس از بازگشایی قفل' }),
      }
    );
    expect(unlockedChat.status).toBe(201);
  });

  it('5) Verifies full offline Android & Edge parity via localBackend (/api/ai/*)', async () => {
    const storageMap = new Map<string, string>();
    (globalThis as unknown as { localStorage: Storage }).localStorage = {
      getItem: (k: string) => storageMap.get(k) ?? null,
      setItem: (k: string, v: string) => {
        storageMap.set(k, v);
      },
      removeItem: (k: string) => {
        storageMap.delete(k);
      },
      clear: () => storageMap.clear(),
      key: (i: number) => Array.from(storageMap.keys())[i] ?? null,
      get length() {
        return storageMap.size;
      },
    };

    const demo = await handleLocalApiRequest<{ token: string }>(
      '/api/auth/demo',
      { method: 'POST' }
    );
    const hdrs = { Authorization: `Bearer ${demo.token}` };

    const chatRes = await handleLocalApiRequest<{
      assistantMessage: AiChatMessage;
    }>('/api/ai/chat', {
      method: 'POST',
      headers: hdrs,
      body: JSON.stringify({
        prompt: 'یادت بمونه در نسخه اندروید آفلاین هم نمودار معماری شبکه عصبی بکش',
        voiceInput: true,
        searchMode: 'hybrid_tor_onion',
      }),
    });

    expect(chatRes.assistantMessage.pendingApprovalId).toBeDefined();
    expect(chatRes.assistantMessage.artifacts?.[0].type).toBe('svg');
  }, 30_000);
});
