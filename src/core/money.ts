/**
 * 金額の内部表現。
 *
 * 仕様書9節「金額は整数円または正確な十進数で計算する」に従い、
 * 内部では 1/100 円（銭）単位の整数で持つ。浮動小数点で円を持たない。
 * 率は 1/10000 単位（basis point）の整数で持つ。15.5％ = 1550bp。
 */

/** 1/100 円単位の整数 */
export type Sen = number;
/** 1/10000 単位の整数。10％ = 1000 */
export type Bp = number;

export const SEN_PER_YEN = 100;
export const BP_ONE = 10000;

export function yen(v: number): Sen {
  if (!Number.isInteger(v)) throw new Error(`円は整数で指定してください: ${v}`);
  return v * SEN_PER_YEN;
}

/** 小数を含む円（例 0.5 円）を銭に変換。銭未満の端数は許さない */
export function yenDecimal(v: number): Sen {
  const s = Math.round(v * SEN_PER_YEN);
  if (Math.abs(s / SEN_PER_YEN - v) > 1e-9) throw new Error(`1銭未満の端数は扱えません: ${v}`);
  return s;
}

/** 数学的な床関数での整数除算（負数でも -∞ 方向に丸める） */
export function floorDiv(a: number, b: number): number {
  if (b === 0) throw new Error("0 で除算");
  if (!Number.isSafeInteger(a) || !Number.isSafeInteger(b)) {
    throw new Error(`安全な整数範囲を超えました: ${a} / ${b}`);
  }
  const q = Math.trunc(a / b);
  return q * b > a === b > 0 && q * b !== a ? q - 1 : q;
}

export function ceilDiv(a: number, b: number): number {
  return -floorDiv(-a, b);
}

/** 銭 → 円（床関数）。仕入価格の上限など「1円単位の最大値」を求めるときに使う */
export function floorYen(s: Sen): number {
  return floorDiv(s, SEN_PER_YEN);
}

/** 表示用。丸め前の値で判定し、表示だけここで整える */
export function formatYen(s: Sen): string {
  const neg = s < 0;
  const abs = Math.abs(s);
  const whole = Math.trunc(abs / SEN_PER_YEN);
  const frac = abs % SEN_PER_YEN;
  const body = whole.toLocaleString("ja-JP") + (frac ? "." + String(frac).padStart(2, "0").replace(/0$/, "") : "");
  return (neg ? "−" : "") + body + "円";
}

/** 比率 num/den を百分率で表示（表示専用の丸め） */
export function formatRatio(num: number, den: number, digits = 2): string {
  const v = (num / den) * 100;
  return (v < 0 ? "−" : "") + Math.abs(v).toFixed(digits) + "％";
}

/** 百分率の入力（例 "15.5"）を bp に変換。小数第2位まで */
export function percentToBp(p: number): Bp {
  const bp = Math.round(p * 100);
  if (Math.abs(bp / 100 - p) > 1e-9) throw new Error(`率は小数第2位まで: ${p}`);
  return bp;
}
