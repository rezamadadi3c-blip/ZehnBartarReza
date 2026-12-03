import React, { useEffect, useState } from 'react';
import {
  Bot,
  ShieldAlert,
  Wrench,
  CheckCircle2,
  XCircle,
  Clock,
  Lock,
  Sparkles,
  Code2,
  Play,
  Send,
  ShieldCheck,
  Wallet,
  KeyRound,
  Terminal,
  Check,
  X,
  OctagonAlert,
  RotateCcw,
  Database,
  BrainCircuit,
  Pin,
  Trash2,
  Plus,
  Activity,
  Zap,
  RefreshCw,
  Bug,
} from 'lucide-react';
import type {
  AgentMemoryCategory,
  AgentProgressReport,
  AgentSystemState,
  UserProfile,
} from '../../shared/types';
import { apiRequest } from '../api/client';
import {
  formatNumber,
  formatPersianDate,
  toPersianDigits,
} from '../utils/format';
import { playFeedbackTone } from '../utils/sound';

interface AutonomousAgentViewProps {
  soundEnabled: boolean;
  onUserUpdated: (user: UserProfile) => void;
  darkMode: boolean;
}

const SAMPLE_GOALS = [
  {
    label: '🧠 برنامه کامل تقویت حافظه + ساخت کارت لیتنر و عادت (ایمن)',
    text: 'پروفایل شناختی را تحلیل کن، فلش‌کارت هدفمند بساز، عادت روزانه ایجاد کن و دیتابیس را بهینه کن',
  },
  {
    label: '💳 خرید اشتراک سرور ابری ۶۵۰ هزار تومان (نیازمند تأیید مالک)',
    text: 'ظرفیت پردازشی را بررسی کن و اشتراک سرور ابری جدید به مبلغ ۶۵۰ هزار تومان خریداری کن',
  },
  {
    label: '🔐 چرخش کلید امنیتی هسته (نیازمند تأیید مالک)',
    text: 'ممیزی امنیتی انجام بده و کلید رمزنگاری و نسخه امنیتی حساب را تغییر بده',
  },
  {
    label: '📦 استخراج کامل داده‌های خصوصی و ژورنال‌ها (دسترسی حساس)',
    text: 'خروجی کامل اسنپ‌شات خصوصی یادداشت‌ها و فلش‌کارت‌ها را برای ارسال به فضای ابری آماده کن',
  },
];

const MEMORY_CATEGORY_LABELS: Record<AgentMemoryCategory, string> = {
  learned_rule: 'قانون نظارتی مالک',
  user_preference: 'ترجیح شخصی کاربر',
  cognitive_insight: 'بینش تحلیلی شناختی',
  execution_fact: 'حقیقت اجرایی ماموریت',
  error_resolution: 'الگوی رفع خطا',
};

export const AutonomousAgentView: React.FC<AutonomousAgentViewProps> = ({
  soundEnabled,
  onUserUpdated,
  darkMode,
}) => {
  const [agentState, setAgentState] = useState<AgentSystemState | null>(null);
  const [report, setReport] = useState<AgentProgressReport | null>(null);
  const [subTab, setSubTab] = useState<
    'planner' | 'governance' | 'memory' | 'engineering' | 'report'
  >('planner');

  const [goalInput, setGoalInput] = useState('');
  const [simulateFault, setSimulateFault] = useState(false);

  const [memKey, setMemKey] = useState('');
  const [memCategory, setMemCategory] =
    useState<AgentMemoryCategory>('learned_rule');
  const [memContent, setMemContent] = useState('');
  const [memSearch, setMemSearch] = useState('');

  const [featureTitle, setFeatureTitle] = useState('');
  const [featureSpec, setFeatureSpec] = useState('');

  const [busy, setBusy] = useState(false);
  const [banner, setBanner] = useState<{
    type: 'info' | 'error' | 'warn';
    text: string;
  } | null>(null);

  const showBanner = (
    text: string,
    type: 'info' | 'error' | 'warn' = 'info'
  ) => {
    setBanner({ text, type });
    setTimeout(() => setBanner(null), 6000);
  };

  const loadState = async () => {
    try {
      const res = await apiRequest<{
        state: AgentSystemState;
        report: AgentProgressReport;
      }>('/api/agent/state');
      setAgentState(res.state);
      setReport(res.report);
    } catch (err) {
      showBanner(
        err instanceof Error ? err.message : 'خطا در بارگذاری وضعیت عامل',
        'error'
      );
    }
  };

  useEffect(() => {
    loadState();
  }, []);

  const handleEmergencyStop = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const res = await apiRequest<{
        state: AgentSystemState;
        report: AgentProgressReport;
      }>('/api/agent/emergency-stop', {
        method: 'POST',
        body: JSON.stringify({
          reason: 'توقف اضطراری فوری با دستور مستقیم مالک در پنل فرماندهی',
        }),
      });
      setAgentState(res.state);
      setReport(res.report);
      playFeedbackTone('wrong', soundEnabled);
      showBanner(
        '⛔ توقف اضطراری فعال شد! تمام ماموریت‌های باز متوقف شدند و اجرای خودکار قفل گردید.',
        'error'
      );
    } catch (err) {
      showBanner(
        err instanceof Error ? err.message : 'خطا در فعال‌سازی توقف اضطراری',
        'error'
      );
    } finally {
      setBusy(false);
    }
  };

  const handleReleaseEmergencyStop = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const res = await apiRequest<{
        state: AgentSystemState;
        report: AgentProgressReport;
      }>('/api/agent/resume', {
        method: 'POST',
        body: JSON.stringify({
          note: 'تایید ایمنی و بازگشایی هسته عامل توسط مالک',
        }),
      });
      setAgentState(res.state);
      setReport(res.report);
      playFeedbackTone('correct', soundEnabled);
      showBanner('✓ قفل توقف اضطراری باز شد؛ هسته عامل آماده اجرای دستورات است.');
    } catch (err) {
      showBanner(
        err instanceof Error ? err.message : 'خطا در بازگشایی هسته',
        'error'
      );
    } finally {
      setBusy(false);
    }
  };

  const handleSubmitGoal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!goalInput.trim() || busy) return;
    setBusy(true);
    try {
      const res = await apiRequest<{
        state: AgentSystemState;
        report: AgentProgressReport;
        user: UserProfile;
      }>('/api/agent/goal', {
        method: 'POST',
        body: JSON.stringify({
          goal: goalInput,
          simulateStepFault: simulateFault,
        }),
      });
      setAgentState(res.state);
      setReport(res.report);
      onUserUpdated(res.user);
      setGoalInput('');
      setSimulateFault(false);
      const latest = res.state.missions[0];
      if (latest?.status === 'paused_for_approval') {
        playFeedbackTone('tick', soundEnabled);
        showBanner(
          '⏸ مراحل ایمن اجرا شدند؛ عامل پیش از عملیات حساس متوقف شد و از شما درخواست تأیید کرد.',
          'warn'
        );
      } else {
        playFeedbackTone('levelup', soundEnabled);
        showBanner(
          `✓ ماموریت در ${toPersianDigits(latest?.totalSteps || 0)} مرحله عملیاتی کامل شد (${toPersianDigits(latest?.sideEffects.length || 0)} تغییر واقعی در دیتابیس ثبت گردید).`
        );
      }
    } catch (err) {
      playFeedbackTone('wrong', soundEnabled);
      showBanner(
        err instanceof Error ? err.message : 'اجرای ماموریت متوقف شد',
        'error'
      );
    } finally {
      setBusy(false);
    }
  };

  const handleDecideApproval = async (approvalId: number, approved: boolean) => {
    if (busy) return;
    setBusy(true);
    try {
      const res = await apiRequest<{
        state: AgentSystemState;
        report: AgentProgressReport;
        user: UserProfile;
      }>(`/api/agent/approvals/${approvalId}/decide`, {
        method: 'POST',
        body: JSON.stringify({ approved }),
      });
      setAgentState(res.state);
      setReport(res.report);
      onUserUpdated(res.user);
      playFeedbackTone(approved ? 'correct' : 'wrong', soundEnabled);
      showBanner(
        approved
          ? '✓ مجوز مالک صادر شد و عملیات حساس به‌صورت واقعی روی پایگاه داده اجرا گردید.'
          : '✕ درخواست حساس توسط مالک رد شد؛ هیچ تغییری اعمال نگردید.',
        approved ? 'info' : 'warn'
      );
    } catch (err) {
      showBanner(
        err instanceof Error ? err.message : 'خطا در ثبت تصمیم مالک',
        'error'
      );
    } finally {
      setBusy(false);
    }
  };

  const handleLiveScan = async () => {
    setBusy(true);
    try {
      const res = await apiRequest<{
        state: AgentSystemState;
        report: AgentProgressReport;
      }>('/api/agent/diagnostics/scan', { method: 'POST' });
      setAgentState(res.state);
      setReport(res.report);
      playFeedbackTone('tick', soundEnabled);
      showBanner('✓ اسکن زنده جداول دیتابیس، ایندکس‌ها و صف لیتنر کامل شد.');
    } catch (err) {
      showBanner(
        err instanceof Error ? err.message : 'خطا در اسکن سامانه',
        'error'
      );
    } finally {
      setBusy(false);
    }
  };

  const handleFaultInjectionSelfTest = async () => {
    setBusy(true);
    try {
      const res = await apiRequest<{
        state: AgentSystemState;
        report: AgentProgressReport;
        detectedCountBeforeFix: number;
        remainingAfterFix: number;
        user: UserProfile;
      }>('/api/agent/diagnostics/fault-test', { method: 'POST' });
      setAgentState(res.state);
      setReport(res.report);
      onUserUpdated(res.user);
      playFeedbackTone('levelup', soundEnabled);
      showBanner(
        `✓ تست خودترمیمی موفق: ${toPersianDigits(res.detectedCountBeforeFix)} خطای واقعی در دیتابیس تشخیص داده شد و به ${toPersianDigits(res.remainingAfterFix)} خطا کاهش یافت!`
      );
    } catch (err) {
      showBanner(
        err instanceof Error ? err.message : 'خطا در تست خودترمیمی',
        'error'
      );
    } finally {
      setBusy(false);
    }
  };

  const handleAutoFixIssue = async (issueId?: number) => {
    setBusy(true);
    try {
      const url =
        issueId !== undefined
          ? `/api/agent/diagnostics/${issueId}/fix`
          : '/api/agent/diagnostics/fix-all';
      const res = await apiRequest<{
        state: AgentSystemState;
        report: AgentProgressReport;
        user: UserProfile;
      }>(url, { method: 'POST' });
      setAgentState(res.state);
      setReport(res.report);
      onUserUpdated(res.user);
      playFeedbackTone('levelup', soundEnabled);
      showBanner(
        '✓ اصلاح واقعی روی دیتابیس اجرا شد و اسکن مجدد صحت کامل (۰ خطا) را تایید کرد!'
      );
    } catch (err) {
      showBanner(
        err instanceof Error ? err.message : 'خطا در اصلاح خودکار',
        'error'
      );
    } finally {
      setBusy(false);
    }
  };

  const handleAddMemory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!memContent.trim() || busy) return;
    setBusy(true);
    try {
      const res = await apiRequest<{
        state: AgentSystemState;
        report: AgentProgressReport;
      }>('/api/agent/memories', {
        method: 'POST',
        body: JSON.stringify({
          key: memKey.trim() || undefined,
          category: memCategory,
          content: memContent.trim(),
          importance: 5,
          pinned: true,
        }),
      });
      setAgentState(res.state);
      setReport(res.report);
      setMemKey('');
      setMemContent('');
      playFeedbackTone('correct', soundEnabled);
      showBanner('✓ قانون/دانش جدید در حافظه پایدار ذخیره شد و در برنامه‌ریزی بعدی لحاظ می‌شود.');
    } catch (err) {
      showBanner(
        err instanceof Error ? err.message : 'خطا در ذخیره حافظه',
        'error'
      );
    } finally {
      setBusy(false);
    }
  };

  const handleTogglePinMemory = async (id: number) => {
    try {
      const res = await apiRequest<{ state: AgentSystemState }>(
        `/api/agent/memories/${id}/pin`,
        { method: 'POST' }
      );
      setAgentState(res.state);
    } catch {
      // ignore
    }
  };

  const handleDeleteMemory = async (id: number) => {
    try {
      const res = await apiRequest<{
        state: AgentSystemState;
        report: AgentProgressReport;
      }>(`/api/agent/memories/${id}`, { method: 'DELETE' });
      setAgentState(res.state);
      setReport(res.report);
      showBanner('حافظه انتخابی حذف شد.', 'warn');
    } catch {
      // ignore
    }
  };

  const handleSynthesizeFeature = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!featureTitle.trim() || busy) return;
    setBusy(true);
    try {
      const res = await apiRequest<{
        state: AgentSystemState;
        report: AgentProgressReport;
        user: UserProfile;
      }>('/api/agent/features/synthesize', {
        method: 'POST',
        body: JSON.stringify({
          title: featureTitle,
          spec: featureSpec,
        }),
      });
      setAgentState(res.state);
      setReport(res.report);
      onUserUpdated(res.user);
      setFeatureTitle('');
      setFeatureSpec('');
      playFeedbackTone('levelup', soundEnabled);
      showBanner(
        '✓ ماژول جدید سنتز شد و ۴ تست واحد واقعی را در موتور JavaScript پاس کرد!'
      );
      setSubTab('planner');
    } catch (err) {
      showBanner(
        err instanceof Error ? err.message : 'خطا در سنتز قابلیت',
        'error'
      );
    } finally {
      setBusy(false);
    }
  };

  const handleRunAutomations = async (automationId?: number) => {
    setBusy(true);
    try {
      const res = await apiRequest<{
        state: AgentSystemState;
        report: AgentProgressReport;
        user: UserProfile;
      }>('/api/agent/automations/run', {
        method: 'POST',
        body: JSON.stringify(
          automationId !== undefined ? { automationId } : {}
        ),
      });
      setAgentState(res.state);
      setReport(res.report);
      onUserUpdated(res.user);
      playFeedbackTone('correct', soundEnabled);
      showBanner('✓ اتوماسیون‌های عملیاتی روی دیتابیس اجرا و راستی‌آزمایی شدند.');
    } catch (err) {
      showBanner(
        err instanceof Error ? err.message : 'خطا در اجرای اتوماسیون',
        'error'
      );
    } finally {
      setBusy(false);
    }
  };

  const handleToggleAutomation = async (automationId: number) => {
    try {
      const res = await apiRequest<{ state: AgentSystemState }>(
        `/api/agent/automations/${automationId}/toggle`,
        { method: 'POST' }
      );
      setAgentState(res.state);
    } catch {
      // ignore
    }
  };

  const handleTogglePolicy = async (
    key:
      | 'requireApprovalFinancial'
      | 'requireApprovalSecurity'
      | 'requireApprovalSensitiveAccess'
      | 'autoFixBugs'
      | 'autoRoutineTasks'
  ) => {
    if (!agentState) return;
    try {
      const res = await apiRequest<{
        state: AgentSystemState;
        report: AgentProgressReport;
      }>('/api/agent/policy', {
        method: 'PUT',
        body: JSON.stringify({
          [key]: !agentState.policy[key],
        }),
      });
      setAgentState(res.state);
      setReport(res.report);
    } catch {
      // ignore
    }
  };

  if (!agentState) {
    return (
      <div className="py-16 text-center text-sm text-slate-400">
        در حال بارگذاری موتور عملیاتی هوش مصنوعی خودمختار...
      </div>
    );
  }

  const isEmergency = agentState.emergencyStop.active;
  const pendingApprovals = agentState.approvals.filter(
    (a) => a.status === 'pending'
  );
  const openDiagnostics = agentState.diagnostics.filter(
    (d) => d.status === 'detected'
  );
  const filteredMemories = memSearch.trim()
    ? agentState.memories.filter(
        (m) =>
          m.key.toLowerCase().includes(memSearch.toLowerCase()) ||
          m.content.toLowerCase().includes(memSearch.toLowerCase())
      )
    : agentState.memories;

  return (
    <div className="space-y-6">
      {/* EMERGENCY STOP ACTIVE ALERT BANNER */}
      {isEmergency && (
        <div className="rounded-3xl bg-rose-950/90 border-2 border-rose-500 p-5 text-white shadow-xl flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-rose-300 font-black text-sm md:text-base">
              <OctagonAlert className="w-6 h-6 text-rose-400 shrink-0 animate-pulse" />
              <span>⛔ وضعیت توقف اضطراری (Emergency Kill Switch) فعال است!</span>
            </div>
            <p className="text-xs text-rose-200/90 leading-relaxed">
              علت: {agentState.emergencyStop.reason || 'دستور مستقیم مالک'} • تمام مراحل خودکار، ساخت قابلیت و تایید تراکنش‌ها تا بازگشایی مجدد توسط شما قفل شده‌اند.
            </p>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={handleReleaseEmergencyStop}
            className="px-5 py-3 rounded-2xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-xs flex items-center justify-center gap-2 cursor-pointer shrink-0"
          >
            <RotateCcw className="w-4 h-4" />
            <span>لغو توقف اضطراری و بازگشایی هسته</span>
          </button>
        </div>
      )}

      {/* Command Center Header + Kill Switch */}
      <div
        className={`relative overflow-hidden rounded-3xl border p-6 md:p-7 text-white shadow-xl ${
          isEmergency
            ? 'bg-gradient-to-l from-rose-950 via-slate-950 to-slate-900 border-rose-500/40'
            : 'bg-gradient-to-l from-indigo-950 via-slate-900 to-emerald-950 border-indigo-500/30'
        }`}
      >
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div className="space-y-3 max-w-2xl">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-500/20 border border-emerald-400/30 text-emerald-300 text-xs font-bold">
                <ShieldCheck className="w-4 h-4" />
                <span>هسته عملیاتی خودمختار با نظارت مالک</span>
              </span>
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-cyan-500/15 border border-cyan-400/25 text-cyan-300 text-[11px] font-bold">
                <Database className="w-3.5 h-3.5" />
                <span>
                  {toPersianDigits(agentState.telemetry.realDbMutationsCount)} عملیات واقعی دیتابیس
                </span>
              </span>
            </div>

            <h2 className="text-2xl md:text-3xl font-black flex items-center gap-3">
              <Bot className="w-8 h-8 text-cyan-400 shrink-0" />
              <span>مرکز فرماندهی عامل هوشمند ذهن برتر رضا</span>
            </h2>

            <p className="text-xs md:text-sm text-slate-300 leading-relaxed">
              مجهز به <b>موتور برنامه‌ریزی چندمرحله‌ای</b>، <b>اجرای واقعی روی دیتابیس</b>،{' '}
              <b>حافظه پایدار بلندمدت</b>، <b>تشخیص و خودترمیمی خطا</b>،{' '}
              <b>گزارش پیشرفت زنده</b> و <b>کلید توقف اضطراری</b>. عملیات مالی، امنیتی و دسترسی حساس بدون تأیید شما اجرا نمی‌شوند.
            </p>
          </div>

          <div className="flex flex-col gap-3 shrink-0">
            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-2 gap-2.5">
              <div className="p-3 rounded-2xl bg-white/8 border border-white/10 text-center">
                <div className="text-xl font-black text-cyan-400">
                  {toPersianDigits(report?.autonomyRatePercent ?? 100)}٪
                </div>
                <div className="text-[10px] text-slate-300">نرخ اجرای خودکار</div>
              </div>
              <div className="p-3 rounded-2xl bg-amber-500/15 border border-amber-400/30 text-center">
                <div className="text-xl font-black text-amber-300">
                  {toPersianDigits(pendingApprovals.length)}
                </div>
                <div className="text-[10px] text-amber-200">منتظر تأیید مالک</div>
              </div>
              <div className="p-3 rounded-2xl bg-purple-500/15 border border-purple-400/30 text-center">
                <div className="text-xl font-black text-purple-300">
                  {toPersianDigits(agentState.memories.length)}
                </div>
                <div className="text-[10px] text-purple-200">حافظه پایدار فعال</div>
              </div>
              <div className="p-3 rounded-2xl bg-emerald-500/15 border border-emerald-400/30 text-center">
                <div className="text-xl font-black text-emerald-300">
                  {toPersianDigits(agentState.telemetry.selfHealedErrorsCount)}
                </div>
                <div className="text-[10px] text-emerald-200">خطای خودترمیم‌شده</div>
              </div>
            </div>

            {!isEmergency ? (
              <button
                type="button"
                disabled={busy}
                onClick={handleEmergencyStop}
                className="w-full py-2.5 px-4 rounded-2xl bg-rose-600 hover:bg-rose-500 text-white font-black text-xs flex items-center justify-center gap-2 shadow-lg shadow-rose-600/30 cursor-pointer transition-all"
              >
                <OctagonAlert className="w-4 h-4" />
                <span>توقف اضطراری فوری (Kill Switch)</span>
              </button>
            ) : (
              <button
                type="button"
                disabled={busy}
                onClick={handleReleaseEmergencyStop}
                className="w-full py-2.5 px-4 rounded-2xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-xs flex items-center justify-center gap-2 cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" />
                <span>بازگشایی قفل توقف اضطراری</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {banner && (
        <div
          className={`p-4 rounded-2xl border text-xs font-bold flex items-center gap-2 ${
            banner.type === 'error'
              ? 'bg-rose-500/15 border-rose-500/40 text-rose-300'
              : banner.type === 'warn'
              ? 'bg-amber-500/15 border-amber-500/40 text-amber-300'
              : 'bg-indigo-500/15 border-indigo-500/35 text-indigo-300'
          }`}
        >
          <Sparkles className="w-4 h-4 shrink-0" />
          <span>{banner.text}</span>
        </div>
      )}

      {/* 5-Tab Operational Navigation */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2">
        {[
          {
            id: 'planner' as const,
            label: 'برنامه‌ریز و مراحل',
            badge: agentState.missions.length,
            icon: Bot,
          },
          {
            id: 'governance' as const,
            label: 'تأیید مالک و امنیت',
            badge: pendingApprovals.length,
            icon: ShieldAlert,
            urgent: pendingApprovals.length > 0,
          },
          {
            id: 'memory' as const,
            label: 'حافظه پایدار',
            badge: agentState.memories.length,
            icon: BrainCircuit,
          },
          {
            id: 'engineering' as const,
            label: 'تشخیص و رفع خطا',
            badge: openDiagnostics.length,
            icon: Wrench,
            urgent: openDiagnostics.length > 0,
          },
          {
            id: 'report' as const,
            label: 'گزارش پیشرفت و روتین',
            badge: `${report?.autonomyRatePercent ?? 100}%`,
            icon: Activity,
          },
        ].map((t) => {
          const active = subTab === t.id;
          const Icon = t.icon;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setSubTab(t.id)}
              className={`p-3 rounded-2xl border text-xs font-bold flex items-center justify-between gap-2 transition-all cursor-pointer ${
                active
                  ? 'bg-indigo-600 text-white border-indigo-500 shadow-lg shadow-indigo-600/20'
                  : darkMode
                  ? 'bg-slate-900/85 border-slate-800 text-slate-300 hover:border-slate-700'
                  : 'bg-white border-slate-200 text-slate-700 shadow-sm'
              }`}
            >
              <div className="flex items-center gap-1.5 truncate">
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate">{t.label}</span>
              </div>
              <span
                className={`px-2 py-0.5 rounded-full text-[10px] font-black shrink-0 ${
                  t.urgent && !active
                    ? 'bg-amber-500 text-slate-950'
                    : active
                    ? 'bg-white/20 text-white'
                    : 'bg-slate-800 text-slate-300'
                }`}
              >
                {toPersianDigits(t.badge)}
              </span>
            </button>
          );
        })}
      </div>

      {/* ======================================================== */}
      {/* TAB 1: TASK PLANNING & STEP-BY-STEP EXECUTION            */}
      {/* ======================================================== */}
      {subTab === 'planner' && (
        <div className="space-y-6">
          <div
            className={`rounded-3xl p-6 border space-y-4 ${
              darkMode
                ? 'bg-slate-900/85 border-slate-800'
                : 'bg-white border-slate-200 shadow-sm'
            }`}
          >
            <div>
              <h3 className="text-base font-extrabold flex items-center gap-2">
                <Terminal className="w-5 h-5 text-cyan-400" />
                <span>موتور برنامه‌ریزی وظایف و اجرای خودکار مراحل</span>
              </h3>
              <p className="text-xs text-slate-400 mt-1">
                دستور خود را وارد کنید: عامل ابتدا حافظه پایدار را می‌خواند، مراحل را برنامه‌ریزی می‌کند، فلش‌کارت/عادت/اصلاحات واقعی در دیتابیس می‌سازد و در اقدامات حساس منتظر تأیید شما می‌ماند.
              </p>
            </div>

            <form onSubmit={handleSubmitGoal} className="space-y-3">
              <div className="flex flex-col sm:flex-row gap-2.5">
                <input
                  type="text"
                  disabled={isEmergency}
                  value={goalInput}
                  onChange={(e) => setGoalInput(e.target.value)}
                  placeholder="مثلاً: برنامه تقویت حافظه و ساخت فلش‌کارت لیتنر را اجرا کن / یا: اشتراک ابری ۶۵۰ هزار تومانی بخر..."
                  className={`flex-1 px-4 py-3 rounded-2xl border text-xs md:text-sm outline-none focus:ring-2 focus:ring-indigo-500 disabled:opacity-50 ${
                    darkMode
                      ? 'bg-slate-950 border-slate-800 text-white'
                      : 'bg-slate-50 border-slate-300 text-slate-900'
                  }`}
                />
                <button
                  type="submit"
                  disabled={busy || isEmergency}
                  className="px-6 py-3 rounded-2xl bg-gradient-to-l from-indigo-600 to-cyan-600 hover:opacity-95 text-white font-bold text-xs md:text-sm flex items-center justify-center gap-2 cursor-pointer shrink-0 disabled:opacity-50"
                >
                  <Send className="w-4 h-4" />
                  <span>برنامه‌ریزی و اجرای واقعی</span>
                </button>
              </div>

              <label className="inline-flex items-center gap-2 text-xs text-slate-400 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={simulateFault}
                  onChange={(e) => setSimulateFault(e.target.checked)}
                  className="rounded accent-cyan-500"
                />
                <span>
                  تزریق آزمایشی خطای زمان اجرا در گام ۲ برای مشاهده تشخیص و ترمیم خودکار (Self-Healing Retry)
                </span>
              </label>
            </form>

            <div className="flex flex-wrap gap-2 pt-1">
              {SAMPLE_GOALS.map((sg, i) => (
                <button
                  key={i}
                  type="button"
                  onClick={() => setGoalInput(sg.text)}
                  className={`px-3 py-1.5 rounded-xl text-[11px] font-semibold border transition-all cursor-pointer ${
                    darkMode
                      ? 'bg-slate-950 border-slate-800 text-slate-300 hover:border-indigo-500/50'
                      : 'bg-slate-50 border-slate-200 text-slate-700 hover:border-indigo-400'
                  }`}
                >
                  {sg.label}
                </button>
              ))}
            </div>
          </div>

          {/* Missions Feed with Progress Bars & Real Side Effects */}
          <div className="space-y-4">
            {agentState.missions.map((m) => {
              const isPaused = m.status === 'paused_for_approval';
              const isRejected = m.status === 'rejected_by_human';
              const isHalted = m.status === 'halted_by_emergency';
              return (
                <div
                  key={m.id}
                  className={`rounded-3xl p-6 border space-y-4 ${
                    isHalted
                      ? darkMode
                        ? 'bg-rose-950/20 border-rose-500/40'
                        : 'bg-rose-50 border-rose-300'
                      : isPaused
                      ? darkMode
                        ? 'bg-amber-950/15 border-amber-500/40'
                        : 'bg-amber-50/60 border-amber-300'
                      : darkMode
                      ? 'bg-slate-900/85 border-slate-800'
                      : 'bg-white border-slate-200 shadow-sm'
                  }`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span
                          className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full ${
                            isHalted
                              ? 'bg-rose-500/20 text-rose-400'
                              : isPaused
                              ? 'bg-amber-500/20 text-amber-400'
                              : isRejected
                              ? 'bg-rose-500/20 text-rose-400'
                              : 'bg-emerald-500/20 text-emerald-400'
                          }`}
                        >
                          {isHalted
                            ? '⛔ متوقف‌شده با کلید اضطراری'
                            : isPaused
                            ? '⏸ منتظر تأیید مالک'
                            : isRejected
                            ? '✕ ردشده توسط مالک'
                            : m.status === 'approved_and_completed'
                            ? '✓ اجراشده با تأیید مالک'
                            : '⚡ تکمیل خودمختار'}
                        </span>
                        <span className="text-[11px] text-slate-500">
                          پیشرفت: {toPersianDigits(m.completedSteps)} از{' '}
                          {toPersianDigits(m.totalSteps)} گام (
                          {toPersianDigits(m.progressPercent)}٪)
                        </span>
                        <span className="text-[11px] text-slate-500">
                          • {formatPersianDate(m.createdAt)}
                        </span>
                      </div>
                      <h4 className="font-extrabold text-base mt-1">{m.goal}</h4>
                      <p className="text-xs text-slate-400">{m.summary}</p>
                    </div>

                    {isPaused && (
                      <button
                        type="button"
                        onClick={() => setSubTab('governance')}
                        className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-extrabold text-xs cursor-pointer shrink-0"
                      >
                        بررسی و تأیید مالک ←
                      </button>
                    )}
                  </div>

                  {/* Visual Progress Bar */}
                  <div className="w-full h-2 rounded-full bg-slate-800 overflow-hidden">
                    <div
                      className={`h-full transition-all ${
                        isHalted
                          ? 'bg-rose-500'
                          : isPaused
                          ? 'bg-amber-400'
                          : 'bg-emerald-500'
                      }`}
                      style={{ width: `${m.progressPercent}%` }}
                    />
                  </div>

                  {/* Real DB Side Effects & Memories Used */}
                  {(m.sideEffects?.length > 0 || m.memoriesUsed?.length > 0) && (
                    <div className="flex flex-wrap gap-2">
                      {m.sideEffects?.map((se, i) => (
                        <span
                          key={i}
                          className="text-[11px] font-bold px-2.5 py-1 rounded-xl bg-emerald-500/15 text-emerald-400 border border-emerald-500/25"
                        >
                          ✓ اثر واقعی: {se}
                        </span>
                      ))}
                      {m.memoriesUsed?.length > 0 && (
                        <span className="text-[11px] px-2.5 py-1 rounded-xl bg-purple-500/15 text-purple-300 border border-purple-500/25">
                          🧠 حافظه‌های بهره‌برداری‌شده: {toPersianDigits(m.memoriesUsed.length)} مورد
                        </span>
                      )}
                    </div>
                  )}

                  {/* Step-by-step Execution Log */}
                  <div className="space-y-2">
                    {m.steps.map((st, idx) => (
                      <div
                        key={st.id}
                        className={`p-3 rounded-2xl border flex items-start gap-3 text-xs ${
                          st.status === 'self_healed'
                            ? 'bg-cyan-500/10 border-cyan-500/35'
                            : st.status === 'awaiting_approval'
                            ? 'bg-amber-500/10 border-amber-500/30'
                            : st.status === 'rejected' || st.status === 'halted'
                            ? 'bg-rose-500/10 border-rose-500/30'
                            : darkMode
                            ? 'bg-slate-950/60 border-slate-800/80'
                            : 'bg-slate-50 border-slate-200/80'
                        }`}
                      >
                        {st.status === 'completed' ? (
                          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                        ) : st.status === 'self_healed' ? (
                          <Zap className="w-4 h-4 text-cyan-400 shrink-0 mt-0.5" />
                        ) : st.status === 'awaiting_approval' ? (
                          <Lock className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                        ) : st.status === 'rejected' || st.status === 'halted' ? (
                          <XCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                        ) : (
                          <Clock className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
                        )}
                        <div className="flex-1 min-w-0 space-y-0.5">
                          <div className="flex items-center justify-between gap-2 flex-wrap">
                            <span className="font-bold">
                              گام {toPersianDigits(idx + 1)}: {st.title}
                            </span>
                            <span
                              dir="ltr"
                              className="text-[10px] font-mono text-slate-500"
                            >
                              {st.tool}
                              {st.durationMs ? ` (${st.durationMs}ms)` : ''}
                            </span>
                          </div>
                          <div className="text-slate-400 text-[11px]">
                            {st.detail}
                          </div>
                          {st.recoveryApplied && (
                            <div className="text-[11px] text-cyan-300 font-semibold">
                              🛠 خودترمیمی اجرا شد: {st.recoveryApplied}
                            </div>
                          )}
                          {st.outputLog && (
                            <div className="text-[11px] text-indigo-400 font-medium">
                              {st.outputLog}
                            </div>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>

                  {m.generatedCode && (
                    <details className="rounded-2xl bg-slate-950 border border-slate-800 p-3.5 text-xs">
                      <summary className="font-bold text-cyan-400 cursor-pointer select-none flex items-center justify-between">
                        <span>مشاهده کد و خروجی تست‌های اجرایی سندباکس</span>
                        <span className="text-[11px] text-emerald-400">
                          ✓ تست واقعی پاس شد
                        </span>
                      </summary>
                      <pre
                        dir="ltr"
                        className="mt-3 p-3 rounded-xl bg-black/50 text-slate-200 overflow-x-auto text-[11px] leading-relaxed"
                      >
                        {m.generatedCode}
                      </pre>
                      {m.testResult && (
                        <pre className="mt-2 p-2.5 rounded-xl bg-emerald-950/40 text-emerald-300 text-[11px] whitespace-pre-wrap">
                          {m.testResult}
                        </pre>
                      )}
                    </details>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* ======================================================== */}
      {/* TAB 2: OWNER APPROVAL GATES & POLICY                     */}
      {/* ======================================================== */}
      {subTab === 'governance' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-8 space-y-4">
            <h3 className="text-lg font-extrabold flex items-center gap-2">
              <ShieldAlert className="w-5 h-5 text-amber-400" />
              <span>اقدامات حساس نیازمند تأیید مالک سامانه</span>
            </h3>

            {agentState.approvals.map((app) => {
              const Icon =
                app.category === 'financial'
                  ? Wallet
                  : app.category === 'security'
                  ? Lock
                  : KeyRound;
              return (
                <div
                  key={app.id}
                  className={`rounded-3xl p-5 border space-y-3 ${
                    app.status === 'pending'
                      ? darkMode
                        ? 'bg-slate-900/95 border-amber-500/40'
                        : 'bg-white border-amber-300 shadow-sm'
                      : darkMode
                      ? 'bg-slate-900/50 border-slate-800 opacity-85'
                      : 'bg-slate-50 border-slate-200'
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-3">
                      <div className="p-2.5 rounded-2xl bg-amber-500/15 text-amber-400 shrink-0">
                        <Icon className="w-5 h-5" />
                      </div>
                      <div>
                        <span className="text-[11px] font-bold text-amber-400">
                          {app.impactLabel}
                        </span>
                        <h4 className="font-extrabold text-sm md:text-base mt-0.5">
                          {app.title}
                        </h4>
                      </div>
                    </div>

                    <span
                      className={`text-[11px] font-bold px-2.5 py-1 rounded-full shrink-0 ${
                        app.status === 'pending'
                          ? 'bg-amber-500/20 text-amber-300'
                          : app.status === 'approved'
                          ? 'bg-emerald-500/20 text-emerald-400'
                          : 'bg-rose-500/20 text-rose-400'
                      }`}
                    >
                      {app.status === 'pending'
                        ? 'منتظر تأیید مالک'
                        : app.status === 'approved'
                        ? 'تأیید و اجرا شد'
                        : app.status === 'halted'
                        ? 'متوقف با کلید اضطراری'
                        : 'ردشده توسط مالک'}
                    </span>
                  </div>

                  <p className="text-xs text-slate-400 leading-relaxed">
                    {app.description}
                  </p>

                  <div
                    className={`p-3 rounded-xl text-xs ${
                      darkMode
                        ? 'bg-slate-950 text-slate-300'
                        : 'bg-slate-100 text-slate-700'
                    }`}
                  >
                    <b>عملیات در نوبت اجرا:</b> {app.proposedAction}
                  </div>

                  {app.executedResult && (
                    <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/25 text-emerald-300 text-xs font-medium">
                      <b>نتیجه ثبت‌شده:</b> {app.executedResult}
                    </div>
                  )}

                  {app.status === 'pending' && (
                    <div className="grid grid-cols-2 gap-3 pt-1">
                      <button
                        type="button"
                        disabled={busy || isEmergency}
                        onClick={() => handleDecideApproval(app.id, true)}
                        className="py-3 px-4 rounded-2xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <Check className="w-4 h-4" />
                        <span>تأیید مالک و اجرای واقعی</span>
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleDecideApproval(app.id, false)}
                        className="py-3 px-4 rounded-2xl bg-rose-600/90 hover:bg-rose-500 text-white font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <X className="w-4 h-4" />
                        <span>رد درخواست و لغو عملیات</span>
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* Governance Switches */}
          <div
            className={`lg:col-span-4 rounded-3xl p-6 border space-y-4 self-start ${
              darkMode
                ? 'bg-slate-900/85 border-slate-800'
                : 'bg-white border-slate-200 shadow-sm'
            }`}
          >
            <h3 className="text-base font-extrabold flex items-center gap-2">
              <Lock className="w-5 h-5 text-indigo-400" />
              <span>تنظیم سیاست‌های نظارت مالک</span>
            </h3>

            <div className="p-3 rounded-2xl bg-indigo-500/10 border border-indigo-500/20 text-xs space-y-1">
              <div className="font-bold text-indigo-300">
                نسخه کلید امنیتی فعلی: v
                {toPersianDigits(agentState.telemetry.securityKeyVersion)}
              </div>
              <div dir="ltr" className="text-[10px] font-mono text-slate-400 truncate">
                {agentState.telemetry.lastRotatedFingerprint}
              </div>
            </div>

            {[
              {
                key: 'requireApprovalFinancial' as const,
                title: 'الزام تأیید مالک برای امور مالی',
                desc: 'توقف خودکار هرگونه پرداخت و هزینه',
              },
              {
                key: 'requireApprovalSecurity' as const,
                title: 'الزام تأیید مالک برای عملیات امنیتی',
                desc: 'حفاظت از کلیدها و حذف رکوردها',
              },
              {
                key: 'requireApprovalSensitiveAccess' as const,
                title: 'الزام تأیید برای خروجی و دسترسی حساس',
                desc: 'کنترل استخراج داده‌های خصوصی',
              },
              {
                key: 'autoFixBugs' as const,
                title: 'خودترمیمی خودکار خطاهای دیتابیس و کد',
                desc: 'اصلاح و تست بی‌وقفه خطاهای فنی',
              },
              {
                key: 'autoRoutineTasks' as const,
                title: 'اجرای خودکار اتوماسیون‌های روزانه',
                desc: 'مدیریت لیتنر و همگام‌سازی آمار',
              },
            ].map((rule) => {
              const active = agentState.policy[rule.key];
              return (
                <div
                  key={rule.key}
                  className={`p-3.5 rounded-2xl border flex items-center justify-between gap-3 ${
                    darkMode
                      ? 'bg-slate-950/60 border-slate-800'
                      : 'bg-slate-50 border-slate-200'
                  }`}
                >
                  <div>
                    <div className="font-bold text-xs">{rule.title}</div>
                    <div className="text-[11px] text-slate-400 mt-0.5">
                      {rule.desc}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleTogglePolicy(rule.key)}
                    className={`w-11 h-6 rounded-full transition-colors p-0.5 cursor-pointer shrink-0 ${
                      active ? 'bg-emerald-500' : 'bg-slate-700'
                    }`}
                  >
                    <div
                      className={`w-5 h-5 rounded-full bg-white transition-transform ${
                        active ? '-translate-x-5' : 'translate-x-0'
                      }`}
                    />
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* ======================================================== */}
      {/* TAB 3: PERSISTENT LONG-TERM AGENT MEMORY                 */}
      {/* ======================================================== */}
      {subTab === 'memory' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <h3 className="text-lg font-extrabold flex items-center gap-2">
                <BrainCircuit className="w-5 h-5 text-purple-400" />
                <span>حافظه پایدار عامل ({toPersianDigits(filteredMemories.length)} رکورد)</span>
              </h3>
              <input
                type="text"
                value={memSearch}
                onChange={(e) => setMemSearch(e.target.value)}
                placeholder="جستجو در حافظه پایدار..."
                className={`px-3.5 py-2 rounded-xl border text-xs outline-none ${
                  darkMode
                    ? 'bg-slate-900 border-slate-800 text-white'
                    : 'bg-white border-slate-300 text-slate-900'
                }`}
              />
            </div>

            <div className="space-y-3">
              {filteredMemories.map((mem) => (
                <div
                  key={mem.id}
                  className={`rounded-3xl p-4 border space-y-2 ${
                    darkMode
                      ? 'bg-slate-900/85 border-slate-800'
                      : 'bg-white border-slate-200 shadow-sm'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-2">
                      <span className="text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-purple-500/20 text-purple-300">
                        {MEMORY_CATEGORY_LABELS[mem.category]}
                      </span>
                      <span dir="ltr" className="text-[11px] font-mono text-slate-400">
                        {mem.key}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <span className="text-[10px] text-slate-500">
                        بازیابی‌شده: {toPersianDigits(mem.recallCount)} بار
                      </span>
                      <button
                        type="button"
                        onClick={() => handleTogglePinMemory(mem.id)}
                        title="سنجاق در اولویت برنامه‌ریزی"
                        className={`p-1.5 rounded-lg cursor-pointer ${
                          mem.pinned
                            ? 'bg-amber-500/20 text-amber-400'
                            : 'bg-slate-800 text-slate-400'
                        }`}
                      >
                        <Pin className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteMemory(mem.id)}
                        title="حذف حافظه"
                        className="p-1.5 rounded-lg bg-rose-500/15 text-rose-400 hover:bg-rose-500/25 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                  <p className="text-xs leading-relaxed text-slate-200">
                    {mem.content}
                  </p>
                  <div className="text-[10px] text-slate-500">
                    منبع: {mem.source} • آخرین به‌روزرسانی:{' '}
                    {formatPersianDate(mem.updatedAt)}
                  </div>
                </div>
              ))}
            </div>
          </div>

          <form
            onSubmit={handleAddMemory}
            className={`lg:col-span-5 rounded-3xl p-6 border space-y-4 self-start ${
              darkMode
                ? 'bg-slate-900/85 border-slate-800'
                : 'bg-white border-slate-200 shadow-sm'
            }`}
          >
            <h3 className="text-base font-extrabold flex items-center gap-2">
              <Plus className="w-5 h-5 text-purple-400" />
              <span>افزودن قانون یا ترجیح به حافظه پایدار</span>
            </h3>
            <p className="text-xs text-slate-400 leading-relaxed">
              هر قاعده یا اولویتی که اینجا ثبت کنید در پایگاه داده (SQLite و آفلاین اندروید) ماندگار می‌شود و موتور برنامه‌ریز پیش از هر ماموریت آن را می‌خواند.
            </p>

            <div>
              <label className="block text-xs font-bold mb-1">دسته حافظه</label>
              <select
                value={memCategory}
                onChange={(e) =>
                  setMemCategory(e.target.value as AgentMemoryCategory)
                }
                className={`w-full px-3.5 py-2.5 rounded-xl border text-xs outline-none ${
                  darkMode
                    ? 'bg-slate-950 border-slate-800 text-white'
                    : 'bg-slate-50 border-slate-300 text-slate-900'
                }`}
              >
                <option value="learned_rule">قانون نظارتی مالک</option>
                <option value="user_preference">ترجیح شخصی یادگیری</option>
                <option value="cognitive_insight">بینش شناختی</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-bold mb-1">
                کلید یکتا (اختیاری)
              </label>
              <input
                type="text"
                dir="ltr"
                value={memKey}
                onChange={(e) => setMemKey(e.target.value)}
                placeholder="study_topic_neuro"
                className={`w-full px-3.5 py-2.5 rounded-xl border text-xs outline-none ${
                  darkMode
                    ? 'bg-slate-950 border-slate-800 text-white'
                    : 'bg-slate-50 border-slate-300 text-slate-900'
                }`}
              />
            </div>

            <div>
              <label className="block text-xs font-bold mb-1">
                متن قانون یا دانش پایدار
              </label>
              <textarea
                rows={4}
                required
                value={memContent}
                onChange={(e) => setMemContent(e.target.value)}
                placeholder="مثلاً: در ساخت فلش‌کارت‌ها همیشه مثال‌های مهندسی نرم‌افزار و هوش مصنوعی را در اولویت قرار بده."
                className={`w-full px-3.5 py-2.5 rounded-xl border text-xs outline-none ${
                  darkMode
                    ? 'bg-slate-950 border-slate-800 text-white'
                    : 'bg-slate-50 border-slate-300 text-slate-900'
                }`}
              />
            </div>

            <button
              type="submit"
              disabled={busy}
              className="w-full py-3 rounded-2xl bg-purple-600 hover:bg-purple-500 text-white font-bold text-xs cursor-pointer"
            >
              ذخیره دائمی در حافظه پایدار
            </button>
          </form>
        </div>
      )}

      {/* ======================================================== */}
      {/* TAB 4: REAL DIAGNOSTICS, AUTO-REPAIR & FEATURE LAB       */}
      {/* ======================================================== */}
      {subTab === 'engineering' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-lg font-extrabold flex items-center gap-2">
                <Wrench className="w-5 h-5 text-cyan-400" />
                <span>تشخیص زنده و اصلاح خودکار خطاها</span>
              </h3>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleLiveScan}
                  className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold text-[11px] flex items-center gap-1.5 cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>اسکن زنده دیتابیس</span>
                </button>
                <button
                  type="button"
                  disabled={busy || isEmergency}
                  onClick={handleFaultInjectionSelfTest}
                  className="px-3 py-2 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 text-amber-300 font-bold text-[11px] flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <Bug className="w-3.5 h-3.5" />
                  <span>تست تزریق خطا و خودترمیمی واقعی</span>
                </button>
                {openDiagnostics.length > 0 && (
                  <button
                    type="button"
                    disabled={busy || isEmergency}
                    onClick={() => handleAutoFixIssue()}
                    className="px-3 py-2 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white font-bold text-[11px] cursor-pointer disabled:opacity-50"
                  >
                    اصلاح خودکار همه ({toPersianDigits(openDiagnostics.length)})
                  </button>
                )}
              </div>
            </div>

            {agentState.diagnostics.map((diag) => (
              <div
                key={diag.id}
                className={`rounded-3xl p-5 border space-y-3 ${
                  darkMode
                    ? 'bg-slate-900/85 border-slate-800'
                    : 'bg-white border-slate-200 shadow-sm'
                }`}
              >
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <span
                    dir="ltr"
                    className="text-[11px] font-mono px-2.5 py-0.5 rounded bg-indigo-500/15 text-indigo-400"
                  >
                    {diag.module}
                  </span>
                  <span
                    className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full ${
                      diag.status === 'patched_and_tested'
                        ? 'bg-emerald-500/20 text-emerald-400'
                        : 'bg-rose-500/20 text-rose-400'
                    }`}
                  >
                    {diag.status === 'patched_and_tested'
                      ? `✓ اصلاح و تایید شد (${toPersianDigits(diag.repairedRecordsCount)} مورد ترمیم شد)`
                      : `⚠ نیازمند اصلاح (${toPersianDigits(diag.affectedRecordsCount)} مورد شناسایی شد)`}
                  </span>
                </div>

                <h4 className="font-extrabold text-sm">{diag.title}</h4>
                <p className="text-xs text-slate-400">{diag.symptom}</p>

                <pre
                  dir="ltr"
                  className="p-3 rounded-2xl bg-slate-950 border border-slate-800 text-slate-200 text-[11px] overflow-x-auto leading-relaxed"
                >
                  {diag.proposedPatch}
                </pre>

                <div className="flex items-center justify-between gap-3 pt-1">
                  <span className="text-[11px] text-emerald-400 font-medium">
                    {diag.testOutput}
                  </span>

                  {diag.status === 'detected' && (
                    <button
                      type="button"
                      disabled={busy || isEmergency}
                      onClick={() => handleAutoFixIssue(diag.id)}
                      className="px-4 py-2 rounded-xl bg-cyan-600 hover:bg-cyan-500 disabled:opacity-50 text-white font-bold text-xs flex items-center gap-1.5 cursor-pointer shrink-0"
                    >
                      <Code2 className="w-4 h-4" />
                      <span>اجرای تعمیر واقعی و تست مجدد</span>
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>

          {/* Executable Feature Synthesis */}
          <form
            onSubmit={handleSynthesizeFeature}
            className={`lg:col-span-5 rounded-3xl p-6 border space-y-4 self-start ${
              darkMode
                ? 'bg-slate-900/85 border-slate-800'
                : 'bg-white border-slate-200 shadow-sm'
            }`}
          >
            <h3 className="text-base font-extrabold flex items-center gap-2">
              <Code2 className="w-5 h-5 text-emerald-400" />
              <span>سنتز کد و اجرای واقعی تست در سندباکس</span>
            </h3>
            <p className="text-xs text-slate-400 leading-relaxed">
              مشخصات قابلیت جدید را بنویسید؛ عامل کد اجرایی را تولید کرده و ۴ تست واحد واقعی (ورودی تهی، ارتقای سطح، کاهش فشار و حذف داده‌های پرت) را در زمان اجرا راستی‌آزمایی می‌کند.
            </p>

            <div>
              <label className="block text-xs font-bold mb-1.5">
                عنوان قابلیت جدید
              </label>
              <input
                type="text"
                required
                disabled={isEmergency}
                value={featureTitle}
                onChange={(e) => setFeatureTitle(e.target.value)}
                placeholder="مثلاً: الگوریتم تنظیم تطبیقی سطح دشواری N-Back"
                className={`w-full px-3.5 py-2.5 rounded-xl border text-xs outline-none ${
                  darkMode
                    ? 'bg-slate-950 border-slate-800 text-white'
                    : 'bg-slate-50 border-slate-300 text-slate-900'
                }`}
              />
            </div>

            <div>
              <label className="block text-xs font-bold mb-1.5">
                شروط و منطق مورد انتظار
              </label>
              <textarea
                rows={4}
                disabled={isEmergency}
                value={featureSpec}
                onChange={(e) => setFeatureSpec(e.target.value)}
                placeholder="مثلاً: میانگین دقت بالای ۹۰ درصد منجر به ارتقای سطح شود و داده‌های نامعتبر فیلتر گردند..."
                className={`w-full px-3.5 py-2.5 rounded-xl border text-xs outline-none ${
                  darkMode
                    ? 'bg-slate-950 border-slate-800 text-white'
                    : 'bg-slate-50 border-slate-300 text-slate-900'
                }`}
              />
            </div>

            <button
              type="submit"
              disabled={busy || isEmergency}
              className="w-full py-3 rounded-2xl bg-gradient-to-l from-emerald-600 to-teal-600 hover:opacity-95 disabled:opacity-50 text-white font-bold text-xs cursor-pointer"
            >
              تولید کد و اجرای واقعی ۴ تست واحد
            </button>
          </form>
        </div>
      )}

      {/* ======================================================== */}
      {/* TAB 5: LIVE PROGRESS REPORT, AUTOMATIONS & AUDIT LOG     */}
      {/* ======================================================== */}
      {subTab === 'report' && (
        <div className="space-y-6">
          {report && (
            <div
              className={`rounded-3xl p-6 border space-y-5 ${
                darkMode
                  ? 'bg-slate-900/85 border-slate-800'
                  : 'bg-white border-slate-200 shadow-sm'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-lg font-extrabold flex items-center gap-2">
                    <Activity className="w-5 h-5 text-emerald-400" />
                    <span>گزارش جامع پیشرفت و تله‌متری عملیاتی عامل</span>
                  </h3>
                  <p className="text-xs text-slate-400 mt-0.5">
                    {report.recommendedNextAction}
                  </p>
                </div>
                <span className="text-xs font-bold px-3 py-1.5 rounded-xl bg-indigo-500/15 text-indigo-300">
                  اولویت شناختی فعلی: {report.weakestCognitiveDomain}
                </span>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="p-4 rounded-2xl bg-slate-950/60 border border-slate-800">
                  <div className="text-xl font-black text-emerald-400">
                    {toPersianDigits(report.totalStepsExecuted)}
                  </div>
                  <div className="text-[11px] text-slate-400 mt-0.5">
                    گام عملیاتی اجراشده
                  </div>
                </div>
                <div className="p-4 rounded-2xl bg-slate-950/60 border border-slate-800">
                  <div className="text-xl font-black text-cyan-400">
                    {toPersianDigits(report.realDbMutationsCount)}
                  </div>
                  <div className="text-[11px] text-slate-400 mt-0.5">
                    تغییرات واقعی دیتابیس
                  </div>
                </div>
                <div className="p-4 rounded-2xl bg-slate-950/60 border border-slate-800">
                  <div className="text-xl font-black text-amber-400">
                    {formatNumber(report.approvedFinancialLedgerTotalToman)}
                  </div>
                  <div className="text-[11px] text-slate-400 mt-0.5">
                    جمع مالی تأییدشده (تومان)
                  </div>
                </div>
                <div className="p-4 rounded-2xl bg-slate-950/60 border border-slate-800">
                  <div className="text-xl font-black text-purple-400">
                    v{toPersianDigits(report.securityKeyVersion)} /{' '}
                    {toPersianDigits(report.exportedSnapshotsCount)}
                  </div>
                  <div className="text-[11px] text-slate-400 mt-0.5">
                    نسخه کلید امنیتی / اسنپ‌شات‌ها
                  </div>
                </div>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div
              className={`lg:col-span-7 rounded-3xl p-6 border space-y-4 ${
                darkMode
                  ? 'bg-slate-900/85 border-slate-800'
                  : 'bg-white border-slate-200 shadow-sm'
              }`}
            >
              <div className="flex items-center justify-between gap-3 flex-wrap">
                <div>
                  <h3 className="text-base font-extrabold">
                    اتوماسیون‌های عملیاتی متصل به دیتابیس
                  </h3>
                  <p className="text-xs text-slate-400 mt-0.5">
                    اجرای واقعی بهینه‌سازی ایندکس‌ها، تولید فلش‌کارت تقویتی و تنظیم جعبه لیتنر
                  </p>
                </div>
                <button
                  type="button"
                  disabled={busy || isEmergency}
                  onClick={() => handleRunAutomations()}
                  className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white font-bold text-xs flex items-center gap-1.5 cursor-pointer"
                >
                  <Play className="w-3.5 h-3.5 fill-current" />
                  <span>اجرای همه روتین‌های فعال</span>
                </button>
              </div>

              <div className="space-y-3">
                {agentState.automations.map((auto) => (
                  <div
                    key={auto.id}
                    className={`p-4 rounded-2xl border flex items-center justify-between gap-3 ${
                      darkMode
                        ? 'bg-slate-950/60 border-slate-800'
                        : 'bg-slate-50 border-slate-200'
                    }`}
                  >
                    <div className="space-y-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-bold text-xs md:text-sm">
                          {auto.title}
                        </span>
                        <span className="text-[10px] px-2 py-0.5 rounded bg-indigo-500/15 text-indigo-400">
                          {auto.scheduleLabel}
                        </span>
                      </div>
                      <div className="text-[11px] text-emerald-400">
                        {auto.lastResult}
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        disabled={busy || isEmergency}
                        onClick={() => handleRunAutomations(auto.id)}
                        className="px-2.5 py-1.5 rounded-lg bg-slate-800 text-slate-200 hover:bg-slate-700 disabled:opacity-50 text-[11px] font-bold cursor-pointer"
                      >
                        اجرا
                      </button>
                      <button
                        type="button"
                        onClick={() => handleToggleAutomation(auto.id)}
                        className={`w-10 h-5 rounded-full p-0.5 transition-colors cursor-pointer ${
                          auto.enabled ? 'bg-emerald-500' : 'bg-slate-700'
                        }`}
                      >
                        <div
                          className={`w-4 h-4 rounded-full bg-white transition-transform ${
                            auto.enabled ? '-translate-x-5' : 'translate-x-0'
                          }`}
                        />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Audit Trail */}
            <div
              className={`lg:col-span-5 rounded-3xl p-6 border space-y-4 ${
                darkMode
                  ? 'bg-slate-900/85 border-slate-800'
                  : 'bg-white border-slate-200 shadow-sm'
              }`}
            >
              <h3 className="text-base font-extrabold">
                دفتر ممیزی تغییرناپذیر (Audit Log)
              </h3>
              <div className="space-y-2.5 max-h-[420px] overflow-y-auto pl-1">
                {agentState.auditLogs.map((log) => (
                  <div
                    key={log.id}
                    className={`p-3 rounded-2xl border text-xs space-y-1 ${
                      log.actor === 'emergency_killswitch'
                        ? 'bg-rose-950/40 border-rose-500/40'
                        : darkMode
                        ? 'bg-slate-950/70 border-slate-800/80'
                        : 'bg-slate-50 border-slate-200'
                    }`}
                  >
                    <div className="flex items-center justify-between text-[10px]">
                      <span
                        className={
                          log.actor === 'emergency_killswitch'
                            ? 'font-bold text-rose-400'
                            : log.actor === 'human_supervisor'
                            ? 'font-bold text-amber-400'
                            : 'font-bold text-cyan-400'
                        }
                      >
                        {log.actor === 'emergency_killswitch'
                          ? '⛔ کلید توقف اضطراری'
                          : log.actor === 'human_supervisor'
                          ? '👤 تصمیم مالک سامانه'
                          : '🤖 اجرای خودمختار عامل'}
                      </span>
                      <span className="text-slate-500">
                        {formatPersianDate(log.createdAt)}
                      </span>
                    </div>
                    <p className="text-slate-300 leading-relaxed">
                      {log.message}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
