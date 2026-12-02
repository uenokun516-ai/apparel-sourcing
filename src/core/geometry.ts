/**
 * 写真上の座標（仕様書12節）。
 *
 * 商品領域は「向きを正規化した基準画像」に対する 0〜1 の正規化座標と画像バージョンで保存する。
 * 画像AIが縮小・回転・切り抜きした解析用画像の座標を返す場合は、
 * その変換を記録しておき、ここで基準座標へ戻す。
 */

export interface NormBox {
  x: number; // 左上 0〜1
  y: number;
  w: number;
  h: number;
}

export type Rotation = 0 | 90 | 180 | 270; // 時計回り

/** 基準画像 → 解析用画像 の変換記録 */
export interface AnalysisTransform {
  baseWidth: number; // 基準画像（向き正規化後）の幅 px
  baseHeight: number;
  crop: { x: number; y: number; w: number; h: number }; // 基準画像上の切り抜き px
  scaledWidth: number; // 切り抜き後に縮小した幅（回転前）
  scaledHeight: number;
  rotate: Rotation; // 縮小後に時計回りに回転
}

/** 解析用画像のピクセル座標の点を、基準画像の正規化座標へ */
export function analysisPointToBase(t: AnalysisTransform, u: number, v: number): { x: number; y: number } {
  const sw = t.scaledWidth;
  const sh = t.scaledHeight;
  let x: number;
  let y: number;
  switch (t.rotate) {
    case 0:
      x = u;
      y = v;
      break;
    case 90: // 前向き (x,y)→(sh−y, x)
      x = v;
      y = sh - u;
      break;
    case 180:
      x = sw - u;
      y = sh - v;
      break;
    case 270: // 前向き (x,y)→(y, sw−x)
      x = sw - v;
      y = u;
      break;
  }
  const bx = t.crop.x + (x * t.crop.w) / sw;
  const by = t.crop.y + (y * t.crop.h) / sh;
  return { x: bx / t.baseWidth, y: by / t.baseHeight };
}

/** 解析用画像上の矩形（px）を、基準画像の正規化矩形へ */
export function analysisBoxToBase(
  t: AnalysisTransform,
  box: { x: number; y: number; w: number; h: number },
): NormBox {
  const a = analysisPointToBase(t, box.x, box.y);
  const b = analysisPointToBase(t, box.x + box.w, box.y + box.h);
  const x0 = Math.min(a.x, b.x);
  const y0 = Math.min(a.y, b.y);
  return clampBox({ x: x0, y: y0, w: Math.abs(b.x - a.x), h: Math.abs(b.y - a.y) });
}

export function clampBox(b: NormBox): NormBox {
  const x = Math.min(Math.max(b.x, 0), 1);
  const y = Math.min(Math.max(b.y, 0), 1);
  return { x, y, w: Math.min(Math.max(b.w, 0), 1 - x), h: Math.min(Math.max(b.h, 0), 1 - y) };
}

export function center(b: NormBox): { x: number; y: number } {
  return { x: b.x + b.w / 2, y: b.y + b.h / 2 };
}

export function intersects(a: NormBox, b: NormBox): boolean {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}
