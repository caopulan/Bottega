import {
  AcpRegistryDriver,
  withKimiCodeAccountEnvironment,
  type AcpRegistryDriverEnv,
} from "@renaissancemind/provider-acp-registry/server";
import { AntigravityDriver, type AntigravityDriverEnv } from "./Drivers/AntigravityDriver.ts";
import { ClaudeDriver, type ClaudeDriverEnv } from "./Drivers/ClaudeDriver.ts";
import { CodexDriver, type CodexDriverEnv } from "./Drivers/CodexDriver.ts";
import { CursorDriver, type CursorDriverEnv } from "@renaissancemind/provider-cursor/server";
import { FxDriver, type FxDriverEnv } from "@renaissancemind/provider-fx/server";
import { GrokDriver, type GrokDriverEnv } from "@renaissancemind/provider-grok/server";
import { OpenCodeDriver, type OpenCodeDriverEnv } from "@renaissancemind/provider-opencode/server";
import { MuseDriver, type MuseDriverEnv } from "@renaissancemind/provider-muse/server";
import { PiDriver, type PiDriverEnv } from "@renaissancemind/provider-pi/server";
import type {
  AnyProviderDriver,
  ProviderUsageReaderEnv,
} from "@renaissancemind/provider-core/server/driver";
import { KiroDriver, type KiroDriverEnv } from "@renaissancemind/provider-kiro/server";
import * as Effect from "effect/Effect";
import type { HttpClient } from "effect/http";
import { makeKimiCodeQuotaSource } from "../usage/kimiCodeQuota.ts";

export type BuiltInDriversEnv =
  | HttpClient.HttpClient
  | AcpRegistryDriverEnv
  | AntigravityDriverEnv
  | ClaudeDriverEnv
  | CodexDriverEnv
  | CursorDriverEnv
  | FxDriverEnv
  | GrokDriverEnv
  | KiroDriverEnv
  | OpenCodeDriverEnv
  | PiDriverEnv
  | MuseDriverEnv;

export const BUILT_IN_DRIVERS: ReadonlyArray<AnyProviderDriver<BuiltInDriversEnv>> = [
  CodexDriver,
  ClaudeDriver,
  CursorDriver,
  GrokDriver,
  FxDriver,
  OpenCodeDriver,
  AntigravityDriver,
  KiroDriver,
  PiDriver,
  MuseDriver,
  {
    ...AcpRegistryDriver,
    create: Effect.fn("AcpRegistry.createWithQuota")(function* (
      input: Parameters<typeof AcpRegistryDriver.create>[0],
    ) {
      const accountInput = yield* withKimiCodeAccountEnvironment(input);
      const instance = yield* AcpRegistryDriver.create(accountInput);
      const quotaSource = yield* makeKimiCodeQuotaSource(accountInput);
      return quotaSource ? { ...instance, quotaSource } : instance;
    }),
  },
];

export type BuiltInUsageReadersEnv =
  | ProviderUsageReaderEnv<typeof ClaudeDriver>
  | ProviderUsageReaderEnv<typeof CodexDriver>
  | ProviderUsageReaderEnv<typeof GrokDriver>
  | ProviderUsageReaderEnv<typeof OpenCodeDriver>
  | ProviderUsageReaderEnv<typeof AntigravityDriver>
  | ProviderUsageReaderEnv<typeof CursorDriver>
  | ProviderUsageReaderEnv<typeof PiDriver>
  | ProviderUsageReaderEnv<typeof MuseDriver>;

/** Order matters: aggregation keeps the first duplicate record. */
export const BUILT_IN_USAGE_DRIVERS: ReadonlyArray<
  AnyProviderDriver<BuiltInDriversEnv, BuiltInUsageReadersEnv>
> = [
  ClaudeDriver,
  CodexDriver,
  GrokDriver,
  PiDriver,
  OpenCodeDriver,
  MuseDriver,
  AntigravityDriver,
  CursorDriver,
];
