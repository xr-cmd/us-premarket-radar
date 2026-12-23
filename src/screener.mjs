/**
 * Quantitative Pre-Market Screener
 * Scores each liquid stock on both Opportunity Potential and Short-Term Risk/Danger.
 */

export function scoreStock(stock, watchlistSet = new Set()) {
  let opportunityScore = 0;
  let riskScore = 0;
  const oppReasons = [];
  const riskReasons = [];

  const {
    price,
    sma20,
    sma50,
    rsi14,
    rvol,
    changePct,
    fiveDayChangePct,
    gapPct,
    atrPct,
    distFromHigh52wPct
  } = stock;

  // --- Trend alignment ---
  if (sma20 && sma50 && price > sma20 && sma20 > sma50) {
    opportunityScore += 25;
    oppReasons.push('均线多头排列 (Price > SMA20 > SMA50)');
  } else if (sma20 && price > sma20) {
    opportunityScore += 14;
    oppReasons.push('站上20日均线');
  } else if (sma20 && sma50 && price < sma20 && sma20 < sma50) {
    riskScore += 26;
    riskReasons.push('均线空头排列 (Price < SMA20 < SMA50)');
  } else if (sma20 && price < sma20) {
    riskScore += 12;
    riskReasons.push('跌破20日均线');
  }

  // --- RSI sweet spot vs overbought/oversold ---
  if (rsi14 !== null) {
    if (rsi14 >= 48 && rsi14 <= 66) {
      opportunityScore += 20;
      oppReasons.push(`RSI(${rsi14}) 处于健康动量区间`);
    } else if (rsi14 < 36 && sma50 && price > sma50 * 0.95) {
      opportunityScore += 18;
      oppReasons.push(`RSI(${rsi14}) 超卖回踩支撑区`);
    } else if (rsi14 > 74) {
      riskScore += 28;
      riskReasons.push(`RSI(${rsi14}) 严重超买，警惕追高回撤`);
    } else if (rsi14 > 68) {
      riskScore += 14;
      riskReasons.push(`RSI(${rsi14}) 偏热`);
    } else if (rsi14 < 30) {
      riskScore += 16;
      riskReasons.push(`RSI(${rsi14}) 弱势破位惯性`);
    }
  }

  // --- Volume / RVOL ---
  if (rvol >= 1.5 && changePct > 0) {
    opportunityScore += 22;
    oppReasons.push(`放量上攻 (RVOL ${rvol}x)`);
  } else if (rvol >= 1.15 && changePct >= 0) {
    opportunityScore += 12;
    oppReasons.push(`量能温和放大 (RVOL ${rvol}x)`);
  } else if (rvol >= 1.4 && changePct < -1.5) {
    riskScore += 24;
    riskReasons.push(`放量下挫 (RVOL ${rvol}x, ${changePct}%)`);
  }

  // --- 5-day momentum & Gap ---
  if (fiveDayChangePct >= 2 && fiveDayChangePct <= 10) {
    opportunityScore += 14;
    oppReasons.push(`5日趋势稳健 (+${fiveDayChangePct}%)`);
  } else if (fiveDayChangePct > 16) {
    riskScore += 22;
    riskReasons.push(`5日涨幅过高 (+${fiveDayChangePct}%)，获利盘兑现风险`);
  } else if (fiveDayChangePct < -10) {
    riskScore += 20;
    riskReasons.push(`5日连跌走弱 (${fiveDayChangePct}%)`);
  }

  if (gapPct > 4) {
    riskScore += 16;
    riskReasons.push(`跳空高开/异动幅度较大 (+${gapPct}%)，防高开低走`);
  } else if (gapPct < -4) {
    riskScore += 18;
    riskReasons.push(`大幅低开 (${gapPct}%)，接飞刀风险`);
  }

  // --- Volatility & Extension ---
  if (atrPct !== null && atrPct > 5.5) {
    riskScore += 15;
    riskReasons.push(`日均波幅过高 (ATR ${atrPct}%)`);
  }

  if (sma20 && price > sma20 * 1.12) {
    riskScore += 18;
    riskReasons.push('乖离率过大，偏离20日均线超12%');
  }

  if (distFromHigh52wPct !== null && distFromHigh52wPct >= -5 && distFromHigh52wPct <= 0) {
    opportunityScore += 10;
    oppReasons.push('接近52周新高突破区');
  }

  // --- MACD(12,26,9) + EMA 52 Resonance ---
  if (stock.macdEma52) {
    const sig = stock.macdEma52.signal;
    if (sig === '多头共振上行' || sig === '刚金叉启动') {
      opportunityScore += 8;
      oppReasons.push(`MACD×EMA52: ${sig}`);
    } else if (sig === '空头共振下行' || sig === '高位回调预警') {
      riskScore += 8;
      riskReasons.push(`MACD×EMA52: ${sig}`);
    }
    if (stock.macdEma52.divergence === '顶背离跌破确认') {
      riskScore += 12;
      riskReasons.push('日线顶背离跌破EMA52（历史81%回踩EMA104）');
    } else if (stock.macdEma52.divergence === '底背离穿刺确认') {
      opportunityScore += 6;
      oppReasons.push('日线底背离穿刺EMA52');
    }
  }

  const isWatchlist = watchlistSet.has(stock.symbol);
  if (isWatchlist) {
    opportunityScore += 6;
  }

  return {
    ...stock,
    isWatchlist,
    opportunityScore: Math.min(100, Math.round(opportunityScore)),
    riskScore: Math.min(100, Math.round(riskScore)),
    oppReasons,
    riskReasons
  };
}

/**
 * Filter universe and select Top N candidates covering opportunities, high-risk, and watchlist.
 */
export function screenCandidates(snapshotsMap, universeCorePool, watchlistConfig) {
  const { watchlist = [], screening = {} } = watchlistConfig;
  const minPrice = screening.minPrice ?? 5;
  const minAvgVolume = screening.minAvgVolume ?? 500000;
  const topCount = screening.topCandidatesCount ?? 16;

  const watchlistSet = new Set(watchlist.map((s) => s.toUpperCase()));
  const allSymbols = [...new Set([...universeCorePool, ...watchlistSet])];

  const scored = [];
  for (const sym of allSymbols) {
    const snap = snapshotsMap.get(sym);
    if (!snap) continue;
    if (snap.price < minPrice) continue;
    if (snap.avgVolume20 < minAvgVolume && !watchlistSet.has(sym)) continue;
    scored.push(scoreStock(snap, watchlistSet));
  }

  const byOpp = [...scored].sort((a, b) => b.opportunityScore - a.opportunityScore);
  const byRisk = [...scored].sort((a, b) => b.riskScore - a.riskScore);
  const byWatch = scored.filter((s) => s.isWatchlist);

  const selectedMap = new Map();
  const addItems = (list, limit) => {
    let added = 0;
    for (const item of list) {
      if (selectedMap.size >= topCount) break;
      if (!selectedMap.has(item.symbol)) {
        selectedMap.set(item.symbol, item);
        added++;
        if (added >= limit) break;
      }
    }
  };

  addItems(byOpp, 8);
  addItems(byRisk, 6);
  addItems(byWatch, 2);
  addItems(byOpp, topCount);

  return {
    allScored: scored,
    candidates: [...selectedMap.values()]
  };
}
