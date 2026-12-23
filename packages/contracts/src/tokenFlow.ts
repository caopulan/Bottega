import * as Schema from "effect/Schema";
import { NonNegativeInt } from "./baseSchemas.ts";

export const TokenFlowStatus = Schema.Struct({
  enabled: Schema.Boolean,
  managed: Schema.Boolean,
  version: Schema.NullOr(Schema.String),
  compatible: Schema.Boolean,
  account: Schema.Literals(["local", "device", "api"]),
  deviceId: Schema.optionalKey(Schema.NullOr(Schema.String)),
  deviceName: Schema.NullOr(Schema.String),
  serverUrl: Schema.optionalKey(Schema.NullOr(Schema.String)),
  paused: Schema.Boolean,
  running: Schema.Boolean,
  failed: Schema.Boolean,
  scannedAt: Schema.NullOr(Schema.String),
  lastSyncAt: Schema.NullOr(Schema.String),
});
export type TokenFlowStatus = typeof TokenFlowStatus.Type;

export const TokenFlowLocalCommand = Schema.Struct({
  action: Schema.Literals([
    "enable",
    "disable",
    "uninstall",
    "sync",
    "pause",
    "resume",
    "login",
    "confirm",
    "logout",
  ]),
});
export type TokenFlowLocalCommand = typeof TokenFlowLocalCommand.Type;

const ManagerId = Schema.String.check(Schema.isPattern(/^btg_[a-zA-Z0-9_-]{22}$/));
const DeviceRequest = Schema.String.check(Schema.isPattern(/^[a-zA-Z0-9_-]{43}$/));
export const TokenFlowManager = Schema.Struct({
  id: ManagerId,
  label: Schema.NonEmptyString,
  expiresAt: Schema.String,
});
export const TokenFlowCommand = Schema.Union([
  TokenFlowLocalCommand,
  Schema.Struct({ action: Schema.Literals(["managerLogin", "managerStatus"]) }),
  Schema.Struct({ action: Schema.Literal("disconnectManager"), managerId: ManagerId }),
  Schema.Struct({ action: Schema.Literal("prepareDevice"), managerId: ManagerId }),
  Schema.Struct({
    action: Schema.Literal("approveDevices"),
    managerId: ManagerId,
    requests: Schema.Array(DeviceRequest).check(Schema.isMinLength(1), Schema.isMaxLength(32)),
  }),
  Schema.Struct({ action: Schema.Literal("finishDevice"), requestId: DeviceRequest }),
]);
export type TokenFlowCommand = typeof TokenFlowCommand.Type;

export const TokenFlowResult = Schema.Struct({
  manager: Schema.optionalKey(TokenFlowManager),
  pendingManagerId: Schema.optionalKey(ManagerId),
  requestId: Schema.optionalKey(DeviceRequest),
  approved: Schema.optionalKey(Schema.Array(DeviceRequest)),
  alreadyLinked: Schema.optionalKey(Schema.Boolean),
  verificationUrl: Schema.optionalKey(Schema.String),
  pending: Schema.optionalKey(Schema.Boolean),
});
export type TokenFlowResult = typeof TokenFlowResult.Type;

export const TokenFlowReportInput = Schema.Struct({
  view: Schema.Literals(["local", "cloud", "bots", "botSessions", "projects", "sessions"]),
  days: Schema.Literals([1, 7, 30, 90]),
  offset: NonNegativeInt,
  limit: Schema.optionalKey(NonNegativeInt.check(Schema.isLessThanOrEqualTo(500))),
  project: Schema.optionalKey(Schema.String.check(Schema.isMaxLength(4096))),
  bot: Schema.optionalKey(Schema.String.check(Schema.isMaxLength(512))),
  deviceId: Schema.optionalKey(Schema.String.check(Schema.isMaxLength(256))),
});
export type TokenFlowReportInput = typeof TokenFlowReportInput.Type;

export const TokenFlowAccountDevice = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  lastSyncAt: Schema.NullOr(Schema.String),
});
export type TokenFlowAccountDevice = typeof TokenFlowAccountDevice.Type;

const figures = {
  tokens: NonNegativeInt,
  cached: NonNegativeInt,
  output: NonNegativeInt,
  cost: Schema.NullOr(Schema.Finite),
  unpriced: Schema.Boolean,
};
const TokenFlowRow = Schema.Struct({
  ...figures,
  name: Schema.NullOr(Schema.String),
  detail: Schema.NullOr(Schema.String),
  agent: Schema.optionalKey(Schema.String),
  bot: Schema.optionalKey(Schema.String),
  deviceId: Schema.optionalKey(Schema.String),
  project: Schema.optionalKey(Schema.String),
  projectId: Schema.optionalKey(Schema.String),
  repositoryKey: Schema.optionalKey(Schema.String),
  sessionCount: Schema.optionalKey(NonNegativeInt),
  sessionId: Schema.optionalKey(Schema.String),
  lastUsedAt: Schema.optionalKey(Schema.String),
});
export type TokenFlowRow = typeof TokenFlowRow.Type;

const Share = Schema.Struct({
  name: Schema.NullOr(Schema.String),
  tokens: NonNegativeInt,
  cost: Schema.Finite,
  unpriced: NonNegativeInt,
});
const HourlyMetric = Schema.Struct({
  activeDays: NonNegativeInt,
  daysByHour: Schema.Array(NonNegativeInt),
  byWeekday: Schema.Array(Schema.Array(Schema.Finite)),
});
const Dashboard = Schema.Struct({
  from: Schema.String,
  to: Schema.String,
  input: NonNegativeInt,
  output: NonNegativeInt,
  reasoning: NonNegativeInt,
  agents: Schema.Array(Share),
  models: Schema.Array(Share),
  devices: Schema.Array(Share),
  deviceCount: NonNegativeInt,
  history: Schema.Array(Schema.Tuple([Schema.String, NonNegativeInt, Schema.Finite])),
  hourly: Schema.optionalKey(Schema.Struct({ tokens: HourlyMetric, cost: HourlyMetric })),
});

export const TokenFlowReport = Schema.Struct({
  ...figures,
  accountId: Schema.optionalKey(Schema.NullOr(Schema.String)),
  accountDevices: Schema.optionalKey(Schema.Array(TokenFlowAccountDevice)),
  dashboard: Schema.optionalKey(Dashboard),
  rows: Schema.Array(TokenFlowRow),
  count: NonNegativeInt,
  devices: Schema.Array(TokenFlowRow),
  bots: Schema.optionalKey(Schema.Array(TokenFlowRow)),
  trend: Schema.Array(
    Schema.Struct({ date: Schema.String, tokens: NonNegativeInt, cost: Schema.Finite }),
  ),
  timeZone: Schema.String,
  updatedAt: Schema.String,
  stale: Schema.Boolean,
  skippedLogs: NonNegativeInt,
});
export type TokenFlowReport = typeof TokenFlowReport.Type;
export const TOKEN_FLOW_PAGE_SIZE = 25;

export class TokenFlowError extends Schema.TaggedError<TokenFlowError>()("TokenFlowError", {
  stage: Schema.Literals(["install", "cli", "disabled", "account", "report", "settings"]),
}) {
  override get message() {
    switch (this.stage) {
      case "install":
        return "Could not install Token Flow. Check npm, Node.js 20 or newer, and registry access on this environment.";
      case "cli":
        return "Token Flow CLI is unavailable or busy. Check the installation and try again.";
      case "disabled":
        return "Enable Token Flow in Settings on this environment first.";
      case "account":
        return "Could not connect to the Token Flow account. Check the connection or sign in again.";
      case "report":
        return "Could not read the Token Flow report. Try syncing again.";
      case "settings":
        return "Could not save Token Flow settings on this environment.";
    }
  }
}
