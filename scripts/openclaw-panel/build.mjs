// Regenerate from openclaw/openclaw v2026.12.2 (8c9b2cb02e839b61a73c9ed0c605fb02f49f51c7).
// Install the upstream UI dependencies, then run this script with its checkout path. Add "files" to rebuild the conversation file panel.
import * as NodeFSP from "node:fs/promises";
import * as NodeCrypto from "node:crypto";
import * as NodeModule from "node:module";
import * as NodePath from "node:path";
import * as NodeURL from "node:url";

const source = await NodeFSP.realpath(process.argv[2]);
const ui = NodePath.join(source, "ui");
const upstreamPackage = JSON.parse(
  await NodeFSP.readFile(NodePath.join(source, "package.json"), "utf8"),
);
if (upstreamPackage.version !== "2026.12.2") throw new Error("Expected OpenClaw v2026.12.2");
const requireUI = NodeModule.createRequire(NodePath.join(ui, "package.json"));
const load = (id) => import(NodeURL.pathToFileURL(requireUI.resolve(id)).href);
const { build, runnerImport } = await load("vite");
const solid = requireUI("@solidjs/vite-plugin").default;
const dest = NodeURL.fileURLToPath(
  new URL("../../packages/client-runtime/src/openclaw-panel/vendor/", import.meta.url),
);
const sourcePackages = [
  "normalization-core",
  "session-url-contract",
  "gateway-client",
  "gateway-protocol",
  "workboard-contract",
  "model-catalog-core",
  "media-core",
  "net-policy",
];
const filesPanel = process.argv[3] === "files";
const transfer = NodeURL.fileURLToPath(new URL("files-transfer.js", import.meta.url));
const fileAdapters = {
  "api/artifact-download.ts": ["downloadArtifact", "resolveArtifactDownloadSource"],
  "api/session-file-download.ts": ["downloadSessionFile"],
  "api/artifact-download-url.ts": ["isHttpArtifactDownloadUrl"],
};
async function embeddedAssets() {
  const dir = NodePath.join(ui, "public/file-icons");
  const entries = await NodeFSP.readdir(dir, { recursive: true });
  const images = await Promise.all(
    entries
      .filter((file) => file.endsWith(".svg"))
      .map(async (file) => [
        "file-icons/" + file.split(NodePath.sep).join("/"),
        "data:image/svg+xml;base64," +
          (await NodeFSP.readFile(NodePath.join(dir, file))).toString("base64"),
      ]),
  );
  const worker = await NodeFSP.readFile(NodePath.join(ui, "public/pdf-preview-worker.js"), "utf8");
  return `const images = ${JSON.stringify(Object.fromEntries(images))};
let worker;
export function controlUiPublicAssetPath(name) {
  if (name === "pdf-preview-worker.js") return worker ??= URL.createObjectURL(new Blob([${JSON.stringify(worker)}], {type: "text/javascript"}));
  return images[name] ?? "";
}
export const inferControlUiPublicAssetPath = controlUiPublicAssetPath;`;
}
function replaceUpstream(source, before, after) {
  if (!source.includes(before))
    throw new Error("OpenClaw Files adapter no longer matches upstream source");
  return source.replace(before, after);
}
const config = {
  root: ui,
  configFile: false,
  publicDir: false,
  logLevel: "warn",
  define: { "process.env.NODE_ENV": '"production"' },
  resolve: {
    dedupe: ["solid-js", "@solidjs/web", "@solidjs/signals"],
    alias: [
      { find: "@control-ui", replacement: NodePath.join(ui, "src") },
      ...sourcePackages.flatMap((name) => [
        {
          find: new RegExp("^@openclaw/" + name + "/(.+)$"),
          replacement: NodePath.join(source, "packages", name, "src", "$1.ts"),
        },
        {
          find: "@openclaw/" + name,
          replacement: NodePath.join(source, "packages", name, "src/index.ts"),
        },
      ]),
    ],
  },
  plugins: [
    ...solid({ performanceTracks: false }),
    {
      name: "embedded-control-ui-locale",
      async load(id) {
        if (filesPanel) {
          const relative = NodePath.relative(NodePath.join(ui, "src"), id)
            .split(NodePath.sep)
            .join("/");
          if (Object.hasOwn(fileAdapters, relative))
            return `export { ${fileAdapters[relative].join(", ")} } from ${JSON.stringify(transfer)};`;
          if (relative === "app/public-assets.ts") return embeddedAssets();
          if (relative.endsWith("/chat-file-download-button.tsx"))
            return (
              `import { saveOriginal } from ${JSON.stringify(transfer)};\n` +
              replaceUpstream(
                await NodeFSP.readFile(id, "utf8"),
                'const link = document.createElement("a");\n          link.href = file.url;\n          link.download = file.filename;\n          link.click();',
                "await saveOriginal(file.url, file.filename);",
              )
            );
          if (relative.endsWith("/chat-pdf-worker.ts"))
            return replaceUpstream(
              await NodeFSP.readFile(id, "utf8"),
              '"blob:" + location.origin + "/"',
              '"blob:" + globalThis.origin + "/"',
            );
          if (relative.endsWith("/chat-pdf-preview.tsx"))
            return (
              `import { readFileResponse } from ${JSON.stringify(transfer)};\n` +
              replaceUpstream(
                await NodeFSP.readFile(id, "utf8"),
                "await fetch(original?.url ?? src,",
                "await readFileResponse(original?.url ?? src,",
              )
            );
          if (relative.endsWith("/chat-session-workspace-content.runtime.ts"))
            return (
              `import { renewArtifactFile } from ${JSON.stringify(transfer)};\n` +
              replaceUpstream(
                await NodeFSP.readFile(id, "utf8"),
                "const downloaded = await download(signal);",
                'if (isHttpArtifactDownloadUrl(url ?? "")) return renewArtifactFile(result, signal);\n      const downloaded = await download(signal);',
              )
            );
        }
        if (id === NodePath.join(ui, "src/i18n/lib/registry.ts"))
          return "export async function loadLazyLocaleTranslation() { return window.openClawPanelLocale; }";
      },
    },
  ],
  build: {
    target: "es2022",
    write: false,
    license: { fileName: "THIRD_PARTY_NOTICES.md" },
    cssCodeSplit: false,
    assetsInlineLimit: 0,
    lib: {
      entry: NodeURL.fileURLToPath(
        new URL(filesPanel ? "files.jsx" : "entry.jsx", import.meta.url),
      ),
      name: "OpenClawPanel",
      formats: ["iife"],
    },
    rolldownOptions: { output: { codeSplitting: false } },
  },
};
const output = await build(config);
const files = (Array.isArray(output) ? output : [output]).flatMap((result) => result.output);
const script = files
  .find((file) => file.type === "chunk")
  .code.replaceAll(/<\/script/gi, "<\\/script");
const css = files
  .filter((file) => file.fileName.endsWith(".css"))
  .map((file) => file.source)
  .join("\n");
const frameCss = filesPanel
  ? ""
  : await NodeFSP.readFile(new URL("panel.css", import.meta.url), "utf8");
const scriptHash = NodeCrypto.createHash("sha256").update(script).digest("base64");
const notices = files.find((file) => file.fileName === "THIRD_PARTY_NOTICES.md");
const license = await NodeFSP.readFile(NodePath.join(source, "LICENSE"), "utf8");
const attribution = (license + "\n" + notices.source)
  .replaceAll("&", "&amp;")
  .replaceAll("<", "&lt;");
const html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'sha256-${scriptHash}'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; ${filesPanel ? "worker-src blob:; frame-src blob:; " : ""}form-action 'none'; base-uri 'none'"><style>${css}\n${frameCss}</style></head><body><template id="openclaw-licenses">OpenClaw v2026.12.2, openclaw/openclaw@8c9b2cb02e839b61a73c9ed0c605fb02f49f51c7\n${attribution}</template><main id="root"></main><script>${script}</script></body></html>`;
await NodeFSP.mkdir(dest, { recursive: true });
await NodeFSP.writeFile(NodePath.join(dest, filesPanel ? "files.html" : "panel.html"), html);
await NodeFSP.writeFile(
  NodePath.join(dest, filesPanel ? "FILES_THIRD_PARTY_NOTICES.md" : "THIRD_PARTY_NOTICES.md"),
  notices.source,
);
await NodeFSP.copyFile(NodePath.join(source, "LICENSE"), NodePath.join(dest, "LICENSE"));
const upstream = async (file) =>
  (
    await runnerImport(NodePath.join(source, file), {
      root: source,
      resolve: config.resolve,
    })
  ).module;
const { loadControlUiSourceCatalog } = await upstream("scripts/lib/control-ui-i18n-catalog.ts");
const { flattenTranslations } = await upstream("scripts/lib/control-ui-i18n-sync-plan.ts");
const { materializeControlUiLocaleCatalog, loadControlUiTranslationMemory } = await upstream(
  "scripts/lib/control-ui-i18n-catalog-values.ts",
);
const namespaces = new Set([
  "usage",
  "pluginsPage",
  "pluginConsent",
  "cron",
  "common",
  "tabs",
  "settings",
  "agentScope",
  "hub",
  "agents",
  "runtimeErrors",
  "providerUsage",
  "sessions",
  "config",
  "actions",
  "sidebar",
  "connection",
  "nav",
  "configPage",
  "time",
  "shared",
  "errors",
  "subtitles",
  "help",
  "units",
  "providerStatus",
  "form",
  "dates",
  "format",
  "timeAgo",
  "duration",
  "tools",
  "access",
  "agentPicker",
  "update",
  "updates",
  "provider",
  "credentials",
]);
const translations = new Map(
  [...flattenTranslations(loadControlUiSourceCatalog())].filter(([key]) =>
    filesPanel
      ? /^(chat\.(workspaceFiles|detailPanel|sidePanel|attachments|fileReader)|common\.|actions\.|filePreview\.|codeBlock\.|timeAgo\.|diff\.)/.test(
          key,
        )
      : namespaces.has(key.split(".")[0]),
  ),
);
for (const locale of ["zh-CN", "ja-JP", "de", "es", "fr", "ko", "sv", "ru", "pt-BR"]) {
  const memory = loadControlUiTranslationMemory(
    NodePath.join(ui, "src/i18n/.i18n", locale + ".tm.jsonl"),
  );
  const catalog = materializeControlUiLocaleCatalog(translations, memory);
  await NodeFSP.writeFile(
    NodePath.join(dest, (filesPanel ? "files-" : "") + locale + ".json"),
    JSON.stringify(catalog) + "\n",
  );
}
