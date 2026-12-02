import type { Bp, Sen } from "./money";
import type { NormBox } from "./geometry";
import type { FeeRule } from "./fees";

export type Category = "shoes" | "clothing" | "bag" | "accessory" | "other";
export const CATEGORY_LABEL: Record<Category, string> = {
  shoes: "靴",
  clothing: "衣類",
  bag: "バッグ",
  accessory: "小物",
  other: "その他",
};

export type ConditionValue =
  | "new_unused"
  | "like_new"
  | "no_notable_damage"
  | "minor_damage"
  | "damaged"
  | "poor"
  | "unknown";

export const CONDITION_LABEL: Record<ConditionValue, string> = {
  new_unused: "新品、未使用",
  like_new: "未使用に近い",
  no_notable_damage: "目立った傷や汚れなし",
  minor_damage: "やや傷や汚れあり",
  damaged: "傷や汚れあり",
  poor: "全体的に状態が悪い",
  unknown: "不明",
};

export type ConditionSource = "default_setting" | "user_input" | "image_candidate";

/** 仕様書6節の保存項目 */
export interface Condition {
  value: ConditionValue;
  source: ConditionSource;
  confirmed: boolean; // 現物確認済みか。画像所見だけでは true にしない
  note: string;
  visualObservations: string;
  conflict: boolean; // 設定状態と画像所見の食い違い
  version: number;
}

/** 金額の入力。null は「不明」、0 は「設定された0円」 */
export interface CostInput {
  value: Sen | null;
  source: "preset" | "user" | "none";
}

export interface ItemCosts {
  shipping: CostInput;
  packing: CostInput;
  repair: CostInput;
  other: CostInput;
}

export type MatchLevel = "same_model" | "similar" | "insufficient";
export type SaleStatus = "sold" | "on_sale";

/** 比較商品（仕様書8節） */
export interface Comparable {
  provider: string; // 例 "aucfan_yahoo_auction", "yahoo_shopping", "demo"
  providerItemId: string;
  url: string | null;
  title: string;
  priceYen: number;
  saleStatus: SaleStatus;
  fetchedAt: string; // ISO
  soldAt: string | null; // 不明なら null。取得日時から推測しない
  listedAt: string | null;
  condition: ConditionValue | null;
  matchLevel: MatchLevel;
  excluded: { reason: string } | null; // 別商品・数量違い等の除外理由
}

export interface Item {
  id: string; // 永続ID
  number: number; // 写真上の固定番号
  name: string;
  brand: string | null;
  modelNumber: string | null;
  category: Category;
  size: string | null;
  /** 税込の店頭価格（円）。null=読み取れない。0 は確認済みの0円 */
  shelfPriceYen: number | null;
  /** 試算用の仮価格。元の値札価格は上書きしない */
  trialPriceYen: number | null;
  condition: Condition;
  costs: ItemCosts;
  comparables: Comparable[];
  /** 相場データの出所（販売先と異なる場合は参考値扱い） */
  marketSource: { provider: string; label: string; market: string } | null;
  updating: boolean;
  isDemo: boolean;
}

export type Scenario = "low" | "standard"; // 25パーセンタイル / 中央値
export type Metric = "margin_sale" | "profit" | "margin_cost" | "price";

export interface Goals {
  minProfit: Sen | null; // G
  minMarginSale: Bp | null; // m（0以上 10000未満）
  minMarginCost: Bp | null; // r（0以上）
  budget: Sen | null; // 1点あたり予算
}

export interface Settings {
  fee: FeeRule;
  saleChannelLabel: string; // 例 "メルカリ"
  saleMarket: string; // 例 "mercari"
  minComparables: number; // 初期5件
  periodDays: number; // 初期90日
  goals: Goals;
  highlightCount: number; // 初期3件
  conditionAutoFill: boolean;
  defaultCondition: ConditionValue;
}


/** 写真（仕様書14節 Photo）。原本は保持し、画像に印を焼き込まない */
export interface Photo {
  id: string;
  label: string; // 例 "棚全体", "No.03 接写"
  src: string; // 表示用（向き正規化済みの基準画像）
  width: number; // 基準画像 px
  height: number;
  version: number; // 画像バージョン。座標はこの版に対するもの
  kind: "shelf" | "closeup";
  isDemo: boolean;
}

export type RegionSource = "ai" | "user";

/** 商品IDと写真IDの組み合わせごとの領域（座標を写真間で使い回さない） */
export interface ItemObservation {
  itemId: string;
  photoId: string;
  imageVersion: number;
  /** null は位置不明。無理に印を置かない */
  region: NormBox | null;
  regionSource: RegionSource;
  tag: {
    region: NormBox | null;
    source: RegionSource;
    /** 隣の商品との対応が曖昧なら ambiguous */
    status: "linked" | "ambiguous";
  } | null;
}
