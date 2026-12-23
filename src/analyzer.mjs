/**
 * Two-Stage Adversarial Analysis Engine + Risk Judge
 * Stage 1: Bull & Macro Strategist proposes opportunities & avoid list
 * Stage 2: Devil's Advocate (Red Team) aggressively challenges every thesis & macro view
 * Stage 3: Deterministic Risk Judge reconciles scores and auto-downgrades fragile picks
 */

import { callLLMJson, getConfiguredLLMInfo } from './llm.mjs';

function clamp(num, min, max) {
  return Math.max(min, Math.min(max, num));
}

function round(val, digits = 2) {
  return Math.round(val * 10 ** digits) / 10 ** digits;
}

/**
 * Deterministic Stage 3 Risk Judge.
 * Reconciles Bull Score vs Bear Rebuttal Severity.
 */
export function applyRiskJudge(stage1, stage2, candidateMap) {
  const macroRebuttal = stage2?.macroRebuttal || {
    bearCounterThesis: '反方提醒：盘前流动性较薄，需防开盘15分钟假突破与宏观利率波动冲击。',
    tailRisks: ['开盘跳空回补风险', 'VIX与美债收益率盘中异动'],
    macroRiskScore: 5
  };

  const oppRebuttals = new Map(
    (stage2?.opportunityRebuttals || []).map((r) => [r.symbol, r])
  );
  const avoidChallenges = new Map(
    (stage2?.avoidChallenges || []).map((c) => [c.symbol, c])
  );

  const opportunities = (stage1?.opportunities || []).map((opp) => {
    const snap = candidateMap.get(opp.symbol) || {};
    const bear = oppRebuttals.get(opp.symbol) || {
      symbol: opp.symbol,
      counterArgument: '反方提示：需警惕大盘拖累、获利盘兑现及量能无法持续的假突破风险。',
      invalidationCondition: `若跌破 $${opp.stopLoss || round((snap.price || 100) * 0.96)} 或放量跌破20日均线，多头逻辑失效。`,
      rebuttalSeverity: 6
    };

    const bullScore = clamp(Number(opp.bullScore) || 7, 1, 10);
    const rebuttalSeverity = clamp(Number(bear.rebuttalSeverity) || 6, 1, 10);
    const downgraded = rebuttalSeverity >= 8 || rebuttalSeverity > bullScore + 1;
    const netConviction = clamp(
      bullScore - Math.round((rebuttalSeverity - 5) * 0.7),
      1,
      10
    );

    let verdict = '轻仓试错 / 严守止损';
    if (downgraded) {
      verdict = '降级观望';
    } else if (bullScore >= 7 && rebuttalSeverity <= 6) {
      verdict = '谨慎关注';
    }

    return {
      symbol: opp.symbol,
      price: snap.price ?? null,
      changePct: snap.changePct ?? null,
      rvol: snap.rvol ?? null,
      rsi14: snap.rsi14 ?? null,
      macdEma52: snap.macdEma52 ? {
        signal: snap.macdEma52.signal,
        bias: snap.macdEma52.bias,
        ema52: snap.macdEma52.ema52,
        distToEma52Pct: snap.macdEma52.distToEma52Pct
      } : null,
      thesis: opp.thesis,
      catalysts: opp.catalysts || [],
      technicalSetup: opp.technicalSetup || '',
      entryZone: opp.entryZone || '',
      stopLoss: opp.stopLoss || '',
      targetZone: opp.targetZone || '',
      horizon: opp.horizon || '1-5个交易日',
      bullScore,
      bearRebuttal: {
        counterArgument: bear.counterArgument,
        invalidationCondition: bear.invalidationCondition,
        rebuttalSeverity
      },
      judge: {
        verdict,
        downgraded,
        netConviction,
        rationale: downgraded
          ? `反方质疑烈度高达 ${rebuttalSeverity}/10（超过多头把握度阈值），终审强制降级为观望，避免盲目追高。`
          : `多头评分 ${bullScore}/10 vs 反方质疑 ${rebuttalSeverity}/10，净确信度 ${netConviction}/10，可按风控区间跟踪。`
      }
    };
  });

  const avoidList = (stage1?.avoidList || []).map((av) => {
    const snap = candidateMap.get(av.symbol) || {};
    const challenge = avoidChallenges.get(av.symbol) || {
      symbol: av.symbol,
      counterRisk: '反方逆向提醒：空头拥挤或极度超卖时可能触发盘中暴力轧空反弹，切勿盲目追空。',
      bounceTrigger: '若放量收复前日高点或突发利好消息，短期看空逻辑失效。'
    };

    return {
      symbol: av.symbol,
      price: snap.price ?? null,
      changePct: snap.changePct ?? null,
      rvol: snap.rvol ?? null,
      rsi14: snap.rsi14 ?? null,
      macdEma52: snap.macdEma52 ? {
        signal: snap.macdEma52.signal,
        bias: snap.macdEma52.bias,
        ema52: snap.macdEma52.ema52,
        distToEma52Pct: snap.macdEma52.distToEma52Pct
      } : null,
      avoidReason: av.avoidReason,
      riskTags: av.riskTags || [],
      dangerLevel: clamp(Number(av.dangerLevel) || 7, 1, 10),
      devilsAdvocateChallenge: {
        counterRisk: challenge.counterRisk,
        bounceTrigger: challenge.bounceTrigger
      }
    };
  });

  return {
    macro: {
      regime: stage1?.macroSummary?.regime || 'Neutral',
      headline: stage1?.macroSummary?.headline || '美股盘前多空分歧，关注开盘量能与利率动向',
      bullThesis: stage1?.macroSummary?.bullThesis || '',
      keyDrivers: stage1?.macroSummary?.keyDrivers || [],
      bearCounterThesis: macroRebuttal.bearCounterThesis,
      tailRisks: macroRebuttal.tailRisks || [],
      macroRiskScore: clamp(Number(macroRebuttal.macroRiskScore) || 5, 1, 10)
    },
    opportunities,
    avoidList
  };
}

/**
 * Deterministic Quant-Adversarial Fallback Engine
 * Runs when no LLM API key is configured, generating real data-backed Chinese analysis + rebuttals.
 */
function runQuantFallback({ macroSnapshots, sectorSnapshots, candidates, newsMap }) {
  const spy = macroSnapshots.find((m) => m.symbol === 'SPY');
  const qqq = macroSnapshots.find((m) => m.symbol === 'QQQ');
  const vix = macroSnapshots.find((m) => m.symbol === '^VIX');
  const tnx = macroSnapshots.find((m) => m.symbol === '^TNX');

  const spyChg = spy?.changePct ?? 0;
  const qqqChg = qqq?.changePct ?? 0;
  const vixPrice = vix?.price ?? 18;

  let regime = 'Neutral';
  if (spyChg > 0.35 && qqqChg > 0.45 && vixPrice < 19) regime = 'Risk-On';
  else if (spyChg < -0.45 || vixPrice >= 22) regime = 'Risk-Off';

  const sortedSectors = [...sectorSnapshots].sort((a, b) => (b.changePct ?? 0) - (a.changePct ?? 0));
  const topSec = sortedSectors.slice(0, 2).map((s) => `${s.name}(${s.changePct > 0 ? '+' : ''}${s.changePct}%)`).join('、');
  const weakSec = sortedSectors.slice(-2).map((s) => `${s.name}(${s.changePct > 0 ? '+' : ''}${s.changePct}%)`).join('、');

  const oppCandidates = [...candidates]
    .sort((a, b) => b.opportunityScore - a.opportunityScore)
    .slice(0, 4);

  const oppSymbols = new Set(oppCandidates.map((c) => c.symbol));
  const avoidCandidates = [...candidates]
    .filter((c) => !oppSymbols.has(c.symbol))
    .sort((a, b) => b.riskScore - a.riskScore)
    .slice(0, 4);

  const stage1 = {
    macroSummary: {
      regime,
      headline: `当前处于 ${regime} 环境：SPY ${spyChg >= 0 ? '+' : ''}${spyChg}%，QQQ ${qqqChg >= 0 ? '+' : ''}${qqqChg}%，VIX ${vixPrice}`,
      bullThesis: `领涨板块为 ${topSec || '科技与金融'}；标普与纳指短期结构维持关键均线附近，具备结构性短线轮动机会。`,
      keyDrivers: [
        `领涨板块：${topSec || '暂无明显领涨'}`,
        `走弱板块：${weakSec || '暂无'}`,
        `10年期美债收益率：${tnx?.price ?? '--'}% | VIX 恐慌指数：${vixPrice}`
      ]
    },
    opportunities: oppCandidates.map((c) => {
      const headlines = newsMap.get(c.symbol) || [];
      const stop = round(c.sma20 ? Math.min(c.price * 0.96, c.sma20 * 0.985) : c.price * 0.955, 2);
      const target = round(c.price * 1.055, 2);
      const bullScore = clamp(Math.round(c.opportunityScore / 10), 5, 9);

      return {
        symbol: c.symbol,
        thesis: `${c.oppReasons.slice(0, 3).join('；') || '量化综合评分靠前'}。当前现价 $${c.price}，5日涨跌 ${c.fiveDayChangePct}%，量比 RVOL ${c.rvol}x。`,
        catalysts: headlines.length > 0 ? headlines.slice(0, 2) : ['量价结构与短期动量共振'],
        technicalSetup: `RSI(14)=${c.rsi14 ?? '--'} | SMA20=${c.sma20 ?? '--'} | SMA50=${c.sma50 ?? '--'}`,
        entryZone: `$${round(c.price * 0.99, 2)} - $${round(c.price * 1.008, 2)}`,
        stopLoss: `$${stop}`,
        targetZone: `$${round(c.price * 1.035, 2)} - $${target}`,
        horizon: '1-5个交易日',
        bullScore
      };
    }),
    avoidList: avoidCandidates.map((c) => {
      const dangerLevel = clamp(Math.round(c.riskScore / 10) + 1, 5, 10);
      return {
        symbol: c.symbol,
        avoidReason: `${c.riskReasons.slice(0, 3).join('；') || '短期风险评分较高，盈亏比欠佳'}。现价 $${c.price}，5日涨跌 ${c.fiveDayChangePct}%，RSI(14)=${c.rsi14 ?? '--'}。`,
        riskTags: c.riskReasons.slice(0, 3).length ? c.riskReasons.slice(0, 3) : ['高波动/结构走弱'],
        dangerLevel
      };
    })
  };

  const stage2 = {
    macroRebuttal: {
      bearCounterThesis:
        regime === 'Risk-On'
          ? `反方警告：当前偏乐观情绪可能低估了10年期美债收益率(${tnx?.price ?? '--'}%)与估值拥挤压力，一旦开盘后量能不济极易出现冲高回落。`
          : `反方提醒：在波动率未完全收敛(VIX=${vixPrice})前，任何盘前反弹都可能是空头回补而非趋势反转，切忌重仓赌单边。`,
      tailRisks: [
        '美东开盘前30分钟流动性切换导致的假突破与扫损',
        `10年期美债收益率(${tnx?.price ?? '--'}%)及宏观突发消息对高估值科技股的估值压制`
      ],
      macroRiskScore: regime === 'Risk-Off' ? 8 : 6
    },
    opportunityRebuttals: oppCandidates.map((c) => {
      const risks = [];
      let severity = 5;
      if ((c.rsi14 ?? 50) > 66) {
        risks.push(`RSI(${c.rsi14})已接近超买区，短线追高极易遭遇获利盘抛压`);
        severity += 2;
      }
      if ((c.atrPct ?? 0) > 4.2) {
        risks.push(`日均波幅 ATR 高达 ${c.atrPct}%，盘中洗盘极容易触发常规止损`);
        severity += 1;
      }
      if (c.rvol < 1.0) {
        risks.push(`相对成交量 RVOL 仅 ${c.rvol}x，缺乏增量资金确认，谨防无量假突破`);
        severity += 2;
      }
      if (c.gapPct > 2.5) {
        risks.push(`盘前/开盘跳空幅度较大(+${c.gapPct}%)，短线盈亏比已被提前透支`);
        severity += 2;
      }
      if (c.macdEma52 && (c.macdEma52.signal === '高位回调预警' || !c.macdEma52.aboveEma52)) {
        risks.push(`MACD×EMA52 发出「${c.macdEma52.signal}」信号（距 EMA52 ${c.macdEma52.distToEma52Pct}%），趋势支撑尚不稳固`);
        severity += 1;
      }
      if (c.macdEma52?.divergence === '顶背离跌破确认' || c.macdEma52?.divergence === '顶部背离预警') {
        risks.push(`日线出现「${c.macdEma52.divergence}」，谨防向 EMA104 ($${c.macdEma52.ema104 ?? '--'}) 回踩`);
        severity += 2;
      }
      if (c.macdEma52?.rrToEma104 !== null && c.macdEma52?.rrToEma104 < 1.2) {
        risks.push(`距 EMA104 目标空间盈亏比仅 ${c.macdEma52.rrToEma104} (<1.2)，存在赢小亏大风险`);
        severity += 1;
      }
      if (risks.length === 0) {
        risks.push('若大盘开盘走弱或板块轮动切换，个股独立行情往往难以持续，需防范跟随回撤');
      }

      const stopRef = round(c.sma20 ? Math.min(c.price * 0.96, c.sma20 * 0.985) : c.price * 0.955, 2);
      return {
        symbol: c.symbol,
        counterArgument: `【反方拆台】${risks.join('；')}。`,
        invalidationCondition: `若有效跌破 $${stopRef} 且伴随 RVOL > 1.3x 放量下跌，则本轮短线多头假设彻底失效。`,
        rebuttalSeverity: clamp(severity, 4, 9)
      };
    }),
    avoidChallenges: avoidCandidates.map((c) => ({
      symbol: c.symbol,
      counterRisk:
        (c.rsi14 ?? 50) < 35
          ? `【反方逆向提醒】RSI(${c.rsi14})已严重超卖，空头拥挤度高，极易出现暴力技术性反抽或轧空，不建议此时盲目做空。`
          : `【反方逆向提醒】高波动/高争议标的往往伴随情绪化资金博弈，若有突发利好仍可能短线脉冲拉升，仅建议多头回避而非激进做空。`,
      bounceTrigger: `若放量突破近3日高点且站稳 $${c.sma20 ?? round(c.price * 1.03, 2)}，则短期避坑看空警报解除。`
    }))
  };

  return {
    engine: 'quant-fallback',
    engineLabel: '量化规则对抗引擎（未配置 LLM Key，自动使用真实行情指标生成多空对抗）',
    ...applyRiskJudge(stage1, stage2, new Map(candidates.map((c) => [c.symbol, c])))
  };
}

/**
 * Run full Two-Stage LLM Adversarial Analysis (or Quant Fallback if no API key).
 */
export async function runAdversarialAnalysis({
  dateStr,
  macroSnapshots,
  sectorSnapshots,
  candidates,
  macroNews,
  newsMap
}) {
  const llmInfo = getConfiguredLLMInfo();
  if (!llmInfo) {
    return runQuantFallback({ macroSnapshots, sectorSnapshots, candidates, newsMap });
  }

  const contextPayload = {
    date: dateStr,
    macro: macroSnapshots.map((m) => ({
      symbol: m.symbol,
      name: m.name,
      price: m.price,
      changePct: m.changePct,
      fiveDayChangePct: m.fiveDayChangePct
    })),
    sectors: sectorSnapshots.map((s) => ({
      symbol: s.symbol,
      name: s.name,
      changePct: s.changePct,
      fiveDayChangePct: s.fiveDayChangePct
    })),
    macroHeadlines: macroNews.map((n) => `[${n.source}] ${n.title}`),
    candidates: candidates.map((c) => ({
      symbol: c.symbol,
      price: c.price,
      changePct: c.changePct,
      fiveDayChangePct: c.fiveDayChangePct,
      gapPct: c.gapPct,
      rvol: c.rvol,
      rsi14: c.rsi14,
      atrPct: c.atrPct,
      sma20: c.sma20,
      sma50: c.sma50,
      distFromHigh52wPct: c.distFromHigh52wPct,
      opportunityScore: c.opportunityScore,
      riskScore: c.riskScore,
      oppReasons: c.oppReasons,
      riskReasons: c.riskReasons,
      headlines: newsMap.get(c.symbol) || []
    }))
  };

  try {
    // Stage 1: Bull & Macro Strategist
    const stage1System = `你是一位资深美股盘前短线策略师（多头与机会挖掘视角）。
请严格基于提供的真实美股盘前/最新行情数据、板块表现、技术指标与新闻，输出 JSON。
所有分析文本必须使用简体中文，股票代码保持英文。
JSON 结构必须严格如下：
{
  "macroSummary": {
    "regime": "Risk-On" | "Neutral" | "Risk-Off",
    "headline": "一句话概括今日大盘核心基调",
    "bullThesis": "多头与结构性机会的宏观逻辑（2-3句话）",
    "keyDrivers": ["驱动因素1", "驱动因素2", "驱动因素3"]
  },
  "opportunities": [
    {
      "symbol": "TICKER",
      "thesis": "推荐关注的核心逻辑（结合量价与催化）",
      "catalysts": ["催化1", "催化2"],
      "technicalSetup": "关键均线/RSI/RVOL技术形态",
      "entryZone": "$xxx - $xxx",
      "stopLoss": "$xxx",
      "targetZone": "$xxx - $xxx",
      "horizon": "1-3个交易日",
      "bullScore": 7
    }
  ],
  "avoidList": [
    {
      "symbol": "TICKER",
      "avoidReason": "为什么今天不应该碰这只股票（过热/破位/高波动陷阱等）",
      "riskTags": ["标签1", "标签2"],
      "dangerLevel": 8
    }
  ]
}
要求：opportunities 选 3-5 只，avoidList 选 3-5 只，且两者股票代码不能重叠，必须全部来自 candidates 列表。`;

    const stage1 = await callLLMJson({
      systemPrompt: stage1System,
      userPrompt: JSON.stringify(contextPayload),
      temperature: 0.25
    });

    // Stage 2: Independent Devil's Advocate / Red Team
    const stage2System = `你是一位极其严苛、专门挑刺的独立风控官（Devil's Advocate / 空头红队）。
你的唯一职责是：**反对策略师的所有结论，防止盲目推荐**。绝不允许顺从或敷衍！
你必须：
1. 质疑宏观判断的盲点与尾部风险；
2. 对每一只被推荐的 opportunity 找出最致命的漏洞（如追高乖离率、假突破、套牢盘、业绩/利率风险、RVOL不足），给出 1-10 的质疑烈度 rebuttalSeverity（8分及以上表示极度危险，应强制降级观望），以及清晰的观点失效条件 invalidationCondition；
3. 对每一只 avoidList 股票提出“反方逆向提醒”（例如严重超卖后的暴力轧空反弹风险）。
所有内容使用简体中文。严格输出如下 JSON：
{
  "macroRebuttal": {
    "bearCounterThesis": "针对策略师宏观判断的尖锐反驳",
    "tailRisks": ["尾部风险1", "尾部风险2"],
    "macroRiskScore": 7
  },
  "opportunityRebuttals": [
    {
      "symbol": "TICKER",
      "counterArgument": "为什么这只机会股可能会翻车/成为多头陷阱",
      "invalidationCondition": "具体的价格或量能失效条件",
      "rebuttalSeverity": 7
    }
  ],
  "avoidChallenges": [
    {
      "symbol": "TICKER",
      "counterRisk": "反方逆向提醒（例如超卖轧空或消息反转风险）",
      "bounceTrigger": "看空失效的触发条件"
    }
  ]
}`;

    const stage2 = await callLLMJson({
      systemPrompt: stage2System,
      userPrompt: JSON.stringify({
        marketContext: contextPayload,
        strategistProposal: stage1
      }),
      temperature: 0.35
    });

    const candidateMap = new Map(candidates.map((c) => [c.symbol, c]));
    return {
      engine: llmInfo.provider,
      engineLabel: `AI 双阶段多空对抗 · ${llmInfo.label}`,
      ...applyRiskJudge(stage1, stage2, candidateMap)
    };
  } catch (err) {
    console.warn(`[Analyzer] LLM 调用失败 (${err.message})，自动降级为量化规则对抗引擎。`);
    return runQuantFallback({ macroSnapshots, sectorSnapshots, candidates, newsMap });
  }
}
