import { describe, expect, it } from "vitest";
import { evaluateItem } from "../src/core/evaluate";
import { MERCARI_DEFAULT, calcFee } from "../src/core/fees";
import { buildMarket } from "../src/core/market";
import { floorDiv, formatRatio, yen, yenDecimal } from "../src/core/money";
import { computeLimits, computeProfit, evaluateGoals, gapText } from "../src/core/profit";
import { NO_FILTERS, rankItems } from "../src/core/ranking";
import { median, p25 } from "../src/core/stats";
import { NOW, comps, item, settings } from "./helpers";

const noGoals = { minProfit: null, minMarginSale: null, minMarginCost: null, budget: null };

describe("基本関数", () => {
  it("floorDiv は負数も -∞ 方向", () => {
    expect(floorDiv(-7, 2)).toBe(-4);
    expect(floorDiv(7, -2)).toBe(-4);
    expect(floorDiv(-7, -2)).toBe(3);
    expect(floorDiv(7, 2)).toBe(3);
  });
  it("手数料10％ 切り上げ（見積規則）", () => {
    expect(calcFee(yen(10000), MERCARI_DEFAULT)).toBe(yen(1000));
    expect(calcFee(yen(1234), MERCARI_DEFAULT)).toBe(yen(124));
  });
});

describe("仕様書16節 分位点", () => {
  it("8000〜12000 の5件で中央値10000、25パーセンタイル9000", () => {
    const p = [12000, 8000, 10000, 9000, 11000];
    expect(median(p)).toBe(10000);
    expect(p25(p)).toBe(9000);
  });
  it("線形補間と1円未満切り捨て", () => {
    // n=4, q=0.25 → h=0.75 → 1000 + (2001-1000)*0.75 = 1750.75 → 1750
    expect(p25([1000, 2001, 3000, 4000])).toBe(1750);
  });
});

describe("仕様書10節 計算例", () => {
  const bd = computeProfit(yen(10000), yen(6600), yen(850), MERCARI_DEFAULT);
  it("仕入れ以外の販売経費 1,850円、見込利益 1,550円", () => {
    expect(bd.fee + bd.otherCosts).toBe(yen(1850));
    expect(bd.profit).toBe(yen(1550));
  });
  it("上限：赤字なし 8,150 / 1円以上 8,149 / 利益2,000円 6,150", () => {
    const l = computeLimits(bd, { ...noGoals, minProfit: yen(2000) });
    expect(l.breakEven.yen).toBe(8150);
    expect(l.plusOne.yen).toBe(8149);
    expect(l.desired!.yen).toBe(6150);
    expect(gapText(l.desired!, 6600)).toBe("あと450円安ければ条件内");
  });
});

describe("仕様書16節 受入例", () => {
  const s = settings();
  const A = item("A1", 10000, 6600, 750, 100, 0);
  const B = item("B2", 8000, 4000, 750, 100, 150);
  const C = item("C3", 15000, 11000, 850, 150, 500);
  const evs = [A, B, C].map((i) => evaluateItem(i, s, "low", NOW));

  it("見込利益・利益率", () => {
    expect(evs.map((e) => e.breakdown!.profit)).toEqual([yen(1550), yen(2200), yen(1000)]);
    expect(evs.map((e) => formatRatio(e.breakdown!.marginSale!.num, e.breakdown!.marginSale!.den))).toEqual(["15.50％", "27.50％", "6.67％"]);
    expect(evs.map((e) => formatRatio(e.breakdown!.marginCost!.num, e.breakdown!.marginCost!.den))).toEqual(["23.48％", "55.00％", "9.09％"]);
  });
  it("売価基準利益率の順位は B, A, C", () => {
    const r = rankItems(evs, "margin_sale", NO_FILTERS, 3);
    expect(r.ranked.map((x) => x.ev.item.id)).toEqual(["B2", "A1", "C3"]);
  });
  it("希望利益2,000円の上限 A 6,150 / B 4,200 / C 10,000", () => {
    const g = { ...noGoals, minProfit: yen(2000) };
    expect(evs.map((e) => computeLimits(e.breakdown!, g).desired!.yen)).toEqual([6150, 4200, 10000]);
  });
  it("A を 8,150 / 8,149 / 8,151 円で仕入れると 0 / 1 / −1 円", () => {
    for (const [c, p] of [[8150, 0], [8149, 1], [8151, -1]] as const) {
      expect(computeProfit(yen(10000), yen(c), yen(850), MERCARI_DEFAULT).profit).toBe(yen(p));
    }
  });
  it("B が 8,150.5 円のとき 赤字なし 8,150、1円以上 8,149。8,150円仕入れの利益0.5円を丸めない", () => {
    const bd = computeProfit(yen(10000), yen(8150), yenDecimal(849.5), MERCARI_DEFAULT);
    expect(bd.b).toBe(yenDecimal(8150.5));
    const l = computeLimits(bd, noGoals);
    expect(l.breakEven.yen).toBe(8150);
    expect(l.plusOne.yen).toBe(8149);
    expect(bd.profit).toBe(50); // 50銭 = 0.5円
  });
});

describe("希望条件と予算", () => {
  const bd = computeProfit(yen(10000), yen(6600), yen(850), MERCARI_DEFAULT);
  it("目標未設定なら希望上限は未設定", () => {
    expect(computeLimits(bd, noGoals).desired).toBeNull();
  });
  it("予算のみなら、黒字上限と予算の小さい方を別枠で表示し、希望上限にしない", () => {
    const l = computeLimits(bd, { ...noGoals, budget: yen(9000) });
    expect(l.desired).toBeNull();
    expect(l.budgetPlusOne!.yen).toBe(8149);
  });
  it("売価基準利益率 m=20％：floor(B − 0.2×S) = 6,150", () => {
    expect(computeLimits(bd, { ...noGoals, minMarginSale: 2000 }).byMarginSale!.yen).toBe(6150);
  });
  it("仕入額比 r=50％：floor(8150 ÷ 1.5) = 5,433", () => {
    expect(computeLimits(bd, { ...noGoals, minMarginCost: 5000 }).byMarginCost!.yen).toBe(5433);
  });
  it("複数目標と予算の最小値", () => {
    const l = computeLimits(bd, { minProfit: yen(2000), minMarginSale: 2000, minMarginCost: 5000, budget: yen(5000) });
    expect(l.desired!.yen).toBe(5000);
  });
  it("負の上限は「条件を満たす仕入価格なし」", () => {
    const l = computeLimits(bd, { ...noGoals, minProfit: yen(9000) });
    expect(l.desired!.yen).toBeLessThan(0);
    expect(gapText(l.desired!, 100)).toBe("条件を満たす仕入価格なし");
  });
  it("仕入価格0円で仕入額比の目標があると未評価（達成扱いにしない）", () => {
    const z = computeProfit(yen(10000), 0, yen(850), MERCARI_DEFAULT);
    expect(z.marginCost).toBeNull();
    expect(evaluateGoals(z, { ...noGoals, minMarginCost: 1000 }).overall).toBe("unevaluated");
  });
});

describe("相場の算出と順位外", () => {
  const s = settings();
  it("比較件数不足は順位外", () => {
    const ev = evaluateItem(item("X1", 10000, 5000, 750, 100, 0, { comparables: comps([10000, 10000, 10000, 10000]) }), s, "low", NOW);
    expect(ev.unranked).toContain("insufficient_comparables");
    expect(ev.breakdown).toBeNull();
  });
  it("販売中価格と売り切れを混ぜない、重複を除く、期間外を除く", () => {
    const list = [
      ...comps([8000, 9000, 10000, 11000, 12000]),
      ...comps([1, 2], { saleStatus: "on_sale", providerItemId: "s" }).map((c, i) => ({ ...c, providerItemId: `s${i}` })),
      { ...comps([99999])[0]!, providerItemId: "c0" }, // 重複
      { ...comps([50000])[0]!, providerItemId: "old", soldAt: "2026-01-01T00:00:00Z" },
    ];
    const m = buildMarket(list, { minComparables: 5, periodDays: 90, now: NOW });
    expect(m.sold.medianYen).toBe(10000);
    expect(m.sold.p25Yen).toBe(9000);
    expect(m.counts.duplicates).toBe(1);
    expect(m.counts.outOfPeriod).toBe(1);
    expect(m.counts.validOnSale).toBe(2);
    expect(m.periodLabel).toBe("直近90日");
  });
  it("販売日不明を含むと「直近90日」と表示しない", () => {
    const m = buildMarket(comps([1, 2, 3, 4, 5], { soldAt: null }), { minComparables: 5, periodDays: 90, now: NOW });
    expect(m.periodLabel).not.toContain("直近");
  });
  it("費用未設定（null）は0円にせず順位外", () => {
    const it0 = item("Y1", 10000, 5000, 750, 100, 0);
    it0.costs.shipping = { value: null, source: "none" };
    const ev = evaluateItem(it0, s, "low", NOW);
    expect(ev.unranked).toContain("cost_unknown");
  });
  it("店頭価格不明でも上限は出すが順位外", () => {
    const ev = evaluateItem(item("Z1", 10000, null, 750, 100, 0), s, "low", NOW);
    expect(ev.unranked).toEqual(["price_unknown"]);
    expect(ev.limits!.plusOne.yen).toBe(8149);
  });
  it("1位が赤字なら購入候補として強調しない", () => {
    const ev = evaluateItem(item("L1", 10000, 9000, 750, 100, 0), s, "low", NOW);
    const r = rankItems([ev], "margin_sale", NO_FILTERS, 3);
    expect(r.ranked[0]!.highlight).toBe("top_but_not_profitable");
    expect(ev.verdict).toBe("loss");
  });
  it("仕入価格0円は仕入額比順で順位外（無限大にしない）", () => {
    const ev = evaluateItem(item("F1", 10000, 0, 750, 100, 0), s, "low", NOW);
    const r = rankItems([ev], "margin_cost", NO_FILTERS, 3);
    expect(r.ranked).toHaveLength(0);
    expect(r.unranked[0]!.reasons).toEqual(["metric_not_computable"]);
  });
  it("シナリオ混在はエラー", () => {
    const a = evaluateItem(item("A1", 10000, 5000, 750, 100, 0), s, "low", NOW);
    const b = evaluateItem(item("B2", 10000, 5000, 750, 100, 0), s, "standard", NOW);
    expect(() => rankItems([a, b], "profit", NO_FILTERS, 3)).toThrow();
  });
});

describe("状態の食い違い", () => {
  it("状態を再確認の商品は上位でも購入候補の強調にしない", () => {
    const it0 = item("K1", 10000, 3000, 750, 100, 0);
    it0.condition.conflict = true;
    const ev = evaluateItem(it0, settings(), "low", NOW);
    expect(ev.verdict).toBe("needs_check");
    expect(rankItems([ev], "margin_sale", NO_FILTERS, 3).ranked[0]!.highlight).toBe("top_needs_check");
  });
});
