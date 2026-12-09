import type { EnvironmentId } from "@renaissancemind/contracts";
import { useAtomValue } from "@effect/atom-react";

import { isLoopbackHostname } from "~/environments/primary/target";
import { isHostedStaticApp } from "~/hostedPairing";
import { persistClientSettingsUpdate, useClientSettings } from "~/hooks/useSettings";
import { useEnvironments } from "~/state/environments";
import { hostEnvironmentIdAtom } from "~/state/primaryEnvironment";

export interface TrustedLocalHostState {
  /** Verified local Bottega environment B, or null if this client cannot trust any host as local. */
  readonly localEnvironmentId: EnvironmentId | null;
  readonly source: "desktop" | "registered-browser" | "none";
  /** Self-hosted browser candidate that can be explicitly registered by the user. */
  readonly registerableCandidate: {
    readonly environmentId: EnvironmentId;
    readonly label: string;
    readonly httpBaseUrl: string;
  } | null;
  readonly isDesktop: boolean;
  readonly isHostedWeb: boolean;
}

function isLoopbackPrimaryUrl(url: string): boolean {
  try {
    return isLoopbackHostname(new URL(url).hostname);
  } catch {
    return false;
  }
}

export function useTrustedLocalHostState(): TrustedLocalHostState {
  const isDesktop = typeof window !== "undefined" && window.desktopBridge !== undefined;
  const isHostedWeb = !isDesktop && isHostedStaticApp();
  const hostEnvironmentId = useAtomValue(hostEnvironmentIdAtom);
  const registeredId = useClientSettings((settings) => settings.registeredLocalHostEnvironmentId);
  const { environments } = useEnvironments();

  if (isDesktop) {
    const matched =
      hostEnvironmentId !== null
        ? environments.find(
            (env) =>
              env.environmentId === hostEnvironmentId && env.connection.phase === "connected",
          )
        : undefined;
    return {
      localEnvironmentId: matched?.environmentId ?? null,
      source: matched ? "desktop" : "none",
      registerableCandidate: null,
      isDesktop: true,
      isHostedWeb: false,
    };
  }

  if (isHostedWeb) {
    return {
      localEnvironmentId: null,
      source: "none",
      registerableCandidate: null,
      isDesktop: false,
      isHostedWeb: true,
    };
  }

  const loopbackPrimary = environments.find(
    (env) =>
      env.connection.phase === "connected" &&
      env.entry.target._tag === "PrimaryConnectionTarget" &&
      isLoopbackPrimaryUrl(env.entry.target.httpBaseUrl),
  );

  const registerableCandidate =
    loopbackPrimary && loopbackPrimary.entry.target._tag === "PrimaryConnectionTarget"
      ? {
          environmentId: loopbackPrimary.environmentId,
          label: loopbackPrimary.label,
          httpBaseUrl: loopbackPrimary.entry.target.httpBaseUrl,
        }
      : null;

  if (registeredId !== null && registerableCandidate?.environmentId === registeredId) {
    return {
      localEnvironmentId: registerableCandidate.environmentId,
      source: "registered-browser",
      registerableCandidate,
      isDesktop: false,
      isHostedWeb: false,
    };
  }

  return {
    localEnvironmentId: null,
    source: "none",
    registerableCandidate,
    isDesktop: false,
    isHostedWeb: false,
  };
}

export async function registerBrowserLocalHost(environmentId: EnvironmentId | null): Promise<void> {
  await persistClientSettingsUpdate((current) => ({
    ...current,
    registeredLocalHostEnvironmentId: environmentId,
  }));
}
