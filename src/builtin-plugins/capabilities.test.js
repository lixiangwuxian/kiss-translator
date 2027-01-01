import { resolveBuiltinCapabilities } from "./capabilities";
import { OPT_TRANS_LOCALAI, OPT_TRANS_OPENAI } from "../config/apiConstants";
import { builtinServiceDefinitions } from "./definitions";
import {
  projectApiCapabilities,
  supportsVlmApi,
} from "../config/serviceSelection";
jest.mock("../config/localModelTasks.json", () => ({
  ocrGroups: [{ id: "ocr-group" }],
  asrTimestamps: { asr: true },
  models: { asr: "asr", llm: "llm", vlm: "ocr-vlm" },
}));

const snapshotApi = (apiType, names, enabledCapabilities) => ({
  apiType,
  enabledCapabilities,
  provider: {
    ...builtinServiceDefinitions[apiType],
    apiVersion: 1,
    capabilities: Object.fromEntries(
      names.map((name) => [name, { handler: name, outputModes: ["complete"] }])
    ),
  },
});

test.each(
  Object.keys(builtinServiceDefinitions).filter(
    (type) =>
      type !== OPT_TRANS_LOCALAI &&
      !builtinServiceDefinitions[type].capabilities.chat
  )
)("%s cannot gain VLM capability from a saved descriptor", (apiType) => {
  const api = snapshotApi(apiType, ["parseImage"], ["parseImage"]);
  expect(resolveBuiltinCapabilities(api)).not.toHaveProperty("parseImage");
  expect(supportsVlmApi(api)).toBe(false);
});

test.each(
  Object.keys(builtinServiceDefinitions).filter(
    (type) =>
      type !== OPT_TRANS_LOCALAI &&
      builtinServiceDefinitions[type].capabilities.chat
  )
)("%s can enable VLM on an instance saved before vision support", (apiType) => {
  const old = snapshotApi(apiType, ["translate", "chat"], ["translate"]);
  expect(projectApiCapabilities(old).provider.capabilities).toHaveProperty(
    "parseImage"
  );
  // 升级不会替用户自动启用，也不会带回快照中不存在的其他能力。
  expect(supportsVlmApi(old)).toBe(false);
  expect(projectApiCapabilities(old).provider.capabilities).not.toHaveProperty(
    "dictionary"
  );
  expect(
    supportsVlmApi({ ...old, enabledCapabilities: ["translate", "parseImage"] })
  ).toBe(true);
});

test("supported native capabilities depend on model, independently of enabled selections", async () => {
  const api = {
    apiType: OPT_TRANS_LOCALAI,
    modelRef: "asr",
    enabledCapabilities: ["transcribe", "chat", "recognizeText"],
  };
  const supported = await resolveBuiltinCapabilities(api);
  expect(Object.keys(supported)).toEqual(["transcribe"]);
  expect(supported.transcribe.timestamps).toBe(true);
  expect(
    await resolveBuiltinCapabilities({ ...api, enabledCapabilities: [] })
  ).toEqual(supported);
  expect(
    await resolveBuiltinCapabilities({ ...api, modelRef: "missing" })
  ).toEqual({});
});

test("OCR groups have real coordinates while text VLM recognition does not", async () => {
  const api = {
    apiType: OPT_TRANS_LOCALAI,
    enabledCapabilities: ["recognizeText"],
  };
  const group = await resolveBuiltinCapabilities({
    ...api,
    modelRef: "ocr-group",
  });
  const vlm = await resolveBuiltinCapabilities({ ...api, modelRef: "vlm" });
  expect(group.recognizeText.coordinates).toBe(true);
  expect(vlm).not.toHaveProperty("recognizeText");
  expect(vlm.parseImage.coordinates).toBe(false);
  expect(vlm.parseImage.taskModes).toEqual(["doc", "table", "formula"]);
});

test("legacy user Hook argument mutation cannot alter another instance's compiled descriptors", async () => {
  const first = await resolveBuiltinCapabilities({ apiType: OPT_TRANS_OPENAI });
  first.translate.handler = "changed";
  first.translate.batch.supported = false;
  const second = await resolveBuiltinCapabilities({
    apiType: OPT_TRANS_OPENAI,
  });
  expect(second.translate.handler).toBe("translate");
  expect(second.translate.batch.supported).toBe(true);
});
