/**
 * Free US Market Data & News Fetcher
 * Uses Yahoo Finance v8 Chart API + Yahoo/CNBC/MarketWatch RSS + optional Finnhub.
 */

const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function round(val, digits = 2) {
  if (val === null || val === undefined || Number.isNaN(val)) return null;
  const factor = 10 ** digits;
  return Math.round(val * factor) / factor;
}

/**
 * Fetch JSON with timeout and single retry on transient 429/5xx errors.
 */
async function fetchJsonWithRetry(url, headers = {}, retries = 1) {
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const res = await fetch(url, {
        headers: {
          'User-Agent': USER_AGENT,
          Accept: 'application/json, text/plain, */*',
          ...headers
        },
        signal: AbortSignal.timeout(15000)
      });

      if (res.status === 429 || res.status >= 500) {
        if (attempt < retries) {
          await sleep(600 * (attempt + 1));
          continue;
        }
      }
      if (!res.ok) {
        throw new Error(`HTTP ${res.status} for ${url}`);
      }
      return await res.json();
    } catch (err) {
      if (attempt < retries) {
        await sleep(500 * (attempt + 1));
        continue;
      }
      throw err;
    }
  }
}

/**
 * Fetch text (RSS/XML) with timeout.
 */
async function fetchText(url) {
  const res = await fetch(url, {
    headers: { 'User-Agent': USER_AGENT, Accept: 'application/xml, text/xml, */*' },
    signal: AbortSignal.timeout(12000)
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return await res.text();
}

function calcSMA(values, period) {
  if (values.length < period) return null;
  const slice = values.slice(-period);
  return slice.reduce((acc, v) => acc + v, 0) / period;
}

function calcRSI(closes, period = 14) {
  if (closes.length <= period) return null;
  let gains = 0;
  let losses = 0;
  const start = closes.length - period;
  for (let i = start; i < closes.length; i++) {
    const diff = closes[i] - closes[i - 1];
    if (diff >= 0) gains += diff;
    else losses += Math.abs(diff);
  }
  const avgGain = gains / period;
  const avgLoss = losses / period;
  if (avgLoss === 0) return 100;
  const rs = avgGain / avgLoss;
  return 100 - 100 / (1 + rs);
}

function calcATRPercent(bars, period = 14) {
  if (bars.length <= period) return null;
  let trSum = 0;
  const start = bars.length - period;
  for (let i = start; i < bars.length; i++) {
    const cur = bars[i];
    const prev = bars[i - 1];
    const tr = Math.max(
      cur.high - cur.low,
      Math.abs(cur.high - prev.close),
      Math.abs(cur.low - prev.close)
    );
    trSum += tr;
  }
  const atr = trSum / period;
  const latestClose = bars[bars.length - 1].close;
  return latestClose > 0 ? (atr / latestClose) * 100 : null;
}

/**
 * Calculate Exponential Moving Average (EMA) series aligned with input values.
 * Seeds with SMA of first `period` values; earlier indices are null.
 * @param {number[]} values
 * @param {number} period
 */
export function calcEMASeries(values, period) {
  const out = new Array(values.length).fill(null);
  if (!Array.isArray(values) || values.length < period || period <= 0) return out;

  let seedSum = 0;
  for (let i = 0; i < period; i++) {
    seedSum += values[i];
  }
  let ema = seedSum / period;
  out[period - 1] = ema;

  const k = 2 / (period + 1);
  for (let i = period; i < values.length; i++) {
    ema = values[i] * k + ema * (1 - k);
    out[i] = ema;
  }
  return out;
}

/**
 * Calculate classic MACD (12, 26, 9) series aligned with closes.
 * Returns { dif: (number|null)[], dea: (number|null)[], hist: (number|null)[] }
 * @param {number[]} closes
 * @param {number} [fast=12]
 * @param {number} [slow=26]
 * @param {number} [signal=9]
 */
export function calcMACDSeries(closes, fast = 12, slow = 26, signal = 9) {
  const len = closes.length;
  const dif = new Array(len).fill(null);
  const dea = new Array(len).fill(null);
  const hist = new Array(len).fill(null);

  if (len < slow + signal) {
    return { dif, dea, hist };
  }

  const emaFast = calcEMASeries(closes, fast);
  const emaSlow = calcEMASeries(closes, slow);

  const validDif = [];
  const validIndices = [];
  for (let i = slow - 1; i < len; i++) {
    if (emaFast[i] !== null && emaSlow[i] !== null) {
      const val = emaFast[i] - emaSlow[i];
      dif[i] = val;
      validDif.push(val);
      validIndices.push(i);
    }
  }

  const deaValid = calcEMASeries(validDif, signal);
  for (let j = 0; j < validIndices.length; j++) {
    const idx = validIndices[j];
    if (deaValid[j] !== null) {
      dea[idx] = deaValid[j];
      hist[idx] = dif[idx] - deaValid[j];
    }
  }

  return { dif, dea, hist };
}

export const TIMEFRAMES = [
  '15m', '30m', '1h', '90m', '2h', '3h', '4h', '6h', '8h',
  '1d', '2d', '3d', '4d', '5d'
];

/**
 * Classify MACD(12,26,9) + EMA 52 + EMA 104 trend direction, 0-axis state,
 * top/bottom divergence, and EMA104 Risk/Reward counter-warning.
 */
export function classifyMacdEma52Trend(bars, ema52Series, macdSeries, ema104Series = null) {
  const n = bars.length;
  if (n < 5) return null;

  const latestClose = bars[n - 1].close;
  const ema52 = ema52Series[n - 1];
  const ema104 = ema104Series ? ema104Series[n - 1] : null;
  const dif = macdSeries.dif[n - 1];
  const dea = macdSeries.dea[n - 1];
  const hist = macdSeries.hist[n - 1];

  if (ema52 === null || dif === null || dea === null || hist === null) {
    return null;
  }

  const aboveEma52 = latestClose > ema52;
  const distToEma52Pct = ((latestClose - ema52) / ema52) * 100;
  const distToEma104Pct = ema104 ? ((latestClose - ema104) / ema104) * 100 : null;
  const ema52Prev5 = ema52Series[Math.max(0, n - 6)];
  const ema52SlopePct = ema52Prev5 ? ((ema52 - ema52Prev5) / ema52Prev5) * 100 : 0;

  let zeroAxisState = '远离零轴';
  if (ema104 !== null) {
    if (ema52 >= ema104 && distToEma52Pct >= -2.5 && distToEma52Pct <= 2.8) {
      zeroAxisState = '零轴反弹位';
    } else if (ema52 < ema104 && distToEma52Pct >= -2.8 && distToEma52Pct <= 2.2) {
      zeroAxisState = '零轴反抽位';
    }
  } else if (Math.abs(distToEma52Pct) <= 2.5) {
    zeroAxisState = aboveEma52 ? '零轴反弹位' : '零轴反抽位';
  }

  let goldenCross = false;
  let deathCross = false;
  const lookbackStart = Math.max(1, n - 3);
  for (let i = lookbackStart; i < n; i++) {
    const prevDif = macdSeries.dif[i - 1];
    const prevDea = macdSeries.dea[i - 1];
    const curDif = macdSeries.dif[i];
    const curDea = macdSeries.dea[i];
    if (prevDif !== null && prevDea !== null && curDif !== null && curDea !== null) {
      if (prevDif <= prevDea && curDif > curDea) goldenCross = true;
      if (prevDif >= prevDea && curDif < curDea) deathCross = true;
    }
  }

  // Detect Top / Bottom Divergence over last ~35 bars
  let divergence = null;
  let divSwingLow = null;
  if (n >= 40) {
    let minIdx1 = n - 1;
    for (let k = Math.max(0, n - 12); k < n; k++) {
      if (bars[k].low < bars[minIdx1].low) minIdx1 = k;
    }
    let minIdx0 = Math.max(0, minIdx1 - 32);
    for (let k = Math.max(0, minIdx1 - 32); k <= minIdx1 - 5; k++) {
      if (bars[k].low < bars[minIdx0].low) minIdx0 = k;
    }
    if (
      minIdx1 - minIdx0 >= 5 &&
      bars[minIdx1].low < bars[minIdx0].low * 0.995 &&
      macdSeries.dif[minIdx1] !== null &&
      macdSeries.dif[minIdx0] !== null &&
      macdSeries.dif[minIdx1] > macdSeries.dif[minIdx0]
    ) {
      divSwingLow = bars[minIdx1].low;
      divergence = aboveEma52 ? '底背离穿刺确认' : '底部背离酝酿';
    }

    let maxIdx1 = n - 1;
    for (let k = Math.max(0, n - 12); k < n; k++) {
      if (bars[k].high > bars[maxIdx1].high) maxIdx1 = k;
    }
    let maxIdx0 = Math.max(0, maxIdx1 - 32);
    for (let k = Math.max(0, maxIdx1 - 32); k <= maxIdx1 - 5; k++) {
      if (bars[k].high > bars[maxIdx0].high) maxIdx0 = k;
    }
    if (
      maxIdx1 - maxIdx0 >= 5 &&
      bars[maxIdx1].high > bars[maxIdx0].high * 1.005 &&
      macdSeries.dif[maxIdx1] !== null &&
      macdSeries.dif[maxIdx0] !== null &&
      macdSeries.dif[maxIdx1] < macdSeries.dif[maxIdx0]
    ) {
      divergence = !aboveEma52 ? '顶背离跌破确认' : '顶部背离预警';
    }
  }

  let rrToEma104 = null;
  let rrWarning = '';
  if (ema104 !== null && latestClose < ema104 && (divergence?.startsWith('底') || !aboveEma52)) {
    const recentLow = divSwingLow ?? Math.min(...bars.slice(Math.max(0, n - 12)).map((b) => b.low));
    const reward = ema104 - latestClose;
    const risk = Math.max(latestClose * 0.015, latestClose - recentLow);
    rrToEma104 = round(reward / risk, 2);
    if (rrToEma104 < 1.2) {
      rrWarning = `⚠️ 距 EMA104 目标位 ($${round(ema104, 2)}) 空间仅 +${round(Math.abs(distToEma104Pct), 2)}%，盈亏比不足 (R:R=${rrToEma104})，谨防赢小亏大！`;
    }
  }

  const prevHist = macdSeries.hist[n - 2];
  const prev2Hist = macdSeries.hist[n - 3];
  const histShrinking2 =
    prevHist !== null &&
    prev2Hist !== null &&
    hist > 0 &&
    hist < prevHist &&
    prevHist < prev2Hist;
  const histRising2 =
    prevHist !== null &&
    prev2Hist !== null &&
    hist < 0 &&
    hist > prevHist &&
    prevHist > prev2Hist;

  let signal = '横盘震荡观望';
  let bias = 'Neutral';
  let forecastSummary = '';
  let counterWarning = '';

  if (goldenCross && (aboveEma52 || distToEma52Pct >= -2)) {
    signal = '刚金叉启动';
    bias = 'Bullish';
    forecastSummary = `MACD 近3日金叉向上且股价位于 EMA52 (${round(ema52, 2)}) 附近/上方，短线动能刚启动，偏多看涨。`;
    counterWarning = `反方提示：刚金叉若缺乏量能配合或大盘拖累，易演变为假金叉，需以跌破 EMA52 ($${round(ema52, 2)}) 作为止损参考。`;
  } else if (aboveEma52 && dif > dea && hist > 0 && !histShrinking2) {
    signal = '多头共振上行';
    bias = 'Bullish';
    forecastSummary = `股价稳居 EMA52 (+${round(distToEma52Pct, 2)}%) 上方且 MACD 处于零上/多头区间，趋势与动量形成正向共振。`;
    counterWarning =
      distToEma52Pct > 10
        ? `反方提示：股价偏离 EMA52 已达 +${round(distToEma52Pct, 2)}%，乖离率偏大，谨防高位获利回吐向均线回踩。`
        : `反方提示：多头趋势中需防 MACD 红柱后续缩量背离，若收盘跌破 EMA52 则共振破坏。`;
  } else if (aboveEma52 && (deathCross || dif < dea || histShrinking2)) {
    signal = '高位回调预警';
    bias = 'Caution';
    forecastSummary = `股价虽仍在 EMA52 上方，但 MACD ${deathCross ? '出现死叉' : '动能柱连续收缩/走弱'}，短线有高位回踩确认支撑需求。`;
    counterWarning = `反方提示：在 EMA52 生命线未被跌破前，高位死叉有时只是强势横盘洗盘，若放量反包红柱则看空预警解除。`;
  } else if (!aboveEma52 && (goldenCross || (dif > dea && hist > 0) || histRising2)) {
    signal = '底部酝酿反弹';
    bias = 'Rebound';
    forecastSummary = `股价仍处 EMA52 下方 (${round(distToEma52Pct, 2)}%)，但 MACD 出现金叉或绿柱连续收窄，空头动能衰减，酝酿超跌反抽。`;
    counterWarning = `反方提示：EMA52 之下反弹常受均线反压，未放量收复 $${round(ema52, 2)} 前仍属弱势反抽，切忌重仓抄底。`;
  } else if (!aboveEma52 && dif <= dea && hist <= 0) {
    signal = '空头共振下行';
    bias = 'Bearish';
    forecastSummary = `股价受压于 EMA52 (${round(distToEma52Pct, 2)}%) 下方，且 MACD 死叉/绿柱发散，中期与短线趋势同步偏空。`;
    counterWarning = `反方提示：空头排列虽弱，但若乖离率过大或遇突发利好，极易触发短线暴力轧空，不宜盲目追空。`;
  } else {
    signal = '横盘震荡观望';
    bias = 'Neutral';
    forecastSummary = `股价与 EMA52 ($${round(ema52, 2)}) 缠绕且 MACD 信号未明朗，短线缺乏单边方向性。`;
    counterWarning = `反方提示：震荡区间内均线反复交叉易产生左右打脸信号，建议等待放量突破方向后再介入。`;
  }

  if (rrWarning) {
    counterWarning = `${counterWarning} ${rrWarning}`;
  }

  return {
    signal,
    bias,
    forecastSummary,
    counterWarning,
    ema52: round(ema52, 2),
    ema104: ema104 !== null ? round(ema104, 2) : null,
    distToEma52Pct: round(distToEma52Pct, 2),
    distToEma104Pct: distToEma104Pct !== null ? round(distToEma104Pct, 2) : null,
    ema52SlopePct: round(ema52SlopePct, 2),
    zeroAxisState,
    divergence,
    rrToEma104,
    dif: round(dif, 3),
    dea: round(dea, 3),
    hist: round(hist, 3),
    goldenCross,
    deathCross,
    aboveEma52
  };
}

/**
 * Parse Yahoo Finance v8 Chart payload into a clean technical snapshot.
 */
function parseChartSnapshot(symbol, payload) {
  const result = payload?.chart?.result?.[0];
  if (!result) return null;

  const meta = result.meta || {};
  const timestamps = result.timestamp || [];
  const quote = result.indicators?.quote?.[0] || {};
  const opens = quote.open || [];
  const highs = quote.high || [];
  const lows = quote.low || [];
  const closes = quote.close || [];
  const volumes = quote.volume || [];

  const bars = [];
  for (let i = 0; i < timestamps.length; i++) {
    const c = closes[i];
    const h = highs[i];
    const l = lows[i];
    const o = opens[i];
    const v = volumes[i];
    if (c == null || h == null || l == null || o == null) continue;
    const dateStr = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/New_York',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    }).format(new Date(timestamps[i] * 1000));

    bars.push({
      date: dateStr,
      open: o,
      high: h,
      low: l,
      close: c,
      volume: v ?? 0
    });
  }

  if (bars.length < 5) return null;

  const latestBar = bars[bars.length - 1];
  const prevBar = bars[bars.length - 2];

  const regularPrice = meta.regularMarketPrice ?? latestBar.close;
  const prevClose = prevBar.close;
  const preMarketPrice = meta.preMarketPrice ?? null;
  const effectivePrice = preMarketPrice ?? regularPrice;

  const referenceClose = preMarketPrice ? regularPrice : prevClose;
  const changePct =
    referenceClose > 0 ? ((effectivePrice - referenceClose) / referenceClose) * 100 : 0;

  const regularChangePct =
    prevBar.close > 0 ? ((latestBar.close - prevBar.close) / prevBar.close) * 100 : 0;

  const closeSeries = bars.map((b) => b.close);
  const volSeries = bars.map((b) => b.volume).filter((v) => v > 0);
  const avgVol20 = volSeries.length >= 20
    ? volSeries.slice(-20).reduce((a, b) => a + b, 0) / 20
    : volSeries.reduce((a, b) => a + b, 0) / Math.max(volSeries.length, 1);

  const latestVolume = latestBar.volume || meta.regularMarketVolume || 0;
  const rvol = avgVol20 > 0 ? latestVolume / avgVol20 : 1;

  const sma20 = calcSMA(closeSeries, 20);
  const sma50 = calcSMA(closeSeries, 50);
  const rsi14 = calcRSI(closeSeries, 14);
  const atrPct = calcATRPercent(bars, 14);

  const ema52Series = calcEMASeries(closeSeries, 52);
  const ema104Series = calcEMASeries(closeSeries, 104);
  const macdSeries = calcMACDSeries(closeSeries, 12, 26, 9);
  const macdEma52 = classifyMacdEma52Trend(bars, ema52Series, macdSeries, ema104Series);

  const seriesStart = Math.max(0, bars.length - 60);
  const series60 = [];
  for (let i = seriesStart; i < bars.length; i++) {
    series60.push({
      date: bars[i].date,
      close: round(bars[i].close, 2),
      ema52: ema52Series[i] !== null ? round(ema52Series[i], 2) : null,
      ema104: ema104Series[i] !== null ? round(ema104Series[i], 2) : null,
      dif: macdSeries.dif[i] !== null ? round(macdSeries.dif[i], 3) : null,
      dea: macdSeries.dea[i] !== null ? round(macdSeries.dea[i], 3) : null,
      hist: macdSeries.hist[i] !== null ? round(macdSeries.hist[i], 3) : null
    });
  }

  const fiveDayIdx = Math.max(0, bars.length - 6);
  const fiveDayChangePct =
    bars[fiveDayIdx].close > 0
      ? ((latestBar.close - bars[fiveDayIdx].close) / bars[fiveDayIdx].close) * 100
      : 0;

  const gapPct =
    prevBar.close > 0 ? ((latestBar.open - prevBar.close) / prevBar.close) * 100 : 0;

  const high52w = meta.fiftyTwoWeekHigh ?? Math.max(...bars.map((b) => b.high));
  const low52w = meta.fiftyTwoWeekLow ?? Math.min(...bars.map((b) => b.low));
  const distFromHigh52wPct = high52w > 0 ? ((effectivePrice - high52w) / high52w) * 100 : null;

  return {
    symbol,
    price: round(effectivePrice, 2),
    regularPrice: round(regularPrice, 2),
    preMarketPrice: preMarketPrice ? round(preMarketPrice, 2) : null,
    prevClose: round(prevBar.close, 2),
    changePct: round(changePct, 2),
    regularChangePct: round(regularChangePct, 2),
    fiveDayChangePct: round(fiveDayChangePct, 2),
    gapPct: round(gapPct, 2),
    volume: Math.round(latestVolume),
    avgVolume20: Math.round(avgVol20),
    rvol: round(rvol, 2),
    sma20: round(sma20, 2),
    sma50: round(sma50, 2),
    aboveSma20: sma20 ? effectivePrice > sma20 : null,
    aboveSma50: sma50 ? effectivePrice > sma50 : null,
    rsi14: round(rsi14, 1),
    atrPct: round(atrPct, 2),
    high52w: round(high52w, 2),
    low52w: round(low52w, 2),
    distFromHigh52wPct: round(distFromHigh52wPct, 2),
    latestBarDate: latestBar.date,
    macdEma52,
    series60
  };
}

/**
 * Fetch Yahoo Finance chart snapshots in polite batches.
 * @param {string[]} symbols
 * @param {string} [range='6mo']
 */
export async function fetchQuoteSnapshots(symbols, range = '6mo') {
  const unique = [...new Set(symbols)];
  const results = new Map();
  const batchSize = 5;
  let networkSuccesses = 0;

  for (let i = 0; i < unique.length; i += batchSize) {
    const batch = unique.slice(i, i + batchSize);
    const settled = await Promise.allSettled(
      batch.map(async (sym) => {
        const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(
          sym
        )}?interval=1d&range=${range}&includePrePost=true`;
        const json = await fetchJsonWithRetry(url);
        const snap = parseChartSnapshot(sym, json);
        if (snap) {
          results.set(sym, snap);
          networkSuccesses++;
        }
      })
    );

    for (const item of settled) {
      if (item.status === 'rejected') {
        // Individual symbol failure is non-fatal
      }
    }

    if (i + batchSize < unique.length) {
      await sleep(150);
    }
  }

  if (unique.length > 0 && networkSuccesses === 0) {
    throw new Error('无法连接行情数据源（Yahoo Finance 所有请求均失败）。请检查网络或代理设置。');
  }

  return results;
}

/**
 * Format Unix timestamp in America/New_York timezone.
 */
function formatNYTimestamp(unixSec, includeTime = false) {
  const dateObj = new Date(unixSec * 1000);
  if (!includeTime) {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/New_York',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    }).format(dateObj);
  }
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/New_York',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false
    })
      .formatToParts(dateObj)
      .map((p) => [p.type, p.value])
  );
  const hh = parts.hour === '24' ? '00' : parts.hour;
  return `${parts.month}-${parts.day} ${hh}:${parts.minute}`;
}

/**
 * Aggregate OHLCV bars into larger timeframe bars (e.g., 4 x 60m -> 4h).
 * @param {Array<{date:string,open:number,high:number,low:number,close:number,volume:number}>} bars
 * @param {number} [groupSize=4]
 */
export function aggregateBars(bars, groupSize = 4) {
  if (!Array.isArray(bars) || bars.length === 0 || groupSize <= 1) return bars || [];
  const out = [];
  for (let i = 0; i < bars.length; i += groupSize) {
    const chunk = bars.slice(i, i + groupSize);
    if (chunk.length === 0) continue;
    out.push({
      date: chunk[chunk.length - 1].date,
      open: chunk[0].open,
      high: Math.max(...chunk.map((b) => b.high)),
      low: Math.min(...chunk.map((b) => b.low)),
      close: chunk[chunk.length - 1].close,
      volume: chunk.reduce((sum, b) => sum + (b.volume || 0), 0)
    });
  }
  return out;
}

/**
 * Build a compact indicator snapshot (price, changePct, rsi14, macdEma52, last 60 bars).
 */
function buildIndicatorSnapshot(symbol, bars) {
  if (!bars || bars.length < 15) return null;
  const latestBar = bars[bars.length - 1];
  const prevBar = bars[bars.length - 2];
  const changePct =
    prevBar && prevBar.close > 0
      ? ((latestBar.close - prevBar.close) / prevBar.close) * 100
      : 0;

  const closeSeries = bars.map((b) => b.close);
  const rsi14 = calcRSI(closeSeries, 14);
  const ema52Series = calcEMASeries(closeSeries, 52);
  const ema104Series = calcEMASeries(closeSeries, 104);
  const macdSeries = calcMACDSeries(closeSeries, 12, 26, 9);
  const macdEma52 = classifyMacdEma52Trend(bars, ema52Series, macdSeries, ema104Series);
  if (!macdEma52) return null;

  const seriesStart = Math.max(0, bars.length - 60);
  const series = [];
  for (let i = seriesStart; i < bars.length; i++) {
    series.push({
      date: bars[i].date,
      close: round(bars[i].close, 2),
      ema52: ema52Series[i] !== null ? round(ema52Series[i], 2) : null,
      ema104: ema104Series[i] !== null ? round(ema104Series[i], 2) : null,
      dif: macdSeries.dif[i] !== null ? round(macdSeries.dif[i], 3) : null,
      dea: macdSeries.dea[i] !== null ? round(macdSeries.dea[i], 3) : null,
      hist: macdSeries.hist[i] !== null ? round(macdSeries.hist[i], 3) : null
    });
  }

  return {
    symbol,
    price: round(latestBar.close, 2),
    changePct: round(changePct, 2),
    rsi14: round(rsi14, 1),
    macdEma52,
    series
  };
}

/**
 * Fetch intraday timeframe bars (15m, 30m, 60m) in polite batches.
 * When interval === '60m', also computes 4h aggregated snapshots in the same pass.
 * Returns { primary: Map, fourHour: Map | null }
 * @param {string[]} symbols
 * @param {'15m'|'30m'|'60m'} interval
 * @param {string} range
 */
export async function fetchIntradayTimeframeSnapshots(symbols, interval, range) {
  const unique = [...new Set(symbols)];
  const primary = new Map();
  const fourHour = interval === '60m' ? new Map() : null;
  const batchSize = 6;
  let networkSuccesses = 0;

  for (let i = 0; i < unique.length; i += batchSize) {
    const batch = unique.slice(i, i + batchSize);
    await Promise.allSettled(
      batch.map(async (sym) => {
        const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(
          sym
        )}?interval=${interval}&range=${range}&includePrePost=false`;
        const json = await fetchJsonWithRetry(url);
        const result = json?.chart?.result?.[0];
        if (!result) return;

        const timestamps = result.timestamp || [];
        const quote = result.indicators?.quote?.[0] || {};
        const opens = quote.open || [];
        const highs = quote.high || [];
        const lows = quote.low || [];
        const closes = quote.close || [];
        const volumes = quote.volume || [];

        const bars = [];
        for (let k = 0; k < timestamps.length; k++) {
          const c = closes[k];
          const h = highs[k];
          const l = lows[k];
          const o = opens[k];
          if (c == null || h == null || l == null || o == null) continue;
          bars.push({
            date: formatNYTimestamp(timestamps[k], true),
            open: o,
            high: h,
            low: l,
            close: c,
            volume: volumes[k] ?? 0
          });
        }

        const snap = buildIndicatorSnapshot(sym, bars);
        if (snap) {
          primary.set(sym, snap);
          networkSuccesses++;
        }

        if (fourHour) {
          const bars4h = aggregateBars(bars, 4);
          const snap4h = buildIndicatorSnapshot(sym, bars4h);
          if (snap4h) fourHour.set(sym, snap4h);
        }
      })
    );

    if (i + batchSize < unique.length) {
      await sleep(120);
    }
  }

  if (unique.length > 0 && networkSuccesses === 0) {
    throw new Error(`无法拉取 ${interval} 周期行情数据（所有请求均失败）。`);
  }

  return { primary, fourHour };
}

/**
 * Fetch daily close price history map for scorecard T+1/T+3/T+5 evaluation.
 * Returns Map<symbol, Array<{date: string, close: number}>>
 * @param {string[]} symbols
 */
export async function fetchDailyHistoryMap(symbols, range = '3mo') {
  const unique = [...new Set(symbols)];
  const historyMap = new Map();
  const batchSize = 5;

  for (let i = 0; i < unique.length; i += batchSize) {
    const batch = unique.slice(i, i + batchSize);
    await Promise.allSettled(
      batch.map(async (sym) => {
        const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(
          sym
        )}?interval=1d&range=${range}`;
        const json = await fetchJsonWithRetry(url);
        const result = json?.chart?.result?.[0];
        if (!result) return;
        const timestamps = result.timestamp || [];
        const closes = result.indicators?.quote?.[0]?.close || [];
        const series = [];
        for (let k = 0; k < timestamps.length; k++) {
          if (closes[k] == null) continue;
          const dateStr = new Intl.DateTimeFormat('en-CA', {
            timeZone: 'America/New_York',
            year: 'numeric',
            month: '2-digit',
            day: '2-digit'
          }).format(new Date(timestamps[k] * 1000));
          series.push({ date: dateStr, close: round(closes[k], 2) });
        }
        if (series.length > 0) {
          historyMap.set(sym, series);
        }
      })
    );
    if (i + batchSize < unique.length) await sleep(150);
  }

  return historyMap;
}

function decodeXmlEntities(str = '') {
  return str
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .trim();
}

function parseRssItems(xml, limit = 8) {
  const items = [];
  const itemRegex = /<item>([\s\S]*?)<\/item>/gi;
  let match;
  while ((match = itemRegex.exec(xml)) !== null && items.length < limit) {
    const block = match[1];
    const titleMatch = block.match(/<title>([\s\S]*?)<\/title>/i);
    const pubMatch = block.match(/<pubDate>([\s\S]*?)<\/pubDate>/i);
    const linkMatch = block.match(/<link>([\s\S]*?)<\/link>/i);
    if (titleMatch) {
      items.push({
        title: decodeXmlEntities(titleMatch[1]),
        pubDate: pubMatch ? decodeXmlEntities(pubMatch[1]) : '',
        link: linkMatch ? decodeXmlEntities(linkMatch[1]) : ''
      });
    }
  }
  return items;
}

/**
 * Fetch macro financial headlines from CNBC & MarketWatch RSS.
 */
export async function fetchMacroNews() {
  const feeds = [
    { source: 'CNBC Markets', url: 'https://search.cnbc.com/rs/search/combinedcms/view.xml?partnerId=wrss01&id=20910258' },
    { source: 'Yahoo Finance', url: 'https://feeds.finance.yahoo.com/rss/2.0/headline?s=SPY,QQQ&region=US&lang=en-US' }
  ];

  const allHeadlines = [];
  for (const feed of feeds) {
    try {
      const xml = await fetchText(feed.url);
      const items = parseRssItems(xml, 6);
      for (const item of items) {
        allHeadlines.push({ source: feed.source, title: item.title, pubDate: item.pubDate });
      }
    } catch {
      // Non-fatal
    }
  }
  return allHeadlines.slice(0, 10);
}

/**
 * Fetch per-ticker headlines from Yahoo Finance RSS + optional Finnhub API.
 * @param {string[]} tickers
 */
export async function fetchTickerNews(tickers) {
  const newsMap = new Map();
  const finnhubKey = process.env.FINNHUB_API_KEY;

  await Promise.allSettled(
    tickers.map(async (sym) => {
      const headlines = [];
      try {
        const rssUrl = `https://feeds.finance.yahoo.com/rss/2.0/headline?s=${encodeURIComponent(
          sym
        )}&region=US&lang=en-US`;
        const xml = await fetchText(rssUrl);
        for (const item of parseRssItems(xml, 4)) {
          headlines.push(item.title);
        }
      } catch {
        // Ignore individual RSS errors
      }

      if (finnhubKey && headlines.length < 3) {
        try {
          const to = new Date().toISOString().slice(0, 10);
          const from = new Date(Date.now() - 4 * 86400000).toISOString().slice(0, 10);
          const fhUrl = `https://finnhub.io/api/v1/company-news?symbol=${encodeURIComponent(
            sym
          )}&from=${from}&to=${to}&token=${encodeURIComponent(finnhubKey)}`;
          const data = await fetchJsonWithRetry(fhUrl, {}, 0);
          if (Array.isArray(data)) {
            for (const row of data.slice(0, 3)) {
              if (row.headline) headlines.push(row.headline);
            }
          }
        } catch {
          // Ignore Finnhub fallback error
        }
      }

      newsMap.set(sym, [...new Set(headlines)].slice(0, 4));
    })
  );

  return newsMap;
}

async function fetchRawBarsForSymbol(symbol, interval, range, includeTime = true) {
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(
    symbol
  )}?interval=${interval}&range=${range}&includePrePost=false`;
  const json = await fetchJsonWithRetry(url);
  const result = json?.chart?.result?.[0];
  if (!result) return [];

  const timestamps = result.timestamp || [];
  const quote = result.indicators?.quote?.[0] || {};
  const opens = quote.open || [];
  const highs = quote.high || [];
  const lows = quote.low || [];
  const closes = quote.close || [];
  const volumes = quote.volume || [];

  const bars = [];
  for (let k = 0; k < timestamps.length; k++) {
    const c = closes[k];
    const h = highs[k];
    const l = lows[k];
    const o = opens[k];
    if (c == null || h == null || l == null || o == null) continue;
    bars.push({
      date: formatNYTimestamp(timestamps[k], includeTime),
      open: o,
      high: h,
      low: l,
      close: c,
      volume: volumes[k] ?? 0
    });
  }
  return bars;
}

/**
 * Fetch 4 base series (15m/1mo, 30m/60d, 60m/1y, 1d/5y) in polite batches
 * and derive all 14 timeframes:
 *   15m, 30m, 1h, 90m, 2h, 3h, 4h, 6h, 8h, 1d, 2d, 3d, 4d, 5d
 * Returns { [tf]: Map<symbol, snapshot> }
 * @param {string[]} symbols
 */
const BINANCE_PROXY_MAP = {
  BTCUSDT: 'BTCUSDT',
  'BTC-USD': 'BTCUSDT',
  XAUUSD: 'PAXGUSDT'
};

async function fetchBinanceBars(binanceSym, interval, limit = 500, includeTime = true) {
  const url = `https://data-api.binance.vision/api/v3/klines?symbol=${encodeURIComponent(
    binanceSym
  )}&interval=${interval}&limit=${limit}`;
  const json = await fetchJsonWithRetry(url);
  if (!Array.isArray(json)) return [];
  return json.map((k) => ({
    date: formatNYTimestamp(Math.floor(k[0] / 1000), includeTime),
    open: Number(k[1]),
    high: Number(k[2]),
    low: Number(k[3]),
    close: Number(k[4]),
    volume: Number(k[5]) || 0
  }));
}

async function fetchBaseBars(sym, interval, yahooRange, binanceLimit, includeTime) {
  const binanceSym = BINANCE_PROXY_MAP[sym];
  if (binanceSym) {
    const bInterval = interval === '60m' ? '1h' : interval;
    const bars = await fetchBinanceBars(binanceSym, bInterval, binanceLimit, includeTime).catch(() => []);
    if (bars.length >= 60) return bars;
    // Fallback for XAUUSD -> GC=F on Yahoo if Binance unavailable
    const fallbackSym = sym === 'XAUUSD' ? 'GC=F' : sym === 'BTCUSDT' ? 'BTC-USD' : sym;
    return await fetchRawBarsForSymbol(fallbackSym, interval, yahooRange, includeTime).catch(() => []);
  }
  return await fetchRawBarsForSymbol(sym, interval, yahooRange, includeTime).catch(() => []);
}

export async function fetchAll14Timeframes(symbols) {
  const unique = [...new Set(symbols)];
  const tfMaps = Object.fromEntries(TIMEFRAMES.map((tf) => [tf, new Map()]));
  const batchSize = 6;

  for (let i = 0; i < unique.length; i += batchSize) {
    const batch = unique.slice(i, i + batchSize);
    await Promise.allSettled(
      batch.map(async (sym) => {
        const [b15m, b30m, b60m, b1d] = await Promise.all([
          fetchBaseBars(sym, '15m', '1mo', 500, true),
          fetchBaseBars(sym, '30m', '60d', 500, true),
          fetchBaseBars(sym, '60m', '1y', 1000, true),
          fetchBaseBars(sym, '1d', '5y', 1000, false)
        ]);

        const derived = {
          '15m': b15m,
          '30m': b30m,
          '90m': aggregateBars(b30m, 3),
          '1h': b60m,
          '2h': aggregateBars(b60m, 2),
          '3h': aggregateBars(b60m, 3),
          '4h': aggregateBars(b60m, 4),
          '6h': aggregateBars(b60m, 6),
          '8h': aggregateBars(b60m, 8),
          '1d': b1d,
          '2d': aggregateBars(b1d, 2),
          '3d': aggregateBars(b1d, 3),
          '4d': aggregateBars(b1d, 4),
          '5d': aggregateBars(b1d, 5)
        };

        for (const tf of TIMEFRAMES) {
          const snap = buildIndicatorSnapshot(sym, derived[tf]);
          if (snap) tfMaps[tf].set(sym, snap);
        }
      })
    );

    if (i + batchSize < unique.length) {
      await sleep(120);
    }
  }

  return tfMaps;
}
