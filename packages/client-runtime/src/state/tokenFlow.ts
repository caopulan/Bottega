import {
  TokenFlowError,
  type TokenFlowLocalCommand,
  type TokenFlowReport,
  type TokenFlowReportInput,
  type TokenFlowStatus,
} from "@renaissancemind/contracts";
import { formatCount, formatUsd } from "@renaissancemind/shared/usageFormat";
import * as Schema from "effect/Schema";
import { withI18nMessage } from "../errors/translatable.ts";
import { msg } from "gt-i18n";
import type { MFunctionType } from "gt-i18n/types";

export {
  tokenFlowDeviceKey,
  tokenFlowEnrollment,
  tokenFlowDeviceRows,
  linkTokenFlowDevices,
  type TokenFlowDevicePanel,
  type TokenFlowDeviceResults,
} from "./tokenFlowDevices.ts";

export type TokenFlowAction = TokenFlowLocalCommand["action"];
export type TokenFlowSelection = Omit<TokenFlowReportInput, "days"> & { projectName?: string };

const isTokenFlowError = Schema.is(TokenFlowError);
const errorMessages = {
  install: msg(
    "Could not install Token Flow. Check npm, Node.js 20 or newer, and registry access on this environment.",
  ),
  cli: msg("Token Flow CLI is unavailable or busy. Check the installation and try again."),
  disabled: msg("Enable Token Flow in Settings on this environment first."),
  account: msg(
    "Could not connect to the Token Flow account. Check the connection or sign in again.",
  ),
  report: msg("Could not read the Token Flow report. Try syncing again."),
  settings: msg("Could not save Token Flow settings on this environment."),
} satisfies Record<TokenFlowError["stage"], string>;

export function localizeTokenFlowError<E>(error: E): E {
  return isTokenFlowError(error) ? withI18nMessage(error, errorMessages[error.stage]) : error;
}

export function isTokenFlowVerificationUrl(value: string) {
  try {
    const url = new URL(value);
    return (
      !url.username &&
      !url.password &&
      (url.pathname.endsWith("/device/verify") || url.pathname === "/bottega/verify") &&
      (url.protocol === "https:" ||
        (url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)))
    );
  } catch {
    return false;
  }
}

export function tokenFlowViews(linked: boolean, details: boolean, resolve: MFunctionType) {
  const options: { value: TokenFlowReportInput["view"]; label: string }[] = [
    { value: "local", label: resolve(msg("Local")) },
  ];
  if (linked) options.push({ value: "cloud", label: resolve(msg("Account")) });
  if (details)
    options.push(
      { value: "projects", label: resolve(msg("Projects")) },
      { value: "sessions", label: resolve(msg("Sessions")) },
    );
  return options;
}

export function tokenFlowDashboardMessage(data: TokenFlowReport, language: string, dark: boolean) {
  const { tokens, cached, output, cost, timeZone, trend, dashboard } = data;
  return {
    kind: "tokenFlowReport",
    language,
    dark,
    report: { tokens, cached, output, cost, timeZone, trend, dashboard },
  };
}

export function tokenFlowFigures(data: TokenFlowReport, locale: string, resolve: MFunctionType) {
  return [
    { label: resolve(msg("Tokens")), value: formatCount(data.tokens, locale) },
    {
      label: resolve(msg("Estimated cost")),
      value: data.cost === null ? "–" : formatUsd(data.cost, locale),
    },
    { label: resolve(msg("Cache read")), value: formatCount(data.cached, locale) },
    { label: resolve(msg("Output")), value: formatCount(data.output, locale) },
  ];
}

export function tokenFlowActivity(status: TokenFlowStatus, resolve: MFunctionType) {
  if (status.running) return resolve(msg("Syncing…"));
  if (status.failed) return resolve(msg("Sync failed. Try again."));
  if (status.paused) return resolve(msg("Automatic sync paused"));
  return status.account === "local"
    ? resolve(msg("Local only"))
    : resolve(msg("Automatic sync on"));
}

export function tokenFlowSettings(
  status: TokenFlowStatus,
  authorizing: boolean,
  resolve: MFunctionType,
  supportsDevices = false,
) {
  const rows: {
    action: TokenFlowAction;
    title: string;
    label: string;
    description?: string;
    confirmation?: string;
  }[] = [];
  if (!status.enabled || !status.compatible) {
    rows.push({
      action: "enable",
      title: resolve(msg("Usage collection")),
      label: status.compatible
        ? resolve(msg("Enable Token Flow"))
        : resolve(msg("Install CLI and enable")),
      description: resolve(
        msg(
          "Uses the CLI on this environment. A linked account syncs usage counts and the device name. Prompts and replies stay local.",
        ),
      ),
    });
  } else {
    rows.push({
      action: "sync",
      title: resolve(msg("Device name")),
      label: resolve(msg("Sync now")),
      description:
        status.account === "api"
          ? resolve(
              msg(
                "API keys identify devices by name. Sign in with a device to follow name changes without duplicating usage.",
              ),
            )
          : resolve(
              msg(
                "The device name follows this environment. Bottega checks for new usage every 10 minutes while the server runs.",
              ),
            ),
    });
    rows.push({
      title: resolve(msg("Automatic sync")),
      action: status.paused ? "resume" : "pause",
      label: status.paused
        ? resolve(msg("Resume automatic sync"))
        : resolve(msg("Pause automatic sync")),
      description: resolve(msg("This also changes automatic sync in the Token Flow CLI and app.")),
    });
    if (status.account === "local") {
      if (authorizing)
        rows.push({
          action: "confirm",
          title: resolve(msg("Device approval")),
          label: resolve(msg("Check approval")),
        });
      rows.push({
        action: "login",
        title: resolve(msg("Token Flow account")),
        label: authorizing
          ? resolve(msg("Restart sign-in"))
          : supportsDevices
            ? resolve(msg("Connect this device only"))
            : resolve(msg("Sign in to Token Flow")),
        description: resolve(msg("Approve this device in your browser, then check approval here.")),
      });
    } else
      rows.push({
        action: "logout",
        title: resolve(msg("Token Flow account")),
        label: resolve(msg("Sign out")),
        confirmation: resolve(
          msg("Sign out of Token Flow on this environment, including its CLI and app?"),
        ),
      });
  }
  if (status.enabled)
    rows.push({
      action: "disable",
      title: resolve(msg("Usage collection")),
      label: resolve(msg("Disable integration")),
      description: resolve(msg("Keeps the CLI, its data and any independent collector.")),
    });
  if (status.managed)
    rows.push({
      action: "uninstall",
      title: resolve(msg("CLI installed by Bottega")),
      label: resolve(msg("Remove CLI")),
      confirmation: resolve(
        msg(
          "Disable Token Flow and remove the CLI installed by Bottega? Your login and data will be kept.",
        ),
      ),
    });
  return rows;
}
