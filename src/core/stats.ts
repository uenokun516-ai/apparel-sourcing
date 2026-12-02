import { floorDiv } from "./money";

/**
 * 分位点（仕様書8節）。
 * 価格を昇順に並べ、0始まりの位置 h=(n−1)×q を使い隣接値を線形補間する。
 * 最終値は1円未満切り捨て。q は分数 num/den で受け取り、浮動小数を使わない。
 *
 * @param pricesYen 整数円の価格
 */
export function quantileYen(pricesYen: readonly number[], qNum: number, qDen: number): number {
  if (pricesYen.length === 0) throw new Error("価格が0件です");
  if (qNum < 0 || qNum > qDen) throw new Error("q は 0〜1");
  for (const p of pricesYen) if (!Number.isInteger(p)) throw new Error(`価格は整数円: ${p}`);
  const xs = [...pricesYen].sort((a, b) => a - b);
  const n = xs.length;
  const hNum = (n - 1) * qNum; // h = hNum / qDen
  const lo = Math.floor(hNum / qDen);
  const rem = hNum - lo * qDen;
  const xlo = xs[lo]!;
  if (rem === 0) return xlo;
  const xhi = xs[lo + 1]!;
  return floorDiv(xlo * qDen + (xhi - xlo) * rem, qDen);
}

export const median = (p: readonly number[]) => quantileYen(p, 1, 2);
export const p25 = (p: readonly number[]) => quantileYen(p, 1, 4);
