import { MERCARI_DEFAULT } from "../src/core/fees";
import { yen } from "../src/core/money";
import type { Comparable, Item, Settings } from "../src/core/types";

export const NOW = new Date("2026-12-02T00:00:00+09:00");

export function settings(over: Partial<Settings> = {}): Settings {
  return {
    fee: MERCARI_DEFAULT,
    saleChannelLabel: "メルカリ",
    saleMarket: "mercari",
    minComparables: 5,
    periodDays: 90,
    goals: { minProfit: null, minMarginSale: null, minMarginCost: null, budget: null },
    highlightCount: 3,
    conditionAutoFill: true,
    defaultCondition: "no_notable_damage",
    ...over,
  };
}

export function comps(prices: number[], over: Partial<Comparable> = {}): Comparable[] {
  return prices.map((p, i) => ({
    provider: "test",
    providerItemId: `c${i}`,
    url: null,
    title: "t",
    priceYen: p,
    saleStatus: "sold",
    fetchedAt: "2026-12-01T00:00:00Z",
    soldAt: "2026-11-20T00:00:00Z",
    listedAt: null,
    condition: "no_notable_damage",
    matchLevel: "same_model",
    excluded: null,
    ...over,
  }));
}

export function item(id: string, salePrice: number, price: number | null, ship: number, pack: number, repair: number, over: Partial<Item> = {}): Item {
  return {
    id,
    number: Number(id.replace(/\D/g, "")) || 1,
    name: id,
    brand: null,
    modelNumber: null,
    category: "shoes",
    size: null,
    shelfPriceYen: price,
    trialPriceYen: null,
    condition: { value: "no_notable_damage", source: "default_setting", confirmed: false, note: "", visualObservations: "", conflict: false, version: 1 },
    costs: {
      shipping: { value: yen(ship), source: "user" },
      packing: { value: yen(pack), source: "user" },
      repair: { value: yen(repair), source: "user" },
      other: { value: 0, source: "user" },
    },
    comparables: comps([salePrice, salePrice, salePrice, salePrice, salePrice]),
    marketSource: null,
    updating: false,
    isDemo: false,
    ...over,
  };
}
