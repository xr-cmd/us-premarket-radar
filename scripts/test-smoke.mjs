/**
 * Smoke tests for Calendar, Screener, Risk Judge, and latest.json schema.
 */

import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { isNYSETradingDay, isInPreMarketWindow, isInIntradayWindow } from '../src/calendar.mjs';
import { scoreStock } from '../src/screener.mjs';
import { applyRiskJudge } from '../src/analyzer.mjs';
import { calcEMASeries, calcMACDSeries, classifyMacdEma52Trend, aggregateBars } from '../src/marketData.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

async function runTests() {
  // 1. Calendar checks
  assert.equal(isNYSETradingDay('2026-12-25'), false, 'Christmas 2026 should be closed');
  assert.equal(isNYSETradingDay('2026-12-26'), false, 'Saturday should be closed');
  assert.equal(isNYSETradingDay('2026-12-22'), true, 'Tuesday non-holiday should be open');

  // 2026-12-22 13:30 UTC = 08:30 EST (within 08:05-08:55 ET)
  assert.equal(
    isInPreMarketWindow(new Date('2026-12-22T13:30:00Z')),
    true,
    '08:30 EST should be inside pre-market window'
  );
  // 2026-07-15 12:30 UTC = 08:30 EDT (within 08:05-08:55 ET)
  assert.equal(
    isInPreMarketWindow(new Date('2026-07-15T12:30:00Z')),
    true,
    '08:30 EDT should be inside pre-market window'
  );
  // 2026-07-15 13:30 UTC = 09:30 EDT (outside pre-market window, inside intraday window)
  assert.equal(
    isInPreMarketWindow(new Date('2026-07-15T13:30:00Z')),
    false,
    '09:30 EDT should be outside pre-market window'
  );
  assert.equal(
    isInIntradayWindow(new Date('2026-07-15T14:00:00Z')),
    true,
    '10:00 EDT should be inside intraday window'
  );
  assert.equal(
    isInIntradayWindow(new Date('2026-07-15T12:30:00Z')),
    false,
    '08:30 EDT should be outside intraday window'
  );

  // 2. Screener checks
  const healthy = scoreStock({
    symbol: 'TEST',
    price: 120,
    sma20: 115,
    sma50: 108,
    rsi14: 58,
    rvol: 1.6,
    changePct: 1.5,
    fiveDayChangePct: 4.5,
    gapPct: 0.8,
    atrPct: 2.5,
    distFromHigh52wPct: -2
  });
  assert.ok(healthy.opportunityScore >= 70, 'Healthy trend stock should score high opportunity');

  // 3. Judge auto-downgrade check
  const judged = applyRiskJudge(
    {
      macroSummary: { regime: 'Neutral', headline: 'Test', bullThesis: 'Bull', keyDrivers: [] },
      opportunities: [{ symbol: 'HIGH_RISK', thesis: 'Test', bullScore: 8 }],
      avoidList: [{ symbol: 'AVOID_ME', avoidReason: 'Overheated', dangerLevel: 9 }]
    },
    {
      macroRebuttal: { bearCounterThesis: 'Bear', tailRisks: [], macroRiskScore: 6 },
      opportunityRebuttals: [
        {
          symbol: 'HIGH_RISK',
          counterArgument: 'Extreme bull trap',
          invalidationCondition: 'Break below $95',
          rebuttalSeverity: 8
        }
      ],
      avoidChallenges: []
    },
    new Map([
      ['HIGH_RISK', { symbol: 'HIGH_RISK', price: 100 }],
      ['AVOID_ME', { symbol: 'AVOID_ME', price: 50 }]
    ])
  );
  assert.equal(judged.opportunities[0].judge.downgraded, true, 'Severity >= 8 must downgrade');
  assert.equal(judged.opportunities[0].judge.verdict, '降级观望');

  // 4. MACD(12,26,9) + EMA 52 unit checks
  const uptrend = Array.from({ length: 80 }, (_, i) => 100 + i * 0.8);
  const ema52Up = calcEMASeries(uptrend, 52);
  const macdUp = calcMACDSeries(uptrend, 12, 26, 9);
  assert.ok(ema52Up[79] > 130 && ema52Up[79] < uptrend[79], 'EMA52 should trail uptrend');
  assert.ok(macdUp.dif[79] > 0 && macdUp.hist[79] >= 0, 'MACD should be positive in steady uptrend');
  const upBars = uptrend.map((c, i) => ({ date: `2026-01-${String((i % 28) + 1).padStart(2, '0')}`, close: c }));
  const upTrendClass = classifyMacdEma52Trend(upBars, ema52Up, macdUp);
  assert.equal(upTrendClass.bias, 'Bullish', 'Steady uptrend should classify as Bullish');

  const downtrend = Array.from({ length: 80 }, (_, i) => 180 - i * 0.4 - (i > 65 ? (i - 65) * 1.8 : 0));
  const ema52Down = calcEMASeries(downtrend, 52);
  const macdDown = calcMACDSeries(downtrend, 12, 26, 9);
  const downBars = downtrend.map((c, i) => ({ date: `2026-01-${String((i % 28) + 1).padStart(2, '0')}`, close: c }));
  const downTrendClass = classifyMacdEma52Trend(downBars, ema52Down, macdDown);
  assert.equal(downTrendClass.bias, 'Bearish', 'Steady downtrend should classify as Bearish');

  // 4b. aggregateBars (4 x 60m -> 4h) check
  const sampleBars = Array.from({ length: 8 }, (_, i) => ({
    date: `12-22 0${i}:00`,
    open: 10 + i,
    high: 15 + i,
    low: 9 + i,
    close: 12 + i,
    volume: 100
  }));
  const agg = aggregateBars(sampleBars, 4);
  assert.equal(agg.length, 2, '8 hourly bars should aggregate to 2 4h bars');
  assert.equal(agg[0].open, 10);
  assert.equal(agg[0].high, 18);
  assert.equal(agg[0].low, 9);
  assert.equal(agg[0].close, 15);
  assert.equal(agg[0].volume, 400);

  // 5. Verify latest.json and indicators.json if already generated
  const latestPath = path.join(ROOT, 'site', 'data', 'latest.json');
  try {
    const raw = await fs.readFile(latestPath, 'utf-8');
    const latest = JSON.parse(raw);
    assert.ok(latest.date, 'latest.json must have date');
    assert.ok(Array.isArray(latest.opportunities), 'latest.json must have opportunities');
    assert.ok(Array.isArray(latest.avoidList), 'latest.json must have avoidList');
    assert.ok(latest.macro?.bearCounterThesis, 'latest.json must have macro bearCounterThesis');
  } catch (err) {
    if (err.code !== 'ENOENT') throw err;
  }

  for (const tf of ['15m', '30m', '1h', '4h', '1d']) {
    const tfPath = path.join(ROOT, 'site', 'data', `indicators-${tf}.json`);
    try {
      const rawTf = await fs.readFile(tfPath, 'utf-8');
      const parsedTf = JSON.parse(rawTf);
      assert.equal(parsedTf.timeframe, tf, `indicators-${tf}.json timeframe mismatch`);
      assert.ok(Array.isArray(parsedTf.stocks) && parsedTf.stocks.length >= 50, `indicators-${tf}.json must have >= 50 stocks`);
      assert.ok(Array.isArray(parsedTf.stocks[0].series) && parsedTf.stocks[0].series.length >= 40, `indicators-${tf}.json must include series`);
    } catch (err) {
      if (err.code !== 'ENOENT') throw err;
    }
  }

  console.log('All smoke tests passed!');
}

runTests().catch((err) => {
  console.error('Smoke test failed:', err);
  process.exit(1);
});
