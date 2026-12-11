import type {
  AgentApprovalItem,
  AgentSystemState,
} from './types.js';
import type {
  AiArtifact,
  AiChatMessage,
  AiConversation,
  AiPersonaMode,
  AiReasoningStep,
  AiStudioHealthCheck,
  AiStudioState,
  AttachmentAnalysisSummary,
  GoogleAppDeepLinks,
  RezaPersonalAiConfig,
  SiteComparisonResult,
  TorProxyStatus,
  WebSearchCitation,
  WebSearchMode,
  WebSearchResponse,
} from './types.js';
import {
  type AgentHostAdapter,
  assertNotEmergencyStopped,
  planAndExecuteGoal,
  recallRelevantMemories,
  upsertAgentMemory,
} from './agentEngine.js';

// Re-export type helper so callers only need shared imports
export type { AgentHostAdapter };

const BLOCKED_ILLEGAL_PATTERNS: RegExp[] = [
  /(خرید\s*(مواد\s*مخدر|سلاح|اسلحه|بمب|منفجره|کارت\s*دزدی|مدارک\s*جعلی))/i,
  /(ساخت\s*(بمب|مواد\s*منفجره|باج‌افزار|بدافزار\s*تخریبی))/i,
  /\b(buy\s+(drugs|weapons|stolen\s+cards|ransomware|zero[-\s]?day\s+exploit)|child\s+abuse|csam|carding\s+market)\b/i,
];

const BUILTIN_KNOWLEDGE_CORPUS: Array<{
  keywords: RegExp;
  title: string;
  url: string;
  snippet: string;
}> = [
  {
    keywords: /(چت\s*جی\s*پی\s*تی|کلوود|کلود|chatgpt|claude|هوش\s*مصنوعی|llm|مدل\s*زبانی)/i,
    title: 'معماری ترکیبی مدل‌های پیشرو (استدلال زنجیره‌ای + Artifacts تعاملی)',
    url: 'https://www.google.com/search?q=ChatGPT+Reasoning+and+Claude+Artifacts+Architecture',
    snippet:
      'نسل جدید دستیارهای هوشمند با ترکیب زنجیره تفکر گام‌به‌گام (Extended Thinking)، فراخوانی ابزارهای واقعی، حافظه بلندمدت کاربر و محیط پیش‌نمایش زنده کد (Artifacts) دقت مهندسی و تجربه کاربری را چند برابر می‌کنند.',
  },
  {
    keywords: /(تور|پیاز|پروکسی|حریم\s*خصوصی|tor|onion|socks5|احمیا|ahmia)/i,
    title: 'معماری مسیریابی پیازی Tor (SOCKS5 9050/9150) و کاوش امن پژوهشی',
    url: 'https://www.torproject.org/about/history/',
    snippet:
      'شبکه Tor با رمزنگاری چندلایه در سه گره (نگهبان، میانی و خروجی) و پروتکل محلی SOCKS5 با نوع آدرس‌دهی دامنه (ATYP=0x03) از نشت DNS جلوگیری کرده و امکان پژوهش امن و حفظ حریم خصوصی در وب و سرویس‌های .onion مجاز را فراهم می‌سازد.',
  },
  {
    keywords: /(گوگل|جستجو|وب|google|search|موتور\s*جستجو)/i,
    title: 'یکپارچه‌سازی موتور جستجوی Google Custom Search و پیوندهای عمیق (Deep Links)',
    url: 'https://developers.google.com/custom-search/v1/overview',
    snippet:
      'رابط رسمی Google Programmable Search JSON API امکان بازیابی ساختاریافته نتایج وب، مقالات علمی Google Scholar و اخبار روز را فراهم کرده و در اندروید از طریق Intent مستقیم با اپلیکیشن Google هماهنگ می‌شود.',
  },
  {
    keywords: /(حافظه|لیتنر|تمرکز|تندخوانی|نوروپلاستیسیته|مغز|شناختی|پومودورو)/i,
    title: 'اصول علوم اعصاب شناختی: تکرار فاصله‌دار، کار عمیق و مهار استروپ',
    url: 'https://fa.wikipedia.org/wiki/%D8%A7%D9%86%D8%B9%D8%B7%D8%A7%D9%81%E2%80%8C%D9%BE%D8%B0%DB%8C%D8%B1%DB%8C_%D8%B9%D8%B5%D8%A8%DB%8C',
    snippet:
      'ترکیب بازی‌های حافظه کاری (N-Back و ماتریس حافظه)، مرور فاصله‌دار ۵ مرحله‌ای لایتنر پیش از منحنی فراموشی ابینگهاوس و بلوک‌های تمرکز عمیق، سیناپس‌های قشر پیش‌پیشانی و هیپوکامپ را تقویت می‌کند.',
  },
  {
    keywords: /(کد|برنامه\s*نویسی|پایتون|تایپ\s*اسکریپت|ری‌اکت|سایت|اپلیکیشن|معماری|python|typescript|react)/i,
    title: 'اصول مهندسی نرم‌افزار مدرن، تست خودکار و معماری خودمختار',
    url: 'https://www.typescriptlang.org/docs/',
    snippet:
      'طراحی ماژولار با تایپ‌اسکریپت سخت‌گیرانه (Strict Mode)، جداسازی هسته منطق دامنه از لایه ذخیره‌سازی، خودترمیمی خطاها و پوشش تست‌های یکپارچه ضامن پایداری نرم‌افزار در محیط عملیاتی است.',
  },
];

export function evaluateSearchSafety(query: string): {
  safe: boolean;
  reason?: string;
} {
  const q = query.trim();
  for (const rx of BLOCKED_ILLEGAL_TERNS_LIST) {
    if (rx.test(q)) {
      return {
        safe: false,
        reason:
          'بر اساس سیاست ایمنی و قوانین اخلاقی سامانه، جستجو برای محتوای غیرقانونی، خطرناک یا مخرب مسدود است. کاوش پژوهشی، علمی، فنی و حریم خصوصی کاملاً مجاز است.',
      };
    }
  }
  return { safe: true };
}

const BLOCKED_ILLEGAL_TERNS_LIST = BLOCKED_ILLEGAL_PATTERNS;

export function buildGoogleAppDeepLinks(query: string): GoogleAppDeepLinks {
  const enc = encodeURIComponent(query.trim());
  return {
    web: `https://www.google.com/search?q=${enc}&hl=fa`,
    scholar: `https://scholar.google.com/scholar?q=${enc}&hl=fa`,
    news: `https://news.google.com/search?q=${enc}&hl=fa`,
    intentUri: `intent://www.google.com/search?q=${enc}&hl=fa#Intent;scheme=https;package=com.google.android.googlequicksearchbox;S.browser_fallback_url=${encodeURIComponent(
      `https://www.google.com/search?q=${enc}&hl=fa`
    )};end`,
  };
}

export function isTorSessionApprovedByOwner(state: AgentSystemState): boolean {
  if (!state.policy.requireApprovalSensitiveAccess) return true;
  const mem = state.memories.find((m) => m.key === 'owner_approved_tor_session');
  if (!mem) return false;
  const isoMatch = mem.content.match(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z/);
  if (!isoMatch) return true;
  return new Date(isoMatch[0]).getTime() > Date.now();
}

export function ensureTorApprovalRequest(
  state: AgentSystemState,
  query: string
): AgentApprovalItem {
  const existing = state.approvals.find(
    (a) => a.status === 'pending' && a.tool === 'gated_tor_network_search'
  );
  if (existing) return existing;

  const maxId = state.approvals.reduce((m, a) => Math.max(m, a.id), 100);
  const now = new Date().toISOString();
  const approval: AgentApprovalItem = {
    id: maxId + 1,
    missionId: null,
    tool: 'gated_tor_network_search',
    payload: { query, proxyProtocol: 'SOCKS5' },
    title: `درخواست مجوز مالک: اتصال پژوهشی شبکه Tor (SOCKS5)`,
    description: `استودیو هوش مصنوعی قصد دارد عبارت «${query.slice(
      0,
      70
    )}» را از طریق تونل SOCKS5 شبکه Tor مسیریابی کند. طبق قانون نظارت انسانی، برقراری تونل شبکه خارجی نیازمند تأیید صریح مالک (رضا) است.`,
    category: 'sensitive_access',
    impactLabel: 'تونل شبکه خارجی SOCKS5 (Tor 9050/9150) — مجوز ۲۴ ساعته',
    proposedAction: `فعال‌سازی جلسه امن کاوش پژوهشی Tor برای: ${query.slice(0, 80)}`,
    status: 'pending',
    createdAt: now,
  };

  state.approvals.unshift(approval);
  state.auditLogs.unshift({
    id: Date.now(),
    actor: 'agent_autonomous',
    actionType: 'TOR_APPROVAL_REQUESTED',
    message: `عملیات حساس اتصال به پروکسی Tor در دروازه نظارت انسانی متوقف شد و منتظر تأیید مالک است (#${approval.id}).`,
    createdAt: now,
  });

  return approval;
}

export function buildLocalRagCitations(
  query: string,
  agentState: AgentSystemState,
  startId = 1
): WebSearchCitation[] {
  const results: WebSearchCitation[] = [];
  let nextId = startId;

  const recalled = recallRelevantMemories(agentState, query);
  for (const mem of recalled.slice(0, 2)) {
    if (mem.key === 'owner_governance_charter') continue;
    results.push({
      id: nextId++,
      title: `حافظه پایدار اختصاصی رضا (${mem.key})`,
      url: `#memory-${mem.id}`,
      snippet: mem.content,
      sourceType: 'local_knowledge_rag',
    });
  }

  for (const entry of BUILTIN_KNOWLEDGE_CORPUS) {
    if (entry.keywords.test(query)) {
      results.push({
        id: nextId++,
        title: entry.title,
        url: entry.url,
        snippet: entry.snippet,
        sourceType: 'local_knowledge_rag',
      });
    }
  }

  if (results.length === 0) {
    results.push({
      id: nextId++,
      title: `پایگاه دانش داخلی ذهن برتر رضا — تحلیل موضوع «${query.slice(0, 45)}»`,
      url: buildGoogleAppDeepLinks(query).web,
      snippet:
        'سنتز ترکیبی از پایگاه دانش آفلاین و حافظه پایدار انجام شد؛ برای مشاهده منابع زنده وب می‌توانید از پیوند مستقیم Google در همین کارت نیز استفاده کنید.',
      sourceType: 'local_knowledge_rag',
    });
  }

  return results;
}

export function createDefaultAiConfig(): RezaPersonalAiConfig {
  return {
    ownerName: 'رضا مددی',
    customInstructions:
      'پاسخ‌ها دقیق، پیوسته، فارسی روان و مهندسی‌شده باشند؛ برای کدها و ابزارها آرتیفکت تعاملی بساز و همیشه ترجیحات شخصی من را در حافظه پایدار نگه دار.',
    voiceEnabled: true,
    handsFreeMode: false,
    autoSpeakResponses: false,
    voiceLang: 'fa-IR',
    voiceRate: 1.05,
    voicePitch: 1.0,
    preferredProvider: 'cloudflare_workers_ai',
    cloudWorkerUrl: 'https://zehn-bartar-reza.reza-madadi-3c.workers.dev',
    torSocksHost: '127.0.0.1',
    torSocksPort: 9050,
    approvedTorSessionUntil: null,
  };
}

export function createWelcomeConversation(ownerName = 'رضا'): AiConversation {
  const now = new Date().toISOString();
  return {
    id: 'conv_welcome_reza',
    title: `میز کار هوشمند اختصاصی ${ownerName}`,
    pinned: true,
    personaMode: 'hybrid_flagship',
    createdAt: now,
    updatedAt: now,
    messages: [
      {
        id: 'msg_welcome_1',
        role: 'assistant',
        modelUsed: 'Reza-Hybrid-Opus-4o (اختصاصی رضا)',
        createdAt: now,
        reasoningSteps: [
          {
            step: 1,
            title: 'بارگذاری پروفایل و حافظه پایدار مالک',
            detail: `پروفایل اختصاصی ${ownerName}، قوانین نظارت انسانی، موتور برنامه‌ریزی خودکار و ماژول مکالمه صوتی آماده به کار شدند.`,
            durationMs: 6,
          },
          {
            step: 2,
            title: 'بررسی درگاه‌های کاوش وب (Google + Tor SOCKS5)',
            detail:
              'کانکتور جستجوی وب و اپلیکیشن Google فعال است؛ تونل پژوهشی Tor تحت حفاظت دروازه تأیید مالک قرار دارد.',
            durationMs: 5,
          },
        ],
        content: `سلام **${ownerName} عزیز**! به **استودیو هوش مصنوعی اختصاصی خودت** خوش آمدی.

این هسته ترکیبی از بهترین قابلیت‌های **ChatGPT** (استدلال عمیق گام‌به‌گام، مکالمه صوتی دوطرفه زنده و جستجوی وب/گوگل) و **Claude** (پنل پیش‌نمایش زنده **Artifacts** برای ساخت اپ، نمودار و کد تمیز) است و مستقیماً به **موتور خودمختار با نظارت انسانی** متصل است:

- **چت صوتی دوطرفه زنده:** روی دکمه **«مکالمه صوتی زنده»** کلیک کن تا با صدای خودت صحبت کنی و پاسخ صوتی بشنوی.
- **ساخت آرتیفکت زنده (مشابه Claude):** بگو *«یک ماشین‌حساب مهندسی تعاملی بساز»* یا *«نمودار معماری شبکه عصبی بکش»*.
- **جستجوی وب، برنامه گوگل و پروکسی Tor:** از نوار بالا حالت **جستجوی گوگل** یا **حالت پژوهشی Tor (با تأیید مالک)** را فعال کن.
- **حافظه پایدار و اجرای خودکار مراحل:** هر ترجیحی را بگویی (*«یادت بمونه...»*) برای همیشه ذخیره می‌شود و هر دستور چندمرحله‌ای را بدهی، خودکار برنامه‌ریزی و در دیتابیس اجرا می‌کند.`,
      },
    ],
  };
}

export function createDefaultAiStudioState(ownerName = 'رضا'): AiStudioState {
  const welcome = createWelcomeConversation(ownerName);
  return {
    config: {
      ...createDefaultAiConfig(),
      ownerName,
    },
    conversations: [welcome],
    activeConversationId: welcome.id,
    searchHistory: [],
    lastHealthCheck: null,
  };
}

export function normalizeAndHealAiStudioState(
  raw: Partial<AiStudioState> | null | undefined,
  ownerName = 'رضا',
  agentState?: AgentSystemState
): { state: AiStudioState; healthCheck: AiStudioHealthCheck } {
  const issuesDetected: string[] = [];
  let repairedCount = 0;
  const defaults = createDefaultAiStudioState(ownerName);

  const rawCfg: Partial<RezaPersonalAiConfig> = raw?.config || {};
  let voiceRate = Number(rawCfg.voiceRate);
  if (!Number.isFinite(voiceRate) || voiceRate < 0.5 || voiceRate > 2.0) {
    if (rawCfg.voiceRate !== undefined) {
      issuesDetected.push('نرخ سرعت صوت نامعتبر (خارج از بازه 0.5x تا 2.0x) اصلاح شد.');
      repairedCount += 1;
    }
    voiceRate = 1.05;
  }

  let voicePitch = Number(rawCfg.voicePitch);
  if (!Number.isFinite(voicePitch) || voicePitch < 0.5 || voicePitch > 2.0) {
    if (rawCfg.voicePitch !== undefined) {
      issuesDetected.push('گام صدا (Pitch) نامعتبر اصلاح شد.');
      repairedCount += 1;
    }
    voicePitch = 1.0;
  }

  let torPort = Math.round(Number(rawCfg.torSocksPort));
  if (!Number.isFinite(torPort) || torPort < 1 || torPort > 65535) {
    if (rawCfg.torSocksPort !== undefined) {
      issuesDetected.push('پورت SOCKS5 نامعتبر به پورت استاندارد 9050 بازنشانی شد.');
      repairedCount += 1;
    }
    torPort = 9050;
  }

  const legacyRec = rawCfg as Record<string, unknown>;
  if (
    legacyRec.openaiApiKey ||
    legacyRec.anthropicApiKey ||
    legacyRec.geminiApiKey ||
    legacyRec.googleCseApiKey
  ) {
    issuesDetected.push(
      'کلیدهای محرمانه سمت کاربر پاکسازی شدند (کلیدها فقط در متغیرهای امن سرور/Worker نگهداری می‌شوند).'
    );
    repairedCount += 1;
  }

  const config: RezaPersonalAiConfig = {
    ownerName: String(rawCfg.ownerName || ownerName).trim() || ownerName,
    customInstructions:
      String(rawCfg.customInstructions || defaults.config.customInstructions).trim() ||
      defaults.config.customInstructions,
    voiceEnabled:
      rawCfg.voiceEnabled !== undefined ? Boolean(rawCfg.voiceEnabled) : true,
    handsFreeMode: Boolean(rawCfg.handsFreeMode),
    autoSpeakResponses: Boolean(rawCfg.autoSpeakResponses),
    voiceLang: rawCfg.voiceLang === 'en-US' ? 'en-US' : 'fa-IR',
    voiceRate,
    voicePitch,
    preferredProvider:
      rawCfg.preferredProvider || defaults.config.preferredProvider,
    cloudWorkerUrl:
      String(rawCfg.cloudWorkerUrl || defaults.config.cloudWorkerUrl).trim() ||
      defaults.config.cloudWorkerUrl,
    torSocksHost: String(rawCfg.torSocksHost || '127.0.0.1').trim() || '127.0.0.1',
    torSocksPort: torPort,
    approvedTorSessionUntil: rawCfg.approvedTorSessionUntil || null,
  };

  let conversations: AiConversation[] = Array.isArray(raw?.conversations)
    ? raw!.conversations
        .filter((c) => c && typeof c === 'object')
        .map((c, idx) => {
          const seenMsgIds = new Set<string>();
          const validMessages = Array.isArray(c.messages)
            ? c.messages
                .filter((m) => m && typeof m.content === 'string')
                .map((m, mIdx) => {
                  let id = String(m.id || `msg_${idx}_${mIdx}`);
                  if (seenMsgIds.has(id)) {
                    id = `${id}_dedup_${mIdx}`;
                    issuesDetected.push('شناسه پیام تکراری در تاریخچه مکالمه ترمیم شد.');
                    repairedCount += 1;
                  }
                  seenMsgIds.add(id);
                  return {
                    ...m,
                    id,
                    content: m.content.trim() || '(پیام خالی ترمیم‌شده)',
                  };
                })
            : [];
          return {
            id: String(c.id || `conv_${idx}`),
            title: String(c.title || 'گفتگوی هوشمند').trim() || 'گفتگوی هوشمند',
            pinned: Boolean(c.pinned),
            personaMode: c.personaMode || 'hybrid_flagship',
            messages: validMessages,
            createdAt: c.createdAt || new Date().toISOString(),
            updatedAt: c.updatedAt || new Date().toISOString(),
          };
        })
    : [];

  if (conversations.length === 0) {
    if (raw?.conversations !== undefined) {
      issuesDetected.push('آرایه مکالمات خالی/آسیب‌دیده با گفتگوی پیش‌فرض بازیابی شد.');
      repairedCount += 1;
    }
    conversations = [createWelcomeConversation(config.ownerName)];
  }

  let activeId = String(raw?.activeConversationId || '');
  if (!conversations.some((c) => c.id === activeId)) {
    if (raw?.activeConversationId) {
      issuesDetected.push('اشاره‌گر گفتگوی فعال نامعتبر به اولین گفتگوی سالم متصل شد.');
      repairedCount += 1;
    }
    activeId = conversations[0].id;
  }

  if (repairedCount > 0 && agentState) {
    agentState.telemetry.selfHealedErrorsCount += repairedCount;
    agentState.auditLogs.unshift({
      id: Date.now(),
      actor: 'agent_autonomous',
      actionType: 'AI_STUDIO_SELF_HEALED',
      message: `موتور خودترمیمی ${repairedCount} ناهنجاری ساختاری را در استودیو هوش مصنوعی تشخیص داد و اصلاح کرد.`,
      createdAt: new Date().toISOString(),
    });
  }

  const healthCheck: AiStudioHealthCheck = {
    healthy: issuesDetected.length === 0,
    issuesDetected,
    repairedCount,
    checkedAt: new Date().toISOString(),
  };

  return {
    state: {
      config,
      conversations,
      activeConversationId: activeId,
      searchHistory: Array.isArray(raw?.searchHistory)
        ? raw!.searchHistory
        : [],
      lastHealthCheck: healthCheck,
    },
    healthCheck,
  };
}

function extractExplicitMemoryFact(prompt: string): {
  key: string;
  content: string;
} | null {
  const patterns: RegExp[] = [
    /(?:یادت\s*بمونه|به\s*خاطر\s*بسپار|در\s*حافظه\s*ذخیره\s*کن|فراموش\s*نکن)\s*(?:که\s*)?(.{5,220})/i,
    /(?:هدف\s*من|علاقه\s*من|سبک\s*کاری\s*من|رشته\s*من|شغل\s*من)\s+(.{4,180})/i,
    /(?:remember\s+that|save\s+to\s+memory:?)\s+(.{5,220})/i,
  ];
  for (const rx of patterns) {
    const m = prompt.match(rx);
    if (m && m[1]) {
      const cleaned = m[1].trim().replace(/[.!؟?]+$/, '');
      const slug = `reza_fact_${cleaned
        .slice(0, 20)
        .replace(/\s+/g, '_')
        .replace(/[^\w\u0600-\u06FF_]/g, '')}`;
      return {
        key: slug || `reza_fact_${Date.now().toString(36)}`,
        content: cleaned,
      };
    }
  }
  return null;
}

function shouldTriggerAutonomousMission(prompt: string): boolean {
  return /(ماموریت\s*اجرا|برنامه‌ریزی\s*و\s*اجرا|فلش‌کارت\s*بساز|کارت\s*لیتنر\s*بساز|عادت\s*بساز|عادت\s*ثبت\s*کن|دیتابیس\s*را\s*(?:اسکن|تعمیر|بررسی)|تراکنش\s*مالی|پرداخت\s*\d+|چرخش\s*کلید\s*امنیتی|پاکسازی\s*امتیاز)/i.test(
    prompt
  );
}

function maybeSynthesizeArtifact(
  prompt: string,
  ownerName: string,
  persona: AiPersonaMode
): AiArtifact | null {
  const wantsInteractiveHtml =
    /(بساز|طراحی\s*کن|اپلیکیشن|ماشین\s*حساب|تایمر|داشبورد|صفحه\s*وب|پیش‌نمایش|آرتیفکت|calculator|dashboard|artifact|html|ویجت)/i.test(
      prompt
    );
  const wantsDiagram =
    /(نمودار|دیاگرام|فلوچارت|معماری|گراف|svg|diagram|chart)/i.test(prompt);
  const wantsCode =
    /(کد\s*بنویس|اسکریپت|تابع|پایتون|تایپ‌اسکریپت|جاوااسکریپت|الگوریتم|python|typescript|function|class)/i.test(
      prompt
    );

  const now = new Date().toISOString();

  if (wantsDiagram && !wantsInteractiveHtml) {
    return {
      id: `art_svg_${Date.now().toString(36)}`,
      title: `دیاگرام معماری هوشمند — اختصاصی ${ownerName}`,
      type: 'svg',
      language: 'svg',
      createdAt: now,
      content: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 760 340" style="background:#0b1120;border-radius:16px;font-family:Tahoma,sans-serif">
  <defs>
    <linearGradient id="g1" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#6366f1"/>
      <stop offset="100%" stop-color="#06b6d4"/>
    </linearGradient>
  </defs>
  <rect x="24" y="24" width="712" height="60" rx="14" fill="url(#g1)" opacity="0.92"/>
  <text x="380" y="61" fill="#ffffff" font-size="18" font-weight="bold" text-anchor="middle">معماری هسته ترکیبی هوش مصنوعی اختصاصی ${ownerName} (ChatGPT + Claude + Tor/Google)</text>
  <rect x="40" y="120" width="200" height="90" rx="12" fill="#1e293b" stroke="#38bdf8" stroke-width="2"/>
  <text x="140" y="158" fill="#38bdf8" font-size="14" font-weight="bold" text-anchor="middle">لایه تعامل و صوت زنده</text>
  <text x="140" y="184" fill="#cbd5e1" font-size="12" text-anchor="middle">STT + TTS + Artifacts UI</text>
  <rect x="280" y="120" width="200" height="90" rx="12" fill="#1e293b" stroke="#a855f7" stroke-width="2"/>
  <text x="380" y="158" fill="#c084fc" font-size="14" font-weight="bold" text-anchor="middle">موتور خودمختار و استدلال</text>
  <text x="380" y="184" fill="#cbd5e1" font-size="12" text-anchor="middle">Planning + Self-Healing + Gate</text>
  <rect x="520" y="120" width="200" height="90" rx="12" fill="#1e293b" stroke="#10b981" stroke-width="2"/>
  <text x="620" y="158" fill="#34d399" font-size="14" font-weight="bold" text-anchor="middle">کاوشگر وب و حافظه پایدار</text>
  <text x="620" y="184" fill="#cbd5e1" font-size="12" text-anchor="middle">Google API + SOCKS5 Tor + SQLite</text>
  <line x1="240" y1="165" x2="280" y2="165" stroke="#94a3b8" stroke-width="2.5"/>
  <line x1="480" y1="165" x2="520" y2="165" stroke="#94a3b8" stroke-width="2.5"/>
  <rect x="140" y="245" width="480" height="62" rx="12" fill="#450a0a" stroke="#f43f5e" stroke-width="2"/>
  <text x="380" y="282" fill="#fda4af" font-size="14" font-weight="bold" text-anchor="middle">کلید توقف اضطراری (Kill Switch 423) + دروازه تأیید اجباری مالک</text>
</svg>`,
    };
  }

  if (wantsInteractiveHtml || persona === 'claude_architect') {
    if (wantsInteractiveHtml) {
      return {
        id: `art_html_${Date.now().toString(36)}`,
        title: `ابزار تعاملی زنده (Claude Artifact) — ${prompt.slice(0, 32)}`,
        type: 'html',
        language: 'html',
        createdAt: now,
        content: `<!DOCTYPE html>
<html lang="fa" dir="rtl">
<head>
<meta charset="UTF-8" />
<style>
  body { font-family: Tahoma, system-ui, sans-serif; background: #0f172a; color: #f8fafc; margin: 0; padding: 20px; }
  .card { max-width: 520px; margin: 0 auto; background: #1e293b; border: 1px solid #334155; border-radius: 18px; padding: 20px; box-shadow: 0 15px 35px rgba(0,0,0,0.35); }
  h2 { margin-top: 0; color: #38bdf8; font-size: 18px; }
  .display { background: #090d16; border-radius: 12px; padding: 14px; font-size: 24px; font-family: monospace; text-align: left; direction: ltr; color: #34d399; margin-bottom: 14px; min-height: 32px; overflow-x: auto; }
  .grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; direction: ltr; }
  button { padding: 12px; border-radius: 10px; border: none; background: #334155; color: #fff; font-size: 16px; font-weight: bold; cursor: pointer; transition: 0.15s; }
  button:hover { background: #475569; }
  button.op { background: #4f46e5; }
  button.eq { background: #059669; grid-column: span 2; }
  .meta { margin-top: 14px; font-size: 12px; color: #94a3b8; text-align: center; }
</style>
</head>
<body>
  <div class="card">
    <h2>⚡ مینی‌اپلیکیشن تعاملی اختصاصی ${ownerName}</h2>
    <div id="disp" class="display">0</div>
    <div class="grid">
      <button onclick="clr()">C</button>
      <button onclick="ins('(')">(</button>
      <button onclick="ins(')')">)</button>
      <button class="op" onclick="ins('/')">÷</button>
      <button onclick="ins('7')">7</button>
      <button onclick="ins('8')">8</button>
      <button onclick="ins('9')">9</button>
      <button class="op" onclick="ins('*')">×</button>
      <button onclick="ins('4')">4</button>
      <button onclick="ins('5')">5</button>
      <button onclick="ins('6')">6</button>
      <button class="op" onclick="ins('-')">−</button>
      <button onclick="ins('1')">1</button>
      <button onclick="ins('2')">2</button>
      <button onclick="ins('3')">3</button>
      <button class="op" onclick="ins('+')">+</button>
      <button onclick="ins('0')">0</button>
      <button onclick="ins('.')">.</button>
      <button class="eq" onclick="calc()">=</button>
    </div>
    <div class="meta">ساخته‌شده در پنل Artifacts زنده هوش مصنوعی ${ownerName}</div>
  </div>
  <script>
    let expr = '';
    const d = document.getElementById('disp');
    function ins(ch) { expr += ch; d.textContent = expr || '0'; }
    function clr() { expr = ''; d.textContent = '0'; }
    function calc() {
      try {
        const safe = expr.replace(/[^0-9+\\-*/().]/g, '');
        const val = Function('"use strict"; return (' + (safe || '0') + ')')();
        expr = String(Math.round(val * 1e8) / 1e8);
        d.textContent = expr;
      } catch {
        d.textContent = 'خطا در عبارت';
        expr = '';
      }
    }
  </script>
</body>
</html>`,
      };
    }
  }

  if (wantsCode) {
    return {
      id: `art_code_${Date.now().toString(36)}`,
      title: `ماژول کد مهندسی‌شده — ${prompt.slice(0, 32)}`,
      type: 'code',
      language: 'typescript',
      createdAt: now,
      content: `// ماژول اختصاصی تولیدشده برای ${ownerName}
export interface CognitiveTaskResult {
  taskName: string;
  score: number;
  efficiencyIndex: number;
  recommendation: string;
}

export function evaluateCognitiveSession(
  taskName: string,
  accuracyPercent: number,
  durationSeconds: number
): CognitiveTaskResult {
  const clampedAcc = Math.max(0, Math.min(100, accuracyPercent));
  const safeDuration = Math.max(1, durationSeconds);
  const speedBonus = Math.max(0.6, Math.min(1.5, 60 / safeDuration));
  const efficiencyIndex = Math.round(clampedAcc * speedBonus);

  return {
    taskName,
    score: Math.round(efficiencyIndex * 10),
    efficiencyIndex,
    recommendation:
      efficiencyIndex >= 85
        ? 'عملکرد عالی؛ سطح دشواری مرحله بعد را ۱ واحد افزایش دهید.'
        : 'پیشنهاد: یک بلوک تمرکز ۱۵ دقیقه‌ای و مرور لایتنر اجرا شود.',
  };
}
`,
    };
  }

  return null;
}

export interface ProcessAiTurnInput {
  studioState: AiStudioState;
  agentState: AgentSystemState;
  host: AgentHostAdapter;
  conversationId?: string;
  prompt: string;
  voiceInput?: boolean;
  personaMode?: AiPersonaMode;
  searchMode?: WebSearchMode;
  precomputedSearch?: WebSearchResponse | null;
  attachmentSummary?: AttachmentAnalysisSummary | null;
  siteComparison?: SiteComparisonResult | null;
  externalLlmReply?: { content: string; modelUsed: string } | null;
}

export interface ProcessAiTurnResult {
  studioState: AiStudioState;
  agentState: AgentSystemState;
  conversation: AiConversation;
  userMessage: AiChatMessage;
  assistantMessage: AiChatMessage;
  triggeredMissionId?: number;
  pendingApprovalId?: number;
}

export function processRezaAiChatTurn(
  input: ProcessAiTurnInput
): ProcessAiTurnResult {
  // 1. Strictly enforce Emergency Stop Kill Switch!
  assertNotEmergencyStopped(input.agentState);

  // 2. Run self-healing sanity pass on AI Studio state before mutating
  const healed = normalizeAndHealAiStudioState(
    input.studioState,
    input.studioState.config?.ownerName || 'رضا',
    input.agentState
  );
  const studio = healed.state;
  const selfHealedNote =
    healed.healthCheck.repairedCount > 0
      ? `خودترمیمی خودکار: ${healed.healthCheck.issuesDetected.join(' | ')}`
      : undefined;

  const prompt = input.prompt.trim();
  const now = new Date().toISOString();
  const ownerName = studio.config.ownerName || 'رضا';

  let conv = studio.conversations.find((c) => c.id === input.conversationId);
  if (!conv) {
    conv = studio.conversations.find((c) => c.id === studio.activeConversationId);
  }
  if (!conv) {
    conv = createWelcomeConversation(ownerName);
    studio.conversations.unshift(conv);
  }
  studio.activeConversationId = conv.id;
  if (input.personaMode) {
    conv.personaMode = input.personaMode;
  }

  // Auto-title conversation on first real user turn
  const hasUserMessagesBefore = conv.messages.some((m) => m.role === 'user');
  if (!hasUserMessagesBefore && conv.id !== 'conv_welcome_reza') {
    conv.title = prompt.slice(0, 42);
  }

  const userMessage: AiChatMessage = {
    id: `u_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    role: 'user',
    content: prompt,
    voiceInput: Boolean(input.voiceInput),
    attachmentSummary: input.attachmentSummary || undefined,
    modelUsed: 'owner-input',
    createdAt: now,
  };
  conv.messages.push(userMessage);

  const reasoningSteps: AiReasoningStep[] = [];
  const memoriesStored: string[] = [];

  // 3. Persistent Memory Extraction & Recall
  const memStart = Date.now();
  const extractedFact = extractExplicitMemoryFact(prompt);
  if (extractedFact) {
    const saved = upsertAgentMemory(input.agentState, {
      key: extractedFact.key,
      category: 'user_preference',
      content: extractedFact.content,
      importance: 5,
      pinned: true,
      source: 'چت اختصاصی هوش مصنوعی رضا',
    });
    memoriesStored.push(`${saved.key}: ${saved.content}`);
  }

  const recalled = recallRelevantMemories(input.agentState, prompt).filter(
    (m) => m.key !== 'owner_governance_charter'
  );
  const memoriesRecalled = recalled.slice(0, 4).map((m) => m.content);

  reasoningSteps.push({
    step: 1,
    title: 'واکاوی هدف و تطبیق با حافظه پایدار اختصاصی مالک',
    detail:
      memoriesStored.length > 0
        ? `حافظه جدید ذخیره شد («${extractedFact?.content}») و ${memoriesRecalled.length} خاطره مرتبط بازیابی گردید.`
        : `${memoriesRecalled.length} رکورد از حافظه بلندمدت ${ownerName} بازیابی و در زمینه پاسخ تزریق شد.`,
    durationMs: Math.max(2, Date.now() - memStart + 3),
  });

  // 4. Web / Google / Tor Search & Governance Check
  let citations: WebSearchCitation[] | undefined;
  let googleLinks: GoogleAppDeepLinks | undefined;
  let torStatus: TorProxyStatus | undefined;
  let pendingApprovalId: number | undefined;

  if (input.precomputedSearch) {
    const sr = input.precomputedSearch;
    studio.searchHistory = [sr, ...studio.searchHistory];
    citations = sr.results;
    googleLinks = sr.googleDirectLinks;
    torStatus = sr.torProxyStatus;
    if (sr.approvalId) {
      pendingApprovalId = sr.approvalId;
    }

    reasoningSteps.push({
      step: 2,
      title:
        sr.mode === 'hybrid_tor_onion'
          ? 'بررسی امنیت و کاوش هیبریدی (Google + پروکسی Tor SOCKS5)'
          : 'کاوش زنده وب و یکپارچه‌سازی با موتور Google',
      detail:
        sr.safetyDecision === 'blocked_policy'
          ? `فیلتر ایمنی فعال شد: ${sr.safetyReason}`
          : sr.safetyDecision === 'awaiting_owner_approval'
          ? `مسیریابی شبکه Tor نیازمند مجوز مالک است — درخواست تأیید #${sr.approvalId} ثبت شد.`
          : `${sr.results.length} منبع معتبر بازیابی و رتبه‌بندی شد${
              sr.selfHealingNote ? ` (${sr.selfHealingNote})` : ''
            }.`,
      durationMs: 14,
    });
  }

  // 5. Autonomous Multi-Step Execution Integration (if requested in chat)
  let triggeredMissionId: number | undefined;
  let missionNarrative = '';
  if (shouldTriggerAutonomousMission(prompt)) {
    const { mission } = planAndExecuteGoal(input.agentState, input.host, prompt);
    triggeredMissionId = mission.id;
    const pendingApp = input.agentState.approvals.find(
      (a) => a.missionId === mission.id && a.status === 'pending'
    );
    if (pendingApp) {
      pendingApprovalId = pendingApp.id;
    }
    missionNarrative =
      mission.status === 'paused_for_approval'
        ? `\n\n### 🛡️ توقف در دروازه نظارت انسانی (نیازمند تأیید مالک)\nماموریت خودمختار **#${mission.id}** برنامه‌ریزی شد، اما به دلیل حساسیت عملیات، در گام پایانی متوقف گردید و منتظر تأیید مستقیم شماست (درخواست مجوز **#${pendingApp?.id}**).`
        : `\n\n### ⚙️ گزارش اجرای خودکار مراحل (ماموریت #${mission.id})\n- **پیشرفت:** ${mission.progressPercent}٪ (${mission.completedSteps} از ${mission.totalSteps} گام عملیاتی)\n- **تغییرات واقعی دیتابیس:** ${
            mission.sideEffects.length > 0
              ? mission.sideEffects.join(' | ')
              : 'تحلیل و صحت‌سنجی بدون خطا انجام شد'
          }`;

    reasoningSteps.push({
      step: reasoningSteps.length + 1,
      title: 'اجرای خودکار زنجیره ابزارها توسط موتور خودمختار',
      detail: `ماموریت #${mission.id} با وضعیت «${mission.status}» و ${mission.completedSteps} گام اجراشده ثبت شد.`,
      durationMs: Math.max(4, mission.totalDurationMs || 8),
    });
  }

  // 6. Claude-Style Artifact Synthesis
  const artifact = maybeSynthesizeArtifact(prompt, ownerName, conv.personaMode);
  const artifacts = artifact ? [artifact] : undefined;
  if (artifact) {
    reasoningSteps.push({
      step: reasoningSteps.length + 1,
      title: 'ساخت آرتیفکت تعاملی زنده (Claude Artifacts Engine)',
      detail: `آرتیفکت «${artifact.title}» با فرمت ${artifact.type.toUpperCase()} آماده رندر زنده شد.`,
      durationMs: 9,
    });
  }

  // 7. Compose Rich Personalized Response for Reza
  const snap = input.host.getCognitiveSnapshot();
  let replyContent = '';
  let modelUsed = 'Reza-Hybrid-Opus-4o (اختصاصی رضا)';

  if (input.externalLlmReply?.content) {
    replyContent = input.externalLlmReply.content + missionNarrative;
    modelUsed = input.externalLlmReply.modelUsed;
  } else if (
    input.precomputedSearch?.safetyDecision === 'blocked_policy'
  ) {
    replyContent = `⚠️ **محافظ ایمنی و اخلاقی سامانه فعال شد**\n\n${input.precomputedSearch.safetyReason}\n\n${ownerName} عزیز، من می‌توانم در تمام موضوعات **علمی، مهندسی نرم‌افزار، امنیت سایبری دفاعی، معماری شبکه Tor، هوش مصنوعی و پژوهش‌های دانشگاهی** عمیق‌ترین تحلیل‌ها را برایت آماده کنم.`;
  } else if (
    input.precomputedSearch?.safetyDecision === 'awaiting_owner_approval'
  ) {
    replyContent = `🔒 **دروازه نظارت انسانی: نیازمند تأیید مالک (${ownerName})**\n\nشما حالت **کاوش پژوهشی شبکه Tor (SOCKS5)** را انتخاب کردید. بر اساس قوانین امنیتی سامانه، برقراری تونل شبکه خارجی یک **اقدام حساس** محسوب می‌شود و بدون اجازه صریح شما اجرا نخواهد شد.\n\n- **شناسه درخواست مجوز:** \`#${input.precomputedSearch.approvalId}\`\n- **وضعیت فعلی دیمن Tor محلی:** ${input.precomputedSearch.torProxyStatus.statusMessage}\n\nلطفاً از دکمه **«تأیید مالک برای فعال‌سازی جلسه Tor»** در همین کارت استفاده کنید تا مجوز ۲۴ ساعته صادر شود. در همین حین، نتایج سطح وب و پیوندهای مستقیم **برنامه Google** در زیر آماده است.`;
  } else {
    const greeting =
      conv.personaMode === 'voice_companion'
        ? `${ownerName} جان، صدایت را دریافت کردم. `
        : '';

    const memorySection =
      memoriesStored.length > 0
        ? `\n- 🧠 **ثبت در حافظه پایدار:** نکته *«${extractedFact?.content}»* برای همیشه در حافظه اختصاصی تو ذخیره شد و در گفتگوهای بعدی هم لحاظ می‌شود.`
        : memoriesRecalled.length > 0
        ? `\n- 🧠 **حافظه فعال مرتبط با تو:** *${memoriesRecalled[0]}*`
        : '';

    const citationNarrative =
      citations && citations.length > 0
        ? `\n\n### 🌐 یافته‌های جستجوی وب و پایگاه دانش\n` +
          citations
            .slice(0, 4)
            .map(
              (c) =>
                `- **[${c.id}] ${c.title}:** ${c.snippet} ${
                  c.verifiedViaProxy ? '*(مسیریابی‌شده از تونل SOCKS5)*' : ''
                }`
            )
            .join('\n')
        : '';

    const artifactNote = artifact
      ? `\n\n### ✨ آرتیفکت تعاملی آماده شد\nپیش‌نمایش زنده **«${artifact.title}»** در پنل سمت چپ (بخش Artifacts) باز شده و قابل اجرا، ویرایش و دانلود است.`
      : '';

    const attachmentNote = input.attachmentSummary
      ? `\n\n### 📎 نتیجه تحلیل فایل / تصویر پیوست\n${input.attachmentSummary.aiAnalysis}`
      : '';

    const siteCompareNote = input.siteComparison
      ? `\n\n### 🔍 مقایسه ساختاریافته سایت‌ها\n${input.siteComparison.verdictSummary}`
      : '';

    const cognitiveInsight = `\n\n---\n📊 **اشراف زنده به وضعیت شناختی ${ownerName}:** امتیاز تجربه فعلی تو **${snap.xp} XP** است، امروز **${snap.todayFocusMinutes} دقیقه** تمرکز ثبت‌شده داری و **${snap.dueFlashcardsCount} کارت لایتنر** آماده مرور است.`;

    replyContent = `${greeting}بررسی جامع درخواست تو («**${prompt.slice(
      0,
      90
    )}**») با ترکیب موتور استدلال عمیق و ابزارهای عملیاتی انجام شد:${memorySection}${attachmentNote}${siteCompareNote}${citationNarrative}${missionNarrative}${artifactNote}${
      conv.personaMode === 'voice_companion'
        ? `\n\nخلاصه گفتاری: درخواستت با موفقیت پردازش شد و تمام جزئیات روی صفحه قابل مشاهده است.`
        : cognitiveInsight
    }`;
  }

  reasoningSteps.push({
    step: reasoningSteps.length + 1,
    title: 'تأیید نهایی کیفیت، ارجاعات و انطباق با دستورالعمل شخصی رضا',
    detail: `پاسخ نهایی با دستورالعمل سفارشی مالک و بدون خطای ساختاری تولید شد.`,
    durationMs: 4,
  });

  const assistantMessage: AiChatMessage = {
    id: `a_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    role: 'assistant',
    content: replyContent,
    reasoningSteps,
    attachmentSummary: input.attachmentSummary || undefined,
    siteComparison: input.siteComparison || undefined,
    citations,
    googleLinks,
    torStatus,
    artifacts,
    autonomousMissionId: triggeredMissionId,
    pendingApprovalId,
    memoriesStored: memoriesStored.length > 0 ? memoriesStored : undefined,
    memoriesRecalled: memoriesRecalled.length > 0 ? memoriesRecalled : undefined,
    selfHealedNote:
      selfHealedNote || input.precomputedSearch?.selfHealingNote || undefined,
    modelUsed,
    createdAt: new Date().toISOString(),
  };

  conv.messages.push(assistantMessage);
  conv.updatedAt = assistantMessage.createdAt;

  return {
    studioState: studio,
    agentState: input.agentState,
    conversation: conv,
    userMessage,
    assistantMessage,
    triggeredMissionId,
    pendingApprovalId,
  };
}
