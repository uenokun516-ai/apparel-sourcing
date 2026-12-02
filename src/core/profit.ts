import { calcFee, type FeeRule } from "./fees";
import { BP_ONE, SEN_PER_YEN, floorDiv, floorYen, type Sen } from "./money";
import type { Goals, ItemCosts } from "./types";

/** 分数で持つ比率。表示時だけ小数にする */
export interface Ratio {
  num: number;
  den: number;
}

export interface CostTotal {
  status: "ok" | "unknown";
  total: Sen | null;
  unknownFields: (keyof ItemCosts)[];
  usesPreset: boolean;
}

const COST_KEYS: (keyof ItemCosts)[] = ["shipping", "packing", "repair", "other"];
export const COST_LABEL: Record<keyof ItemCosts, string> = {
  shipping: "送料",
  packing: "梱包費",
  repair: "清掃・補修費",
  other: "その他費用",
};

/** 未設定の費用を0円にしない（仕様書9節） */
export function sumCosts(costs: ItemCosts): CostTotal {
  const unknownFields = COST_KEYS.filter((k) => costs[k].value === null);
  const usesPreset = COST_KEYS.some((k) => costs[k].source === "preset");
  if (unknownFields.length) return { status: "unknown", total: null, unknownFields, usesPreset };
  const total = COST_KEYS.reduce((acc, k) => acc + (costs[k].value as Sen), 0);
  return { status: "ok", total, unknownFields: [], usesPreset };
}

export interface ProfitBreakdown {
  salePrice: Sen; // S
  fee: Sen; // F(S)
  otherCosts: Sen; // K
  /** B = S − F(S) − K。仕入れ以外を差し引いた残り */
  b: Sen;
  purchase: Sen | null; // C
  profit: Sen | null; // P
  marginSale: Ratio | null; // P/S
  marginCost: Ratio | null; // P/C。C=0 なら算出不可
}

export function computeProfit(S: Sen, C: Sen | null, K: Sen, fee: FeeRule): ProfitBreakdown {
  const F = calcFee(S, fee);
  const b = S - F - K;
  const profit = C === null ? null : b - C;
  return {
    salePrice: S,
    fee: F,
    otherCosts: K,
    b,
    purchase: C,
    profit,
    marginSale: profit !== null && S > 0 ? { num: profit, den: S } : null,
    marginCost: profit !== null && C !== null && C > 0 ? { num: profit, den: C } : null,
  };
}

export interface Limit {
  /** 1円単位の最大仕入価格（税込）。負なら「条件を満たす仕入価格なし」 */
  yen: number;
  note?: string;
}

export interface Limits {
  breakEven: Limit; // floor(B)：見込利益0円以上
  plusOne: Limit; // floor(B−1)：見込利益1円以上（主表示）
  byProfit: Limit | null; // floor(B−G)
  byMarginSale: Limit | null; // floor(B−m×S)
  byMarginCost: Limit | null; // floor(B÷(1+r))
  byBudget: Limit | null;
  /** 利益目標（G/m/r）のいずれかがある場合のみ。目標と予算の最小値 */
  desired: Limit | null;
  /** 予算のみ設定時：黒字上限と予算の小さい方 */
  budgetPlusOne: Limit | null;
  goalsSet: boolean;
}

export function computeLimits(bd: ProfitBreakdown, goals: Goals): Limits {
  const { b, salePrice: S } = bd;
  const breakEven = { yen: floorYen(b) };
  const plusOne = { yen: floorYen(b - SEN_PER_YEN) };

  const byProfit = goals.minProfit !== null ? { yen: floorYen(b - goals.minProfit) } : null;
  // floor(B − m×S)：B,S は銭。m は bp。(B×10000 − m×S) / (10000×100) 円
  const byMarginSale =
    goals.minMarginSale !== null
      ? { yen: floorDiv(b * BP_ONE - goals.minMarginSale * S, BP_ONE * SEN_PER_YEN) }
      : null;
  let byMarginCost: Limit | null = null;
  if (goals.minMarginCost !== null) {
    const y = floorDiv(b * BP_ONE, (BP_ONE + goals.minMarginCost) * SEN_PER_YEN);
    byMarginCost = { yen: y };
    if (y < 1) byMarginCost.note = "正の仕入価格では仕入額比の条件を満たせません";
  }
  const byBudget = goals.budget !== null ? { yen: floorYen(goals.budget) } : null;

  const goalLimits = [byProfit, byMarginSale, byMarginCost].filter((x): x is Limit => x !== null);
  const goalsSet = goalLimits.length > 0;
  let desired: Limit | null = null;
  if (goalsSet) {
    const all = byBudget ? [...goalLimits, byBudget] : goalLimits;
    let min = all[0]!;
    for (const l of all) if (l.yen < min.yen) min = l;
    desired = { ...min };
    // 仕入額比の条件がある場合、上限が 1円未満なら正の仕入価格で満たせない
    // （0円仕入れでは仕入額比が未評価になるため、0円も条件達成とみなさない）
    if (byMarginCost && byMarginCost.yen < 1) desired = { yen: -1, note: byMarginCost.note };
  }
  const budgetPlusOne =
    !goalsSet && byBudget ? { yen: Math.min(plusOne.yen, byBudget.yen) } : null;

  return { breakEven, plusOne, byProfit, byMarginSale, byMarginCost, byBudget, desired, budgetPlusOne, goalsSet };
}

export type GoalCheck = "met" | "not_met" | "unevaluated";

export interface GoalEvaluation {
  overall: GoalCheck | "no_goals";
  profit: GoalCheck | null;
  marginSale: GoalCheck | null;
  marginCost: GoalCheck | null;
  budget: GoalCheck | null;
}

/** 現在（または試算）の仕入価格で、希望条件をすべて満たすか */
export function evaluateGoals(bd: ProfitBreakdown, goals: Goals): GoalEvaluation {
  const P = bd.profit;
  const C = bd.purchase;
  const S = bd.salePrice;
  if (P === null || C === null) {
    return { overall: "unevaluated", profit: null, marginSale: null, marginCost: null, budget: null };
  }
  const profit: GoalCheck | null = goals.minProfit === null ? null : P >= goals.minProfit ? "met" : "not_met";
  const marginSale: GoalCheck | null =
    goals.minMarginSale === null ? null : S > 0 && P * BP_ONE >= goals.minMarginSale * S ? "met" : "not_met";
  const marginCost: GoalCheck | null =
    goals.minMarginCost === null
      ? null
      : C > 0
        ? P * BP_ONE >= goals.minMarginCost * C
          ? "met"
          : "not_met"
        : "unevaluated"; // C=0 のときは未評価。達成扱いにしない
  const budget: GoalCheck | null = goals.budget === null ? null : C <= goals.budget ? "met" : "not_met";

  const goalChecks = [profit, marginSale, marginCost].filter((x): x is GoalCheck => x !== null);
  if (goalChecks.length === 0) return { overall: "no_goals", profit, marginSale, marginCost, budget };
  const all = budget ? [...goalChecks, budget] : goalChecks;
  const overall: GoalCheck = all.includes("not_met") ? "not_met" : all.includes("unevaluated") ? "unevaluated" : "met";
  return { overall, profit, marginSale, marginCost, budget };
}

/** 現在価格と上限の差（仕様書10節）。値引き可能と断定しない文言 */
export function gapText(limit: Limit, priceYen: number): string {
  if (limit.yen < 0) return "条件を満たす仕入価格なし";
  return priceYen <= limit.yen
    ? `上限まで残り${(limit.yen - priceYen).toLocaleString("ja-JP")}円`
    : `あと${(priceYen - limit.yen).toLocaleString("ja-JP")}円安ければ条件内`;
}
