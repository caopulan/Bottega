import * as NodeServices from "@effect/platform-node/NodeServices";
import { expect, it } from "@effect/vitest";
import { ProviderInstanceId } from "@renaissancemind/contracts";
import * as ProviderHost from "@renaissancemind/provider-core/server/ProviderHost";
import * as TestProviderHost from "@renaissancemind/provider-testing/TestProviderHost";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import { AcpRegistrySettings } from "../settings.ts";
import { withKimiCodeAccountEnvironment } from "./kimiCodeAccounts.ts";

const layer = TestProviderHost.layer().pipe(Layer.provideMerge(NodeServices.layer));
const decodeSettings = Schema.decodeSync(AcpRegistrySettings);

it.layer(layer)("Kimi Code account homes", (it) => {
  it.effect("keeps the existing login and gives each additional account a stable home", () =>
    Effect.gen(function* () {
      const host = yield* ProviderHost.ProviderHost;
      const path = yield* Path.Path;
      const makeInput = (instanceId: string, homeMode: "default" | "isolated") => ({
        instanceId: ProviderInstanceId.make(instanceId),
        displayName: instanceId,
        enabled: true,
        environment: [],
        config: decodeSettings({ agentId: "kimi-code", homeMode }),
      });

      const existing = yield* withKimiCodeAccountEnvironment(makeInput("kimi", "default"));
      const second = yield* withKimiCodeAccountEnvironment(makeInput("kimi_work", "isolated"));
      const recreated = yield* withKimiCodeAccountEnvironment(makeInput("kimi_work", "isolated"));
      const third = yield* withKimiCodeAccountEnvironment(makeInput("kimi_personal", "isolated"));
      const expectedSecondHome = path.join(
        host.paths.stateDir,
        "provider-homes",
        "kimi-code",
        "kimi_work",
      );

      expect(existing.environment).toEqual([]);
      expect(second.environment).toEqual([
        { name: "KIMI_CODE_HOME", value: expectedSecondHome, sensitive: false },
      ]);
      expect(recreated.environment).toEqual(second.environment);
      expect(third.environment[0]?.value).toBe(
        path.join(host.paths.stateDir, "provider-homes", "kimi-code", "kimi_personal"),
      );
    }),
  );

  it.effect("pins OAuth and managed API calls to the selected login region", () =>
    Effect.gen(function* () {
      const makeInput = (loginRegion: "auto" | "mainland-cn" | "global") => ({
        instanceId: ProviderInstanceId.make("kimi"),
        displayName: "Kimi",
        enabled: true,
        environment: [],
        config: decodeSettings({ agentId: "kimi-code", loginRegion }),
      });

      const automatic = yield* withKimiCodeAccountEnvironment(makeInput("auto"));
      const china = yield* withKimiCodeAccountEnvironment(makeInput("mainland-cn"));
      const global = yield* withKimiCodeAccountEnvironment(makeInput("global"));

      expect(automatic.environment).toEqual([]);
      expect(china.environment).toEqual([
        { name: "KIMI_CODE_OAUTH_HOST", value: "https://auth.kimi.com", sensitive: false },
        {
          name: "KIMI_CODE_BASE_URL",
          value: "https://api.kimi.com/coding/v1",
          sensitive: false,
        },
      ]);
      expect(global.environment).toEqual([
        { name: "KIMI_CODE_OAUTH_HOST", value: "https://auth.kimi.ai", sensitive: false },
        {
          name: "KIMI_CODE_BASE_URL",
          value: "https://api.kimi.ai/coding/v1",
          sensitive: false,
        },
      ]);
    }),
  );

  it.effect("leaves other agents and an explicit Kimi home untouched", () =>
    Effect.gen(function* () {
      const other = yield* withKimiCodeAccountEnvironment({
        instanceId: ProviderInstanceId.make("other"),
        displayName: "Other",
        enabled: true,
        environment: [],
        config: decodeSettings({ agentId: "other-agent", homeMode: "isolated" }),
      });
      const explicit = yield* withKimiCodeAccountEnvironment({
        instanceId: ProviderInstanceId.make("kimi_work"),
        displayName: "Kimi Work",
        enabled: true,
        environment: [{ name: "KIMI_CODE_HOME", value: "/explicit/kimi-home", sensitive: false }],
        config: decodeSettings({ agentId: "kimi-code", homeMode: "isolated" }),
      });

      const explicitRegion = yield* withKimiCodeAccountEnvironment({
        instanceId: ProviderInstanceId.make("kimi_custom"),
        displayName: "Kimi Custom",
        enabled: true,
        environment: [
          { name: "KIMI_CODE_OAUTH_HOST", value: "https://auth.example.com", sensitive: false },
          {
            name: "KIMI_CODE_BASE_URL",
            value: "https://api.example.com/coding/v1",
            sensitive: false,
          },
        ],
        config: decodeSettings({ agentId: "kimi-code", loginRegion: "mainland-cn" }),
      });

      expect(other.environment).toEqual([]);
      expect(explicit.environment).toEqual([
        { name: "KIMI_CODE_HOME", value: "/explicit/kimi-home", sensitive: false },
      ]);
      expect(explicitRegion.environment).toEqual([
        { name: "KIMI_CODE_OAUTH_HOST", value: "https://auth.example.com", sensitive: false },
        {
          name: "KIMI_CODE_BASE_URL",
          value: "https://api.example.com/coding/v1",
          sensitive: false,
        },
      ]);
    }),
  );
});
