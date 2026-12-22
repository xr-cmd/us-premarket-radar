/**
 * Optional Push Notifier (Telegram / Discord / Email via Resend)
 * Silently skips any channel whose secrets are not configured.
 */

function formatDigestText(report) {
  const oppLines = (report.opportunities || [])
    .map((o) => {
      const flag = o.judge?.downgraded ? '⚠️[反方降级观望]' : '🟢[谨慎关注]';
      return `• ${o.symbol} ($${o.price}) ${flag} 多:${o.bullScore}/10 vs 反:${o.bearRebuttal?.rebuttalSeverity}/10\n  反方质疑: ${o.bearRebuttal?.counterArgument}`;
    })
    .join('\n');

  const avoidLines = (report.avoidList || [])
    .map((a) => `• ${a.symbol} ($${a.price}) 危险度:${a.dangerLevel}/10 - ${a.avoidReason}`)
    .join('\n');

  const url = process.env.DASHBOARD_URL ? `\n📊 完整对抗仪表盘: ${process.env.DASHBOARD_URL}` : '';

  return [
    `📡 美股盘前对抗雷达 (${report.date})`,
    `市场基调: ${report.macro?.regime} | ${report.macro?.headline}`,
    `反方宏观提醒: ${report.macro?.bearCounterThesis}`,
    '',
    '【潜在机会 (附反方唱反调)】',
    oppLines || '暂无',
    '',
    '【今日避坑名单】',
    avoidLines || '暂无',
    url
  ]
    .filter(Boolean)
    .join('\n');
}

export async function sendNotifications(report) {
  const digest = formatDigestText(report);
  const results = [];

  // 1. Telegram
  const tgToken = process.env.TELEGRAM_BOT_TOKEN;
  const tgChatId = process.env.TELEGRAM_CHAT_ID;
  if (tgToken && tgChatId) {
    try {
      const res = await fetch(`https://api.telegram.org/bot${tgToken}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: tgChatId,
          text: digest.slice(0, 4000),
          disable_web_page_preview: true
        }),
        signal: AbortSignal.timeout(10000)
      });
      results.push({ channel: 'telegram', ok: res.ok });
    } catch (err) {
      results.push({ channel: 'telegram', ok: false, error: err.message });
    }
  }

  // 2. Discord Webhook
  const discordUrl = process.env.DISCORD_WEBHOOK_URL;
  if (discordUrl) {
    try {
      const res = await fetch(discordUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content: digest.slice(0, 1950) }),
        signal: AbortSignal.timeout(10000)
      });
      results.push({ channel: 'discord', ok: res.ok });
    } catch (err) {
      results.push({ channel: 'discord', ok: false, error: err.message });
    }
  }

  // 3. Resend Email
  const resendKey = process.env.RESEND_API_KEY;
  const emailTo = process.env.ALERT_EMAIL_TO;
  if (resendKey && emailTo) {
    try {
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${resendKey}`
        },
        body: JSON.stringify({
          from: process.env.ALERT_EMAIL_FROM || 'US Pre-Market Radar <onboarding@resend.dev>',
          to: emailTo.split(',').map((s) => s.trim()),
          subject: `美股盘前对抗雷达 ${report.date} [${report.macro?.regime}]`,
          text: digest
        }),
        signal: AbortSignal.timeout(10000)
      });
      results.push({ channel: 'email', ok: res.ok });
    } catch (err) {
      results.push({ channel: 'email', ok: false, error: err.message });
    }
  }

  return results;
}
