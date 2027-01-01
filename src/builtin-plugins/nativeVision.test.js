import { invokeImageProvider } from "../fileTranslation/imageProvider";
import { fetchData } from "../libs/fetch";

jest.mock("query-string", () => ({
  stringify: (obj) => new URLSearchParams(obj).toString(),
}));
jest.mock("@streamparser/json", () =>
  jest.requireActual("../../node_modules/@streamparser/json/dist/cjs/index.js")
);
jest.mock("../libs/fetch", () => ({
  fetchData: jest.fn(),
  fetchStream: jest.fn(),
}));
jest.mock("../libs/docInfo", () => ({ getDocInfo: () => ({}) }));
jest.mock("../libs/browser", () => ({
  browser: { storage: { local: { get: async () => ({}) } } },
  isBg: () => true,
}));
// 缓存依赖 IndexedDB，这里只验证原生接口的调用链。
jest.mock("../fileTranslation/resultCache", () => ({
  cachedFileResult: ({ run }) => run(),
}));
jest.mock("../providers/backgroundInvocation", () => ({
  invokeBackgroundPlugin: jest.fn(),
}));

test("a native OpenAI-compatible service sends the image and returns its text", async () => {
  fetchData.mockResolvedValue({
    choices: [{ message: { content: "Hello\nWorld" } }],
  });
  const blob = {
    type: "image/png",
    size: 3,
    arrayBuffer: async () => new Uint8Array([1, 2, 3]).buffer,
  };
  Object.setPrototypeOf(blob, Blob.prototype);
  const result = await invokeImageProvider(
    {
      apiSlug: "mine",
      apiType: "OpenAI",
      sourceType: "network",
      url: "https://example.test/v1/chat/completions",
      key: "test",
      model: "unknown-vision-model",
      thinkingMode: "disabled",
      thinkingEffort: "_default",
      thinkingFormat: "enable_thinking",
      fetchInterval: 0,
      fetchLimit: 1,
      httpTimeout: 10,
    },
    "parseImage",
    { blob, size: { width: 10, height: 10 } },
    new AbortController().signal,
    { prompt: "Extract the text" }
  );
  expect(result.items.map((item) => item.text)).toEqual(["Hello", "World"]);

  const body = JSON.parse(fetchData.mock.calls[0][1].body);
  expect(body.enable_thinking).toBe(false);
  expect(body.messages[body.messages.length - 1].content).toEqual([
    { type: "image_url", image_url: { url: "data:image/png;base64,AQID" } },
    { type: "text", text: "Extract the text" },
  ]);
});
