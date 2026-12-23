/**
 * Daily Pre-Market Radar Runner
 * Usage:
 *   node scripts/run-daily.mjs [--force] [--enforce-window] [--no-notify]
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  getNYTimeParts,
  getBeijingTimeString,
  isNYSETradingDay,
  isInPreMarketWindow
} from '../src/calendar.mjs';
import {
  fetchQuoteSnapshots,
  fetchMacroNews,
  fetchTickerNews
} from '../src/marketData.mjs';
import { screenCandidates } from '../src/screener.mjs';
import { runAdversarialAnalysis } from '../src/analyzer.mjs';
import { updateScorecard } from '../src/scorecard.mjs';
import { sendNotifications } from '../src/notifier.mjs';
import { generateAllTimeframeIndicators } from '../src/indicatorsJob.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

async function readJson(relPath) {
  const content = await fs.readFile(path.join(ROOT, relPath), 'utf-8');
  return JSON.parse(content);
}

async function main() {
  const args = new Set(process.argv.slice(2));
  const force = args.has('--force');
  const enforceWindow = args.has('--enforce-window');
  const noNotify = args.has('--no-notify');

  const now = new Date();
  const ny = getNYTimeParts(now);
  const bjTime = getBeijingTimeString(now);

  console.log(`[Radar] NY Time: ${ny.formatted} (${ny.weekday}) | ${bjTime}`);

  if (!force) {
    if (!isNYSETradingDay(ny.dateStr)) {
      console.log(`[Radar] ${ny.dateStr} 非美股交易日（周末或休市），跳过本次运行。`);
      return;
    }
    if (enforceWindow && !isInPreMarketWindow(now)) {
      console.log(`[Radar] 当前美东时间 ${ny.formatted} 不在 08:05-08:55 盘前窗口内（夏/冬令时双 Cron 去重跳过）。`);
      return;
    }
  } else {
    console.log('[Radar] --force 模式：跳过交易日与时间窗口检查。');
  }

  const universe = await readJson('config/universe.json');
  const watchlistConfig = await readJson('config/watchlist.json');

  const macroSymbols = universe.macro.map((m) => m.symbol);
  const sectorSymbols = universe.sectors.map((s) => s.symbol);
  const goldBtcSymbols = (universe.goldBtcPool || []).map((g) => g.symbol);
  const poolSymbols = [...new Set([...universe.corePool, ...goldBtcSymbols, ...(watchlistConfig.watchlist || [])])];
  const allSymbols = [...new Set([...macroSymbols, ...sectorSymbols, ...poolSymbols])];

  console.log(`[Radar] 正在拉取 ${allSymbols.length} 个标的的实时/盘前行情与技术指标（含 1 年历史用于 EMA52/EMA104/MACD）...`);
  const snapshotsMap = await fetchQuoteSnapshots(allSymbols, '1y');
  console.log(`[Radar] 成功获取 ${snapshotsMap.size} 个标的的数据。`);

  const macroSnapshots = universe.macro
    .map((m) => ({ ...m, ...(snapshotsMap.get(m.symbol) || {}) }))
    .filter((m) => m.price !== undefined);

  const sectorSnapshots = universe.sectors
    .map((s) => ({ ...s, ...(snapshotsMap.get(s.symbol) || {}) }))
    .filter((s) => s.price !== undefined);

  const { allScored, candidates } = screenCandidates(
    snapshotsMap,
    universe.corePool,
    watchlistConfig
  );

  console.log(`[Radar] 初筛池共 ${allScored.length} 只达标，选出 Top ${candidates.length} 只进入多空对抗...`);

  const [macroNews, newsMap] = await Promise.all([
    fetchMacroNews(),
    fetchTickerNews(candidates.map((c) => c.symbol))
  ]);

  const analysis = await runAdversarialAnalysis({
    dateStr: ny.dateStr,
    macroSnapshots,
    sectorSnapshots,
    candidates,
    macroNews,
    newsMap
  });

  const report = {
    date: ny.dateStr,
    generatedAtUtc: now.toISOString(),
    nyTimeFormatted: ny.formatted,
    beijingTimeFormatted: bjTime,
    engine: analysis.engine,
    engineLabel: analysis.engineLabel,
    macro: analysis.macro,
    macroIndicators: macroSnapshots,
    sectors: sectorSnapshots,
    macroNews: macroNews.slice(0, 6),
    opportunities: analysis.opportunities,
    avoidList: analysis.avoidList,
    screenerPool: candidates.map((c) => ({
      symbol: c.symbol,
      isWatchlist: c.isWatchlist,
      price: c.price,
      changePct: c.changePct,
      fiveDayChangePct: c.fiveDayChangePct,
      gapPct: c.gapPct,
      rvol: c.rvol,
      rsi14: c.rsi14,
      atrPct: c.atrPct,
      sma20: c.sma20,
      sma50: c.sma50,
      aboveSma20: c.aboveSma20,
      aboveSma50: c.aboveSma50,
      macdEma52: c.macdEma52 ? {
        signal: c.macdEma52.signal,
        bias: c.macdEma52.bias,
        ema52: c.macdEma52.ema52,
        distToEma52Pct: c.macdEma52.distToEma52Pct,
        dif: c.macdEma52.dif,
        dea: c.macdEma52.dea,
        hist: c.macdEma52.hist
      } : null,
      opportunityScore: c.opportunityScore,
      riskScore: c.riskScore
    }))
  };

  const watchlistSet = new Set((watchlistConfig.watchlist || []).map((s) => s.toUpperCase()));
  const dataDir = path.join(ROOT, 'site', 'data');
  const historyDir = path.join(dataDir, 'history');
  await fs.mkdir(historyDir, { recursive: true });

  const historyPath = path.join(historyDir, `${ny.dateStr}.json`);
  const latestPath = path.join(dataDir, 'latest.json');
  const indexPath = path.join(dataDir, 'index.json');
  const scorecardPath = path.join(dataDir, 'scorecard.json');

  await fs.writeFile(historyPath, JSON.stringify(report, null, 2), 'utf-8');
  await fs.writeFile(latestPath, JSON.stringify(report, null, 2), 'utf-8');

  await generateAllTimeframeIndicators({
    poolSymbols,
    watchlistSet,
    dataDir,
    dateStr: ny.dateStr,
    nyFormatted: ny.formatted
  });

  const historyFiles = (await fs.readdir(historyDir))
    .filter((f) => f.endsWith('.json'))
    .map((f) => f.replace('.json', ''))
    .sort()
    .reverse();

  await fs.writeFile(
    indexPath,
    JSON.stringify({ latestDate: ny.dateStr, dates: historyFiles }, null, 2),
    'utf-8'
  );

  console.log('[Radar] 正在更新 1/3/5 日历史打脸复盘表...');
  await updateScorecard({ historyDir, outputPath: scorecardPath, todayDateStr: ny.dateStr });

  if (!noNotify) {
    const notifyRes = await sendNotifications(report);
    if (notifyRes.length > 0) {
      console.log('[Radar] 推送结果:', JSON.stringify(notifyRes));
    }
  }

  console.log(`[Radar] 完成！报告已保存至 site/data/latest.json (${ny.dateStr})。`);
}

main().catch((err) => {
  console.error('[Radar] 运行失败:', err);
  process.exit(1);
});
