// 将 Firefox 构建产物改写为可独立签名、自动更新的 fork 版本，并生成更新清单。
// 只改 build/ 下的产物，不动 public/ 里的源清单，避免与上游产生合并冲突。
//
// prepare: node src/scripts/prepare-fork-firefox.mjs prepare <buildDir> <owner/repo> <buildNumber>
// updates: node src/scripts/prepare-fork-firefox.mjs updates <buildDir> <owner/repo> <tag> <xpi> <output>
import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";

// 发布后不可更改：Firefox 依靠该 ID 识别更新和保留用户数据。
const ADDON_ID = "kiss-translator-fork@lixiangwuxian.github.io";

const readJson = async (file) => JSON.parse(await fs.readFile(file, "utf8"));
const writeJson = (file, data) =>
  fs.writeFile(file, `${JSON.stringify(data, null, 2)}\n`);

async function prepare(buildDir, repo, buildNumber) {
  if (!/^[1-9]\d{0,8}$/.test(buildNumber))
    throw new Error(`Invalid build number: ${buildNumber}`);
  const manifestPath = path.join(buildDir, "manifest.json");
  const manifest = await readJson(manifestPath);
  // 上游版本占前三段，第四段留给 fork 的构建号，保证同一上游版本也能多次发布。
  if (!/^\d+\.\d+\.\d+$/.test(manifest.version))
    throw new Error(`Unexpected upstream version: ${manifest.version}`);
  manifest.version = `${manifest.version}.${buildNumber}`;
  manifest.homepage_url = `https://github.com/${repo}`;
  manifest.browser_specific_settings = {
    gecko: {
      id: ADDON_ID,
      update_url: `https://github.com/${repo}/releases/latest/download/updates.json`,
      // 网页文本会发送给用户选择的翻译服务，需如实声明。
      data_collection_permissions: { required: ["websiteContent"] },
    },
  };
  await writeJson(manifestPath, manifest);

  const locales = path.join(buildDir, "_locales");
  for (const locale of await fs.readdir(locales)) {
    const file = path.join(locales, locale, "messages.json");
    const messages = await readJson(file);
    messages.app_name.message += " (Fork)";
    await writeJson(file, messages);
  }
  console.log(manifest.version);
}

async function updates(buildDir, repo, tag, xpi, output) {
  const { version } = await readJson(path.join(buildDir, "manifest.json"));
  const hash = createHash("sha256")
    .update(await fs.readFile(xpi))
    .digest("hex");
  await writeJson(output, {
    addons: {
      [ADDON_ID]: {
        updates: [
          {
            version,
            update_link: `https://github.com/${repo}/releases/download/${tag}/${path.basename(xpi)}`,
            update_hash: `sha256:${hash}`,
          },
        ],
      },
    },
  });
}

const [command, ...args] = process.argv.slice(2);
if (command === "prepare" && args.length === 3) await prepare(...args);
else if (command === "updates" && args.length === 5) await updates(...args);
else throw new Error("Usage: prepare-fork-firefox.mjs prepare|updates ...");
