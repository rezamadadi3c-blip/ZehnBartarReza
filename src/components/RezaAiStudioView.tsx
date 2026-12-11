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
  Upload,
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
  Paperclip,
  CloudUpload,
  Blocks,
  FileText,
  X,
} from 'lucide-react';
import type {
  AgentProgressReport,
  AgentSystemState,
  AiArtifact,
  AiChatMessage,
  AiPersonaMode,
  AiStudioState,
  DynamicCapabilityModule,
  FullSystemBackupBundle,
  TorProxyStatus,
  UserProfile,
  WebSearchMode,
} from '../../shared/types';
import { apiRequest } from '../api/client';
import { toPersianDigits } from '../utils/format';
import {
  diagnoseVoiceCapabilities,
  speakPersianText,
  startPersianVoiceInput,
  stopAllPersianSpeech,
  type ActiveTtsEngine,
  type ActiveVoiceRecognitionHandle,
  type VoiceDiagnosticReport,
} from '../utils/persianVoiceEngine';

interface RezaAiStudioViewProps {
  darkMode: boolean;
  onUserUpdate: (user: UserProfile) => void;
  onRefreshDashboard: () => void;
  onOpenAgentConsole: () => void;
}

interface PendingAttachment {
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  base64Data?: string;
  textContent?: string;
}

interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult:
    | ((event: {
        results: ArrayLike<
          ArrayLike<{ transcript: string }> & { isFinal?: boolean }
        >;
      }) => void)
    | null;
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
  const [dynamicModules, setDynamicModules] = useState<DynamicCapabilityModule[]>([]);
  const [report, setReport] = useState<AgentProgressReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [statusToast, setStatusToast] = useState<string | null>(null);

  const [promptInput, setPromptInput] = useState('');
  const [pendingAttachment, setPendingAttachment] =
    useState<PendingAttachment | null>(null);
  const [searchQueryFilter, setSearchQueryFilter] = useState('');
  const [searchMode, setSearchMode] = useState<WebSearchMode>('surface_google');
  const [personaMode, setPersonaMode] = useState<AiPersonaMode>('hybrid_flagship');

  // Artifact Panel (Claude-style split workspace)
  const [selectedArtifact, setSelectedArtifact] = useState<AiArtifact | null>(null);
  const [artifactTab, setArtifactTab] = useState<'preview' | 'code'>('preview');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [expandedReasoningIds, setExpandedReasoningIds] = useState<
    Record<string, boolean>
  >({});

  // Drawers: Settings, Dynamic Modules, Site Comparison, Direct Paste
  const [showSettings, setShowSettings] = useState(false);
  const [showModulesPanel, setShowModulesPanel] = useState(false);
  const [showComparePanel, setShowComparePanel] = useState(false);
  const [compareUrl1, setCompareUrl1] = useState('https://fa.wikipedia.org');
  const [compareUrl2, setCompareUrl2] = useState('https://github.com');
  const [showPasteModal, setShowPasteModal] = useState(false);
  const [pasteFileName, setPasteFileName] = useState('data.csv');
  const [pasteTextContent, setPasteTextContent] = useState('');
  const [cloudWorkerOnline, setCloudWorkerOnline] = useState<boolean>(false);
  const [torProbeStatus, setTorProbeStatus] = useState<TorProxyStatus | null>(null);
  const [probingTor, setProbingTor] = useState(false);

  // Dynamic Module Form
  const [newModSlug, setNewModSlug] = useState('');
  const [newModName, setNewModName] = useState('');
  const [newModVersion, setNewModVersion] = useState('1.0.0');
  const [newModScript, setNewModScript] = useState(
    "return { summary: 'ماژول سفارشی با موفقیت اجرا شد', timestamp: new Date().toISOString() };"
  );

  // Live Two-Way & Hands-Free Voice Chat State
  const [voiceModalOpen, setVoiceModalOpen] = useState(false);
  const [handsFreeActive, setHandsFreeActive] = useState(false);
  const [isListening, setIsListening] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [speakingMsgId, setSpeakingMsgId] = useState<string | null>(null);
  const [interimTranscript, setInterimTranscript] = useState('');
  const [simulatedVoiceText, setSimulatedVoiceText] = useState('');
  const [voiceDiag, setVoiceDiag] = useState<VoiceDiagnosticReport | null>(null);
  const [lastTtsEngine, setLastTtsEngine] = useState<ActiveTtsEngine>('none');

  const voiceHandleRef = useRef<ActiveVoiceRecognitionHandle | null>(null);
  const handsFreeRef = useRef<boolean>(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const backupInputRef = useRef<HTMLInputElement | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    handsFreeRef.current = handsFreeActive;
  }, [handsFreeActive]);

  const showToast = useCallback((msg: string) => {
    setStatusToast(msg);
    setTimeout(() => {
      setStatusToast((prev) => (prev === msg ? null : prev));
    }, 4500);
  }, []);

  const loadStudio = useCallback(async () => {
    try {
      const [data, modsRes] = await Promise.all([
        apiRequest<{
          studioState: AiStudioState;
          agentState: AgentSystemState;
          report: AgentProgressReport;
        }>('/api/ai/state'),
        apiRequest<{ modules: DynamicCapabilityModule[] }>('/api/modules'),
      ]);
      setStudioState(data.studioState);
      setAgentState(data.agentState);
      setReport(data.report);
      setDynamicModules(modsRes.modules);
      setHandsFreeActive(Boolean(data.studioState.config.handsFreeMode));
      const activeConv = data.studioState.conversations.find(
        (c) => c.id === data.studioState.activeConversationId
      );
      if (activeConv) {
        setPersonaMode(activeConv.personaMode);
      }
      // Probe live Cloud Worker & Multi-Layer Persian Voice Capabilities asynchronously
      const workerBase = data.studioState.config.cloudWorkerUrl?.replace(
        /\/$/,
        ''
      );
      diagnoseVoiceCapabilities(workerBase)
        .then((diag) => {
          setVoiceDiag(diag);
          setCloudWorkerOnline(diag.cloudWorkerReachable);
        })
        .catch(() => setCloudWorkerOnline(false));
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
    stopAllPersianSpeech();
    setIsSpeaking(false);
    setSpeakingMsgId(null);
  }, []);

  const startListeningOnceRef = useRef<() => void>(() => {});

  const speakText = useCallback(
    (text: string, msgId?: string, autoResumeMic = false) => {
      const cfg = studioState?.config;
      void speakPersianText({
        text,
        lang: cfg?.voiceLang || 'fa-IR',
        rate: cfg?.voiceRate || 1.05,
        pitch: cfg?.voicePitch || 1.0,
        cloudWorkerUrl: cfg?.cloudWorkerUrl,
        onStart: (eng) => {
          setLastTtsEngine(eng);
          setIsSpeaking(true);
          if (msgId) setSpeakingMsgId(msgId);
        },
        onEnd: () => {
          setIsSpeaking(false);
          setSpeakingMsgId(null);
          if (autoResumeMic && handsFreeRef.current) {
            setTimeout(() => startListeningOnceRef.current(), 350);
          }
        },
        onError: (reason) => {
          setIsSpeaking(false);
          setSpeakingMsgId(null);
          showToast(reason);
        },
      });
    },
    [studioState?.config, showToast]
  );

  useEffect(() => {
    return () => {
      stopAllSpeech();
      voiceHandleRef.current?.stop();
    };
  }, [stopAllSpeech]);

  const activeConversation = useMemo(() => {
    if (!studioState) return null;
    return (
      studioState.conversations.find(
        (c) => c.id === studioState.activeConversationId
      ) ||
      studioState.conversations[0] ||
      null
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
      const rawText = (overridePrompt ?? promptInput).trim();
      const effectivePrompt =
        rawText ||
        (pendingAttachment
          ? `لطفاً فایل پیوست «${pendingAttachment.fileName}» را به‌طور کامل تحلیل کن.`
          : '');
      if (!effectivePrompt || sending) return;

      setSending(true);
      setErrorBanner(null);
      const attachedToSend = pendingAttachment;
      if (!overridePrompt) {
        setPromptInput('');
        setPendingAttachment(null);
      }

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
            prompt: effectivePrompt,
            voiceInput: isVoice,
            personaMode: isVoice ? 'voice_companion' : personaMode,
            searchMode,
            attachment: attachedToSend || undefined,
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
          speakText(
            res.assistantMessage.content,
            res.assistantMessage.id,
            voiceModalOpen && handsFreeRef.current
          );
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
      pendingAttachment,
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

  const toggleVoiceListening = useCallback(async () => {
    if (isListening) {
      voiceHandleRef.current?.stop();
      voiceHandleRef.current = null;
      setIsListening(false);
      setInterimTranscript('');
      return;
    }

    stopAllSpeech();
    setInterimTranscript('');
    setIsListening(true);

    const handle = await startPersianVoiceInput({
      lang: studioState?.config.voiceLang || 'fa-IR',
      cloudWorkerUrl: studioState?.config.cloudWorkerUrl,
      onInterim: (txt) => setInterimTranscript(txt),
      onFinalResult: (spoken) => {
        setIsListening(false);
        setInterimTranscript('');
        if (spoken.trim()) {
          handleSendMessage(spoken.trim(), true);
        }
      },
      onError: (msg) => {
        setIsListening(false);
        setInterimTranscript('');
        showToast(msg);
        setVoiceModalOpen(true);
      },
      onStop: () => {
        setIsListening(false);
        setInterimTranscript('');
      },
    });

    if (!handle) {
      setIsListening(false);
      setVoiceModalOpen(true);
      return;
    }
    voiceHandleRef.current = handle;
  }, [
    isListening,
    stopAllSpeech,
    studioState?.config.voiceLang,
    studioState?.config.cloudWorkerUrl,
    handleSendMessage,
    showToast,
  ]);

  const handleTestSpeakingOutLoud = useCallback(() => {
    if (isSpeaking) {
      stopAllSpeech();
      showToast('پخش صدای سخنگو متوقف شد.');
      return;
    }
    showToast('🔊 در حال پخش تست صدای سخنگوی فارسی...');
    speakText(
      `سلام ${
        studioState?.config.ownerName || 'آقا رضا'
      }! سیستم سخنگو و مکالمه صوتی دوطرفه ذهن برتر کاملاً فعال است و هم‌اکنون با صدای فارسی با شما صحبت می‌کنم.`,
      'voice-test-sample',
      false
    );
  }, [isSpeaking, stopAllSpeech, showToast, speakText, studioState?.config.ownerName]);

  const handleQuickToggleAutoSpeak = useCallback(async () => {
    if (!studioState) return;
    const nextAuto = !studioState.config.autoSpeakResponses;
    try {
      const res = await apiRequest<{
        studioState: AiStudioState;
        agentState: AgentSystemState;
      }>('/api/ai/config', {
        method: 'PUT',
        body: JSON.stringify({
          ...studioState.config,
          autoSpeakResponses: nextAuto,
        }),
      });
      setStudioState(res.studioState);
      setAgentState(res.agentState);
      showToast(
        nextAuto
          ? '🔊 خوانش خودکار پاسخ‌ها روشن شد؛ از این پس دستیار همه پاسخ‌ها را با صدای بلند می‌خواند.'
          : '🔇 خوانش خودکار پاسخ‌ها خاموش شد.'
      );
    } catch {
      // ignore
    }
  }, [studioState, showToast]);

  useEffect(() => {
    startListeningOnceRef.current = () => {
      if (!isListening) toggleVoiceListening();
    };
  }, [isListening, toggleVoiceListening]);

  const handleFileChosen = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const isTextLike =
      file.type.startsWith('text/') ||
      /\.(txt|md|csv|json|ts|tsx|js|jsx|py|html|xml|yaml|yml)$/i.test(file.name);

    const reader = new FileReader();
    if (isTextLike) {
      reader.onload = () => {
        setPendingAttachment({
          fileName: file.name,
          mimeType: file.type || 'text/plain',
          sizeBytes: file.size,
          textContent: String(reader.result || ''),
        });
      };
      reader.readAsText(file);
    } else {
      reader.onload = () => {
        setPendingAttachment({
          fileName: file.name,
          mimeType: file.type || 'application/octet-stream',
          sizeBytes: file.size,
          base64Data: String(reader.result || ''),
        });
      };
      reader.readAsDataURL(file);
    }
    e.target.value = '';
  };

  const handleExportFullBackup = async () => {
    const res = await apiRequest<{ bundle: FullSystemBackupBundle }>(
      '/api/backup/export'
    );
    const json = JSON.stringify(res.bundle, null, 2);
    const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `ZehnBartarReza-Backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('نسخه پشتیبان کامل (حافظه، گفتگوها، ماژول‌ها و پورتفولیو) دانلود شد.');
  };

  const handleImportFullBackup = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const bundle = JSON.parse(String(reader.result || '{}'));
        const res = await apiRequest<{
          studioState: AiStudioState;
          agentState: AgentSystemState;
          report: AgentProgressReport;
        }>('/api/backup/import', {
          method: 'POST',
          body: JSON.stringify({ bundle }),
        });
        setStudioState(res.studioState);
        setAgentState(res.agentState);
        setReport(res.report);
        showToast('نسخه پشتیبان با موفقیت بازیابی شد.');
      } catch (err) {
        setErrorBanner(
          err instanceof Error ? err.message : 'فایل پشتیبان نامعتبر است'
        );
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleGoogleDriveCloudBackup = async () => {
    try {
      const res = await apiRequest<{
        status: string;
        approvalId?: number;
        message?: string;
        bundle?: FullSystemBackupBundle;
        agentState?: AgentSystemState;
        report?: AgentProgressReport;
      }>('/api/backup/google-drive', { method: 'POST', body: '{}' });

      if (res.agentState) setAgentState(res.agentState);
      if (res.report) setReport(res.report);

      if (res.status === 'awaiting_owner_approval') {
        showToast(
          `درخواست مجوز پشتیبان‌گیری ابری (#${toPersianDigits(
            res.approvalId || 0
          )}) ثبت شد؛ از بخش مجوزهای مالک تأیید کنید.`
        );
        return;
      }

      if (res.bundle && typeof navigator !== 'undefined' && 'share' in navigator) {
        try {
          const file = new File(
            [JSON.stringify(res.bundle, null, 2)],
            `ZehnBartarReza-Backup-${new Date().toISOString().slice(0, 10)}.json`,
            { type: 'application/json' }
          );
          await navigator.share({
            title: 'پشتیبان ابری ذهن برتر رضا (Google Drive)',
            files: [file],
          });
          return;
        } catch {
          // fallback to download if user cancels native share sheet
        }
      }
      showToast(res.message || 'پشتیبان Google Drive با موفقیت انجام شد.');
    } catch (err) {
      setErrorBanner(
        err instanceof Error ? err.message : 'خطا در پشتیبان‌گیری ابری'
      );
    }
  };

  const handleInstallDynamicModule = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiRequest<{
        status: string;
        approvalId: number;
        agentState: AgentSystemState;
        report: AgentProgressReport;
      }>('/api/modules/install', {
        method: 'POST',
        body: JSON.stringify({
          slug: newModSlug.trim(),
          name: newModName.trim(),
          version: newModVersion.trim() || '1.0.0',
          category: 'custom',
          description: 'ماژول پویا ثبت‌شده در زمان اجرا بدون نیاز به نصب مجدد APK',
          actionScript: newModScript,
        }),
      });
      setAgentState(res.agentState);
      setReport(res.report);
      setNewModSlug('');
      setNewModName('');
      showToast(
        `درخواست نصب گرم ماژول (#${toPersianDigits(
          res.approvalId
        )}) ثبت شد — پس از تأیید مالک بلافاصله فعال می‌شود.`
      );
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'خطا در ثبت ماژول');
    }
  };

  const handleRunDynamicModule = async (modId: string) => {
    try {
      const res = await apiRequest<{
        modules: DynamicCapabilityModule[];
        result: Record<string, unknown>;
      }>(`/api/modules/${encodeURIComponent(modId)}/run`, {
        method: 'POST',
        body: JSON.stringify({ input: { principal: 1000, months: 12, totalMinutes: 120 } }),
      });
      setDynamicModules(res.modules);
      showToast(
        `خروجی ماژول: ${String(
          res.result?.summary || JSON.stringify(res.result)
        )}`
      );
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'خطا در اجرای ماژول');
    }
  };

  const handleNewConversation = async () => {
    try {
      const res = await apiRequest<{ studioState: AiStudioState }>(
        '/api/ai/conversations',
        {
          method: 'POST',
          body: JSON.stringify({ title: 'گفتگوی هوشمند جدید', personaMode }),
        }
      );
      setStudioState(res.studioState);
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
    voiceHandleRef.current?.stop();
    setIsListening(false);

    if (agentState.emergencyStop.active) {
      const res = await apiRequest<{
        state: AgentSystemState;
        report: AgentProgressReport;
      }>('/api/agent/resume', {
        method: 'POST',
        body: JSON.stringify({
          note: 'بازگشایی کلید توقف اضطراری توسط مالک',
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
          reason: 'توقف اضطراری فوری توسط رضا مددی',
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
      const modsRes = await apiRequest<{ modules: DynamicCapabilityModule[] }>(
        '/api/modules'
      );
      setDynamicModules(modsRes.modules);
      onRefreshDashboard();
      showToast(
        decision === 'approved'
          ? 'مجوز مالک تأیید و اجرا شد!'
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
        )} خطای تزریق‌شده به‌صورت خودکار تشخیص و اصلاح شد.`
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
        body: JSON.stringify({
          ...studioState.config,
          handsFreeMode: handsFreeActive,
        }),
      });
      setStudioState(res.studioState);
      setAgentState(res.agentState);
      setShowSettings(false);
      showToast('تنظیمات اختصاصی بدون ذخیره هیچ کلید محرمانه‌ای در کلاینت ثبت شد.');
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

  const copyText = (id: string, text: string) => {
    navigator.clipboard?.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1800);
  };

  if (loading || !studioState || !agentState) {
    return (
      <div className="p-8 text-center text-slate-400">
        در حال راه‌اندازی دستیار هوشمند شخصی رضا مددی...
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
  const pendingApprovals = agentState.approvals.filter(
    (a) => a.status === 'pending'
  );

  return (
    <div className="space-y-4">
      {/* Hidden File Inputs */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*,.pdf,.csv,.json,.txt,.md,.ts,.js,.py,.html,.mp3,.wav,.m4a"
        onChange={handleFileChosen}
        className="hidden"
      />
      <input
        ref={backupInputRef}
        type="file"
        accept=".json,application/json"
        onChange={handleImportFullBackup}
        className="hidden"
      />

      {/* Flagship Header & Cloud / Backup / Modules Action Strip */}
      <div className={`rounded-2xl border p-4 md:p-5 ${cardBg} flex flex-col gap-4`}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-indigo-600 via-violet-600 to-cyan-500 flex items-center justify-center shadow-lg">
              <Sparkles className="w-6 h-6 text-white" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="font-black text-base md:text-lg">
                  دستیار هوشمند شخصی {studioState.config.ownerName}
                </h2>
                <span
                  className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${
                    cloudWorkerOnline
                      ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30'
                      : 'bg-indigo-500/15 text-indigo-400 border-indigo-500/30'
                  }`}
                >
                  {cloudWorkerOnline
                    ? '🟢 متصل به هوش ابری Cloudflare'
                    : '⚡ موتور ترکیبی + Cloud AI'}
                </span>
              </div>
              <p className="text-xs text-slate-400 mt-0.5">
                بدون سقف مصنوعی پیام و حافظه ({toPersianDigits(agentState.memories.length)} رکورد پایدار) • صفر کلید محرمانه در کد کلاینت/APK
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
              <span>مکالمه صوتی (Hands-Free)</span>
            </button>

            <button
              type="button"
              onClick={handleTestSpeakingOutLoud}
              disabled={emergencyActive}
              className={`px-3 py-2 rounded-xl border text-xs font-bold flex items-center gap-1.5 cursor-pointer ${
                isSpeaking
                  ? 'bg-emerald-600 text-white border-emerald-500 animate-pulse'
                  : subBg
              }`}
              title="امتحان فوری قابلیت صحبت کردن فارسی دستیار با صدای بلند"
            >
              {isSpeaking ? (
                <VolumeX className="w-3.5 h-3.5 text-white" />
              ) : (
                <Volume2 className="w-3.5 h-3.5 text-emerald-400" />
              )}
              <span>{isSpeaking ? 'توقف صحبت' : 'تست صحبت کردن'}</span>
            </button>

            <button
              type="button"
              onClick={handleQuickToggleAutoSpeak}
              disabled={emergencyActive}
              className={`px-3 py-2 rounded-xl border text-xs font-bold flex items-center gap-1.5 cursor-pointer ${
                studioState.config.autoSpeakResponses
                  ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40'
                  : subBg
              }`}
              title="خواندن خودکار تمام پاسخ‌های دستیار با صدای بلند"
            >
              <Volume2 className="w-3.5 h-3.5" />
              <span>
                خوانش خودکار: {studioState.config.autoSpeakResponses ? 'روشن' : 'خاموش'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setShowComparePanel((v) => !v)}
              disabled={emergencyActive}
              className={`px-3 py-2 rounded-xl border text-xs font-bold flex items-center gap-1.5 cursor-pointer ${subBg}`}
              title="بررسی و مقایسه همزمان وب‌سایت‌ها"
            >
              <Globe className="w-3.5 h-3.5 text-blue-400" />
              <span>مقایسه سایت‌ها</span>
            </button>

            <button
              type="button"
              onClick={() => setShowModulesPanel((v) => !v)}
              className={`px-3 py-2 rounded-xl border text-xs font-bold flex items-center gap-1.5 cursor-pointer ${subBg}`}
              title="مدیریت و به‌روزرسانی ماژول‌ها بدون نصب مجدد برنامه"
            >
              <Blocks className="w-3.5 h-3.5 text-violet-400" />
              <span>ماژول‌های پویا ({toPersianDigits(dynamicModules.length)})</span>
            </button>

            <button
              type="button"
              onClick={handleGoogleDriveCloudBackup}
              disabled={emergencyActive}
              className={`px-3 py-2 rounded-xl border text-xs font-bold flex items-center gap-1.5 cursor-pointer ${subBg}`}
              title="پشتیبان‌گیری ابری و اتصال به Google Drive"
            >
              <CloudUpload className="w-3.5 h-3.5 text-emerald-400" />
              <span>Google Drive</span>
            </button>

            <button
              type="button"
              onClick={handleRunSelfHealingTest}
              disabled={emergencyActive}
              className={`px-3 py-2 rounded-xl border text-xs font-bold flex items-center gap-1.5 cursor-pointer ${subBg}`}
            >
              <Wrench className="w-3.5 h-3.5 text-cyan-400" />
              <span>خودترمیمی</span>
            </button>

            <button
              type="button"
              onClick={() => setShowSettings((s) => !s)}
              className={`px-3 py-2 rounded-xl border text-xs font-bold flex items-center gap-1.5 cursor-pointer ${subBg}`}
            >
              <Settings className="w-3.5 h-3.5" />
              <span>تنظیمات</span>
            </button>

            <button
              type="button"
              onClick={handleToggleEmergencyStop}
              className={`px-3.5 py-2 rounded-xl text-xs font-black flex items-center gap-1.5 cursor-pointer ${
                emergencyActive
                  ? 'bg-emerald-600 hover:bg-emerald-500 text-white'
                  : 'bg-rose-600 hover:bg-rose-500 text-white'
              }`}
            >
              <OctagonAlert className="w-4 h-4" />
              <span>
                {emergencyActive ? 'لغو توقف اضطراری' : 'توقف اضطراری'}
              </span>
            </button>
          </div>
        </div>

        {/* Pending Owner Approvals Quick Banner */}
        {pendingApprovals.length > 0 && (
          <div className="p-3 rounded-xl border border-amber-500/40 bg-amber-500/10 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="text-amber-200 font-bold">
              🛡️ {toPersianDigits(pendingApprovals.length)} درخواست حساس (مالی / صرافی تبدیل / ماژول پویا / شبکه Tor / Google Drive) منتظر تأیید مالک است: «{pendingApprovals[0].title}»
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  handleDecideInlineApproval(pendingApprovals[0].id, 'approved')
                }
                className="px-3 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold cursor-pointer"
              >
                ✓ تأیید مالک
              </button>
              <button
                type="button"
                onClick={() =>
                  handleDecideInlineApproval(pendingApprovals[0].id, 'rejected')
                }
                className="px-3 py-1 rounded-lg bg-rose-600 hover:bg-rose-500 text-white font-bold cursor-pointer"
              >
                ✕ رد
              </button>
              <button
                type="button"
                onClick={onOpenAgentConsole}
                className="px-2.5 py-1 rounded-lg bg-slate-800 text-slate-200 cursor-pointer"
              >
                همه مجوزها
              </button>
            </div>
          </div>
        )}
      </div>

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

      {/* Multi-Site Inspector & Comparison Panel */}
      {showComparePanel && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const u1 = compareUrl1.trim();
            const u2 = compareUrl2.trim();
            if (!u1 || !u2) return;
            setShowComparePanel(false);
            handleSendMessage(
              `لطفاً این دو وب‌سایت را به‌طور دقیق بررسی و مقایسه کن: ${u1} و ${u2}`,
              false
            );
          }}
          className={`rounded-2xl border p-4 space-y-3 text-xs ${cardBg}`}
        >
          <div className="flex items-center justify-between">
            <h3 className="font-black flex items-center gap-2">
              <Globe className="w-4 h-4 text-blue-400" />
              <span>بررسی و مقایسه همزمان وب‌سایت‌ها (ساختار، سرعت، امنیت و محتوا)</span>
            </h3>
            <button
              type="button"
              onClick={() => setShowComparePanel(false)}
              className="text-slate-400 hover:text-white cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
            <input
              type="url"
              required
              dir="ltr"
              value={compareUrl1}
              onChange={(e) => setCompareUrl1(e.target.value)}
              placeholder="https://site-one.com"
              className={`rounded-xl border px-3 py-2 text-left ${subBg}`}
            />
            <input
              type="url"
              required
              dir="ltr"
              value={compareUrl2}
              onChange={(e) => setCompareUrl2(e.target.value)}
              placeholder="https://site-two.com"
              className={`rounded-xl border px-3 py-2 text-left ${subBg}`}
            />
            <button
              type="submit"
              className="rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-bold px-4 py-2 cursor-pointer"
            >
              شروع بررسی و مقایسه سایت‌ها
            </button>
          </div>
        </form>
      )}

      {/* Hot-Swappable Dynamic Module Registry Panel */}
      {showModulesPanel && (
        <div className={`rounded-2xl border p-5 space-y-4 ${cardBg}`}>
          <div className="flex items-center justify-between border-b border-slate-800 pb-3">
            <h3 className="font-black text-sm flex items-center gap-2">
              <Blocks className="w-4 h-4 text-violet-400" />
              <span>مرکز مدیریت ماژول‌های پویا (افزودن و ارتقا بدون نصب مجدد APK)</span>
            </h3>
            <button
              type="button"
              onClick={() => setShowModulesPanel(false)}
              className="text-slate-400 hover:text-white cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
            {dynamicModules.map((mod) => (
              <div key={mod.id} className={`p-3.5 rounded-xl border space-y-2 ${subBg}`}>
                <div className="flex items-center justify-between">
                  <span className="font-black text-violet-300">
                    {mod.name} (v{mod.version})
                  </span>
                  <button
                    type="button"
                    onClick={() => handleRunDynamicModule(mod.id)}
                    className="px-3 py-1 rounded-lg bg-violet-600 hover:bg-violet-500 text-white font-bold cursor-pointer"
                  >
                    اجرای ماژول
                  </button>
                </div>
                <p className="text-slate-400 text-[11px]">{mod.description}</p>
                {mod.lastOutput && (
                  <div className="text-[11px] text-emerald-300 bg-slate-900 p-2 rounded-lg truncate">
                    خروجی اخیر: {mod.lastOutput}
                  </div>
                )}
              </div>
            ))}
          </div>

          <form
            onSubmit={handleInstallDynamicModule}
            className="grid grid-cols-1 md:grid-cols-4 gap-2.5 pt-2 border-t border-slate-800 text-xs"
          >
            <input
              type="text"
              required
              dir="ltr"
              placeholder="slug (e.g. gold-calc)"
              value={newModSlug}
              onChange={(e) => setNewModSlug(e.target.value)}
              className={`rounded-xl border px-3 py-2 ${subBg}`}
            />
            <input
              type="text"
              required
              placeholder="نام فارسی ماژول جدید یا به‌روزرسانی"
              value={newModName}
              onChange={(e) => setNewModName(e.target.value)}
              className={`rounded-xl border px-3 py-2 ${subBg}`}
            />
            <input
              type="text"
              dir="ltr"
              placeholder="نسخه (1.0.0)"
              value={newModVersion}
              onChange={(e) => setNewModVersion(e.target.value)}
              className={`rounded-xl border px-3 py-2 ${subBg}`}
            />
            <button
              type="submit"
              className="rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-bold px-4 py-2 cursor-pointer"
            >
              ثبت/ارتقای گرم (نیازمند تأیید مالک)
            </button>
            <textarea
              rows={2}
              dir="ltr"
              value={newModScript}
              onChange={(e) => setNewModScript(e.target.value)}
              className={`md:col-span-4 rounded-xl border px-3 py-2 font-mono text-[11px] ${subBg}`}
            />
          </form>
        </div>
      )}

      {/* Personalization, Cloud Worker URL & Tor Proxy Settings (ZERO SECRETS IN CLIENT) */}
      {showSettings && (
        <form
          onSubmit={handleSaveConfig}
          className={`rounded-2xl border p-5 space-y-4 ${cardBg}`}
        >
          <div className="flex items-center justify-between border-b border-slate-800 pb-3">
            <h3 className="font-black text-sm flex items-center gap-2">
              <Settings className="w-4 h-4 text-indigo-400" />
              <span>تنظیمات دستیار، آدرس Worker ابری و پروکسی Tor (امنیت کامل — بدون ذخیره کلید در کلاینت)</span>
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
                نام مالک پروژه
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
                آدرس سرویس ابری Worker موجود (همگام بین وب و اندروید)
              </label>
              <input
                type="url"
                dir="ltr"
                value={studioState.config.cloudWorkerUrl}
                onChange={(e) =>
                  setStudioState({
                    ...studioState,
                    config: {
                      ...studioState.config,
                      cloudWorkerUrl: e.target.value,
                    },
                  })
                }
                className={`w-full rounded-xl border px-3 py-2 text-left ${subBg}`}
              />
            </div>

            <div className="md:col-span-2">
              <label className="block text-slate-400 mb-1 font-bold">
                دستورالعمل دائمی شخصی (Custom Instructions)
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
                پروکسی محلی SOCKS5 شبکه Tor (۹۰۵۰ / ۹۱۵۰)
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
                  className="px-3 py-2 rounded-xl bg-violet-600 hover:bg-violet-500 text-white font-bold cursor-pointer"
                >
                  {probingTor ? '...' : 'تست پورت'}
                </button>
              </div>
              {torProbeStatus && (
                <div className="mt-1.5 text-[11px] text-amber-300">
                  {torProbeStatus.statusMessage}
                </div>
              )}
            </div>

            <div>
              <label className="block text-slate-400 mb-1 font-bold">
                تنظیمات مکالمه صوتی و بدون دخالت دست
              </label>
              <div className="flex flex-wrap items-center gap-3 pt-1">
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={handsFreeActive}
                    onChange={(e) => setHandsFreeActive(e.target.checked)}
                  />
                  <span>حلقه مکالمه بدون دخالت دست (Hands-Free)</span>
                </label>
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
                  <span>خوانش خودکار پاسخ‌ها</span>
                </label>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-800">
            <div className="flex items-center gap-2 text-xs">
              <button
                type="button"
                onClick={handleExportFullBackup}
                className={`px-3 py-2 rounded-xl border font-bold flex items-center gap-1.5 cursor-pointer ${subBg}`}
              >
                <Download className="w-3.5 h-3.5" />
                <span>دانلود فایل پشتیبان کامل (JSON)</span>
              </button>
              <button
                type="button"
                onClick={() => backupInputRef.current?.click()}
                className={`px-3 py-2 rounded-xl border font-bold flex items-center gap-1.5 cursor-pointer ${subBg}`}
              >
                <Upload className="w-3.5 h-3.5" />
                <span>بازیابی از فایل پشتیبان</span>
              </button>
            </div>

            <button
              type="submit"
              className="px-5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold cursor-pointer"
            >
              ذخیره تنظیمات
            </button>
          </div>
        </form>
      )}

      {/* Main 3-Column Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* Conversations Sidebar */}
        <div className={`lg:col-span-3 rounded-2xl border p-3.5 space-y-3 ${cardBg}`}>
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
              onClick={handleExportFullBackup}
              className={`p-2.5 rounded-xl border text-xs cursor-pointer ${subBg}`}
              title="پشتیبان کامل سامانه"
            >
              <Download className="w-4 h-4" />
            </button>
          </div>

          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute right-3 top-2.5" />
            <input
              type="text"
              placeholder="جستجو در تمام گفتگوها..."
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
                      {toPersianDigits(conv.messages.length)} پیام (بدون سقف مصنوعی)
                    </div>
                  </div>
                  <div className="flex items-center gap-1 opacity-75 group-hover:opacity-100">
                    <button
                      type="button"
                      onClick={(e) => handlePinConversation(conv.id, e)}
                      className={`p-1 rounded hover:bg-slate-800 ${
                        conv.pinned ? 'text-amber-400' : 'text-slate-400'
                      }`}
                    >
                      <Pin className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      onClick={(e) => handleDeleteConversation(conv.id, e)}
                      className="p-1 rounded hover:bg-rose-500/20 text-rose-400"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              );
            })}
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
                  ✨ حالت پرچمدار ابری (ChatGPT + Claude)
                </option>
                <option value="claude_architect">
                  🧩 معمار کد و آرتیفکت زنده
                </option>
                <option value="chatgpt_reasoner">
                  🧠 استدلال عمیق و مقایسه وب
                </option>
                <option value="voice_companion">
                  🎙️ همدم مکالمه صوتی بدون دست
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
                  <span>جستجوی وب + Google</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSearchMode('hybrid_tor_onion')}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold flex items-center gap-1 cursor-pointer ${
                    searchMode === 'hybrid_tor_onion'
                      ? 'bg-violet-600 text-white'
                      : 'text-slate-400'
                  }`}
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
                                🎙️ صوتی
                              </span>
                            )}
                            {msg.attachmentSummary && (
                              <span className="px-1.5 py-0.5 rounded bg-white/20 text-[10px]">
                                📎 {msg.attachmentSummary.fileName}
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

                    {/* Reasoning Steps */}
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
                                زنجیره استدلال ({toPersianDigits(msg.reasoningSteps.length)} مرحله)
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
                                    <span className="text-slate-400">{st.detail}</span>
                                  </div>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      )}

                    <div className="whitespace-pre-wrap">{msg.content}</div>

                    {/* Site Comparison Structured Table */}
                    {!isUser &&
                      msg.siteComparison &&
                      msg.siteComparison.sites.length > 0 && (
                        <div className="mt-3 overflow-x-auto rounded-xl border border-slate-800">
                          <table className="w-full text-[11px] text-right">
                            <thead className="bg-slate-900 text-slate-300">
                              <tr>
                                <th className="p-2">سایت</th>
                                <th className="p-2">وضعیت</th>
                                <th className="p-2">تأخیر</th>
                                <th className="p-2">واژگان / سرفصل</th>
                              </tr>
                            </thead>
                            <tbody>
                              {msg.siteComparison.sites.map((s, idx) => (
                                <tr
                                  key={idx}
                                  className="border-t border-slate-800/80"
                                >
                                  <td className="p-2 font-bold text-indigo-300">
                                    {s.title}
                                  </td>
                                  <td className="p-2">
                                    {s.reachable ? `✓ ${s.statusCode}` : 'محدود'}
                                  </td>
                                  <td className="p-2">{s.latencyMs}ms</td>
                                  <td className="p-2">
                                    {s.wordCount} واژه / {s.headingsCount} تیتر
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}

                    {/* Inline Owner Approval Gate */}
                    {relatedApproval && (
                      <div className="mt-3 p-3.5 rounded-xl border-2 border-amber-500/50 bg-amber-950/30 space-y-2">
                        <div className="text-xs font-black text-amber-300 flex items-center gap-1.5">
                          <ShieldAlert className="w-4 h-4" />
                          <span>{relatedApproval.title}</span>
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
                              <span>تأیید مالک</span>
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

                    {/* Artifacts */}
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
                            className="px-3.5 py-2 rounded-xl bg-violet-600/25 border border-violet-500/40 text-violet-200 text-xs font-bold flex items-center gap-2 cursor-pointer"
                          >
                            <Code2 className="w-4 h-4 text-violet-300" />
                            <span>آرتیفکت زنده: {art.title}</span>
                          </button>
                        ))}
                      </div>
                    )}

                    {/* Citations & Google Links */}
                    {(msg.googleLinks ||
                      (msg.citations && msg.citations.length > 0)) && (
                      <div className="mt-3 pt-3 border-t border-slate-800/80 space-y-2">
                        {msg.googleLinks && (
                          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                            <a
                              href={msg.googleLinks.web}
                              target="_blank"
                              rel="noreferrer"
                              className="px-2.5 py-1 rounded-lg bg-blue-500/15 text-blue-300 border border-blue-500/30 flex items-center gap-1"
                            >
                              <ExternalLink className="w-3 h-3" />
                              <span>Google Web</span>
                            </a>
                            <a
                              href={msg.googleLinks.intentUri}
                              className="px-2.5 py-1 rounded-lg bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 flex items-center gap-1"
                            >
                              <Play className="w-3 h-3" />
                              <span>اپلیکیشن Google</span>
                            </a>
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

          {/* Pending Attachment Preview Bar */}
          {pendingAttachment && (
            <div className="px-3.5 py-2 border-t border-slate-800 bg-indigo-950/30 flex items-center justify-between text-xs">
              <span className="text-indigo-200 font-bold truncate">
                📎 فایل آماده تحلیل: {pendingAttachment.fileName} (
                {Math.max(1, Math.round(pendingAttachment.sizeBytes / 1024))} KB)
              </span>
              <button
                type="button"
                onClick={() => setPendingAttachment(null)}
                className="text-rose-400 font-bold cursor-pointer"
              >
                حذف پیوست
              </button>
            </div>
          )}

          {/* Composer Input + Attachment + Mic */}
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
              onClick={() => fileInputRef.current?.click()}
              className={`p-3 rounded-xl border text-indigo-400 hover:border-indigo-500/50 shrink-0 cursor-pointer ${subBg}`}
              title="انتخاب فایل تصویر، PDF، CSV، JSON یا کد"
            >
              <Paperclip className="w-5 h-5" />
            </button>

            <button
              type="button"
              disabled={emergencyActive}
              onClick={() => setShowPasteModal(true)}
              className={`p-3 rounded-xl border text-violet-400 hover:border-violet-500/50 shrink-0 cursor-pointer ${subBg}`}
              title="چسباندن مستقیم متن، جدول CSV، JSON یا کد برای تحلیل"
            >
              <FileText className="w-5 h-5" />
            </button>

            <button
              type="button"
              disabled={emergencyActive}
              onClick={toggleVoiceListening}
              className={`p-3 rounded-xl font-bold shrink-0 cursor-pointer ${
                isListening
                  ? 'bg-rose-600 text-white animate-pulse'
                  : `${subBg} border text-cyan-400 hover:border-cyan-500/50`
              }`}
              title="ضبط فرمان صوتی"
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
              placeholder="پیام بنویسید، تصویر یا سند پیوست کنید، ۲ لینک برای مقایسه سایت‌ها بدهید یا با صدا صحبت کنید..."
              className={`flex-1 rounded-xl border px-3.5 py-2.5 text-xs md:text-sm resize-none ${subBg}`}
            />

            <button
              type="submit"
              disabled={
                emergencyActive ||
                sending ||
                (!promptInput.trim() && !pendingAttachment)
              }
              className="px-4 py-3 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-xs font-bold flex items-center gap-1.5 shrink-0 cursor-pointer"
            >
              <Send className="w-4 h-4" />
              <span>{sending ? '...' : 'ارسال'}</span>
            </button>
          </form>
        </div>

        {/* Claude-Style Live Artifacts Panel */}
        {selectedArtifact && (
          <div
            className={`lg:col-span-4 rounded-2xl border flex flex-col h-[680px] ${cardBg}`}
          >
            <div className="p-3 border-b border-slate-800 flex items-center justify-between gap-2">
              <div className="text-xs font-black text-violet-300 truncate">
                {selectedArtifact.title}
              </div>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setArtifactTab('preview')}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer ${
                    artifactTab === 'preview'
                      ? 'bg-violet-600 text-white'
                      : 'text-slate-400'
                  }`}
                >
                  <Eye className="w-3 h-3 inline ml-1" />
                  اجرا
                </button>
                <button
                  type="button"
                  onClick={() => setArtifactTab('code')}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer ${
                    artifactTab === 'code'
                      ? 'bg-violet-600 text-white'
                      : 'text-slate-400'
                  }`}
                >
                  <Code2 className="w-3 h-3 inline ml-1" />
                  کد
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
          </div>
        )}
      </div>

      {/* Direct Paste Document / CSV / JSON / Code Modal */}
      {showPasteModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/85 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!pasteTextContent.trim()) return;
              const fname = pasteFileName.trim() || 'document.txt';
              const lower = fname.toLowerCase();
              const mime = lower.endsWith('.csv')
                ? 'text/csv'
                : lower.endsWith('.json')
                ? 'application/json'
                : 'text/plain';
              setPendingAttachment({
                fileName: fname,
                mimeType: mime,
                sizeBytes: new Blob([pasteTextContent]).size,
                textContent: pasteTextContent,
              });
              setPasteTextContent('');
              setShowPasteModal(false);
            }}
            className="max-w-lg w-full rounded-3xl border border-slate-800 bg-slate-900 p-6 space-y-4 shadow-2xl text-xs"
          >
            <div className="flex items-center justify-between">
              <span className="font-black text-sm text-violet-300 flex items-center gap-2">
                <FileText className="w-4 h-4" />
                <span>افزودن مستقیم متن، جدول CSV، JSON یا کد</span>
              </span>
              <button
                type="button"
                onClick={() => setShowPasteModal(false)}
                className="p-1.5 rounded-xl bg-slate-800 text-slate-300 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div>
              <label className="block text-slate-400 mb-1">
                نام و پسوند سند (مثلاً report.csv یا config.json یا notes.txt)
              </label>
              <input
                type="text"
                dir="ltr"
                value={pasteFileName}
                onChange={(e) => setPasteFileName(e.target.value)}
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-left text-white"
              />
            </div>

            <div>
              <label className="block text-slate-400 mb-1">
                محتوای متن / جدول / کد
              </label>
              <textarea
                rows={6}
                required
                value={pasteTextContent}
                onChange={(e) => setPasteTextContent(e.target.value)}
                placeholder="محتوای فایل، جدول CSV، کد برنامه‌نویسی یا متن سند را اینجا بچسبانید..."
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-white"
              />
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowPasteModal(false)}
                className="px-4 py-2 rounded-xl bg-slate-800 text-slate-300 font-bold cursor-pointer"
              >
                انصراف
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-xl bg-violet-600 hover:bg-violet-500 text-white font-bold cursor-pointer"
              >
                پیوست برای تحلیل
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Hands-Free Live Voice Modal */}
      {voiceModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/90 backdrop-blur-md flex items-center justify-center p-4">
          <div className="max-w-md w-full rounded-3xl border border-slate-800 bg-slate-900 p-6 text-center space-y-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-cyan-400">
                🎙️ مکالمه صوتی دوطرفه و بدون دخالت دست (Hands-Free)
              </span>
              <button
                type="button"
                onClick={() => {
                  stopAllSpeech();
                  voiceHandleRef.current?.stop();
                  setIsListening(false);
                  setVoiceModalOpen(false);
                }}
                className="p-1.5 rounded-xl bg-slate-800 text-slate-300 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {voiceDiag && (
              <div className="rounded-2xl border border-slate-800 bg-slate-950/80 p-3 text-right text-[11px] space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-slate-400">موتور سخنگوی فارسی (TTS):</span>
                  <span className="font-bold text-emerald-400">
                    {voiceDiag.activeTtsEngineLabel}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-400">دریافت صدای میکروفون (STT):</span>
                  <span className="font-bold text-cyan-300">
                    {voiceDiag.activeSttEngineLabel}
                  </span>
                </div>
                {lastTtsEngine !== 'none' && (
                  <div className="text-[10px] text-indigo-300">
                    آخرین موتور پخش موفق:{' '}
                    {lastTtsEngine === 'cloud_worker_tts' ||
                    lastTtsEngine === 'direct_neural_mp3'
                      ? 'صدای عصبی طبیعی فارسی'
                      : lastTtsEngine === 'android_native_tts'
                      ? 'موتور بومی اندروید (TextToSpeech)'
                      : 'سنتز گفتار مرورگر'}
                  </div>
                )}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-center gap-2">
              <label className="inline-flex items-center gap-2 text-xs text-emerald-300 cursor-pointer bg-emerald-500/10 px-3 py-1.5 rounded-xl border border-emerald-500/30">
                <input
                  type="checkbox"
                  checked={handsFreeActive}
                  onChange={(e) => setHandsFreeActive(e.target.checked)}
                />
                <span>ادامه خودکار گوش‌دادن پس از پایان پاسخ</span>
              </label>

              <button
                type="button"
                onClick={handleTestSpeakingOutLoud}
                className="px-3 py-1.5 rounded-xl bg-indigo-600/30 hover:bg-indigo-600/50 border border-indigo-500/40 text-indigo-200 text-xs font-bold cursor-pointer"
              >
                {isSpeaking ? '⏹ توقف تست صدا' : '🔊 تست صدای سخنگو'}
              </button>
            </div>

            <div className="py-2 flex flex-col items-center justify-center">
              <button
                type="button"
                onClick={isSpeaking ? stopAllSpeech : toggleVoiceListening}
                className={`w-32 h-32 rounded-full flex items-center justify-center transition-all cursor-pointer shadow-2xl ${
                  isListening
                    ? 'bg-gradient-to-br from-rose-500 to-orange-500 scale-110 animate-pulse'
                    : isSpeaking
                    ? 'bg-gradient-to-br from-emerald-500 to-cyan-500 scale-105 animate-pulse'
                    : 'bg-gradient-to-br from-indigo-600 via-violet-600 to-cyan-500 hover:scale-105'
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
                  ? interimTranscript || 'در حال شنیدن صدای شما...'
                  : sending
                  ? 'در حال پردازش ابری...'
                  : isSpeaking
                  ? '🔊 دستیار در حال صحبت کردن است... (برای توقف لمس کنید)'
                  : 'برای شروع مکالمه روی میکروفون ضربه بزنید'}
              </div>
            </div>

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
                placeholder="ارسال سریع متن به حلقه صوتی..."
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
