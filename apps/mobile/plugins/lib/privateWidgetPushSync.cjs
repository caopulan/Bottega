"use strict";

const TARGET_NAME = "ExpoWidgetsTarget";
const REMOTE_SYNC_SWIFT_FILE = "T3WidgetRemoteSync.swift";

const BOTTEGA_WIDGET_REMOTE_SYNC_SWIFT = `import Foundation
import Security
import SwiftUI
import WidgetKit
internal import ExpoWidgets

private enum T3WidgetSyncKeys {
  static let syncConfig = "t3.privatePush.widgetSyncConfig.v1"
  static let widgetPushToken = "t3.privatePush.widgetPushToken"
  static let widgetKinds = "t3.privatePush.widgetKinds"
  static let widgetPushTokenUpdatedAt = "t3.privatePush.widgetPushTokenUpdatedAt"
  static let keychainService = "ai.renaissancemind.bottega.widget-snapshot"
  static let keychainAccount = "tokens-by-env-json"
  static let staleAfterMs: Double = 10 * 60 * 1000
  static let minReloadIntervalSeconds: TimeInterval = 15 * 60
}

private struct T3WidgetSyncEnvironmentConfig: Decodable {
  let environmentId: String
  let label: String
  let baseUrls: [String]
}

private struct T3WidgetStatusCopy: Decodable {
  let working: String
  let attention: String
  let disconnected: String
  let stale: String
  let noUsage: String
}

private struct T3WidgetSyncConfig: Decodable {
  let urlScheme: String
  let apsEnvironment: String
  let bundleId: String
  let environments: [T3WidgetSyncEnvironmentConfig]
  let statusCopy: T3WidgetStatusCopy?
}

private struct T3RemoteSnapshotWindow: Decodable {
  let kind: String?
  let label: String
  let remaining: Double
  let reset: String
}

private struct T3RemoteSnapshotColors: Decodable {
  let light: String
  let dark: String
}

private struct T3RemoteSnapshotProvider: Decodable {
  let name: String
  let driver: String
  let colors: T3RemoteSnapshotColors?
  let detail: String
  let expiresAt: Double
  let totalWindows: Int
  let windows: [T3RemoteSnapshotWindow]
}

private struct T3RemoteSnapshotAttention: Decodable {
  let threadId: String
  let title: String
  let project: String
  let subStatus: String
  let failed: Bool
  let updatedAt: Double
}

private struct T3RemoteSnapshotResponse: Decodable {
  let version: Int
  let environmentId: String
  let environmentLabel: String
  let generatedAt: Double
  let staleAfterMs: Double
  let workingCount: Int
  let attentionCount: Int
  let attention: [T3RemoteSnapshotAttention]
  let providers: [T3RemoteSnapshotProvider]
}

private enum T3WidgetCredentialStore {
  static var sharedDefaults: UserDefaults? {
    guard let groupId = Bundle.main.object(forInfoDictionaryKey: "ExpoWidgetsAppGroupIdentifier") as? String,
          !groupId.isEmpty else {
      return nil
    }
    return UserDefaults(suiteName: groupId)
  }

  static func loadConfig() -> T3WidgetSyncConfig? {
    guard let raw = sharedDefaults?.string(forKey: T3WidgetSyncKeys.syncConfig),
          let data = raw.data(using: .utf8) else {
      return nil
    }
    return try? JSONDecoder().decode(T3WidgetSyncConfig.self, from: data)
  }

  static func loadTokensByEnvironment() -> [String: String] {
    let query: [String: Any] = [
      kSecClass as String: kSecClassGenericPassword,
      kSecAttrService as String: T3WidgetSyncKeys.keychainService,
      kSecAttrAccount as String: T3WidgetSyncKeys.keychainAccount,
      kSecReturnData as String: true,
      kSecMatchLimit as String: kSecMatchLimitOne,
    ]
    var item: CFTypeRef?
    let status = SecItemCopyMatching(query as CFDictionary, &item)
    guard status == errSecSuccess,
          let data = item as? Data,
          let parsed = try? JSONDecoder().decode([String: String].self, from: data) else {
      return [:]
    }
    return parsed
  }

  static func saveWidgetPushToken(_ token: String, widgetKinds: [String]) {
    guard let defaults = sharedDefaults else { return }
    defaults.set(token, forKey: T3WidgetSyncKeys.widgetPushToken)
    defaults.set(widgetKinds, forKey: T3WidgetSyncKeys.widgetKinds)
    defaults.set(Date().timeIntervalSince1970 * 1000, forKey: T3WidgetSyncKeys.widgetPushTokenUpdatedAt)
  }
}

private enum T3WidgetRemoteNetwork {
  static func makeSession() -> URLSession {
    let config = URLSessionConfiguration.ephemeral
    config.timeoutIntervalForRequest = 5
    config.timeoutIntervalForResource = 8
    config.waitsForConnectivity = false
    config.requestCachePolicy = .reloadIgnoringLocalAndRemoteCacheData
    return URLSession(configuration: config)
  }

  static func fetchSnapshot(
    env: T3WidgetSyncEnvironmentConfig,
    token: String
  ) async -> T3RemoteSnapshotResponse? {
    let session = makeSession()
    defer { session.invalidateAndCancel() }
    for base in env.baseUrls {
      let trimmed = base.trimmingCharacters(in: .whitespacesAndNewlines)
      guard !trimmed.isEmpty,
            let url = URL(string: trimmed.hasSuffix("/") ? "\\(trimmed)api/private-push/widget-snapshot" : "\\(trimmed)/api/private-push/widget-snapshot") else {
        continue
      }
      var request = URLRequest(url: url)
      request.httpMethod = "GET"
      request.setValue("Bearer \\(token)", forHTTPHeaderField: "Authorization")
      request.setValue("application/json", forHTTPHeaderField: "Accept")
      do {
        let (data, response) = try await session.data(for: request)
        guard let http = response as? HTTPURLResponse, (200..<300).contains(http.statusCode) else {
          continue
        }
        if let decoded = try? JSONDecoder().decode(T3RemoteSnapshotResponse.self, from: data) {
          return decoded
        }
      } catch {
        continue
      }
    }
    return nil
  }

  static func postRotatedWidgetToken(
    env: T3WidgetSyncEnvironmentConfig,
    snapshotToken: String,
    widgetPushToken: String,
    widgetKinds: [String],
    apsEnvironment: String,
    bundleId: String
  ) async {
    let session = makeSession()
    defer { session.invalidateAndCancel() }
    let payload: [String: Any] = [
      "widgetPushToken": widgetPushToken,
      "widgetKinds": widgetKinds,
      "apsEnvironment": apsEnvironment,
      "bundleId": bundleId,
    ]
    guard let body = try? JSONSerialization.data(withJSONObject: payload) else { return }
    for base in env.baseUrls {
      let trimmed = base.trimmingCharacters(in: .whitespacesAndNewlines)
      guard !trimmed.isEmpty,
            let url = URL(string: trimmed.hasSuffix("/") ? "\\(trimmed)api/private-push/widget-token" : "\\(trimmed)/api/private-push/widget-token") else {
        continue
      }
      var request = URLRequest(url: url)
      request.httpMethod = "POST"
      request.httpBody = body
      request.setValue("Bearer \\(snapshotToken)", forHTTPHeaderField: "Authorization")
      request.setValue("application/json", forHTTPHeaderField: "Content-Type")
      do {
        let (_, response) = try await session.data(for: request)
        if let http = response as? HTTPURLResponse, (200..<300).contains(http.statusCode) {
          return
        }
      } catch {
        continue
      }
    }
  }
}

@available(iOS 26.0, *)
struct T3WidgetPushHandler: WidgetPushHandler {
  func pushTokenDidChange(_ pushInfo: WidgetPushInfo, widgets: [WidgetInfo]) {
    let token = pushInfo.token.map { String(format: "%02x", $0) }.joined()
    let kinds = Array(Set(widgets.map(\\WidgetInfo.kind))).sorted()
    T3WidgetCredentialStore.saveWidgetPushToken(token, widgetKinds: kinds)

    guard let config = T3WidgetCredentialStore.loadConfig() else { return }
    let tokens = T3WidgetCredentialStore.loadTokensByEnvironment()
    Task {
      await withTaskGroup(of: Void.self) { group in
        for env in config.environments {
          guard let snapshotToken = tokens[env.environmentId], !snapshotToken.isEmpty else { continue }
          group.addTask {
            await T3WidgetRemoteNetwork.postRotatedWidgetToken(
              env: env,
              snapshotToken: snapshotToken,
              widgetPushToken: token,
              widgetKinds: kinds,
              apsEnvironment: config.apsEnvironment,
              bundleId: config.bundleId
            )
          }
        }
      }
    }
  }
}

extension WidgetConfiguration {
  func t3PrivatePushHandlerIfAvailable() -> some WidgetConfiguration {
    if #available(iOS 26.0, *) {
      return self.pushHandler(T3WidgetPushHandler.self)
    } else {
      return self
    }
  }
}

enum T3WidgetRemoteFetcher {
  private static func attentionPriority(_ subStatus: String) -> Int {
    switch subStatus {
    case "approval": return 0
    case "input": return 1
    case "request": return 2
    case "limited": return 3
    case "failed": return 4
    case "woke": return 5
    default: return 99
    }
  }

  private static func fetchAllConfigured() async -> (config: T3WidgetSyncConfig, snapshots: [T3RemoteSnapshotResponse])? {
    guard let config = T3WidgetCredentialStore.loadConfig(), !config.environments.isEmpty else {
      return nil
    }
    let tokens = T3WidgetCredentialStore.loadTokensByEnvironment()
    let paired = config.environments.compactMap { env -> (T3WidgetSyncEnvironmentConfig, String)? in
      guard let token = tokens[env.environmentId], !token.isEmpty else { return nil }
      return (env, token)
    }
    guard !paired.isEmpty else { return nil }

    let snapshots: [T3RemoteSnapshotResponse] = await withTaskGroup(of: T3RemoteSnapshotResponse?.self) { group in
      for (env, token) in paired {
        group.addTask {
          await T3WidgetRemoteNetwork.fetchSnapshot(env: env, token: token)
        }
      }
      var collected: [T3RemoteSnapshotResponse] = []
      for await item in group {
        if let item { collected.append(item) }
      }
      return collected
    }
    return (config, snapshots)
  }

  private static func mergeProviders(_ snapshots: [T3RemoteSnapshotResponse]) -> [T3RemoteSnapshotProvider] {
    var byName: [String: T3RemoteSnapshotProvider] = [:]
    for snapshot in snapshots {
      for provider in snapshot.providers {
        if let existing = byName[provider.name] {
          let existingMin = existing.windows.map(\\.remaining).min() ?? 101
          let nextMin = provider.windows.map(\\.remaining).min() ?? 101
          if (provider.expiresAt > 0 && existing.expiresAt == 0) || nextMin < existingMin {
            byName[provider.name] = provider
          }
        } else {
          byName[provider.name] = provider
        }
      }
    }
    return Array(byName.values).sorted { left, right in
      let leftMin = left.windows.map(\\.remaining).min() ?? 101
      let rightMin = right.windows.map(\\.remaining).min() ?? 101
      return leftMin < rightMin
    }
  }

  private static func readCachedProps(widgetName: String) -> [String: Any]? {
    guard let timeline = WidgetsStorage.getArray(forKey: "__expo_widgets_\\(widgetName)_timeline"),
          let first = timeline.first as? [String: Any],
          let props = first["props"] as? [String: Any] else {
      return nil
    }
    return props
  }

  private static func persistTimeline(widgetName: String, entries: [(date: Date, props: [String: Any])]) {
    let serialized: [[String: Any]] = entries.map { item in
      [
        "timestamp": Int(item.date.timeIntervalSince1970 * 1000),
        "props": item.props,
      ]
    }
    T3WidgetCredentialStore.sharedDefaults?.set(serialized, forKey: "__expo_widgets_\\(widgetName)_timeline")
  }

  static func fetchWorkspaceStatusTimeline(name: String) async -> Timeline<WidgetsTimelineEntry> {
    let now = Date()
    let nowMs = Int(now.timeIntervalSince1970 * 1000)
    let fallbackEntries = parseCachedEntries(name: name)

    guard let result = await fetchAllConfigured() else {
      return Timeline(entries: fallbackEntries, policy: .atEnd)
    }

    if result.snapshots.isEmpty {
      // Never disguise cached data as live when paired servers are unreachable.
      if var cached = readCachedProps(widgetName: name) {
        cached["connected"] = false
        let entry = WidgetsTimelineEntry(date: now, name: name, props: cached, entryIndex: 0)
        return Timeline(entries: [entry], policy: .after(now.addingTimeInterval(T3WidgetSyncKeys.minReloadIntervalSeconds)))
      }
      return Timeline(entries: fallbackEntries, policy: .after(now.addingTimeInterval(T3WidgetSyncKeys.minReloadIntervalSeconds)))
    }

    let workingCount = result.snapshots.reduce(0) { $0 + $1.workingCount }
    let attentionCount = result.snapshots.reduce(0) { $0 + $1.attentionCount }
    let sortedAttention = result.snapshots
      .flatMap { snap in snap.attention.map { (snap.environmentId, $0) } }
      .sorted { left, right in
        let lp = attentionPriority(left.1.subStatus)
        let rp = attentionPriority(right.1.subStatus)
        if lp != rp { return lp < rp }
        return left.1.updatedAt > right.1.updatedAt
      }

    let scheme = result.config.urlScheme
    let usageUrl = "\\(scheme)://settings/usage?tab=limits"
    let topUrl: String
    if let first = sortedAttention.first {
      let envEnc = first.0.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) ?? first.0
      let threadEnc = first.1.threadId.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) ?? first.1.threadId
      topUrl = "\\(scheme)://threads/\\(envEnc)/\\(threadEnc)"
    } else {
      topUrl = usageUrl
    }

    let mergedProviders = mergeProviders(result.snapshots)
    let compactQuotas: [[String: Any]] = mergedProviders.compactMap { provider in
      guard let tightest = provider.windows.min(by: { $0.remaining < $1.remaining }) else { return nil }
      return [
        "name": provider.name,
        "label": tightest.label,
        "remaining": max(0, min(100, Int(tightest.remaining.rounded()))),
        "expiresAt": Int(provider.expiresAt),
      ]
    }

    let copy = result.config.statusCopy
    let existingText = (readCachedProps(widgetName: name)?["text"] as? [String: Any]) ?? [:]
    let textDict: [String: Any] = [
      "working": copy?.working ?? (existingText["working"] as? String) ?? "Working",
      "attention": copy?.attention ?? (existingText["attention"] as? String) ?? "Needs attention",
      "disconnected": copy?.disconnected ?? (existingText["disconnected"] as? String) ?? "Disconnected",
      "stale": copy?.stale ?? (existingText["stale"] as? String) ?? "Out of date",
      "noUsage": copy?.noUsage ?? (existingText["noUsage"] as? String) ?? "No subscription limits available.",
    ]

    let baseProps: [String: Any] = [
      "connected": true,
      "workingCount": workingCount,
      "attentionCount": attentionCount,
      "url": attentionCount > 0 ? topUrl : usageUrl,
      "quotas": Array(compactQuotas.prefix(4)),
      "hiddenQuotaCount": max(0, compactQuotas.count - 4),
      "observedAt": nowMs,
      "text": textDict,
    ]

    var deadlines: Set<Int> = [nowMs, nowMs + Int(T3WidgetSyncKeys.staleAfterMs)]
    for quota in compactQuotas.prefix(4) {
      if let expiresAt = quota["expiresAt"] as? Int, expiresAt > nowMs {
        deadlines.insert(expiresAt)
      }
    }
    let orderedDates = deadlines.sorted().map { Date(timeIntervalSince1970: Double($0) / 1000.0) }
    persistTimeline(widgetName: name, entries: orderedDates.map { ($0, baseProps) })

    let entries = orderedDates.enumerated().map { index, date in
      WidgetsTimelineEntry(date: date, name: name, props: baseProps, entryIndex: index)
    }
    let nextReload = now.addingTimeInterval(T3WidgetSyncKeys.minReloadIntervalSeconds)
    return Timeline(entries: entries, policy: .after(nextReload))
  }

  static func fetchSubscriptionUsageProps(widgetName: String) async -> (entries: [(date: Date, props: [String: Any])], nextReload: Date)? {
    let now = Date()
    let nowMs = Int(now.timeIntervalSince1970 * 1000)
    guard let result = await fetchAllConfigured() else { return nil }

    let existingProps = readCachedProps(widgetName: widgetName) ?? [:]
    let nextReload = now.addingTimeInterval(T3WidgetSyncKeys.minReloadIntervalSeconds)

    if result.snapshots.isEmpty {
      // Unreachable: explicitly mark cached providers as expired instead of pretending live.
      guard var cached = readCachedProps(widgetName: widgetName) else { return nil }
      if let providers = cached["providers"] as? [[String: Any]] {
        let refreshText = (cached["text"] as? [String: Any])?["refresh"] as? String ?? "Open T3 to refresh"
        cached["providers"] = providers.map { provider in
          var copy = provider
          copy["expiresAt"] = 0
          copy["detail"] = refreshText
          return copy
        }
      }
      return ([(now, cached)], nextReload)
    }

    let mergedProviders = mergeProviders(result.snapshots)
    let providerDicts: [[String: Any]] = mergedProviders.map { provider in
      var dict: [String: Any] = [
        "name": provider.name,
        "driver": provider.driver,
        "detail": provider.detail,
        "expiresAt": Int(provider.expiresAt),
        "totalWindows": provider.totalWindows,
        "windows": provider.windows.map { window -> [String: Any] in
          var w: [String: Any] = [
            "label": window.label,
            "remaining": max(0, min(100, Int(window.remaining.rounded()))),
            "reset": window.reset,
          ]
          if let kind = window.kind { w["kind"] = kind }
          return w
        },
      ]
      if let colors = provider.colors {
        dict["colors"] = ["light": colors.light, "dark": colors.dark]
      }
      return dict
    }

    var baseProps = existingProps
    baseProps["checkedAt"] = nowMs
    baseProps["url"] = "\\(result.config.urlScheme)://settings/usage?tab=limits"
    baseProps["providers"] = providerDicts

    var deadlines: Set<Int> = [nowMs]
    for provider in mergedProviders where Int(provider.expiresAt) > nowMs {
      deadlines.insert(Int(provider.expiresAt))
    }
    let refreshText = (existingProps["text"] as? [String: Any])?["refresh"] as? String ?? "Open T3 to refresh"
    let timelineItems: [(date: Date, props: [String: Any])] = deadlines.sorted().map { ts in
      var propsForDate = baseProps
      propsForDate["providers"] = providerDicts.map { provider in
        var p = provider
        if let exp = provider["expiresAt"] as? Int,
           let wins = provider["windows"] as? [[String: Any]],
           !wins.isEmpty,
           exp <= ts {
          p["detail"] = refreshText
        }
        return p
      }
      return (Date(timeIntervalSince1970: Double(ts) / 1000.0), propsForDate)
    }

    persistTimeline(widgetName: widgetName, entries: timelineItems)
    return (timelineItems, nextReload)
  }

  private static func parseCachedEntries(name: String) -> [WidgetsTimelineEntry] {
    guard let timeline = WidgetsStorage.getArray(forKey: "__expo_widgets_\\(name)_timeline") else {
      return [WidgetsTimelineEntry(date: Date(), name: name, props: WidgetsLayoutRegistry.initialProps(for: name), entryIndex: nil)]
    }
    let entries: [WidgetsTimelineEntry] = timeline.enumerated().compactMap { index, raw in
      guard let entry = raw as? [String: Any],
            let timestamp = entry["timestamp"] as? Int,
            let props = entry["props"] as? [String: Any] else {
        return nil
      }
      return WidgetsTimelineEntry(
        date: Date(timeIntervalSince1970: Double(timestamp) / 1000),
        name: name,
        props: props,
        entryIndex: index
      )
    }
    return entries.isEmpty
      ? [WidgetsTimelineEntry(date: Date(), name: name, props: WidgetsLayoutRegistry.initialProps(for: name), entryIndex: nil)]
      : entries
  }
}

struct T3RemoteWorkspaceStatusTimelineProvider: TimelineProvider {
  typealias Entry = WidgetsTimelineEntry
  let name: String

  func placeholder(in context: Context) -> WidgetsTimelineEntry {
    WidgetsTimelineEntry(date: Date(), name: name, props: WidgetsLayoutRegistry.initialProps(for: name), entryIndex: nil)
  }

  func getSnapshot(
    in context: Context,
    completion: @escaping @Sendable (WidgetsTimelineEntry) -> Void
  ) {
    let fallback = WidgetsTimelineEntry(date: Date(), name: name, props: WidgetsLayoutRegistry.initialProps(for: name), entryIndex: nil)
    guard let timeline = WidgetsStorage.getArray(forKey: "__expo_widgets_\\(name)_timeline"),
          let first = timeline.first as? [String: Any],
          let timestamp = first["timestamp"] as? Int,
          let props = first["props"] as? [String: Any] else {
      completion(fallback)
      return
    }
    completion(WidgetsTimelineEntry(date: Date(timeIntervalSince1970: Double(timestamp) / 1000), name: name, props: props, entryIndex: 0))
  }

  func getTimeline(
    in context: Context,
    completion: @escaping @Sendable (Timeline<WidgetsTimelineEntry>) -> Void
  ) {
    let widgetName = name
    Task {
      let timeline = await T3WidgetRemoteFetcher.fetchWorkspaceStatusTimeline(name: widgetName)
      completion(timeline)
    }
  }
}
`;

function patchWorkspaceStatusSwift(source) {
  let next = source.replace(
    "StaticConfiguration(kind: name, provider: WidgetsTimelineProvider(name: name))",
    "StaticConfiguration(kind: name, provider: T3RemoteWorkspaceStatusTimelineProvider(name: name))",
  );
  if (!next.includes(".t3PrivatePushHandlerIfAvailable()")) {
    next = next.replace(
      /(\.supportedFamilies\([^\n]+\))/,
      "$1\n    .t3PrivatePushHandlerIfAvailable()",
    );
  }
  return next;
}

function patchSubscriptionUsageSwift(source) {
  let next = source.replace(
    `  func timeline(for configuration: SubscriptionUsageConfigurationAppIntent, in context: Context) async -> Timeline<SubscriptionUsageTimelineEntry> {
    let entries = self.parseTimeline(configuration: configuration)
    let timeline = Timeline<SubscriptionUsageTimelineEntry>(entries: entries, policy: .atEnd)
    return timeline
  }`,
    `  func timeline(for configuration: SubscriptionUsageConfigurationAppIntent, in context: Context) async -> Timeline<SubscriptionUsageTimelineEntry> {
    if let remote = await T3WidgetRemoteFetcher.fetchSubscriptionUsageProps(widgetName: "SubscriptionUsage") {
      let entries = remote.entries.enumerated().map { index, item in
        SubscriptionUsageTimelineEntry(
          date: item.date,
          name: "SubscriptionUsage",
          props: item.props,
          entryIndex: index,
          configuration: configuration
        )
      }
      if !entries.isEmpty {
        return Timeline<SubscriptionUsageTimelineEntry>(entries: entries, policy: .after(remote.nextReload))
      }
    }
    let entries = self.parseTimeline(configuration: configuration)
    return Timeline<SubscriptionUsageTimelineEntry>(entries: entries, policy: .atEnd)
  }`,
  );
  if (!next.includes(".t3PrivatePushHandlerIfAvailable()")) {
    next = next.replace(
      /(\.supportedFamilies\([^\n]+\))/,
      "$1\n    .t3PrivatePushHandlerIfAvailable()",
    );
  }
  return next;
}

function stripComments(map) {
  const out = {};
  for (const key of Object.keys(map || {})) {
    if (key.endsWith("_comment")) continue;
    out[key] = map[key];
  }
  return out;
}

function addWidgetSwiftSourceFile(
  proj,
  { targetName = TARGET_NAME, fileName = REMOTE_SYNC_SWIFT_FILE } = {},
) {
  const objects = proj.hash.project.objects;
  const targets = stripComments(objects.PBXNativeTarget);
  const targetEntry = Object.entries(targets).find(
    ([, value]) => value && value.name === targetName,
  );
  if (!targetEntry) {
    throw new Error(
      `addWidgetSwiftSourceFile: target "${targetName}" not found — register withPrivateWidgetPushSync before expo-widgets.`,
    );
  }
  const [targetUuid] = targetEntry;

  const groups = stripComments(objects.PBXGroup);
  const groupEntry = Object.entries(groups).find(
    ([, value]) => value && (value.name === targetName || value.path === targetName),
  );
  const groupUuid = groupEntry ? groupEntry[0] : proj.getFirstProject().firstProject.mainGroup;

  const fileRefs = stripComments(objects.PBXFileReference);
  const alreadyPresent = Object.values(fileRefs).some(
    (ref) =>
      ref && (ref.path === fileName || ref.path === `"${fileName}"` || ref.name === fileName),
  );
  if (alreadyPresent) return false;

  proj.addSourceFile(fileName, { target: targetUuid }, groupUuid);
  return true;
}

module.exports = {
  TARGET_NAME,
  REMOTE_SYNC_SWIFT_FILE,
  BOTTEGA_WIDGET_REMOTE_SYNC_SWIFT,
  patchWorkspaceStatusSwift,
  patchSubscriptionUsageSwift,
  addWidgetSwiftSourceFile,
};
