import type {
  AgentSystemState,
  RezaPersonalAiConfig,
  ServerProviderStatus,
  SiteComparisonResult,
  SiteInspectionItem,
  TorProxyStatus,
  WebSearchCitation,
  WebSearchMode,
  WebSearchResponse,
} from '../shared/types.js';
import { assertNotEmergencyStopped } from '../shared/agentEngine.js';
import {
  buildGoogleAppDeepLinks,
  buildLocalRagCitations,
  ensureTorApprovalRequest,
  evaluateSearchSafety,
  isTorSessionApprovedByOwner,
} from '../shared/aiStudioEngine.js';
import { fetchViaSocks5, probeTorSocks5 } from './socks5.js';

export interface WebSearchTestOverrides {
  googleApiBaseUrl?: string;
  publicSearchBaseUrl?: string;
  torTargetSearchUrl?: string;
}

export function getServerProviderStatus(): ServerProviderStatus {
  return {
    cloudflareWorkersAi: false,
    openaiConfigured: Boolean(process.env.OPENAI_API_KEY?.trim()),
    anthropicConfigured: Boolean(process.env.ANTHROPIC_API_KEY?.trim()),
    geminiConfigured: Boolean(process.env.GEMINI_API_KEY?.trim()),
    googleCseConfigured: Boolean(
      process.env.GOOGLE_CSE_API_KEY?.trim() &&
        process.env.GOOGLE_CSE_CX?.trim()
    ),
    tabdealApiConfigured: Boolean(
      process.env.TABDEAL_API_KEY?.trim() &&
        process.env.TABDEAL_API_SECRET?.trim()
    ),
    googleDriveBackupConfigured: Boolean(
      process.env.GOOGLE_DRIVE_ACCESS_TOKEN?.trim()
    ),
  };
}

function stripHtmlTags(raw: string): string {
  return raw
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ')
    .trim();
}

async function fetchJsonWithTimeout<T>(
  url: string,
  timeoutMs = 2800
): Promise<T | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        Accept: 'application/json',
        'User-Agent': 'ZehnBartarReza/4.0',
      },
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function inspectAndCompareSites(
  urls: string[],
  agentState: AgentSystemState
): Promise<SiteComparisonResult> {
  assertNotEmergencyStopped(agentState);
  const cleanUrls = urls
    .map((u) => u.trim())
    .filter(Boolean)
    .map((u) => (/^https?:\/\//i.test(u) ? u : `https://${u}`));

  const sites: SiteInspectionItem[] = await Promise.all(
    cleanUrls.map(async (targetUrl): Promise<SiteInspectionItem> => {
      const start = Date.now();
      const isHttps = targetUrl.toLowerCase().startsWith('https://');
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 4500);
      try {
        const res = await fetch(targetUrl, {
          signal: ctrl.signal,
          headers: { 'User-Agent': 'ZehnBartarReza-SiteComparator/4.0' },
        });
        const html = await res.text();
        const latencyMs = Math.max(1, Date.now() - start);

        const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
        const descMatch = html.match(
          /<meta[^>]+name=["']description["'][^>]+content=["']([^"']*)["']/i
        );
        const headingsCount = (html.match(/<h[1-3]\b/gi) || []).length;
        const linksCount = (html.match(/<a\s+[^>]*href=/gi) || []).length;
        const plain = stripHtmlTags(html);
        const wordCount = plain ? plain.split(/\s+/).length : 0;

        const secHeaders: string[] = [];
        for (const h of [
          'strict-transport-security',
          'content-security-policy',
          'x-frame-options',
          'x-content-type-options',
        ]) {
          if (res.headers.get(h)) secHeaders.push(h);
        }

        return {
          url: targetUrl,
          reachable: res.ok,
          statusCode: res.status,
          latencyMs,
          isHttps,
          title: titleMatch ? stripHtmlTags(titleMatch[1]) : targetUrl,
          description: descMatch ? descMatch[1].trim() : '',
          headingsCount,
          linksCount,
          wordCount,
          securityHeaders: secHeaders,
          summaryExcerpt: plain.slice(0, 260),
        };
      } catch (err) {
        return {
          url: targetUrl,
          reachable: false,
          statusCode: 0,
          latencyMs: Math.max(1, Date.now() - start),
          isHttps,
          title: targetUrl,
          description: '',
          headingsCount: 0,
          linksCount: 0,
          wordCount: 0,
          securityHeaders: [],
          summaryExcerpt: `عدم دسترسی مستقیم شبکه از محیط فعلی (${
            err instanceof Error ? err.message : 'NETWORK_ERR'
          })`,
        };
      } finally {
        clearTimeout(timer);
      }
    })
  );

  const reachableSites = sites.filter((s) => s.reachable);
  const fastest =
    reachableSites.length > 0
      ? [...reachableSites].sort((a, b) => a.latencyMs - b.latencyMs)[0]
      : null;
  const richest =
    reachableSites.length > 0
      ? [...reachableSites].sort((a, b) => b.wordCount - a.wordCount)[0]
      : null;

  const verdictSummary =
    reachableSites.length >= 2
      ? `از میان ${sites.length} سایت بررسی‌شده، «${fastest?.title}» با زمان پاسخ ${fastest?.latencyMs}ms سریع‌ترین عملکرد را داشت و «${richest?.title}» با ${richest?.wordCount} واژه و ${richest?.headingsCount} سرفصل غنی‌ترین محتوای ساختاریافته را ارائه کرد.`
      : reachableSites.length === 1
      ? `سایت «${reachableSites[0].title}» در ${reachableSites[0].latencyMs}ms با کد ${reachableSites[0].statusCode} و ${reachableSites[0].wordCount} واژه واکاوی شد.`
      : `درخواست بررسی ${sites.length} آدرس ثبت شد؛ در محیط فعلی محدودیت دسترسی شبکه خارجی برقرار است.`;

  return {
    sites,
    verdictSummary,
    comparedAt: new Date().toISOString(),
  };
}

export async function executeServerWebSearch(params: {
  query: string;
  mode: WebSearchMode;
  config: RezaPersonalAiConfig;
  agentState: AgentSystemState;
  overrides?: WebSearchTestOverrides;
}): Promise<WebSearchResponse> {
  const { query, mode, config, agentState, overrides } = params;
  assertNotEmergencyStopped(agentState);

  const trimmedQuery = query.trim();
  const googleDirectLinks = buildGoogleAppDeepLinks(trimmedQuery);
  const now = new Date().toISOString();

  const defaultTorStatus: TorProxyStatus = {
    daemonReachable: false,
    host: config.torSocksHost || '127.0.0.1',
    port: config.torSocksPort || 9050,
    protocol: 'SOCKS5',
    latencyMs: null,
    statusMessage:
      mode === 'hybrid_tor_onion'
        ? 'در انتظار بررسی پروکسی SOCKS5'
        : 'حالت Tor غیرفعال (کاوش استاندارد وب)',
  };

  // 1. Ethical & Legal Safety Filter
  const safety = evaluateSearchSafety(trimmedQuery);
  if (!safety.safe) {
    return {
      query: trimmedQuery,
      mode,
      safetyDecision: 'blocked_policy',
      safetyReason: safety.reason,
      googleDirectLinks,
      torProxyStatus: defaultTorStatus,
      results: [],
      executedAt: now,
    };
  }

  // 2. Owner Approval Gate for Tor / SOCKS5 Onion Routing
  let torProxyStatus = defaultTorStatus;
  if (mode === 'hybrid_tor_onion') {
    torProxyStatus = await probeTorSocks5(
      config.torSocksHost || '127.0.0.1',
      config.torSocksPort || 9050,
      1200
    );

    if (!isTorSessionApprovedByOwner(agentState)) {
      const approval = ensureTorApprovalRequest(agentState, trimmedQuery);
      return {
        query: trimmedQuery,
        mode,
        safetyDecision: 'awaiting_owner_approval',
        approvalId: approval.id,
        googleDirectLinks,
        torProxyStatus,
        results: buildLocalRagCitations(trimmedQuery, agentState, 1),
        executedAt: now,
      };
    }
  }

  const results: WebSearchCitation[] = [];
  let nextId = 1;
  const healingNotes: string[] = [];

  // 3. Google Custom Search JSON API (server-side env secrets ONLY — zero keys in client!)
  const envGoogleKey = process.env.GOOGLE_CSE_API_KEY?.trim() || '';
  const envGoogleCx = process.env.GOOGLE_CSE_CX?.trim() || '';
  const googleBase =
    overrides?.googleApiBaseUrl || 'https://www.googleapis.com/customsearch/v1';

  if (overrides?.googleApiBaseUrl || (envGoogleKey && envGoogleCx)) {
    const gUrl = `${googleBase}?key=${encodeURIComponent(
      envGoogleKey || 'local-test'
    )}&cx=${encodeURIComponent(
      envGoogleCx || 'local-cx'
    )}&q=${encodeURIComponent(trimmedQuery)}`;
    const gData = await fetchJsonWithTimeout<{
      items?: Array<{ title?: string; link?: string; snippet?: string }>;
    }>(gUrl, 2800);

    if (gData?.items && Array.isArray(gData.items)) {
      for (const item of gData.items.slice(0, 6)) {
        if (item.title && item.link) {
          results.push({
            id: nextId++,
            title: item.title,
            url: item.link,
            snippet: item.snippet || '',
            sourceType: 'google_cse',
          });
        }
      }
    } else if (envGoogleKey) {
      healingNotes.push('کلید سرور Google CSE پاسخ نداد؛ بازیابی از منابع جایگزین فعال شد');
    }
  }

  // 4. Approved Tor SOCKS5 Proxy Search
  if (mode === 'hybrid_tor_onion') {
    if (torProxyStatus.daemonReachable) {
      const targetUrl =
        overrides?.torTargetSearchUrl ||
        `https://ahmia.fi/search/?q=${encodeURIComponent(trimmedQuery)}`;
      try {
        const socksResp = await fetchViaSocks5(targetUrl, {
          proxyHost: torProxyStatus.host,
          proxyPort: torProxyStatus.port,
          timeoutMs: 6000,
        });

        const contentType = socksResp.headers['content-type'] || '';
        if (contentType.includes('application/json')) {
          const parsed = JSON.parse(socksResp.bodyText) as {
            results?: Array<{ title: string; url: string; snippet: string }>;
          };
          for (const item of (parsed.results || []).slice(0, 6)) {
            results.push({
              id: nextId++,
              title: item.title,
              url: item.url,
              snippet: item.snippet,
              sourceType: 'tor_socks5_onion',
              verifiedViaProxy: true,
            });
          }
        } else if (socksResp.bodyText.trim().length > 0) {
          const titleMatch = socksResp.bodyText.match(
            /<title[^>]*>([\s\S]*?)<\/title>/i
          );
          const pageTitle = titleMatch
            ? stripHtmlTags(titleMatch[1])
            : `یافته پژوهشی شبکه Tor (${trimmedQuery})`;
          const cleanExcerpt = stripHtmlTags(socksResp.bodyText).slice(0, 260);
          results.push({
            id: nextId++,
            title: pageTitle || `نتیجه تونل Tor SOCKS5`,
            url: targetUrl,
            snippet: cleanExcerpt || 'پاسخ از طریق پروکسی SOCKS5 دریافت شد.',
            sourceType: 'tor_socks5_onion',
            verifiedViaProxy: true,
          });
        }
      } catch (err) {
        healingNotes.push(
          `خطای شبکه روی تونل SOCKS5 به‌طور خودکار مهار شد (${
            err instanceof Error ? err.message : 'SOCKS5_ERR'
          })`
        );
      }
    } else {
      healingNotes.push(
        `پروکسی محلی Tor (${torProxyStatus.host}:${torProxyStatus.port}) خاموش است؛ سوئیچ خودکار به وب سطحی و پایگاه دانش انجام شد`
      );
    }
  }

  // 5. Public Web Knowledge Connectors (Wikipedia FA / EN)
  if (results.length < 5) {
    const wikiBase =
      overrides?.publicSearchBaseUrl || 'https://fa.wikipedia.org/w/api.php';
    const wikiUrl = `${wikiBase}?action=query&list=search&srsearch=${encodeURIComponent(
      trimmedQuery
    )}&utf8=1&format=json&srlimit=4`;

    const wikiData = await fetchJsonWithTimeout<{
      query?: {
        search?: Array<{ title: string; snippet: string; pageid?: number }>;
      };
    }>(wikiUrl, 2200);

    if (wikiData?.query?.search && Array.isArray(wikiData.query.search)) {
      for (const item of wikiData.query.search.slice(0, 4)) {
        results.push({
          id: nextId++,
          title: `${item.title} — دانشنامه وب`,
          url: `https://fa.wikipedia.org/wiki/${encodeURIComponent(
            item.title.replace(/\s+/g, '_')
          )}`,
          snippet: stripHtmlTags(item.snippet),
          sourceType: 'wikipedia_fa',
        });
      }
    }
  }

  // 6. Always enrich / guarantee results via Local Knowledge & Persistent Memory RAG
  if (results.length < 2) {
    const rag = buildLocalRagCitations(trimmedQuery, agentState, nextId);
    results.push(...rag);
  }

  return {
    query: trimmedQuery,
    mode,
    safetyDecision: 'allowed',
    googleDirectLinks,
    torProxyStatus,
    selfHealingNote:
      healingNotes.length > 0 ? healingNotes.join(' • ') : undefined,
    results,
    executedAt: now,
  };
}

export async function callOptionalExternalLlm(params: {
  config: RezaPersonalAiConfig;
  prompt: string;
  conversationMessages?: Array<{ role: 'user' | 'assistant' | 'system'; content: string }>;
  searchContext?: WebSearchResponse | null;
}): Promise<{ content: string; modelUsed: string } | null> {
  const { config, prompt, conversationMessages, searchContext } = params;
  const provider = config.preferredProvider;

  const citationBlock =
    searchContext && searchContext.results.length > 0
      ? '\nمنابع وب:\n' +
        searchContext.results
          .slice(0, 5)
          .map((r) => `[${r.id}] ${r.title}: ${r.snippet} (${r.url})`)
          .join('\n')
      : '';

  const systemText = `تو دستیار هوش مصنوعی اختصاصی «${config.ownerName}» هستی. دستورالعمل مالک: ${config.customInstructions}${citationBlock}`;

  // Transparent context window management (send recent context without capping stored history)
  const historyWindow = (conversationMessages || [])
    .slice(-16)
    .map((m) => ({
      role: m.role === 'assistant' ? ('assistant' as const) : ('user' as const),
      content: m.content.slice(0, 4000),
    }));

  const openaiKey = process.env.OPENAI_API_KEY?.trim() || '';
  const anthropicKey = process.env.ANTHROPIC_API_KEY?.trim() || '';
  const geminiKey = process.env.GEMINI_API_KEY?.trim() || '';

  try {
    if ((provider === 'openai' || openaiKey) && openaiKey) {
      const res = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${openaiKey}`,
        },
        body: JSON.stringify({
          model: 'gpt-4o',
          messages: [
            { role: 'system', content: systemText },
            ...historyWindow,
            { role: 'user', content: prompt },
          ],
        }),
      });
      if (res.ok) {
        const data = (await res.json()) as {
          choices?: Array<{ message?: { content?: string } }>;
        };
        const text = data.choices?.[0]?.message?.content?.trim();
        if (text) return { content: text, modelUsed: 'OpenAI GPT-4o (Server Cloud)' };
      }
    }

    if ((provider === 'anthropic' || anthropicKey) && anthropicKey) {
      const res = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': anthropicKey,
          'anthropic-version': '2023-06-01',
        },
        body: JSON.stringify({
          model: 'claude-3-7-sonnet-latest',
          max_tokens: 4096,
          system: systemText,
          messages: [...historyWindow, { role: 'user', content: prompt }],
        }),
      });
      if (res.ok) {
        const data = (await res.json()) as {
          content?: Array<{ text?: string }>;
        };
        const text = data.content?.[0]?.text?.trim();
        if (text) {
          return { content: text, modelUsed: 'Claude Sonnet (Server Cloud)' };
        }
      }
    }

    if ((provider === 'google_gemini' || geminiKey) && geminiKey) {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(
          geminiKey
        )}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [
              {
                role: 'user',
                parts: [{ text: `${systemText}\n\nدرخواست کاربر: ${prompt}` }],
              },
            ],
          }),
        }
      );
      if (res.ok) {
        const data = (await res.json()) as {
          candidates?: Array<{
            content?: { parts?: Array<{ text?: string }> };
          }>;
        };
        const text =
          data.candidates?.[0]?.content?.parts?.[0]?.text?.trim() || '';
        if (text) return { content: text, modelUsed: 'Google Gemini 2.5 (Server Cloud)' };
      }
    }
  } catch {
    // Graceful self-healing fallback to built-in Reza Hybrid Engine
  }

  return null;
}
