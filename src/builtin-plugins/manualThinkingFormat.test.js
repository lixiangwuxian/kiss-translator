import { applyManualThinkingFormat } from "./thinking";
import { getThinkingFormatOptions } from "./thinkingCapabilities";
import { genTransReq } from "../apis/trans";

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

const apply = (api) => {
  const body = {};
  applyManualThinkingFormat(body, {
    apiType: "OpenAI",
    model: "unknown-model",
    thinkingMode: "disabled",
    thinkingEffort: "_default",
    ...api,
  });
  return body;
};

test.each([
  ["thinking", { type: "disabled" }, { type: "enabled" }],
  ["enable_thinking", false, true],
  ["reasoning_effort", "none", "medium"],
  [
    "chat_template_kwargs",
    { enable_thinking: false },
    { enable_thinking: true },
  ],
  ["reasoning", { effort: "none" }, { enabled: true }],
])("%s maps both thinking modes", (thinkingFormat, disabled, enabled) => {
  expect(apply({ thinkingFormat })).toEqual({ [thinkingFormat]: disabled });
  expect(apply({ thinkingFormat, thinkingMode: "enabled" })).toEqual({
    [thinkingFormat]: enabled,
  });
});

test("does nothing unless an unknown model has a valid explicit format", () => {
  const thinkingFormat = "enable_thinking";
  expect(apply({})).toEqual({});
  expect(apply({ thinkingFormat: "bogus" })).toEqual({});
  expect(apply({ thinkingFormat, thinkingMode: "auto" })).toEqual({});
  expect(apply({ thinkingFormat, model: "gpt-5.4" })).toEqual({});
  expect(
    apply({ thinkingFormat, apiType: "OpenRouter", thinkingEffort: "none" })
  ).toEqual({});
});

test("native protocols only accept their own fields", () => {
  expect(getThinkingFormatOptions("Gemini")).toEqual([]);
  expect(getThinkingFormatOptions("Claude").map((item) => item.value)).toEqual([
    "thinking",
  ]);
  expect(
    apply({
      apiType: "Claude",
      thinkingFormat: "thinking",
      thinkingMode: "enabled",
    })
  ).toEqual({ thinking: { type: "adaptive" } });
});

test("translation requests send the format and let custom body override it", async () => {
  const request = async (customBody) => {
    const [, init] = await genTransReq({
      apiType: "OpenAI",
      apiSlug: "OpenAI",
      url: "https://example.test/v1/chat/completions",
      key: "test",
      model: "unknown-model",
      thinkingMode: "disabled",
      thinkingEffort: "_default",
      thinkingFormat: "enable_thinking",
      renderedPrompts: { systemPrompt: "Translate", userPrompt: "Hello" },
      texts: ["Hello"],
      customBody,
    });
    return JSON.parse(init.body);
  };
  expect((await request("")).enable_thinking).toBe(false);
  expect((await request('"enable_thinking": true')).enable_thinking).toBe(true);
});
