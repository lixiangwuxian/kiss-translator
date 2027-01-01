/**
 * @file translatedImageOverlay.js
 * @description 将合成后的译图覆盖在网页原图上，并提供原图/译图切换。
 * 不改动页面自身的 img，避免破坏站点脚本、懒加载和 srcset。
 */

import { isolateShadowHost, mountShadowHost } from "../shadowHost";

// 这些区域没有逐行坐标时，用纯色块覆盖会抹掉插图或表格结构，保留原图更合适。
const GRAPHIC_REGION_TYPES = new Set([
  "image",
  "chart",
  "figure",
  "table",
  "formula",
  "inline-formula",
  "seal",
]);
const TABULAR_REGION_TYPES = new Set(["table", "formula", "inline-formula"]);

const isPolygon = (poly) => Array.isArray(poly) && poly.length >= 3;

/** 从翻译结果中挑出可以画回原图的条目。 */
export function overlayRows(items = []) {
  return items.flatMap((item) => {
    const target = item.translation?.trim();
    if (!target) return [];
    const isGraphic = GRAPHIC_REGION_TYPES.has(item.type);
    if (TABULAR_REGION_TYPES.has(item.type) || (isGraphic && !item.textPoly))
      return [];
    const poly = [item.textPoly, item.poly, item.regionPoly].find(isPolygon);
    if (!poly) return [];
    return [
      {
        target,
        poly,
        source: item.original || item.text || "",
        ...(typeof item.vertical === "boolean" && { vertical: item.vertical }),
        // 布局区域的坐标是整块范围，不能直接用宽高比判断文字方向。
        ...(!item.textPoly && item.type && { isRegion: true }),
      },
    ];
  });
}

/** 使用 canvas 展示译图：blob: 图片可能被页面的 img-src CSP 拦截，canvas 不受影响。 */
export async function blobToCanvas(blob) {
  const bitmap = await createImageBitmap(blob);
  try {
    const canvas = document.createElement("canvas");
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    canvas.getContext("2d").drawImage(bitmap, 0, 0);
    return canvas;
  } finally {
    bitmap.close?.();
  }
}

export const imageSource = (image) => image.currentSrc || image.src;

/** 沿祖先查找层级与裁剪容器，使译图和原图被同样地遮挡、裁剪。 */
function inspectAncestors(image) {
  let zIndex = 0;
  const clippers = [];
  for (
    let node = image;
    node && node !== document.documentElement;
    node = node.parentElement || node.getRootNode?.()?.host
  ) {
    const style = window.getComputedStyle(node);
    const value = Number.parseInt(style.zIndex, 10);
    // 最外层的层叠上下文决定图片相对页面其他内容的层级。
    if (Number.isFinite(value)) zIndex = value;
    if (
      node !== image &&
      node !== document.body &&
      /hidden|auto|scroll|clip/.test(`${style.overflowX} ${style.overflowY}`)
    )
      clippers.push(node);
  }
  return { zIndex, clippers };
}

const COPIED_STYLES = [
  "objectFit",
  "objectPosition",
  "borderTopLeftRadius",
  "borderTopRightRadius",
  "borderBottomLeftRadius",
  "borderBottomRightRadius",
  "paddingTop",
  "paddingRight",
  "paddingBottom",
  "paddingLeft",
  "borderTopWidth",
  "borderRightWidth",
  "borderBottomWidth",
  "borderLeftWidth",
];

export class TranslatedImageOverlay {
  #entries = new Map();
  #i18n;
  #onChange;
  #frame = null;

  constructor({ i18n, onChange } = {}) {
    this.#i18n = i18n || ((k, d) => d || k);
    this.#onChange = onChange;
  }

  updateI18n(i18n) {
    this.#i18n = i18n;
    for (const entry of this.#entries.values()) this.#paintControls(entry);
  }

  /** 返回 "shown" | "hidden" | ""（该图片没有译图）。 */
  getState(image) {
    const entry = this.#entries.get(image);
    if (!entry) return "";
    return entry.visible ? "shown" : "hidden";
  }

  show(image, canvas) {
    this.#drop(image);
    const { zIndex, clippers } = inspectAncestors(image);

    const host = document.createElement("div");
    host.className = "kt-image-translated-overlay notranslate";
    isolateShadowHost(host);
    host.style.setProperty("z-index", String(zIndex), "important");
    // 覆盖层本身不拦截点击，页面上图片的链接和灯箱照常可用。
    host.style.setProperty("pointer-events", "none", "important");
    const shadow = host.attachShadow({ mode: "open" });

    const frame = document.createElement("div");
    frame.style.cssText = "position:absolute;pointer-events:none;";
    const computed = window.getComputedStyle(image);
    canvas.style.cssText =
      "display:block;width:100%;height:100%;box-sizing:border-box;border:0 solid transparent;";
    for (const name of COPIED_STYLES) canvas.style[name] = computed[name];

    const controls = document.createElement("div");
    controls.style.cssText =
      "position:absolute;top:6px;right:6px;display:flex;gap:4px;pointer-events:auto;";
    const button = (onClick) => {
      const element = document.createElement("button");
      element.type = "button";
      element.style.cssText =
        "all:unset;box-sizing:border-box;cursor:pointer;padding:3px 8px;border-radius:12px;background:rgba(20,20,20,.72);color:#fff;font:12px/18px system-ui,sans-serif;user-select:none;";
      element.addEventListener("click", (event) => {
        // 避免触发页面自身的图片点击行为。
        event.preventDefault();
        event.stopPropagation();
        onClick();
      });
      controls.appendChild(element);
      return element;
    };
    const entry = {
      image,
      canvas,
      host,
      frame,
      clippers,
      source: imageSource(image),
      visible: true,
      layout: "",
    };
    entry.toggle = button(() => this.setVisible(image, !entry.visible));
    entry.close = button(() => this.remove(image));
    frame.append(canvas, controls);
    shadow.appendChild(frame);
    entry.unmount = mountShadowHost(host);
    this.#entries.set(image, entry);
    this.#paintControls(entry);
    this.#updatePosition(entry);
    this.#track();
    this.#onChange?.(image);
  }

  setVisible(image, visible) {
    const entry = this.#entries.get(image);
    if (!entry || entry.visible === visible) return;
    entry.visible = visible;
    this.#paintControls(entry);
    this.#onChange?.(image);
  }

  remove(image) {
    if (this.#drop(image)) this.#onChange?.(image);
  }

  clear() {
    for (const image of [...this.#entries.keys()]) this.#drop(image);
  }

  #drop(image) {
    const entry = this.#entries.get(image);
    if (!entry) return false;
    this.#entries.delete(image);
    entry.unmount();
    entry.host.remove();
    // 及时释放大尺寸画布内存。
    entry.canvas.width = entry.canvas.height = 0;
    if (!this.#entries.size && this.#frame !== null) {
      cancelAnimationFrame(this.#frame);
      this.#frame = null;
    }
    return true;
  }

  #paintControls({ canvas, toggle, close, visible }) {
    canvas.style.visibility = visible ? "visible" : "hidden";
    toggle.textContent = visible
      ? this.#i18n("image_overlay_show_original", "看原图")
      : this.#i18n("image_overlay_show_translated", "看译图");
    close.textContent = "×";
    const label = this.#i18n("image_overlay_remove", "移除译图");
    close.title = label;
    close.setAttribute("aria-label", label);
  }

  // 轮播、懒加载和布局变化没有统一事件，只有存在译图时才逐帧对齐；后台标签页会自动暂停。
  #track() {
    if (this.#frame !== null) return;
    const tick = () => {
      this.#frame = null;
      for (const entry of [...this.#entries.values()]) {
        // 图片被移除或换图后，旧译图不能留在新内容上。
        if (
          !entry.image.isConnected ||
          imageSource(entry.image) !== entry.source
        )
          this.remove(entry.image);
        else this.#updatePosition(entry);
      }
      if (this.#entries.size) this.#frame = requestAnimationFrame(tick);
    };
    this.#frame = requestAnimationFrame(tick);
  }

  #updatePosition(entry) {
    const { image, host, frame, clippers } = entry;
    const rect = image.getBoundingClientRect();
    const hidden =
      !rect.width ||
      !rect.height ||
      image.checkVisibility?.({
        checkOpacity: true,
        checkVisibilityCSS: true,
      }) === false;
    // 以宿主自身位置为原点，兼容 html 有边距或定位的页面。
    const origin = host.getBoundingClientRect();
    let [left, top, right, bottom] = [0, 0, 0, 0];
    for (const clipper of clippers) {
      // 裁剪到内容可视区，不盖住容器的边框和滚动条。
      const clip = clipper.getBoundingClientRect();
      const clipLeft = clip.left + clipper.clientLeft;
      const clipTop = clip.top + clipper.clientTop;
      left = Math.max(left, clipLeft - rect.left);
      top = Math.max(top, clipTop - rect.top);
      right = Math.max(right, rect.right - clipLeft - clipper.clientWidth);
      bottom = Math.max(bottom, rect.bottom - clipTop - clipper.clientHeight);
    }
    const layout = hidden
      ? "display:none;"
      : `left:${rect.left - origin.left}px;top:${rect.top - origin.top}px;` +
        `width:${rect.width}px;height:${rect.height}px;` +
        (left || top || right || bottom
          ? `clip-path:inset(${top}px ${right}px ${bottom}px ${left}px);`
          : "");
    if (layout === entry.layout) return;
    entry.layout = layout;
    frame.style.cssText = `position:absolute;pointer-events:none;${layout}`;
  }
}
