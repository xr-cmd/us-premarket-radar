# 美股盘前对抗雷达 · US Pre-Market Radar

每天在美股开盘前 1 小时（美东 **08:30 ET**）自动分析当日大盘宏观环境、11 个行业板块强弱、潜在短线机会与高危避坑个股，并强制引入**独立反方红队（Devil's Advocate）**对每一个结论进行唱反调与失效条件检验，同时追踪 **T+1 / T+3 / T+5** 真实收盘涨跌，公开记录历史胜率与“打脸”复盘。

## 核心特性

1. **双阶段多空对抗 + 终审裁决**：
   - **Stage 1（多头策略师）**：基于标普500/纳指100核心流动性池 + 自选股量化初筛 Top 16，提出今日机会名单与避坑名单。
   - **Stage 2（独立反方红队）**：专门挑刺，逐一反驳宏观判断与每只机会股的逻辑漏洞，给出 `1-10` 质疑烈度与明确的**观点失效条件**；同时对避坑名单提示“超卖轧空”逆向风险。
   - **Stage 3（风控终审官）**：若反方质疑烈度 `>= 8` 或显著压倒多头把握度，系统自动将该标的强制标记为 `降级观望`。
2. **夏/冬令时自动对齐美东 08:30**：
   - GitHub Actions 配置 `12:30 UTC`（夏令时）与 `13:30 UTC`（冬令时）双 Cron，脚本内校验 `America/New_York` 窗口与 NYSE 休市日历，全年精准只跑一次。
3. **零外部依赖**：纯 Node.js ESM 原生实现，无需 `npm install` 即可本地预览或在 GitHub Actions 运行。

## 5 分钟部署到 GitHub Pages（全自动每日运行）

1. 在 GitHub 创建一个新仓库，将本项目全部文件推送上去。
2. 打开仓库的 **Settings → Pages → Source**，选择 **GitHub Actions**。
3. 打开 **Settings → Secrets and variables → Actions**，按需添加以下 Secrets（全部可选，不填也能用内置量化引擎跑通）：
   - `GEMINI_API_KEY`（推荐，Google AI Studio 即可获取）或 `OPENAI_API_KEY`（支持 DeepSeek / OpenRouter，配合 `OPENAI_BASE_URL` 与 `OPENAI_MODEL`）。
   - 如需手机推送，可填写 `TELEGRAM_BOT_TOKEN` + `TELEGRAM_CHAT_ID`、或 `DISCORD_WEBHOOK_URL`、或 `RESEND_API_KEY` + `ALERT_EMAIL_TO`。
4. 进入仓库 **Actions → Daily US Pre-Market Radar → Run workflow** 手动触发一次，部署完成后即可获得你的专属永久网页地址。

## 自定义自选股

编辑 `config/watchlist.json` 中的 `watchlist` 数组即可将你关注的股票优先纳入每日对抗池。

## 本地运行与预览

```bash
# 1. 强制立即拉取真实美股行情并生成今日报告
node scripts/run-daily.mjs --force

# 2. 运行冒烟测试
node scripts/test-smoke.mjs

# 3. 启动本地静态网页预览 (http://localhost:4173)
node scripts/serve.mjs
```
