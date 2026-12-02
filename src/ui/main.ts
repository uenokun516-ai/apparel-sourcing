import { evaluateItem, UNRANKED_LABEL, VERDICT_LABEL, type Evaluation } from "../core/evaluate";
import { MERCARI_DEFAULT } from "../core/fees";
import { formatRatio, formatYen, percentToBp, yen, type Sen } from "../core/money";
import { COST_LABEL, gapText, type Limit, type Ratio } from "../core/profit";
import { METRIC_LABEL, rankItems, type Filters, type RankingResult } from "../core/ranking";
import { CATEGORY_LABEL, CONDITION_LABEL, type Category, type ConditionValue, type Metric, type Scenario, type Settings } from "../core/types";
import { demoItems, demoObservations, demoPhotos } from "../demo/data";
import { computeOverlay } from "../core/overlay";
import type { ItemObservation } from "../core/types";
import { PhotoView, type EditKind } from "./photo";

const NOW = new Date();

const state = {
  items: demoItems(),
  settings: {
    fee: { ...MERCARI_DEFAULT },
    saleChannelLabel: "メルカリ",
    saleMarket: "mercari",
    minComparables: 5,
    periodDays: 90,
    goals: { minProfit: null, minMarginSale: null, minMarginCost: null, budget: null },
    highlightCount: 3,
    conditionAutoFill: true,
    defaultCondition: "no_notable_damage",
  } as Settings,
  scenario: "low" as Scenario,
  metric: "margin_sale" as Metric,
  filters: { profitableOnly: false, goalMetOnly: false, category: null, conditionConfirmedOnly: false } as Filters,
  selectedId: null as string | null,
  photos: demoPhotos(),
  observations: demoObservations() as ItemObservation[],
  currentPhotoId: "demo-photo-shelf",
  editKind: null as EditKind | null,
};

function hasPosition(itemId: string, photoId: string): boolean {
  const photo = state.photos.find((p) => p.id === photoId)!;
  return state.observations.some((o) => o.itemId === itemId && o.photoId === photoId && o.region && o.imageVersion === photo.version);
}

/** 一覧から選んだ商品が今の写真に無ければ、写っている写真へ切り替える（棚全体を優先） */
function selectItem(id: string) {
  state.selectedId = id;
  state.editKind = null;
  if (!hasPosition(id, state.currentPhotoId)) {
    const target = [...state.photos].sort((a, b) => (a.kind === "shelf" ? -1 : 1) - (b.kind === "shelf" ? -1 : 1)).find((p) => hasPosition(id, p.id));
    if (target) state.currentPhotoId = target.id;
  }
  render();
}

function upsertObservation(itemId: string, photoId: string, fn: (o: ItemObservation) => ItemObservation) {
  const photo = state.photos.find((p) => p.id === photoId)!;
  const i = state.observations.findIndex((o) => o.itemId === itemId && o.photoId === photoId);
  const base: ItemObservation = i >= 0 ? state.observations[i]! : { itemId, photoId, imageVersion: photo.version, region: null, regionSource: "user", tag: null };
  const next = fn({ ...base, imageVersion: photo.version });
  if (i >= 0) state.observations[i] = next;
  else state.observations.push(next);
}

const photoView = new PhotoView(document.querySelector("#photo") as HTMLElement, {
  onSelect: (id) => selectItem(id),
  onPhotoChange: (id) => {
    state.currentPhotoId = id;
    state.editKind = null;
    render();
  },
  onEditKind: (k) => {
    state.editKind = k;
    render();
  },
  onDrawn: (kind, box) => {
    const id = state.selectedId!;
    upsertObservation(id, state.currentPhotoId, (o) =>
      kind === "region"
        ? { ...o, region: box, regionSource: "user" }
        : { ...o, tag: { region: box, source: "user", status: "linked" } },
    );
    state.editKind = null;
    render();
  },
  onMarkUnknown: () => {
    upsertObservation(state.selectedId!, state.currentPhotoId, (o) => ({ ...o, region: null, regionSource: "user" }));
    state.editKind = null;
    render();
  },
});

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const $ = <T extends HTMLElement>(sel: string) => document.querySelector(sel) as T;
const pct = (r: Ratio | null) => (r ? formatRatio(r.num, r.den) : "算出不可");
const signed = (s: Sen) => `<span class="${s < 0 ? "neg" : s >= 100 ? "pos" : ""}">${formatYen(s)}</span>`;
const limitText = (l: Limit | null | undefined) => (!l ? "未設定" : l.yen < 0 ? "条件を満たす仕入価格なし" : `${l.yen.toLocaleString("ja-JP")}円`);

function evaluateAll(): Evaluation[] {
  return state.items.map((i) => evaluateItem(i, state.settings, state.scenario, NOW));
}

function numOrNull(v: string): number | null {
  if (v.trim() === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function renderControls() {
  const metricOpts = (Object.keys(METRIC_LABEL) as Metric[])
    .map((m) => `<option value="${m}" ${m === state.metric ? "selected" : ""}>${METRIC_LABEL[m]}</option>`)
    .join("");
  const catOpts = (Object.keys(CATEGORY_LABEL) as Category[]).map((c) => `<option value="${c}">${CATEGORY_LABEL[c]}</option>`).join("");
  $("#controls").innerHTML = `
    <h2>条件</h2>
    <label>並べ替え<select id="metric">${metricOpts}</select></label>
    <label>想定売価
      <select id="scenario">
        <option value="low">低め（25パーセンタイル）</option>
        <option value="standard">標準（中央値）</option>
      </select></label>
    <label>写真で強調する件数<input id="hl" type="number" min="0" value="${state.settings.highlightCount}"></label>
    <h3>希望条件（空欄＝未設定）</h3>
    <label>最低利益額（円）<input id="g" type="number" min="0" step="1"></label>
    <label>最低利益率 売価基準（％）<input id="m" type="number" min="0" max="99.99" step="0.01"></label>
    <label>最低利益割合 仕入額基準（％）<input id="r" type="number" min="0" step="0.01"></label>
    <label>1点あたり予算（円）<input id="budget" type="number" min="0" step="1"></label>
    <h3>販売先</h3>
    <label>${esc(state.settings.saleChannelLabel)} 販売手数料（％）<input id="fee" type="number" min="0" max="100" step="0.01" value="${state.settings.fee.rateBp / 100}"></label>
    <p class="hint">手数料は1円未満切り上げの見積規則です（確定手数料ではありません）。料率確認日 ${state.settings.fee.checkedOn}</p>
    <h3>絞り込み</h3>
    <label><input id="f-profit" type="checkbox"> 黒字のみ</label>
    <label><input id="f-goal" type="checkbox"> 希望条件を満たす商品のみ</label>
    <label><input id="f-conf" type="checkbox"> 状態確認済みのみ</label>
    <label>カテゴリー<select id="f-cat"><option value="">すべて</option>${catOpts}</select></label>
  `;
  const on = (id: string, ev: string, fn: (el: HTMLInputElement) => void) =>
    $(`#${id}`).addEventListener(ev, (e) => {
      fn(e.target as HTMLInputElement);
      render();
    });
  on("metric", "change", (el) => (state.metric = el.value as Metric));
  on("scenario", "change", (el) => (state.scenario = el.value as Scenario));
  on("hl", "input", (el) => (state.settings.highlightCount = Math.max(0, Number(el.value) || 0)));
  const g = state.settings.goals;
  on("g", "input", (el) => { const v = numOrNull(el.value); g.minProfit = v === null ? null : yen(Math.floor(v)); });
  on("m", "input", (el) => { const v = numOrNull(el.value); g.minMarginSale = v === null || v >= 100 || v < 0 ? null : percentToBp(Math.round(v * 100) / 100); });
  on("r", "input", (el) => { const v = numOrNull(el.value); g.minMarginCost = v === null || v < 0 ? null : percentToBp(Math.round(v * 100) / 100); });
  on("budget", "input", (el) => { const v = numOrNull(el.value); g.budget = v === null ? null : yen(Math.floor(v)); });
  on("fee", "input", (el) => { const v = numOrNull(el.value); if (v !== null && v >= 0 && v <= 100) state.settings.fee.rateBp = percentToBp(Math.round(v * 100) / 100); });
  on("f-profit", "change", (el) => (state.filters.profitableOnly = el.checked));
  on("f-goal", "change", (el) => (state.filters.goalMetOnly = el.checked));
  on("f-conf", "change", (el) => (state.filters.conditionConfirmedOnly = el.checked));
  on("f-cat", "change", (el) => (state.filters.category = (el.value || null) as Category | null));
}

function flagBadges(ev: Evaluation): string {
  const b: string[] = [];
  if (ev.flags.demo) b.push(`<span class="badge warn">デモ</span>`);
  if (ev.flags.referenceMarket) b.push(`<span class="badge ref">参考利益（ヤフオク相場ベース）</span>`);
  if (ev.flags.conditionIsDefault) b.push(`<span class="badge assume">状態は設定値</span>`);
  if (ev.flags.conditionConflict) b.push(`<span class="badge warn">状態を再確認</span>`);
  if (ev.flags.costUsesPreset) b.push(`<span class="badge assume">費用は設定値</span>`);
  if (ev.isTrial) b.push(`<span class="badge warn">試算</span>`);
  return b.join("");
}

function metricCell(ev: Evaluation, metric: Metric): string {
  const bd = ev.breakdown!;
  switch (metric) {
    case "margin_sale": return `${pct(bd.marginSale)} <span class="hint">売価基準</span>`;
    case "margin_cost": return `${pct(bd.marginCost)} <span class="hint">仕入額基準</span>`;
    case "profit": return signed(bd.profit!);
    case "price": return `${ev.priceYen!.toLocaleString("ja-JP")}円`;
  }
}

function renderRanking(evs: Evaluation[], r: RankingResult) {
  const rows = r.ranked
    .map(({ ev, rank, highlight }) => {
      const bd = ev.breakdown!;
      const hl =
        highlight === "candidate"
          ? `<span class="badge candidate">${state.metric === "price" ? `安い順 ${rank}位` : `${rank}位`}</span>`
          : highlight === "top_needs_check"
            ? `<span class="badge warn">${rank}位・要確認</span>`
            : highlight === "top_but_not_profitable"
            ? `<span class="badge top-loss">${rank}位・${VERDICT_LABEL[ev.verdict]}</span>`
            : "";
      return `<tr data-id="${ev.item.id}" class="${ev.item.id === state.selectedId ? "sel" : ""}">
        <td class="rank">${rank}</td>
        <td>No.${String(ev.item.number).padStart(2, "0")}</td>
        <td>${esc(ev.item.name)}<br>${hl}<span class="badge">${VERDICT_LABEL[ev.verdict]}</span>${flagBadges(ev)}</td>
        <td class="num">${ev.priceYen!.toLocaleString("ja-JP")}円</td>
        <td class="num">${ev.salePriceYen!.toLocaleString("ja-JP")}円</td>
        <td class="num">${signed(bd.profit!)}</td>
        <td class="num">${metricCell(ev, state.metric)}</td>
        <td class="num">${limitText(ev.limits!.plusOne)}</td>
        <td class="num">${limitText(ev.limits!.desired ?? ev.limits!.budgetPlusOne)}</td>
      </tr>`;
    })
    .join("");
  const unranked = r.unranked
    .map(({ ev, reasons }) => {
      const text = reasons.map((x) => (x === "metric_not_computable" ? "この指標では算出不可" : UNRANKED_LABEL[x])).join("、");
      return `<li data-id="${ev.item.id}">No.${String(ev.item.number).padStart(2, "0")} ${esc(ev.item.name)}：<strong>${text}</strong></li>`;
    })
    .join("");
  const scenarioLabel = state.scenario === "low" ? "低めの想定売価" : "標準の想定売価";
  $("#ranking").innerHTML = `
    <h2>${METRIC_LABEL[state.metric]}（${scenarioLabel}・設定値を前提とする順位）</h2>
    <p class="hint">順位は収益見込みの並べ替えで、真贋・状態・購入の安全性を保証しません。販売先は${esc(state.settings.saleChannelLabel)}、相場は${esc(evs[0]?.item.marketSource?.label ?? "―")}です。</p>
    <table>
      <thead><tr><th>順位</th><th>番号</th><th>商品</th><th class="num">店頭価格（税込）</th><th class="num">想定売価</th><th class="num">見込利益</th><th class="num">指標</th><th class="num">1円以上の利益が残る上限</th><th class="num">希望条件での上限</th></tr></thead>
      <tbody>${rows || `<tr><td colspan="9">該当なし</td></tr>`}</tbody>
    </table>
    ${unranked ? `<h3>順位を付けていない商品</h3><ul class="unranked">${unranked}</ul>` : ""}
  `;
  $("#ranking").querySelectorAll<HTMLElement>("[data-id]").forEach((el) =>
    el.addEventListener("click", () => {
      selectItem(el.dataset.id!);
      // 一覧から選んだら写真内の商品を見つけやすくする
      document.querySelector("#photo")!.scrollIntoView({ block: "nearest", behavior: "smooth" });
    }),
  );
}

function renderDetail(evs: Evaluation[]) {
  const ev = evs.find((e) => e.item.id === state.selectedId);
  if (!ev) {
    $("#detail").innerHTML = `<h2>商品詳細</h2><p class="hint">一覧の商品を選ぶと計算内訳を表示します。</p>`;
    return;
  }
  const it = ev.item;
  const m = ev.market;
  const bd = ev.breakdown;
  const L = ev.limits;
  const condOpts = (Object.keys(CONDITION_LABEL) as ConditionValue[])
    .map((c) => `<option value="${c}" ${c === it.condition.value ? "selected" : ""}>${CONDITION_LABEL[c]}</option>`)
    .join("");
  const costRows = (Object.keys(COST_LABEL) as (keyof typeof COST_LABEL)[])
    .map((k) => {
      const c = it.costs[k];
      return `<dt>${COST_LABEL[k]}${c.source === "preset" ? "（設定値）" : ""}</dt><dd>${c.value === null ? "<span class='neg'>未設定</span>" : formatYen(c.value)}</dd>`;
    })
    .join("");
  const gap = (l: Limit | null | undefined) => (l && ev.priceYen !== null ? `<span class="hint">${gapText(l, ev.priceYen)}</span>` : "");

  $("#detail").innerHTML = `
    <h2>No.${String(it.number).padStart(2, "0")} ${esc(it.name)}</h2>
    <div>${flagBadges(ev)}</div>
    <dl>
      <dt>ブランド</dt><dd>${esc(it.brand ?? "不明")}</dd>
      <dt>型番</dt><dd>${esc(it.modelNumber ?? "不明")}</dd>
      <dt>サイズ（原文）</dt><dd>${esc(it.size ?? "不明")}</dd>
      <dt>カテゴリー</dt><dd>${CATEGORY_LABEL[it.category]}</dd>
      <dt>値札価格（税込）</dt><dd>${it.shelfPriceYen === null ? "<span class='neg'>読み取れず</span>" : `${it.shelfPriceYen.toLocaleString("ja-JP")}円`}</dd>
    </dl>
    <h3>状態</h3>
    <label><select id="cond">${condOpts}</select></label>
    <p class="hint">${it.condition.source === "default_setting" ? "状態は設定値。この状態を前提に計算しています。" : "ユーザー入力"}・${it.condition.confirmed ? "現物確認済み" : "現物未確認"}${it.condition.visualObservations ? `<br>写真の所見：${esc(it.condition.visualObservations)}` : ""}</p>
    <h3>試算用の仕入価格</h3>
    <label><input id="trial" type="number" min="0" step="1" placeholder="空欄で値札価格" value="${it.trialPriceYen ?? ""}"></label>
    <h3>相場の根拠</h3>
    <dl>
      <dt>出所</dt><dd>${esc(it.marketSource?.label ?? "―")}</dd>
      <dt>有効な売り切れ件数</dt><dd>${m.counts.validSold}件（基準 ${m.minRequired}件）</dd>
      <dt>期間</dt><dd>${esc(m.periodLabel)}</dd>
      <dt>中央値（標準）</dt><dd>${m.sold.medianYen?.toLocaleString("ja-JP") ?? "―"}円</dd>
      <dt>25パーセンタイル（低め）</dt><dd>${m.sold.p25Yen?.toLocaleString("ja-JP") ?? "―"}円</dd>
      <dt>販売中（参考・別集計）</dt><dd>${m.counts.validOnSale ? `${m.counts.validOnSale}件 中央値 ${m.onSale.medianYen!.toLocaleString("ja-JP")}円` : "なし"}</dd>
      <dt>除外</dt><dd>${m.counts.excluded}件${m.exclusions.length ? `（${m.exclusions.map((x) => esc(x.reason)).join("、")}）` : ""}</dd>
    </dl>
    <h3>計算内訳</h3>
    ${
      bd
        ? `<dl>
      <dt>想定売価 S</dt><dd>${formatYen(bd.salePrice)}</dd>
      <dt>販売手数料 F(S)（見積）</dt><dd>${formatYen(bd.fee)}</dd>
      ${costRows}
      <dt>仕入価格 C</dt><dd>${bd.purchase === null ? "不明" : formatYen(bd.purchase)}${ev.isTrial ? "（試算）" : ""}</dd>
      <dt>見込利益 P</dt><dd>${bd.profit === null ? "算出不可" : signed(bd.profit)}</dd>
      <dt>利益率（売価基準）</dt><dd>${pct(bd.marginSale)}</dd>
      <dt>利益割合（仕入額基準）</dt><dd>${pct(bd.marginCost)}</dd>
    </dl>`
        : `<dl>${costRows}</dl><p class="neg">${ev.unranked.map((x) => UNRANKED_LABEL[x]).join("、")}のため計算できません</p>`
    }
    ${
      L
        ? `<h3>仕入れ上限（税込）</h3>
    <dl>
      <dt>1円以上の利益が残る上限</dt><dd>${limitText(L.plusOne)}<br>${gap(L.plusOne)}</dd>
      <dt>赤字にならない上限（利益0円）</dt><dd>${limitText(L.breakEven)}</dd>
      <dt>希望条件での上限</dt><dd>${L.goalsSet ? limitText(L.desired) : "未設定"}${L.desired?.note ? `<br><span class="hint">${esc(L.desired.note)}</span>` : ""}<br>${L.goalsSet ? gap(L.desired) : ""}</dd>
      ${L.budgetPlusOne ? `<dt>予算内で1円以上の利益が残る上限</dt><dd>${limitText(L.budgetPlusOne)}</dd>` : ""}
    </dl>`
        : ""
    }
    <p class="hint">想定売価・状態・費用を前提にした計算で、実際の売却や利益を保証しません。</p>
  `;
  $("#cond").addEventListener("change", (e) => {
    it.condition = { ...it.condition, value: (e.target as HTMLSelectElement).value as ConditionValue, source: "user_input", version: it.condition.version + 1 };
    // 本番では状態変更で相場を再検索する。デモでは比較データを据え置く
    render();
  });
  $("#trial").addEventListener("change", (e) => {
    const v = numOrNull((e.target as HTMLInputElement).value);
    it.trialPriceYen = v === null || v < 0 ? null : Math.floor(v);
    render();
  });
}

function render() {
  const evs = evaluateAll();
  const r = rankItems(evs, state.metric, state.filters, state.settings.highlightCount);
  renderRanking(evs, r);
  renderDetail(evs);
  const photo = state.photos.find((p) => p.id === state.currentPhotoId)!;
  const overlay = computeOverlay(photo, state.observations, evs, r);
  photoView.render({
    photos: state.photos,
    currentPhotoId: photo.id,
    overlay,
    selectedId: state.selectedId,
    selectedNumber: state.items.find((i) => i.id === state.selectedId)?.number ?? null,
    editKind: state.editKind,
  });
}

renderControls();
render();

