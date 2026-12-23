/**
 * 14-Timeframe MACD Golden Momentum Theory Generator
 * Timeframes: 15m, 30m, 1h, 90m, 2h, 3h, 4h, 6h, 8h, 1d, 2d, 3d, 4d, 5d
 * Implements nested HTF 0-axis -> LTF (次级别/次次级别/次次次级别) top/bottom confirmation.
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import {
  TIMEFRAMES,
  fetchAll14Timeframes
} from './marketData.mjs';

const TF_LABELS = {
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

/**
 * Evaluate nested HTF Zero-Axis -> LTF (次/次次/次次次级别) Top/Bottom confirmation.
 * @param {Record<string, any>} byTf - Map of tf -> macdEma52 summary object
 */
export function evaluateMTFResonance(byTf) {
  let bullishCount = 0;
  let bearishCount = 0;
  for (const tf of TIMEFRAMES) {
    const m = byTf[tf];
    if (!m) continue;
    if (m.bias === 'Bullish') bullishCount++;
    if (m.bias === 'Bearish') bearishCount++;
  }

  // Find highest active HTF (4h..5d) at 0-axis bounce/pullback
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

    // 零轴反抽位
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

  // Fallback: general HTF trend alignment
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

function buildStocksArray(poolSymbols, watchlistSet, snapMap) {
  return poolSymbols
    .map((sym) => {
      const snap = snapMap.get(sym);
      if (!snap || !snap.macdEma52) return null;
      return {
        symbol: sym,
        isWatchlist: watchlistSet.has(sym),
        price: snap.price,
        changePct: snap.changePct,
        rsi14: snap.rsi14,
        macdEma52: snap.macdEma52,
        series: snap.series || []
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
  dataDir,
  dateStr,
  nyFormatted
}) {
  await fs.mkdir(dataDir, { recursive: true });
  const generatedAtUtc = new Date().toISOString();

  console.log(`[Indicators] 正在拉取 ${poolSymbols.length} 只股票的 14 周期 (15M..5D) K线与 EMA52/EMA104 指标...`);
  const tfMaps = await fetchAll14Timeframes(poolSymbols);

  for (const tf of TIMEFRAMES) {
    const stocks = buildStocksArray(poolSymbols, watchlistSet, tfMaps[tf]);
    const body = JSON.stringify(
      {
        timeframe: tf,
        label: TF_LABELS[tf] || tf.toUpperCase(),
        date: dateStr,
        nyTimeFormatted: nyFormatted,
        generatedAtUtc,
        stocks
      },
      null,
      2
    );
    await fs.writeFile(path.join(dataDir, `indicators-${tf}.json`), body, 'utf-8');
    if (tf === '1d') {
      await fs.writeFile(path.join(dataDir, 'indicators.json'), body, 'utf-8');
    }
  }

  // Build compact 14-timeframe MTF resonance index
  const mtfStocks = poolSymbols
    .map((sym) => {
      const d1 = tfMaps['1d'].get(sym) || tfMaps['1h'].get(sym);
      if (!d1) return null;
      const byTf = {};
      for (const tf of TIMEFRAMES) {
        const s = tfMaps[tf].get(sym);
        if (s?.macdEma52) {
          byTf[tf] = {
            signal: s.macdEma52.signal,
            bias: s.macdEma52.bias,
            zeroAxisState: s.macdEma52.zeroAxisState,
            divergence: s.macdEma52.divergence
          };
        }
      }
      const resonance = evaluateMTFResonance(byTf);
      return {
        symbol: sym,
        isWatchlist: watchlistSet.has(sym),
        price: d1.price,
        changePct: d1.changePct,
        resonance,
        byTf
      };
    })
    .filter(Boolean)
    .sort((a, b) => {
      if (a.isWatchlist !== b.isWatchlist) return a.isWatchlist ? -1 : 1;
      return a.symbol.localeCompare(b.symbol);
    });

  await fs.writeFile(
    path.join(dataDir, 'indicators-mtf.json'),
    JSON.stringify(
      {
        date: dateStr,
        nyTimeFormatted: nyFormatted,
        generatedAtUtc,
        timeframes: TIMEFRAMES,
        stocks: mtfStocks
      },
      null,
      2
    ),
    'utf-8'
  );

  console.log(`[Indicators] 已写入全 14 周期 indicators-{15m..5d}.json 与 indicators-mtf.json (${mtfStocks.length} 只标的)`);
}
