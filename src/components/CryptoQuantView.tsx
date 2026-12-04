import React, { useCallback, useEffect, useState } from 'react';
import {
  TrendingUp,
  ShieldAlert,
  Calculator,
  History,
  Activity,
  Layers,
  Lock,
  Play,
  XCircle,
  RefreshCw,
} from 'lucide-react';
import type {
  CryptoPortfolioState,
  CryptoSymbol,
  FundamentalAndOnChainSnapshot,
  OhlcvCandle,
  PositionRiskCalculation,
  StrategyBacktestReport,
  TechnicalIndicatorsSnapshot,
} from '../../shared/types';
import { apiRequest } from '../api/client';
import { formatNumber, toPersianDigits } from '../utils/format';

interface CryptoQuantViewProps {
  darkMode: boolean;
  onOpenApprovalsGate: () => void;
}

const SYMBOLS: Array<{ id: CryptoSymbol; label: string }> = [
  { id: 'BTCUSDT', label: 'BTC / USDT (بیت‌کوین)' },
  { id: 'ETHUSDT', label: 'ETH / USDT (اتریوم)' },
  { id: 'SOLUSDT', label: 'SOL / USDT (سولانا)' },
  { id: 'TONUSDT', label: 'TON / USDT (تون‌کوین)' },
];

export const CryptoQuantView: React.FC<CryptoQuantViewProps> = ({
  darkMode,
  onOpenApprovalsGate,
}) => {
  const [symbol, setSymbol] = useState<CryptoSymbol>('BTCUSDT');
  const [candles, setCandles] = useState<OhlcvCandle[]>([]);
  const [technical, setTechnical] = useState<TechnicalIndicatorsSnapshot | null>(null);
  const [fundamental, setFundamental] =
    useState<FundamentalAndOnChainSnapshot | null>(null);
  const [backtest, setBacktest] = useState<StrategyBacktestReport | null>(null);
  const [portfolio, setPortfolio] = useState<CryptoPortfolioState | null>(null);
  const [dataSource, setDataSource] = useState<string>('offline_deterministic');
  const [loading, setLoading] = useState(true);
  const [banner, setBanner] = useState<string | null>(null);

  // Risk Calculator Form
  const [riskPct, setRiskPct] = useState('1.5');
  const [entryInput, setEntryInput] = useState('');
  const [stopInput, setStopInput] = useState('');
  const [tpInput, setTpInput] = useState('');
  const [riskResult, setRiskResult] = useState<PositionRiskCalculation | null>(null);

  // Backtest Strategy Selector
  const [btStrategy, setBtStrategy] = useState<
    'rsi_mean_reversion' | 'ema_crossover'
  >('rsi_mean_reversion');

  // Paper Trade Form
  const [paperSide, setPaperSide] = useState<'LONG' | 'SHORT'>('LONG');
  const [paperQty, setPaperQty] = useState('0.02');

  const loadOverview = useCallback(async (sym: CryptoSymbol) => {
    setLoading(true);
    try {
      const data = await apiRequest<{
        symbol: CryptoSymbol;
        dataSource?: string;
        candles: OhlcvCandle[];
        technical: TechnicalIndicatorsSnapshot;
        fundamental: FundamentalAndOnChainSnapshot;
        backtest: StrategyBacktestReport;
        portfolio: CryptoPortfolioState;
      }>(`/api/crypto/overview?symbol=${sym}`);
      setCandles(data.candles);
      if (data.dataSource) setDataSource(data.dataSource);
      setTechnical(data.technical);
      setFundamental(data.fundamental);
      setBacktest(data.backtest);
      setPortfolio(data.portfolio);

      const p = data.technical.lastPrice;
      setEntryInput(String(p));
      setStopInput(String(Math.round(p * 0.97 * 1000) / 1000));
      setTpInput(String(Math.round(p * 1.06 * 1000) / 1000));
      setPaperQty(sym === 'BTCUSDT' ? '0.01' : sym === 'ETHUSDT' ? '0.2' : '5');
    } catch (err) {
      setBanner(err instanceof Error ? err.message : 'خطا در بارگذاری تحلیل بازار');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadOverview(symbol);
  }, [symbol, loadOverview]);

  const handleCalculateRisk = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!portfolio) return;
    const res = await apiRequest<{ riskCalculation: PositionRiskCalculation }>(
      '/api/crypto/risk',
      {
        method: 'POST',
        body: JSON.stringify({
          accountBalanceUsdt: portfolio.cashBalanceUsdt,
          riskPercent: Number(riskPct),
          entryPrice: Number(entryInput),
          stopLossPrice: Number(stopInput),
          takeProfitPrice: Number(tpInput),
        }),
      }
    );
    setRiskResult(res.riskCalculation);
  };

  const handleRunBacktest = async (
    strat: 'rsi_mean_reversion' | 'ema_crossover'
  ) => {
    setBtStrategy(strat);
    const res = await apiRequest<{ backtest: StrategyBacktestReport }>(
      '/api/crypto/backtest',
      {
        method: 'POST',
        body: JSON.stringify({
          symbol,
          strategy: strat,
          initialEquityUsdt: 1000,
          feePercentPerSide: 0.25,
        }),
      }
    );
    setBacktest(res.backtest);
  };

  const handleOpenPaperTrade = async () => {
    if (!technical) return;
    try {
      const res = await apiRequest<{ portfolio: CryptoPortfolioState }>(
        '/api/crypto/paper/open',
        {
          method: 'POST',
          body: JSON.stringify({
            symbol,
            side: paperSide,
            entryPrice: technical.lastPrice,
            quantity: Number(paperQty),
            stopLoss: Number(stopInput) || null,
            takeProfit: Number(tpInput) || null,
          }),
        }
      );
      setPortfolio(res.portfolio);
      setBanner(
        `پوزیشن آزمایشی (${paperSide}) روی ${symbol} با موفقیت در قیمت ${technical.lastPrice} USDT باز شد.`
      );
    } catch (err) {
      setBanner(err instanceof Error ? err.message : 'خطا در باز کردن معامله آزمایشی');
    }
  };

  const handleClosePaperTrade = async (posId: string) => {
    if (!technical) return;
    try {
      const res = await apiRequest<{ portfolio: CryptoPortfolioState }>(
        '/api/crypto/paper/close',
        {
          method: 'POST',
          body: JSON.stringify({
            positionId: posId,
            exitPrice: technical.lastPrice,
          }),
        }
      );
      setPortfolio(res.portfolio);
      setBanner('پوزیشن آزمایشی بسته شد و سود/زیان به موجودی مجازی اضافه گردید.');
    } catch (err) {
      setBanner(err instanceof Error ? err.message : 'خطا در بستن پوزیشن');
    }
  };

  const handleRequestLiveTabdealOrder = async () => {
    if (!technical) return;
    try {
      const res = await apiRequest<{
        status: string;
        message: string;
        approvalId: number;
      }>('/api/crypto/tabdeal/live-order', {
        method: 'POST',
        body: JSON.stringify({
          symbol,
          side: paperSide === 'LONG' ? 'BUY' : 'SELL',
          quantity: Number(paperQty),
          limitPriceUsdt: technical.lastPrice,
        }),
      });
      setBanner(
        `🔒 قفل ایمنی مالک فعال شد (درخواست #${toPersianDigits(
          res.approvalId
        )}): ${res.message}`
      );
    } catch (err) {
      setBanner(err instanceof Error ? err.message : 'خطا در ثبت درخواست صرافی');
    }
  };

  const cardBg = darkMode
    ? 'bg-slate-900/80 border-slate-800/90'
    : 'bg-white border-slate-200 shadow-sm';
  const subBg = darkMode
    ? 'bg-slate-950/70 border-slate-800'
    : 'bg-slate-50 border-slate-200';

  if (loading || !technical || !fundamental || !backtest || !portfolio) {
    return (
      <div className="p-8 text-center text-slate-400">
        در حال محاسبه شاخص‌های تکنیکال، آن‌چین و بک‌تست بازار ارز دیجیتال...
      </div>
    );
  }

  // Render SVG price chart from candles
  const minP = Math.min(...candles.map((c) => c.low));
  const maxP = Math.max(...candles.map((c) => c.high));
  const range = Math.max(0.0001, maxP - minP);
  const chartPoints = candles
    .map((c, idx) => {
      const x = (idx / Math.max(1, candles.length - 1)) * 680 + 20;
      const y = 170 - ((c.close - minP) / range) * 140;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');

  const signalLabelMap: Record<
    TechnicalIndicatorsSnapshot['technicalSignal'],
    { text: string; cls: string }
  > = {
    strong_buy: { text: 'خرید قوی (Strong Buy)', cls: 'text-emerald-400 bg-emerald-500/15' },
    buy: { text: 'متمایل به خرید (Buy)', cls: 'text-emerald-300 bg-emerald-500/10' },
    neutral: { text: 'خنثی / نوسانی (Neutral)', cls: 'text-amber-300 bg-amber-500/15' },
    sell: { text: 'متمایل به فروش (Sell)', cls: 'text-rose-300 bg-rose-500/10' },
    strong_sell: { text: 'فروش قوی (Strong Sell)', cls: 'text-rose-400 bg-rose-500/15' },
  };
  const sigBadge = signalLabelMap[technical.technicalSignal];

  return (
    <div className="space-y-5">
      {/* Header & Symbol Switcher */}
      <div className={`rounded-2xl border p-5 ${cardBg} space-y-4`}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-amber-500 to-emerald-600 flex items-center justify-center shadow-lg">
              <TrendingUp className="w-6 h-6 text-white" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="font-black text-base md:text-lg">
                  ترمینال کوانت ارز دیجیتال و آداپتور صرافی تبدیل
                </h2>
                <span
                  className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${
                    dataSource === 'live_market'
                      ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30'
                      : 'bg-slate-500/15 text-slate-300 border-slate-600/40'
                  }`}
                >
                  {dataSource === 'live_market'
                    ? '🟢 داده زنده بازار و نرخ تبدیل'
                    : '📴 شبیه‌ساز آفلاین'}
                </span>
              </div>
              <p className="text-xs text-slate-400">
                تحلیل تکنیکال، بنیادی، آن‌چین، مدیریت ریسک، بک‌تست تاریخی و معاملات آزمایشی — معاملات واقعی بدون تأیید صریح مالک قفل است
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 flex-wrap">
            <button
              type="button"
              onClick={() => loadOverview(symbol)}
              className={`p-2 rounded-xl border cursor-pointer ${subBg}`}
              title="بروزرسانی لحظه‌ای کندل‌ها و نرخ تتر"
            >
              <RefreshCw className="w-4 h-4 text-cyan-400" />
            </button>
            {SYMBOLS.map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => setSymbol(s.id)}
                className={`px-3 py-2 rounded-xl text-xs font-bold cursor-pointer border transition-all ${
                  symbol === s.id
                    ? 'bg-indigo-600 text-white border-indigo-500'
                    : subBg
                }`}
              >
                {s.label}
              </button>
            ))}
          </div>
        </div>

        {banner && (
          <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 text-amber-200 px-4 py-2.5 text-xs flex items-center justify-between gap-3">
            <span>{banner}</span>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={onOpenApprovalsGate}
                className="px-2.5 py-1 rounded-lg bg-amber-500/25 hover:bg-amber-500/35 font-bold cursor-pointer"
              >
                مشاهده دروازه مجوز مالک
              </button>
              <button
                type="button"
                onClick={() => setBanner(null)}
                className="text-slate-300 cursor-pointer"
              >
                ✕
              </button>
            </div>
          </div>
        )}

        {/* Top Live Price + SVG Trend Chart */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-center">
          <div className="lg:col-span-4 space-y-2">
            <div className="text-xs text-slate-400">{fundamental.projectName}</div>
            <div className="text-2xl font-black font-mono" dir="ltr">
              ${technical.lastPrice.toLocaleString('en-US')}
            </div>
            <div className="text-xs text-slate-400">
              معادل تقریبی صرافی تبدیل:{' '}
              <b className="text-emerald-400">
                {formatNumber(technical.tomanEstimate)} تومان
              </b>
            </div>
            <div className="flex items-center gap-2 pt-1">
              <span
                className={`px-2.5 py-1 rounded-xl text-xs font-bold ${sigBadge.cls}`}
              >
                {sigBadge.text}
              </span>
              <span
                className={`text-xs font-bold ${
                  technical.priceChange24hPercent >= 0
                    ? 'text-emerald-400'
                    : 'text-rose-400'
                }`}
                dir="ltr"
              >
                {technical.priceChange24hPercent >= 0 ? '+' : ''}
                {technical.priceChange24hPercent}%
              </span>
            </div>
          </div>

          <div className={`lg:col-span-8 rounded-xl border p-3 ${subBg}`}>
            <svg viewBox="0 0 720 190" className="w-full h-40">
              <defs>
                <linearGradient id="priceLine" x1="0" y1="0" x2="1" y2="0">
                  <stop offset="0%" stopColor="#6366f1" />
                  <stop offset="100%" stopColor="#10b981" />
                </linearGradient>
              </defs>
              <polyline
                fill="none"
                stroke="url(#priceLine)"
                strokeWidth="3"
                points={chartPoints}
              />
            </svg>
            <div className="flex justify-between text-[11px] text-slate-400 px-2">
              <span>حمایت کلیدی: ${technical.supportLevel}</span>
              <span>باند میانی بولینگر: ${technical.bollingerMiddle}</span>
              <span>مقاومت کلیدی: ${technical.resistanceLevel}</span>
            </div>
          </div>
        </div>
      </div>

      {/* Technical + Fundamental & On-Chain Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Technical Indicators */}
        <div className={`rounded-2xl border p-5 space-y-3 ${cardBg}`}>
          <h3 className="font-black text-sm flex items-center gap-2">
            <Activity className="w-4 h-4 text-indigo-400" />
            <span>شاخص‌های تحلیل تکنیکال (محاسبه ریاضی روی کندل‌ها)</span>
          </h3>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-xs">
            <div className={`p-3 rounded-xl border ${subBg}`}>
              <span className="text-slate-400 block">RSI (14)</span>
              <b className="font-mono text-sm">{technical.rsi14}</b>
            </div>
            <div className={`p-3 rounded-xl border ${subBg}`}>
              <span className="text-slate-400 block">EMA 12 / 26</span>
              <b className="font-mono text-xs">
                {technical.ema12} / {technical.ema26}
              </b>
            </div>
            <div className={`p-3 rounded-xl border ${subBg}`}>
              <span className="text-slate-400 block">MACD Histogram</span>
              <b
                className={`font-mono text-sm ${
                  technical.macdHistogram >= 0 ? 'text-emerald-400' : 'text-rose-400'
                }`}
              >
                {technical.macdHistogram}
              </b>
            </div>
            <div className={`p-3 rounded-xl border ${subBg}`}>
              <span className="text-slate-400 block">Bollinger Upper/Lower</span>
              <b className="font-mono text-xs">
                {technical.bollingerUpper} / {technical.bollingerLower}
              </b>
            </div>
            <div className={`p-3 rounded-xl border ${subBg}`}>
              <span className="text-slate-400 block">نوسان ATR (14)</span>
              <b className="font-mono text-sm">{technical.atr14}</b>
            </div>
            <div className={`p-3 rounded-xl border ${subBg}`}>
              <span className="text-slate-400 block">EMA 50 روند میانی</span>
              <b className="font-mono text-sm">{technical.ema50}</b>
            </div>
          </div>
        </div>

        {/* Fundamental & On-Chain */}
        <div className={`rounded-2xl border p-5 space-y-3 ${cardBg}`}>
          <h3 className="font-black text-sm flex items-center gap-2">
            <Layers className="w-4 h-4 text-emerald-400" />
            <span>تحلیل بنیادی (Fundamental) و داده‌های آن‌چین (On-Chain)</span>
          </h3>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-xs">
            <div className={`p-3 rounded-xl border ${subBg}`}>
              <span className="text-slate-400 block">ارزش بازار / FDV</span>
              <b>
                ${fundamental.marketCapBillionUsd}B (نسبت {fundamental.mcapToFdvRatio})
              </b>
            </div>
            <div className={`p-3 rounded-xl border ${subBg}`}>
              <span className="text-slate-400 block">شاخص NVT / MVRV-Z</span>
              <b>
                {fundamental.nvtRatio} / {fundamental.mvrvZScore}
              </b>
            </div>
            <div className={`p-3 rounded-xl border ${subBg}`}>
              <span className="text-slate-400 block">جریان خالص صرافی‌ها</span>
              <b className="text-emerald-400">
                {fundamental.exchangeNetflowStatus === 'accumulation_outflow'
                  ? 'خروج ارز (انباشت)'
                  : 'متعادل'}
              </b>
            </div>
            <div className={`p-3 rounded-xl border ${subBg}`}>
              <span className="text-slate-400 block">تورم عرضه سالانه</span>
              <b>{fundamental.annualInflationPercent}%</b>
            </div>
            <div className={`p-3 rounded-xl border ${subBg}`}>
              <span className="text-slate-400 block">شاخص بنیادی</span>
              <b className="text-indigo-400">
                {toPersianDigits(fundamental.fundamentalScoreOutOf100)} از ۱۰۰
              </b>
            </div>
            <div className={`p-3 rounded-xl border ${subBg}`}>
              <span className="text-slate-400 block">شاخص سلامت آن‌چین</span>
              <b className="text-cyan-400">
                {toPersianDigits(fundamental.onChainScoreOutOf100)} از ۱۰۰
              </b>
            </div>
          </div>
          <p className="text-xs text-slate-300 leading-6">{fundamental.summaryFa}</p>
        </div>
      </div>

      {/* Risk Management Calculator + Historical Backtest */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Position Risk Calculator */}
        <form
          onSubmit={handleCalculateRisk}
          className={`rounded-2xl border p-5 space-y-3 ${cardBg}`}
        >
          <h3 className="font-black text-sm flex items-center gap-2">
            <Calculator className="w-4 h-4 text-cyan-400" />
            <span>ماشین‌حساب مدیریت ریسک، حجم پوزیشن و فرمول کِلی (Kelly)</span>
          </h3>
          <div className="grid grid-cols-2 gap-2.5 text-xs">
            <div>
              <label className="block text-slate-400 mb-1">ریسک مجاز در معامله (%)</label>
              <input
                type="number"
                step="0.1"
                value={riskPct}
                onChange={(e) => setRiskPct(e.target.value)}
                className={`w-full rounded-xl border px-3 py-2 ${subBg}`}
              />
            </div>
            <div>
              <label className="block text-slate-400 mb-1">قیمت ورود (USDT)</label>
              <input
                type="number"
                step="any"
                value={entryInput}
                onChange={(e) => setEntryInput(e.target.value)}
                className={`w-full rounded-xl border px-3 py-2 ${subBg}`}
              />
            </div>
            <div>
              <label className="block text-slate-400 mb-1">حد ضرر Stop-Loss</label>
              <input
                type="number"
                step="any"
                value={stopInput}
                onChange={(e) => setStopInput(e.target.value)}
                className={`w-full rounded-xl border px-3 py-2 ${subBg}`}
              />
            </div>
            <div>
              <label className="block text-slate-400 mb-1">حد سود Take-Profit</label>
              <input
                type="number"
                step="any"
                value={tpInput}
                onChange={(e) => setTpInput(e.target.value)}
                className={`w-full rounded-xl border px-3 py-2 ${subBg}`}
              />
            </div>
          </div>
          <button
            type="submit"
            className="w-full py-2.5 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-bold cursor-pointer"
          >
            محاسبه دقیق حجم پوزیشن و نسبت R:R
          </button>

          {riskResult && (
            <div className={`p-3.5 rounded-xl border space-y-1.5 text-xs ${subBg}`}>
              <div className="flex justify-between">
                <span>حداکثر زیان مجاز دلاری:</span>
                <b className="text-rose-400">${riskResult.maxRiskAmountUsdt} USDT</b>
              </div>
              <div className="flex justify-between">
                <span>حجم دقیق پیشنهادی خرید:</span>
                <b className="text-emerald-400">
                  {riskResult.positionSizeUnits} واحد (${riskResult.positionValueUsdt})
                </b>
              </div>
              <div className="flex justify-between">
                <span>نسبت پاداش به ریسک (R:R) / درصد Half-Kelly:</span>
                <b className="text-indigo-400">
                  {riskResult.rewardToRiskRatio} : 1 • {riskResult.kellySuggestedPercent}%
                </b>
              </div>
              {riskResult.riskWarning && (
                <div className="text-amber-400 text-[11px] pt-1">
                  ⚠️ {riskResult.riskWarning}
                </div>
              )}
            </div>
          )}
        </form>

        {/* Strategy Backtester */}
        <div className={`rounded-2xl border p-5 space-y-3 ${cardBg}`}>
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <h3 className="font-black text-sm flex items-center gap-2">
              <History className="w-4 h-4 text-violet-400" />
              <span>موتور بک‌تست استراتژی (با کارمزد ۰.۲۵٪ صرافی تبدیل)</span>
            </h3>
            <div className="flex gap-1.5">
              <button
                type="button"
                onClick={() => handleRunBacktest('rsi_mean_reversion')}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer ${
                  btStrategy === 'rsi_mean_reversion'
                    ? 'bg-violet-600 text-white'
                    : subBg
                }`}
              >
                بازگشت به میانگین RSI
              </button>
              <button
                type="button"
                onClick={() => handleRunBacktest('ema_crossover')}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer ${
                  btStrategy === 'ema_crossover'
                    ? 'bg-violet-600 text-white'
                    : subBg
                }`}
              >
                تقاطع EMA 9/21
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
            <div className={`p-3 rounded-xl border ${subBg}`}>
              <span className="text-slate-400 block">نرخ برد (Win Rate)</span>
              <b className="text-emerald-400">{backtest.winRatePercent}%</b>
            </div>
            <div className={`p-3 rounded-xl border ${subBg}`}>
              <span className="text-slate-400 block">بازده خالص پس از کارمزد</span>
              <b
                className={
                  backtest.netReturnPercent >= 0
                    ? 'text-emerald-400'
                    : 'text-rose-400'
                }
              >
                {backtest.netReturnPercent}%
              </b>
            </div>
            <div className={`p-3 rounded-xl border ${subBg}`}>
              <span className="text-slate-400 block">حداکثر افت سرمایه (MDD)</span>
              <b className="text-amber-400">{backtest.maxDrawdownPercent}%</b>
            </div>
            <div className={`p-3 rounded-xl border ${subBg}`}>
              <span className="text-slate-400 block">ضریب سود / شارپ</span>
              <b>
                {backtest.profitFactor} / {backtest.sharpeRatio}
              </b>
            </div>
          </div>

          <div className="text-xs text-slate-400">
            تعداد کل معاملات شبیه‌سازی‌شده روی {toPersianDigits(backtest.candlesTested)}{' '}
            کندل: <b>{toPersianDigits(backtest.totalTrades)} معامله</b> • ارزش نهایی سبد ۱۰۰۰ دلاری:{' '}
            <b className="text-white">${backtest.finalEquityUsdt} USDT</b>
          </div>
        </div>
      </div>

      {/* Paper Trading Desk + Gated Tabdeal Exchange Connector */}
      <div className={`rounded-2xl border p-5 space-y-4 ${cardBg}`}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-black text-sm flex items-center gap-2">
              <ShieldAlert className="w-4 h-4 text-amber-400" />
              <span>میز معاملات آزمایشی (Paper Trading) و آداپتور امن صرافی تبدیل</span>
            </h3>
            <p className="text-xs text-slate-400 mt-0.5">
              موجودی نقد آزمایشی شما:{' '}
              <b className="text-emerald-400">
                ${portfolio.cashBalanceUsdt.toLocaleString('en-US')} USDT
              </b>{' '}
              • وضعیت معاملات واقعی صرافی تبدیل:{' '}
              <b className="text-amber-400">
                🔒 قفل تحت نظارت مالک (هیچ سفارش واقعی بدون اجازه صریح شما ارسال نمی‌شود)
              </b>
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-end gap-3 text-xs">
          <div>
            <label className="block text-slate-400 mb-1">جهت معامله</label>
            <select
              value={paperSide}
              onChange={(e) => setPaperSide(e.target.value as 'LONG' | 'SHORT')}
              className={`rounded-xl border px-3 py-2 font-bold ${subBg}`}
            >
              <option value="LONG">خرید / LONG</option>
              <option value="SHORT">فروش تعهدی / SHORT</option>
            </select>
          </div>

          <div>
            <label className="block text-slate-400 mb-1">مقدار ({symbol})</label>
            <input
              type="number"
              step="any"
              value={paperQty}
              onChange={(e) => setPaperQty(e.target.value)}
              className={`w-32 rounded-xl border px-3 py-2 ${subBg}`}
            />
          </div>

          <button
            type="button"
            onClick={handleOpenPaperTrade}
            className="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold flex items-center gap-1.5 cursor-pointer"
          >
            <Play className="w-3.5 h-3.5" />
            <span>ثبت فوری معامله آزمایشی (Paper)</span>
          </button>

          <button
            type="button"
            onClick={handleRequestLiveTabdealOrder}
            className="px-4 py-2.5 rounded-xl bg-amber-600/20 hover:bg-amber-600/30 border border-amber-500/40 text-amber-300 font-bold flex items-center gap-1.5 cursor-pointer"
          >
            <Lock className="w-3.5 h-3.5" />
            <span>ارسال به دروازه تأیید مالک (صرافی تبدیل)</span>
          </button>
        </div>

        {/* Open & Closed Paper Positions List */}
        {portfolio.positions.length > 0 && (
          <div className="space-y-2 pt-2">
            {portfolio.positions.slice(0, 8).map((pos) => (
              <div
                key={pos.id}
                className={`p-3 rounded-xl border flex flex-wrap items-center justify-between gap-2 text-xs ${subBg}`}
              >
                <div>
                  <span
                    className={`font-black px-2 py-0.5 rounded ml-2 ${
                      pos.side === 'LONG'
                        ? 'bg-emerald-500/20 text-emerald-300'
                        : 'bg-rose-500/20 text-rose-300'
                    }`}
                  >
                    {pos.side}
                  </span>
                  <b>{pos.symbol}</b> • مقدار: {pos.quantity} • ورود: $
                  {pos.entryPrice}
                </div>
                <div className="flex items-center gap-2">
                  {pos.status === 'OPEN' ? (
                    <button
                      type="button"
                      onClick={() => handleClosePaperTrade(pos.id)}
                      className="px-3 py-1 rounded-lg bg-rose-600 hover:bg-rose-500 text-white font-bold flex items-center gap-1 cursor-pointer"
                    >
                      <XCircle className="w-3.5 h-3.5" />
                      <span>بستن در قیمت بازار (${technical.lastPrice})</span>
                    </button>
                  ) : (
                    <span
                      className={`font-bold ${
                        (pos.realizedPnlUsdt || 0) >= 0
                          ? 'text-emerald-400'
                          : 'text-rose-400'
                      }`}
                    >
                      بسته‌شده در ${pos.exitPrice} • سود/زیان: $
                      {pos.realizedPnlUsdt} USDT
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
