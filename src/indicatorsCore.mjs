/**
 * Runtime-Agnostic Pure Indicator & MTF Resonance Core
 * Shared by Node.js scripts and Cloudflare Workers (zero Node fs/path imports).
 */

export const TIMEFRAMES = [
  '15m', '30m', '1h', '90m', '2h', '3h', '4h', '6h', '8h',
  '1d', '2d', '3d', '4d', '5d'
];

export const TF_LABELS = {
  '15m': '15分钟 (15M)',
  '30m': '30分钟 (30M)',
  '1h': '1小时 (1H)',
  '90m': '90分钟 (90M)',
  '2h': '2小时 (2H)',
  '3h': '3小时 (3H)',
  '4h': '4小时 (4H)',
  '6h': '6小时 (6H)',
  '8h': '8小时 (8H)',
  '1d': '日线 (1D)',
  '2d': '2日线 (2D)',
  '3d': '3日线 (3D)',
  '4d': '4日线 (4D)',
  '5d': '5日线 (5D)'
};

export function round(val, digits = 2) {
  if (val === null || val === undefined || Number.isNaN(val)) return null;
  const factor = 10 ** digits;
  return Math.round(val * factor) / factor;
}

export function calcRSI(closes, period = 14) {
  if (!Array.isArray(closes) || closes.length <= period) return null;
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

export function calcEMASeries(values, period) {
  const out = new Array(values.length).fill(null);
  if (!Array.isArray(values) || values.length < period || period <= 0) return out;

  let seedSum = 0;
  for (let i = 0; i < period; i++) seedSum += values[i];
  let ema = seedSum / period;
  out[period - 1] = ema;

  const k = 2 / (period + 1);
  for (let i = period; i < values.length; i++) {
    ema = values[i] * k + ema * (1 - k);
    out[i] = ema;
  }
  return out;
}

export function calcMACDSeries(closes, fast = 12, slow = 26, signal = 9) {
  const len = closes.length;
  const dif = new Array(len).fill(null);
  const dea = new Array(len).fill(null);
  const hist = new Array(len).fill(null);

  if (len < slow + signal) return { dif, dea, hist };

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

export function classifyMacdEma52Trend(bars, ema52Series, macdSeries, ema104Series = null) {
  const n = bars.length;
  if (n < 5) return null;

  const latestClose = bars[n - 1].close;
  const ema52 = ema52Series[n - 1];
  const ema104 = ema104Series ? ema104Series[n - 1] : null;
  const dif = macdSeries.dif[n - 1];
  const dea = macdSeries.dea[n - 1];
  const hist = macdSeries.hist[n - 1];

  if (ema52 === null || dif === null || dea === null || hist === null) return null;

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
    prevHist !== null && prev2Hist !== null && hist > 0 && hist < prevHist && prevHist < prev2Hist;
  const histRising2 =
    prevHist !== null && prev2Hist !== null && hist < 0 && hist > prevHist && prevHist > prev2Hist;

  let signal = '横盘震荡观望';
  let bias = 'Neutral';
  let forecastSummary = '';
  let counterWarning = '';

  if (goldenCross && (aboveEma52 || distToEma52Pct >= -2)) {
    signal = '刚金叉启动';
    bias = 'Bullish';
    forecastSummary = `MACD 近3根K线金叉向上且价格位于 EMA52 (${round(ema52, 2)}) 附近/上方，短线动能刚启动，偏多看涨。`;
    counterWarning = `反方提示：刚金叉若缺乏量能配合，易演变为假金叉，需以跌破 EMA52 ($${round(ema52, 2)}) 作为止损参考。`;
  } else if (aboveEma52 && dif > dea && hist > 0 && !histShrinking2) {
    signal = '多头共振上行';
    bias = 'Bullish';
    forecastSummary = `价格稳居 EMA52 (+${round(distToEma52Pct, 2)}%) 上方且 MACD 处于多头区间，趋势与动量形成正向共振。`;
    counterWarning =
      distToEma52Pct > 10
        ? `反方提示：价格偏离 EMA52 已达 +${round(distToEma52Pct, 2)}%，乖离率偏大，谨防高位获利回吐向均线回踩。`
        : `反方提示：多头趋势中需防 MACD 红柱后续缩量背离，若收盘跌破 EMA52 则共振破坏。`;
  } else if (aboveEma52 && (deathCross || dif < dea || histShrinking2)) {
    signal = '高位回调预警';
    bias = 'Caution';
    forecastSummary = `价格虽仍在 EMA52 上方，但 MACD ${deathCross ? '出现死叉' : '动能柱连续收缩/走弱'}，短线有高位回踩确认支撑需求。`;
    counterWarning = `反方提示：在 EMA52 生命线未被跌破前，高位死叉有时只是强势横盘洗盘，若放量反包红柱则看空预警解除。`;
  } else if (!aboveEma52 && (goldenCross || (dif > dea && hist > 0) || histRising2)) {
    signal = '底部酝酿反弹';
    bias = 'Rebound';
    forecastSummary = `价格仍处 EMA52 下方 (${round(distToEma52Pct, 2)}%)，但 MACD 出现金叉或绿柱连续收窄，空头动能衰减，酝酿超跌反抽。`;
    counterWarning = `反方提示：EMA52 之下反弹常受均线反压，未放量收复 $${round(ema52, 2)} 前仍属弱势反抽，切忌重仓抄底。`;
  } else if (!aboveEma52 && dif <= dea && hist <= 0) {
    signal = '空头共振下行';
    bias = 'Bearish';
    forecastSummary = `价格受压于 EMA52 (${round(distToEma52Pct, 2)}%) 下方，且 MACD 死叉/绿柱发散，中期与短线趋势同步偏空。`;
    counterWarning = `反方提示：空头排列虽弱，但若乖离率过大或遇突发利好，极易触发短线暴力轧空，不宜盲目追空。`;
  } else {
    signal = '横盘震荡观望';
    bias = 'Neutral';
    forecastSummary = `价格与 EMA52 ($${round(ema52, 2)}) 缠绕且 MACD 信号未明朗，短线缺乏单边方向性。`;
    counterWarning = `反方提示：震荡区间内均线反复交叉易产生左右打脸信号，建议等待突破方向后再介入。`;
  }

  if (rrWarning) counterWarning = `${counterWarning} ${rrWarning}`;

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

export function buildIndicatorSnapshot(symbol, bars) {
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

const HTF_INDICES = [13, 12, 11, 10, 9, 8, 7, 6]; // 5d down to 4h

function isLtfBottom(m) {
  if (!m) return false;
  return (
    m.divergence === '底背离穿刺确认' ||
    m.divergence === '底部背离酝酿' ||
    m.signal === '刚金叉启动' ||
    m.signal === '底部酝酿反弹'
  );
}

function isLtfTop(m) {
  if (!m) return false;
  return (
    m.divergence === '顶背离跌破确认' ||
    m.divergence === '顶部背离预警' ||
    m.signal === '高位回调预警' ||
    m.signal === '空头共振下行'
  );
}

export function evaluateMTFResonance(byTf) {
  let bullishCount = 0;
  let bearishCount = 0;
  for (const tf of TIMEFRAMES) {
    const m = byTf[tf];
    if (!m) continue;
    if (m.bias === 'Bullish') bullishCount++;
    if (m.bias === 'Bearish') bearishCount++;
  }

  let activeHtf = null;
  let activeHtfIdx = -1;
  for (const idx of HTF_INDICES) {
    const tf = TIMEFRAMES[idx];
    const m = byTf[tf];
    if (m && (m.zeroAxisState === '零轴反弹位' || m.zeroAxisState === '零轴反抽位')) {
      activeHtf = tf;
      activeHtfIdx = idx;
      break;
    }
  }

  if (activeHtf) {
    const htfMeta = byTf[activeHtf];
    const isBounce = htfMeta.zeroAxisState === '零轴反弹位';
    const subTiers = [
      { label: '次级别', indices: [activeHtfIdx - 1, activeHtfIdx - 2] },
      { label: '次次级别', indices: [activeHtfIdx - 3, activeHtfIdx - 4] },
      { label: '次次次级别', indices: [activeHtfIdx - 5, activeHtfIdx - 6] }
    ];

    const confirmingTfs = [];
    for (const tier of subTiers) {
      for (const sIdx of tier.indices) {
        if (sIdx < 0) continue;
        const subTf = TIMEFRAMES[sIdx];
        const subMeta = byTf[subTf];
        if (!subMeta) continue;
        if ((isBounce && isLtfBottom(subMeta)) || (!isBounce && isLtfTop(subMeta))) {
          confirmingTfs.push(`${subTf.toUpperCase()}(${tier.label})`);
        }
      }
    }

    if (isBounce) {
      if (confirmingTfs.length > 0) {
        return {
          status: '反弹生效',
          tone: 'Bullish',
          htf: activeHtf.toUpperCase(),
          confirmingLtf: confirmingTfs,
          bullishCount,
          bearishCount,
          summary: `大周期 ${activeHtf.toUpperCase()} 处于「零轴反弹位」，且小周期 ${confirmingTfs.slice(0, 3).join('、')} 已出现底部/金叉确认信号，反弹结构生效，可结合小周期切入。`
        };
      }
      return {
        status: '等待次级底部确认',
        tone: 'Caution',
        htf: activeHtf.toUpperCase(),
        confirmingLtf: [],
        bullishCount,
        bearishCount,
        summary: `大周期 ${activeHtf.toUpperCase()} 已回踩至「零轴反弹位」(EMA52)，但次/次次/次次次级别尚未出现底部背离或金叉确认，建议等待小周期止跌信号再进场。`
      };
    }

    if (confirmingTfs.length > 0) {
      return {
        status: '反抽受阻生效',
        tone: 'Bearish',
        htf: activeHtf.toUpperCase(),
        confirmingLtf: confirmingTfs,
        bullishCount,
        bearishCount,
        summary: `大周期 ${activeHtf.toUpperCase()} 处于「零轴反抽位」受压，且小周期 ${confirmingTfs.slice(0, 3).join('、')} 出现顶部/走弱确认信号，反抽大概率受阻回落，注意规避。`
      };
    }
    return {
      status: '反抽未确认(防反转)',
      tone: 'Neutral',
      htf: activeHtf.toUpperCase(),
      confirmingLtf: [],
      bullishCount,
      bearishCount,
      summary: `大周期 ${activeHtf.toUpperCase()} 触及「零轴反抽位」，但小周期暂未出现明显顶部背离或死叉确认，若放量站稳 EMA52 谨防趋势反转。`
    };
  }

  const d1 = byTf['1d'];
  const h4 = byTf['4h'];
  const biasDesc = d1?.aboveEma52 ? '偏多顺势' : '偏空承压';
  return {
    status: '顺势运行',
    tone: d1?.aboveEma52 ? 'Bullish' : 'Bearish',
    htf: '1D',
    confirmingLtf: h4 ? [`4H(${h4.signal})`] : [],
    bullishCount,
    bearishCount,
    summary: `日线 1D 当前${biasDesc}（距 EMA52 ${d1?.distToEma52Pct ?? '--'}%），全 14 周期中 ${bullishCount} 个偏多 / ${bearishCount} 个偏空，暂无大周期归零轴共振触发。`
  };
}

/**
 * Extract actionable real-time alerts across all 14 timeframes for a symbol.
 */
export function extractActiveSignals(symbol, byTf, resonance) {
  const alerts = [];

  if (resonance?.status === '反弹生效' || resonance?.status === '反抽受阻生效') {
    alerts.push({
      symbol,
      tf: resonance.htf.toLowerCase(),
      tfLabel: resonance.htf,
      type: resonance.status,
      tone: resonance.tone,
      detail: resonance.summary
    });
  }

  for (const tf of TIMEFRAMES) {
    const m = byTf[tf];
    if (!m) continue;
    if (m.divergence === '底背离穿刺确认') {
      alerts.push({
        symbol,
        tf,
        tfLabel: tf.toUpperCase(),
        type: '底背离穿刺确认',
        tone: 'Bullish',
        detail: `${tf.toUpperCase()} 出现底背离并站上 EMA52 ($${m.ema52})，目标参考 EMA104 ($${m.ema104 ?? '--'})`
      });
    } else if (m.divergence === '顶背离跌破确认') {
      alerts.push({
        symbol,
        tf,
        tfLabel: tf.toUpperCase(),
        type: '顶背离跌破确认',
        tone: 'Bearish',
        detail: `${tf.toUpperCase()} 出现顶背离并跌破 EMA52 ($${m.ema52})，警惕回踩 EMA104 ($${m.ema104 ?? '--'})`
      });
    } else if (m.signal === '刚金叉启动') {
      alerts.push({
        symbol,
        tf,
        tfLabel: tf.toUpperCase(),
        type: '刚金叉启动',
        tone: 'Bullish',
        detail: `${tf.toUpperCase()} MACD 刚金叉且位于 EMA52 ($${m.ema52}) 附近/上方`
      });
    }
  }

  return alerts;
}
