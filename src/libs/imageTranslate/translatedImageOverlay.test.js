import { TranslatedImageOverlay, overlayRows } from "./translatedImageOverlay";

const poly = [
  [0, 0],
  [10, 0],
  [10, 10],
  [0, 10],
];
const textPoly = poly.map(([x, y]) => [x + 1, y + 1]);

describe("overlayRows", () => {
  test("prefers tight text bounds and skips items without text or position", () => {
    expect(
      overlayRows([
        { translation: " 甲 ", poly, textPoly },
        { translation: "乙", poly: null, regionPoly: poly },
        { translation: "丙", poly: null },
        { translation: "", poly },
      ])
    ).toEqual([
      { target: "甲", poly: textPoly, source: "" },
      { target: "乙", poly, source: "" },
    ]);
  });

  test("never paints over whole illustrations or tables", () => {
    expect(
      overlayRows([
        { translation: "图", type: "image", poly },
        { translation: "图中文字", type: "image", poly, textPoly },
        { translation: "表", type: "table", poly, textPoly },
      ])
    ).toEqual([{ target: "图中文字", poly: textPoly, source: "" }]);
  });
});

describe("TranslatedImageOverlay", () => {
  let frames;
  let image;
  let overlay;
  let onChange;
  const flushFrame = () => frames.splice(0).forEach((callback) => callback());
  const host = () => document.querySelector(".kt-image-translated-overlay");
  const buttons = () => host().shadowRoot.querySelectorAll("button");
  const frame = () => host().shadowRoot.firstElementChild;

  beforeEach(() => {
    frames = [];
    jest
      .spyOn(window, "requestAnimationFrame")
      .mockImplementation((callback) => frames.push(callback));
    jest.spyOn(window, "cancelAnimationFrame").mockImplementation(() => {
      frames = [];
    });
    image = document.createElement("img");
    image.src = "https://example.com/a.png";
    image.getBoundingClientRect = () => ({
      left: 20,
      top: 30,
      right: 220,
      bottom: 130,
      width: 200,
      height: 100,
    });
    document.body.appendChild(image);
    onChange = jest.fn();
    overlay = new TranslatedImageOverlay({ onChange });
    overlay.show(image, document.createElement("canvas"));
  });

  afterEach(() => {
    overlay.clear();
    document.body.innerHTML = "";
    jest.restoreAllMocks();
  });

  test("covers the image and toggles between translated and original", () => {
    expect(frame().style.left).toBe("20px");
    expect(frame().style.width).toBe("200px");
    expect(overlay.getState(image)).toBe("shown");
    const canvas = host().shadowRoot.querySelector("canvas");
    buttons()[0].click();
    expect(overlay.getState(image)).toBe("hidden");
    expect(canvas.style.visibility).toBe("hidden");
    buttons()[0].click();
    expect(canvas.style.visibility).toBe("visible");
    expect(onChange).toHaveBeenCalledTimes(3);
  });

  test("its buttons do not trigger page click handlers", () => {
    const pageClick = jest.fn();
    document.addEventListener("click", pageClick);
    buttons()[1].click();
    document.removeEventListener("click", pageClick);
    expect(pageClick).not.toHaveBeenCalled();
    expect(host()).toBeNull();
    expect(overlay.getState(image)).toBe("");
  });

  test("follows layout changes and disappears when the image is replaced or removed", () => {
    image.getBoundingClientRect = () => ({
      left: 50,
      top: 30,
      right: 250,
      bottom: 130,
      width: 200,
      height: 100,
    });
    flushFrame();
    expect(frame().style.left).toBe("50px");
    image.src = "https://example.com/b.png";
    flushFrame();
    expect(host()).toBeNull();
    expect(frames).toHaveLength(0);

    overlay.show(image, document.createElement("canvas"));
    image.remove();
    flushFrame();
    expect(host()).toBeNull();
  });
});
