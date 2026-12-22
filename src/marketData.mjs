/**
 * Free US Market Data & News Fetcher
 * Uses Yahoo Finance v8 Chart API + Yahoo/CNBC/MarketWatch RSS + optional Finnhub.
 */

const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function round(val, digits = 2) {
  if (val === null || val === undefined || Number.isNaN(val)) return null;
  const factor = 10 ** digits;
  return Math.round(val * factor) / factor;
}

/**
 * Fetch JSON with timeout and single retry on transient 429/5xx errors.
 */
async function fetchJsonWithRetry(url, headers = {}, retries = 1) {
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const res = await fetch(url, {
        headers: {
          'User-Agent': USER_AGENT,
          Accept: 'application/json, text/plain, */*',
          ...headers
        },
        signal: AbortSignal.timeout(15000)
      });

      if (res.status === 429 || res.status >= 500) {
        if (attempt < retries) {
          await sleep(600 * (attempt + 1));
          continue;
        }
      }
      if (!res.ok) {
        throw new Error(`HTTP ${res.status} for ${url}`);
      }
      return await res.json();
    } catch (err) {
      if (attempt < retries) {
        await sleep(500 * (attempt + 1));
        continue;
      }
      throw err;
    }
  }
}

/**
 * Fetch text (RSS/XML) with timeout.
 */
async function fetchText(url) {
  const res = await fetch(url, {
    headers: { 'User-Agent': USER_AGENT, Accept: 'application/xml, text/xml, */*' },
    signal: AbortSignal.timeout(12000)
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return await res.text();
}

function calcSMA(values, period) {
  if (values.length < period) return null;
  const slice = values.slice(-period);
  return slice.reduce((acc, v) => acc + v, 0) / period;
}

function calcRSI(closes, period = 14) {
  if (closes.length <= period) return null;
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

function calcATRPercent(bars, period = 14) {
  if (bars.length <= period) return null;
  let trSum = 0;
  const start = bars.length - period;
  for (let i = start; i < bars.length; i++) {
    const cur = bars[i];
    const prev = bars[i - 1];
    const tr = Math.max(
      cur.high - cur.low,
      Math.abs(cur.high - prev.close),
      Math.abs(cur.low - prev.close)
    );
    trSum += tr;
  }
  const atr = trSum / period;
  const latestClose = bars[bars.length - 1].close;
  return latestClose > 0 ? (atr / latestClose) * 100 : null;
}

/**
 * Parse Yahoo Finance v8 Chart payload into a clean technical snapshot.
 */
function parseChartSnapshot(symbol, payload) {
  const result = payload?.chart?.result?.[0];
  if (!result) return null;

  const meta = result.meta || {};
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
    const v = volumes[i];
    if (c == null || h == null || l == null || o == null) continue;
    const dateStr = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/New_York',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    }).format(new Date(timestamps[i] * 1000));

    bars.push({
      date: dateStr,
      open: o,
      high: h,
      low: l,
      close: c,
      volume: v ?? 0
    });
  }

  if (bars.length < 5) return null;

  const latestBar = bars[bars.length - 1];
  const prevBar = bars[bars.length - 2];

  const regularPrice = meta.regularMarketPrice ?? latestBar.close;
  const prevClose = meta.chartPreviousClose ?? meta.previousClose ?? prevBar.close;
  const preMarketPrice = meta.preMarketPrice ?? null;
  const effectivePrice = preMarketPrice ?? regularPrice;

  const referenceClose = preMarketPrice ? regularPrice : prevClose;
  const changePct =
    referenceClose > 0 ? ((effectivePrice - referenceClose) / referenceClose) * 100 : 0;

  const regularChangePct =
    prevBar.close > 0 ? ((latestBar.close - prevBar.close) / prevBar.close) * 100 : 0;

  const closeSeries = bars.map((b) => b.close);
  const volSeries = bars.map((b) => b.volume).filter((v) => v > 0);
  const avgVol20 = volSeries.length >= 20
    ? volSeries.slice(-20).reduce((a, b) => a + b, 0) / 20
    : volSeries.reduce((a, b) => a + b, 0) / Math.max(volSeries.length, 1);

  const latestVolume = latestBar.volume || meta.regularMarketVolume || 0;
  const rvol = avgVol20 > 0 ? latestVolume / avgVol20 : 1;

  const sma20 = calcSMA(closeSeries, 20);
  const sma50 = calcSMA(closeSeries, 50);
  const rsi14 = calcRSI(closeSeries, 14);
  const atrPct = calcATRPercent(bars, 14);

  const fiveDayIdx = Math.max(0, bars.length - 6);
  const fiveDayChangePct =
    bars[fiveDayIdx].close > 0
      ? ((latestBar.close - bars[fiveDayIdx].close) / bars[fiveDayIdx].close) * 100
      : 0;

  const gapPct =
    prevBar.close > 0 ? ((latestBar.open - prevBar.close) / prevBar.close) * 100 : 0;

  const high52w = meta.fiftyTwoWeekHigh ?? Math.max(...bars.map((b) => b.high));
  const low52w = meta.fiftyTwoWeekLow ?? Math.min(...bars.map((b) => b.low));
  const distFromHigh52wPct = high52w > 0 ? ((effectivePrice - high52w) / high52w) * 100 : null;

  return {
    symbol,
    price: round(effectivePrice, 2),
    regularPrice: round(regularPrice, 2),
    preMarketPrice: preMarketPrice ? round(preMarketPrice, 2) : null,
    prevClose: round(prevBar.close, 2),
    changePct: round(changePct, 2),
    regularChangePct: round(regularChangePct, 2),
    fiveDayChangePct: round(fiveDayChangePct, 2),
    gapPct: round(gapPct, 2),
    volume: Math.round(latestVolume),
    avgVolume20: Math.round(avgVol20),
    rvol: round(rvol, 2),
    sma20: round(sma20, 2),
    sma50: round(sma50, 2),
    aboveSma20: sma20 ? effectivePrice > sma20 : null,
    aboveSma50: sma50 ? effectivePrice > sma50 : null,
    rsi14: round(rsi14, 1),
    atrPct: round(atrPct, 2),
    high52w: round(high52w, 2),
    low52w: round(low52w, 2),
    distFromHigh52wPct: round(distFromHigh52wPct, 2),
    latestBarDate: latestBar.date
  };
}

/**
 * Fetch Yahoo Finance chart snapshots in polite batches.
 * @param {string[]} symbols
 * @param {string} [range='3mo']
 */
export async function fetchQuoteSnapshots(symbols, range = '3mo') {
  const unique = [...new Set(symbols)];
  const results = new Map();
  const batchSize = 5;
  let networkSuccesses = 0;

  for (let i = 0; i < unique.length; i += batchSize) {
    const batch = unique.slice(i, i + batchSize);
    const settled = await Promise.allSettled(
      batch.map(async (sym) => {
        const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(
          sym
        )}?interval=1d&range=${range}&includePrePost=true`;
        const json = await fetchJsonWithRetry(url);
        const snap = parseChartSnapshot(sym, json);
        if (snap) {
          results.set(sym, snap);
          networkSuccesses++;
        }
      })
    );

    for (const item of settled) {
      if (item.status === 'rejected') {
        // Individual symbol failure is non-fatal
      }
    }

    if (i + batchSize < unique.length) {
      await sleep(150);
    }
  }

  if (unique.length > 0 && networkSuccesses === 0) {
    throw new Error('无法连接行情数据源（Yahoo Finance 所有请求均失败）。请检查网络或代理设置。');
  }

  return results;
}

/**
 * Fetch daily close price history map for scorecard T+1/T+3/T+5 evaluation.
 * Returns Map<symbol, Array<{date: string, close: number}>>
 * @param {string[]} symbols
 */
export async function fetchDailyHistoryMap(symbols, range = '3mo') {
  const unique = [...new Set(symbols)];
  const historyMap = new Map();
  const batchSize = 5;

  for (let i = 0; i < unique.length; i += batchSize) {
    const batch = unique.slice(i, i + batchSize);
    await Promise.allSettled(
      batch.map(async (sym) => {
        const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(
          sym
        )}?interval=1d&range=${range}`;
        const json = await fetchJsonWithRetry(url);
        const result = json?.chart?.result?.[0];
        if (!result) return;
        const timestamps = result.timestamp || [];
        const closes = result.indicators?.quote?.[0]?.close || [];
        const series = [];
        for (let k = 0; k < timestamps.length; k++) {
          if (closes[k] == null) continue;
          const dateStr = new Intl.DateTimeFormat('en-CA', {
            timeZone: 'America/New_York',
            year: 'numeric',
            month: '2-digit',
            day: '2-digit'
          }).format(new Date(timestamps[k] * 1000));
          series.push({ date: dateStr, close: round(closes[k], 2) });
        }
        if (series.length > 0) {
          historyMap.set(sym, series);
        }
      })
    );
    if (i + batchSize < unique.length) await sleep(150);
  }

  return historyMap;
}

function decodeXmlEntities(str = '') {
  return str
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .trim();
}

function parseRssItems(xml, limit = 8) {
  const items = [];
  const itemRegex = /<item>([\s\S]*?)<\/item>/gi;
  let match;
  while ((match = itemRegex.exec(xml)) !== null && items.length < limit) {
    const block = match[1];
    const titleMatch = block.match(/<title>([\s\S]*?)<\/title>/i);
    const pubMatch = block.match(/<pubDate>([\s\S]*?)<\/pubDate>/i);
    const linkMatch = block.match(/<link>([\s\S]*?)<\/link>/i);
    if (titleMatch) {
      items.push({
        title: decodeXmlEntities(titleMatch[1]),
        pubDate: pubMatch ? decodeXmlEntities(pubMatch[1]) : '',
        link: linkMatch ? decodeXmlEntities(linkMatch[1]) : ''
      });
    }
  }
  return items;
}

/**
 * Fetch macro financial headlines from CNBC & MarketWatch RSS.
 */
export async function fetchMacroNews() {
  const feeds = [
    { source: 'CNBC Markets', url: 'https://search.cnbc.com/rs/search/combinedcms/view.xml?partnerId=wrss01&id=20910258' },
    { source: 'Yahoo Finance', url: 'https://feeds.finance.yahoo.com/rss/2.0/headline?s=SPY,QQQ&region=US&lang=en-US' }
  ];

  const allHeadlines = [];
  for (const feed of feeds) {
    try {
      const xml = await fetchText(feed.url);
      const items = parseRssItems(xml, 6);
      for (const item of items) {
        allHeadlines.push({ source: feed.source, title: item.title, pubDate: item.pubDate });
      }
    } catch {
      // Non-fatal
    }
  }
  return allHeadlines.slice(0, 10);
}

/**
 * Fetch per-ticker headlines from Yahoo Finance RSS + optional Finnhub API.
 * @param {string[]} tickers
 */
export async function fetchTickerNews(tickers) {
  const newsMap = new Map();
  const finnhubKey = process.env.FINNHUB_API_KEY;

  await Promise.allSettled(
    tickers.map(async (sym) => {
      const headlines = [];
      try {
        const rssUrl = `https://feeds.finance.yahoo.com/rss/2.0/headline?s=${encodeURIComponent(
          sym
        )}&region=US&lang=en-US`;
        const xml = await fetchText(rssUrl);
        for (const item of parseRssItems(xml, 4)) {
          headlines.push(item.title);
        }
      } catch {
        // Ignore individual RSS errors
      }

      if (finnhubKey && headlines.length < 3) {
        try {
          const to = new Date().toISOString().slice(0, 10);
          const from = new Date(Date.now() - 4 * 86400000).toISOString().slice(0, 10);
          const fhUrl = `https://finnhub.io/api/v1/company-news?symbol=${encodeURIComponent(
            sym
          )}&from=${from}&to=${to}&token=${encodeURIComponent(finnhubKey)}`;
          const data = await fetchJsonWithRetry(fhUrl, {}, 0);
          if (Array.isArray(data)) {
            for (const row of data.slice(0, 3)) {
              if (row.headline) headlines.push(row.headline);
            }
          }
        } catch {
          // Ignore Finnhub fallback error
        }
      }

      newsMap.set(sym, [...new Set(headlines)].slice(0, 4));
    })
  );

  return newsMap;
}
