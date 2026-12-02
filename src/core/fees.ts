import { BP_ONE, ceilDiv, floorDiv, type Bp, type Sen } from "./money";

export type FeeRounding = "ceil" | "floor" | "round";

/**
 * 販売先の手数料規則。料率は設定として保存し変更できる（仕様書9節）。
 * rounding が公式確認済みでない場合は、見積用の規則であることを示す。
 */
export interface FeeRule {
  channel: string; // 例 "mercari"
  label: string; // 例 "メルカリ 販売手数料"
  rateBp: Bp; // 10％ = 1000
  rounding: FeeRounding;
  roundingConfirmed: boolean; // 公式の端数処理を確認済みか
  checkedOn: string; // 料率を確認した日 YYYY-MM-DD
  sourceUrl?: string;
  /** 追加販売手数料（利用する機能がある場合） */
  extraRateBp?: Bp;
}

export const MERCARI_DEFAULT: FeeRule = {
  channel: "mercari",
  label: "メルカリ 販売手数料",
  rateBp: 1000,
  rounding: "ceil",
  roundingConfirmed: false,
  checkedOn: "2026-12-02",
  sourceUrl: "https://help.jp.mercari.com/guide/articles/65/",
};

/** 売価 S（銭、ただし通常は整数円）に対する手数料（銭）。結果は1円単位に丸める */
export function calcFee(salePrice: Sen, rule: FeeRule): Sen {
  const rate = rule.rateBp + (rule.extraRateBp ?? 0);
  // 手数料[円] = S[円] × rate / 10000 を 1円単位に丸める
  // S[銭] × rate / (10000 × 100) 円
  const num = salePrice * rate;
  const den = BP_ONE * 100;
  let feeYen: number;
  switch (rule.rounding) {
    case "ceil":
      feeYen = ceilDiv(num, den);
      break;
    case "floor":
      feeYen = floorDiv(num, den);
      break;
    case "round":
      feeYen = floorDiv(2 * num + den, 2 * den);
      break;
  }
  return feeYen * 100;
}
