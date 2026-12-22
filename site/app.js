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
        <td class="pos" style="font-family:var(--mono);font-weight:700">${c.opportunityScore}</td>
        <td class="neg" style="font-family:var(--mono);font-weight:700">${c.riskScore}</td>
      </tr>`
    )
    .join('');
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
    const [indexData, scorecardData] = await Promise.all([
      fetchJson('./data/index.json').catch(() => ({ dates: [] })),
      fetchJson('./data/scorecard.json').catch(() => ({ summary: {}, records: [] }))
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
  } catch (err) {
    $('#timestamp-line').textContent = `加载报告失败: ${err.message}（请先运行 node scripts/run-daily.mjs --force）`;
  }
}

init();
