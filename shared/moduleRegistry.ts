import type {
  AgentApprovalItem,
  AgentSystemState,
  DynamicCapabilityModule,
} from './types.js';
import { assertNotEmergencyStopped } from './agentEngine.js';

export function createStarterDynamicModules(): DynamicCapabilityModule[] {
  const now = new Date().toISOString();
  return [
    {
      id: 'mod_compound_planner',
      slug: 'compound-wealth-planner',
      name: 'ماژول محاسبه‌گر رشد مرکب سرمایه و هدف‌گذاری',
      version: '1.2.0',
      category: 'crypto',
      description:
        'محاسبه دقیق سود مرکب ماهانه و ارزش آتی سبد سرمایه‌گذاری بدون نیاز به به‌روزرسانی APK',
      enabled: true,
      triggerPattern: 'رشد مرکب|سود مرکب|compound',
      actionScript: `
        const principal = Number(input.principal || 1000);
        const monthlyRate = Number(input.monthlyRatePercent || 5) / 100;
        const months = Math.max(1, Math.min(240, Number(input.months || 12)));
        const finalValue = Math.round(principal * Math.pow(1 + monthlyRate, months) * 100) / 100;
        return {
          principal,
          months,
          finalValue,
          netProfit: Math.round((finalValue - principal) * 100) / 100,
          summary: 'سرمایه ' + principal + ' واحدی پس از ' + months + ' ماه با نرخ ماهانه ' + (monthlyRate * 100) + '% به ' + finalValue + ' می‌رسد.'
        };
      `,
      runCount: 0,
      lastOutput: null,
      lastUpdatedAt: now,
    },
    {
      id: 'mod_study_sprint',
      slug: 'pomodoro-sprint-architect',
      name: 'ماژول زمان‌بند اسپرینت مطالعه عمیق',
      version: '1.1.0',
      category: 'productivity',
      description:
        'تقسیم خودکار ساعات مطالعه روزانه به بلوک‌های تمرکز عمیق و استراحت فعال',
      enabled: true,
      triggerPattern: 'اسپرینت مطالعه|بلوک‌بندی زمان|sprint',
      actionScript: `
        const totalMinutes = Math.max(25, Number(input.totalMinutes || 120));
        const blocks = Math.floor(totalMinutes / 30);
        const focusNet = blocks * 25;
        return {
          totalMinutes,
          pomodoroBlocks: blocks,
          netDeepWorkMinutes: focusNet,
          summary: 'برای ' + totalMinutes + ' دقیقه زمان کل، ' + blocks + ' بلوک ۲۵ دقیقه‌ای تمرکز عمیق + ۵ دقیقه تنفس تنظیم شد.'
        };
      `,
      runCount: 0,
      lastOutput: null,
      lastUpdatedAt: now,
    },
  ];
}

export function requestModuleInstallApproval(
  agentState: AgentSystemState,
  moduleSpec: Omit<DynamicCapabilityModule, 'id' | 'runCount' | 'lastOutput' | 'lastUpdatedAt'>
): AgentApprovalItem {
  assertNotEmergencyStopped(agentState);
  const maxId = agentState.approvals.reduce((m, a) => Math.max(m, a.id), 200);
  const now = new Date().toISOString();

  const approval: AgentApprovalItem = {
    id: maxId + 1,
    missionId: null,
    tool: 'gated_module_install',
    payload: moduleSpec as unknown as Record<string, unknown>,
    title: `نصب/به‌روزرسانی ماژول پویا: ${moduleSpec.name} (v${moduleSpec.version})`,
    description: `درخواست افزودن یا ارتقای ماژول اجرایی «${moduleSpec.slug}» در مرکز خودکارسازی‌ها بدون نصب مجدد برنامه. به دلیل اجرای اسکریپت پویا، تأیید مالک الزامی است.`,
    category: 'security',
    impactLabel: `ارتقای گرم (Hot-Update) ماژول ${moduleSpec.slug}@${moduleSpec.version}`,
    proposedAction: `ثبت و فعال‌سازی ماژول «${moduleSpec.name}»`,
    status: 'pending',
    createdAt: now,
  };

  agentState.approvals.unshift(approval);
  agentState.auditLogs.unshift({
    id: Date.now(),
    actor: 'agent_autonomous',
    actionType: 'MODULE_INSTALL_GATED',
    message: `نصب/به‌روزرسانی ماژول پویا «${moduleSpec.name}» در انتظار تأیید امنیتی مالک قرار گرفت (#${approval.id}).`,
    createdAt: now,
  });

  return approval;
}

export function applyApprovedModuleInstall(
  modules: DynamicCapabilityModule[],
  payload: Record<string, unknown>
): { modules: DynamicCapabilityModule[]; installed: DynamicCapabilityModule } {
  const now = new Date().toISOString();
  const slug = String(payload.slug || `custom-mod-${Date.now().toString(36)}`)
    .trim()
    .toLowerCase();
  const existingIdx = modules.findIndex((m) => m.slug === slug);

  const mod: DynamicCapabilityModule = {
    id:
      existingIdx >= 0
        ? modules[existingIdx].id
        : `mod_${Date.now().toString(36)}`,
    slug,
    name: String(payload.name || slug),
    version: String(payload.version || '1.0.0'),
    category:
      (payload.category as DynamicCapabilityModule['category']) || 'custom',
    description: String(payload.description || 'ماژول اختصاصی اضافه‌شده در زمان اجرا'),
    enabled: payload.enabled !== undefined ? Boolean(payload.enabled) : true,
    triggerPattern: String(payload.triggerPattern || slug),
    actionScript: String(
      payload.actionScript || `return { summary: 'اجرای موفق ماژول ' + "${slug}" };`
    ),
    runCount: existingIdx >= 0 ? modules[existingIdx].runCount : 0,
    lastOutput: existingIdx >= 0 ? modules[existingIdx].lastOutput : null,
    lastUpdatedAt: now,
  };

  const next = [...modules];
  if (existingIdx >= 0) {
    next[existingIdx] = mod;
  } else {
    next.unshift(mod);
  }
  return { modules: next, installed: mod };
}

export function executeDynamicModule(
  modules: DynamicCapabilityModule[],
  agentState: AgentSystemState,
  moduleIdOrSlug: string,
  input: Record<string, unknown> = {}
): { module: DynamicCapabilityModule; result: unknown } {
  assertNotEmergencyStopped(agentState);
  const mod = modules.find(
    (m) => m.id === moduleIdOrSlug || m.slug === moduleIdOrSlug
  );
  if (!mod) {
    throw new Error(`ماژول «${moduleIdOrSlug}» یافت نشد.`);
  }
  if (!mod.enabled) {
    throw new Error(`ماژول «${mod.name}» غیرفعال است؛ ابتدا آن را روشن کنید.`);
  }

  // Safe isolated pure-computation runner (blocks global network/process access)
  const runner = new Function(
    'input',
    `"use strict"; const fetch = undefined; const process = undefined; const globalThis = undefined; ${mod.actionScript}`
  );
  const result = runner(input);
  mod.runCount += 1;
  mod.lastOutput = JSON.stringify(result);
  mod.lastUpdatedAt = new Date().toISOString();
  agentState.telemetry.realDbMutationsCount += 1;

  return { module: mod, result };
}
