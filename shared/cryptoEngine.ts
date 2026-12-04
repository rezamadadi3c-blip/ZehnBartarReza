import type {
  AgentApprovalItem,
  AgentSystemState,
  BacktestTradeRecord,
  CryptoPortfolioState,
  CryptoSymbol,
  FundamentalAndOnChainSnapshot,
  OhlcvCandle,
  PaperTradePosition,
  PositionRiskCalculation,
  StrategyBacktestReport,
  TechnicalIndicatorsSnapshot,
} from './types.js';
import { assertNotEmergencyStopped } from './agentEngine.js';

const BASE_PRICES: Record<CryptoSymbol, number> = {
  BTCUSDT: 96400,
  ETHUSDT: 3420,
  SOLUSDT: 214,
  TONUSDT: 5.85,
};

export function generateDeterministicCandles(
  symbol: CryptoSymbol,
  count = 120
): OhlcvCandle[] {
  const base = BASE_PRICES[symbol] || 100;
  const seedShift =
    symbol === 'BTCUSDT'
      ? 1
      : symbol === 'ETHUSDT'
      ? 2.1
      : symbol === 'SOLUSDT'
      ? 3.4
      : 4.7;
  const candles: OhlcvCandle[] = [];
  let price = base * 0.92;
  const nowHour = Math.floor(Date.now() / 3_600_000) * 3_600_000;

  for (let i = 0; i < count; i++) {
    const wave1 = Math.sin((i + seedShift * 5) * 0.24) * 0.014;
    const wave2 = Math.cos((i + seedShift * 3) * 0.11) * 0.009;
    const drift = 0.0008;
    const pct = wave1 + wave2 + drift;
    const open = price;
    const close = Math.max(base * 0.3, open * (1 + pct));
    const spread = Math.abs(close - open) + open * 0.006;
    const high = Math.max(open, close) + spread * 0.55;
    const low = Math.max(0.0001, Math.min(open, close) - spread * 0.45);
    const volume = Math.round((1200 + Math.abs(Math.sin(i * 0.37)) * 2800) * 100) / 100;

    candles.push({
      timestamp: nowHour - (count - 1 - i) * 3_600_000,
      open: Number(open.toFixed(4)),
      high: Number(high.toFixed(4)),
      low: Number(low.toFixed(4)),
      close: Number(close.toFixed(4)),
      volume,
    });
    price = close;
  }

  return candles;
}

export function computeEmaSeries(values: number[], period: number): number[] {
  if (values.length === 0) return [];
  const k = 2 / (period + 1);
  const out: number[] = [values[0]];
  for (let i = 1; i < values.length; i++) {
    out.push(values[i] * k + out[i - 1] * (1 - k));
  }
  return out;
}

export function computeRsiSeries(closes: number[], period = 14): number[] {
  if (closes.length === 0) return [];
  const rsis: number[] = new Array(closes.length).fill(50);
  if (closes.length <= period) return rsis;

  let avgGain = 0;
  let avgLoss = 0;
  for (let i = 1; i <= period; i++) {
    const diff = closes[i] - closes[i - 1];
    if (diff > 0) avgGain += diff;
    else avgLoss += Math.abs(diff);
  }
  avgGain /= period;
  avgLoss /= period;

  rsis[period] =
    avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);

  for (let i = period + 1; i < closes.length; i++) {
    const diff = closes[i] - closes[i - 1];
    const gain = diff > 0 ? diff : 0;
    const loss = diff < 0 ? Math.abs(diff) : 0;
    avgGain = (avgGain * (period - 1) + gain) / period;
    avgLoss = (avgLoss * (period - 1) + loss) / period;
    rsis[i] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);
  }

  return rsis;
}

export function computeTechnicalIndicators(
  candles: OhlcvCandle[],
  usdtIrtRate = 68500
): TechnicalIndicatorsSnapshot {
  const closes = candles.map((c) => c.close);
  const n = closes.length;
  const lastPrice = closes[n - 1] || 0;
  const prev24 = closes[Math.max(0, n - 25)] || closes[0] || lastPrice;
  const change24h =
    prev24 > 0 ? ((lastPrice - prev24) / prev24) * 100 : 0;

  const rsiArr = computeRsiSeries(closes, 14);
  const rsi14 = rsiArr[n - 1] ?? 50;

  const ema12Arr = computeEmaSeries(closes, 12);
  const ema26Arr = computeEmaSeries(closes, 26);
  const ema50Arr = computeEmaSeries(closes, 50);

  const macdSeries = closes.map((_, i) => ema12Arr[i] - ema26Arr[i]);
  const signalSeries = computeEmaSeries(macdSeries, 9);

  const macdLine = macdSeries[n - 1] || 0;
  const macdSignal = signalSeries[n - 1] || 0;
  const macdHistogram = macdLine - macdSignal;

  // Bollinger Bands (20, 2 std dev)
  const bbSlice = closes.slice(Math.max(0, n - 20));
  const bbMean =
    bbSlice.reduce((a, b) => a + b, 0) / Math.max(1, bbSlice.length);
  const variance =
    bbSlice.reduce((acc, v) => acc + (v - bbMean) ** 2, 0) /
    Math.max(1, bbSlice.length);
  const stdDev = Math.sqrt(variance);

  // ATR 14
  const trs: number[] = [];
  for (let i = 1; i < n; i++) {
    const c = candles[i];
    const prevClose = candles[i - 1].close;
    trs.push(
      Math.max(
        c.high - c.low,
        Math.abs(c.high - prevClose),
        Math.abs(c.low - prevClose)
      )
    );
  }
  const recentTrs = trs.slice(-14);
  const atr14 =
    recentTrs.reduce((a, b) => a + b, 0) / Math.max(1, recentTrs.length);

  const recentWindow = candles.slice(-30);
  const supportLevel = Math.min(...recentWindow.map((c) => c.low));
  const resistanceLevel = Math.max(...recentWindow.map((c) => c.high));

  let score = 0;
  if (rsi14 < 33) score += 2;
  else if (rsi14 > 70) score -= 2;
  if (ema12Arr[n - 1] > ema26Arr[n - 1]) score += 1;
  else score -= 1;
  if (macdHistogram > 0) score += 1;
  else score -= 1;

  const technicalSignal: TechnicalIndicatorsSnapshot['technicalSignal'] =
    score >= 3
      ? 'strong_buy'
      : score >= 1
      ? 'buy'
      : score <= -3
      ? 'strong_sell'
      : score <= -1
      ? 'sell'
      : 'neutral';

  const r = (v: number) => Math.round(v * 1000) / 1000;

  return {
    lastPrice: r(lastPrice),
    priceChange24hPercent: Math.round(change24h * 100) / 100,
    tomanEstimate: Math.round(lastPrice * usdtIrtRate),
    rsi14: Math.round(rsi14 * 100) / 100,
    ema12: r(ema12Arr[n - 1] || lastPrice),
    ema26: r(ema26Arr[n - 1] || lastPrice),
    ema50: r(ema50Arr[n - 1] || lastPrice),
    macdLine: r(macdLine),
    macdSignal: r(macdSignal),
    macdHistogram: r(macdHistogram),
    bollingerUpper: r(bbMean + 2 * stdDev),
    bollingerMiddle: r(bbMean),
    bollingerLower: r(Math.max(0, bbMean - 2 * stdDev)),
    atr14: r(atr14),
    supportLevel: r(supportLevel),
    resistanceLevel: r(resistanceLevel),
    technicalSignal,
  };
}

export function getFundamentalAndOnChainAnalysis(
  symbol: CryptoSymbol
): FundamentalAndOnChainSnapshot {
  const catalog: Record<CryptoSymbol, FundamentalAndOnChainSnapshot> = {
    BTCUSDT: {
      symbol: 'BTCUSDT',
      projectName: 'Bitcoin (بیت‌کوین)',
      marketCapBillionUsd: 1910,
      fdvBillionUsd: 2024,
      mcapToFdvRatio: 0.94,
      annualInflationPercent: 0.84,
      nvtRatio: 44.2,
      mvrvZScore: 2.15,
      exchangeNetflowStatus: 'accumulation_outflow',
      activeAddressesTrendPercent: 6.4,
      fundamentalScoreOutOf100: 94,
      onChainScoreOutOf100: 88,
      summaryFa:
        'عرضه محدود ۲۱ میلیونی، نرخ تورم سالانه زیر ۱٪ پس از هاوینگ و خروج خالص بیت‌کوین از صرافی‌ها (انباشت کیف‌پول‌های سرد) ساختار بنیادی و آن‌چین قدرتمندی را نشان می‌دهد.',
    },
    ETHUSDT: {
      symbol: 'ETHUSDT',
      projectName: 'Ethereum (اتریوم)',
      marketCapBillionUsd: 412,
      fdvBillionUsd: 412,
      mcapToFdvRatio: 1.0,
      annualInflationPercent: 0.12,
      nvtRatio: 38.6,
      mvrvZScore: 1.62,
      exchangeNetflowStatus: 'accumulation_outflow',
      activeAddressesTrendPercent: 8.1,
      fundamentalScoreOutOf100: 91,
      onChainScoreOutOf100: 85,
      summaryFa:
        'مکانیزم توکن‌سوزی EIP-1559، قفل شدن بیش از ۲۸٪ عرضه در استیکینگ و رشد تراکنش‌های لایه دوم، ارزش بنیادی اکوسیستم قراردادهای هوشمند اتریوم را تثبیت کرده است.',
    },
    SOLUSDT: {
      symbol: 'SOLUSDT',
      projectName: 'Solana (سولانا)',
      marketCapBillionUsd: 102,
      fdvBillionUsd: 126,
      mcapToFdvRatio: 0.81,
      annualInflationPercent: 4.7,
      nvtRatio: 29.4,
      mvrvZScore: 2.48,
      exchangeNetflowStatus: 'neutral',
      activeAddressesTrendPercent: 14.2,
      fundamentalScoreOutOf100: 84,
      onChainScoreOutOf100: 83,
      summaryFa:
        'توان عملیاتی بالا و رشد چشمگیر آدرس‌های فعال روزانه در DEXها نقطه قوت آن‌چین است؛ در مدیریت ریسک باید نرخ تورم استیکینگ و نوسان بتای بالاتر نسبت به BTC لحاظ شود.',
    },
    TONUSDT: {
      symbol: 'TONUSDT',
      projectName: 'Toncoin (تون‌کوین)',
      marketCapBillionUsd: 14.9,
      fdvBillionUsd: 29.8,
      mcapToFdvRatio: 0.5,
      annualInflationPercent: 0.6,
      nvtRatio: 52.1,
      mvrvZScore: 1.18,
      exchangeNetflowStatus: 'neutral',
      activeAddressesTrendPercent: 9.5,
      fundamentalScoreOutOf100: 78,
      onChainScoreOutOf100: 76,
      summaryFa:
        'یکپارچگی مستقیم با کیف‌پول و مینی‌اپ‌های تلگرام مزیت پذیرش کاربری بالایی ایجاد کرده، اما نسبت MCap/FDV (۰.۵۰) و تمرکز نهنگ‌ها نیازمند رعایت حد ضرر دقیق است.',
    },
  };
  return catalog[symbol] || catalog.BTCUSDT;
}

export function calculatePositionRisk(params: {
  accountBalanceUsdt: number;
  riskPercent: number;
  entryPrice: number;
  stopLossPrice: number;
  takeProfitPrice: number;
  estimatedWinRatePercent?: number;
}): PositionRiskCalculation {
  const balance = Math.max(1, Number(params.accountBalanceUsdt) || 1000);
  const riskPct = Math.max(0.1, Math.min(25, Number(params.riskPercent) || 1));
  const entry = Math.max(0.0001, Number(params.entryPrice) || 100);
  const stop = Math.max(0.0001, Number(params.stopLossPrice) || entry * 0.97);
  const target = Math.max(0.0001, Number(params.takeProfitPrice) || entry * 1.06);

  const maxRiskAmountUsdt = (balance * riskPct) / 100;
  const perUnitRisk = Math.abs(entry - stop);
  const perUnitReward = Math.abs(target - entry);

  const stopDistancePercent =
    entry > 0 ? (perUnitRisk / entry) * 100 : 0;
  const rewardToRiskRatio =
    perUnitRisk > 0 ? perUnitReward / perUnitRisk : 0;

  const rawUnits = perUnitRisk > 0 ? maxRiskAmountUsdt / perUnitRisk : 0;
  // Cap notional exposure to 3x account balance safety ceiling
  const maxUnitsAllowed = (balance * 3) / entry;
  const positionSizeUnits = Math.min(rawUnits, maxUnitsAllowed);
  const positionValueUsdt = positionSizeUnits * entry;

  const winProb = Math.max(
    0.1,
    Math.min(0.9, (Number(params.estimatedWinRatePercent) || 52) / 100)
  );
  const kellyRaw =
    rewardToRiskRatio > 0
      ? winProb - (1 - winProb) / rewardToRiskRatio
      : 0;
  const kellySuggestedPercent = Math.max(
    0,
    Math.round(kellyRaw * 0.5 * 10000) / 100
  ); // Half-Kelly conservative

  let riskWarning: string | null = null;
  if (riskPct > 3) {
    riskWarning =
      'هشدار ریسک بالا: ریسک بیش از ۳٪ کل سرمایه در یک معامله احتمال افت سرمایه سنگین (Drawdown) را افزایش می‌دهد.';
  } else if (rewardToRiskRatio < 1.5) {
    riskWarning =
      'نسبت پاداش به ریسک (R:R) کمتر از ۱.۵ است؛ نقطه ورود یا حد سود/ضرر را بهینه کنید.';
  }

  const r2 = (v: number) => Math.round(v * 100) / 100;
  const r5 = (v: number) => Math.round(v * 100000) / 100000;

  return {
    accountBalanceUsdt: r2(balance),
    riskPercent: r2(riskPct),
    maxRiskAmountUsdt: r2(maxRiskAmountUsdt),
    entryPrice: entry,
    stopLossPrice: stop,
    takeProfitPrice: target,
    positionSizeUnits: r5(positionSizeUnits),
    positionValueUsdt: r2(positionValueUsdt),
    stopDistancePercent: r2(stopDistancePercent),
    rewardToRiskRatio: r2(rewardToRiskRatio),
    kellySuggestedPercent,
    riskWarning,
  };
}

export function runStrategyBacktest(params: {
  symbol: CryptoSymbol;
  candles: OhlcvCandle[];
  strategy: 'rsi_mean_reversion' | 'ema_crossover';
  initialEquityUsdt?: number;
  feePercentPerSide?: number;
}): StrategyBacktestReport {
  const { symbol, candles, strategy } = params;
  const initialEquity = Math.max(100, Number(params.initialEquityUsdt) || 1000);
  const feePct = Number(params.feePercentPerSide ?? 0.25); // Tabdeal standard taker fee
  const closes = candles.map((c) => c.close);
  const rsi14 = computeRsiSeries(closes, 14);
  const ema9 = computeEmaSeries(closes, 9);
  const ema21 = computeEmaSeries(closes, 21);

  const trades: BacktestTradeRecord[] = [];
  let inPosition = false;
  let entryIdx = 0;
  let entryPrice = 0;

  let equity = initialEquity;
  let peakEquity = initialEquity;
  let maxDrawdownPct = 0;

  for (let i = 22; i < closes.length; i++) {
    const price = closes[i];
    if (!inPosition) {
      const buySignal =
        strategy === 'rsi_mean_reversion'
          ? rsi14[i] < 38
          : ema9[i - 1] <= ema21[i - 1] && ema9[i] > ema21[i];
      if (buySignal) {
        inPosition = true;
        entryIdx = i;
        entryPrice = price;
      }
    } else {
      const exitSignal =
        strategy === 'rsi_mean_reversion'
          ? rsi14[i] > 62 || i === closes.length - 1
          : (ema9[i - 1] >= ema21[i - 1] && ema9[i] < ema21[i]) ||
            i === closes.length - 1;
      if (exitSignal) {
        const grossPct = ((price - entryPrice) / entryPrice) * 100;
        const netPct = grossPct - feePct * 2;
        equity = equity * (1 + netPct / 100);
        if (equity > peakEquity) peakEquity = equity;
        const dd = ((peakEquity - equity) / peakEquity) * 100;
        if (dd > maxDrawdownPct) maxDrawdownPct = dd;

        trades.push({
          entryIndex: entryIdx,
          exitIndex: i,
          entryPrice: Number(entryPrice.toFixed(4)),
          exitPrice: Number(price.toFixed(4)),
          netReturnPercent: Math.round(netPct * 100) / 100,
        });
        inPosition = false;
      }
    }
  }

  const wins = trades.filter((t) => t.netReturnPercent > 0);
  const losses = trades.filter((t) => t.netReturnPercent <= 0);
  const grossWin = wins.reduce((s, t) => s + t.netReturnPercent, 0);
  const grossLoss = Math.abs(
    losses.reduce((s, t) => s + t.netReturnPercent, 0)
  );
  const profitFactor =
    grossLoss > 0
      ? Math.round((grossWin / grossLoss) * 100) / 100
      : grossWin > 0
      ? 9.99
      : 0;

  const returns = trades.map((t) => t.netReturnPercent);
  const meanRet =
    returns.length > 0
      ? returns.reduce((a, b) => a + b, 0) / returns.length
      : 0;
  const stdRet =
    returns.length > 1
      ? Math.sqrt(
          returns.reduce((acc, r) => acc + (r - meanRet) ** 2, 0) /
            (returns.length - 1)
        )
      : 1;
  const sharpeRatio =
    returns.length > 1 && stdRet > 0
      ? Math.round((meanRet / stdRet) * Math.sqrt(returns.length) * 100) / 100
      : 0;

  return {
    symbol,
    strategy,
    candlesTested: candles.length,
    feePercentPerSide: feePct,
    totalTrades: trades.length,
    winningTrades: wins.length,
    winRatePercent:
      trades.length > 0
        ? Math.round((wins.length / trades.length) * 1000) / 10
        : 0,
    netReturnPercent:
      Math.round(((equity - initialEquity) / initialEquity) * 10000) / 100,
    maxDrawdownPercent: Math.round(maxDrawdownPct * 100) / 100,
    profitFactor,
    sharpeRatio,
    finalEquityUsdt: Math.round(equity * 100) / 100,
    trades,
  };
}

export function createDefaultCryptoPortfolio(
  tabdealPrivateConfigured = false
): CryptoPortfolioState {
  return {
    cashBalanceUsdt: 10000,
    usdtIrtRate: 68500,
    positions: [],
    tabdealConnectionStatus: {
      publicMarketApiAvailable: true,
      privateAuthConfiguredOnServer: tabdealPrivateConfigured,
      liveTradingLockedByOwnerGate: true,
    },
  };
}

export function openPaperTradePosition(
  portfolio: CryptoPortfolioState,
  agentState: AgentSystemState,
  params: {
    symbol: CryptoSymbol;
    side: 'LONG' | 'SHORT';
    entryPrice: number;
    quantity: number;
    stopLoss?: number | null;
    takeProfit?: number | null;
  }
): PaperTradePosition {
  assertNotEmergencyStopped(agentState);
  const entry = Math.max(0.0001, Number(params.entryPrice));
  const qty = Math.max(0.00001, Number(params.quantity));
  const notional = entry * qty;

  if (notional > portfolio.cashBalanceUsdt) {
    throw new Error(
      `موجودی آزمایشی کافی نیست (نیاز: ${notional.toFixed(
        2
      )} USDT، موجودی آزاد: ${portfolio.cashBalanceUsdt.toFixed(2)} USDT).`
    );
  }

  portfolio.cashBalanceUsdt =
    Math.round((portfolio.cashBalanceUsdt - notional) * 100) / 100;

  const pos: PaperTradePosition = {
    id: `paper_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    symbol: params.symbol,
    side: params.side,
    entryPrice: entry,
    quantity: qty,
    stopLoss: params.stopLoss ?? null,
    takeProfit: params.takeProfit ?? null,
    status: 'OPEN',
    exitPrice: null,
    realizedPnlUsdt: null,
    openedAt: new Date().toISOString(),
    closedAt: null,
  };

  portfolio.positions.unshift(pos);
  agentState.telemetry.realDbMutationsCount += 1;
  return pos;
}

export function closePaperTradePosition(
  portfolio: CryptoPortfolioState,
  agentState: AgentSystemState,
  positionId: string,
  exitPrice: number
): PaperTradePosition {
  assertNotEmergencyStopped(agentState);
  const pos = portfolio.positions.find(
    (p) => p.id === positionId && p.status === 'OPEN'
  );
  if (!pos) {
    throw new Error('پوزیشن آزمایشی باز یافت نشد.');
  }

  const exit = Math.max(0.0001, Number(exitPrice));
  const rawDiff =
    pos.side === 'LONG' ? exit - pos.entryPrice : pos.entryPrice - exit;
  const pnl = Math.round(rawDiff * pos.quantity * 100) / 100;
  const returnedNotional = pos.entryPrice * pos.quantity + pnl;

  pos.status = 'CLOSED';
  pos.exitPrice = exit;
  pos.realizedPnlUsdt = pnl;
  pos.closedAt = new Date().toISOString();

  portfolio.cashBalanceUsdt =
    Math.round((portfolio.cashBalanceUsdt + Math.max(0, returnedNotional)) * 100) /
    100;
  agentState.telemetry.realDbMutationsCount += 1;
  return pos;
}

export function requestGatedLiveTabdealOrder(
  agentState: AgentSystemState,
  order: {
    symbol: CryptoSymbol;
    side: 'BUY' | 'SELL';
    quantity: number;
    limitPriceUsdt: number;
  }
): AgentApprovalItem {
  assertNotEmergencyStopped(agentState);
  const maxId = agentState.approvals.reduce((m, a) => Math.max(m, a.id), 300);
  const now = new Date().toISOString();
  const totalUsdt =
    Math.round(order.quantity * order.limitPriceUsdt * 100) / 100;

  const approval: AgentApprovalItem = {
    id: maxId + 1,
    missionId: null,
    tool: 'gated_live_crypto_order',
    payload: { ...order, totalUsdt },
    title: `درخواست معامله واقعی صرافی تبدیل: ${order.side} ${order.symbol} (${totalUsdt} USDT)`,
    description: `هیچ معامله واقعی در بازار ارز دیجیتال بدون اجازه صریح مالک (رضا مددی) اجرا نمی‌شود. سفارش ${order.side} به مقدار ${order.quantity} واحد ${order.symbol} در قیمت ${order.limitPriceUsdt} USDT متوقف و منتظر تأیید شماست.`,
    category: 'financial',
    impactLabel: `سفارش واقعی صرافی تبدیل به ارزش ~${totalUsdt} USDT`,
    proposedAction: `ارسال سفارش امضاشده HMAC-SHA256 به API صرافی تبدیل (${order.symbol})`,
    status: 'pending',
    createdAt: now,
  };

  agentState.approvals.unshift(approval);
  agentState.auditLogs.unshift({
    id: Date.now(),
    actor: 'agent_autonomous',
    actionType: 'LIVE_CRYPTO_ORDER_GATED',
    message: `سفارش واقعی ${order.symbol} به ارزش ${totalUsdt} USDT طبق قانون ایمنی مالی متوقف شد و بدون اجازه مالک اجرا نخواهد شد (#${approval.id}).`,
    createdAt: now,
  });

  return approval;
}

export async function fetchLiveCryptoMarketData(
  symbol: CryptoSymbol,
  fallbackUsdtIrt = 68500
): Promise<{
  candles: OhlcvCandle[];
  usdtIrtRate: number;
  dataSource: 'live_market' | 'offline_deterministic';
}> {
  const isVitest =
    typeof process !== 'undefined' && Boolean(process.env?.VITEST);
  if (typeof fetch !== 'function' || isVitest) {
    return {
      candles: generateDeterministicCandles(symbol, 120),
      usdtIrtRate: fallbackUsdtIrt,
      dataSource: 'offline_deterministic',
    };
  }

  let usdtIrtRate = fallbackUsdtIrt;
  let liveCandles: OhlcvCandle[] = [];

  const baseAsset = symbol.replace('USDT', '');

  await Promise.all([
    // 1. Live Tabdeal Public USDT/IRT Ticker (converts Rial to Toman if > 200,000)
    (async () => {
      try {
        const ctrl = new AbortController();
        const t = setTimeout(() => ctrl.abort(), 2400);
        const res = await fetch(
          'https://api.tabdeal.org/r/api/v1/ticker/price?symbol=USDTIRT',
          { signal: ctrl.signal }
        );
        clearTimeout(t);
        if (res.ok) {
          const j = (await res.json()) as { price?: string | number };
          const rawP = Number(j.price || 0);
          if (rawP > 10000) {
            usdtIrtRate = rawP > 250000 ? Math.round(rawP / 10) : Math.round(rawP);
          }
        }
      } catch {
        // Fallback to default USDT/Toman rate when offline or blocked
      }
    })(),

    // 2. Live 1H OHLCV Candles (CryptoCompare CORS-friendly public API -> Binance fallback)
    (async () => {
      try {
        const ctrl = new AbortController();
        const t = setTimeout(() => ctrl.abort(), 2600);
        const res = await fetch(
          `https://min-api.cryptocompare.com/data/v2/histohour?fsym=${encodeURIComponent(
            baseAsset
          )}&tsym=USDT&limit=119`,
          { signal: ctrl.signal }
        );
        clearTimeout(t);
        if (res.ok) {
          const j = (await res.json()) as {
            Data?: {
              Data?: Array<{
                time: number;
                open: number;
                high: number;
                low: number;
                close: number;
                volumeto: number;
              }>;
            };
          };
          const arr = j.Data?.Data || [];
          if (arr.length >= 40 && arr[arr.length - 1].close > 0) {
            liveCandles = arr.map((item) => ({
              timestamp: item.time * 1000,
              open: item.open,
              high: item.high,
              low: item.low,
              close: item.close,
              volume: item.volumeto,
            }));
            return;
          }
        }
      } catch {
        // try Binance fallback
      }

      try {
        const ctrl2 = new AbortController();
        const t2 = setTimeout(() => ctrl2.abort(), 2400);
        const bRes = await fetch(
          `https://api.binance.com/api/v3/klines?symbol=${encodeURIComponent(
            symbol
          )}&interval=1h&limit=120`,
          { signal: ctrl2.signal }
        );
        clearTimeout(t2);
        if (bRes.ok) {
          const rows = (await bRes.json()) as Array<[number, string, string, string, string, string]>;
          if (Array.isArray(rows) && rows.length >= 40) {
            liveCandles = rows.map((r) => ({
              timestamp: Number(r[0]),
              open: Number(r[1]),
              high: Number(r[2]),
              low: Number(r[3]),
              close: Number(r[4]),
              volume: Number(r[5]),
            }));
          }
        }
      } catch {
        // Offline — use deterministic fallback below
      }
    })(),
  ]);

  if (liveCandles.length >= 40) {
    return {
      candles: liveCandles,
      usdtIrtRate,
      dataSource: 'live_market',
    };
  }

  return {
    candles: generateDeterministicCandles(symbol, 120),
    usdtIrtRate,
    dataSource: 'offline_deterministic',
  };
}

