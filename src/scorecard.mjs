/**
 * Automated 1 / 3 / 5-Day Historical Scorecard & Post-Mortem Evaluator
 * Evaluates past pre-market calls against real daily closes.
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { fetchDailyHistoryMap } from './marketData.mjs';

function round(val, digits = 2) {
  return Math.round(val * 10 ** digits) / 10 ** digits;
}

function calcHorizonReturn(series, reportDate, entryPrice, tradingDaysOffset) {
  if (!series || series.length === 0 || !entryPrice) return null;
  // Find the index of the report date or the first trading day >= reportDate
  let baseIdx = series.findIndex((bar) => bar.date >= reportDate);
  if (baseIdx === -1) return null;

  // T+1 means the close of the reportDate itself (if market already closed) or next bar
  // Standardize: base bar is reportDate (or next available); T+1 = baseIdx, T+3 = baseIdx+2, T+5 = baseIdx+4
  const targetIdx = baseIdx + (tradingDaysOffset - 1);
  if (targetIdx >= series.length) return null;

  const targetClose = series[targetIdx].close;
  return round(((targetClose - entryPrice) / entryPrice) * 100, 2);
}

export async function updateScorecard({ historyDir, outputPath, todayDateStr }) {
  let files = [];
  try {
    files = (await fs.readdir(historyDir))
      .filter((f) => f.endsWith('.json'))
      .sort()
      .reverse()
      .slice(0, 30);
  } catch {
    files = [];
  }

  const pastReports = [];
  const symbolsNeeded = new Set();

  for (const file of files) {
    const reportDate = file.replace('.json', '');
    if (reportDate >= todayDateStr) continue; // Only evaluate past dates
    try {
      const raw = await fs.readFile(path.join(historyDir, file), 'utf-8');
      const report = JSON.parse(raw);
      pastReports.push(report);
      for (const opp of report.opportunities || []) symbolsNeeded.add(opp.symbol);
      for (const av of report.avoidList || []) symbolsNeeded.add(av.symbol);
    } catch {
      // Ignore malformed file
    }
  }

  const historyMap =
    symbolsNeeded.size > 0
      ? await fetchDailyHistoryMap([...symbolsNeeded], '3mo')
      : new Map();

  const records = [];
  let oppTotal = 0;
  let oppWins = 0;
  let avoidTotal = 0;
  let avoidHits = 0;
  let bearSaves = 0;

  for (const report of pastReports) {
    const rDate = report.date;

    for (const opp of report.opportunities || []) {
      const series = historyMap.get(opp.symbol);
      const t1 = calcHorizonReturn(series, rDate, opp.price, 1);
      const t3 = calcHorizonReturn(series, rDate, opp.price, 3);
      const t5 = calcHorizonReturn(series, rDate, opp.price, 5);
      const latestRet = t5 ?? t3 ?? t1;

      let outcome = '待验证';
      if (latestRet !== null) {
        oppTotal++;
        if (opp.judge?.downgraded && latestRet < 0) {
          outcome = '反方成功避雷';
          bearSaves++;
          oppWins++;
        } else if (latestRet > 0) {
          outcome = '命中上涨';
          oppWins++;
        } else if (latestRet <= -2) {
          outcome = '打脸回撤';
        } else {
          outcome = '小幅走弱';
        }
      }

      records.push({
        date: rDate,
        symbol: opp.symbol,
        callType: '机会关注',
        verdict: opp.judge?.verdict || '谨慎关注',
        downgraded: Boolean(opp.judge?.downgraded),
        entryPrice: opp.price,
        t1ReturnPct: t1,
        t3ReturnPct: t3,
        t5ReturnPct: t5,
        outcome
      });
    }

    for (const av of report.avoidList || []) {
      const series = historyMap.get(av.symbol);
      const t1 = calcHorizonReturn(series, rDate, av.price, 1);
      const t3 = calcHorizonReturn(series, rDate, av.price, 3);
      const t5 = calcHorizonReturn(series, rDate, av.price, 5);
      const latestRet = t5 ?? t3 ?? t1;

      let outcome = '待验证';
      if (latestRet !== null) {
        avoidTotal++;
        if (latestRet <= 0) {
          outcome = '成功避坑';
          avoidHits++;
        } else if (latestRet >= 3) {
          outcome = '踏空反弹';
        } else {
          outcome = '小幅震荡';
        }
      }

      records.push({
        date: rDate,
        symbol: av.symbol,
        callType: '风险避坑',
        verdict: `危险度 ${av.dangerLevel}/10`,
        downgraded: false,
        entryPrice: av.price,
        t1ReturnPct: t1,
        t3ReturnPct: t3,
        t5ReturnPct: t5,
        outcome
      });
    }
  }

  const scorecard = {
    updatedAt: new Date().toISOString(),
    summary: {
      evaluatedOpportunities: oppTotal,
      opportunityWinRate: oppTotal > 0 ? round((oppWins / oppTotal) * 100, 1) : null,
      evaluatedAvoids: avoidTotal,
      avoidHitRate: avoidTotal > 0 ? round((avoidHits / avoidTotal) * 100, 1) : null,
      bearSaves,
      totalRecords: records.length
    },
    records: records.slice(0, 80)
  };

  await fs.writeFile(outputPath, JSON.stringify(scorecard, null, 2), 'utf-8');
  return scorecard;
}
