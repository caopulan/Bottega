"use strict";

const fs = require("node:fs");
const path = require("node:path");
const plist = require("@expo/plist").default;
const { withXcodeProject } = require("expo/config-plugins");

const targetName = "BotNotificationService";
const cacheFile = "BotNotificationAvatar.swift";
const serviceFile = "NotificationService.swift";

function configureBotNotificationService(project, config, platformRoot, appRoot) {
  const bundleId = config.ios.bundleIdentifier;
  const extensionId = `${bundleId}.bot-notifications`;
  const groupId = `group.${bundleId}`;
  const targetRoot = path.join(platformRoot, targetName);
  fs.mkdirSync(targetRoot, { recursive: true });
  fs.copyFileSync(
    path.join(__dirname, "bot-notification", serviceFile),
    path.join(targetRoot, serviceFile),
  );
  fs.copyFileSync(
    path.join(appRoot, "modules/t3-private-push/ios", cacheFile),
    path.join(targetRoot, cacheFile),
  );
  const mascots = path.resolve(appRoot, "../../assets/bots/orca");
  const resources = fs
    .readdirSync(mascots)
    .filter((name) => /^[A-Z]\d\.webp$/.test(name))
    .sort();
  for (const name of resources)
    fs.copyFileSync(path.join(mascots, name), path.join(targetRoot, name));
  const entitlementsFile = `${targetName}.entitlements`;
  fs.writeFileSync(
    path.join(targetRoot, entitlementsFile),
    plist.build({
      "com.apple.security.application-groups": [groupId],
    }),
  );
  fs.writeFileSync(
    path.join(targetRoot, "Info.plist"),
    plist.build({
      CFBundleDevelopmentRegion: "$(DEVELOPMENT_LANGUAGE)",
      CFBundleDisplayName: config.name,
      CFBundleExecutable: "$(EXECUTABLE_NAME)",
      CFBundleIdentifier: "$(PRODUCT_BUNDLE_IDENTIFIER)",
      CFBundleInfoDictionaryVersion: "6.0",
      CFBundleName: "$(PRODUCT_NAME)",
      CFBundlePackageType: "XPC!",
      CFBundleShortVersionString: "$(MARKETING_VERSION)",
      CFBundleVersion: "$(CURRENT_PROJECT_VERSION)",
      T3BotAvatarAppGroup: groupId,
      NSExtension: {
        NSExtensionPointIdentifier: "com.apple.usernotifications.service",
        NSExtensionPrincipalClass: "$(PRODUCT_MODULE_NAME).NotificationService",
      },
    }),
  );

  let target = Object.values(project.pbxNativeTargetSection()).find(
    (entry) => typeof entry === "object" && entry.name?.replaceAll('"', "") === targetName,
  );
  if (!target) {
    project.hash.project.objects.PBXTargetDependency ??= {};
    project.hash.project.objects.PBXContainerItemProxy ??= {};
    const added = project.addTarget(targetName, "app_extension", targetName, extensionId);
    target = added.pbxNativeTarget;
    const sources = [serviceFile, cacheFile].map((file) => `${targetName}/${file}`);
    const assets = resources.map((file) => `${targetName}/${file}`);
    project.addBuildPhase(sources, "PBXSourcesBuildPhase", "Sources", added.uuid);
    project.addBuildPhase(assets, "PBXResourcesBuildPhase", "Resources", added.uuid);
    const group = project.addPbxGroup([...sources, ...assets], targetName, '""');
    project.addToPbxGroup(group.uuid, project.getFirstProject().firstProject.mainGroup);
  }

  const objects = project.hash.project.objects;
  const configurations =
    objects.XCConfigurationList[target.buildConfigurationList].buildConfigurations;
  for (const { value } of configurations) {
    const settings = objects.XCBuildConfiguration[value].buildSettings;
    Object.assign(settings, {
      APPLICATION_EXTENSION_API_ONLY: "YES",
      CODE_SIGN_ENTITLEMENTS: `${targetName}/${entitlementsFile}`,
      CODE_SIGN_STYLE: "Automatic",
      CURRENT_PROJECT_VERSION: config.ios.buildNumber ?? "1",
      INFOPLIST_FILE: `${targetName}/Info.plist`,
      IPHONEOS_DEPLOYMENT_TARGET: "18.0",
      MARKETING_VERSION: config.version,
      PRODUCT_BUNDLE_IDENTIFIER: `"${extensionId}"`,
      SWIFT_VERSION: "5.0",
      TARGETED_DEVICE_FAMILY: '"1,2"',
    });
    if (config.ios.appleTeamId) settings.DEVELOPMENT_TEAM = config.ios.appleTeamId;
  }
}

module.exports = (config) =>
  withXcodeProject(config, (cfg) => {
    configureBotNotificationService(
      cfg.modResults,
      cfg,
      cfg.modRequest.platformProjectRoot,
      cfg.modRequest.projectRoot,
    );
    return cfg;
  });

module.exports.configureBotNotificationService = configureBotNotificationService;
