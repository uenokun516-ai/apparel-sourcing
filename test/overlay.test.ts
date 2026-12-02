import { describe, expect, it } from "vitest";
import { evaluateItem } from "../src/core/evaluate";
import { analysisBoxToBase, type AnalysisTransform } from "../src/core/geometry";
import { computeOverlay, mergeReanalysis } from "../src/core/overlay";
import { NO_FILTERS, rankItems } from "../src/core/ranking";
import type { ItemObservation, Photo } from "../src/core/types";
import { NOW, item, settings } from "./helpers";

const close = (a: number, b: number) => expect(Math.abs(a - b)).toBeLessThan(1e-9);

describe("座標変換：解析用画像 → 基準画像の正規化座標", () => {
  const base = { baseWidth: 4000, baseHeight: 3000, crop: { x: 1000, y: 500, w: 2000, h: 1000 }, scaledWidth: 1000, scaledHeight: 500 };
  // 基準画像上の領域 (1200,700)-(1600,900) は、切り抜き・1/2縮小後に (100,100)-(300,200)
  const expected = { x: 1200 / 4000, y: 700 / 3000, w: 400 / 4000, h: 200 / 3000 };
  const cases: [AnalysisTransform["rotate"], { x: number; y: number; w: number; h: number }][] = [
    [0, { x: 100, y: 100, w: 200, h: 100 }],
    // 90°時計回り：(x,y)→(500−y, x)。(100,100)-(300,200) → x:300..400, y:100..300
    [90, { x: 300, y: 100, w: 100, h: 200 }],
    // 180°：(x,y)→(1000−x, 500−y) → x:700..900, y:300..400
    [180, { x: 700, y: 300, w: 200, h: 100 }],
    // 270°：(x,y)→(y, 1000−x) → x:100..200, y:700..900
    [270, { x: 100, y: 700, w: 100, h: 200 }],
  ];
  for (const [rotate, box] of cases) {
    it(`回転 ${rotate}°`, () => {
      const b = analysisBoxToBase({ ...base, rotate }, box);
      close(b.x, expected.x);
      close(b.y, expected.y);
      close(b.w, expected.w);
      close(b.h, expected.h);
    });
  }
});

const shelf: Photo = { id: "p1", label: "棚", src: "", width: 1600, height: 1000, version: 1, kind: "shelf", isDemo: true };
const closeup: Photo = { id: "p2", label: "接写", src: "", width: 1000, height: 1000, version: 1, kind: "closeup", isDemo: true };

function obs(itemId: string, photoId: string, x: number, y: number, over: Partial<ItemObservation> = {}): ItemObservation {
  return { itemId, photoId, imageVersion: 1, region: { x, y, w: 0.2, h: 0.3 }, regionSource: "ai", tag: { region: { x, y: y + 0.31, w: 0.1, h: 0.05 }, source: "ai", status: "linked" }, ...over };
}

describe("写真上の印", () => {
  const s = settings();
  const items = [
    item("A1", 10000, 6600, 750, 100, 0),
    item("B2", 8000, 4000, 750, 100, 150),
    item("C3", 15000, 11000, 850, 150, 500),
    item("D4", 10000, 9900, 750, 100, 0), // 赤字
  ];
  const evs = items.map((i) => evaluateItem(i, s, "low", NOW));
  const observations = [
    obs("A1", "p1", 0.05, 0.2),
    obs("B2", "p1", 0.3, 0.2),
    obs("C3", "p1", 0.55, 0.2),
    obs("D4", "p1", 0.78, 0.2, { region: null }),
    obs("B2", "p2", 0.1, 0.1, { region: { x: 0.1, y: 0.1, w: 0.8, h: 0.8 } }), // 接写は別の座標
  ];

  it("一覧と同じ順位、番号は固定、上位の印", () => {
    const r = rankItems(evs, "margin_sale", NO_FILTERS, 2);
    const o = computeOverlay(shelf, observations, evs, r);
    const byId = Object.fromEntries(o.marks.map((m) => [m.itemId, m]));
    expect(byId.B2!.rank).toBe(1);
    expect(byId.B2!.number).toBe(2);
    expect(byId.B2!.style).toBe("candidate");
    expect(byId.A1!.style).toBe("candidate");
    expect(byId.C3!.style).toBe("ranked");
    expect(byId.B2!.longLabel.join(" ")).toContain("利益率27.5％");
    expect(byId.B2!.longLabel.join(" ")).toContain("状態は設定値");
  });

  it("位置不明は印を置かずに一覧で案内", () => {
    const r = rankItems(evs, "margin_sale", NO_FILTERS, 3);
    const o = computeOverlay(shelf, observations, evs, r);
    expect(o.marks.find((m) => m.itemId === "D4")).toBeUndefined();
    expect(o.missingPosition).toEqual([4]);
  });

  it("全景と接写で各写真の座標を使う", () => {
    const r = rankItems(evs, "margin_sale", NO_FILTERS, 3);
    const a = computeOverlay(shelf, observations, evs, r).marks.find((m) => m.itemId === "B2")!;
    const b = computeOverlay(closeup, observations, evs, r).marks.find((m) => m.itemId === "B2")!;
    expect(a.box.x).toBe(0.3);
    expect(b.box.x).toBe(0.1);
    expect(a.rank).toBe(b.rank);
  });

  it("指標を変えると写真の表示も変わる（利益額順）", () => {
    const r = rankItems(evs, "profit", NO_FILTERS, 1);
    const o = computeOverlay(shelf, observations, evs, r);
    const top = o.marks.find((m) => m.rank === 1)!;
    expect(top.itemId).toBe("B2");
    expect(top.longLabel.join(" ")).toContain("利益2,200円");
  });

  it("フィルター後の集合で順位を付ける", () => {
    const r = rankItems(evs, "margin_sale", { ...NO_FILTERS, category: "bag" }, 3);
    const o = computeOverlay(shelf, observations, evs, r);
    expect(o.marks.every((m) => m.rank === null)).toBe(true);
  });

  it("画像バージョンが違う座標は使わない", () => {
    const r = rankItems(evs, "margin_sale", NO_FILTERS, 3);
    const o = computeOverlay({ ...shelf, version: 2 }, observations, evs, r);
    expect(o.marks).toHaveLength(0);
  });

  it("ラベルは値札を隠さない位置を選ぶ", () => {
    const r = rankItems(evs, "margin_sale", NO_FILTERS, 3);
    const o = computeOverlay(shelf, observations, evs, r);
    const m = o.marks.find((x) => x.itemId === "B2")!;
    expect(m.labelAt.placement).toBe("above"); // 値札は下にある
  });
});

describe("再解析の統合", () => {
  it("ユーザーが修正した枠と値札の対応は上書きしない", () => {
    const user = obs("A1", "p1", 0.4, 0.4, { regionSource: "user", tag: { region: { x: 0, y: 0, w: 0.1, h: 0.1 }, source: "user", status: "linked" } });
    const ai = obs("A1", "p1", 0.05, 0.2);
    const merged = mergeReanalysis([user], [ai, obs("B2", "p1", 0.3, 0.2)]);
    const a = merged.find((m) => m.itemId === "A1")!;
    expect(a.region!.x).toBe(0.4);
    expect(a.tag!.source).toBe("user");
    expect(merged).toHaveLength(2);
  });
  it("AIの結果どうしは新しい結果で更新", () => {
    const merged = mergeReanalysis([obs("A1", "p1", 0.4, 0.4)], [obs("A1", "p1", 0.05, 0.2)]);
    expect(merged[0]!.region!.x).toBe(0.05);
  });
});
