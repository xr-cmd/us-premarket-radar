/**
 * Standalone Intraday Multi-Timeframe Indicators Runner (Zero LLM Calls)
 * Usage:
 *   node scripts/run-indicators.mjs [--force] [--enforce-window]
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  getNYTimeParts,
  getBeijingTimeString,
  isNYSETradingDay,
  isInIntradayWindow
} from '../src/calendar.mjs';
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

  const now = new Date();
  const ny = getNYTimeParts(now);
  const bjTime = getBeijingTimeString(now);

  console.log(`[Indicators] NY Time: ${ny.formatted} (${ny.weekday}) | ${bjTime}`);

  if (!force) {
    if (!isNYSETradingDay(ny.dateStr)) {
      console.log(`[Indicators] ${ny.dateStr} 非美股交易日，跳过本次盘中刷新。`);
      return;
    }
    if (enforceWindow && !isInIntradayWindow(now)) {
      console.log(`[Indicators] 当前美东时间 ${ny.formatted} 不在 09:30-16:15 交易时段内，跳过。`);
      return;
    }
  } else {
    console.log('[Indicators] --force 模式：强制刷新全周期指标。');
  }

  const universe = await readJson('config/universe.json');
  const watchlistConfig = await readJson('config/watchlist.json');
  const watchlistSet = new Set((watchlistConfig.watchlist || []).map((s) => s.toUpperCase()));
  const goldBtcSymbols = (universe.goldBtcPool || []).map((g) => g.symbol);
  const poolSymbols = [...new Set([...universe.corePool, ...goldBtcSymbols, ...watchlistSet])];

  const dataDir = path.join(ROOT, 'site', 'data');
  await generateAllTimeframeIndicators({
    poolSymbols,
    watchlistSet,
    snapshots1dMap: null,
    dataDir,
    dateStr: ny.dateStr,
    nyFormatted: ny.formatted
  });

  console.log('[Indicators] 5 周期 (15M/30M/1H/4H/1D) 指标刷新完成！');
}

main().catch((err) => {
  console.error('[Indicators] 运行失败:', err);
  process.exit(1);
});
