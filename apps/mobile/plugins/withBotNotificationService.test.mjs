import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodeModule from "node:module";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import { expect, it } from "vite-plus/test";

const require = NodeModule.createRequire(import.meta.url);
const { IOSConfig } = require("expo/config-plugins");
const plist = require("@expo/plist").default;
const { configureBotNotificationService } = require("./withBotNotificationService.cjs");

it("embeds one notification service with its display assets and the same app group on repeat prebuild", () => {
  const appRoot = NodePath.resolve(import.meta.dirname, "..");
  const template = NodePath.join(
    NodePath.dirname(require.resolve("expo/package.json")),
    "template.tgz",
  );
  using work = NodeFS.mkdtempDisposableSync(
    NodePath.join(NodeOS.tmpdir(), "bot-notification-project-"),
  );
  const iosRoot = NodePath.join(work.path, "ios");
  const projectFile = NodePath.join(iosRoot, "HelloWorld.xcodeproj", "project.pbxproj");
  NodeFS.mkdirSync(NodePath.dirname(projectFile), { recursive: true });
  NodeFS.writeFileSync(
    projectFile,
    NodeChildProcess.execFileSync("tar", [
      "-xOf",
      template,
      "package/ios/HelloWorld.xcodeproj/project.pbxproj",
    ]),
  );
  const config = {
    name: "T3",
    version: "2.3.0",
    ios: { bundleIdentifier: "example.t3", buildNumber: "7" },
  };
  const rebuild = () => {
    const project = IOSConfig.XcodeUtils.getPbxproj(work.path);
    configureBotNotificationService(project, config, iosRoot, appRoot);
    const serialized = project.writeSync();
    NodeFS.writeFileSync(projectFile, serialized);
    return serialized;
  };
  const first = rebuild();
  expect(rebuild()).toBe(first);
  const project = IOSConfig.XcodeUtils.getPbxproj(work.path);
  const objects = project.hash.project.objects;
  const targetEntry = Object.entries(objects.PBXNativeTarget).find(
    ([, target]) =>
      typeof target === "object" && target.name.replaceAll('"', "") === "BotNotificationService",
  );
  expect(targetEntry).toBeDefined();
  const [targetId, target] = targetEntry;
  const app = project.getFirstTarget().firstTarget;
  expect(app.dependencies.map((item) => objects.PBXTargetDependency[item.value].target)).toContain(
    targetId,
  );
  const embedded = app.buildPhases.flatMap(({ value }) =>
    (objects.PBXCopyFilesBuildPhase[value]?.files ?? []).map(
      (item) => objects.PBXBuildFile[item.value].fileRef,
    ),
  );
  expect(embedded).toContain(target.productReference);
  const dir = NodePath.join(iosRoot, "BotNotificationService");
  expect(plist.parse(NodeFS.readFileSync(NodePath.join(dir, "Info.plist"), "utf8"))).toMatchObject({
    T3BotAvatarAppGroup: "group.example.t3",
    NSExtension: { NSExtensionPointIdentifier: "com.apple.usernotifications.service" },
  });
  expect(
    plist.parse(
      NodeFS.readFileSync(NodePath.join(dir, "BotNotificationService.entitlements"), "utf8"),
    ),
  ).toEqual({ "com.apple.security.application-groups": ["group.example.t3"] });
  const copied = target.buildPhases.flatMap(({ value }) =>
    (objects.PBXResourcesBuildPhase[value]?.files ?? []).map((item) =>
      objects.PBXFileReference[objects.PBXBuildFile[item.value].fileRef].name.replaceAll('"', ""),
    ),
  );
  expect(copied.sort()).toEqual(
    NodeFS.readdirSync(NodePath.resolve(appRoot, "../../assets/bots/orca"))
      .filter((name) => name.endsWith(".webp"))
      .sort(),
  );
  for (const name of copied)
    expect(NodeFS.statSync(NodePath.join(dir, name)).size).toBeGreaterThan(0);
});
