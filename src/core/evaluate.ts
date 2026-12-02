import { buildMarket, type MarketResult } from "./market";
import { yen, type Sen } from "./money";
import {
  computeLimits,
  computeProfit,
  evaluateGoals,
  sumCosts,
  type CostTotal,
  type GoalEvaluation,
  type Limits,
  type ProfitBreakdown,
} from "./profit";
import type { Item, Scenario, Settings } from "./types";

export type UnrankedReason =
  | "updating"
  | "no_market_data"
  | "insufficient_comparables"
  | "cost_unknown"
  | "price_unknown";

export const UNRANKED_LABEL: Record<UnrankedReason, string> = {
  updating: "更新中",
  no_market_data: "相場取得不可",
  insufficient_comparables: "比較件数不足",
  cost_unknown: "費用不明",
  price_unknown: "店頭価格不明",
};

export type Verdict = "goal_met" | "profitable" | "loss" | "zero_profit" | "needs_check" | "on_hold";

export const VERDICT_LABEL: Record<Verdict, string> = {
  goal_met: "希望条件内",
  profitable: "黒字見込み",
  zero_profit: "利益0円",
  loss: "赤字",
  needs_check: "要確認",
  on_hold: "判定保留",
};

export interface Evaluation {
  item: Item;
  scenario: Scenario;
  market: MarketResult;
  costs: CostTotal;
  /** 使用した想定売価（円）。相場不成立なら null */
  salePriceYen: number | null;
  /** 現在価格（試算価格があればそれ） */
  priceYen: number | null;
  isTrial: boolean;
  breakdown: ProfitBreakdown | null;
  limits: Limits | null;
  goals: GoalEvaluation | null;
  /** 順位外の理由（空なら順位付け対象） */
  unranked: UnrankedReason[];
  verdict: Verdict;
  flags: {
    conditionIsDefault: boolean;
    conditionConflict: boolean;
    conditionConfirmed: boolean;
    costUsesPreset: boolean;
    /** 相場の市場と販売先が異なる（例：ヤフオク相場でメルカリ販売） */
    referenceMarket: boolean;
    demo: boolean;
  };
}

export function evaluateItem(item: Item, settings: Settings, scenario: Scenario, now: Date): Evaluation {
  const market = buildMarket(item.comparables, {
    minComparables: settings.minComparables,
    periodDays: settings.periodDays,
    now,
  });
  const costs = sumCosts(item.costs);
  const priceYen = item.trialPriceYen ?? item.shelfPriceYen;
  const isTrial = item.trialPriceYen !== null;

  const unranked: UnrankedReason[] = [];
  if (item.updating) unranked.push("updating");
  if (market.status === "no_data") unranked.push("no_market_data");
  else if (market.status === "insufficient") unranked.push("insufficient_comparables");
  if (costs.status === "unknown") unranked.push("cost_unknown");
  if (priceYen === null) unranked.push("price_unknown");

  const salePriceYen =
    market.status === "ok" ? (scenario === "low" ? market.sold.p25Yen : market.sold.medianYen) : null;

  let breakdown: ProfitBreakdown | null = null;
  let limits: Limits | null = null;
  let goals: GoalEvaluation | null = null;
  if (salePriceYen !== null && costs.total !== null) {
    const C: Sen | null = priceYen === null ? null : yen(priceYen);
    breakdown = computeProfit(yen(salePriceYen), C, costs.total, settings.fee);
    // 店頭価格が不明でも、売価と費用がそろえば上限は出せる
    limits = computeLimits(breakdown, settings.goals);
    goals = evaluateGoals(breakdown, settings.goals);
  }

  const flags = {
    conditionIsDefault: item.condition.source === "default_setting",
    conditionConflict: item.condition.conflict,
    conditionConfirmed: item.condition.confirmed,
    costUsesPreset: costs.usesPreset,
    referenceMarket: item.marketSource !== null && item.marketSource.market !== settings.saleMarket,
    demo: item.isDemo,
  };

  let verdict: Verdict;
  if (unranked.length || !breakdown || breakdown.profit === null) verdict = "on_hold";
  else if (breakdown.profit < 0) verdict = "loss";
  else if (breakdown.profit < 100) verdict = "zero_profit"; // 1円未満の利益（0円〜0.99円）
  else if (flags.conditionConflict) verdict = "needs_check";
  else if (goals?.overall === "met") verdict = "goal_met";
  else verdict = "profitable";

  return { item, scenario, market, costs, salePriceYen, priceYen, isTrial, breakdown, limits, goals, unranked, verdict, flags };
}
