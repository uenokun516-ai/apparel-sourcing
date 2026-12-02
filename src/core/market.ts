import { median, p25 } from "./stats";
import type { Comparable } from "./types";

export interface PriceSetSummary {
  count: number;
  medianYen: number | null;
  p25Yen: number | null;
  minYen: number | null;
  maxYen: number | null;
}

export interface MarketResult {
  status: "ok" | "insufficient" | "no_data";
  /** 有効な売り切れ参考価格（同一モデル相当、除外なし、期間内） */
  sold: PriceSetSummary;
  /** 販売中価格。売り切れと混ぜず参考表示のみ */
  onSale: PriceSetSummary;
  periodLabel: string;
  counts: {
    input: number;
    duplicates: number;
    excluded: number;
    outOfPeriod: number;
    similarOnly: number; // 条件の近い商品（参考欄）
    insufficientMatch: number;
    validSold: number;
    validOnSale: number;
  };
  exclusions: { providerItemId: string; reason: string }[];
  minRequired: number;
}

function summarize(prices: number[]): PriceSetSummary {
  if (prices.length === 0) return { count: 0, medianYen: null, p25Yen: null, minYen: null, maxYen: null };
  return {
    count: prices.length,
    medianYen: median(prices),
    p25Yen: p25(prices),
    minYen: Math.min(...prices),
    maxYen: Math.max(...prices),
  };
}

const DAY_MS = 86_400_000;

export function buildMarket(
  comps: readonly Comparable[],
  opts: { minComparables: number; periodDays: number; now: Date },
): MarketResult {
  const seen = new Set<string>();
  const exclusions: MarketResult["exclusions"] = [];
  let duplicates = 0;
  let excluded = 0;
  let outOfPeriod = 0;
  let similarOnly = 0;
  let insufficientMatch = 0;
  let soldDateUnknown = 0;
  const sold: number[] = [];
  const onSale: number[] = [];

  for (const c of comps) {
    const key = `${c.provider}::${c.providerItemId}`;
    if (seen.has(key)) {
      duplicates++;
      continue;
    }
    seen.add(key);

    if (c.excluded) {
      excluded++;
      exclusions.push({ providerItemId: c.providerItemId, reason: c.excluded.reason });
      continue;
    }
    if (c.matchLevel === "similar") {
      similarOnly++;
      continue;
    }
    if (c.matchLevel === "insufficient") {
      insufficientMatch++;
      continue;
    }
    if (!Number.isInteger(c.priceYen) || c.priceYen <= 0) {
      excluded++;
      exclusions.push({ providerItemId: c.providerItemId, reason: "価格が不正" });
      continue;
    }

    if (c.saleStatus === "on_sale") {
      onSale.push(c.priceYen);
      continue;
    }

    if (c.soldAt) {
      const age = (opts.now.getTime() - new Date(c.soldAt).getTime()) / DAY_MS;
      if (age > opts.periodDays) {
        outOfPeriod++;
        continue;
      }
    } else {
      soldDateUnknown++;
    }
    sold.push(c.priceYen);
  }

  const soldSummary = summarize(sold);
  const periodLabel =
    sold.length === 0
      ? "―"
      : soldDateUnknown > 0
        ? `販売時期未確認を含む（${soldDateUnknown}件）`
        : `直近${opts.periodDays}日`;

  const status: MarketResult["status"] =
    comps.length === 0 ? "no_data" : sold.length >= opts.minComparables ? "ok" : "insufficient";

  return {
    status,
    sold: soldSummary,
    onSale: summarize(onSale),
    periodLabel,
    counts: {
      input: comps.length,
      duplicates,
      excluded,
      outOfPeriod,
      similarOnly,
      insufficientMatch,
      validSold: sold.length,
      validOnSale: onSale.length,
    },
    exclusions,
    minRequired: opts.minComparables,
  };
}
