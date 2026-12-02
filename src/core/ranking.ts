import type { Evaluation, UnrankedReason } from "./evaluate";
import type { Ratio } from "./profit";
import type { Category, Metric } from "./types";

export const METRIC_LABEL: Record<Metric, string> = {
  margin_sale: "利益率順（売価基準）",
  profit: "見込利益額順",
  margin_cost: "仕入額に対する利益割合順",
  price: "店頭価格が安い順",
};

export interface Filters {
  profitableOnly: boolean;
  goalMetOnly: boolean;
  category: Category | null;
  conditionConfirmedOnly: boolean;
}

export const NO_FILTERS: Filters = {
  profitableOnly: false,
  goalMetOnly: false,
  category: null,
  conditionConfirmedOnly: false,
};

export interface RankedRow {
  ev: Evaluation;
  rank: number;
  /** 上位N件の強調。赤字・利益0円は購入候補として強調しない */
  highlight: "candidate" | "top_needs_check" | "top_but_not_profitable" | null;
}

export interface RankingResult {
  metric: Metric;
  ranked: RankedRow[];
  /** 相場不足などで順位を付けない商品と理由 */
  unranked: { ev: Evaluation; reasons: (UnrankedReason | "metric_not_computable")[] }[];
}

/** a/b と c/d の比較を BigInt で厳密に行う（分母は正） */
function cmpRatio(x: Ratio, y: Ratio): number {
  const l = BigInt(x.num) * BigInt(y.den);
  const r = BigInt(y.num) * BigInt(x.den);
  return l === r ? 0 : l > r ? 1 : -1;
}

function metricComputable(ev: Evaluation, metric: Metric): boolean {
  const bd = ev.breakdown;
  if (!bd || bd.profit === null) return false;
  switch (metric) {
    case "margin_sale":
      return bd.marginSale !== null;
    case "margin_cost":
      return bd.marginCost !== null; // C=0 は分母0で順位外
    case "profit":
      return true;
    case "price":
      return ev.priceYen !== null;
  }
}

function compare(a: Evaluation, b: Evaluation, metric: Metric): number {
  const A = a.breakdown!;
  const B = b.breakdown!;
  let c = 0;
  switch (metric) {
    case "margin_sale":
      c = cmpRatio(B.marginSale!, A.marginSale!);
      break;
    case "margin_cost":
      c = cmpRatio(B.marginCost!, A.marginCost!);
      break;
    case "profit":
      c = B.profit! - A.profit!;
      break;
    case "price":
      c = a.priceYen! - b.priceYen!;
      break;
  }
  if (c !== 0) return c;
  // 同率：見込利益額 → 有効比較件数 → 商品ID（安定化）
  if (B.profit! !== A.profit!) return B.profit! - A.profit!;
  const n = b.market.counts.validSold - a.market.counts.validSold;
  if (n !== 0) return n;
  return a.item.id < b.item.id ? -1 : a.item.id > b.item.id ? 1 : 0;
}

function passesFilters(ev: Evaluation, f: Filters): boolean {
  if (f.category && ev.item.category !== f.category) return false;
  if (f.conditionConfirmedOnly && !ev.flags.conditionConfirmed) return false;
  if (f.profitableOnly && !(ev.breakdown?.profit != null && ev.breakdown.profit >= 100)) return false;
  if (f.goalMetOnly && ev.goals?.overall !== "met") return false;
  return true;
}

/**
 * 一覧と写真の印は、この結果を共有する（同じ指標・同じフィルター・同じ順位）。
 * 全商品が同じシナリオ（低め／標準）で評価されていることを前提とする。
 */
export function rankItems(evs: readonly Evaluation[], metric: Metric, filters: Filters, highlightCount: number): RankingResult {
  const scenarios = new Set(evs.map((e) => e.scenario));
  if (scenarios.size > 1) throw new Error("売価シナリオが混在しています");

  const filtered = evs.filter((e) => passesFilters(e, filters));
  const unranked: RankingResult["unranked"] = [];
  const rankable: Evaluation[] = [];
  for (const ev of filtered) {
    if (ev.unranked.length) unranked.push({ ev, reasons: ev.unranked });
    else if (!metricComputable(ev, metric)) unranked.push({ ev, reasons: ["metric_not_computable"] });
    else rankable.push(ev);
  }
  rankable.sort((a, b) => compare(a, b, metric));

  const ranked: RankedRow[] = rankable.map((ev, i) => {
    const rank = i + 1;
    let highlight: RankedRow["highlight"] = null;
    if (rank <= highlightCount) {
      const profitable = ev.breakdown!.profit! >= 100;
      highlight = !profitable ? "top_but_not_profitable" : ev.verdict === "needs_check" ? "top_needs_check" : "candidate";
    }
    return { ev, rank, highlight };
  });
  unranked.sort((a, b) => a.ev.item.number - b.ev.item.number);
  return { metric, ranked, unranked };
}
