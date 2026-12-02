import { formatRatio, formatYen } from "./money";
import type { Evaluation } from "./evaluate";
import { intersects, type NormBox } from "./geometry";
import type { RankingResult } from "./ranking";
import type { ItemObservation, Metric, Photo } from "./types";

export type MarkStyle = "candidate" | "top_needs_check" | "top_loss" | "ranked" | "unranked";

export interface OverlayMark {
  itemId: string;
  number: number; // 固定の商品番号（順位で変えない）
  box: NormBox;
  rank: number | null;
  style: MarkStyle;
  /** 混雑時の短い表示 */
  shortLabel: string;
  /** 通常の表示（順位・指標・前提） */
  longLabel: string[];
  /** ラベルの置き場所（正規化座標の左上） */
  labelAt: { x: number; y: number; placement: "above" | "below" | "inside" };
  tagBox: NormBox | null;
  tagAmbiguous: boolean;
  assumptions: string[]; // 状態は設定値、試算、など。省略しない
}

export interface OverlayResult {
  marks: OverlayMark[];
  /** この写真で位置不明の商品（一覧で追加確認を案内） */
  missingPosition: number[];
  crowded: boolean;
}

const pad2 = (n: number) => String(n).padStart(2, "0");

function metricLabel(ev: Evaluation, metric: Metric): string {
  const bd = ev.breakdown!;
  switch (metric) {
    case "margin_sale":
      return `利益率${formatRatio(bd.marginSale!.num, bd.marginSale!.den, 1)}`;
    case "profit":
      return `利益${formatYen(bd.profit!)}`;
    case "margin_cost":
      return `仕入額比${formatRatio(bd.marginCost!.num, bd.marginCost!.den, 1)}`;
    case "price":
      return `${ev.priceYen!.toLocaleString("ja-JP")}円（価格が安い順）`;
  }
}

export interface LabelSize {
  w: number; // 正規化
  h: number;
}

function overlapArea(a: NormBox, b: NormBox): number {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? w * h : 0;
}

/**
 * ラベル配置。強調の強い印から順に置き、値札・置いたラベルを避け、
 * 他の商品本体はなるべく隠さない。画面外には出さない。
 */
export function layoutLabels(marks: OverlayMark[], size: (m: OverlayMark) => LabelSize): void {
  const tags = marks.map((m) => m.tagBox).filter((b): b is NormBox => !!b);
  const placed: NormBox[] = [];
  const prio = [...marks].sort((a, b) => STYLE_ORDER[b.style] - STYLE_ORDER[a.style] || a.number - b.number);
  for (const m of prio) {
    const { w, h } = size(m);
    const b = m.box;
    const xs = [b.x, b.x + b.w - w];
    const cands: { x: number; y: number; placement: OverlayMark["labelAt"]["placement"] }[] = [];
    for (const x of xs) {
      cands.push({ x, y: b.y - h, placement: "above" });
      cands.push({ x, y: b.y + b.h, placement: "below" });
      cands.push({ x, y: b.y, placement: "inside" });
      cands.push({ x, y: b.y + b.h - h, placement: "inside" });
    }
    let best = cands[0]!;
    let bestScore = Infinity;
    for (const c of cands) {
      const r = {
        x: Math.min(Math.max(c.x, 0), Math.max(0, 1 - w)),
        y: Math.min(Math.max(c.y, 0), Math.max(0, 1 - h)),
        w,
        h,
      };
      const moved = Math.abs(r.x - c.x) + Math.abs(r.y - c.y);
      let score = moved * 5;
      for (const t of tags) score += overlapArea(r, t) * 1000;
      for (const p of placed) score += overlapArea(r, p) * 1000;
      for (const o of marks) if (o !== m) score += overlapArea(r, o.box) * 30;
      if (c.placement === "inside") score += 0.002; // 同点なら外側を優先
      if (score < bestScore) {
        bestScore = score;
        best = { ...c, x: r.x, y: r.y };
      }
    }
    m.labelAt = best;
    placed.push({ x: best.x, y: best.y, w, h });
  }
}

const STYLE_ORDER: Record<MarkStyle, number> = { unranked: 0, ranked: 1, top_loss: 2, top_needs_check: 3, candidate: 4 };

/** 文字数からのラベル寸法の目安（UIは実寸に近い関数を渡せる） */
export function estimateLabelSize(m: OverlayMark, crowded: boolean, aspect: number): LabelSize {
  const lines = crowded ? [m.shortLabel] : m.longLabel;
  const em = 0.028; // 画像の短辺に対する文字サイズ
  const chars = Math.max(...lines.map((l) => [...l].reduce((a, ch) => a + (/[\x20-\x7e]/.test(ch) ? 0.6 : 1), 0)));
  const hShort = Math.min(1, aspect); // 短辺/高さ
  const wShort = Math.min(1, 1 / aspect); // 短辺/幅
  return { w: (chars + 0.6) * em * wShort, h: (1.25 + (lines.length - 1) * 1.05) * em * hShort };
}

/**
 * 一覧と同じ RankingResult から写真上の印を作る。
 * フィルターで外れた商品は枠だけ（順位なし）にする。
 */
export function computeOverlay(
  photo: Photo,
  observations: readonly ItemObservation[],
  evaluations: readonly Evaluation[],
  ranking: RankingResult,
  opts: { crowdThreshold?: number } = {},
): OverlayResult {
  const evById = new Map(evaluations.map((e) => [e.item.id, e]));
  const rankById = new Map(ranking.ranked.map((r) => [r.ev.item.id, r]));
  const obs = observations.filter((o) => o.photoId === photo.id);

  // 画像バージョンが違う座標は使わない（再撮影・再生成で位置がずれるため）
  const usable = obs.filter((o) => o.imageVersion === photo.version && o.region !== null);
  const missingPosition = obs
    .filter((o) => !(o.imageVersion === photo.version && o.region !== null))
    .map((o) => evById.get(o.itemId)?.item.number)
    .filter((n): n is number => n !== undefined);

  const crowded =
    usable.length > (opts.crowdThreshold ?? 8) || usable.some((o) => o.region!.w < 0.08 || o.region!.h < 0.08);

  const marks: OverlayMark[] = [];
  for (const o of usable) {
    const ev = evById.get(o.itemId);
    if (!ev) continue;
    const row = rankById.get(o.itemId);
    const box = o.region!;
    let style: MarkStyle = "unranked";
    if (row) {
      style =
        row.highlight === "candidate"
          ? "candidate"
          : row.highlight === "top_needs_check"
            ? "top_needs_check"
            : row.highlight === "top_but_not_profitable"
              ? "top_loss"
              : "ranked";
    }
    const assumptions: string[] = [];
    // 写真上では短く。ただし前提は省略しない
    if (ev.flags.demo) assumptions.push("デモ");
    const preset = [ev.flags.conditionIsDefault && "状態", ev.flags.costUsesPreset && "費用"].filter(Boolean).join("・");
    if (preset) assumptions.push(`${preset}は設定値`);
    if (ev.flags.conditionConflict) assumptions.push("状態を再確認");
    if (ev.flags.referenceMarket) assumptions.push("参考利益");
    if (ev.isTrial) assumptions.push("試算");

    const no = `No.${pad2(ev.item.number)}`;
    let longLabel: string[];
    if (row && row.highlight) {
      const head =
        style === "top_loss" ? `${row.rank}位・${ev.breakdown!.profit! < 0 ? "赤字" : "利益0円"}` : style === "top_needs_check" ? `${row.rank}位・要確認` : `${row.rank}位`;
      longLabel = [`${no} ${head}`, metricLabel(ev, ranking.metric), assumptions.join(" / ")];
    } else if (row) {
      longLabel = [`${no} ${row.rank}位`];
    } else {
      longLabel = [no];
    }
    const shortLabel = row && row.highlight ? `${pad2(ev.item.number)}:${row.rank}位` : pad2(ev.item.number);

    marks.push({
      itemId: o.itemId,
      number: ev.item.number,
      box,
      rank: row?.rank ?? null,
      style,
      shortLabel,
      longLabel: longLabel.filter(Boolean),
      labelAt: { x: box.x, y: box.y, placement: "inside" },
      tagBox: o.tag?.region ?? null,
      tagAmbiguous: o.tag?.status === "ambiguous",
      assumptions,
    });
  }
  const aspect = photo.width / photo.height;
  layoutLabels(marks, (m) => estimateLabelSize(m, crowded || !m.rank || m.longLabel.length === 1, aspect));
  // 強調する印を上に描く
  marks.sort((a, b) => STYLE_ORDER[a.style] - STYLE_ORDER[b.style] || a.number - b.number);
  return { marks, missingPosition, crowded };
}

/**
 * 再解析の結果を既存の観測に統合する。
 * ユーザーが修正した領域・値札の対応は無断で上書きしない（仕様書5節）。
 */
export function mergeReanalysis(existing: readonly ItemObservation[], incoming: readonly ItemObservation[]): ItemObservation[] {
  const key = (o: ItemObservation) => `${o.itemId}::${o.photoId}`;
  const byKey = new Map(existing.map((o) => [key(o), o]));
  const out = new Map(byKey);
  for (const n of incoming) {
    const old = byKey.get(key(n));
    if (!old) {
      out.set(key(n), n);
      continue;
    }
    const keepRegion = old.regionSource === "user" && old.imageVersion === n.imageVersion;
    const keepTag = old.tag?.source === "user" && old.imageVersion === n.imageVersion;
    out.set(key(n), {
      ...n,
      region: keepRegion ? old.region : n.region,
      regionSource: keepRegion ? "user" : n.regionSource,
      tag: keepTag ? old.tag : n.tag,
    });
  }
  return [...out.values()];
}
