import {
  TIMEFRAMES,
  TF_LABELS,
  aggregateBars,
  buildIndicatorSnapshot,
  evaluateMTFResonance,
  extractActiveSignals
} from '../../src/indicatorsCore.mjs';

const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type'
};

function jsonResponse(data, status = 200, maxAge = 20) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': `public, max-age=${maxAge}`,
      ...CORS_HEADERS
    }
  });
}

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

function getNYTimeString() {
  return new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false
  }).format(new Date()) + ' ET';
}

async function fetchYahooBars(symbol, interval, range, includeTime = true) {
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(
    symbol
  )}?interval=${interval}&range=${range}&includePrePost=false`;

  const res = await fetch(url, {
    headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' }
  });
  if (!res.ok) {
    throw new Error(`Yahoo HTTP ${res.status}`);
  }
  const json = await res.json();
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
  for (let i = 0; i < timestamps.length; i++) {
    const c = closes[i];
    const h = highs[i];
    const l = lows[i];
    const o = opens[i];
    if (c == null || h == null || l == null || o == null) continue;
    bars.push({
      date: formatNYTimestamp(timestamps[i], includeTime),
      open: o,
      high: h,
      low: l,
      close: c,
      volume: volumes[i] ?? 0
    });
  }
  return bars;
}

const TF_SOURCE = {
  '15m': { interval: '15m', range: '1mo', agg: 1, time: true },
  '30m': { interval: '30m', range: '60d', agg: 1, time: true },
  '90m': { interval: '30m', range: '60d', agg: 3, time: true },
  '1h': { interval: '60m', range: '1y', agg: 1, time: true },
  '2h': { interval: '60m', range: '1y', agg: 2, time: true },
  '3h': { interval: '60m', range: '1y', agg: 3, time: true },
  '4h': { interval: '60m', range: '1y', agg: 4, time: true },
  '6h': { interval: '60m', range: '1y', agg: 6, time: true },
  '8h': { interval: '60m', range: '1y', agg: 8, time: true },
  '1d': { interval: '1d', range: '5y', agg: 1, time: false },
  '2d': { interval: '1d', range: '5y', agg: 2, time: false },
  '3d': { interval: '1d', range: '5y', agg: 3, time: false },
  '4d': { interval: '1d', range: '5y', agg: 4, time: false },
  '5d': { interval: '1d', range: '5y', agg: 5, time: false }
};

const BINANCE_PROXY_MAP = {
  BTCUSDT: 'BTCUSDT',
  'BTC-USD': 'BTCUSDT',
  XAUUSD: 'PAXGUSDT'
};

async function fetchBinanceBars(binanceSym, interval, limit = 500, includeTime = true) {
  const url = `https://data-api.binance.vision/api/v3/klines?symbol=${encodeURIComponent(
    binanceSym
  )}&interval=${interval}&limit=${limit}`;
  const res = await fetch(url, { headers: { Accept: 'application/json' } });
  if (!res.ok) throw new Error(`Binance HTTP ${res.status}`);
  const json = await res.json();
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

async function resolveSourceBars(symbol, interval, yahooRange, binanceLimit, includeTime = true) {
  const binanceSym = BINANCE_PROXY_MAP[symbol];
  if (binanceSym) {
    const bInterval = interval === '60m' ? '1h' : interval;
    try {
      const bars = await fetchBinanceBars(binanceSym, bInterval, binanceLimit, includeTime);
      if (bars.length >= 60) return bars;
    } catch {
      // Fallback below
    }
    const fallbackSym = symbol === 'XAUUSD' ? 'GC=F' : symbol === 'BTCUSDT' ? 'BTC-USD' : symbol;
    return await fetchYahooBars(fallbackSym, interval, yahooRange, includeTime);
  }
  return await fetchYahooBars(symbol, interval, yahooRange, includeTime);
}

async function computeSingleTimeframe(symbol, tf) {
  const cfg = TF_SOURCE[tf] || TF_SOURCE['1d'];
  const limit = cfg.interval === '60m' || cfg.interval === '1d' ? 1000 : 500;
  const raw = await resolveSourceBars(symbol, cfg.interval, cfg.range, limit, cfg.time);
  const bars = cfg.agg > 1 ? aggregateBars(raw, cfg.agg) : raw;
  const snap = buildIndicatorSnapshot(symbol, bars);
  if (!snap) throw new Error(`Insufficient bars for ${symbol} (${tf})`);
  return {
    timeframe: tf,
    label: TF_LABELS[tf] || tf.toUpperCase(),
    nyTimeFormatted: getNYTimeString(),
    updatedAt: new Date().toISOString(),
    stock: snap
  };
}

async function computeFullMTF(symbol, focusTf = '15m') {
  const [b15m, b30m, b60m, b1d] = await Promise.all([
    resolveSourceBars(symbol, '15m', '1mo', 500, true).catch(() => []),
    resolveSourceBars(symbol, '30m', '60d', 500, true).catch(() => []),
    resolveSourceBars(symbol, '60m', '1y', 1000, true).catch(() => []),
    resolveSourceBars(symbol, '1d', '5y', 1000, false).catch(() => [])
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

  const byTf = {};
  const snaps = {};
  for (const tf of TIMEFRAMES) {
    const snap = buildIndicatorSnapshot(symbol, derived[tf]);
    if (snap) {
      snaps[tf] = snap;
      byTf[tf] = {
        signal: snap.macdEma52.signal,
        bias: snap.macdEma52.bias,
        zeroAxisState: snap.macdEma52.zeroAxisState,
        divergence: snap.macdEma52.divergence,
        ema52: snap.macdEma52.ema52,
        ema104: snap.macdEma52.ema104
      };
    }
  }

  const ref = snaps[focusTf] || snaps['1d'] || snaps['15m'] || Object.values(snaps)[0];
  if (!ref) throw new Error(`Unable to fetch market data for ${symbol}`);

  const resonance = evaluateMTFResonance(byTf);
  const activeSignals = extractActiveSignals(symbol, byTf, resonance);

  return {
    symbol,
    updatedAt: new Date().toISOString(),
    nyTimeFormatted: getNYTimeString(),
    price: ref.price,
    changePct: ref.changePct,
    resonance,
    activeSignals,
    byTf,
    focusTimeframe: focusTf,
    focusStock: snaps[focusTf] || ref
  };
}

async function sendAlertMessage(env, text) {
  const jobs = [];
  if (env.TELEGRAM_BOT_TOKEN && env.TELEGRAM_CHAT_ID) {
    jobs.push(
      fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: env.TELEGRAM_CHAT_ID,
          text: text.slice(0, 4000),
          disable_web_page_preview: true
        })
      })
    );
  }
  if (env.DISCORD_WEBHOOK_URL) {
    jobs.push(
      fetch(env.DISCORD_WEBHOOK_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content: text.slice(0, 1950) })
      })
    );
  }
  await Promise.allSettled(jobs);
}

export default {
  async fetch(request) {
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    const url = new URL(request.url);
    const symbol = (url.searchParams.get('symbol') || '').trim().toUpperCase();
    const tf = (url.searchParams.get('tf') || '15m').toLowerCase();

    try {
      if (url.pathname === '/api/health') {
        return jsonResponse({ ok: true, time: new Date().toISOString() }, 200, 5);
      }
      if (url.pathname === '/api/live') {
        if (!symbol) return jsonResponse({ error: 'Missing symbol' }, 400, 0);
        const data = await computeSingleTimeframe(symbol, tf);
        return jsonResponse(data, 200, 20);
      }
      if (url.pathname === '/api/mtf') {
        if (!symbol) return jsonResponse({ error: 'Missing symbol' }, 400, 0);
        const data = await computeFullMTF(symbol, tf);
        return jsonResponse(data, 200, 20);
      }
      return jsonResponse({ error: 'Not Found' }, 404, 0);
    } catch (err) {
      console.error('Worker API error:', err);
      return jsonResponse({ error: err.message || 'Internal error' }, 502, 0);
    }
  },

  async scheduled(_event, env, ctx) {
    const runScan = async () => {
      if (!env.TELEGRAM_BOT_TOKEN && !env.DISCORD_WEBHOOK_URL) return;
      const targets = ['XAUUSD', 'BTCUSDT'];
      const lines = [];

      for (const sym of targets) {
        try {
          const mtf = await computeFullMTF(sym, '15m');
          const strong = mtf.activeSignals.filter((a) =>
            ['反弹生效', '反抽受阻生效', '底背离穿刺确认', '顶背离跌破确认'].includes(a.type)
          );
          if (strong.length > 0) {
            lines.push(
              `🔔 ${sym} ($${mtf.price} | ${mtf.changePct >= 0 ? '+' : ''}${mtf.changePct}%)\n` +
                strong.slice(0, 3).map((s) => `• [${s.tfLabel}] ${s.type}: ${s.detail}`).join('\n')
            );
          }
        } catch (err) {
          console.error(`Scheduled scan failed for ${sym}:`, err);
        }
      }

      if (lines.length > 0) {
        const msg = `📡 黄金 & 比特币实时信号提醒 (${getNYTimeString()})\n\n${lines.join('\n\n')}`;
        await sendAlertMessage(env, msg);
      }
    };

    ctx.waitUntil(runScan());
  }
};
