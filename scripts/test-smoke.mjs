/**
 * Smoke tests for Calendar, Screener, Risk Judge, and latest.json schema.
 */

import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { isNYSETradingDay, isInPreMarketWindow } from '../src/calendar.mjs';
import { scoreStock } from '../src/screener.mjs';
import { applyRiskJudge } from '../src/analyzer.mjs';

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
  // 2026-07-15 13:30 UTC = 09:30 EDT (outside window)
  assert.equal(
    isInPreMarketWindow(new Date('2026-07-15T13:30:00Z')),
    false,
    '09:30 EDT should be outside pre-market window'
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

  // 4. Verify latest.json if already generated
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

  console.log('All smoke tests passed!');
}

runTests().catch((err) => {
  console.error('Smoke test failed:', err);
  process.exit(1);
});
