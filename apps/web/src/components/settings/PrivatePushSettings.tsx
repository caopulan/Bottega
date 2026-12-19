import {
  AuthProvidersManageScope,
  AuthSettingsWriteScope,
  type ApnsEnvironment,
  type EnvironmentId,
  type PrivatePushDeviceSummary,
  privatePushBotKey,
  type PrivatePushStatusResult,
} from "@renaissancemind/contracts";
import { errorDisplayMessage } from "@renaissancemind/client-runtime/errors";
import { useAtomValue } from "@effect/atom-react";
import * as Cause from "effect/Cause";
import { AsyncResult } from "effect/reactivity";
import { T, useGT, useMessages, Var } from "gt-react";
import { useRef, useState } from "react";

import {
  privatePushRemoveDeviceCommand,
  privatePushSaveConfigCommand,
  privatePushSendTestCommand,
  privatePushStatusQuery,
  privatePushSetMutedBotCommand,
  privatePushSetDeviceCategoriesCommand,
} from "../../state/privatePush";
import { usePrimaryEnvironmentId } from "../../state/environments";
import { useEnvironmentScope } from "../../state/session";
import { useAtomCommand } from "../../state/use-atom-command";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { Switch } from "../ui/switch";
import { Textarea } from "../ui/textarea";
import { toastManager } from "../ui/toast";
import { SettingsRow, SettingsSection } from "./settingsLayout";
import { useSearchableSetting } from "./settingsSearch";

function formatShortTimestamp(value: string | null): string | null {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function DeviceTokenBadges({ device }: { readonly device: PrivatePushDeviceSummary }) {
  const gt = useGT();
  return (
    <div className="flex flex-wrap gap-1.5 pt-1">
      <Badge variant="outline">
        {device.apsEnvironment === "sandbox" ? gt("Sandbox") : gt("Production")}
      </Badge>
      {device.hasWidgetPushToken ? <Badge variant="secondary">{gt("Widget push")}</Badge> : null}
      {device.hasLiveActivityPushToStartToken ? (
        <Badge variant="secondary">{gt("Live Activity start")}</Badge>
      ) : null}
      {device.hasLiveActivityUpdateToken ? (
        <Badge variant="secondary">{gt("Live Activity active")}</Badge>
      ) : null}
      {device.hasAlertToken ? <Badge variant="secondary">{gt("Alerts")}</Badge> : null}
    </div>
  );
}

export function PrivatePushSettings() {
  const environmentId = usePrimaryEnvironmentId();
  if (!environmentId) return null;
  return <ConnectedPrivatePushSettings environmentId={environmentId} />;
}

function ConnectedPrivatePushSettings({
  environmentId,
}: {
  readonly environmentId: EnvironmentId;
}) {
  const gt = useGT();
  const m = useMessages();
  const setting = useSearchableSetting();
  const canWriteSettings = useEnvironmentScope(environmentId, AuthSettingsWriteScope);
  const canManageProviders = useEnvironmentScope(environmentId, AuthProvidersManageScope);
  const statusResult = useAtomValue(privatePushStatusQuery({ environmentId, input: {} }));
  const saveConfig = useAtomCommand(privatePushSaveConfigCommand, { reportFailure: false });
  const removeDevice = useAtomCommand(privatePushRemoveDeviceCommand, { reportFailure: false });
  const sendTest = useAtomCommand(privatePushSendTestCommand, { reportFailure: false });
  const setMuted = useAtomCommand(privatePushSetMutedBotCommand);
  const setCategories = useAtomCommand(privatePushSetDeviceCategoriesCommand);
  const canMute = useAtomValue(privatePushSetMutedBotCommand.permissionAtom(environmentId));
  const canSetCategories = useAtomValue(
    privatePushSetDeviceCategoriesCommand.permissionAtom(environmentId),
  );
  const loadedStatus: PrivatePushStatusResult | null = AsyncResult.isSuccess(statusResult)
    ? statusResult.value
    : null;

  const [overrideStatus, setOverrideStatus] = useState<PrivatePushStatusResult | null>(null);
  const status = overrideStatus ?? loadedStatus;
  const config = status?.config ?? null;
  const devices = status?.devices ?? [];

  const [teamIdDraft, setTeamIdDraft] = useState<string | null>(null);
  const [keyIdDraft, setKeyIdDraft] = useState<string | null>(null);
  const [bundleIdDraft, setBundleIdDraft] = useState<string | null>(null);
  const [apsEnvironmentDraft, setApsEnvironmentDraft] = useState<ApnsEnvironment | null>(null);
  const [privateKeyDraft, setPrivateKeyDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const teamId = teamIdDraft ?? config?.teamId ?? "";
  const keyId = keyIdDraft ?? config?.keyId ?? "";
  const registeredDevice = status?.devices[0];
  const bundleId =
    bundleIdDraft ??
    (config?.updatedAt ? config.bundleId : registeredDevice?.bundleId) ??
    config?.bundleId ??
    "ai.renaissancemind.bottega";
  const apsEnvironment = apsEnvironmentDraft ?? config?.apsEnvironment ?? "production";

  const applyConfigUpdate = async (
    patch: Parameters<typeof privatePushSaveConfigCommand.run>[1]["input"],
    successMessage: string,
  ) => {
    setBusy(true);
    const result = await saveConfig({ environmentId, input: patch });
    setBusy(false);
    if (!AsyncResult.isSuccess(result)) {
      toastManager.add({
        type: "error",
        title: gt("Could not save private APNs settings"),
        description: AsyncResult.isFailure(result)
          ? errorDisplayMessage(Cause.squash(result.cause), m)
          : gt("Check the APNs credentials and try again."),
      });
      return;
    }
    setOverrideStatus(result.value);
    if (patch.privateKeyPem !== undefined || patch.clearPrivateKey) {
      setPrivateKeyDraft("");
    }
    if (patch.teamId !== undefined) setTeamIdDraft(null);
    if (patch.keyId !== undefined) setKeyIdDraft(null);
    if (patch.bundleId !== undefined) setBundleIdDraft(null);
    if (patch.apsEnvironment !== undefined) setApsEnvironmentDraft(null);
    toastManager.add({ type: "success", title: successMessage });
  };

  const handleSaveCredentials = async () => {
    await applyConfigUpdate(
      {
        teamId: teamId.trim(),
        keyId: keyId.trim(),
        bundleId: bundleId.trim(),
        apsEnvironment,
        ...(privateKeyDraft.trim().length > 0 ? { privateKeyPem: privateKeyDraft.trim() } : {}),
      },
      gt("Private APNs credentials saved"),
    );
  };

  const handleRemoveDevice = async (deviceId: string) => {
    setBusy(true);
    const result = await removeDevice({ environmentId, input: { deviceId } });
    setBusy(false);
    if (!AsyncResult.isSuccess(result)) {
      toastManager.add({
        type: "error",
        title: gt("Could not remove iOS device"),
        description: AsyncResult.isFailure(result)
          ? errorDisplayMessage(Cause.squash(result.cause), m)
          : gt("Try again."),
      });
      return;
    }
    setOverrideStatus(result.value);
    toastManager.add({ type: "success", title: gt("iOS device removed") });
  };

  const handleSendTest = async (includeAlert: boolean) => {
    setBusy(true);
    const commandResult = await sendTest({ environmentId, input: { includeAlert } });
    setBusy(false);
    if (!AsyncResult.isSuccess(commandResult)) {
      toastManager.add({
        type: "error",
        title: gt("Test push failed"),
        description: AsyncResult.isFailure(commandResult)
          ? errorDisplayMessage(Cause.squash(commandResult.cause), m)
          : gt("Verify APNs configuration first."),
      });
      return;
    }
    const result = commandResult.value;
    if (result.attempted === 0) {
      toastManager.add({
        type: "info",
        title: gt("No push tokens registered yet"),
        description: gt("Open the paired iOS app so it can register its push tokens."),
      });
    } else if (result.failed === 0) {
      toastManager.add({
        type: "success",
        title: gt("Sent {delivered} test APNs request(s)", { delivered: result.delivered }),
      });
    } else {
      toastManager.add({
        type: "error",
        title: gt("Test push had {failed} failure(s)", { failed: result.failed }),
        description: result.errors[0] ?? gt("Check APNs environment and key settings."),
      });
    }
  };

  const lastDeliveryLabel = formatShortTimestamp(config?.lastDeliveryAt ?? null);

  return (
    <SettingsSection id="private-push" title={gt("Private iOS push & widget sync")}>
      <SettingsRow
        {...setting("private-push")}
        description={
          <T>
            Use Apple Push Notification service (APNs) to refresh paired iOS widgets and notify you
            when a bot sends a message in its main conversation.
          </T>
        }
        control={
          <Switch
            checked={config?.enabled ?? false}
            disabled={busy || !canWriteSettings || !config}
            onCheckedChange={(enabled) => {
              void applyConfigUpdate(
                { enabled },
                enabled ? gt("Private APNs enabled") : gt("Private APNs disabled"),
              );
            }}
            aria-label={gt("Enable private APNs")}
          />
        }
      />

      <SettingsRow
        title={gt("Private notifications")}
        description={
          <T>Send alerts to paired iPhones according to their notification categories.</T>
        }
        control={
          <Switch
            checked={config?.alertsEnabled ?? true}
            disabled={busy || !canWriteSettings || !config}
            onCheckedChange={(alertsEnabled) => {
              void applyConfigUpdate(
                { alertsEnabled },
                alertsEnabled
                  ? gt("Private notifications enabled")
                  : gt("Private notifications paused"),
              );
            }}
            aria-label={gt("Private notifications")}
          />
        }
      />

      <SettingsRow
        title={gt("APNs environment")}
        description={
          <T>
            Use Sandbox for Xcode debug builds and Production for TestFlight or Ad Hoc/App Store
            builds.
          </T>
        }
        control={
          <Select
            value={apsEnvironment}
            disabled={busy || !canWriteSettings}
            onValueChange={(value) => {
              if (value === "sandbox" || value === "production") {
                setApsEnvironmentDraft(value);
              }
            }}
          >
            <SelectTrigger size="sm" className="w-full sm:w-44" aria-label={gt("APNs environment")}>
              <SelectValue>
                {apsEnvironment === "sandbox" ? gt("Sandbox") : gt("Production")}
              </SelectValue>
            </SelectTrigger>
            <SelectPopup align="end" alignItemWithTrigger={false}>
              <SelectItem value="production" hideIndicator>
                {gt("Production")}
              </SelectItem>
              <SelectItem value="sandbox" hideIndicator>
                {gt("Sandbox")}
              </SelectItem>
            </SelectPopup>
          </Select>
        }
      />

      <div className="space-y-3 rounded-lg border border-border/70 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="text-sm font-medium">{gt("Apple Developer APNs credentials")}</div>
            <p className="text-xs text-muted-foreground">
              <T>
                The .p8 private key is stored locally in this server's secret store (mode 0600) and
                is never sent to mobile clients or returned by the API.
              </T>
            </p>
          </div>
          <Badge variant={config?.configured ? "secondary" : "outline"}>
            {config?.configured ? gt("Configured") : gt("Incomplete")}
          </Badge>
        </div>

        <div className="grid gap-3 sm:grid-cols-3">
          <label className="space-y-1 text-xs">
            <span className="text-muted-foreground">{gt("Team ID")}</span>
            <Input
              data-broadcast-field
              value={teamId}
              disabled={busy || !canWriteSettings}
              placeholder="A1B2C3D4E5"
              maxLength={10}
              onChange={(event) => setTeamIdDraft(event.target.value.toUpperCase())}
            />
          </label>
          <label className="space-y-1 text-xs">
            <span className="text-muted-foreground">{gt("Key ID")}</span>
            <Input
              data-broadcast-field
              value={keyId}
              disabled={busy || !canWriteSettings}
              placeholder="9X8Y7Z6W5V"
              maxLength={10}
              onChange={(event) => setKeyIdDraft(event.target.value.toUpperCase())}
            />
          </label>
          <label className="space-y-1 text-xs">
            <span className="text-muted-foreground">{gt("iOS Bundle ID")}</span>
            <Input
              value={bundleId}
              disabled={busy || !canWriteSettings}
              placeholder="ai.renaissancemind.bottega"
              onChange={(event) => setBundleIdDraft(event.target.value)}
            />
          </label>
        </div>

        <div className="space-y-1.5 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-muted-foreground">
              {config?.keyFingerprint ? (
                <T>
                  APNs Auth Key (.p8), saved key fingerprint:{" "}
                  <code>
                    <Var>{config.keyFingerprint}</Var>
                  </code>
                </T>
              ) : (
                gt("APNs Auth Key (.p8 PEM)")
              )}
            </span>
            <div className="flex items-center gap-2">
              <input
                ref={fileInputRef}
                type="file"
                accept=".p8,.pem,text/plain"
                className="hidden"
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  if (!file) return;
                  void file.text().then((text) => setPrivateKeyDraft(text));
                  event.target.value = "";
                }}
              />
              <Button
                type="button"
                size="xs"
                variant="outline"
                disabled={busy || !canWriteSettings || !canManageProviders}
                onClick={() => fileInputRef.current?.click()}
              >
                {gt("Load .p8 file")}
              </Button>
              {config?.keyFingerprint ? (
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  disabled={busy || !canWriteSettings || !canManageProviders}
                  onClick={() => {
                    void applyConfigUpdate(
                      { clearPrivateKey: true },
                      gt("APNs private key removed"),
                    );
                  }}
                >
                  {gt("Clear key")}
                </Button>
              ) : null}
            </div>
          </div>
          <Textarea
            rows={4}
            data-broadcast-field
            value={privateKeyDraft}
            disabled={busy || !canWriteSettings || !canManageProviders}
            placeholder={
              config?.keyFingerprint
                ? gt("Paste a new .p8 key only to replace the stored key")
                : // oxlint-disable-next-line bottega/no-untranslated-copy -- standard PKCS#8 PEM header format
                  "-----BEGIN PRIVATE KEY-----\n...\n-----END PRIVATE KEY-----"
            }
            onChange={(event) => setPrivateKeyDraft(event.target.value)}
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <div className="text-xs text-muted-foreground">
            {config?.lastError ? (
              <span className="text-destructive">
                <T>
                  Last APNs error: <Var>{config.lastError}</Var>
                </T>
              </span>
            ) : lastDeliveryLabel ? (
              <T>
                Last APNs delivery: <Var>{lastDeliveryLabel}</Var>
              </T>
            ) : (
              gt("No APNs deliveries recorded yet.")
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={busy || !canWriteSettings || !config?.configured || !config?.enabled}
              onClick={() => {
                void handleSendTest(true);
              }}
            >
              {gt("Send test push")}
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={
                busy ||
                !canWriteSettings ||
                (privateKeyDraft.trim().length > 0 && !canManageProviders)
              }
              onClick={() => {
                void handleSaveCredentials();
              }}
            >
              {gt("Save credentials")}
            </Button>
          </div>
        </div>
      </div>

      <div className="space-y-2 rounded-lg border border-border/70 p-4">
        <div className="text-sm font-medium">{gt("Muted bots")}</div>
        {(status?.mutedBots ?? []).map((bot) => (
          <SettingsRow
            key={privatePushBotKey(bot.target)}
            title={bot.label}
            control={
              <Button
                size="sm"
                variant="outline"
                disabled={!canMute}
                onClick={async () => {
                  const result = await setMuted({ environmentId, input: { ...bot, muted: false } });
                  if (AsyncResult.isSuccess(result)) setOverrideStatus(result.value);
                }}
              >
                {gt("Unmute")}
              </Button>
            }
          />
        ))}
        {!status?.mutedBots?.length && (
          <div className="text-sm text-muted-foreground">{gt("No muted bots")}</div>
        )}
      </div>
      <div className="space-y-2 rounded-lg border border-border/70 p-4">
        <div className="flex items-center justify-between gap-2">
          <div className="text-sm font-medium">
            <T>
              Registered iOS devices (<Var>{devices.length}</Var>)
            </T>
          </div>
        </div>
        {devices.length === 0 ? (
          <p className="text-xs text-muted-foreground">
            <T>
              No iOS devices have registered for private push yet. Open Bottega on your paired
              iPhone while connected over LAN or Tailscale.
            </T>
          </p>
        ) : (
          <div className="divide-y divide-border/60">
            {devices.map((device) => {
              const lastPush = formatShortTimestamp(device.lastPushAt);
              const lastRefresh = formatShortTimestamp(device.lastWidgetRefreshAt);
              return (
                <div
                  key={device.deviceId}
                  className="flex flex-wrap items-start justify-between gap-3 py-2.5 first:pt-1 last:pb-0"
                >
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="text-sm font-medium">{device.label}</div>
                    <div className="text-xs text-muted-foreground">
                      {device.bundleId}
                      {device.iosMajorVersion ? ` · iOS ${device.iosMajorVersion}` : ""}
                      {lastRefresh ? ` · ${gt("Widget pull {time}", { time: lastRefresh })}` : ""}
                      {lastPush ? ` · ${gt("Last push {time}", { time: lastPush })}` : ""}
                    </div>
                    {device.lastPushError ? (
                      <div className="text-xs text-destructive">{device.lastPushError}</div>
                    ) : null}
                    <DeviceTokenBadges device={device} />
                    <div className="space-y-1 pt-2">
                      {(
                        [
                          ["botMessages", gt("Bot messages")],
                          ["threadAttention", gt("Approvals and questions")],
                          ["threadCompletion", gt("Task completion and failures")],
                          ["collaborationRooms", gt("Bot collaboration rooms")],
                          ["usageLimits", gt("Account usage limits")],
                          ["agentNotifications", gt("Agent notifications")],
                        ] as const
                      ).map(([category, label]) => {
                        const categories = device.categories ?? {
                          botMessages: device.botMessagesEnabled === true,
                          threadAttention: false,
                          threadCompletion: false,
                          collaborationRooms: false,
                          usageLimits: false,
                          agentNotifications: false,
                        };
                        return (
                          <SettingsRow
                            key={category}
                            title={label}
                            control={
                              <Switch
                                aria-label={label}
                                checked={categories[category]}
                                disabled={!canSetCategories}
                                onCheckedChange={async (enabled) => {
                                  const result = await setCategories({
                                    environmentId,
                                    input: {
                                      deviceId: device.deviceId,
                                      categories: { ...categories, [category]: enabled },
                                    },
                                  });
                                  if (AsyncResult.isSuccess(result))
                                    setOverrideStatus(result.value);
                                }}
                              />
                            }
                          />
                        );
                      })}
                    </div>
                  </div>
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    disabled={busy || !canWriteSettings}
                    onClick={() => {
                      void handleRemoveDevice(device.deviceId);
                    }}
                  >
                    {gt("Remove")}
                  </Button>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </SettingsSection>
  );
}
