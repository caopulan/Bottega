import { describe, expect, it } from "@effect/vitest";
import { createDeviceManager } from "./deviceManager.ts";
import { EMPTY_SHELL_STATE, type EnvironmentShellState } from "./shell.ts";
import {
  EnvironmentId,
  type ServerConfig,
  type AuthSessionState,
} from "@renaissancemind/contracts";
import * as Option from "effect/Option";
import { AsyncResult, Atom, AtomRegistry } from "effect/reactivity";

import type { ConnectionCatalogEntry } from "../connection/catalog.ts";
import {
  AVAILABLE_CONNECTION_STATE,
  ConnectionTransientError,
  PrimaryConnectionTarget,
} from "../connection/model.ts";
import {
  createEnvironmentPresentationAtoms,
  createEnvironmentSummaryAtoms,
} from "./presentation.ts";
import type { EnvironmentCatalogState } from "./connections.ts";

const FIRST = EnvironmentId.make("first");
const SECOND = EnvironmentId.make("second");
function entry(
  environmentId: EnvironmentId,
  label = environmentId as string,
): ConnectionCatalogEntry {
  return {
    target: new PrimaryConnectionTarget({
      environmentId,
      label,
      httpBaseUrl: "https://example.test",
      wsBaseUrl: "wss://example.test",
    }),
    enabled: true,
    profile: Option.none(),
  };
}
function config(cwd = "/workspace"): ServerConfig {
  return {
    cwd,
    environment: { capabilities: {}, platform: { machine: "desktop" } },
  } as ServerConfig;
}
function harness() {
  const catalog = Atom.make<EnvironmentCatalogState>({
    isReady: true,
    entries: new Map([
      [FIRST, entry(FIRST)],
      [SECOND, entry(SECOND)],
    ]),
  });
  const configs = Atom.family((_id: EnvironmentId) => Atom.make<ServerConfig | null>(config()));
  const state = Atom.make(AsyncResult.success(AVAILABLE_CONNECTION_STATE));
  const full = createEnvironmentPresentationAtoms({
    catalogValueAtom: catalog,
    stateAtom: () => state,
    serverConfigValueAtom: configs,
  });
  const summaries = createEnvironmentSummaryAtoms({
    catalogValueAtom: catalog,
    presentationAtom: full.presentationAtom,
  });
  return { catalog, configs, state, full, ...summaries, registry: AtomRegistry.make() };
}

describe("environment summary subscriptions", () => {
  it("tracks loaded configs across environments, config loss and removal", () => {
    const h = harness();
    const stop = h.registry.subscribe(h.pullRequestsSupportedAtom, () => {});
    try {
      h.registry.set(h.configs(FIRST), null);
      h.registry.set(h.configs(SECOND), null);
      expect(h.registry.get(h.pullRequestsSupportedAtom)).toBe(false);
      h.registry.set(h.configs(FIRST), config());
      expect(h.registry.get(h.pullRequestsSupportedAtom)).toBe(true);
      h.registry.set(h.configs(SECOND), config());
      h.registry.set(h.configs(FIRST), null);
      expect(h.registry.get(h.pullRequestsSupportedAtom)).toBe(true);
      h.registry.set(h.catalog, { isReady: true, entries: new Map([[FIRST, entry(FIRST)]]) });
      expect(h.registry.get(h.pullRequestsSupportedAtom)).toBe(false);
      expect(h.registry.get(h.environmentIdsAtom)).toEqual([FIRST]);
      expect(h.registry.get(h.identitiesAtom)).toEqual([{ environmentId: FIRST, label: "first" }]);
      h.registry.set(h.catalog, {
        isReady: true,
        entries: new Map([
          [SECOND, entry(SECOND)],
          [FIRST, entry(FIRST)],
        ]),
      });
      expect(h.registry.get(h.environmentIdsAtom)).toEqual([SECOND, FIRST]);
      expect(h.registry.get(h.pullRequestsSupportedAtom)).toBe(true);
      h.registry.set(h.configs(SECOND), null);
      expect(h.registry.get(h.pullRequestsSupportedAtom)).toBe(false);
      h.registry.set(h.catalog, { isReady: true, entries: new Map() });
      expect(h.registry.get(h.environmentIdsAtom)).toEqual([]);
      expect(h.registry.get(h.identitiesAtom)).toEqual([]);
      expect(h.registry.get(h.environmentsAtom)).toEqual([]);
    } finally {
      stop();
      h.registry.dispose();
    }
  });

  it("retains an existing Bot list during reconnect without reporting the host online", () => {
    const h = harness();
    const stop = h.registry.mount(h.botSidebarEnvironmentIdsAtom);
    const visible = () => h.registry.get(h.botSidebarEnvironmentIdsAtom);
    const bots = {
      ...config(),
      openClawBots: true,
      settings: { ...config().settings, botsEnabled: true },
    };
    const phase = (phase: "connected" | "backoff" | "connecting" | "blocked" | "offline") =>
      h.registry.set(h.state, AsyncResult.success({ ...AVAILABLE_CONNECTION_STATE, phase }));
    try {
      h.registry.set(h.configs(FIRST), bots);
      phase("connecting");
      expect(visible()).toEqual([]);
      phase("connected");
      expect(visible()).toEqual([FIRST]);
      phase("offline");
      expect(visible()).toEqual([FIRST]);
      phase("backoff");
      expect(h.registry.get(h.connectedEnvironmentIdsAtom)).toEqual([]);
      expect(visible()).toEqual([FIRST]);
      h.registry.set(h.configs(SECOND), bots);
      phase("connecting");
      expect(visible()).toEqual([FIRST]);
      h.registry.set(h.configs(FIRST), config());
      expect(visible()).toEqual([]);
      phase("connected");
      expect(visible()).toEqual([SECOND]);
      h.registry.set(
        h.state,
        AsyncResult.success({
          ...AVAILABLE_CONNECTION_STATE,
          phase: "backoff",
          lastFailure: new ConnectionTransientError({
            reason: "approval-pending",
            detail: "Waiting for approval.",
          }),
        }),
      );
      expect(visible()).toEqual([]);
      phase("connected");
      expect(visible()).toEqual([SECOND]);
      phase("blocked");
      expect(visible()).toEqual([]);
      phase("connecting");
      expect(visible()).toEqual([]);
      phase("connected");
      expect(visible()).toEqual([SECOND]);
      h.registry.set(h.catalog, {
        isReady: true,
        entries: new Map([[SECOND, { ...entry(SECOND), enabled: false }]]),
      });
      expect(visible()).toEqual([]);
      h.registry.set(h.catalog, { isReady: true, entries: new Map([[SECOND, entry(SECOND)]]) });
      expect(visible()).toEqual([SECOND]);
      h.registry.set(h.catalog, { isReady: true, entries: new Map([[FIRST, entry(FIRST)]]) });
      expect(visible()).toEqual([]);
    } finally {
      stop();
      h.registry.dispose();
    }
  });

  it("orders pinned environments first and re-emits when pin state changes", () => {
    const h = harness();
    const stopPresentations = h.registry.subscribe(h.full.presentationsAtom, () => {});
    const stopSummaries = h.registry.subscribe(h.environmentsAtom, () => {});
    try {
      expect([...h.registry.get(h.full.presentationsAtom).keys()]).toEqual([FIRST, SECOND]);
      expect(h.registry.get(h.environmentIdsAtom)).toEqual([FIRST, SECOND]);
      expect(
        h.registry.get(h.environmentsAtom).map((env) => [env.environmentId, env.isPinned]),
      ).toEqual([
        [FIRST, false],
        [SECOND, false],
      ]);

      h.registry.set(h.catalog, {
        isReady: true,
        entries: new Map([
          [FIRST, entry(FIRST)],
          [SECOND, { ...entry(SECOND), pinned: true }],
        ]),
      });

      expect([...h.registry.get(h.full.presentationsAtom).keys()]).toEqual([SECOND, FIRST]);
      expect(h.registry.get(h.environmentIdsAtom)).toEqual([SECOND, FIRST]);
      expect(h.registry.get(h.identitiesAtom).map((item) => item.environmentId)).toEqual([
        SECOND,
        FIRST,
      ]);
      expect(
        h.registry.get(h.environmentsAtom).map((env) => [env.environmentId, env.isPinned]),
      ).toEqual([
        [SECOND, true],
        [FIRST, false],
      ]);

      h.registry.set(h.catalog, {
        isReady: true,
        entries: new Map([
          [FIRST, entry(FIRST)],
          [SECOND, entry(SECOND)],
        ]),
      });

      expect([...h.registry.get(h.full.presentationsAtom).keys()]).toEqual([FIRST, SECOND]);
      expect(h.registry.get(h.environmentIdsAtom)).toEqual([FIRST, SECOND]);
    } finally {
      stopPresentations();
      stopSummaries();
      h.registry.dispose();
    }
  });
});

describe("presentations with providers", () => {
  it("leaves out disabled connections until they are re-enabled", () => {
    const h = harness();
    const atom = h.full.presentationsWithProvidersAtom;
    const withSecond = (enabled: boolean): EnvironmentCatalogState => ({
      isReady: true,
      entries: new Map([
        [FIRST, entry(FIRST)],
        [SECOND, { ...entry(SECOND), enabled }],
      ]),
    });
    const stop = h.registry.subscribe(atom, () => {});
    try {
      h.registry.set(h.configs(SECOND), config("/second"));
      h.registry.set(h.catalog, withSecond(false));
      expect([...h.registry.get(atom).keys()]).toEqual([FIRST]);
      expect(h.registry.get(h.full.presentationsAtom).has(SECOND)).toBe(true);
      h.registry.set(h.catalog, withSecond(true));
      expect([...h.registry.get(atom).keys()]).toEqual([FIRST, SECOND]);
      expect(h.registry.get(atom).get(SECOND)?.serverConfig?.cwd).toBe("/second");
    } finally {
      stop();
      h.registry.dispose();
    }
  });

  it("leaves out unsupported environments", () => {
    const h = harness();
    const atom = h.full.presentationsWithProvidersAtom;
    const stop = h.registry.subscribe(atom, () => {});
    try {
      h.registry.set(h.catalog, {
        isReady: true,
        entries: new Map<EnvironmentId, ConnectionCatalogEntry>([
          [FIRST, entry(FIRST)],
          [SECOND, { ...entry(SECOND), unsupportedReason: "Server is too old." }],
        ]),
      });
      expect([...h.registry.get(atom).keys()]).toEqual([FIRST]);
    } finally {
      stop();
      h.registry.dispose();
    }
  });

  it("follows refused routes when nothing else about the connection changes", () => {
    const h = harness();
    const atom = h.full.presentationsWithProvidersAtom;
    const stop = h.registry.subscribe(atom, () => {});
    try {
      h.registry.set(h.state, AsyncResult.success({ ...AVAILABLE_CONNECTION_STATE }));
      expect(h.registry.get(atom).get(FIRST)?.refusedRouteIds).toEqual([]);
      h.registry.set(
        h.state,
        AsyncResult.success({ ...AVAILABLE_CONNECTION_STATE, refusedRouteIds: ["direct"] }),
      );
      expect(h.registry.get(atom).get(FIRST)?.refusedRouteIds).toEqual(["direct"]);
    } finally {
      stop();
      h.registry.dispose();
    }
  });
});

describe("connection presentation", () => {
  it("presents an enabled environment as connecting until its supervisor reports", () => {
    const h = harness();
    const phase = () => h.registry.get(h.full.presentationAtom(FIRST))?.connection.phase;
    const stop = h.registry.subscribe(h.full.presentationAtom(FIRST), () => {});
    try {
      expect(phase()).toBe("connecting");
      h.registry.set(h.catalog, {
        isReady: true,
        entries: new Map([[FIRST, { ...entry(FIRST), enabled: false }]]),
      });
      expect(phase()).toBe("available");
      h.registry.set(h.catalog, { isReady: true, entries: new Map([[FIRST, entry(FIRST)]]) });
      h.registry.set(h.state, AsyncResult.success({ ...AVAILABLE_CONNECTION_STATE }));
      expect(phase()).toBe("available");
    } finally {
      stop();
      h.registry.dispose();
    }
  });
});

it("only collects device readings for a live, authorized panel and waits for a new sample after a disconnect", () => {
  const h = harness();
  h.registry.set(h.catalog, { isReady: true, entries: new Map([[FIRST, entry(FIRST)]]) });
  const shell = Atom.make<EnvironmentShellState>(EMPTY_SHELL_STATE);
  const allowed: AuthSessionState = {
    authenticated: true,
    auth: {
      policy: "remote-reachable",
      bootstrapMethods: [],
      sessionMethods: [],
      sessionCookieName: "session",
    },
    scopes: ["orchestration:read"],
  };
  const session = Atom.make(AsyncResult.success<AuthSessionState>(allowed));
  const first = {
    sampledAt: 123,
    cpuCount: 8,
    cpuUtilization: 0.3,
    totalMemoryBytes: 10,
    availableMemoryBytes: 4,
  };
  const source = Atom.make(AsyncResult.success(first));
  const resource = Atom.make((get) => {
    signals.push("sample");
    return get(source);
  });
  const signals: string[] = [];
  const panel = createDeviceManager({
    presentations: h.full.presentationsAtom,
    shell: () => shell,
    session: () => session,
    prepared: () => Atom.make(Option.none()),
    threads: Atom.make([]),
    delegated: Atom.make(new Set<string>()),
    resources: () => resource,
    telemetry: () => Atom.make(AsyncResult.initial()),
  });
  const stop = h.registry.mount(panel.devices);
  h.registry.set(
    h.state,
    AsyncResult.success({ ...AVAILABLE_CONNECTION_STATE, phase: "connected" }),
  );
  h.registry.set(shell, { ...EMPTY_SHELL_STATE, status: "live" });
  expect(h.registry.get(panel.devices)[0]?.ready).toBe(true);
  expect(signals).toEqual([]);
  const close = h.registry.mount(panel.cards);
  const card = () => h.registry.get(panel.cards)[0]!;
  expect(card().sample).toEqual(first);
  h.registry.set(h.state, AsyncResult.success({ ...AVAILABLE_CONNECTION_STATE, phase: "offline" }));
  expect(card().sample).toBeNull();
  expect(card().counts).toBeNull();
  h.registry.set(
    h.state,
    AsyncResult.success({ ...AVAILABLE_CONNECTION_STATE, phase: "connected" }),
  );
  expect(card().sample).toBeNull();
  h.registry.set(source, AsyncResult.success({ ...first, sampledAt: 456 }));
  expect(card().sample?.sampledAt).toBe(456);
  expect(card().history).toHaveLength(1);
  h.registry.set(session, AsyncResult.success<AuthSessionState>({ ...allowed, permissions: [] }));
  expect(card().sample).toBeNull();
  close();
  stop();
  h.registry.dispose();
});
