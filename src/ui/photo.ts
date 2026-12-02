import type { NormBox } from "../core/geometry";
import type { MarkStyle, OverlayResult } from "../core/overlay";
import type { Photo } from "../core/types";

export type EditKind = "region" | "tag";

export interface PhotoViewProps {
  photos: Photo[];
  currentPhotoId: string;
  overlay: OverlayResult;
  selectedId: string | null;
  selectedNumber: number | null;
  editKind: EditKind | null;
}

export interface PhotoViewHandlers {
  onSelect(itemId: string): void;
  onPhotoChange(photoId: string): void;
  onEditKind(kind: EditKind | null): void;
  onDrawn(kind: EditKind, box: NormBox): void;
  onMarkUnknown(): void;
}

const STYLE: Record<MarkStyle, { stroke: string; dash: string; width: number; fill: string; text: string }> = {
  candidate: { stroke: "#1a7f37", dash: "", width: 5, fill: "#1a7f37", text: "#fff" },
  top_needs_check: { stroke: "#bf8700", dash: "14 6", width: 5, fill: "#fff8c5", text: "#6b4b00" },
  top_loss: { stroke: "#cf222e", dash: "6 6", width: 5, fill: "#ffebe9", text: "#a40e26" },
  ranked: { stroke: "#57606a", dash: "", width: 2.5, fill: "#ffffffe6", text: "#1f2328" },
  unranked: { stroke: "#8c959f", dash: "3 6", width: 2.5, fill: "#ffffffe6", text: "#57606a" },
};

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** 全角は1文字、半角は0.6文字として幅を見積もる */
function textWidth(s: string, size: number): number {
  let w = 0;
  for (const ch of s) w += /[\x20-\x7e]/.test(ch) ? 0.6 : 1;
  return w * size;
}

export class PhotoView {
  private root: HTMLElement;
  private h: PhotoViewHandlers;
  private props: PhotoViewProps | null = null;
  private zoom = { scale: 1, tx: 0, ty: 0 };
  private stage!: HTMLDivElement;
  private layer!: HTMLDivElement;
  private img!: HTMLImageElement;
  private svg!: SVGSVGElement;
  private draw: { start: { x: number; y: number }; box: NormBox } | null = null;
  private pan: { x: number; y: number; tx: number; ty: number } | null = null;

  constructor(root: HTMLElement, handlers: PhotoViewHandlers) {
    this.root = root;
    this.h = handlers;
    root.innerHTML = `
      <div class="photo-bar">
        <div class="photo-tabs" role="tablist"></div>
        <div class="zoom-btns">
          <button data-z="in" aria-label="拡大">＋</button>
          <button data-z="out" aria-label="縮小">－</button>
          <button data-z="reset">全体</button>
        </div>
      </div>
      <div class="stage"><div class="layer"><img alt="売り場の写真"><svg xmlns="http://www.w3.org/2000/svg"></svg></div></div>
      <div class="edit-bar"></div>
      <div class="photo-notes hint"></div>`;
    this.stage = root.querySelector(".stage")!;
    this.layer = root.querySelector(".layer")!;
    this.img = root.querySelector("img")!;
    this.svg = root.querySelector("svg")!;
    root.querySelectorAll<HTMLButtonElement>("[data-z]").forEach((b) =>
      b.addEventListener("click", () => {
        const z = b.dataset.z;
        if (z === "reset") this.zoom = { scale: 1, tx: 0, ty: 0 };
        else this.zoomAt(z === "in" ? 1.5 : 1 / 1.5, 0.5, 0.5);
      }),
    );
    this.stage.addEventListener("wheel", (e) => {
      e.preventDefault();
      const r = this.stage.getBoundingClientRect();
      this.zoomAt(e.deltaY < 0 ? 1.2 : 1 / 1.2, (e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height);
    }, { passive: false });
    this.stage.addEventListener("pointerdown", (e) => this.onDown(e));
    this.stage.addEventListener("pointermove", (e) => this.onMove(e));
    this.stage.addEventListener("pointerup", (e) => this.onUp(e));
    this.stage.addEventListener("pointercancel", () => { this.draw = null; this.pan = null; });
  }

  /** 画面上の点 → 基準画像の正規化座標。拡大・パン・画面回転に依存しない */
  private toNorm(e: PointerEvent): { x: number; y: number } {
    const r = this.svg.getBoundingClientRect();
    return { x: Math.min(Math.max((e.clientX - r.left) / r.width, 0), 1), y: Math.min(Math.max((e.clientY - r.top) / r.height, 0), 1) };
  }

  private zoomAt(factor: number, fx: number, fy: number) {
    const { scale, tx, ty } = this.zoom;
    const ns = Math.min(Math.max(scale * factor, 1), 8);
    const W = this.stage.clientWidth;
    const H = this.stage.clientHeight;
    // 指定点（ステージ内の割合）を固定して拡大
    const px = fx * W;
    const py = fy * H;
    const nx = px - ((px - tx) * ns) / scale;
    const ny = py - ((py - ty) * ns) / scale;
    this.zoom = { scale: ns, tx: nx, ty: ny };
    this.applyZoom();
  }

  private applyZoom() {
    const W = this.stage.clientWidth;
    const H = this.stage.clientHeight;
    const { scale } = this.zoom;
    // 画像の外へはみ出しすぎないように制限
    this.zoom.tx = Math.min(0, Math.max(this.zoom.tx, W - W * scale));
    this.zoom.ty = Math.min(0, Math.max(this.zoom.ty, H - H * scale));
    this.layer.style.transform = `translate(${this.zoom.tx}px, ${this.zoom.ty}px) scale(${scale})`;
  }

  private onDown(e: PointerEvent) {
    if (this.props?.editKind && this.props.selectedId) {
      const p = this.toNorm(e);
      this.draw = { start: p, box: { x: p.x, y: p.y, w: 0, h: 0 } };
      this.stage.setPointerCapture(e.pointerId);
      e.preventDefault();
      return;
    }
    if (this.zoom.scale > 1 && !(e.target as Element).closest("[data-item]")) {
      this.pan = { x: e.clientX, y: e.clientY, tx: this.zoom.tx, ty: this.zoom.ty };
      this.stage.setPointerCapture(e.pointerId);
    }
  }

  private onMove(e: PointerEvent) {
    if (this.draw) {
      const p = this.toNorm(e);
      const s = this.draw.start;
      this.draw.box = { x: Math.min(s.x, p.x), y: Math.min(s.y, p.y), w: Math.abs(p.x - s.x), h: Math.abs(p.y - s.y) };
      this.drawSvg();
    } else if (this.pan) {
      this.zoom.tx = this.pan.tx + (e.clientX - this.pan.x);
      this.zoom.ty = this.pan.ty + (e.clientY - this.pan.y);
      this.applyZoom();
    }
  }

  private onUp(_e: PointerEvent) {
    if (this.draw && this.props?.editKind) {
      const b = this.draw.box;
      this.draw = null;
      if (b.w > 0.01 && b.h > 0.01) this.h.onDrawn(this.props.editKind, b);
      else this.drawSvg();
    }
    this.pan = null;
  }

  render(props: PhotoViewProps) {
    const prevPhoto = this.props?.currentPhotoId;
    this.props = props;
    const photo = props.photos.find((p) => p.id === props.currentPhotoId)!;
    if (prevPhoto !== photo.id) this.zoom = { scale: 1, tx: 0, ty: 0 };

    const tabs = this.root.querySelector(".photo-tabs")!;
    tabs.innerHTML = props.photos
      .map((p) => `<button role="tab" data-photo="${p.id}" aria-selected="${p.id === photo.id}">${esc(p.label)}${p.isDemo ? "（デモ）" : ""}</button>`)
      .join("");
    tabs.querySelectorAll<HTMLButtonElement>("[data-photo]").forEach((b) => b.addEventListener("click", () => this.h.onPhotoChange(b.dataset.photo!)));

    if (this.img.getAttribute("src") !== photo.src) this.img.src = photo.src;
    this.stage.style.aspectRatio = `${photo.width} / ${photo.height}`;
    this.svg.setAttribute("viewBox", `0 0 ${photo.width} ${photo.height}`);
    this.svg.setAttribute("preserveAspectRatio", "none");
    this.stage.classList.toggle("editing", !!props.editKind);
    this.applyZoom();
    this.drawSvg();

    const edit = this.root.querySelector(".edit-bar")!;
    if (props.selectedId) {
      const k = props.editKind;
      edit.innerHTML = `
        <span>No.${String(props.selectedNumber ?? 0).padStart(2, "0")} を修正：</span>
        <button data-edit="region" aria-pressed="${k === "region"}">枠を描き直す</button>
        <button data-edit="tag" aria-pressed="${k === "tag"}">値札を付け替える</button>
        <button data-edit="unknown">この写真では位置不明にする</button>
        ${k ? `<span class="hint">写真の上をドラッグして${k === "region" ? "商品" : "値札"}を囲んでください</span>` : ""}`;
      edit.querySelectorAll<HTMLButtonElement>("[data-edit]").forEach((b) =>
        b.addEventListener("click", () => {
          const v = b.dataset.edit!;
          if (v === "unknown") this.h.onMarkUnknown();
          else this.h.onEditKind(k === v ? null : (v as EditKind));
        }),
      );
    } else {
      edit.innerHTML = `<span class="hint">枠をタップすると商品の詳細を開きます</span>`;
    }

    const notes: string[] = [];
    if (props.overlay.missingPosition.length)
      notes.push(`この写真で位置を特定できていない商品：${props.overlay.missingPosition.map((n) => `No.${String(n).padStart(2, "0")}`).join("、")}（一覧から選び「枠を描き直す」で指定できます）`);
    if (props.overlay.crowded) notes.push("商品が多いため短い表示にしています。タップで詳細を確認できます");
    this.root.querySelector(".photo-notes")!.innerHTML = notes.map(esc).join("<br>");
  }

  private drawSvg() {
    const props = this.props!;
    const photo = props.photos.find((p) => p.id === props.currentPhotoId)!;
    const W = photo.width;
    const H = photo.height;
    const fs = Math.round(Math.min(W, H) * 0.028);
    const parts: string[] = [];
    for (const m of props.overlay.marks) {
      const st = STYLE[m.style];
      const sel = m.itemId === props.selectedId;
      const x = m.box.x * W, y = m.box.y * H, w = m.box.w * W, h = m.box.h * H;
      let g = `<g data-item="${m.itemId}" class="mark">`;
      if (sel) g += `<rect x="${x - 8}" y="${y - 8}" width="${w + 16}" height="${h + 16}" fill="none" stroke="#0969da" stroke-width="5" vector-effect="non-scaling-stroke" class="sel-ring"/>`;
      g += `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${sel ? "#0969da14" : "transparent"}" stroke="${st.stroke}" stroke-width="${st.width}" stroke-dasharray="${st.dash}" vector-effect="non-scaling-stroke"/>`;
      if (m.tagBox) {
        const t = m.tagBox;
        const tx = t.x * W, ty = t.y * H, tw = t.w * W, th = t.h * H;
        const color = m.tagAmbiguous ? "#bf8700" : "#57606a";
        g += `<line x1="${x + w / 2}" y1="${y + h}" x2="${tx + tw / 2}" y2="${ty}" stroke="${color}" stroke-width="2" stroke-dasharray="4 4" vector-effect="non-scaling-stroke"/>`;
        g += `<rect x="${tx}" y="${ty}" width="${tw}" height="${th}" fill="none" stroke="${color}" stroke-width="2" stroke-dasharray="4 4" vector-effect="non-scaling-stroke"/>`;
        if (m.tagAmbiguous) g += `<text x="${tx + tw + 6}" y="${ty + th * 0.8}" font-size="${fs * 0.8}" fill="${color}" font-weight="700">値札の対応？</text>`;
      }
      const lines = props.overlay.crowded ? [m.shortLabel] : m.longLabel;
      const lfs = lines.length > 1 ? fs : fs * 0.85;
      const lw = Math.max(...lines.map((l, i) => textWidth(l, i === 0 ? lfs : lfs * 0.8))) + lfs * 0.6;
      const lh = lfs * 1.25 + (lines.length - 1) * lfs * 1.05;
      // 位置は core の layoutLabels が値札・他のラベルを避けて決めたもの
      const lx = Math.min(Math.max(m.labelAt.x * W, 0), Math.max(0, W - lw));
      const ly = Math.min(Math.max(m.labelAt.y * H, 0), Math.max(0, H - lh));
      g += `<rect x="${lx}" y="${ly}" width="${lw}" height="${lh}" rx="${lfs * 0.25}" fill="${st.fill}" stroke="${st.stroke}" stroke-width="1.5" vector-effect="non-scaling-stroke"/>`;
      lines.forEach((l, i) => {
        const size = i === 0 ? lfs : lfs * 0.8;
        const yy = ly + lfs * 1.0 + i * lfs * 1.05;
        g += `<text x="${lx + lfs * 0.3}" y="${yy}" font-size="${size}" fill="${st.text}" font-weight="${i === 0 ? 700 : 400}">${esc(l)}</text>`;
      });
      g += `</g>`;
      parts.push(g);
    }
    if (this.draw) {
      const b = this.draw.box;
      parts.push(`<rect x="${b.x * W}" y="${b.y * H}" width="${b.w * W}" height="${b.h * H}" fill="#0969da22" stroke="#0969da" stroke-width="2" stroke-dasharray="6 4" vector-effect="non-scaling-stroke"/>`);
    }
    this.svg.innerHTML = parts.join("");
    this.svg.querySelectorAll<SVGGElement>("[data-item]").forEach((el) =>
      el.addEventListener("click", (e) => {
        if (this.props?.editKind) return;
        e.stopPropagation();
        this.h.onSelect(el.dataset.item!);
      }),
    );
  }
}
