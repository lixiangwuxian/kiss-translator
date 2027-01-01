/**
 * @file stackedText.js
 * @description 还原被识别成“每行一个字”的竖排文字：
 * OCR 可能把竖排的每个字单独成框，视觉模型则可能逐字换行输出。
 */

import {
  bounds,
  charCount,
  CJK_RE,
  isVerticalLines,
  sortVerticalLines,
} from "./textOrientation";

const compact = (text) => String(text || "").replace(/\s/g, "");
// 竖排中两位数字和叠用的叹号、问号常并排占一格，按单字对待。
const isSingle = (text) =>
  charCount(text) === 1 || /^(\d{2}|[!?！？]{2})$/.test(compact(text));
const mostlyCjk = (texts) =>
  texts.filter((text) => CJK_RE.test(text)).length * 2 >= texts.length;
const median = (values) =>
  [...values].sort((a, b) => a - b)[values.length >> 1];

/** 将连续三行及以上的单字行拼回一行；没有这种情况时原样返回。 */
export function joinStackedText(text) {
  if (typeof text !== "string" || !text.includes("\n"))
    return { text, vertical: false };
  let lines = text.split(/\r?\n/);
  const filled = lines.filter((line) => line.trim());
  // 逐字之间都隔着空行时，空行不代表分段。
  if (
    filled.every(isSingle) &&
    lines.every((line, i) => !line.trim() || !lines[i + 1]?.trim())
  )
    lines = filled;

  const output = [];
  let run = [];
  let joined = 0;
  const flush = () => {
    if (run.length >= 3 && mostlyCjk(run)) {
      output.push(run.map(compact).join(""));
      joined += run.length;
    } else output.push(...run);
    run = [];
  };
  for (const line of lines) {
    if (isSingle(line)) run.push(line);
    else {
      flush();
      output.push(line);
    }
  }
  flush();
  if (!joined) return { text, vertical: false };
  return {
    text: output.join("\n"),
    vertical: joined * 2 > charCount(text),
  };
}

const centerX = ({ box }) => box.left + box.width / 2;
const centerY = ({ box }) => box.top + box.height / 2;

/** 横向字距比纵向更近时，这些单字属于横排的各行，不能按列合并。 */
function readsHorizontally(column, singles) {
  const vertical = [];
  const horizontal = [];
  column.forEach((entry, i) => {
    const next = column[i + 1];
    if (entry.single && next?.single)
      vertical.push(centerY(next) - centerY(entry));
    if (!entry.single) return;
    const distances = singles
      .filter(
        (other) =>
          !column.includes(other) &&
          Math.abs(centerY(other) - centerY(entry)) <
            Math.max(other.box.height, entry.box.height) / 2
      )
      .map((other) => Math.abs(centerX(other) - centerX(entry)));
    if (distances.length) horizontal.push(Math.min(...distances));
  });
  return (
    vertical.length > 0 &&
    horizontal.length > 0 &&
    median(horizontal) < median(vertical)
  );
}

/** 把上下相邻、左右对齐的单字框合并成竖排的列；无可合并时返回原数组。 */
export function mergeStackedLines(lines) {
  const entries = lines
    .filter((line) => line.text?.trim())
    .map((line) => {
      const box = bounds(line.poly);
      const single = isSingle(line.text);
      return {
        line,
        box,
        single,
        eligible: single || box.height >= box.width * 1.5,
      };
    });
  const singles = entries.filter((entry) => entry.single);
  if (singles.length < 2) return lines;

  const columns = [];
  const ordered = entries
    .filter((entry) => entry.eligible)
    .sort((a, b) => a.box.top - b.box.top);
  for (const entry of ordered) {
    let best;
    let bestGap = Infinity;
    for (const column of columns) {
      const last = column[column.length - 1];
      // “一”很扁、“卜”很窄，以列内最大的字宽或字高作为字号。
      const size = Math.max(
        ...[...column, entry].map(({ box, single }) =>
          single ? Math.max(box.width, box.height) : box.width
        )
      );
      const gap = entry.box.top - (last.box.top + last.box.height);
      if (
        Math.abs(centerX(entry) - centerX(last)) < size / 2 &&
        gap > -size / 2 &&
        gap <= size &&
        gap < bestGap
      ) {
        best = column;
        bestGap = gap;
      }
    }
    if (best) best.push(entry);
    else columns.push([entry]);
  }

  const stacked = columns.filter(
    (column) =>
      column.length > 1 &&
      column.some(({ single }) => single) &&
      mostlyCjk(column.map(({ line }) => line.text)) &&
      !readsHorizontally(column, singles)
  );
  const textLength = (column) =>
    column.reduce((sum, { line }) => sum + charCount(line.text), 0);
  // 仅两个字上下排列时证据不足，须有其他竖排列，或整张图只有这一列。
  const hasEvidence =
    stacked.some((column) => textLength(column) >= 3) ||
    isVerticalLines(lines) ||
    stacked[0]?.length === entries.length;
  const merged = hasEvidence ? stacked : [];
  if (!merged.length) return lines;

  const replaced = new Map();
  for (const column of merged) {
    const left = Math.min(...column.map(({ box }) => box.left));
    const top = Math.min(...column.map(({ box }) => box.top));
    const right = Math.max(...column.map(({ box }) => box.left + box.width));
    const bottom = Math.max(...column.map(({ box }) => box.top + box.height));
    column.forEach(({ line }, i) =>
      replaced.set(
        line,
        i === 0 && {
          ...line,
          text: column.map((entry) => compact(entry.line.text)).join(""),
          poly: [
            [left, top],
            [right, top],
            [right, bottom],
            [left, bottom],
          ],
          vertical: true,
        }
      )
    );
  }
  const result = lines.flatMap((line) =>
    replaced.has(line) ? replaced.get(line) || [] : [line]
  );
  return isVerticalLines(result) ? sortVerticalLines(result) : result;
}

const hasPoly = (item) =>
  Array.isArray(item.poly) &&
  item.poly.length >= 3 &&
  item.poly.every((point) => point?.every?.(Number.isFinite));

/** 规整识别服务的返回结果，不修改传入对象（它可能来自缓存）。 */
export function restoreStackedResult(result) {
  if (!result || typeof result !== "object") return result;
  const next = { ...result };
  const whole = joinStackedText(result.text);
  if (whole.text !== result.text) next.text = whole.text;
  if (whole.vertical) next.vertical = true;

  if (result.translation?.text) {
    const { text } = joinStackedText(result.translation.text);
    if (text !== result.translation.text)
      next.translation = { ...result.translation, text };
  }
  if (result.layout?.regions)
    next.layout = {
      ...result.layout,
      regions: result.layout.regions.map((region) => {
        const text = joinStackedText(region.text);
        const translation = joinStackedText(region.translation);
        if (
          text.text === region.text &&
          translation.text === region.translation
        )
          return region;
        return {
          ...region,
          ...(text.text !== undefined && { text: text.text }),
          ...(translation.text !== undefined && {
            translation: translation.text,
          }),
          ...((text.vertical || translation.vertical) && { vertical: true }),
        };
      }),
    };

  if (
    Array.isArray(result.items) &&
    result.items.length &&
    !result.items.some((item) => item.translation || item.error)
  ) {
    const filled = result.items.filter((item) => item.text?.trim());
    if (filled.length && filled.every(hasPoly)) {
      const items = mergeStackedLines(
        result.items.map((item) => {
          const { text, vertical } = joinStackedText(item.text);
          return text === item.text
            ? item
            : { ...item, text, ...(vertical && { vertical }) };
        })
      );
      if (
        items.length !== result.items.length ||
        items.some((item, i) => item !== result.items[i])
      ) {
        next.items = items;
        next.text = items
          .map((item) => item.text?.trim())
          .filter(Boolean)
          .join("\n");
      }
    } else if (!filled.some((item) => item.poly)) {
      const source = filled.map((item) => item.text).join("\n");
      const { text, vertical } = joinStackedText(source);
      if (text !== source) {
        next.text = text;
        next.items = text.split("\n").map((line) => ({ text: line }));
        if (vertical) next.vertical = true;
      }
    }
  }
  return next;
}
