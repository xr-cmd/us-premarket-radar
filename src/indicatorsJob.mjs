/**
 * Shared Multi-Timeframe MACD(12,26,9) + EMA 52 Generator
 * Produces lazy-loadable per-timeframe JSON files:
 *   indicators-15m.json, indicators-30m.json, indicators-1h.json, indicators-4h.json, indicators-1d.json
 * Plus indicators.json (1d copy for backward compatibility).
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import {
  fetchQuoteSnapshots,
  fetchIntradayTimeframeSnapshots
} from './marketData.mjs';

function buildStocksArray(poolSymbols, watchlistSet, snapshotsMap, isDaily = false) {
  return poolSymbols
    .map((sym) => {
      const snap = snapshotsMap.get(sym);
      if (!snap || !snap.macdEma52) return null;
      return {
        symbol: sym,
        isWatchlist: watchlistSet.has(sym),
        price: snap.price,
        changePct: snap.changePct,
        rsi14: snap.rsi14,
        macdEma52: snap.macdEma52,
        series: isDaily ? snap.series60 || [] : snap.series || []
      };
    })
    .filter(Boolean)
    .sort((a, b) => {
      if (a.isWatchlist !== b.isWatchlist) return a.isWatchlist ? -1 : 1;
      return a.symbol.localeCompare(b.symbol);
    });
}

export async function generateAllTimeframeIndicators({
  poolSymbols,
  watchlistSet,
  snapshots1dMap = null,
  dataDir,
  dateStr,
  nyFormatted
}) {
  await fs.mkdir(dataDir, { recursive: true });
  const generatedAtUtc = new Date().toISOString();

  // 1. Daily (1D)
  const dailyMap = snapshots1dMap || (await fetchQuoteSnapshots(poolSymbols, '6mo'));
  const stocks1d = buildStocksArray(poolSymbols, watchlistSet, dailyMap, true);

  // 2. Intraday (15m, 30m, 60m -> 1h & 4h)
  console.log(`[Indicators] 正在拉取 ${poolSymbols.length} 只股票的 15M / 30M / 1H / 4H K线数据...`);
  const [res15m, res30m, res60m] = await Promise.all([
    fetchIntradayTimeframeSnapshots(poolSymbols, '15m', '1mo'),
    fetchIntradayTimeframeSnapshots(poolSymbols, '30m', '1mo'),
    fetchIntradayTimeframeSnapshots(poolSymbols, '60m', '6mo')
  ]);

  const payloads = [
    { tf: '15m', label: '15分钟 (15M)', stocks: buildStocksArray(poolSymbols, watchlistSet, res15m.primary) },
    { tf: '30m', label: '30分钟 (30M)', stocks: buildStocksArray(poolSymbols, watchlistSet, res30m.primary) },
    { tf: '1h', label: '1小时 (1H)', stocks: buildStocksArray(poolSymbols, watchlistSet, res60m.primary) },
    { tf: '4h', label: '4小时 (4H)', stocks: buildStocksArray(poolSymbols, watchlistSet, res60m.fourHour) },
    { tf: '1d', label: '日线 (1D)', stocks: stocks1d }
  ];

  for (const item of payloads) {
    const body = JSON.stringify(
      {
        timeframe: item.tf,
        label: item.label,
        date: dateStr,
        nyTimeFormatted: nyFormatted,
        generatedAtUtc,
        stocks: item.stocks
      },
      null,
      2
    );
    await fs.writeFile(path.join(dataDir, `indicators-${item.tf}.json`), body, 'utf-8');
    if (item.tf === '1d') {
      await fs.writeFile(path.join(dataDir, 'indicators.json'), body, 'utf-8');
    }
    console.log(`[Indicators] 已写入 indicators-${item.tf}.json (${item.stocks.length} 只标的)`);
  }
}
