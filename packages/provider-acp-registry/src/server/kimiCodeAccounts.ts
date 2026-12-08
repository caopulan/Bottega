import type { ProviderDriverCreateInput } from "@renaissancemind/provider-core/server/driver";
import * as ProviderHost from "@renaissancemind/provider-core/server/ProviderHost";
import * as Effect from "effect/Effect";
import * as Path from "effect/Path";
import type { AcpRegistrySettings } from "../settings.ts";

const REGION_ENVIRONMENT = {
  "mainland-cn": {
    KIMI_CODE_OAUTH_HOST: "https://auth.kimi.com",
    KIMI_CODE_BASE_URL: "https://api.kimi.com/coding/v1",
  },
  global: {
    KIMI_CODE_OAUTH_HOST: "https://auth.kimi.ai",
    KIMI_CODE_BASE_URL: "https://api.kimi.ai/coding/v1",
  },
} as const;

export const withKimiCodeAccountEnvironment = Effect.fn("KimiCodeAccounts.withEnvironment")(
  function* (input: ProviderDriverCreateInput<AcpRegistrySettings>) {
    if (input.config.source !== "registry" || input.config.agentId !== "kimi-code") return input;

    const additions: Array<{ name: string; value: string; sensitive: false }> = [];
    const add = (name: string, value: string) => {
      if (
        input.environment.some((variable) => variable.name === name) ||
        additions.some((variable) => variable.name === name)
      ) {
        return;
      }
      additions.push({ name, value, sensitive: false });
    };

    if (input.config.homeMode === "isolated") {
      const path = yield* Path.Path;
      const { paths } = yield* ProviderHost.ProviderHost;
      add(
        "KIMI_CODE_HOME",
        path.join(paths.stateDir, "provider-homes", "kimi-code", input.instanceId),
      );
    }
    if (input.config.loginRegion !== "auto") {
      for (const [name, value] of Object.entries(REGION_ENVIRONMENT[input.config.loginRegion])) {
        add(name, value);
      }
    }
    return additions.length === 0
      ? input
      : { ...input, environment: [...input.environment, ...additions] };
  },
);
