import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bot,
  Mic,
  MicOff,
  Volume2,
  VolumeX,
  Send,
  Globe,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Plus,
  Trash2,
  Pin,
  Settings,
  Code2,
  Eye,
  Download,
  Copy,
  Check,
  ChevronDown,
  ChevronUp,
  Search,
  ExternalLink,
  OctagonAlert,
  Play,
  Wrench,
  Brain,
  Radio,
  X,
} from 'lucide-react';
import type {
  AgentProgressReport,
  AgentSystemState,
  AiArtifact,
  AiChatMessage,
  AiPersonaMode,
  AiStudioState,
  TorProxyStatus,
  UserProfile,
  WebSearchMode,
} from '../../shared/types';
import { apiRequest } from '../api/client';
import { toPersianDigits } from '../utils/format';

interface RezaAiStudioViewProps {
  darkMode: boolean;
  onUserUpdate: (user: UserProfile) => void;
  onRefreshDashboard: () => void;
  onOpenAgentConsole: () => void;
}

interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal?: boolean }> }) => void) | null;
  onerror: ((event: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
}

function getBrowserSpeechRecognition(): (new () => SpeechRecognitionLike) | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as Record<string, unknown>;
  return (w.SpeechRecognition || w.webkitSpeechRecognition || null) as
    | (new () => SpeechRecognitionLike)
    | null;
}

function stripMarkdownForSpeech(md: string): string {
  return md
    .replace(/```[\s\S]*?```/g, ' بخش کد در صفحه نمایش داده شده است. ')
    .replace(/[#>*_`~[\]()]/g, ' ')
    .replace(/https?:\/\/\S+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export const RezaAiStudioView: React.FC<RezaAiStudioViewProps> = ({
  darkMode,
  onUserUpdate,
  onRefreshDashboard,
  onOpenAgentConsole,
}) => {
  const [studioState, setStudioState] = useState<AiStudioState | null>(null);
  const [agentState, setAgentState] = useState<AgentSystemState | null>(null);
  const [report, setReport] = useState<AgentProgressReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [statusToast, setStatusToast] = useState<string | null>(null);

  const [promptInput, setPromptInput] = useState('');
  const [searchQueryFilter, setSearchQueryFilter] = useState('');
  const [searchMode, setSearchMode] = useState<WebSearchMode>('surface_google');
  const [personaMode, setPersonaMode] = useState<AiPersonaMode>('hybrid_flagship');

  // Artifact Panel (Claude-style split workspace)
  const [selectedArtifact, setSelectedArtifact] = useState<AiArtifact | null>(null);
  const [artifactTab, setArtifactTab] = useState<'preview' | 'code'>('preview');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [expandedReasoningIds, setExpandedReasoningIds] = useState<Record<string, boolean>>({});

  // Settings & Tor Probe Drawer
  const [showSettings, setShowSettings] = useState(false);
  const [torProbeStatus, setTorProbeStatus] = useState<TorProxyStatus | null>(null);
  const [probingTor, setProbingTor] = useState(false);

  // Live Two-Way Voice Chat State
  const [voiceModalOpen, setVoiceModalOpen] = useState(false);
  const [isListening, setIsListening] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [speakingMsgId, setSpeakingMsgId] = useState<string | null>(null);
  const [interimTranscript, setInterimTranscript] = useState('');
  const [simulatedVoiceText, setSimulatedVoiceText] = useState('');
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  const showToast = useCallback((msg: string) => {
    setStatusToast(msg);
    setTimeout(() => {
      setStatusToast((prev) => (prev === msg ? null : prev));
    }, 4200);
  }, []);

  const loadStudio = useCallback(async () => {
    try {
      const data = await apiRequest<{
        studioState: AiStudioState;
        agentState: AgentSystemState;
        report: AgentProgressReport;
      }>('/api/ai/state');
      setStudioState(data.studioState);
      setAgentState(data.agentState);
      setReport(data.report);
      const activeConv = data.studioState.conversations.find(
        (c) => c.id === data.studioState.activeConversationId
      );
      if (activeConv) {
        setPersonaMode(activeConv.personaMode);
      }
      setErrorBanner(null);
    } catch (err) {
      setErrorBanner(
        err instanceof Error ? err.message : 'خطا در بارگذاری استودیو هوش مصنوعی'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadStudio();
  }, [loadStudio]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [studioState?.activeConversationId, studioState?.conversations]);

  const stopAllSpeech = useCallback(() => {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    setIsSpeaking(false);
    setSpeakingMsgId(null);
  }, []);

  const speakText = useCallback(
    (text: string, msgId?: string) => {
      if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
        showToast('مرورگر فعلی خروجی سنتز گفتار (TTS) ندارد.');
        return;
      }
      stopAllSpeech();
      const cleaned = stripMarkdownForSpeech(text);
      if (!cleaned) return;

      const utter = new SpeechSynthesisUtterance(cleaned);
      const cfg = studioState?.config;
      utter.lang = cfg?.voiceLang || 'fa-IR';
      utter.rate = cfg?.voiceRate || 1.05;
      utter.pitch = cfg?.voicePitch || 1.0;

      const voices = window.speechSynthesis.getVoices();
      const preferred =
        voices.find((v) => v.lang.toLowerCase().startsWith('fa')) ||
        voices.find((v) => v.lang.toLowerCase().startsWith('ar')) ||
        voices.find((v) => v.lang.toLowerCase().startsWith('en'));
      if (preferred && utter.lang === 'fa-IR' && preferred.lang.startsWith('fa')) {
        utter.voice = preferred;
      }

      utter.onstart = () => {
        setIsSpeaking(true);
        if (msgId) setSpeakingMsgId(msgId);
      };
      utter.onend = () => {
        setIsSpeaking(false);
        setSpeakingMsgId(null);
      };
      utter.onerror = () => {
        setIsSpeaking(false);
        setSpeakingMsgId(null);
      };

      window.speechSynthesis.speak(utter);
    },
    [studioState?.config, stopAllSpeech, showToast]
  );

  useEffect(() => {
    return () => {
      stopAllSpeech();
      recognitionRef.current?.stop();
    };
  }, [stopAllSpeech]);

  const activeConversation = useMemo(() => {
    if (!studioState) return null;
    return (
      studioState.conversations.find(
        (c) => c.id === studioState.activeConversationId
      ) || studioState.conversations[0] || null
    );
  }, [studioState]);

  const filteredConversations = useMemo(() => {
    if (!studioState) return [];
    const q = searchQueryFilter.trim().toLowerCase();
    const list = q
      ? studioState.conversations.filter(
          (c) =>
            c.title.toLowerCase().includes(q) ||
            c.messages.some((m) => m.content.toLowerCase().includes(q))
        )
      : studioState.conversations;
    return [...list].sort((a, b) => Number(b.pinned) - Number(a.pinned));
  }, [studioState, searchQueryFilter]);

  const handleSendMessage = useCallback(
    async (overridePrompt?: string, isVoice = false) => {
      const text = (overridePrompt ?? promptInput).trim();
      if (!text || sending) return;

      setSending(true);
      setErrorBanner(null);
      if (!overridePrompt) setPromptInput('');

      try {
        const res = await apiRequest<{
          studioState: AiStudioState;
          agentState: AgentSystemState;
          assistantMessage: AiChatMessage;
          report: AgentProgressReport;
          user: UserProfile;
        }>('/api/ai/chat', {
          method: 'POST',
          body: JSON.stringify({
            conversationId: activeConversation?.id,
            prompt: text,
            voiceInput: isVoice,
            personaMode: isVoice ? 'voice_companion' : personaMode,
            searchMode,
          }),
        });

        setStudioState(res.studioState);
        setAgentState(res.agentState);
        setReport(res.report);
        onUserUpdate(res.user);
        onRefreshDashboard();

        if (res.assistantMessage.artifacts?.length) {
          setSelectedArtifact(res.assistantMessage.artifacts[0]);
          setArtifactTab('preview');
        }

        if (
          isVoice ||
          res.studioState.config.autoSpeakResponses ||
          voiceModalOpen
        ) {
          speakText(res.assistantMessage.content, res.assistantMessage.id);
        }
      } catch (err) {
        setErrorBanner(
          err instanceof Error ? err.message : 'خطا در ارسال پیام به هوش مصنوعی'
        );
      } finally {
        setSending(false);
      }
    },
    [
      promptInput,
      sending,
      activeConversation?.id,
      personaMode,
      searchMode,
      onUserUpdate,
      onRefreshDashboard,
      voiceModalOpen,
      speakText,
    ]
  );

  const toggleVoiceListening = useCallback(() => {
    if (isListening) {
      recognitionRef.current?.stop();
      setIsListening(false);
      return;
    }

    stopAllSpeech();
    const SpeechRec = getBrowserSpeechRecognition();
    if (!SpeechRec) {
      showToast(
        'مرورگر فعلی میکروفن WebSpeech ندارد؛ از کادر «تست فرمان صوتی» در پنجره صوتی استفاده کنید.'
      );
      setVoiceModalOpen(true);
      return;
    }

    try {
      const rec = new SpeechRec();
      rec.lang = studioState?.config.voiceLang || 'fa-IR';
      rec.continuous = false;
      rec.interimResults = true;

      let finalCaptured = '';
      rec.onresult = (event) => {
        let interim = '';
        for (let i = 0; i < event.results.length; i++) {
          const item = event.results[i];
          const chunk = item[0]?.transcript || '';
          if (item.isFinal) {
            finalCaptured += chunk + ' ';
          } else {
            interim += chunk;
          }
        }
        setInterimTranscript((finalCaptured + interim).trim());
      };

      rec.onerror = () => {
        setIsListening(false);
      };

      rec.onend = () => {
        setIsListening(false);
        const spoken = finalCaptured.trim();
        setInterimTranscript('');
        if (spoken) {
          handleSendMessage(spoken, true);
        }
      };

      recognitionRef.current = rec;
      setInterimTranscript('');
      setIsListening(true);
      rec.start();
    } catch {
      setIsListening(false);
    }
  }, [isListening, stopAllSpeech, studioState?.config.voiceLang, handleSendMessage, showToast]);

  const handleNewConversation = async () => {
    try {
      const res = await apiRequest<{ studioState: AiStudioState }>(
        '/api/ai/conversations',
        {
          method: 'POST',
          body: JSON.stringify({
            title: 'گفتگوی هوشمند جدید',
            personaMode,
          }),
        }
      );
      setStudioState(res.studioState);
      setErrorBanner(null);
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'خطا در ایجاد گفتگو');
    }
  };

  const handleSelectConversation = async (id: string) => {
    const res = await apiRequest<{ studioState: AiStudioState }>(
      `/api/ai/conversations/${encodeURIComponent(id)}/select`,
      { method: 'POST' }
    );
    setStudioState(res.studioState);
  };

  const handlePinConversation = async (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    const res = await apiRequest<{ studioState: AiStudioState }>(
      `/api/ai/conversations/${encodeURIComponent(id)}/pin`,
      { method: 'POST' }
    );
    setStudioState(res.studioState);
  };

  const handleDeleteConversation = async (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    const res = await apiRequest<{ studioState: AiStudioState }>(
      `/api/ai/conversations/${encodeURIComponent(id)}`,
      { method: 'DELETE' }
    );
    setStudioState(res.studioState);
  };

  const handleToggleEmergencyStop = async () => {
    if (!agentState) return;
    stopAllSpeech();
    recognitionRef.current?.stop();
    setIsListening(false);

    if (agentState.emergencyStop.active) {
      const res = await apiRequest<{
        state: AgentSystemState;
        report: AgentProgressReport;
      }>('/api/agent/resume', {
        method: 'POST',
        body: JSON.stringify({
          note: 'بازگشایی کلید توقف اضطراری از استودیو هوش مصنوعی رضا',
        }),
      });
      setAgentState(res.state);
      setReport(res.report);
      setErrorBanner(null);
      showToast('قفل توقف اضطراری باز شد و هسته هوش مصنوعی فعال گردید.');
    } else {
      const res = await apiRequest<{
        state: AgentSystemState;
        report: AgentProgressReport;
      }>('/api/agent/emergency-stop', {
        method: 'POST',
        body: JSON.stringify({
          reason: 'توقف اضطراری فوری توسط رضا در استودیو هوش مصنوعی',
        }),
      });
      setAgentState(res.state);
      setReport(res.report);
      showToast('توقف اضطراری (Kill Switch) فعال شد؛ تمام عملیات حساس قفل شدند.');
    }
    onRefreshDashboard();
  };

  const handleDecideInlineApproval = async (
    approvalId: number,
    decision: 'approved' | 'rejected'
  ) => {
    try {
      const res = await apiRequest<{
        state: AgentSystemState;
        report: AgentProgressReport;
        user: UserProfile;
      }>(`/api/agent/approvals/${approvalId}/decide`, {
        method: 'POST',
        body: JSON.stringify({
          approved: decision === 'approved',
          decision,
        }),
      });
      setAgentState(res.state);
      setReport(res.report);
      onUserUpdate(res.user);
      onRefreshDashboard();
      showToast(
        decision === 'approved'
          ? 'مجوز مالک تأیید شد! اکنون عملیات حساس / پروکسی Tor فعال است.'
          : 'درخواست توسط مالک رد شد.'
      );
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'خطا در ثبت تصمیم مالک');
    }
  };

  const handleRunSelfHealingTest = async () => {
    try {
      const res = await apiRequest<{
        studioState: AiStudioState;
        healthCheck: { repairedCount: number; issuesDetected: string[] };
        agentState: AgentSystemState;
        report: AgentProgressReport;
        user: UserProfile;
      }>('/api/ai/heal', {
        method: 'POST',
        body: JSON.stringify({ injectFault: true }),
      });
      setStudioState(res.studioState);
      setAgentState(res.agentState);
      setReport(res.report);
      onUserUpdate(res.user);
      showToast(
        `خودترمیمی موفق: ${toPersianDigits(
          res.healthCheck.repairedCount
        )} خطای ساختاری تزریق‌شده به‌صورت خودکار تشخیص و اصلاح شد.`
      );
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'خطا در اجرای خودترمیمی');
    }
  };

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!studioState) return;
    try {
      const res = await apiRequest<{
        studioState: AiStudioState;
        agentState: AgentSystemState;
      }>('/api/ai/config', {
        method: 'PUT',
        body: JSON.stringify(studioState.config),
      });
      setStudioState(res.studioState);
      setAgentState(res.agentState);
      setShowSettings(false);
      showToast('تنظیمات اختصاصی هوش مصنوعی رضا با موفقیت ذخیره شد.');
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'خطا در ذخیره تنظیمات');
    }
  };

  const handleProbeTor = async () => {
    if (!studioState) return;
    setProbingTor(true);
    try {
      const res = await apiRequest<{ torProxyStatus: TorProxyStatus }>(
        '/api/ai/tor/probe',
        {
          method: 'POST',
          body: JSON.stringify({
            host: studioState.config.torSocksHost,
            port: studioState.config.torSocksPort,
          }),
        }
      );
      setTorProbeStatus(res.torProxyStatus);
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'خطا در تست پورت Tor');
    } finally {
      setProbingTor(false);
    }
  };

  const handleExportMarkdown = () => {
    if (!activeConversation) return;
    const md =
      `# ${activeConversation.title}\n\n` +
      activeConversation.messages
        .map(
          (m) =>
            `### ${m.role === 'user' ? '👤 رضا' : `🤖 ${m.modelUsed}`}\n${m.content}\n`
        )
        .join('\n---\n\n');
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `reza-ai-chat-${Date.now()}.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const copyText = (id: string, text: string) => {
    navigator.clipboard?.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1800);
  };

  if (loading || !studioState || !agentState) {
    return (
      <div className="p-8 text-center text-slate-400">
        در حال راه‌اندازی استودیو هوش مصنوعی اختصاصی رضا...
      </div>
    );
  }

  const cardBg = darkMode
    ? 'bg-slate-900/80 border-slate-800/90'
    : 'bg-white border-slate-200 shadow-sm';
  const subBg = darkMode
    ? 'bg-slate-950/70 border-slate-800'
    : 'bg-slate-50 border-slate-200';
  const emergencyActive = agentState.emergencyStop.active;
  const torApproved = agentState.memories.some(
    (m) => m.key === 'owner_approved_tor_session'
  );

  return (
    <div className="space-y-4">
      {/* Flagship Header & Operational Telemetry Strip */}
      <div
        className={`rounded-2xl border p-4 md:p-5 ${cardBg} flex flex-col gap-4`}
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-indigo-600 via-violet-600 to-cyan-500 flex items-center justify-center shadow-lg shadow-indigo-500/25">
              <Sparkles className="w-6 h-6 text-white" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="font-black text-base md:text-lg">
                  استودیو هوش مصنوعی اختصاصی {studioState.config.ownerName}
                </h2>
                <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-indigo-500/15 text-indigo-400 border border-indigo-500/30">
                  ChatGPT Reasoning + Claude Artifacts + Voice AI
                </span>
              </div>
              <p className="text-xs text-slate-400 mt-0.5">
                مجهز به حافظه پایدار ({toPersianDigits(agentState.memories.length)} رکورد)، کاوشگر Google + Tor SOCKS5، خودترمیمی خطا و نظارت مستقیم مالک
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={() => setVoiceModalOpen(true)}
              disabled={emergencyActive}
              className="px-3.5 py-2 rounded-xl bg-gradient-to-r from-cyan-600 to-indigo-600 hover:from-cyan-500 hover:to-indigo-500 disabled:opacity-50 text-white text-xs font-bold flex items-center gap-1.5 shadow-md cursor-pointer"
            >
              <Radio className="w-4 h-4 animate-pulse" />
              <span>مکالمه صوتی زنده</span>
            </button>

            <button
              type="button"
              onClick={handleRunSelfHealingTest}
              disabled={emergencyActive}
              className={`px-3 py-2 rounded-xl border text-xs font-bold flex items-center gap-1.5 cursor-pointer ${
                darkMode
                  ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300 hover:bg-emerald-500/20'
                  : 'bg-emerald-50 border-emerald-200 text-emerald-700 hover:bg-emerald-100'
              }`}
              title="تزریق خطای ساختاری و تست واقعی موتور تشخیص و خودترمیمی"
            >
              <Wrench className="w-3.5 h-3.5" />
              <span>تست خودترمیمی خطا</span>
            </button>

            <button
              type="button"
              onClick={() => setShowSettings((s) => !s)}
              className={`px-3 py-2 rounded-xl border text-xs font-bold flex items-center gap-1.5 cursor-pointer ${subBg}`}
            >
              <Settings className="w-3.5 h-3.5" />
              <span>تنظیمات و Tor</span>
            </button>

            <button
              type="button"
              onClick={handleToggleEmergencyStop}
              className={`px-3.5 py-2 rounded-xl text-xs font-black flex items-center gap-1.5 cursor-pointer transition-all ${
                emergencyActive
                  ? 'bg-emerald-600 hover:bg-emerald-500 text-white shadow-lg shadow-emerald-600/30'
                  : 'bg-rose-600 hover:bg-rose-500 text-white shadow-lg shadow-rose-600/25'
              }`}
            >
              <OctagonAlert className="w-4 h-4" />
              <span>
                {emergencyActive ? 'لغو توقف اضطراری' : 'توقف اضطراری'}
              </span>
            </button>
          </div>
        </div>

        {/* Live Operational Capability Status Pills */}
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-2 text-[11px]">
          <div className={`px-3 py-2 rounded-xl border ${subBg}`}>
            <span className="text-slate-400 block">وضعیت هسته خودمختار</span>
            <b className={emergencyActive ? 'text-rose-400' : 'text-emerald-400'}>
              {emergencyActive ? '⛔ متوقف (قفل 423)' : '● فعال با نظارت مالک'}
            </b>
          </div>
          <div className={`px-3 py-2 rounded-xl border ${subBg}`}>
            <span className="text-slate-400 block">حافظه پایدار اختصاصی</span>
            <b className="text-indigo-400">
              {toPersianDigits(agentState.memories.length)} خاطره فعال
            </b>
          </div>
          <div className={`px-3 py-2 rounded-xl border ${subBg}`}>
            <span className="text-slate-400 block">خودترمیمی خطاها</span>
            <b className="text-cyan-400">
              {toPersianDigits(report?.selfHealedErrorsCount || 0)} اصلاح موفق
            </b>
          </div>
          <div className={`px-3 py-2 rounded-xl border ${subBg}`}>
            <span className="text-slate-400 block">تغییرات واقعی دیتابیس</span>
            <b className="text-violet-400">
              {toPersianDigits(report?.realDbMutationsCount || 0)} تراکنش ثبت‌شده
            </b>
          </div>
          <div className={`px-3 py-2 rounded-xl border ${subBg}`}>
            <span className="text-slate-400 block">دروازه مجوز Tor</span>
            <b className={torApproved ? 'text-emerald-400' : 'text-amber-400'}>
              {torApproved ? '✓ دارای مجوز مالک' : '🔒 نیازمند تأیید مالک'}
            </b>
          </div>
          <button
            type="button"
            onClick={onOpenAgentConsole}
            className={`px-3 py-2 rounded-xl border text-right cursor-pointer hover:border-indigo-500/50 transition-all ${subBg}`}
          >
            <span className="text-slate-400 block">گزارش پیشرفت عامل</span>
            <b className="text-amber-400">
              {toPersianDigits(report?.autonomyRatePercent || 100)}٪ نرخ موفقیت ←
            </b>
          </button>
        </div>
      </div>

      {/* Emergency Stop Active Warning */}
      {emergencyActive && (
        <div className="rounded-2xl border-2 border-rose-500 bg-rose-950/60 text-rose-100 p-4 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <OctagonAlert className="w-6 h-6 text-rose-400 shrink-0" />
            <div className="text-xs md:text-sm">
              <div className="font-black">
                کلید توقف اضطراری (Emergency Kill Switch — HTTP 423) فعال است!
              </div>
              <div className="text-rose-200/80 mt-0.5">
                تمام درخواست‌های چت، مکالمه صوتی، جستجوی شبکه و اجرای مراحل خودمختار تا زمان دستور مجدد شما مسدود شده‌اند.
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={handleToggleEmergencyStop}
            className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold shrink-0 cursor-pointer"
          >
            فعال‌سازی مجدد سامانه
          </button>
        </div>
      )}

      {errorBanner && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 text-rose-300 px-4 py-3 text-xs flex items-center justify-between">
          <span>{errorBanner}</span>
          <button
            type="button"
            onClick={() => setErrorBanner(null)}
            className="text-rose-400 font-bold cursor-pointer"
          >
            بستن
          </button>
        </div>
      )}

      {statusToast && (
        <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/15 text-emerald-300 px-4 py-2.5 text-xs font-bold">
          ✓ {statusToast}
        </div>
      )}

      {/* Personalization, API Keys & Tor Proxy Settings Panel */}
      {showSettings && (
        <form
          onSubmit={handleSaveConfig}
          className={`rounded-2xl border p-5 space-y-4 ${cardBg}`}
        >
          <div className="flex items-center justify-between border-b border-slate-800 pb-3">
            <h3 className="font-black text-sm flex items-center gap-2">
              <Settings className="w-4 h-4 text-indigo-400" />
              <span>تنظیمات اختصاصی رضا، صدا، موتور جستجوی Google و پروکسی Tor</span>
            </h3>
            <button
              type="button"
              onClick={() => setShowSettings(false)}
              className="text-slate-400 hover:text-white cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
            <div>
              <label className="block text-slate-400 mb-1 font-bold">
                نام مالک اختصاصی
              </label>
              <input
                type="text"
                value={studioState.config.ownerName}
                onChange={(e) =>
                  setStudioState({
                    ...studioState,
                    config: { ...studioState.config, ownerName: e.target.value },
                  })
                }
                className={`w-full rounded-xl border px-3 py-2 ${subBg}`}
              />
            </div>

            <div>
              <label className="block text-slate-400 mb-1 font-bold">
                هسته پردازش زبان (LLM Provider)
              </label>
              <select
                value={studioState.config.preferredProvider}
                onChange={(e) =>
                  setStudioState({
                    ...studioState,
                    config: {
                      ...studioState.config,
                      preferredProvider: e.target
                        .value as AiStudioState['config']['preferredProvider'],
                    },
                  })
                }
                className={`w-full rounded-xl border px-3 py-2 ${subBg}`}
              >
                <option value="reza_hybrid_engine">
                  هسته هیبریدی داخلی رضا (بدون نیاز به کلید — آماده به کار)
                </option>
                <option value="openai">OpenAI GPT-4o (با کلید API شخصی)</option>
                <option value="anthropic">
                  Anthropic Claude 3.7 Sonnet (با کلید API شخصی)
                </option>
                <option value="google_gemini">
                  Google Gemini 2.5 Flash (با کلید API شخصی)
                </option>
              </select>
            </div>

            <div className="md:col-span-2">
              <label className="block text-slate-400 mb-1 font-bold">
                دستورالعمل دائمی شخصی (Custom Instructions مشابه ChatGPT/Claude)
              </label>
              <textarea
                rows={2}
                value={studioState.config.customInstructions}
                onChange={(e) =>
                  setStudioState({
                    ...studioState,
                    config: {
                      ...studioState.config,
                      customInstructions: e.target.value,
                    },
                  })
                }
                className={`w-full rounded-xl border px-3 py-2 ${subBg}`}
              />
            </div>

            <div>
              <label className="block text-slate-400 mb-1 font-bold">
                میزبان و پورت پروکسی SOCKS5 شبکه Tor (۹۰۵۰ دیمن / ۹۱۵۰ مرورگر Tor)
              </label>
              <div className="flex gap-2">
                <input
                  type="text"
                  dir="ltr"
                  value={studioState.config.torSocksHost}
                  onChange={(e) =>
                    setStudioState({
                      ...studioState,
                      config: {
                        ...studioState.config,
                        torSocksHost: e.target.value,
                      },
                    })
                  }
                  className={`flex-1 rounded-xl border px-3 py-2 text-left ${subBg}`}
                  placeholder="127.0.0.1"
                />
                <input
                  type="number"
                  dir="ltr"
                  value={studioState.config.torSocksPort}
                  onChange={(e) =>
                    setStudioState({
                      ...studioState,
                      config: {
                        ...studioState.config,
                        torSocksPort: Number(e.target.value) || 9050,
                      },
                    })
                  }
                  className={`w-24 rounded-xl border px-3 py-2 text-left ${subBg}`}
                />
                <button
                  type="button"
                  onClick={handleProbeTor}
                  disabled={probingTor}
                  className="px-3 py-2 rounded-xl bg-violet-600 hover:bg-violet-500 text-white font-bold shrink-0 cursor-pointer"
                >
                  {probingTor ? '...' : 'تست پورت Tor'}
                </button>
              </div>
              {torProbeStatus && (
                <div
                  className={`mt-1.5 text-[11px] ${
                    torProbeStatus.daemonReachable
                      ? 'text-emerald-400'
                      : 'text-amber-400'
                  }`}
                >
                  {torProbeStatus.statusMessage}
                </div>
              )}
            </div>

            <div>
              <label className="block text-slate-400 mb-1 font-bold">
                تنظیمات مکالمه صوتی (زبان، سرعت و خوانش خودکار)
              </label>
              <div className="flex items-center gap-2">
                <select
                  value={studioState.config.voiceLang}
                  onChange={(e) =>
                    setStudioState({
                      ...studioState,
                      config: {
                        ...studioState.config,
                        voiceLang: e.target.value as 'fa-IR' | 'en-US',
                      },
                    })
                  }
                  className={`rounded-xl border px-2.5 py-2 ${subBg}`}
                >
                  <option value="fa-IR">فارسی (fa-IR)</option>
                  <option value="en-US">انگلیسی (en-US)</option>
                </select>
                <input
                  type="number"
                  step="0.05"
                  min="0.6"
                  max="1.8"
                  value={studioState.config.voiceRate}
                  onChange={(e) =>
                    setStudioState({
                      ...studioState,
                      config: {
                        ...studioState.config,
                        voiceRate: Number(e.target.value) || 1.0,
                      },
                    })
                  }
                  className={`w-20 rounded-xl border px-2.5 py-2 text-center ${subBg}`}
                  title="سرعت خوانش صوتی"
                />
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={studioState.config.autoSpeakResponses}
                    onChange={(e) =>
                      setStudioState({
                        ...studioState,
                        config: {
                          ...studioState.config,
                          autoSpeakResponses: e.target.checked,
                        },
                      })
                    }
                  />
                  <span>پخش خودکار پاسخ‌ها</span>
                </label>
              </div>
            </div>

            <div>
              <label className="block text-slate-400 mb-1 font-bold">
                کلید API اختیاری (OpenAI / Claude / Gemini)
              </label>
              <input
                type="password"
                dir="ltr"
                placeholder="sk-... / sk-ant-... (اختیاری)"
                value={
                  studioState.config.preferredProvider === 'anthropic'
                    ? studioState.config.anthropicApiKey
                    : studioState.config.preferredProvider === 'google_gemini'
                    ? studioState.config.geminiApiKey
                    : studioState.config.openaiApiKey
                }
                onChange={(e) => {
                  const val = e.target.value;
                  const p = studioState.config.preferredProvider;
                  setStudioState({
                    ...studioState,
                    config: {
                      ...studioState.config,
                      ...(p === 'anthropic'
                        ? { anthropicApiKey: val }
                        : p === 'google_gemini'
                        ? { geminiApiKey: val }
                        : { openaiApiKey: val }),
                    },
                  });
                }}
                className={`w-full rounded-xl border px-3 py-2 text-left ${subBg}`}
              />
            </div>

            <div>
              <label className="block text-slate-400 mb-1 font-bold">
                Google Custom Search API Key & CX (اختیاری برای سهمیه اختصاصی گوگل)
              </label>
              <div className="flex gap-2">
                <input
                  type="password"
                  dir="ltr"
                  placeholder="GOOGLE_CSE_KEY"
                  value={studioState.config.googleCseApiKey}
                  onChange={(e) =>
                    setStudioState({
                      ...studioState,
                      config: {
                        ...studioState.config,
                        googleCseApiKey: e.target.value,
                      },
                    })
                  }
                  className={`flex-1 rounded-xl border px-3 py-2 text-left ${subBg}`}
                />
                <input
                  type="text"
                  dir="ltr"
                  placeholder="CSE_CX_ID"
                  value={studioState.config.googleCseCx}
                  onChange={(e) =>
                    setStudioState({
                      ...studioState,
                      config: {
                        ...studioState.config,
                        googleCseCx: e.target.value,
                      },
                    })
                  }
                  className={`w-32 rounded-xl border px-3 py-2 text-left ${subBg}`}
                />
              </div>
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="submit"
              className="px-5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold cursor-pointer"
            >
              ذخیره تنظیمات اختصاصی
            </button>
          </div>
        </form>
      )}

      {/* Main 3-Column Workspace: Conversations | Chat Stream | Live Claude Artifacts */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* Conversations Sidebar */}
        <div
          className={`lg:col-span-3 rounded-2xl border p-3.5 space-y-3 ${cardBg}`}
        >
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleNewConversation}
              disabled={emergencyActive}
              className="flex-1 py-2.5 px-3 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>گفتگوی جدید</span>
            </button>
            <button
              type="button"
              onClick={handleExportMarkdown}
              className={`p-2.5 rounded-xl border text-xs cursor-pointer ${subBg}`}
              title="خروجی Markdown گفتگو"
            >
              <Download className="w-4 h-4" />
            </button>
          </div>

          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute right-3 top-2.5" />
            <input
              type="text"
              placeholder="جستجو در تاریخچه گفتگوها..."
              value={searchQueryFilter}
              onChange={(e) => setSearchQueryFilter(e.target.value)}
              className={`w-full rounded-xl border pr-8 pl-3 py-2 text-xs ${subBg}`}
            />
          </div>

          <div className="space-y-1.5 max-h-[420px] overflow-y-auto pl-1">
            {filteredConversations.map((conv) => {
              const isAct = conv.id === activeConversation?.id;
              return (
                <div
                  key={conv.id}
                  onClick={() => handleSelectConversation(conv.id)}
                  className={`group rounded-xl p-2.5 text-xs cursor-pointer border transition-all flex items-center justify-between gap-2 ${
                    isAct
                      ? 'bg-indigo-600/15 border-indigo-500/40 text-indigo-300 font-bold'
                      : `${subBg} hover:border-slate-700`
                  }`}
                >
                  <div className="truncate flex-1">
                    <div className="truncate">{conv.title}</div>
                    <div className="text-[10px] text-slate-500 mt-0.5">
                      {toPersianDigits(conv.messages.length)} پیام
                    </div>
                  </div>
                  <div className="flex items-center gap-1 opacity-75 group-hover:opacity-100">
                    <button
                      type="button"
                      onClick={(e) => handlePinConversation(conv.id, e)}
                      className={`p-1 rounded hover:bg-slate-800 ${
                        conv.pinned ? 'text-amber-400' : 'text-slate-400'
                      }`}
                      title="سنجاق گفتگو"
                    >
                      <Pin className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      onClick={(e) => handleDeleteConversation(conv.id, e)}
                      className="p-1 rounded hover:bg-rose-500/20 text-rose-400"
                      title="حذف گفتگو"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Quick Flagship Prompt Starters */}
          <div className="pt-2 border-t border-slate-800/70 space-y-1.5">
            <div className="text-[11px] font-bold text-slate-400">
              دستورات سریع آزمایش قابلیت‌ها:
            </div>
            {[
              {
                label: '⚡ ساخت ماشین‌حساب مهندسی زنده (Claude Artifact)',
                prompt: 'یک ماشین حساب مهندسی تعاملی به صورت آرتیفکت زنده بساز',
              },
              {
                label: '🌐 جستجوی گوگل و وب درباره هوش مصنوعی خودمختار',
                prompt: 'جدیدترین معماری هوش مصنوعی خودمختار و مدل‌های استدلالی را در گوگل و وب بررسی کن',
              },
              {
                label: '🧅 کاوش پژوهشی شبکه Tor درباره رمزنگاری (با مجوز مالک)',
                prompt: 'معماری مسیریابی پیازی Tor و امنیت حریم خصوصی را بررسی کن',
                forceTor: true,
              },
              {
                label: '🧠 ثبت در حافظه پایدار اختصاصی رضا',
                prompt: 'یادت بمونه هدف من مطالعه روزانه ۹۰ دقیقه هوش مصنوعی و تمرین تمرکز عمیق است',
              },
              {
                label: '⚙️ اجرای خودکار ماموریت ساخت فلش‌کارت و عادت',
                prompt: 'یک ماموریت اجرا کن و فلش‌کارت لیتنر و عادت روزانه برای تقویت حافظه بساز',
              },
            ].map((item, idx) => (
              <button
                key={idx}
                type="button"
                disabled={emergencyActive || sending}
                onClick={() => {
                  if (item.forceTor) setSearchMode('hybrid_tor_onion');
                  handleSendMessage(item.prompt, false);
                }}
                className={`w-full text-right text-[11px] px-2.5 py-2 rounded-xl border hover:border-indigo-500/40 transition-all cursor-pointer disabled:opacity-50 ${subBg}`}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>

        {/* Center Chat Stream */}
        <div
          className={`${
            selectedArtifact ? 'lg:col-span-5' : 'lg:col-span-9'
          } rounded-2xl border flex flex-col h-[680px] ${cardBg}`}
        >
          {/* Mode & Web/Tor Connector Bar */}
          <div className="p-3 border-b border-slate-800/80 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-1.5 flex-wrap">
              <select
                value={personaMode}
                onChange={(e) => setPersonaMode(e.target.value as AiPersonaMode)}
                className={`rounded-xl border px-2.5 py-1.5 text-xs font-bold ${subBg}`}
              >
                <option value="hybrid_flagship">
                  ✨ حالت پرچمدار (ChatGPT + Claude)
                </option>
                <option value="claude_architect">
                  🧩 معمار کد و آرتیفکت (سبک Claude)
                </option>
                <option value="chatgpt_reasoner">
                  🧠 استدلال عمیق زنجیره‌ای (سبک o3)
                </option>
                <option value="voice_companion">
                  🎙️ همدم مکالمه صوتی روان
                </option>
              </select>

              <div className="flex items-center rounded-xl border border-slate-800 p-0.5 bg-slate-950/50">
                <button
                  type="button"
                  onClick={() => setSearchMode('off')}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer ${
                    searchMode === 'off'
                      ? 'bg-slate-700 text-white'
                      : 'text-slate-400'
                  }`}
                >
                  بدون وب
                </button>
                <button
                  type="button"
                  onClick={() => setSearchMode('surface_google')}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold flex items-center gap-1 cursor-pointer ${
                    searchMode === 'surface_google'
                      ? 'bg-indigo-600 text-white'
                      : 'text-slate-400'
                  }`}
                >
                  <Globe className="w-3 h-3" />
                  <span>وب + Google</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSearchMode('hybrid_tor_onion')}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold flex items-center gap-1 cursor-pointer ${
                    searchMode === 'hybrid_tor_onion'
                      ? 'bg-violet-600 text-white'
                      : 'text-slate-400'
                  }`}
                  title="جستجوی پژوهشی ترکیبی از طریق پروکسی SOCKS5 شبکه Tor (تحت نظارت مالک)"
                >
                  <ShieldAlert className="w-3 h-3" />
                  <span>گوگل + Tor</span>
                </button>
              </div>
            </div>

            {isSpeaking && (
              <button
                type="button"
                onClick={stopAllSpeech}
                className="px-2.5 py-1 rounded-xl bg-amber-500/20 text-amber-300 text-[11px] font-bold flex items-center gap-1 cursor-pointer"
              >
                <VolumeX className="w-3.5 h-3.5" />
                <span>توقف پخش صوتی</span>
              </button>
            )}
          </div>

          {/* Messages Scroll Area */}
          <div className="flex-1 overflow-y-auto p-4 space-y-4">
            {activeConversation?.messages.map((msg) => {
              const isUser = msg.role === 'user';
              const reasoningOpen = Boolean(expandedReasoningIds[msg.id]);
              const relatedApproval = msg.pendingApprovalId
                ? agentState.approvals.find((a) => a.id === msg.pendingApprovalId)
                : undefined;

              return (
                <div
                  key={msg.id}
                  className={`flex flex-col ${
                    isUser ? 'items-start' : 'items-stretch'
                  }`}
                >
                  <div
                    className={`rounded-2xl p-4 text-xs md:text-sm leading-7 ${
                      isUser
                        ? 'bg-indigo-600 text-white max-w-[88%]'
                        : `${subBg} border`
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 mb-1.5 text-[11px] opacity-80">
                      <span className="font-bold flex items-center gap-1.5">
                        {isUser ? (
                          <>
                            <span>{studioState.config.ownerName}</span>
                            {msg.voiceInput && (
                              <span className="px-1.5 py-0.5 rounded bg-white/20 text-[10px]">
                                🎙️ پیام صوتی
                              </span>
                            )}
                          </>
                        ) : (
                          <>
                            <Bot className="w-3.5 h-3.5 text-indigo-400" />
                            <span>{msg.modelUsed}</span>
                          </>
                        )}
                      </span>
                      {!isUser && (
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() =>
                              speakingMsgId === msg.id
                                ? stopAllSpeech()
                                : speakText(msg.content, msg.id)
                            }
                            className="px-2 py-0.5 rounded-lg bg-indigo-500/15 text-indigo-300 hover:bg-indigo-500/25 flex items-center gap-1 cursor-pointer"
                            title="پخش صوتی پیام"
                          >
                            {speakingMsgId === msg.id ? (
                              <VolumeX className="w-3 h-3" />
                            ) : (
                              <Volume2 className="w-3 h-3" />
                            )}
                            <span>
                              {speakingMsgId === msg.id ? 'توقف' : 'شنیدن'}
                            </span>
                          </button>
                          <button
                            type="button"
                            onClick={() => copyText(msg.id, msg.content)}
                            className="p-1 rounded-lg hover:bg-slate-800 text-slate-400 cursor-pointer"
                            title="کپی متن"
                          >
                            {copiedId === msg.id ? (
                              <Check className="w-3.5 h-3.5 text-emerald-400" />
                            ) : (
                              <Copy className="w-3.5 h-3.5" />
                            )}
                          </button>
                        </div>
                      )}
                    </div>

                    {/* Extended Thinking / Chain-of-Thought Accordion */}
                    {!isUser &&
                      msg.reasoningSteps &&
                      msg.reasoningSteps.length > 0 && (
                        <div className="mb-3 rounded-xl border border-indigo-500/25 bg-indigo-950/20 overflow-hidden">
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedReasoningIds((prev) => ({
                                ...prev,
                                [msg.id]: !prev[msg.id],
                              }))
                            }
                            className="w-full px-3 py-2 text-[11px] font-bold text-indigo-300 flex items-center justify-between cursor-pointer"
                          >
                            <span className="flex items-center gap-1.5">
                              <Brain className="w-3.5 h-3.5" />
                              <span>
                                فرآیند تفکر و استدلال گام‌به‌گام (
                                {toPersianDigits(msg.reasoningSteps.length)} مرحله)
                              </span>
                            </span>
                            {reasoningOpen ? (
                              <ChevronUp className="w-3.5 h-3.5" />
                            ) : (
                              <ChevronDown className="w-3.5 h-3.5" />
                            )}
                          </button>
                          {reasoningOpen && (
                            <div className="px-3 pb-2.5 space-y-1.5 border-t border-indigo-500/20 pt-2 text-[11px] text-slate-300">
                              {msg.reasoningSteps.map((st) => (
                                <div key={st.step} className="flex gap-2">
                                  <span className="text-indigo-400 font-bold shrink-0">
                                    گام {toPersianDigits(st.step)}:
                                  </span>
                                  <div>
                                    <span className="font-bold">{st.title}</span> —{' '}
                                    <span className="text-slate-400">
                                      {st.detail} ({toPersianDigits(st.durationMs)}ms)
                                    </span>
                                  </div>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      )}

                    {/* Message Body */}
                    <div className="whitespace-pre-wrap">{msg.content}</div>

                    {/* Self-Healing Notification Badge */}
                    {msg.selfHealedNote && (
                      <div className="mt-3 px-3 py-2 rounded-xl bg-cyan-500/10 border border-cyan-500/30 text-cyan-300 text-[11px]">
                        🛠️ <b>گزارش خودترمیمی خودکار:</b> {msg.selfHealedNote}
                      </div>
                    )}

                    {/* Inline Owner Approval Gate Card for Sensitive Actions / Tor */}
                    {relatedApproval && (
                      <div className="mt-3 p-3.5 rounded-xl border-2 border-amber-500/50 bg-amber-950/30 space-y-2.5">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-black text-amber-300 flex items-center gap-1.5">
                            <ShieldAlert className="w-4 h-4" />
                            <span>{relatedApproval.title}</span>
                          </span>
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/20 text-amber-200">
                            {relatedApproval.status === 'pending'
                              ? 'منتظر تأیید مالک'
                              : relatedApproval.status === 'approved'
                              ? '✓ تأیید شد'
                              : '✕ رد شد'}
                          </span>
                        </div>
                        <p className="text-[11px] text-amber-100/80">
                          {relatedApproval.description}
                        </p>
                        {relatedApproval.status === 'pending' && (
                          <div className="flex items-center gap-2 pt-1">
                            <button
                              type="button"
                              onClick={() =>
                                handleDecideInlineApproval(
                                  relatedApproval.id,
                                  'approved'
                                )
                              }
                              className="px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center gap-1 cursor-pointer"
                            >
                              <ShieldCheck className="w-3.5 h-3.5" />
                              <span>تأیید مالک و صدور مجوز اجرا</span>
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                handleDecideInlineApproval(
                                  relatedApproval.id,
                                  'rejected'
                                )
                              }
                              className="px-3.5 py-1.5 rounded-xl bg-rose-600/80 hover:bg-rose-600 text-white text-xs font-bold cursor-pointer"
                            >
                              رد درخواست
                            </button>
                          </div>
                        )}
                      </div>
                    )}

                    {/* Artifact Launch Button */}
                    {msg.artifacts && msg.artifacts.length > 0 && (
                      <div className="mt-3 flex flex-wrap gap-2">
                        {msg.artifacts.map((art) => (
                          <button
                            key={art.id}
                            type="button"
                            onClick={() => {
                              setSelectedArtifact(art);
                              setArtifactTab('preview');
                            }}
                            className="px-3.5 py-2 rounded-xl bg-gradient-to-r from-violet-600/30 to-indigo-600/30 border border-violet-500/40 text-violet-200 text-xs font-bold flex items-center gap-2 cursor-pointer hover:border-violet-400"
                          >
                            <Code2 className="w-4 h-4 text-violet-300" />
                            <span>باز کردن آرتیفکت زنده: {art.title}</span>
                          </button>
                        ))}
                      </div>
                    )}

                    {/* Google App Deep Links & Cited Web/Tor Sources */}
                    {(msg.googleLinks ||
                      (msg.citations && msg.citations.length > 0)) && (
                      <div className="mt-3 pt-3 border-t border-slate-800/80 space-y-2">
                        {msg.googleLinks && (
                          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                            <span className="text-slate-400 font-bold">
                              اتصال مستقیم به Google:
                            </span>
                            <a
                              href={msg.googleLinks.web}
                              target="_blank"
                              rel="noreferrer"
                              className="px-2.5 py-1 rounded-lg bg-blue-500/15 text-blue-300 border border-blue-500/30 hover:bg-blue-500/25 flex items-center gap-1"
                            >
                              <ExternalLink className="w-3 h-3" />
                              <span>جستجو در Google</span>
                            </a>
                            <a
                              href={msg.googleLinks.intentUri}
                              className="px-2.5 py-1 rounded-lg bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 hover:bg-emerald-500/25 flex items-center gap-1"
                            >
                              <Play className="w-3 h-3" />
                              <span>اپلیکیشن Google (اندروید)</span>
                            </a>
                            <a
                              href={msg.googleLinks.scholar}
                              target="_blank"
                              rel="noreferrer"
                              className="px-2.5 py-1 rounded-lg bg-indigo-500/15 text-indigo-300 border border-indigo-500/30 hover:bg-indigo-500/25"
                            >
                              Google Scholar
                            </a>
                            <a
                              href={msg.googleLinks.news}
                              target="_blank"
                              rel="noreferrer"
                              className="px-2.5 py-1 rounded-lg bg-cyan-500/15 text-cyan-300 border border-cyan-500/30 hover:bg-cyan-500/25"
                            >
                              Google News
                            </a>
                          </div>
                        )}

                        {msg.torStatus && searchMode === 'hybrid_tor_onion' && (
                          <div className="text-[11px] text-violet-300 bg-violet-950/30 border border-violet-500/30 rounded-lg px-2.5 py-1.5">
                            🧅 <b>وضعیت تونل SOCKS5 Tor:</b>{' '}
                            {msg.torStatus.statusMessage}
                          </div>
                        )}

                        {msg.citations && msg.citations.length > 0 && (
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                            {msg.citations.slice(0, 4).map((cit) => (
                              <a
                                key={cit.id}
                                href={cit.url}
                                target={
                                  cit.url.startsWith('#') ? undefined : '_blank'
                                }
                                rel="noreferrer"
                                className="p-2 rounded-xl border border-slate-800 bg-slate-900/60 hover:border-indigo-500/40 block text-[11px]"
                              >
                                <div className="font-bold text-indigo-300 truncate">
                                  [{toPersianDigits(cit.id)}] {cit.title}
                                </div>
                                <div className="text-slate-400 line-clamp-2 mt-0.5">
                                  {cit.snippet}
                                </div>
                              </a>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
            <div ref={messagesEndRef} />
          </div>

          {/* Composer Input + Voice Mic Button */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleSendMessage();
            }}
            className="p-3 border-t border-slate-800/80 flex items-end gap-2"
          >
            <button
              type="button"
              disabled={emergencyActive}
              onClick={toggleVoiceListening}
              className={`p-3 rounded-xl font-bold shrink-0 cursor-pointer transition-all ${
                isListening
                  ? 'bg-rose-600 text-white animate-pulse shadow-lg shadow-rose-500/30'
                  : `${subBg} border text-cyan-400 hover:border-cyan-500/50`
              }`}
              title="ضبط فرمان صوتی مستقیم (Web Speech)"
            >
              {isListening ? (
                <MicOff className="w-5 h-5" />
              ) : (
                <Mic className="w-5 h-5" />
              )}
            </button>

            <textarea
              rows={2}
              disabled={emergencyActive || sending}
              value={isListening && interimTranscript ? interimTranscript : promptInput}
              onChange={(e) => setPromptInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  handleSendMessage();
                }
              }}
              placeholder={
                emergencyActive
                  ? 'سامانه در حالت توقف اضطراری قفل است...'
                  : 'هر سؤالی داری بپرس، بگو آرتیفکت بسازد، در گوگل/Tor جستجو کند یا ماموریت خودمختار اجرا نماید...'
              }
              className={`flex-1 rounded-xl border px-3.5 py-2.5 text-xs md:text-sm resize-none ${subBg}`}
            />

            <button
              type="submit"
              disabled={emergencyActive || sending || !promptInput.trim()}
              className="px-4 py-3 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-xs font-bold flex items-center gap-1.5 shrink-0 cursor-pointer"
            >
              <Send className="w-4 h-4" />
              <span>{sending ? '...' : 'ارسال'}</span>
            </button>
          </form>
        </div>

        {/* Right/Left Split: Claude-Style Live Interactive Artifacts Panel */}
        {selectedArtifact && (
          <div
            className={`lg:col-span-4 rounded-2xl border flex flex-col h-[680px] ${cardBg}`}
          >
            <div className="p-3 border-b border-slate-800 flex items-center justify-between gap-2">
              <div className="truncate">
                <div className="text-xs font-black text-violet-300 truncate">
                  {selectedArtifact.title}
                </div>
                <div className="text-[10px] text-slate-400">
                  پنل پیش‌نمایش زنده (Claude Artifacts)
                </div>
              </div>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setArtifactTab('preview')}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer flex items-center gap-1 ${
                    artifactTab === 'preview'
                      ? 'bg-violet-600 text-white'
                      : 'text-slate-400'
                  }`}
                >
                  <Eye className="w-3 h-3" />
                  <span>اجرا</span>
                </button>
                <button
                  type="button"
                  onClick={() => setArtifactTab('code')}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer flex items-center gap-1 ${
                    artifactTab === 'code'
                      ? 'bg-violet-600 text-white'
                      : 'text-slate-400'
                  }`}
                >
                  <Code2 className="w-3 h-3" />
                  <span>کد</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedArtifact(null)}
                  className="p-1 text-slate-400 hover:text-white cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-auto p-3">
              {artifactTab === 'preview' && selectedArtifact.type === 'html' ? (
                <iframe
                  title={selectedArtifact.title}
                  sandbox="allow-scripts"
                  srcDoc={selectedArtifact.content}
                  className="w-full h-full rounded-xl border border-slate-800 bg-slate-950"
                />
              ) : artifactTab === 'preview' && selectedArtifact.type === 'svg' ? (
                <div
                  className="w-full h-full flex items-center justify-center bg-slate-950 rounded-xl p-3"
                  dangerouslySetInnerHTML={{ __html: selectedArtifact.content }}
                />
              ) : (
                <pre
                  dir="ltr"
                  className="text-[11px] leading-5 font-mono bg-slate-950 text-emerald-300 p-3.5 rounded-xl overflow-x-auto h-full"
                >
                  {selectedArtifact.content}
                </pre>
              )}
            </div>

            <div className="p-3 border-t border-slate-800 flex items-center justify-between text-xs">
              <button
                type="button"
                onClick={() =>
                  copyText(selectedArtifact.id, selectedArtifact.content)
                }
                className={`px-3 py-1.5 rounded-xl border font-bold flex items-center gap-1.5 cursor-pointer ${subBg}`}
              >
                <Copy className="w-3.5 h-3.5" />
                <span>
                  {copiedId === selectedArtifact.id ? 'کپی شد!' : 'کپی کد منبع'}
                </span>
              </button>
              <button
                type="button"
                onClick={() => {
                  const ext =
                    selectedArtifact.type === 'html'
                      ? 'html'
                      : selectedArtifact.type === 'svg'
                      ? 'svg'
                      : 'ts';
                  const blob = new Blob([selectedArtifact.content], {
                    type: 'text/plain;charset=utf-8',
                  });
                  const u = URL.createObjectURL(blob);
                  const a = document.createElement('a');
                  a.href = u;
                  a.download = `reza-artifact.${ext}`;
                  a.click();
                  URL.revokeObjectURL(u);
                }}
                className="px-3 py-1.5 rounded-xl bg-violet-600 hover:bg-violet-500 text-white font-bold flex items-center gap-1.5 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>دانلود فایل</span>
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Live Two-Way Voice Chat Modal (ChatGPT Advanced Voice Mode Style) */}
      {voiceModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/90 backdrop-blur-md flex items-center justify-center p-4">
          <div className="max-w-md w-full rounded-3xl border border-slate-800 bg-slate-900 p-6 text-center space-y-5 shadow-2xl">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-cyan-400">
                🎙️ مکالمه صوتی دوطرفه اختصاصی {studioState.config.ownerName}
              </span>
              <button
                type="button"
                onClick={() => {
                  stopAllSpeech();
                  recognitionRef.current?.stop();
                  setIsListening(false);
                  setVoiceModalOpen(false);
                }}
                className="p-1.5 rounded-xl bg-slate-800 text-slate-300 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Animated Voice Orb */}
            <div className="py-4 flex flex-col items-center justify-center">
              <button
                type="button"
                onClick={toggleVoiceListening}
                className={`w-32 h-32 rounded-full flex items-center justify-center transition-all cursor-pointer shadow-2xl ${
                  isListening
                    ? 'bg-gradient-to-br from-rose-500 to-orange-500 scale-110 animate-pulse shadow-rose-500/40'
                    : isSpeaking
                    ? 'bg-gradient-to-br from-emerald-500 to-cyan-500 scale-105 animate-pulse shadow-cyan-500/40'
                    : 'bg-gradient-to-br from-indigo-600 via-violet-600 to-cyan-500 hover:scale-105 shadow-indigo-500/30'
                }`}
              >
                {isListening ? (
                  <MicOff className="w-12 h-12 text-white" />
                ) : isSpeaking ? (
                  <Volume2 className="w-12 h-12 text-white" />
                ) : (
                  <Mic className="w-12 h-12 text-white" />
                )}
              </button>

              <div className="mt-4 text-sm font-black text-white">
                {isListening
                  ? 'در حال شنیدن صدای شما...'
                  : sending
                  ? 'در حال استدلال و آماده‌سازی پاسخ صوتی...'
                  : isSpeaking
                  ? 'در حال بیان پاسخ صوتی (برای قطع صدا ضربه بزنید)'
                  : 'برای شروع صحبت روی گوی هوشمند ضربه بزنید'}
              </div>

              {interimTranscript && (
                <div className="mt-2 px-3 py-1.5 rounded-xl bg-slate-800 text-xs text-cyan-300">
                  «{interimTranscript}»
                </div>
              )}
            </div>

            {/* Hardware-free Voice Turn Simulator / Quick Input */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!simulatedVoiceText.trim()) return;
                const t = simulatedVoiceText;
                setSimulatedVoiceText('');
                handleSendMessage(t, true);
              }}
              className="flex gap-2 pt-2 border-t border-slate-800"
            >
              <input
                type="text"
                value={simulatedVoiceText}
                onChange={(e) => setSimulatedVoiceText(e.target.value)}
                placeholder="یا متن فرمان صوتی را اینجا وارد و تست کنید..."
                className="flex-1 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
              />
              <button
                type="submit"
                disabled={sending || !simulatedVoiceText.trim()}
                className="px-3.5 py-2 rounded-xl bg-cyan-600 hover:bg-cyan-500 disabled:opacity-50 text-white text-xs font-bold cursor-pointer"
              >
                ارسال صوتی
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
