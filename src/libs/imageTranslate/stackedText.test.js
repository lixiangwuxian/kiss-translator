import {
  joinStackedText,
  mergeStackedLines,
  restoreStackedResult,
} from "./stackedText";

const box = (left, top, width = 20, height = 20) => [
  [left, top],
  [left + width, top],
  [left + width, top + height],
  [left, top + height],
];
const column = (text, left, { top = 0, pitch = 24 } = {}) =>
  [...text].map((char, i) => ({
    text: char,
    poly: box(left, top + i * pitch),
  }));
const texts = (lines) => lines.map(({ text }) => text);

test("joins one-character lines and keeps ordinary lines", () => {
  expect(joinStackedText("縦\n書\nき\n。")).toEqual({
    text: "縦書き。",
    vertical: true,
  });
  expect(joinStackedText("縦\n\n書\n\nき").text).toBe("縦書き");
  expect(joinStackedText("縦\n書\nき\n\n文\n章\nだ").text).toBe(
    "縦書き\n\n文章だ"
  );
  for (const text of ["普通の\n文章", "A\nB\nC", "1\n2\n3", "上\n下", "縦"])
    expect(joinStackedText(text)).toEqual({ text, vertical: false });
});

test("merges stacked character boxes into right-to-left columns", () => {
  const first = column("縦書きの", 80);
  const second = column("文章", 40);
  // 模拟 OCR 按行输出：每行从左到右。
  const mixed = [...first, ...second].sort(
    (a, b) => a.poly[0][1] - b.poly[0][1] || a.poly[0][0] - b.poly[0][0]
  );
  const merged = mergeStackedLines(mixed);
  expect(texts(merged)).toEqual(["縦書きの", "文章"]);
  expect(merged[0]).toMatchObject({ vertical: true, poly: box(80, 0, 20, 92) });
});

test("joins a stray character to the vertical line above it", () => {
  expect(
    texts(
      mergeStackedLines([
        { text: "縦書き", poly: box(0, 0, 20, 66) },
        { text: "の", poly: box(1, 70) },
        { text: "字", poly: box(0, 94) },
      ])
    )
  ).toEqual(["縦書きの字"]);
});

test("does not merge horizontal characters, distant labels or Latin letters", () => {
  const horizontal = ["横書き文", "二行目だ", "三行目だ"].flatMap((text, row) =>
    [...text].map((char, i) => ({ text: char, poly: box(i * 22, row * 34) }))
  );
  const cases = [
    horizontal,
    column("甲乙丙", 0, { pitch: 80 }),
    column("ABC", 0),
    [...column("上下", 0), { text: "横書きの文章", poly: box(60, 0, 120, 20) }],
  ];
  for (const lines of cases) expect(mergeStackedLines(lines)).toBe(lines);
});

test("restores results without mutating the cached object", () => {
  const cached = { text: "縦\n書\nき", items: column("縦書き", 0) };
  const copy = JSON.parse(JSON.stringify(cached));
  const restored = restoreStackedResult(cached);
  expect(restored.text).toBe("縦書き");
  expect(restored.items).toHaveLength(1);
  expect(cached).toEqual(copy);

  const translated = restoreStackedResult({
    text: "縦\n書\nき",
    translation: { text: "竖\n排\n字", targetLanguage: "zh-CN" },
    layout: {
      regions: [{ id: "a", text: "縦\n書\nき", poly: box(0, 0) }, { id: "b" }],
    },
  });
  expect(translated.translation.text).toBe("竖排字");
  expect(translated.layout.regions).toEqual([
    { id: "a", text: "縦書き", vertical: true, poly: box(0, 0) },
    { id: "b" },
  ]);
  expect(
    restoreStackedResult({ items: [..."縦書き"].map((text) => ({ text })) })
  ).toMatchObject({ text: "縦書き", items: [{ text: "縦書き" }] });
});
