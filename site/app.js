const $ = (sel) => document.querySelector(sel);

function fmtPct(val) {
  if (val === null || val === undefined) return '--';
  const sign = val > 0 ? '+' : '';
  return `${sign}${Number(val).toFixed(2)}%`;
}

function pctClass(val) {
  if (val === null || val === undefined) return '';
  return val >= 0 ? 'pos' : 'neg';
}

function escapeHtml(str = '') {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function signalBadgeHtml(macdEma52) {
  if (!macdEma52) return '<span class="sig-badge sig-Neutral">--</span>';
  const bias = macdEma52.bias || 'Neutral';
  return `<span class="sig-badge sig-${escapeHtml(bias)}">${escapeHtml(macdEma52.signal)}</span>`;
}

async function fetchJson(url) {
  const res = await fetch(url, { cache: 'no-store' });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return await res.json();
}

function renderMacro(report) {
  $('#timestamp-line').textContent = `美东时间: ${report.nyTimeFormatted || report.date} | ${report.beijingTimeFormatted || ''}`;
  $('#engine-pill').textContent = report.engineLabel || report.engine || '未知引擎';

  const regime = report.macro?.regime || 'Neutral';
  const badge = $('#regime-badge');
  badge.textContent = regime;
  badge.className = `regime-badge ${regime}`;

  const kpis = (report.macroIndicators || []).slice(0, 8);
  $('#macro-kpis').innerHTML = kpis
    .map(
      (k) => `
      <div class="kpi-card">
        <div class="kpi-top">
          <span class="kpi-sym">${escapeHtml(k.symbol)}</span>
          <span>${escapeHtml(k.name || '')}</span>
        </div>
        <div class="kpi-price">${k.symbol === '^TNX' ? `${k.price}%` : `$${k.price}`}</div>
        <div class="kpi-chg ${pctClass(k.changePct)}">${fmtPct(k.changePct)} <span style="color:var(--muted);font-weight:400">(5D ${fmtPct(k.fiveDayChangePct)})</span></div>
      </div>`
    )
    .join('');

  $('#sector-strip').innerHTML = (report.sectors || [])
    .map((s) => {
      const cls = s.changePct >= 0 ? 'up' : 'down';
      return `
        <div class="sector-chip ${cls}">
          <strong>${escapeHtml(s.name)} <span style="opacity:.7">${escapeHtml(s.symbol)}</span></strong>
          <span class="${pctClass(s.changePct)}" style="font-family:var(--mono);font-weight:700">${fmtPct(s.changePct)}</span>
        </div>`;
    })
    .join('');

  $('#macro-headline').textContent = report.macro?.headline || '';
  $('#macro-bull-thesis').textContent = report.macro?.bullThesis || '';
  $('#macro-drivers').innerHTML = (report.macro?.keyDrivers || [])
    .map((d) => `<li>${escapeHtml(d)}</li>`)
    .join('');

  $('#macro-risk-score').textContent = `宏观风险 ${report.macro?.macroRiskScore ?? '--'}/10`;
  $('#macro-bear-thesis').textContent = report.macro?.bearCounterThesis || '';
  $('#macro-tail-risks').innerHTML = (report.macro?.tailRisks || [])
    .map((t) => `<li>${escapeHtml(t)}</li>`)
    .join('');
}

function renderOpportunities(opportunities = []) {
  $('#count-opp').textContent = opportunities.length;
  if (opportunities.length === 0) {
    $('#opportunities-grid').innerHTML = `<div class="empty-state">今日暂无满足风控标准的潜在机会标的。</div>`;
    return;
  }

  $('#opportunities-grid').innerHTML = opportunities
    .map((o) => {
      const downgraded = o.judge?.downgraded;
      const verdictPill = downgraded
        ? `<span class="pill pill-warn">⚠️ ${escapeHtml(o.judge.verdict)}</span>`
        : `<span class="pill pill-bull">✅ ${escapeHtml(o.judge?.verdict || '谨慎关注')}</span>`;

      return `
      <article class="stock-card ${downgraded ? 'downgraded' : ''}">
        <div class="card-head">
          <div>
            <div class="ticker-title">
              <span class="ticker-sym">${escapeHtml(o.symbol)}</span>
              <span class="ticker-price">$${o.price ?? '--'}</span>
              <span class="kpi-chg ${pctClass(o.changePct)}">${fmtPct(o.changePct)}</span>
            </div>
            <div class="metrics-row" style="margin-top:6px">
              <span class="metric-chip">RVOL ${o.rvol ?? '--'}x</span>
              <span class="metric-chip">RSI ${o.rsi14 ?? '--'}</span>
              <span class="metric-chip">周期 ${escapeHtml(o.horizon || '1-5D')}</span>
              ${o.macdEma52 ? signalBadgeHtml(o.macdEma52) : ''}
            </div>
          </div>
          ${verdictPill}
        </div>

        <div class="levels-bar">
          <div><span class="level-label">参考入场区</span><span class="level-val">${escapeHtml(o.entryZone || '--')}</span></div>
          <div><span class="level-label">止损防守位</span><span class="level-val neg">${escapeHtml(o.stopLoss || '--')}</span></div>
          <div><span class="level-label">短期目标区</span><span class="level-val pos">${escapeHtml(o.targetZone || '--')}</span></div>
        </div>

        <div class="split-debate">
          <div class="side-panel side-bull">
            <div class="side-title"><span>🟢 多头推荐逻辑</span><span>${o.bullScore}/10</span></div>
            <div>${escapeHtml(o.thesis)}</div>
            <div style="margin-top:6px;font-size:12px;color:var(--muted)">
              ${(o.catalysts || []).map((c) => `• ${escapeHtml(c)}`).join('<br/>')}
            </div>
          </div>

          <div class="side-panel side-bear">
            <div class="side-title"><span>🔴 反方唱反调</span><span>质疑度 ${o.bearRebuttal?.rebuttalSeverity ?? '--'}/10</span></div>
            <div>${escapeHtml(o.bearRebuttal?.counterArgument || '')}</div>
            <div class="invalidation-box">
              <strong>观点失效条件：</strong>${escapeHtml(o.bearRebuttal?.invalidationCondition || '')}
            </div>
          </div>
        </div>

        <div class="judge-footer">
          <strong>⚖️ 终审裁决（净确信度 ${o.judge?.netConviction ?? '--'}/10）：</strong>${escapeHtml(o.judge?.rationale || '')}
        </div>
      </article>`;
    })
    .join('');
}

function renderAvoidList(avoidList = []) {
  $('#count-avoid').textContent = avoidList.length;
  if (avoidList.length === 0) {
    $('#avoid-grid').innerHTML = `<div class="empty-state">今日暂无高危避坑标的。</div>`;
    return;
  }

  $('#avoid-grid').innerHTML = avoidList
    .map(
      (a) => `
      <article class="stock-card avoid-card">
        <div class="card-head">
          <div>
            <div class="ticker-title">
              <span class="ticker-sym">${escapeHtml(a.symbol)}</span>
              <span class="ticker-price">$${a.price ?? '--'}</span>
              <span class="kpi-chg ${pctClass(a.changePct)}">${fmtPct(a.changePct)}</span>
            </div>
            <div class="metrics-row" style="margin-top:6px">
              <span class="metric-chip">RVOL ${a.rvol ?? '--'}x</span>
              <span class="metric-chip">RSI ${a.rsi14 ?? '--'}</span>
              ${(a.riskTags || []).map((t) => `<span class="metric-chip">${escapeHtml(t)}</span>`).join('')}
            </div>
          </div>
          <span class="pill pill-bear">🚫 危险度 ${a.dangerLevel}/10</span>
        </div>

        <div class="side-panel side-bear">
          <div class="side-title"><span>为什么今天不应该碰</span></div>
          <div>${escapeHtml(a.avoidReason)}</div>
        </div>

        <div class="side-panel" style="background:var(--warn-bg);border-color:rgba(245,158,11,0.35)">
          <div class="side-title"><span>⚡ 反方逆向提醒（防止盲目看空/轧空）</span></div>
          <div>${escapeHtml(a.devilsAdvocateChallenge?.counterRisk || '')}</div>
          <div class="invalidation-box" style="border-color:rgba(245,158,11,0.35)">
            <strong>看空警报解除条件：</strong>${escapeHtml(a.devilsAdvocateChallenge?.bounceTrigger || '')}
          </div>
        </div>
      </article>`
    )
    .join('');
}

function renderScorecard(scorecard) {
  const s = scorecard?.summary || {};
  const records = scorecard?.records || [];
  $('#count-score').textContent = records.length;

  $('#scorecard-summary').innerHTML = `
    <div class="summary-card">
      <div class="summary-label">机会标的胜率 (T+1/3/5)</div>
      <div class="summary-val">${s.opportunityWinRate !== null && s.opportunityWinRate !== undefined ? `${s.opportunityWinRate}%` : '待积累'}</div>
    </div>
    <div class="summary-card">
      <div class="summary-label">避坑名单命中率</div>
      <div class="summary-val">${s.avoidHitRate !== null && s.avoidHitRate !== undefined ? `${s.avoidHitRate}%` : '待积累'}</div>
    </div>
    <div class="summary-card">
      <div class="summary-label">反方成功拦截避雷</div>
      <div class="summary-val pos">${s.bearSaves ?? 0} 次</div>
    </div>
    <div class="summary-card">
      <div class="summary-label">已跟踪历史样本</div>
      <div class="summary-val">${s.totalRecords ?? 0} 条</div>
    </div>
  `;

  if (records.length === 0) {
    $('#scorecard-tbody').innerHTML = `
      <tr>
        <td colspan="9" style="text-align:center;color:var(--muted);padding:28px">
          首日运行暂无历史对照数据。从下一个美股交易日（T+1）开始，系统会自动抓取真实收盘价并在此公开计算胜率与打脸记录。
        </td>
      </tr>`;
    return;
  }

  $('#scorecard-tbody').innerHTML = records
    .map(
      (r) => `
      <tr>
        <td style="font-family:var(--mono)">${escapeHtml(r.date)}</td>
        <td style="font-family:var(--mono);font-weight:700">${escapeHtml(r.symbol)}</td>
        <td>${escapeHtml(r.callType)}</td>
        <td>${escapeHtml(r.verdict)}</td>
        <td style="font-family:var(--mono)">$${r.entryPrice ?? '--'}</td>
        <td class="${pctClass(r.t1ReturnPct)}" style="font-family:var(--mono)">${fmtPct(r.t1ReturnPct)}</td>
        <td class="${pctClass(r.t3ReturnPct)}" style="font-family:var(--mono)">${fmtPct(r.t3ReturnPct)}</td>
        <td class="${pctClass(r.t5ReturnPct)}" style="font-family:var(--mono)">${fmtPct(r.t5ReturnPct)}</td>
        <td>${escapeHtml(r.outcome)}</td>
      </tr>`
    )
    .join('');
}

function renderScreener(pool = []) {
  $('#count-screener').textContent = pool.length;
  $('#screener-tbody').innerHTML = pool
    .map(
      (c) => `
      <tr>
        <td style="font-family:var(--mono);font-weight:700">${escapeHtml(c.symbol)} ${c.isWatchlist ? '⭐' : ''}</td>
        <td style="font-family:var(--mono)">$${c.price ?? '--'}</td>
        <td class="${pctClass(c.changePct)}" style="font-family:var(--mono)">${fmtPct(c.changePct)}</td>
        <td class="${pctClass(c.fiveDayChangePct)}" style="font-family:var(--mono)">${fmtPct(c.fiveDayChangePct)}</td>
        <td class="${pctClass(c.gapPct)}" style="font-family:var(--mono)">${fmtPct(c.gapPct)}</td>
        <td style="font-family:var(--mono)">${c.rvol ?? '--'}x</td>
        <td style="font-family:var(--mono)">${c.rsi14 ?? '--'}</td>
        <td style="font-family:var(--mono)">${c.atrPct ?? '--'}%</td>
        <td style="font-family:var(--mono)">${c.aboveSma20 ? 'SMA20↑' : 'SMA20↓'} / ${c.aboveSma50 ? 'SMA50↑' : 'SMA50↓'}</td>
        <td>${signalBadgeHtml(c.macdEma52)}</td>
        <td class="pos" style="font-family:var(--mono);font-weight:700">${c.opportunityScore}</td>
        <td class="neg" style="font-family:var(--mono);font-weight:700">${c.riskScore}</td>
      </tr>`
    )
    .join('');
}

function renderMacdEmaChart(stock, wrapSel = '#macd-chart-wrap', readoutSel = '#macd-hover-readout') {
  const wrap = $(wrapSel);
  const readout = $(readoutSel);
  const series = (stock?.series || []).filter((d) => d.close !== null);

  if (series.length < 5) {
    wrap.innerHTML = '<div class="empty-state">该标的历史K线数据不足，暂无法绘制图表。</div>';
    return;
  }

  const W = 900;
  const H = 360;
  const padL = 54;
  const padR = 16;
  const topY = 16;
  const topH = 185;
  const gap = 28;
  const botY = topY + topH + gap;
  const botH = 110;
  const plotW = W - padL - padR;

  const priceVals = [];
  const macdVals = [0];
  for (const d of series) {
    priceVals.push(d.close);
    if (d.ema52 !== null) priceVals.push(d.ema52);
    if (d.ema104 !== null && d.ema104 !== undefined) priceVals.push(d.ema104);
    if (d.dif !== null) macdVals.push(d.dif);
    if (d.dea !== null) macdVals.push(d.dea);
    if (d.hist !== null) macdVals.push(d.hist);
  }

  let pMin = Math.min(...priceVals);
  let pMax = Math.max(...priceVals);
  if (pMax === pMin) { pMax += 1; pMin -= 1; }
  const pPad = (pMax - pMin) * 0.08;
  pMin -= pPad;
  pMax += pPad;

  const mAbs = Math.max(...macdVals.map((v) => Math.abs(v)), 0.01) * 1.15;
  const xAt = (i) => padL + (i / Math.max(series.length - 1, 1)) * plotW;
  const yPrice = (v) => topY + ((pMax - v) / (pMax - pMin)) * topH;
  const yMacd = (v) => botY + ((mAbs - v) / (2 * mAbs)) * botH;
  const yZero = yMacd(0);

  const buildPath = (getter, yFn) => {
    let dStr = '';
    let started = false;
    series.forEach((pt, idx) => {
      const val = getter(pt);
      if (val === null || val === undefined) return;
      dStr += `${started ? 'L' : 'M'}${xAt(idx).toFixed(1)},${yFn(val).toFixed(1)} `;
      started = true;
    });
    return dStr.trim();
  };

  const closePath = buildPath((p) => p.close, yPrice);
  const emaPath = buildPath((p) => p.ema52, yPrice);
  const ema104Path = buildPath((p) => p.ema104, yPrice);
  const difPath = buildPath((p) => p.dif, yMacd);
  const deaPath = buildPath((p) => p.dea, yMacd);

  const barW = Math.max(2, (plotW / series.length) * 0.62);
  const barsSvg = series
    .map((pt, idx) => {
      if (pt.hist === null || pt.hist === undefined) return '';
      const x = xAt(idx) - barW / 2;
      const y = pt.hist >= 0 ? yMacd(pt.hist) : yZero;
      const h = Math.max(1, Math.abs(yMacd(pt.hist) - yZero));
      const color = pt.hist >= 0 ? 'rgba(16,185,129,0.75)' : 'rgba(239,68,68,0.75)';
      return `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barW.toFixed(1)}" height="${h.toFixed(1)}" fill="${color}" />`;
    })
    .join('');

  const hitCols = series
    .map((pt, idx) => {
      const colW = plotW / series.length;
      const x = xAt(idx) - colW / 2;
      return `<rect class="chart-hit" data-idx="${idx}" x="${x.toFixed(1)}" y="${topY}" width="${colW.toFixed(1)}" height="${botY + botH - topY}" fill="transparent" />`;
    })
    .join('');

  wrap.innerHTML = `
    <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${escapeHtml(stock.symbol)} MACD 与 EMA52 走势图">
      <line x1="${padL}" y1="${topY}" x2="${W - padR}" y2="${topY}" stroke="var(--border)" stroke-dasharray="3,3" />
      <line x1="${padL}" y1="${topY + topH}" x2="${W - padR}" y2="${topY + topH}" stroke="var(--border)" />
      <text x="6" y="${topY + 11}" fill="var(--muted)" font-size="11" font-family="var(--mono)">$${pMax.toFixed(1)}</text>
      <text x="6" y="${topY + topH}" fill="var(--muted)" font-size="11" font-family="var(--mono)">$${pMin.toFixed(1)}</text>

      <path d="${closePath}" fill="none" stroke="#60a5fa" stroke-width="2" />
      <path d="${emaPath}" fill="none" stroke="#f59e0b" stroke-width="2" stroke-dasharray="5,3" />
      ${ema104Path ? `<path d="${ema104Path}" fill="none" stroke="#a855f7" stroke-width="1.8" stroke-dasharray="2,3" />` : ''}

      <line x1="${padL}" y1="${yZero.toFixed(1)}" x2="${W - padR}" y2="${yZero.toFixed(1)}" stroke="var(--border)" />
      <text x="6" y="${botY + 10}" fill="var(--muted)" font-size="10.5" font-family="var(--mono)">+${mAbs.toFixed(2)}</text>
      <text x="6" y="${botY + botH}" fill="var(--muted)" font-size="10.5" font-family="var(--mono)">-${mAbs.toFixed(2)}</text>

      ${barsSvg}
      <path d="${difPath}" fill="none" stroke="#38bdf8" stroke-width="1.6" />
      <path d="${deaPath}" fill="none" stroke="#c084fc" stroke-width="1.6" />

      <text x="${padL}" y="${H - 6}" fill="var(--muted)" font-size="11" font-family="var(--mono)">${series[0].date}</text>
      <text x="${W - padR}" y="${H - 6}" text-anchor="end" fill="var(--muted)" font-size="11" font-family="var(--mono)">${series[series.length - 1].date}</text>

      <line id="macd-crosshair" x1="0" y1="${topY}" x2="0" y2="${botY + botH}" stroke="var(--muted)" stroke-dasharray="2,2" visibility="hidden" />
      ${hitCols}
    </svg>
  `;

  const last = series[series.length - 1];
  const showPoint = (pt) => {
    readout.textContent = `${pt.date} | 收盘:$${pt.close} | EMA52:${pt.ema52 ?? '--'} | EMA104:${pt.ema104 ?? '--'} | DIF:${pt.dif ?? '--'} | DEA:${pt.dea ?? '--'} | 柱:${pt.hist ?? '--'}`;
  };
  showPoint(last);

  const crosshair = wrap.querySelector('#macd-crosshair');
  wrap.querySelectorAll('.chart-hit').forEach((el) => {
    el.addEventListener('mouseenter', () => {
      const idx = Number(el.dataset.idx);
      const pt = series[idx];
      if (!pt) return;
      crosshair.setAttribute('x1', xAt(idx).toFixed(1));
      crosshair.setAttribute('x2', xAt(idx).toFixed(1));
      crosshair.setAttribute('visibility', 'visible');
      showPoint(pt);
    });
  });
}

function renderMacdDetail(stock, cardSel = '#macd-detail-card', wrapSel = '#macd-chart-wrap', readoutSel = '#macd-hover-readout') {
  const card = $(cardSel);
  if (!stock || !stock.macdEma52) {
    card.innerHTML = '<div class="empty-state">未找到该标的的 MACD × EMA52 数据。</div>';
    return;
  }
  const m = stock.macdEma52;
  card.innerHTML = `
    <div class="macd-detail-top">
      <div>
        <div class="ticker-title">
          <span class="ticker-sym">${escapeHtml(stock.symbol)} ${stock.isWatchlist ? '⭐' : ''}</span>
          <span class="ticker-price">$${stock.price ?? '--'}</span>
          <span class="kpi-chg ${pctClass(stock.changePct)}">${fmtPct(stock.changePct)}</span>
        </div>
        <div class="metrics-row" style="margin-top:8px">
          <span class="metric-chip">EMA 52: $${m.ema52} (${fmtPct(m.distToEma52Pct)})</span>
          ${m.ema104 ? `<span class="metric-chip">EMA 104: $${m.ema104} (${fmtPct(m.distToEma104Pct)})</span>` : ''}
          <span class="metric-chip">DIF: ${m.dif}</span>
          <span class="metric-chip">DEA: ${m.dea}</span>
          <span class="metric-chip">MACD柱: ${m.hist}</span>
          <span class="metric-chip">RSI(14): ${stock.rsi14 ?? '--'}</span>
          ${m.zeroAxisState && m.zeroAxisState !== '远离零轴' ? `<span class="div-badge">${escapeHtml(m.zeroAxisState)}</span>` : ''}
          ${m.divergence ? `<span class="div-badge">${escapeHtml(m.divergence)}</span>` : ''}
        </div>
      </div>
      <div>${signalBadgeHtml(m)}</div>
    </div>
    <div class="macd-forecast-grid">
      <div class="side-panel side-bull">
        <div class="side-title"><span>📈 趋势走向预测 (${escapeHtml(m.signal)})</span></div>
        <div>${escapeHtml(m.forecastSummary)}</div>
      </div>
      <div class="side-panel side-bear">
        <div class="side-title"><span>🔴 反方风控提醒</span></div>
        <div>${escapeHtml(m.counterWarning)}</div>
      </div>
    </div>
  `;
  renderMacdEmaChart(stock, wrapSel, readoutSel);
}

function renderMtfPanel(mtfStock, activeTimeframe, onSelectTf, panelSel = '#macd-mtf-panel') {
  const panel = $(panelSel);
  if (!mtfStock || !mtfStock.resonance) {
    panel.innerHTML = '';
    return;
  }
  const r = mtfStock.resonance;
  const toneClass = r.tone === 'Bullish' ? 'pill-bull' : r.tone === 'Bearish' ? 'pill-bear' : 'pill-warn';
  const tfs = Object.keys(mtfStock.byTf || {});

  panel.innerHTML = `
    <div class="mtf-header">
      <div class="mtf-title">🧭 大周期归零轴 → 次/次次/次次次级别顶部底部确认 (${escapeHtml(mtfStock.symbol)})</div>
      <span class="pill ${toneClass}">${escapeHtml(r.status)} · 主周期 ${escapeHtml(r.htf)}</span>
    </div>
    <div class="mtf-summary">${escapeHtml(r.summary)}</div>
    <div class="mtf-strip">
      ${tfs
        .map((tf) => {
          const info = mtfStock.byTf[tf];
          let tag = info.bias === 'Bullish' ? '多' : info.bias === 'Bearish' ? '空' : '震';
          if (info.divergence?.startsWith('底')) tag = '底背';
          else if (info.divergence?.startsWith('顶')) tag = '顶背';
          else if (info.zeroAxisState === '零轴反弹位') tag = '0轴弹';
          else if (info.zeroAxisState === '零轴反抽位') tag = '0轴压';
          return `
            <button type="button" class="mtf-pill tone-${escapeHtml(info.bias)} ${tf === activeTimeframe ? 'active-tf' : ''}" data-tf="${escapeHtml(tf)}">
              <strong>${escapeHtml(tf.toUpperCase())}</strong>
              <span class="mtf-sub">${escapeHtml(tag)}</span>
            </button>`;
        })
        .join('')}
    </div>
  `;

  panel.querySelectorAll('.mtf-pill').forEach((btn) => {
    btn.addEventListener('click', () => onSelectTf(btn.dataset.tf));
  });
}

function initMacdEmaTab(initialData, mtfData) {
  const timeframeCache = { '1d': initialData };
  const mtfMap = new Map((mtfData?.stocks || []).map((s) => [s.symbol, s]));
  let activeTimeframe = '1d';
  let stocks = initialData?.stocks || [];

  $('#count-macd').textContent = stocks.length;

  let selectedSymbol = stocks[0]?.symbol || 'NVDA';
  let activeSignal = 'ALL';
  let searchQuery = '';

  const selectEl = $('#macd-stock-select');
  const searchEl = $('#macd-search-input');
  const quickEl = $('#macd-quick-picks');
  const tfUpdatedEl = $('#macd-tf-updated');

  const updateTfBadge = (data) => {
    const label = data?.label || activeTimeframe.toUpperCase();
    const time = data?.nyTimeFormatted || data?.date || '';
    tfUpdatedEl.textContent = `当前周期: ${label}${time ? ` · 更新于 ${time}` : ''}`;
  };

  const renderQuickPicks = () => {
    const watchlistStocks = stocks.filter((s) => s.isWatchlist).slice(0, 8);
    const quickList = watchlistStocks.length > 0 ? watchlistStocks : stocks.slice(0, 6);
    quickEl.innerHTML = quickList
      .map(
        (s) =>
          `<button type="button" class="quick-chip ${s.symbol === selectedSymbol ? 'active' : ''}" data-sym="${escapeHtml(s.symbol)}">${escapeHtml(s.symbol)}</button>`
      )
      .join('');
    quickEl.querySelectorAll('.quick-chip').forEach((btn) => {
      btn.addEventListener('click', () => selectStock(btn.dataset.sym));
    });
  };

  const populateDropdown = (list) => {
    selectEl.innerHTML = list
      .map(
        (s) =>
          `<option value="${escapeHtml(s.symbol)}" ${s.symbol === selectedSymbol ? 'selected' : ''}>${escapeHtml(s.symbol)} · ${escapeHtml(s.macdEma52?.signal || '')}</option>`
      )
      .join('');
  };

  const renderPoolTable = () => {
    const filtered = stocks.filter((s) => {
      const matchSearch = !searchQuery || s.symbol.includes(searchQuery);
      let matchSignal = true;
      if (activeSignal === 'MTF_BOUNCE') {
        const res = mtfMap.get(s.symbol)?.resonance;
        matchSignal = res?.status === '反弹生效' || res?.status === '反抽受阻生效';
      } else if (activeSignal === 'DIV_TOP') {
        matchSignal = s.macdEma52?.divergence?.startsWith('顶');
      } else if (activeSignal !== 'ALL') {
        matchSignal = s.macdEma52?.signal === activeSignal;
      }
      return matchSearch && matchSignal;
    });

    $('#macd-pool-tbody').innerHTML = filtered
      .map((s) => {
        const m = s.macdEma52 || {};
        return `
          <tr class="clickable-row ${s.symbol === selectedSymbol ? 'selected-row' : ''}" data-sym="${escapeHtml(s.symbol)}">
            <td style="font-family:var(--mono);font-weight:700">${escapeHtml(s.symbol)} ${s.isWatchlist ? '⭐' : ''}</td>
            <td style="font-family:var(--mono)">$${s.price ?? '--'}</td>
            <td class="${pctClass(s.changePct)}" style="font-family:var(--mono)">${fmtPct(s.changePct)}</td>
            <td style="font-family:var(--mono)">$${m.ema52 ?? '--'}</td>
            <td class="${pctClass(m.distToEma52Pct)}" style="font-family:var(--mono)">${fmtPct(m.distToEma52Pct)}</td>
            <td style="font-family:var(--mono)">${m.dif ?? '--'}</td>
            <td style="font-family:var(--mono)">${m.dea ?? '--'}</td>
            <td class="${pctClass(m.hist)}" style="font-family:var(--mono)">${m.hist ?? '--'}</td>
            <td>${signalBadgeHtml(m)}</td>
          </tr>`;
      })
      .join('');

    $('#macd-pool-tbody').querySelectorAll('.clickable-row').forEach((row) => {
      row.addEventListener('click', () => selectStock(row.dataset.sym));
    });
  };

  const selectStock = (sym) => {
    const found = stocks.find((s) => s.symbol === sym) || stocks[0];
    if (!found) return;
    selectedSymbol = found.symbol;
    selectEl.value = found.symbol;
    renderMtfPanel(mtfMap.get(found.symbol), activeTimeframe, switchTimeframe);
    renderMacdDetail(found);
    renderQuickPicks();
    renderPoolTable();
  };

  const applyTimeframeData = (data) => {
    stocks = data?.stocks || [];
    $('#count-macd').textContent = stocks.length;
    updateTfBadge(data);
    const matched = stocks.filter((s) => !searchQuery || s.symbol.includes(searchQuery));
    populateDropdown(matched.length > 0 ? matched : stocks);
    selectStock(selectedSymbol);
  };

  const switchTimeframe = async (tf) => {
    activeTimeframe = tf;
    document.querySelectorAll('#macd-tf-switcher .tf-btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.tf === tf);
    });

    if (!timeframeCache[tf]) {
      tfUpdatedEl.textContent = `正在加载 ${tf.toUpperCase()} 周期数据...`;
      try {
        timeframeCache[tf] = await fetchJson(`./data/indicators-${tf}.json`);
      } catch (err) {
        tfUpdatedEl.textContent = `加载 ${tf.toUpperCase()} 失败: ${err.message}`;
        return;
      }
    }
    applyTimeframeData(timeframeCache[tf]);
  };

  document.querySelectorAll('#macd-tf-switcher .tf-btn').forEach((btn) => {
    btn.addEventListener('click', () => switchTimeframe(btn.dataset.tf));
  });

  selectEl.addEventListener('change', (e) => selectStock(e.target.value));

  searchEl.addEventListener('input', (e) => {
    searchQuery = e.target.value.trim().toUpperCase();
    const matched = stocks.filter((s) => !searchQuery || s.symbol.includes(searchQuery));
    populateDropdown(matched.length > 0 ? matched : stocks);
    if (matched.length === 1) {
      selectStock(matched[0].symbol);
    } else {
      renderPoolTable();
    }
  });

  document.querySelectorAll('#macd-filter-bar .filter-pill').forEach((pill) => {
    pill.addEventListener('click', () => {
      document.querySelectorAll('#macd-filter-bar .filter-pill').forEach((p) => p.classList.remove('active'));
      pill.classList.add('active');
      activeSignal = pill.dataset.signal;
      renderPoolTable();
    });
  });

  const liveQueryBtn = $('#macd-live-query-btn');
  if (liveQueryBtn) {
    liveQueryBtn.addEventListener('click', async () => {
      const sym = searchEl.value.trim().toUpperCase();
      if (!sym) return;
      const base = getLiveApiBase();
      if (!base && !isLocalHost()) {
        alert('请先在「黄金 & 比特币实时」标签页配置你的 Cloudflare Worker 实时通道地址！');
        return;
      }
      tfUpdatedEl.textContent = `正在实时查询 ${sym} (${activeTimeframe.toUpperCase()})...`;
      try {
        const res = await fetchJson(`${base}/api/mtf?symbol=${encodeURIComponent(sym)}&tf=${activeTimeframe}`);
        mtfMap.set(sym, { symbol: sym, price: res.price, changePct: res.changePct, resonance: res.resonance, byTf: res.byTf });
        const customStock = res.focusStock;
        if (!stocks.some((s) => s.symbol === sym)) {
          stocks = [customStock, ...stocks];
          populateDropdown(stocks);
        } else {
          stocks = stocks.map((s) => (s.symbol === sym ? customStock : s));
        }
        selectStock(sym);
        tfUpdatedEl.textContent = `⚡ 实时查询: ${sym} (${activeTimeframe.toUpperCase()}) · ${res.nyTimeFormatted}`;
      } catch (err) {
        tfUpdatedEl.textContent = `实时查询 ${sym} 失败: ${err.message}`;
      }
    });
  }

  if (stocks.length > 0) {
    applyTimeframeData(initialData);
  }
}

const DEFAULT_LIVE_API_BASE = 'https://us-premarket-live-api.rongxlau.workers.dev';

function isLocalHost() {
  return location.hostname === 'localhost' || location.hostname === '127.0.0.1';
}

function getLiveApiBase() {
  if (isLocalHost()) return '';
  return (localStorage.getItem('radar_live_api_base') || DEFAULT_LIVE_API_BASE).replace(/\/+$/, '');
}

function playAlertChime(isBullish = true) {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(isBullish ? 660 : 440, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(isBullish ? 880 : 330, ctx.currentTime + 0.18);
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.25);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.26);
  } catch {
    // Audio blocked before user gesture
  }
}

function sendDesktopNotification(title, body) {
  if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
  try {
    new Notification(title, { body });
  } catch {
    // Ignore notification errors
  }
}

const TV_SYMBOLS = {
  XAUUSD: 'OANDA:XAUUSD',
  GLD: 'AMEX:GLD',
  BTCUSDT: 'BINANCE:BTCUSDT',
  IBIT: 'NASDAQ:IBIT'
};

const TV_INTERVALS = {
  '15m': '15',
  '30m': '30',
  '1h': '60',
  '90m': '90',
  '2h': '120',
  '3h': '180',
  '4h': '240',
  '6h': '360',
  '8h': '480',
  '1d': 'D',
  '2d': '2D',
  '3d': '3D',
  '4d': '4D',
  '5d': '5D'
};

let lastTvKey = '';

function renderTradingViewChart(symbol, tf) {
  const tvSym = TV_SYMBOLS[symbol] || symbol;
  const tvInt = TV_INTERVALS[tf] || '15';
  const theme = document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark';
  const key = `${tvSym}|${tvInt}|${theme}`;
  if (key === lastTvKey) return;
  lastTvKey = key;

  const container = $('#gb-tv-chart-container');
  const titleEl = $('#gb-tv-title');
  if (titleEl) {
    titleEl.innerHTML = `<span>📺 TradingView 官方实时行情：<strong>${escapeHtml(tvSym)}</strong> (${escapeHtml(tf.toUpperCase())})</span>`;
  }
  if (!container) return;
  container.innerHTML = '';

  if (typeof window.TradingView !== 'undefined' && window.TradingView.widget) {
    new window.TradingView.widget({
      autosize: true,
      symbol: tvSym,
      interval: tvInt,
      timezone: 'Asia/Shanghai',
      theme,
      style: '1',
      locale: 'zh_CN',
      allow_symbol_change: true,
      hide_side_toolbar: false,
      studies: ['MACD@tv-basicstudies', 'MAExp@tv-basicstudies'],
      container_id: 'gb-tv-chart-container'
    });
  } else {
    const iframeUrl = `https://s.tradingview.com/widgetembed/?symbol=${encodeURIComponent(
      tvSym
    )}&interval=${encodeURIComponent(tvInt)}&theme=${theme}&style=1&timezone=Asia%2FShanghai&locale=zh_CN`;
    container.innerHTML = `<iframe src="${iframeUrl}" style="width:100%;height:100%;border:0" allowfullscreen></iframe>`;
  }
}

function initGoldBtcTab(initialData, mtfData) {
  const staticStocksMap = new Map((initialData?.stocks || []).map((s) => [s.symbol, s]));
  const staticMtfMap = new Map((mtfData?.stocks || []).map((s) => [s.symbol, s]));
  const liveMtfCache = new Map();
  const seenSignals = new Set();
  const alertHistory = [];

  let activeSymbol = 'XAUUSD';
  let activeTf = '15m';
  let useSvgChart = false;
  let countdown = 60;

  const summaryGrid = $('#gb-summary-grid');
  const feedEl = $('#gb-alert-feed');
  const lastScanEl = $('#gb-last-scan');
  const countdownEl = $('#gb-countdown');
  const autoCheck = $('#gb-auto-refresh');
  const soundCheck = $('#gb-sound-toggle');
  const apiStatusEl = $('#gb-api-status');
  const notifyBtn = $('#gb-notify-btn');

  const updateNotifyBtn = () => {
    if (typeof Notification === 'undefined') {
      notifyBtn.textContent = '🔕 浏览器不支持通知';
      return;
    }
    if (Notification.permission === 'granted') notifyBtn.textContent = '🔔 桌面提醒已开启';
    else if (Notification.permission === 'denied') notifyBtn.textContent = '🔕 提醒已被拦截';
    else notifyBtn.textContent = '🔔 开启桌面提醒';
  };
  updateNotifyBtn();

  notifyBtn.addEventListener('click', async () => {
    if (typeof Notification === 'undefined') return;
    await Notification.requestPermission();
    updateNotifyBtn();
  });

  const updateApiStatus = (connected) => {
    if (isLocalHost()) {
      apiStatusEl.textContent = connected ? '⚡ 实时通道: 本地已连接' : '⚡ 实时通道: 就绪';
      return;
    }
    const base = getLiveApiBase();
    if (!base) {
      apiStatusEl.textContent = '⚙️ 点击配置实时 Worker 地址';
      apiStatusEl.style.cursor = 'pointer';
    } else {
      apiStatusEl.textContent = connected ? '⚡ 实时通道: Cloudflare 已连接' : '⚙️ Worker 已配置';
      apiStatusEl.style.cursor = 'pointer';
    }
  };

  apiStatusEl.addEventListener('click', () => {
    if (isLocalHost()) return;
    const cur = getLiveApiBase();
    const next = prompt('请输入你的 Cloudflare Worker 地址 (例如 https://us-premarket-live-api.xxx.workers.dev)：', cur);
    if (next !== null) {
      localStorage.setItem('radar_live_api_base', next.trim());
      updateApiStatus(false);
      refreshLive();
    }
  });

  const renderSummaryCards = () => {
    const cards = [
      { sym: 'XAUUSD', title: '🥇 黄金现货 OANDA', sub: 'XAUUSD' },
      { sym: 'BTCUSDT', title: '₿ 比特币 Binance', sub: 'BTCUSDT' }
    ];

    summaryGrid.innerHTML = cards
      .map((c) => {
        const live = liveMtfCache.get(c.sym);
        const mtf = live || staticMtfMap.get(c.sym);
        const price = live?.price ?? mtf?.price ?? '--';
        const chg = live?.changePct ?? mtf?.changePct ?? null;
        const res = mtf?.resonance;
        const signals = live?.activeSignals || [];

        return `
          <article class="gb-card">
            <div class="card-head">
              <div>
                <div class="ticker-title">
                  <span class="ticker-sym">${escapeHtml(c.title)}</span>
                </div>
                <div class="ticker-title" style="margin-top:4px">
                  <span class="ticker-price">$${price}</span>
                  <span class="kpi-chg ${pctClass(chg)}">${fmtPct(chg)}</span>
                </div>
              </div>
              <span class="pill ${res?.tone === 'Bullish' ? 'pill-bull' : res?.tone === 'Bearish' ? 'pill-bear' : 'pill-warn'}">
                ${escapeHtml(res?.status || '待扫描')} (${escapeHtml(res?.htf || '1D')})
              </span>
            </div>
            <div class="gb-signals-wrap">
              ${
                signals.length > 0
                  ? signals
                      .slice(0, 6)
                      .map(
                        (s) =>
                          `<span class="sig-badge sig-${escapeHtml(s.tone)}">${escapeHtml(s.tfLabel)} · ${escapeHtml(s.type)}</span>`
                      )
                      .join('')
                  : '<span class="meta-line">全 14 周期暂未出现强触发信号，持续盯盘中...</span>'
              }
            </div>
          </article>`;
      })
      .join('');
  };

  const renderAlertFeed = () => {
    if (alertHistory.length === 0) {
      feedEl.innerHTML = '<div class="meta-line">暂无新触发的高确定性信号，系统每 60 秒自动扫描黄金与比特币全 14 周期。</div>';
      return;
    }
    feedEl.innerHTML = alertHistory
      .slice(0, 15)
      .map(
        (a) => `
        <div class="live-feed-item">
          <div>
            <span class="sig-badge sig-${escapeHtml(a.tone)}">${escapeHtml(a.symbol)} · ${escapeHtml(a.tfLabel)} · ${escapeHtml(a.type)}</span>
            <span style="margin-left:8px">${escapeHtml(a.detail)}</span>
          </div>
          <span class="meta-line">${escapeHtml(a.time)}</span>
        </div>`
      )
      .join('');
  };

  const renderActiveAsset = () => {
    const live = liveMtfCache.get(activeSymbol);
    const mtf = live || staticMtfMap.get(activeSymbol);
    const stock = live?.focusStock || staticStocksMap.get(activeSymbol);

    renderMtfPanel(
      mtf,
      activeTf,
      (newTf) => {
        activeTf = newTf;
        document.querySelectorAll('#gb-tf-switcher .tf-btn').forEach((b) => {
          b.classList.toggle('active', b.dataset.tf === newTf);
        });
        refreshActiveOnly();
      },
      '#gb-mtf-panel'
    );

    if (stock) {
      renderMacdDetail(stock, '#gb-detail-card', '#gb-chart-wrap', '#gb-hover-readout');
    }
    if (!useSvgChart) {
      renderTradingViewChart(activeSymbol, activeTf);
    }
  };

  const processAlerts = (mtfPayload) => {
    const nowStr = new Date().toLocaleTimeString('zh-CN', { hour12: false });
    for (const sig of mtfPayload.activeSignals || []) {
      const key = `${sig.symbol}|${sig.tf}|${sig.type}`;
      if (!seenSignals.has(key)) {
        seenSignals.add(key);
        alertHistory.unshift({ ...sig, time: nowStr });
        if (soundCheck.checked) playAlertChime(sig.tone === 'Bullish');
        sendDesktopNotification(
          `📡 ${sig.symbol} [${sig.tfLabel}] ${sig.type}`,
          sig.detail
        );
      }
    }
  };

  const refreshActiveOnly = async () => {
    const base = getLiveApiBase();
    if (!base && !isLocalHost()) {
      try {
        const tfData = await fetchJson(`./data/indicators-${activeTf}.json`);
        const found = (tfData.stocks || []).find((s) => s.symbol === activeSymbol);
        if (found) renderMacdDetail(found, '#gb-detail-card', '#gb-chart-wrap', '#gb-hover-readout');
      } catch {
        // Ignore
      }
      return;
    }
    try {
      const res = await fetchJson(`${base}/api/mtf?symbol=${encodeURIComponent(activeSymbol)}&tf=${activeTf}`);
      liveMtfCache.set(activeSymbol, res);
      processAlerts(res);
      renderSummaryCards();
      renderAlertFeed();
      renderActiveAsset();
      updateApiStatus(true);
    } catch {
      // Keep existing view
    }
  };

  const refreshLive = async () => {
    const base = getLiveApiBase();
    if (!base && !isLocalHost()) {
      renderSummaryCards();
      renderActiveAsset();
      updateApiStatus(false);
      return;
    }

    lastScanEl.textContent = '正在实时扫描 XAUUSD & BTCUSDT 全 14 周期...';
    const targets = [...new Set(['XAUUSD', 'BTCUSDT', activeSymbol])];
    await Promise.allSettled(
      targets.map(async (sym) => {
        const tfParam = sym === activeSymbol ? activeTf : '15m';
        const res = await fetchJson(`${base}/api/mtf?symbol=${encodeURIComponent(sym)}&tf=${tfParam}`);
        liveMtfCache.set(sym, res);
        processAlerts(res);
      })
    );

    lastScanEl.textContent = `最近扫描: ${new Date().toLocaleTimeString('zh-CN', { hour12: false })}`;
    updateApiStatus(true);
    renderSummaryCards();
    renderAlertFeed();
    renderActiveAsset();
  };

  document.querySelectorAll('#gb-asset-switcher .quick-chip').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('#gb-asset-switcher .quick-chip').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      activeSymbol = btn.dataset.sym;
      refreshActiveOnly();
    });
  });

  document.querySelectorAll('#gb-tf-switcher .tf-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('#gb-tf-switcher .tf-btn').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      activeTf = btn.dataset.tf;
      refreshActiveOnly();
    });
  });

  $('#gb-refresh-now').addEventListener('click', () => {
    countdown = 60;
    refreshLive();
  });

  const chartModeBtn = $('#gb-chart-mode-btn');
  const tvWrap = $('#gb-tv-chart-wrap');
  const svgBox = $('#gb-svg-box');
  if (chartModeBtn) {
    chartModeBtn.addEventListener('click', () => {
      useSvgChart = !useSvgChart;
      tvWrap.classList.toggle('hidden', useSvgChart);
      svgBox.classList.toggle('hidden', !useSvgChart);
      chartModeBtn.textContent = useSvgChart ? '📺 切回 TradingView 官方图' : '📊 切换简洁 SVG 图';
      if (!useSvgChart) {
        renderTradingViewChart(activeSymbol, activeTf);
      }
    });
  }

  setInterval(() => {
    if (!autoCheck.checked) {
      countdownEl.textContent = '自动刷新已暂停';
      return;
    }
    countdown--;
    if (countdown <= 0) {
      countdown = 60;
      refreshLive();
    }
    countdownEl.textContent = `下次刷新: ${countdown}s`;
  }, 1000);

  updateApiStatus(false);
  renderSummaryCards();
  renderActiveAsset();
  refreshLive();
}

function initTabs() {
  document.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.tab-btn').forEach((b) => {
        b.classList.remove('active');
        b.setAttribute('aria-selected', 'false');
      });
      document.querySelectorAll('.tab-panel').forEach((p) => p.classList.remove('active'));
      btn.classList.add('active');
      btn.setAttribute('aria-selected', 'true');
      $(`#tab-${btn.dataset.tab}`).classList.add('active');
    });
  });
}

function initTheme() {
  const saved = localStorage.getItem('radar_theme') || 'dark';
  document.documentElement.setAttribute('data-theme', saved);
  $('#theme-toggle').textContent = saved === 'dark' ? '🌙' : '☀️';

  $('#theme-toggle').addEventListener('click', () => {
    const cur = document.documentElement.getAttribute('data-theme');
    const next = cur === 'dark' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', next);
    localStorage.setItem('radar_theme', next);
    $('#theme-toggle').textContent = next === 'dark' ? '🌙' : '☀️';
  });
}

async function loadReport(dateStr) {
  const url = dateStr ? `./data/history/${dateStr}.json` : './data/latest.json';
  const report = await fetchJson(url);
  renderMacro(report);
  renderOpportunities(report.opportunities);
  renderAvoidList(report.avoidList);
  renderScreener(report.screenerPool);
}

async function init() {
  initTabs();
  initTheme();

  try {
    const [indexData, scorecardData, indicatorsData, mtfData] = await Promise.all([
      fetchJson('./data/index.json').catch(() => ({ dates: [] })),
      fetchJson('./data/scorecard.json').catch(() => ({ summary: {}, records: [] })),
      fetchJson('./data/indicators-1d.json').catch(() => fetchJson('./data/indicators.json')).catch(() => ({ stocks: [] })),
      fetchJson('./data/indicators-mtf.json').catch(() => ({ stocks: [] }))
    ]);

    const select = $('#date-select');
    const dates = indexData.dates || [];
    if (dates.length > 0) {
      select.innerHTML = dates
        .map((d, i) => `<option value="${escapeHtml(d)}">${escapeHtml(d)}${i === 0 ? ' (最新)' : ''}</option>`)
        .join('');
      select.addEventListener('change', (e) => loadReport(e.target.value));
      await loadReport(dates[0]);
    } else {
      select.innerHTML = '<option value="">最新报告</option>';
      await loadReport(null);
    }

    renderScorecard(scorecardData);
    initMacdEmaTab(indicatorsData, mtfData);
    initGoldBtcTab(indicatorsData, mtfData);
  } catch (err) {
    $('#timestamp-line').textContent = `加载报告失败: ${err.message}（请先运行 node scripts/run-daily.mjs --force）`;
  }
}

init();
