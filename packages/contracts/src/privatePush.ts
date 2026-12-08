import * as Schema from "effect/Schema";

import { EnvironmentId, TrimmedNonEmptyString } from "./baseSchemas.ts";
import { BotAppearance } from "./bots.ts";
import { OpenClawSessionRef } from "./openClaw.ts";

export const PrivateBotPushTarget = Schema.Union([
  Schema.Struct({
    kind: Schema.Literal("bot"),
    botId: TrimmedNonEmptyString,
    threadId: TrimmedNonEmptyString,
  }),
  Schema.Struct({ kind: Schema.Literal("openclaw"), ...OpenClawSessionRef.fields }),
]);
export type PrivateBotPushTarget = typeof PrivateBotPushTarget.Type;

export const PRIVATE_BOT_AVATAR_JPEG_MAX_BYTES = 1800;
export const PRIVATE_PUSH_APNS_PAYLOAD_BYTES = 4096;

export const PrivateBotPushAvatar = Schema.Union([
  Schema.Struct({ kind: Schema.Literal("none") }),
  Schema.Struct({
    kind: Schema.Literal("image"),
    jpegBase64: Schema.String.check(
      Schema.isMaxLength(4 * Math.ceil(PRIVATE_BOT_AVATAR_JPEG_MAX_BYTES / 3)),
    ),
  }),
  Schema.Struct({
    kind: Schema.Literal("mascot"),
    mascot: BotAppearance.fields.mascot,
    color: Schema.String,
  }),
  Schema.Struct({ kind: Schema.Literal("text"), text: Schema.String }),
]);
export type PrivateBotPushAvatar = typeof PrivateBotPushAvatar.Type;

export const PrivateBotNotificationData = Schema.Struct({
  kind: Schema.Literal("bot.message"),
  environmentId: EnvironmentId,
  target: PrivateBotPushTarget,
});
export type PrivateBotNotificationData = typeof PrivateBotNotificationData.Type;

export const PrivateAlertNotificationData = Schema.Union([
  Schema.Struct({
    kind: Schema.Literals(["thread.notification", "agent.notification"]),
    environmentId: EnvironmentId,
    threadId: TrimmedNonEmptyString,
  }),
  Schema.Struct({
    kind: Schema.Literal("openclaw.attention"),
    environmentId: EnvironmentId,
    ...OpenClawSessionRef.fields,
    mainConversation: Schema.optionalKey(Schema.Boolean),
  }),
  Schema.Struct({
    kind: Schema.Literal("collaboration.room"),
    environmentId: EnvironmentId,
    roomId: TrimmedNonEmptyString,
  }),
  Schema.Struct({ kind: Schema.Literal("usage.limit"), environmentId: EnvironmentId }),
]);
export type PrivateAlertNotificationData = typeof PrivateAlertNotificationData.Type;

export const ApnsEnvironment = Schema.Literals(["sandbox", "production"]);
export type ApnsEnvironment = typeof ApnsEnvironment.Type;

export const PrivatePushAttentionSubStatus = Schema.Literals([
  "approval",
  "input",
  "request",
  "limited",
  "failed",
  "woke",
]);
export type PrivatePushAttentionSubStatus = typeof PrivatePushAttentionSubStatus.Type;

export const PrivatePushApnsStatus = Schema.Struct({
  enabled: Schema.Boolean,
  configured: Schema.Boolean,
  teamId: Schema.NullOr(Schema.String),
  keyId: Schema.NullOr(Schema.String),
  bundleId: Schema.NullOr(Schema.String),
  apsEnvironment: ApnsEnvironment,
  alertsEnabled: Schema.Boolean,
  keyFingerprint: Schema.NullOr(Schema.String),
  updatedAt: Schema.NullOr(Schema.String),
  lastDeliveryAt: Schema.NullOr(Schema.String),
  lastError: Schema.NullOr(Schema.String),
});
export type PrivatePushApnsStatus = typeof PrivatePushApnsStatus.Type;

export const PrivatePushApnsConfigInput = Schema.Struct({
  enabled: Schema.optionalKey(Schema.Boolean),
  teamId: Schema.optionalKey(Schema.String),
  keyId: Schema.optionalKey(Schema.String),
  bundleId: Schema.optionalKey(Schema.String),
  apsEnvironment: Schema.optionalKey(ApnsEnvironment),
  alertsEnabled: Schema.optionalKey(Schema.Boolean),
  privateKeyPem: Schema.optionalKey(Schema.String),
  clearPrivateKey: Schema.optionalKey(Schema.Boolean),
});
export type PrivatePushApnsConfigInput = typeof PrivatePushApnsConfigInput.Type;

export const PrivatePushCategory = Schema.Literals([
  "botMessages",
  "threadAttention",
  "threadCompletion",
  "collaborationRooms",
  "usageLimits",
  "agentNotifications",
]);
export type PrivatePushCategory = typeof PrivatePushCategory.Type;
export const PrivatePushCategories = Schema.Record(PrivatePushCategory, Schema.Boolean);
export type PrivatePushCategories = typeof PrivatePushCategories.Type;

export const PrivatePushDeviceSummary = Schema.Struct({
  deviceId: TrimmedNonEmptyString,
  label: TrimmedNonEmptyString,
  bundleId: TrimmedNonEmptyString,
  apsEnvironment: ApnsEnvironment,
  iosMajorVersion: Schema.NullOr(Schema.Number),
  appVersion: Schema.NullOr(Schema.String),
  hasAlertToken: Schema.Boolean,
  botMessagesEnabled: Schema.optionalKey(Schema.Boolean),
  categories: Schema.optionalKey(PrivatePushCategories),
  categoriesRevision: Schema.optionalKey(Schema.Int.check(Schema.isGreaterThanOrEqualTo(0))),
  hasWidgetPushToken: Schema.Boolean,
  hasLiveActivityPushToStartToken: Schema.Boolean,
  hasLiveActivityUpdateToken: Schema.Boolean,
  activeActivityId: Schema.NullOr(Schema.String),
  widgetKinds: Schema.Array(Schema.String),
  alertsEnabled: Schema.Boolean,
  liveActivitiesEnabled: Schema.Boolean,
  widgetsEnabled: Schema.Boolean,
  lastRegisteredAt: Schema.String,
  lastPushAt: Schema.NullOr(Schema.String),
  lastPushError: Schema.NullOr(Schema.String),
  lastWidgetRefreshAt: Schema.NullOr(Schema.String),
});
export type PrivatePushDeviceSummary = typeof PrivatePushDeviceSummary.Type;

export const PrivatePushDeviceRegisterInput = Schema.Struct({
  deviceId: TrimmedNonEmptyString,
  label: TrimmedNonEmptyString,
  bundleId: TrimmedNonEmptyString,
  apsEnvironment: ApnsEnvironment,
  iosMajorVersion: Schema.optionalKey(Schema.Number),
  appVersion: Schema.optionalKey(Schema.String),
  alertToken: Schema.optionalKey(Schema.NullOr(Schema.String)),
  botMessagesEnabled: Schema.optionalKey(Schema.Boolean),
  categories: Schema.optionalKey(PrivatePushCategories),
  categoriesRevision: Schema.optionalKey(Schema.Int.check(Schema.isGreaterThanOrEqualTo(0))),
  widgetPushToken: Schema.optionalKey(Schema.NullOr(Schema.String)),
  widgetKinds: Schema.optionalKey(Schema.Array(Schema.String)),
  liveActivityPushToStartToken: Schema.optionalKey(Schema.NullOr(Schema.String)),
  liveActivityUpdateToken: Schema.optionalKey(Schema.NullOr(Schema.String)),
  activeActivityId: Schema.optionalKey(Schema.NullOr(Schema.String)),
  alertsEnabled: Schema.optionalKey(Schema.Boolean),
  liveActivitiesEnabled: Schema.optionalKey(Schema.Boolean),
  widgetsEnabled: Schema.optionalKey(Schema.Boolean),
  issueWidgetSnapshotCredential: Schema.optionalKey(Schema.Boolean),
});
export type PrivatePushDeviceRegisterInput = typeof PrivatePushDeviceRegisterInput.Type;

export const PrivatePushDeviceRegisterResult = Schema.Struct({
  device: PrivatePushDeviceSummary,
  apnsConfigured: Schema.Boolean,
  widgetSnapshotToken: Schema.optionalKey(TrimmedNonEmptyString),
  widgetSnapshotTokenExpiresAt: Schema.optionalKey(Schema.String),
});
export type PrivatePushDeviceRegisterResult = typeof PrivatePushDeviceRegisterResult.Type;

export const PrivatePushDeviceUnregisterInput = Schema.Struct({
  deviceId: TrimmedNonEmptyString,
});
export type PrivatePushDeviceUnregisterInput = typeof PrivatePushDeviceUnregisterInput.Type;

export const PrivatePushBotIdentity = Schema.Union([
  Schema.Struct({ kind: Schema.Literal("bot"), botId: TrimmedNonEmptyString }),
  Schema.Struct({
    kind: Schema.Literal("openclaw"),
    bindingId: TrimmedNonEmptyString,
    agentId: TrimmedNonEmptyString,
  }),
]);
export type PrivatePushBotIdentity = typeof PrivatePushBotIdentity.Type;

export function privatePushBotKey(bot: PrivatePushBotIdentity): string {
  return JSON.stringify(
    bot.kind === "bot" ? [bot.kind, bot.botId] : [bot.kind, bot.bindingId, bot.agentId],
  );
}

export const PrivatePushMutedBot = Schema.Struct({
  target: PrivatePushBotIdentity,
  label: TrimmedNonEmptyString,
});
export type PrivatePushMutedBot = typeof PrivatePushMutedBot.Type;
export const PrivatePushSetMutedBotInput = Schema.Struct({
  ...PrivatePushMutedBot.fields,
  muted: Schema.Boolean,
});
export type PrivatePushSetMutedBotInput = typeof PrivatePushSetMutedBotInput.Type;
export const PrivatePushSetDeviceCategoriesInput = Schema.Struct({
  deviceId: TrimmedNonEmptyString,
  categories: PrivatePushCategories,
});
export type PrivatePushSetDeviceCategoriesInput = typeof PrivatePushSetDeviceCategoriesInput.Type;

export const PrivatePushStatusResult = Schema.Struct({
  config: PrivatePushApnsStatus,
  devices: Schema.Array(PrivatePushDeviceSummary),
  mutedBots: Schema.optionalKey(Schema.Array(PrivatePushMutedBot)),
});
export type PrivatePushStatusResult = typeof PrivatePushStatusResult.Type;

export const PrivatePushTestInput = Schema.Struct({
  deviceId: Schema.optionalKey(TrimmedNonEmptyString),
  includeAlert: Schema.optionalKey(Schema.Boolean),
});
export type PrivatePushTestInput = typeof PrivatePushTestInput.Type;

export const PrivatePushTestResult = Schema.Struct({
  attempted: Schema.Number,
  delivered: Schema.Number,
  failed: Schema.Number,
  errors: Schema.Array(Schema.String),
});
export type PrivatePushTestResult = typeof PrivatePushTestResult.Type;

export const PrivateWidgetSnapshotWindow = Schema.Struct({
  kind: Schema.optionalKey(Schema.String),
  label: Schema.String,
  remaining: Schema.Number,
  reset: Schema.String,
});
export type PrivateWidgetSnapshotWindow = typeof PrivateWidgetSnapshotWindow.Type;

export const PrivateWidgetSnapshotProvider = Schema.Struct({
  name: Schema.String,
  driver: Schema.String,
  colors: Schema.optionalKey(
    Schema.Struct({
      light: Schema.String,
      dark: Schema.String,
    }),
  ),
  detail: Schema.String,
  expiresAt: Schema.Number,
  totalWindows: Schema.Number,
  windows: Schema.Array(PrivateWidgetSnapshotWindow),
});
export type PrivateWidgetSnapshotProvider = typeof PrivateWidgetSnapshotProvider.Type;

export const PrivateWidgetSnapshotAttentionItem = Schema.Struct({
  threadId: Schema.String,
  title: Schema.String,
  project: Schema.String,
  subStatus: PrivatePushAttentionSubStatus,
  failed: Schema.Boolean,
  updatedAt: Schema.Number,
});
export type PrivateWidgetSnapshotAttentionItem = typeof PrivateWidgetSnapshotAttentionItem.Type;

export const PrivateWidgetSnapshotResponse = Schema.Struct({
  version: Schema.Literal(1),
  environmentId: EnvironmentId,
  environmentLabel: Schema.String,
  generatedAt: Schema.Number,
  staleAfterMs: Schema.Number,
  workingCount: Schema.Number,
  attentionCount: Schema.Number,
  attention: Schema.Array(PrivateWidgetSnapshotAttentionItem),
  providers: Schema.Array(PrivateWidgetSnapshotProvider),
});
export type PrivateWidgetSnapshotResponse = typeof PrivateWidgetSnapshotResponse.Type;

export const PrivateWidgetTokenUpdateInput = Schema.Struct({
  widgetPushToken: Schema.NullOr(Schema.String),
  widgetKinds: Schema.optionalKey(Schema.Array(Schema.String)),
  apsEnvironment: Schema.optionalKey(ApnsEnvironment),
  bundleId: Schema.optionalKey(TrimmedNonEmptyString),
});
export type PrivateWidgetTokenUpdateInput = typeof PrivateWidgetTokenUpdateInput.Type;

export const PrivateWidgetTokenUpdateResult = Schema.Struct({
  ok: Schema.Boolean,
});
export type PrivateWidgetTokenUpdateResult = typeof PrivateWidgetTokenUpdateResult.Type;

export class PrivatePushRpcError extends Schema.TaggedError<PrivatePushRpcError>()(
  "PrivatePushRpcError",
  {
    code: Schema.Literals([
      "invalid_config",
      "not_configured",
      "storage_failed",
      "delivery_failed",
    ]),
    message: Schema.String,
  },
) {}
