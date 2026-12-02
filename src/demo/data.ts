/**
 * デモデータ。すべて架空の商品・価格であり、市場相場ではない。
 * 画面では常に「デモデータ」と表示し、実データと混在させない（仕様書7節）。
 */
import { yen } from "../core/money";
import type { Category, Comparable, ConditionValue, Item, ItemObservation, Photo } from "../core/types";

const DEMO_MARKET = { provider: "demo", label: "デモ相場（ヤフオク落札相場を想定）", market: "yahoo_auction" };

function daysAgo(d: number): string {
  return new Date(Date.UTC(2026, 11, 1) - d * 86_400_000).toISOString();
}

function demoComps(prefix: string, sold: number[], onSale: number[] = [], extra: Partial<Comparable>[] = []): Comparable[] {
  const base = (i: number, p: number, status: Comparable["saleStatus"]): Comparable => ({
    provider: "demo",
    providerItemId: `${prefix}-${status}-${i}`,
    url: null,
    title: `デモ比較商品 ${prefix}-${i + 1}`,
    priceYen: p,
    saleStatus: status,
    fetchedAt: "2026-12-02T00:00:00Z",
    soldAt: status === "sold" ? daysAgo(5 + i * 7) : null,
    listedAt: null,
    condition: "no_notable_damage",
    matchLevel: "same_model",
    excluded: null,
  });
  return [
    ...sold.map((p, i) => base(i, p, "sold")),
    ...onSale.map((p, i) => base(i, p, "on_sale")),
    ...extra.map((e, i) => ({ ...base(100 + i, 0, "sold"), ...e })),
  ];
}

function demoItem(
  n: number,
  name: string,
  category: Category,
  shelf: number | null,
  comparables: Comparable[],
  opts: { ship?: number | null; pack?: number; repair?: number; condition?: ConditionValue; conflict?: boolean; obs?: string; brand?: string; model?: string; size?: string } = {},
): Item {
  const ship = opts.ship === undefined ? 750 : opts.ship;
  return {
    id: `demo-${String(n).padStart(2, "0")}`,
    number: n,
    name,
    brand: opts.brand ?? null,
    modelNumber: opts.model ?? null,
    category,
    size: opts.size ?? null,
    shelfPriceYen: shelf,
    trialPriceYen: null,
    condition: {
      value: opts.condition ?? "no_notable_damage",
      source: opts.condition ? "user_input" : "default_setting",
      confirmed: false,
      note: "",
      visualObservations: opts.obs ?? "",
      conflict: opts.conflict ?? false,
      version: 1,
    },
    costs: {
      shipping: { value: ship === null ? null : yen(ship), source: ship === null ? "none" : "preset" },
      packing: { value: yen(opts.pack ?? 100), source: "preset" },
      repair: { value: yen(opts.repair ?? 0), source: "preset" },
      other: { value: 0, source: "preset" },
    },
    comparables,
    marketSource: DEMO_MARKET,
    updating: false,
    isDemo: true,
  };
}

export function demoItems(): Item[] {
  return [
    demoItem(1, "デモ スニーカー ローカット", "shoes", 6600, demoComps("s1", [9200, 9800, 10000, 10400, 11000, 12500], [13800, 14500]), {
      brand: "デモブランドA", model: "DM-1001", size: "27.0cm",
    }),
    demoItem(2, "デモ ウールコート", "clothing", 4000, demoComps("c2", [7200, 7800, 8000, 8600, 9500]), {
      brand: "デモブランドB", size: "M", repair: 150,
    }),
    demoItem(3, "デモ レザートートバッグ", "bag", 11000, demoComps("b3", [13500, 14800, 15000, 15500, 16800, 17000], [], [
      { title: "デモ 同型 ジャンク品", priceYen: 3000, excluded: { reason: "ジャンク品のため除外" } },
    ]), { brand: "デモブランドC", model: "TB-220", pack: 150, repair: 500, ship: 850 }),
    demoItem(4, "デモ ハイカットブーツ", "shoes", 9800, demoComps("s4", [9000, 9500, 9900, 10200, 10800]), {
      brand: "デモブランドD", size: "US9",
    }),
    demoItem(5, "デモ デニムジャケット", "clothing", 2900, demoComps("c5", [6800, 7400, 7900]), {
      brand: "デモブランドE", size: "L",
    }),
    demoItem(6, "デモ ショルダーバッグ（値札読取不可）", "bag", null, demoComps("b6", [12000, 12800, 13500, 14000, 15200]), {
      brand: "デモブランドF", ship: 850,
    }),
    demoItem(7, "デモ ニットセーター", "clothing", 1900, demoComps("c7", [5200, 5600, 6000, 6100, 6900]), {
      brand: "デモブランドG", size: "F", conflict: true, obs: "袖口に毛玉らしき影（写真のみ、現物未確認）",
    }),
    demoItem(8, "デモ 長財布", "accessory", 3500, demoComps("a8", [7800, 8200, 8800, 9100, 9900]), {
      brand: "デモブランドH", ship: null,
    }),
  ];
}


export function demoPhotos(): Photo[] {
  return [
    { id: "demo-photo-shelf", label: "棚全体", src: "/demo/shelf.svg", width: 1600, height: 1000, version: 1, kind: "shelf", isDemo: true },
    { id: "demo-photo-03", label: "No.03 接写", src: "/demo/closeup-03.svg", width: 1000, height: 1000, version: 1, kind: "closeup", isDemo: true },
  ];
}

/** デモ写真上の位置（基準画像 px で書き、正規化して保存） */
export function demoObservations(): ItemObservation[] {
  const W = 1600;
  const H = 1000;
  const shelf: [number, number, number, number, number][] = [
    [1, 60, 90, 300, 300],
    [2, 420, 60, 300, 340],
    [3, 790, 80, 330, 320],
    [4, 1190, 90, 330, 300],
    [6, 60, 560, 320, 300],
    [7, 440, 540, 300, 330],
    [8, 810, 600, 280, 200],
  ];
  const id = (n: number) => `demo-${String(n).padStart(2, "0")}`;
  const list: ItemObservation[] = shelf.map(([n, x, y, w, h]) => ({
    itemId: id(n),
    photoId: "demo-photo-shelf",
    imageVersion: 1,
    region: { x: x / W, y: y / H, w: w / W, h: h / H },
    regionSource: "ai",
    tag: {
      region: { x: (x + 10) / W, y: (y + h + 15) / H, w: 150 / W, h: 60 / H },
      source: "ai",
      status: n === 8 ? "ambiguous" : "linked",
    },
  }));
  // No.05 は棚写真で位置を特定できなかった例
  list.push({ itemId: id(5), photoId: "demo-photo-shelf", imageVersion: 1, region: null, regionSource: "ai", tag: null });
  // 接写：同じ商品でも別の位置・倍率
  list.push({
    itemId: id(3),
    photoId: "demo-photo-03",
    imageVersion: 1,
    region: { x: 0.15, y: 0.12, w: 0.7, h: 0.64 },
    regionSource: "ai",
    tag: { region: { x: 0.17, y: 0.8, w: 0.3, h: 0.12 }, source: "ai", status: "linked" },
  });
  return list;
}
