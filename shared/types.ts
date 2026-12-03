export type GameType =
  | 'memory_matrix'
  | 'color_stroop'
  | 'speed_math'
  | 'n_back'
  | 'schulte_table'
  | 'sequence_recall';

export interface UserProfile {
  id: number;
  username: string;
  displayName: string;
  avatarColor: string;
  dailyGoalMinutes: number;
  xp: number;
  level: number;
  rankTitle: string;
  streakDays: number;
  createdAt: string;
}

export interface AuthResponse {
  token: string;
  user: UserProfile;
}

export interface GameScoreRecord {
  id: number;
  userId: number;
  gameType: GameType;
  score: number;
  accuracy: number;
  levelReached: number;
  durationSeconds: number;
  metadata?: string;
  createdAt: string;
}

export interface GameStatsSummary {
  gameType: GameType;
  bestScore: number;
  avgScore: number;
  playCount: number;
  avgAccuracy: number;
  lastPlayedAt: string | null;
}

export interface CognitiveRadar {
  memory: number;
  focus: number;
  speed: number;
  math: number;
  reading: number;
  discipline: number;
  overallIndex: number;
}

export interface DailyTrendPoint {
  date: string;
  xpEarned: number;
  focusMinutes: number;
  gamesPlayed: number;
  cardsReviewed: number;
}

export interface DailyQuest {
  id: string;
  title: string;
  description: string;
  completed: boolean;
  progress: number;
  target: number;
  xpReward: number;
  targetTab: AppTab;
}

export interface LeaderboardEntry {
  userId: number;
  displayName: string;
  username: string;
  avatarColor: string;
  xp: number;
  level: number;
  rankTitle: string;
  bestTotalScore: number;
}

export interface AgentQuickStatus {
  emergencyStopActive: boolean;
  pendingApprovalsCount: number;
  openDiagnosticsCount: number;
  completedMissionsCount: number;
  persistentMemoriesCount: number;
  autonomyRatePercent: number;
}

export interface DashboardData {
  user: UserProfile;
  radar: CognitiveRadar;
  gameSummaries: GameStatsSummary[];
  recentScores: GameScoreRecord[];
  trend14Days: DailyTrendPoint[];
  dailyQuests: DailyQuest[];
  dueFlashcardsCount: number;
  completedHabitsToday: number;
  totalHabitsCount: number;
  todayFocusMinutes: number;
  bestSpeedReadingWpm: number;
  pendingAgentApprovalsCount?: number;
  agentQuickStatus?: AgentQuickStatus;
  leaderboard: LeaderboardEntry[];
}

export interface Flashcard {
  id: number;
  userId: number;
  front: string;
  back: string;
  category: string;
  hint: string;
  box: number;
  nextReviewDate: string;
  reviewCount: number;
  correctCount: number;
  isDue: boolean;
  createdAt: string;
}

export interface FocusSessionRecord {
  id: number;
  userId: number;
  sessionType: 'pomodoro' | 'deep_work' | 'breathing' | 'speed_reading';
  topic: string;
  durationMinutes: number;
  wpm?: number | null;
  comprehension?: number | null;
  createdAt: string;
}

export interface HabitItem {
  id: number;
  userId: number;
  title: string;
  category: string;
  icon: string;
  color: string;
  completedToday: boolean;
  streak: number;
  last7Days: { date: string; completed: boolean }[];
  createdAt: string;
}

export interface JournalEntry {
  id: number;
  userId: number;
  title: string;
  content: string;
  gratitude: string;
  tomorrowGoal: string;
  mood: number;
  createdAt: string;
}

// ========================================================
// HUMAN-SUPERVISED AUTONOMOUS AI AGENT (OPERATIONAL ENGINE)
// ========================================================
export type SensitivityCategory =
  | 'safe_autonomous'
  | 'financial'
  | 'security'
  | 'sensitive_access';

export type AgentToolName =
  | 'analyze_cognitive_profile'
  | 'recall_and_update_memory'
  | 'create_targeted_flashcards'
  | 'create_habit_routine'
  | 'log_autonomous_focus_plan'
  | 'rebalance_leitner_queue'
  | 'scan_and_repair_database'
  | 'synthesize_and_verify_code'
  | 'gated_financial_transaction'
  | 'gated_security_rotation'
  | 'gated_sensitive_export'
  | 'gated_destructive_cleanup';

export type AgentStepStatus =
  | 'pending'
  | 'running'
  | 'completed'
  | 'self_healed'
  | 'awaiting_approval'
  | 'rejected'
  | 'halted'
  | 'failed';

export interface AgentPlanStep {
  id: string;
  order: number;
  tool: AgentToolName;
  title: string;
  detail: string;
  category: SensitivityCategory;
  status: AgentStepStatus;
  toolParams?: Record<string, unknown>;
  outputLog?: string;
  sideEffectSummary?: string;
  errorDetail?: string;
  recoveryApplied?: string;
  durationMs?: number;
  executedAt?: string;
}

export type AgentMissionStatus =
  | 'running'
  | 'completed_autonomously'
  | 'paused_for_approval'
  | 'approved_and_completed'
  | 'rejected_by_human'
  | 'halted_by_emergency'
  | 'failed';

export interface AgentMission {
  id: number;
  goal: string;
  summary: string;
  status: AgentMissionStatus;
  progressPercent: number;
  completedSteps: number;
  totalSteps: number;
  steps: AgentPlanStep[];
  sideEffects: string[];
  memoriesUsed: string[];
  generatedCode?: string;
  testResult?: string;
  totalDurationMs: number;
  createdAt: string;
  updatedAt: string;
}

export interface AgentApprovalItem {
  id: number;
  missionId: number | null;
  stepId?: string;
  tool?: AgentToolName;
  payload?: Record<string, unknown>;
  title: string;
  description: string;
  category: 'financial' | 'security' | 'sensitive_access';
  impactLabel: string;
  proposedAction: string;
  status: 'pending' | 'approved' | 'rejected' | 'halted';
  executedResult?: string | null;
  decidedAt?: string | null;
  createdAt: string;
}

export type DiagnosticCheckType =
  | 'db_indexes'
  | 'data_anomalies'
  | 'leitner_backlog'
  | 'activity_sync'
  | 'runtime_fault';

export interface AgentDiagnosticIssue {
  id: number;
  checkType: DiagnosticCheckType;
  module: string;
  severity: 'high' | 'medium' | 'low';
  title: string;
  symptom: string;
  rootCause: string;
  status: 'detected' | 'patched_and_tested';
  affectedRecordsCount: number;
  repairedRecordsCount: number;
  verified: boolean;
  proposedPatch: string;
  testOutput: string;
  detectedAt: string;
  fixedAt?: string | null;
}

export interface AgentAutomationTask {
  id: number;
  code: 'health_guard' | 'adaptive_coach' | 'leitner_optimizer' | 'integrity_sync';
  title: string;
  scheduleLabel: string;
  category: string;
  enabled: boolean;
  runCount: number;
  lastRunAt: string | null;
  lastResult: string;
}

export type AgentMemoryCategory =
  | 'user_preference'
  | 'cognitive_insight'
  | 'learned_rule'
  | 'execution_fact'
  | 'error_resolution';

export interface AgentMemoryItem {
  id: number;
  key: string;
  category: AgentMemoryCategory;
  content: string;
  importance: number;
  pinned: boolean;
  recallCount: number;
  source: string;
  createdAt: string;
  updatedAt: string;
}

export interface EmergencyStopState {
  active: boolean;
  reason: string | null;
  triggeredAt: string | null;
  triggeredBy: 'human_owner' | 'safety_watchdog' | null;
  haltedMissionsCount: number;
}

export interface ApprovedFinancialEntry {
  id: string;
  amountToman: number;
  description: string;
  approvedAt: string;
}

export interface ExportedDataSnapshot {
  id: string;
  bytesSize: number;
  recordsExported: number;
  summary: string;
  createdAt: string;
}

export interface AgentRuntimeTelemetry {
  realDbMutationsCount: number;
  selfHealedErrorsCount: number;
  securityKeyVersion: number;
  lastRotatedFingerprint: string;
  approvedFinancialLedger: ApprovedFinancialEntry[];
  exportedSnapshots: ExportedDataSnapshot[];
  lastHealthScanAt: string | null;
}

export interface AgentPolicySettings {
  autonomyMode: 'supervised_autonomous';
  autoFixBugs: boolean;
  autoRunTests: boolean;
  autoRoutineTasks: boolean;
  requireApprovalFinancial: boolean;
  requireApprovalSecurity: boolean;
  requireApprovalSensitiveAccess: boolean;
  maxAutonomousSpendToman: number;
}

export interface AgentAuditEntry {
  id: number;
  actor: 'agent_autonomous' | 'human_supervisor' | 'emergency_killswitch';
  actionType: string;
  message: string;
  createdAt: string;
}

export interface AgentProgressReport {
  totalMissions: number;
  completedAutonomously: number;
  approvedAndCompleted: number;
  pausedForApproval: number;
  rejectedByOwner: number;
  haltedByEmergency: number;
  totalStepsExecuted: number;
  autonomyRatePercent: number;
  selfHealedErrorsCount: number;
  openDiagnosticsCount: number;
  resolvedDiagnosticsCount: number;
  persistentMemoriesCount: number;
  realDbMutationsCount: number;
  securityKeyVersion: number;
  approvedFinancialLedgerTotalToman: number;
  exportedSnapshotsCount: number;
  emergencyStopActive: boolean;
  weakestCognitiveDomain: string;
  recommendedNextAction: string;
  generatedAt: string;
}

export interface AgentSystemState {
  policy: AgentPolicySettings;
  emergencyStop: EmergencyStopState;
  telemetry: AgentRuntimeTelemetry;
  memories: AgentMemoryItem[];
  missions: AgentMission[];
  approvals: AgentApprovalItem[];
  diagnostics: AgentDiagnosticIssue[];
  automations: AgentAutomationTask[];
  auditLogs: AgentAuditEntry[];
}

export type AppTab =
  | 'agent'
  | 'dashboard'
  | 'games'
  | 'focus'
  | 'study'
  | 'growth'
  | 'leaderboard';
