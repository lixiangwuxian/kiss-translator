import {
  isVerticalLines,
  isVerticalRow,
  sortVerticalLines,
} from "./textOrientation";

const box = (left, top, width, height) => [
  [left, top],
  [left + width, top],
  [left + width, top + height],
  [left, top + height],
];

test("detects vertical lines by the direction holding most characters", () => {
  const vertical = { text: "縦書きの文章", poly: box(0, 0, 20, 120) };
  const horizontal = { text: "横書", poly: box(0, 0, 40, 20) };
  expect(isVerticalLines([vertical, horizontal])).toBe(true);
  expect(isVerticalLines([horizontal])).toBe(false);
  expect(isVerticalLines([{ text: "I", poly: box(0, 0, 5, 20) }])).toBe(false);
});

test("reads vertical columns right to left and top to bottom", () => {
  const lines = [
    { text: "3", poly: box(0, 0, 20, 100) },
    { text: "2b", poly: box(41, 60, 20, 40) },
    { text: "2a", poly: box(40, 0, 20, 50) },
    { text: "1", poly: box(80, 5, 20, 100) },
  ];
  expect(sortVerticalLines(lines).map(({ text }) => text)).toEqual([
    "1",
    "2a",
    "2b",
    "3",
  ]);
});

test("trusts line analysis over box shape and is stricter for whole regions", () => {
  const tall = { source: "縦書き", poly: box(0, 0, 20, 60) };
  expect(isVerticalRow(tall)).toBe(true);
  expect(isVerticalRow({ ...tall, vertical: false })).toBe(false);
  expect(isVerticalRow({ ...tall, source: "縦" })).toBe(false);
  expect(
    isVerticalRow({
      source: "A narrow paragraph",
      poly: box(0, 0, 20, 60),
      isRegion: true,
    })
  ).toBe(false);
  expect(isVerticalRow({ ...tall, isRegion: true })).toBe(true);
});
