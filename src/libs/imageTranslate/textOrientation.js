/**
 * @file textOrientation.js
 * @description 判断识别文字是否竖排，并按竖排习惯（从右到左、从上到下）排序。
 */

export const CJK_RE =
  /[\u3040-\u30ff\uac00-\ud7af\uff66-\uff9f]|\p{Script=Han}|\p{Script=Hangul}/u;

export const bounds = (poly) => {
  const xs = poly.map(([x]) => x);
  const ys = poly.map(([, y]) => y);
  const left = Math.min(...xs);
  const top = Math.min(...ys);
  return {
    left,
    top,
    width: Math.max(...xs) - left,
    height: Math.max(...ys) - top,
  };
};
export const charCount = (text) =>
  [...String(text || "").replace(/\s/g, "")].length;

/** 多行文字以字数较多的方向为准；单字行无法判断方向，不参与。 */
export function isVerticalLines(lines) {
  let vertical = 0;
  let horizontal = 0;
  for (const { text, poly } of lines) {
    const count = charCount(text);
    if (count < 2) continue;
    const { width, height } = bounds(poly);
    if (height >= width * 1.5) vertical += count;
    else horizontal += count;
  }
  return vertical > horizontal;
}

/** 竖排各列从右到左阅读，同一列内从上到下。 */
export function sortVerticalLines(lines) {
  const columns = [];
  const entries = lines
    .map((line) => ({ line, box: bounds(line.poly) }))
    .map((entry) => ({ ...entry, x: entry.box.left + entry.box.width / 2 }))
    .sort((a, b) => b.x - a.x);
  for (const entry of entries) {
    const column = columns[columns.length - 1];
    if (column && column[0].x - entry.x < column[0].box.width / 2)
      column.push(entry);
    else columns.push([entry]);
  }
  return columns.flatMap((column) =>
    column.sort((a, b) => a.box.top - b.box.top).map(({ line }) => line)
  );
}

/**
 * 译文是否应按竖排绘制。优先采用识别阶段根据逐行坐标得出的结论；
 * 只有整块区域坐标时无法看到行方向，仅对明显细高的中日韩文字按竖排处理。
 */
export function isVerticalRow(row) {
  if (typeof row.vertical === "boolean") return row.vertical;
  if (row.source !== undefined && charCount(row.source) < 2) return false;
  const { width, height } = bounds(row.poly);
  if (row.isRegion || row.regionPoly)
    return CJK_RE.test(row.source || "") && height >= width * 2;
  return height >= width * 1.5;
}
