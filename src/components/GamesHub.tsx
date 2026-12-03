import React, { useEffect, useRef, useState } from 'react';
import {
  Brain,
  Trophy,
  RotateCcw,
  ArrowRight,
  Volume2,
  VolumeX,
  Sparkles,
  Heart,
  Timer,
  CheckCircle2,
  XCircle,
  Play,
} from 'lucide-react';
import type {
  GameStatsSummary,
  GameType,
  UserProfile,
} from '../../shared/types';
import {
  GAME_META,
  formatNumber,
  formatTimer,
  toPersianDigits,
} from '../utils/format';
import { playFeedbackTone, playSequencePadTone } from '../utils/sound';
import { apiRequest } from '../api/client';

interface GamesHubProps {
  summaries: GameStatsSummary[];
  soundEnabled: boolean;
  onToggleSound: () => void;
  onScoreSaved: (updatedUser: UserProfile) => void;
  darkMode: boolean;
}

interface FinishedResult {
  gameType: GameType;
  score: number;
  accuracy: number;
  levelReached: number;
  durationSeconds: number;
  xpEarned?: number;
  isNewRecord?: boolean;
}

// ==========================================
// 1. MEMORY MATRIX GAME
// ==========================================
const MemoryMatrixArena: React.FC<{
  soundEnabled: boolean;
  darkMode: boolean;
  onFinish: (res: FinishedResult) => void;
}> = ({ soundEnabled, darkMode, onFinish }) => {
  const [level, setLevel] = useState(1);
  const [lives, setLives] = useState(3);
  const [score, setScore] = useState(0);
  const [phase, setPhase] = useState<'memorize' | 'recall' | 'feedback'>('memorize');
  const [targets, setTargets] = useState<number[]>([]);
  const [selected, setSelected] = useState<number[]>([]);
  const [wrongPicks, setWrongPicks] = useState<number[]>([]);
  const totalClicksRef = useRef(0);
  const correctClicksRef = useRef(0);
  const startTimeRef = useRef(Date.now());

  const gridSize = level <= 2 ? 3 : level <= 5 ? 4 : level <= 8 ? 5 : 6;
  const targetCount = Math.min(gridSize * gridSize - 2, level + 2);

  useEffect(() => {
    const totalCells = gridSize * gridSize;
    const pool = Array.from({ length: totalCells }, (_, i) => i);
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }
    const chosen = pool.slice(0, targetCount);
    setTargets(chosen);
    setSelected([]);
    setWrongPicks([]);
    setPhase('memorize');

    const memorizeMs = Math.max(1100, 1700 - level * 60);
    const timer = setTimeout(() => {
      setPhase('recall');
    }, memorizeMs);

    return () => clearTimeout(timer);
  }, [level, gridSize, targetCount]);

  const finishNow = (finalScore: number, finalLevel: number) => {
    const total = Math.max(1, totalClicksRef.current);
    const acc = Math.round((correctClicksRef.current / total) * 100);
    const dur = Math.max(5, Math.round((Date.now() - startTimeRef.current) / 1000));
    onFinish({
      gameType: 'memory_matrix',
      score: finalScore,
      accuracy: acc,
      levelReached: finalLevel,
      durationSeconds: dur,
    });
  };

  const handleCellClick = (idx: number) => {
    if (phase !== 'recall') return;
    if (selected.includes(idx) || wrongPicks.includes(idx)) return;

    totalClicksRef.current += 1;

    if (targets.includes(idx)) {
      correctClicksRef.current += 1;
      playFeedbackTone('correct', soundEnabled);
      const nextSelected = [...selected, idx];
      setSelected(nextSelected);

      if (nextSelected.length === targets.length) {
        setPhase('feedback');
        const roundBonus = level * 45 + (wrongPicks.length === 0 ? 40 : 10);
        const updatedScore = score + roundBonus;
        setScore(updatedScore);
        playFeedbackTone('levelup', soundEnabled);
        setTimeout(() => {
          if (level >= 12) {
            finishNow(updatedScore, level);
          } else {
            setLevel((l) => l + 1);
          }
        }, 650);
      }
    } else {
      playFeedbackTone('wrong', soundEnabled);
      const nextWrong = [...wrongPicks, idx];
      setWrongPicks(nextWrong);
      if (nextWrong.length >= 2) {
        const nextLives = lives - 1;
        setLives(nextLives);
        setPhase('feedback');
        setTimeout(() => {
          if (nextLives <= 0) {
            finishNow(score, level);
          } else {
            // Replay level with fresh pattern
            setTargets([]);
            setLevel((l) => l); // trigger reset via manual state bump
            // Force pattern refresh by toggling phase cleanly:
            const totalCells = gridSize * gridSize;
            const pool = Array.from({ length: totalCells }, (_, i) => i).sort(
              () => Math.random() - 0.5
            );
            setTargets(pool.slice(0, targetCount));
            setSelected([]);
            setWrongPicks([]);
            setPhase('memorize');
            setTimeout(() => setPhase('recall'), 1400);
          }
        }, 750);
      }
    }
  };

  return (
    <div className="max-w-lg mx-auto space-y-6 text-center">
      <div className="flex items-center justify-between px-4 py-3 rounded-2xl bg-indigo-500/10 border border-indigo-500/20 text-sm">
        <div className="font-bold">
          مرحله: <span className="text-indigo-400">{toPersianDigits(level)}</span>
        </div>
        <div className="font-black text-base text-indigo-400">
          {formatNumber(score)} امتیاز
        </div>
        <div className="flex items-center gap-1 text-rose-400">
          {Array.from({ length: 3 }).map((_, i) => (
            <Heart
              key={i}
              className={`w-4 h-4 ${i < lives ? 'fill-rose-500 text-rose-500' : 'opacity-25'}`}
            />
          ))}
        </div>
      </div>

      <div className="text-sm font-semibold">
        {phase === 'memorize' && (
          <span className="text-amber-400">
            الگوی خانه‌های روشن ({toPersianDigits(targetCount)} خانه) را به خاطر بسپارید...
          </span>
        )}
        {phase === 'recall' && (
          <span className="text-emerald-400">
            حالا خانه‌های روشن‌شده را انتخاب کنید ({toPersianDigits(selected.length)} از{' '}
            {toPersianDigits(targetCount)})
          </span>
        )}
        {phase === 'feedback' && (
          <span className="text-indigo-400">آماده‌سازی مرحله بعد...</span>
        )}
      </div>

      <div
        className="grid gap-2.5 mx-auto p-4 rounded-3xl border border-slate-800 bg-slate-950/70"
        style={{
          gridTemplateColumns: `repeat(${gridSize}, minmax(0, 1fr))`,
          maxWidth: '360px',
        }}
      >
        {Array.from({ length: gridSize * gridSize }).map((_, idx) => {
          const isTarget = targets.includes(idx);
          const isPicked = selected.includes(idx);
          const isWrong = wrongPicks.includes(idx);
          const showTarget =
            (phase === 'memorize' && isTarget) ||
            (phase === 'feedback' && isTarget);

          return (
            <button
              key={idx}
              type="button"
              onClick={() => handleCellClick(idx)}
              disabled={phase !== 'recall'}
              className={`aspect-square rounded-xl transition-all duration-200 cursor-pointer ${
                isPicked
                  ? 'bg-emerald-500 shadow-lg shadow-emerald-500/40 scale-95'
                  : isWrong
                  ? 'bg-rose-500/90 scale-95'
                  : showTarget
                  ? 'bg-indigo-500 shadow-lg shadow-indigo-500/50'
                  : darkMode
                  ? 'bg-slate-800 hover:bg-slate-700'
                  : 'bg-slate-200 hover:bg-slate-300'
              }`}
              aria-label={`خانه ${idx + 1}`}
            />
          );
        })}
      </div>
    </div>
  );
};

// ==========================================
// 2. COLOR STROOP GAME
// ==========================================
const STROOP_COLORS = [
  { id: 'red', label: 'قرمز', hex: '#ef4444' },
  { id: 'blue', label: 'آبی', hex: '#3b82f6' },
  { id: 'green', label: 'سبز', hex: '#10b981' },
  { id: 'yellow', label: 'زرد', hex: '#eab308' },
  { id: 'purple', label: 'بنفش', hex: '#a855f7' },
];

const ColorStroopArena: React.FC<{
  soundEnabled: boolean;
  onFinish: (res: FinishedResult) => void;
}> = ({ soundEnabled, onFinish }) => {
  const DURATION = 45;
  const [timeLeft, setTimeLeft] = useState(DURATION);
  const [score, setScore] = useState(0);
  const [streak, setStreak] = useState(0);
  const [wordIdx, setWordIdx] = useState(0);
  const [inkIdx, setInkIdx] = useState(1);
  const [rule, setRule] = useState<'ink' | 'meaning'>('ink');

  const statsRef = useRef({ total: 0, correct: 0, score: 0, maxStreak: 0 });

  const nextPrompt = () => {
    const w = Math.floor(Math.random() * STROOP_COLORS.length);
    let ink = Math.floor(Math.random() * STROOP_COLORS.length);
    if (Math.random() < 0.75 && ink === w) {
      ink = (w + 1 + Math.floor(Math.random() * (STROOP_COLORS.length - 1))) % STROOP_COLORS.length;
    }
    setWordIdx(w);
    setInkIdx(ink);
    setRule(Math.random() < 0.65 ? 'ink' : 'meaning');
  };

  useEffect(() => {
    nextPrompt();
  }, []);

  useEffect(() => {
    if (timeLeft <= 0) {
      const { total, correct, score: finalScore, maxStreak } = statsRef.current;
      const acc = total > 0 ? Math.round((correct / total) * 100) : 100;
      onFinish({
        gameType: 'color_stroop',
        score: finalScore,
        accuracy: acc,
        levelReached: Math.max(1, Math.floor(maxStreak / 3) + 1),
        durationSeconds: DURATION,
      });
      return;
    }
    const id = setTimeout(() => setTimeLeft((t) => t - 1), 1000);
    return () => clearTimeout(id);
  }, [timeLeft, onFinish]);

  const handleAnswer = (chosenIdx: number) => {
    if (timeLeft <= 0) return;
    const expectedIdx = rule === 'ink' ? inkIdx : wordIdx;
    statsRef.current.total += 1;

    if (chosenIdx === expectedIdx) {
      playFeedbackTone('correct', soundEnabled);
      statsRef.current.correct += 1;
      const nextStreak = streak + 1;
      setStreak(nextStreak);
      statsRef.current.maxStreak = Math.max(statsRef.current.maxStreak, nextStreak);
      const pts = 35 + Math.min(40, nextStreak * 5);
      statsRef.current.score += pts;
      setScore(statsRef.current.score);
    } else {
      playFeedbackTone('wrong', soundEnabled);
      setStreak(0);
      statsRef.current.score = Math.max(0, statsRef.current.score - 15);
      setScore(statsRef.current.score);
    }
    nextPrompt();
  };

  return (
    <div className="max-w-lg mx-auto space-y-6 text-center">
      <div className="flex items-center justify-between px-4 py-3 rounded-2xl bg-rose-500/10 border border-rose-500/20 text-sm">
        <div className="flex items-center gap-1.5 font-bold text-rose-400">
          <Timer className="w-4 h-4" />
          <span>{formatTimer(timeLeft)}</span>
        </div>
        <div className="font-black text-base text-amber-400">
          {formatNumber(score)} امتیاز
        </div>
        <div className="text-xs font-bold text-emerald-400">
          زنجیره: ×{toPersianDigits(streak)}
        </div>
      </div>

      <div
        className={`py-2.5 px-4 rounded-xl font-bold text-sm inline-block border ${
          rule === 'ink'
            ? 'bg-indigo-500/20 border-indigo-500/40 text-indigo-300'
            : 'bg-amber-500/20 border-amber-500/40 text-amber-300'
        }`}
      >
        {rule === 'ink'
          ? '🎨 قانون فعلی: رنگِ ظاهری نوشته (جوهر) را انتخاب کن!'
          : '📖 قانون فعلی: معنای کلمه نوشته‌شده را انتخاب کن!'}
      </div>

      <div className="py-12 rounded-3xl bg-slate-950 border border-slate-800 shadow-inner">
        <span
          style={{ color: STROOP_COLORS[inkIdx].hex }}
          className="text-5xl md:text-6xl font-black select-none tracking-wide"
        >
          {STROOP_COLORS[wordIdx].label}
        </span>
      </div>

      <div className="grid grid-cols-5 gap-2.5">
        {STROOP_COLORS.map((c, idx) => (
          <button
            key={c.id}
            type="button"
            onClick={() => handleAnswer(idx)}
            className="py-3.5 px-2 rounded-2xl font-bold text-sm text-white shadow-md hover:scale-105 active:scale-95 transition-transform cursor-pointer"
            style={{ backgroundColor: c.hex }}
          >
            {c.label}
          </button>
        ))}
      </div>
    </div>
  );
};

// ==========================================
// 3. SPEED MATH GAME
// ==========================================
interface MathProblem {
  expression: string;
  answer: number;
  options: number[];
}

function generateMathProblem(level: number): MathProblem {
  const mode =
    level <= 2
      ? Math.floor(Math.random() * 2)
      : Math.floor(Math.random() * 4);

  let expression = '';
  let answer = 0;

  if (mode === 0) {
    const a = 12 + Math.floor(Math.random() * (level * 12));
    const b = 9 + Math.floor(Math.random() * (level * 10));
    answer = a + b;
    expression = `${a} + ${b} = ؟`;
  } else if (mode === 1) {
    const b = 8 + Math.floor(Math.random() * (level * 9));
    answer = 7 + Math.floor(Math.random() * (level * 10));
    const a = answer + b;
    expression = `${a} − ${b} = ؟`;
  } else if (mode === 2) {
    const a = 3 + Math.floor(Math.random() * Math.min(12, 4 + level));
    const b = 4 + Math.floor(Math.random() * Math.min(12, 5 + level));
    answer = a * b;
    expression = `${a} × ${b} = ؟`;
  } else {
    // Missing operand equation!
    const a = 4 + Math.floor(Math.random() * 9);
    answer = 3 + Math.floor(Math.random() * 11);
    const prod = a * answer;
    expression = `؟ × ${a} = ${prod}`;
  }

  const opts = new Set<number>([answer]);
  while (opts.size < 4) {
    const delta = (Math.floor(Math.random() * 7) + 1) * (Math.random() < 0.5 ? 1 : -1);
    const candidate = Math.max(1, answer + delta);
    opts.add(candidate);
  }
  const shuffled = Array.from(opts).sort(() => Math.random() - 0.5);
  return { expression, answer, options: shuffled };
}

const SpeedMathArena: React.FC<{
  soundEnabled: boolean;
  darkMode: boolean;
  onFinish: (res: FinishedResult) => void;
}> = ({ soundEnabled, darkMode, onFinish }) => {
  const DURATION = 60;
  const [timeLeft, setTimeLeft] = useState(DURATION);
  const [score, setScore] = useState(0);
  const [combo, setCombo] = useState(0);
  const [problem, setProblem] = useState<MathProblem>(() => generateMathProblem(1));

  const statsRef = useRef({ total: 0, correct: 0, score: 0, level: 1 });

  useEffect(() => {
    if (timeLeft <= 0) {
      const { total, correct, score: finalScore, level } = statsRef.current;
      const acc = total > 0 ? Math.round((correct / total) * 100) : 100;
      onFinish({
        gameType: 'speed_math',
        score: finalScore,
        accuracy: acc,
        levelReached: level,
        durationSeconds: DURATION,
      });
      return;
    }
    const id = setTimeout(() => setTimeLeft((t) => t - 1), 1000);
    return () => clearTimeout(id);
  }, [timeLeft, onFinish]);

  const chooseOption = (val: number) => {
    if (timeLeft <= 0) return;
    statsRef.current.total += 1;

    if (val === problem.answer) {
      playFeedbackTone('correct', soundEnabled);
      statsRef.current.correct += 1;
      const nextCombo = combo + 1;
      setCombo(nextCombo);
      const nextLevel = Math.min(10, 1 + Math.floor(statsRef.current.correct / 4));
      statsRef.current.level = nextLevel;
      const multiplier = Math.min(4, 1 + Math.floor(nextCombo / 4));
      statsRef.current.score += 30 * multiplier;
      setScore(statsRef.current.score);
      setProblem(generateMathProblem(nextLevel));
    } else {
      playFeedbackTone('wrong', soundEnabled);
      setCombo(0);
      statsRef.current.score = Math.max(0, statsRef.current.score - 15);
      setScore(statsRef.current.score);
      setProblem(generateMathProblem(statsRef.current.level));
    }
  };

  return (
    <div className="max-w-lg mx-auto space-y-6 text-center">
      <div className="flex items-center justify-between px-4 py-3 rounded-2xl bg-emerald-500/10 border border-emerald-500/20 text-sm">
        <div className="flex items-center gap-1.5 font-bold text-emerald-400">
          <Timer className="w-4 h-4" />
          <span>{formatTimer(timeLeft)}</span>
        </div>
        <div className="font-black text-base text-emerald-400">
          {formatNumber(score)} امتیاز
        </div>
        <div className="text-xs font-bold text-amber-400">
          ضریب کومبو: ×{toPersianDigits(Math.min(4, 1 + Math.floor(combo / 4)))}
        </div>
      </div>

      <div className="py-10 px-6 rounded-3xl bg-slate-950 border border-slate-800">
        <div
          dir="ltr"
          className="text-4xl md:text-5xl font-black text-white tracking-wider"
        >
          {toPersianDigits(problem.expression)}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3">
        {problem.options.map((opt) => (
          <button
            key={opt}
            type="button"
            onClick={() => chooseOption(opt)}
            className={`py-4 rounded-2xl text-2xl font-black border transition-all cursor-pointer hover:scale-[1.02] active:scale-95 ${
              darkMode
                ? 'bg-slate-900 border-slate-700 hover:border-emerald-500 text-white'
                : 'bg-white border-slate-300 hover:border-emerald-500 text-slate-900 shadow-sm'
            }`}
          >
            {toPersianDigits(opt)}
          </button>
        ))}
      </div>
    </div>
  );
};

// ==========================================
// 4. N-BACK WORKING MEMORY GAME
// ==========================================
const NBACK_SYMBOLS = ['◆', '▲', '●', '★', '■', '✦'];

const NBackArena: React.FC<{
  soundEnabled: boolean;
  darkMode: boolean;
  onFinish: (res: FinishedResult) => void;
}> = ({ soundEnabled, darkMode, onFinish }) => {
  const TOTAL_STEPS = 20;
  const [nStep, setNStep] = useState<number | null>(null);
  const [sequence, setSequence] = useState<string[]>([]);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [answered, setAnswered] = useState(false);
  const [feedback, setFeedback] = useState<'ok' | 'err' | null>(null);
  const [score, setScore] = useState(0);

  const statsRef = useRef({ total: 0, correct: 0, score: 0, startMs: Date.now() });

  const startWithN = (n: number) => {
    const seq: string[] = [];
    for (let i = 0; i < TOTAL_STEPS; i++) {
      if (i >= n && Math.random() < 0.42) {
        seq.push(seq[i - n]);
      } else {
        seq.push(NBACK_SYMBOLS[Math.floor(Math.random() * NBACK_SYMBOLS.length)]);
      }
    }
    statsRef.current = { total: 0, correct: 0, score: 0, startMs: Date.now() };
    setSequence(seq);
    setCurrentIndex(0);
    setAnswered(false);
    setFeedback(null);
    setScore(0);
    setNStep(n);
  };

  useEffect(() => {
    if (nStep === null || sequence.length === 0) return;
    if (currentIndex < nStep) {
      const t = setTimeout(() => {
        setCurrentIndex((idx) => idx + 1);
      }, 1500);
      return () => clearTimeout(t);
    }
  }, [nStep, currentIndex, sequence]);

  const submitChoice = (userSaysMatch: boolean) => {
    if (nStep === null || answered || currentIndex < nStep) return;
    setAnswered(true);

    const actualMatch = sequence[currentIndex] === sequence[currentIndex - nStep];
    statsRef.current.total += 1;

    if (userSaysMatch === actualMatch) {
      playFeedbackTone('correct', soundEnabled);
      statsRef.current.correct += 1;
      const pts = 45 * nStep;
      statsRef.current.score += pts;
      setScore(statsRef.current.score);
      setFeedback('ok');
    } else {
      playFeedbackTone('wrong', soundEnabled);
      setFeedback('err');
    }

    setTimeout(() => {
      if (currentIndex + 1 >= TOTAL_STEPS) {
        const { total, correct, score: finalScore, startMs } = statsRef.current;
        const acc = total > 0 ? Math.round((correct / total) * 100) : 100;
        onFinish({
          gameType: 'n_back',
          score: finalScore,
          accuracy: acc,
          levelReached: nStep,
          durationSeconds: Math.max(10, Math.round((Date.now() - startMs) / 1000)),
        });
      } else {
        setAnswered(false);
        setFeedback(null);
        setCurrentIndex((idx) => idx + 1);
      }
    }, 650);
  };

  if (nStep === null) {
    return (
      <div className="max-w-md mx-auto text-center space-y-5 py-4">
        <h4 className="text-lg font-extrabold">سطح حافظه کاری N-Back را انتخاب کنید</h4>
        <p className="text-xs text-slate-400 leading-relaxed">
          در هر مرحله بررسی کنید آیا نماد فعلی با نمادی که دقیقاً <b>N مرحله قبل</b> دیدید یکسان است یا نه.
        </p>
        <div className="grid grid-cols-3 gap-3">
          {[1, 2, 3].map((n) => (
            <button
              key={n}
              type="button"
              onClick={() => startWithN(n)}
              className="p-4 rounded-2xl bg-cyan-500/15 border border-cyan-500/30 hover:bg-cyan-500/25 transition-all cursor-pointer"
            >
              <div className="text-xl font-black text-cyan-400">
                {toPersianDigits(n)}-Back
              </div>
              <div className="text-[11px] text-slate-400 mt-1">
                ضریب امتیاز ×{toPersianDigits(n)}
              </div>
            </button>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-lg mx-auto space-y-6 text-center">
      <div className="flex items-center justify-between px-4 py-3 rounded-2xl bg-cyan-500/10 border border-cyan-500/20 text-sm">
        <div className="font-bold text-cyan-400">
          گام {toPersianDigits(currentIndex + 1)} از {toPersianDigits(TOTAL_STEPS)}
        </div>
        <div className="font-black text-base text-cyan-400">
          {formatNumber(score)} امتیاز
        </div>
        <div className="text-xs font-bold">سطح {toPersianDigits(nStep)}-Back</div>
      </div>

      <div className="py-12 rounded-3xl bg-slate-950 border border-slate-800 relative">
        <div className="text-7xl font-black text-cyan-400 select-none">
          {sequence[currentIndex]}
        </div>
        {feedback && (
          <div className="mt-3 inline-flex items-center gap-1.5 text-xs font-bold">
            {feedback === 'ok' ? (
              <span className="text-emerald-400 flex items-center gap-1">
                <CheckCircle2 className="w-4 h-4" /> عالی! تشخیص درست
              </span>
            ) : (
              <span className="text-rose-400 flex items-center gap-1">
                <XCircle className="w-4 h-4" /> اشتباه بود
              </span>
            )}
          </div>
        )}
      </div>

      {currentIndex < nStep ? (
        <div className="py-4 text-sm font-bold text-amber-400">
          این نمادهای اولیه را به خاطر بسپارید...
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-4">
          <button
            type="button"
            disabled={answered}
            onClick={() => submitChoice(true)}
            className="py-4 rounded-2xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-sm cursor-pointer disabled:opacity-50"
          >
            یکسان با {toPersianDigits(nStep)} گام قبل ✓
          </button>
          <button
            type="button"
            disabled={answered}
            onClick={() => submitChoice(false)}
            className={`py-4 rounded-2xl font-bold text-sm border cursor-pointer disabled:opacity-50 ${
              darkMode
                ? 'bg-slate-800 border-slate-700 text-slate-200 hover:bg-slate-700'
                : 'bg-slate-200 border-slate-300 text-slate-900 hover:bg-slate-300'
            }`}
          >
            متفاوت است ✕
          </button>
        </div>
      )}
    </div>
  );
};

// ==========================================
// 5. SCHULTE TABLE 5x5 GAME
// ==========================================
const SchulteTableArena: React.FC<{
  soundEnabled: boolean;
  darkMode: boolean;
  onFinish: (res: FinishedResult) => void;
}> = ({ soundEnabled, darkMode, onFinish }) => {
  const [numbers] = useState<number[]>(() =>
    Array.from({ length: 25 }, (_, i) => i + 1).sort(() => Math.random() - 0.5)
  );
  const [nextNum, setNextNum] = useState(1);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [mistakes, setMistakes] = useState(0);
  const startMsRef = useRef(Date.now());

  useEffect(() => {
    const id = setInterval(() => {
      setElapsedSec(Math.floor((Date.now() - startMsRef.current) / 1000));
    }, 250);
    return () => clearInterval(id);
  }, []);

  const handleCellTap = (n: number) => {
    if (n === nextNum) {
      playFeedbackTone('correct', soundEnabled);
      if (n === 25) {
        playFeedbackTone('complete', soundEnabled);
        const durationSec = Math.max(
          5,
          Math.round((Date.now() - startMsRef.current) / 1000)
        );
        const totalClicks = 25 + mistakes;
        const acc = Math.round((25 / totalClicks) * 100);
        // Fast completion under 25s -> ~1000+ pts
        const computedScore = Math.max(
          250,
          Math.round(1350 - durationSec * 14 - mistakes * 35)
        );
        onFinish({
          gameType: 'schulte_table',
          score: computedScore,
          accuracy: acc,
          levelReached: durationSec <= 25 ? 6 : durationSec <= 35 ? 5 : 4,
          durationSeconds: durationSec,
        });
      } else {
        setNextNum((x) => x + 1);
      }
    } else if (n > nextNum) {
      playFeedbackTone('wrong', soundEnabled);
      setMistakes((m) => m + 1);
    }
  };

  return (
    <div className="max-w-md mx-auto space-y-5 text-center">
      <div className="flex items-center justify-between px-4 py-3 rounded-2xl bg-amber-500/10 border border-amber-500/20 text-sm">
        <div className="font-bold">
          عدد بعدی:{' '}
          <span className="text-xl font-black text-amber-400 mr-1">
            {toPersianDigits(nextNum)}
          </span>
        </div>
        <div className="font-bold text-amber-400">
          زمان: {formatTimer(elapsedSec)}
        </div>
        <div className="text-xs text-rose-400">
          خطا: {toPersianDigits(mistakes)}
        </div>
      </div>

      <p className="text-xs text-slate-400">
        سعی کنید نگاهتان را روی نقطه مرکزی نگه دارید و با دید پیرامونی اعداد ۱ تا ۲۵ را به ترتیب لمس کنید.
      </p>

      <div className="relative grid grid-cols-5 gap-2 p-3 rounded-3xl bg-slate-950 border border-slate-800 max-w-[360px] mx-auto">
        {numbers.map((num) => {
          const done = num < nextNum;
          return (
            <button
              key={num}
              type="button"
              onClick={() => handleCellTap(num)}
              className={`aspect-square rounded-xl text-lg md:text-xl font-black transition-all cursor-pointer flex items-center justify-center relative ${
                done
                  ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 opacity-55'
                  : darkMode
                  ? 'bg-slate-900 hover:bg-slate-800 text-slate-100 border border-slate-800'
                  : 'bg-slate-100 hover:bg-slate-200 text-slate-900 border border-slate-300'
              }`}
            >
              {toPersianDigits(num)}
            </button>
          );
        })}
        {/* Subtle center fixation point */}
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <div className="w-2.5 h-2.5 rounded-full bg-amber-400/70 ring-4 ring-amber-400/20" />
        </div>
      </div>
    </div>
  );
};

// ==========================================
// 6. SEQUENCE RECALL (SIMON AUDIO-VISUAL) GAME
// ==========================================
const SEQUENCE_PADS = [
  { id: 0, label: 'دو', activeBg: 'bg-rose-500 shadow-rose-500/60', baseBg: 'bg-rose-500/20 border-rose-500/40' },
  { id: 1, label: 'رِ', activeBg: 'bg-amber-400 shadow-amber-400/60', baseBg: 'bg-amber-400/20 border-amber-400/40' },
  { id: 2, label: 'می', activeBg: 'bg-emerald-500 shadow-emerald-500/60', baseBg: 'bg-emerald-500/20 border-emerald-500/40' },
  { id: 3, label: 'سل', activeBg: 'bg-cyan-500 shadow-cyan-500/60', baseBg: 'bg-cyan-500/20 border-cyan-500/40' },
  { id: 4, label: 'لا', activeBg: 'bg-indigo-500 shadow-indigo-500/60', baseBg: 'bg-indigo-500/20 border-indigo-500/40' },
  { id: 5, label: 'سی', activeBg: 'bg-fuchsia-500 shadow-fuchsia-500/60', baseBg: 'bg-fuchsia-500/20 border-fuchsia-500/40' },
];

const SequenceRecallArena: React.FC<{
  soundEnabled: boolean;
  onFinish: (res: FinishedResult) => void;
}> = ({ soundEnabled, onFinish }) => {
  const [sequence, setSequence] = useState<number[]>(() => [
    Math.floor(Math.random() * 6),
    Math.floor(Math.random() * 6),
    Math.floor(Math.random() * 6),
  ]);
  const [phase, setPhase] = useState<'playing_seq' | 'user_turn'>('playing_seq');
  const [litPad, setLitPad] = useState<number | null>(null);
  const [userStep, setUserStep] = useState(0);
  const [lives, setLives] = useState(2);
  const [score, setScore] = useState(0);
  const startMsRef = useRef(Date.now());
  const clicksRef = useRef({ total: 0, correct: 0 });

  useEffect(() => {
    let cancelled = false;
    setPhase('playing_seq');
    setUserStep(0);

    const runPlayback = async () => {
      await new Promise((r) => setTimeout(r, 450));
      for (let i = 0; i < sequence.length; i++) {
        if (cancelled) return;
        const pad = sequence[i];
        setLitPad(pad);
        playSequencePadTone(pad, soundEnabled);
        await new Promise((r) => setTimeout(r, 420));
        if (cancelled) return;
        setLitPad(null);
        await new Promise((r) => setTimeout(r, 170));
      }
      if (!cancelled) {
        setPhase('user_turn');
      }
    };

    runPlayback();
    return () => {
      cancelled = true;
    };
  }, [sequence]);

  const handlePadTap = (padId: number) => {
    if (phase !== 'user_turn') return;
    setLitPad(padId);
    setTimeout(() => setLitPad(null), 200);
    clicksRef.current.total += 1;

    if (padId === sequence[userStep]) {
      clicksRef.current.correct += 1;
      playSequencePadTone(padId, soundEnabled);
      if (userStep + 1 === sequence.length) {
        const nextScore = score + sequence.length * 45;
        setScore(nextScore);
        setPhase('playing_seq');
        setTimeout(() => {
          playFeedbackTone('levelup', soundEnabled);
          setSequence((prev) => [...prev, Math.floor(Math.random() * 6)]);
        }, 450);
      } else {
        setUserStep((s) => s + 1);
      }
    } else {
      playFeedbackTone('wrong', soundEnabled);
      const nextLives = lives - 1;
      setLives(nextLives);
      if (nextLives <= 0) {
        const acc = Math.round(
          (clicksRef.current.correct / Math.max(1, clicksRef.current.total)) * 100
        );
        const dur = Math.max(5, Math.round((Date.now() - startMsRef.current) / 1000));
        onFinish({
          gameType: 'sequence_recall',
          score,
          accuracy: acc,
          levelReached: Math.max(1, sequence.length - 2),
          durationSeconds: dur,
        });
      } else {
        // Replay same sequence once
        setSequence((prev) => [...prev]);
      }
    }
  };

  return (
    <div className="max-w-lg mx-auto space-y-6 text-center">
      <div className="flex items-center justify-between px-4 py-3 rounded-2xl bg-fuchsia-500/10 border border-fuchsia-500/20 text-sm">
        <div className="font-bold">
          طول دنباله:{' '}
          <span className="text-fuchsia-400">{toPersianDigits(sequence.length)}</span>
        </div>
        <div className="font-black text-base text-fuchsia-400">
          {formatNumber(score)} امتیاز
        </div>
        <div className="flex items-center gap-1 text-rose-400">
          {Array.from({ length: 2 }).map((_, i) => (
            <Heart
              key={i}
              className={`w-4 h-4 ${i < lives ? 'fill-rose-500 text-rose-500' : 'opacity-25'}`}
            />
          ))}
        </div>
      </div>

      <div className="text-sm font-semibold">
        {phase === 'playing_seq' ? (
          <span className="text-amber-400">
            به ترتیب روشن شدن پدها و نت‌ها دقت کنید...
          </span>
        ) : (
          <span className="text-emerald-400">
            نوبت شماست! دنباله را دقیقاً به ترتیب تکرار کنید ({toPersianDigits(userStep)} از{' '}
            {toPersianDigits(sequence.length)})
          </span>
        )}
      </div>

      <div className="grid grid-cols-3 gap-3.5 max-w-[360px] mx-auto p-4 rounded-3xl bg-slate-950 border border-slate-800">
        {SEQUENCE_PADS.map((pad) => {
          const isLit = litPad === pad.id;
          return (
            <button
              key={pad.id}
              type="button"
              disabled={phase !== 'user_turn'}
              onClick={() => handlePadTap(pad.id)}
              className={`aspect-square rounded-2xl border-2 font-black text-lg transition-all duration-150 cursor-pointer flex items-center justify-center ${
                isLit
                  ? `${pad.activeBg} text-white scale-105 shadow-xl border-white`
                  : `${pad.baseBg} text-slate-200 hover:opacity-90`
              }`}
            >
              {pad.label}
            </button>
          );
        })}
      </div>
    </div>
  );
};

// ==========================================
// MAIN GAMES HUB COMPONENT
// ==========================================
export const GamesHub: React.FC<GamesHubProps> = ({
  summaries,
  soundEnabled,
  onToggleSound,
  onScoreSaved,
  darkMode,
}) => {
  const [activeGame, setActiveGame] = useState<GameType | null>(null);
  const [sessionKey, setSessionKey] = useState(0);
  const [result, setResult] = useState<FinishedResult | null>(null);
  const [saving, setSaving] = useState(false);

  const summaryByType = new Map(summaries.map((s) => [s.gameType, s]));

  const handleGameComplete = async (res: FinishedResult) => {
    setResult(res);
    setSaving(true);
    try {
      const saved = await apiRequest<{
        id: number;
        xpEarned: number;
        isNewRecord: boolean;
        user: UserProfile;
      }>('/api/games/score', {
        method: 'POST',
        body: JSON.stringify({
          gameType: res.gameType,
          score: res.score,
          accuracy: res.accuracy,
          levelReached: res.levelReached,
          durationSeconds: res.durationSeconds,
        }),
      });
      setResult({
        ...res,
        xpEarned: saved.xpEarned,
        isNewRecord: saved.isNewRecord,
      });
      onScoreSaved(saved.user);
    } catch {
      // keep local result visible even if network hiccups
    } finally {
      setSaving(false);
    }
  };

  if (activeGame) {
    const meta = GAME_META[activeGame];
    return (
      <div
        className={`rounded-3xl p-6 md:p-8 border ${
          darkMode
            ? 'bg-slate-900/90 border-slate-800'
            : 'bg-white border-slate-200 shadow-sm'
        }`}
      >
        {/* Arena Header */}
        <div className="flex items-center justify-between pb-6 mb-6 border-b border-slate-800/60">
          <button
            type="button"
            onClick={() => {
              setActiveGame(null);
              setResult(null);
            }}
            className="inline-flex items-center gap-2 text-xs font-bold text-slate-400 hover:text-indigo-400 cursor-pointer"
          >
            <ArrowRight className="w-4 h-4" />
            <span>بازگشت به لیست بازی‌ها</span>
          </button>

          <div className="text-center">
            <h3 className="font-extrabold text-base md:text-lg">{meta.title}</h3>
            <span className="text-[11px] text-slate-400">{meta.domain}</span>
          </div>

          <button
            type="button"
            onClick={onToggleSound}
            className="p-2 rounded-xl bg-slate-800/60 text-slate-300 hover:text-white cursor-pointer"
            title="قطع / وصل افکت صوتی"
          >
            {soundEnabled ? (
              <Volume2 className="w-4 h-4 text-indigo-400" />
            ) : (
              <VolumeX className="w-4 h-4 text-slate-500" />
            )}
          </button>
        </div>

        {/* Result Screen or Active Game */}
        {result ? (
          <div className="max-w-md mx-auto text-center space-y-6 py-4">
            <div className="w-20 h-20 rounded-3xl bg-gradient-to-br from-indigo-500 to-cyan-500 mx-auto flex items-center justify-center shadow-lg shadow-indigo-500/30">
              <Trophy className="w-10 h-10 text-white" />
            </div>

            {result.isNewRecord && (
              <div className="inline-flex items-center gap-1.5 px-3.5 py-1 rounded-full bg-amber-500/20 border border-amber-500/40 text-amber-400 text-xs font-bold">
                <Sparkles className="w-3.5 h-3.5" />
                <span>رکورد شخصی جدید ثبت شد!</span>
              </div>
            )}

            <div>
              <h4 className="text-2xl font-black">پایان نوبت {meta.title}</h4>
              <p className="text-xs text-slate-400 mt-1">
                {saving
                  ? 'در حال ذخیره امتیاز در سرور...'
                  : `امتیاز شما ثبت شد و +${toPersianDigits(
                      result.xpEarned || 25
                    )} XP دریافت کردید`}
              </p>
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div className="p-4 rounded-2xl bg-slate-950/70 border border-slate-800">
                <div className="text-xs text-slate-400">امتیاز نهایی</div>
                <div className="text-xl font-black text-indigo-400 mt-1">
                  {formatNumber(result.score)}
                </div>
              </div>
              <div className="p-4 rounded-2xl bg-slate-950/70 border border-slate-800">
                <div className="text-xs text-slate-400">دقت پاسخ</div>
                <div className="text-xl font-black text-emerald-400 mt-1">
                  {toPersianDigits(result.accuracy)}٪
                </div>
              </div>
              <div className="p-4 rounded-2xl bg-slate-950/70 border border-slate-800">
                <div className="text-xs text-slate-400">سطح / زمان</div>
                <div className="text-xl font-black text-amber-400 mt-1">
                  {toPersianDigits(result.durationSeconds)} ثانیه
                </div>
              </div>
            </div>

            <div className="flex items-center justify-center gap-3 pt-2">
              <button
                type="button"
                onClick={() => {
                  setResult(null);
                  setSessionKey((k) => k + 1);
                }}
                className="px-5 py-3 rounded-2xl bg-indigo-600 hover:bg-indigo-500 text-white font-bold text-sm inline-flex items-center gap-2 cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" />
                <span>بازی مجدد</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setActiveGame(null);
                  setResult(null);
                }}
                className="px-5 py-3 rounded-2xl bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold text-sm cursor-pointer"
              >
                سایر بازی‌ها
              </button>
            </div>
          </div>
        ) : (
          <div key={sessionKey}>
            {activeGame === 'memory_matrix' && (
              <MemoryMatrixArena
                soundEnabled={soundEnabled}
                darkMode={darkMode}
                onFinish={handleGameComplete}
              />
            )}
            {activeGame === 'color_stroop' && (
              <ColorStroopArena
                soundEnabled={soundEnabled}
                onFinish={handleGameComplete}
              />
            )}
            {activeGame === 'speed_math' && (
              <SpeedMathArena
                soundEnabled={soundEnabled}
                darkMode={darkMode}
                onFinish={handleGameComplete}
              />
            )}
            {activeGame === 'n_back' && (
              <NBackArena
                soundEnabled={soundEnabled}
                darkMode={darkMode}
                onFinish={handleGameComplete}
              />
            )}
            {activeGame === 'schulte_table' && (
              <SchulteTableArena
                soundEnabled={soundEnabled}
                darkMode={darkMode}
                onFinish={handleGameComplete}
              />
            )}
            {activeGame === 'sequence_recall' && (
              <SequenceRecallArena
                soundEnabled={soundEnabled}
                onFinish={handleGameComplete}
              />
            )}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-black flex items-center gap-2.5">
            <Brain className="w-7 h-7 text-indigo-500" />
            <span>باشگاه مغز و بازی‌های شناختی</span>
          </h2>
          <p
            className={`text-xs md:text-sm mt-1 ${
              darkMode ? 'text-slate-400' : 'text-slate-600'
            }`}
          >
            ۶ تمرین علمی استاندارد برای تقویت حافظه فضایی و ترتیبی، مهار شناختی، چابکی ریاضی و سرعت ادراک بصری
          </p>
        </div>

        <button
          type="button"
          onClick={onToggleSound}
          className={`self-start px-3.5 py-2 rounded-xl border text-xs font-bold flex items-center gap-2 cursor-pointer ${
            darkMode
              ? 'bg-slate-900 border-slate-800 text-slate-300'
              : 'bg-white border-slate-200 text-slate-700'
          }`}
        >
          {soundEnabled ? (
            <>
              <Volume2 className="w-4 h-4 text-indigo-400" />
              <span>افکت صوتی فعال</span>
            </>
          ) : (
            <>
              <VolumeX className="w-4 h-4 text-slate-400" />
              <span>بی‌صدا</span>
            </>
          )}
        </button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
        {(Object.keys(GAME_META) as GameType[]).map((gt) => {
          const meta = GAME_META[gt];
          const stat = summaryByType.get(gt);
          return (
            <div
              key={gt}
              className={`rounded-3xl p-6 border flex flex-col justify-between transition-all hover:-translate-y-0.5 ${
                darkMode
                  ? 'bg-slate-900/85 border-slate-800 hover:border-indigo-500/40'
                  : 'bg-white border-slate-200 shadow-sm hover:border-indigo-400'
              }`}
            >
              <div>
                <div className="flex items-center justify-between gap-2 mb-4">
                  <span
                    className={`text-[11px] font-bold px-2.5 py-1 rounded-full border ${meta.badgeColor}`}
                  >
                    {meta.domain}
                  </span>
                  <span className="text-xs text-slate-400">
                    {toPersianDigits(stat?.playCount || 0)} نوبت بازی
                  </span>
                </div>

                <h3 className="text-lg font-extrabold">{meta.title}</h3>
                <p className="text-xs text-indigo-400 font-medium mt-0.5">
                  {meta.subtitle}
                </p>
                <p
                  className={`text-xs leading-relaxed mt-3 ${
                    darkMode ? 'text-slate-400' : 'text-slate-600'
                  }`}
                >
                  {meta.description}
                </p>
              </div>

              <div className="mt-6 pt-4 border-t border-slate-800/50 space-y-4">
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <div
                    className={`p-2.5 rounded-xl ${
                      darkMode ? 'bg-slate-950/70' : 'bg-slate-50'
                    }`}
                  >
                    <div className="text-slate-400 text-[11px]">بهترین رکورد</div>
                    <div className="font-black text-sm text-amber-400 mt-0.5">
                      {stat && stat.bestScore > 0
                        ? formatNumber(stat.bestScore)
                        : '—'}
                    </div>
                  </div>
                  <div
                    className={`p-2.5 rounded-xl ${
                      darkMode ? 'bg-slate-950/70' : 'bg-slate-50'
                    }`}
                  >
                    <div className="text-slate-400 text-[11px]">میانگین دقت</div>
                    <div className="font-black text-sm text-emerald-400 mt-0.5">
                      {stat && stat.playCount > 0
                        ? `${toPersianDigits(stat.avgAccuracy)}٪`
                        : '—'}
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setResult(null);
                    setSessionKey((k) => k + 1);
                    setActiveGame(gt);
                  }}
                  className={`w-full py-3 rounded-2xl bg-gradient-to-l ${meta.gradient} text-white font-bold text-sm flex items-center justify-center gap-2 shadow-md hover:opacity-95 transition-opacity cursor-pointer`}
                >
                  <Play className="w-4 h-4 fill-current" />
                  <span>شروع تمرین</span>
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
