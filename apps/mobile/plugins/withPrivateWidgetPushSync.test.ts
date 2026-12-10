import * as NodeModule from "node:module";
import { describe, expect, it } from "vite-plus/test";

const require = NodeModule.createRequire(import.meta.url);
const { BOTTEGA_WIDGET_REMOTE_SYNC_SWIFT, patchWorkspaceStatusSwift, patchSubscriptionUsageSwift } =
  require("./lib/privateWidgetPushSync.cjs") as {
    BOTTEGA_WIDGET_REMOTE_SYNC_SWIFT: string;
    patchWorkspaceStatusSwift: (source: string) => string;
    patchSubscriptionUsageSwift: (source: string) => string;
  };

describe("withPrivateWidgetPushSync", () => {
  it("patches WorkspaceStatus.swift to use the remote TimelineProvider and iOS 26 WidgetPushHandler", () => {
    const sample = `import WidgetKit
import SwiftUI
internal import ExpoWidgets

struct WorkspaceStatus: Widget {
  let name: String = "WorkspaceStatus"

  var body: some WidgetConfiguration {
    StaticConfiguration(kind: name, provider: WidgetsTimelineProvider(name: name)) { entry in
      WidgetsEntryView(entry: entry)
    }
    .configurationDisplayName("Workspace status")
    .description("Running and attention session counts.")
    .supportedFamilies([.accessoryRectangular])
  }
}`;

    const patched = patchWorkspaceStatusSwift(sample);
    expect(patched).toContain(
      "StaticConfiguration(kind: name, provider: T3RemoteWorkspaceStatusTimelineProvider(name: name))",
    );
    expect(patched).toContain(".t3PrivatePushHandlerIfAvailable()");
    // Idempotent when applied twice.
    expect(patchWorkspaceStatusSwift(patched)).toBe(patched);
  });

  it("patches SubscriptionUsage.swift to pull remote snapshots before falling back to local timeline", () => {
    const sample = `  func timeline(for configuration: SubscriptionUsageConfigurationAppIntent, in context: Context) async -> Timeline<SubscriptionUsageTimelineEntry> {
    let entries = self.parseTimeline(configuration: configuration)
    let timeline = Timeline<SubscriptionUsageTimelineEntry>(entries: entries, policy: .atEnd)
    return timeline
  }
  .supportedFamilies([.systemSmall, .systemMedium])`;

    const patched = patchSubscriptionUsageSwift(sample);
    expect(patched).toContain(
      'T3WidgetRemoteFetcher.fetchSubscriptionUsageProps(widgetName: "SubscriptionUsage")',
    );
    expect(patched).toContain(".t3PrivatePushHandlerIfAvailable()");
    expect(patchSubscriptionUsageSwift(patched)).toBe(patched);
  });

  it("includes iOS 26 WidgetPushHandler and explicit offline staleness handling in generated Swift", () => {
    expect(BOTTEGA_WIDGET_REMOTE_SYNC_SWIFT).toContain("@available(iOS 26.0, *)");
    expect(BOTTEGA_WIDGET_REMOTE_SYNC_SWIFT).toContain(
      "struct T3WidgetPushHandler: WidgetPushHandler",
    );
    expect(BOTTEGA_WIDGET_REMOTE_SYNC_SWIFT).toContain(
      "func pushTokenDidChange(_ pushInfo: WidgetPushInfo, widgets: [WidgetInfo])",
    );
    expect(BOTTEGA_WIDGET_REMOTE_SYNC_SWIFT).toContain('cached["connected"] = false');
    expect(BOTTEGA_WIDGET_REMOTE_SYNC_SWIFT).toContain("api/private-push/widget-snapshot");
    expect(BOTTEGA_WIDGET_REMOTE_SYNC_SWIFT).toContain("api/private-push/widget-token");
  });
});
