import {
  AuthSettingsWriteScope,
  type EnvironmentId,
  type ExternalSyncRulesSettings,
  type ExternalSyncWaitTimeoutSeconds,
} from "@renaissancemind/contracts";
import { T, useGT, Var } from "gt-react";
import { FolderSyncIcon, HardDriveIcon, LaptopIcon, PlusIcon, Trash2Icon } from "lucide-react";
import { useEffect, useState } from "react";

import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import {
  Dialog,
  DialogAction,
  DialogClose,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "~/components/ui/dialog";
import { Input } from "~/components/ui/input";
import {
  Select,
  SelectItem,
  SelectPopup,
  SelectTrigger,
  SelectValue,
} from "~/components/ui/select";
import { Switch } from "~/components/ui/switch";
import { stackedThreadToast, toastManager } from "~/components/ui/toast";
import {
  generateExternalSyncGroupId,
  getExternalSyncBackendBridge,
} from "~/externalSync/externalSyncBridge";
import {
  registerBrowserLocalHost,
  useTrustedLocalHostState,
} from "~/externalSync/localHostEnvironment";
import { persistClientSettingsUpdate, useClientSettings } from "~/hooks/useSettings";
import { useEnvironments } from "~/state/environments";
import { useEnvironmentsWithScope } from "~/state/session";
import { SettingsRow, SettingsSection } from "./settingsLayout";

function parseWaitTimeout(value: unknown): ExternalSyncWaitTimeoutSeconds | null {
  if (value === "0") return 0;
  if (value === "10") return 10;
  if (value === "20") return 20;
  return null;
}

export function ExternalSyncGlobalSettings() {
  const gt = useGT();
  const localOpenEnabled = useClientSettings((settings) => settings.externalSyncLocalOpenEnabled);
  const waitTimeoutSeconds = useClientSettings(
    (settings) => settings.externalSyncWaitTimeoutSeconds,
  );
  const trustedLocal = useTrustedLocalHostState();
  const { environments } = useEnvironments();

  const connectedEnvironments = environments.filter((env) => env.connection.phase === "connected");
  const writableSettingsEnvs = useEnvironmentsWithScope(
    connectedEnvironments,
    AuthSettingsWriteScope,
  );
  const ruleCapableEnvs = connectedEnvironments.filter(
    (env) => env.serverConfig?.environment.capabilities.externalSyncRootRulesV1 === true,
  );

  const [rulesByEnv, setRulesByEnv] = useState<Readonly<Record<string, ExternalSyncRulesSettings>>>(
    {},
  );
  const [rootDialogOpen, setRootDialogOpen] = useState(false);
  const [newRuleLabel, setNewRuleLabel] = useState("SynologyDrive");
  const [newRulePathsByEnv, setNewRulePathsByEnv] = useState<Readonly<Record<string, string>>>({});
  const [isSavingRules, setIsSavingRules] = useState(false);

  const capableEnvIds = ruleCapableEnvs
    .filter((env) => writableSettingsEnvs.has(env.environmentId))
    .map((env) => env.environmentId);
  const capableEnvKey = capableEnvIds.join(",");

  // oxlint-disable-next-line bottega/no-unreasoned-state-sync -- fetches on-demand server sync root rules when the settings section mounts or connected rule-capable environments change
  useEffect(() => {
    const ids = capableEnvKey ? (capableEnvKey.split(",") as EnvironmentId[]) : [];
    if (ids.length === 0) return;
    let cancelled = false;
    const bridge = getExternalSyncBackendBridge();
    void Promise.all(
      ids.map(async (environmentId) => {
        try {
          const rules = await bridge.listExternalSyncRules(environmentId);
          return [environmentId, rules] as const;
        } catch {
          return null;
        }
      }),
    ).then((results) => {
      if (cancelled) return;
      const next: Record<string, ExternalSyncRulesSettings> = {};
      for (const entry of results) {
        if (entry) next[entry[0]] = entry[1];
      }
      setRulesByEnv((previous) =>
        Object.fromEntries(
          Object.entries(next).map(([id, rules]) => [
            id,
            (previous[id]?.revision ?? -1) > rules.revision ? previous[id]! : rules,
          ]),
        ),
      );
    });
    return () => {
      cancelled = true;
    };
  }, [capableEnvKey]);

  const updateClientSyncSetting = (patch: {
    readonly externalSyncLocalOpenEnabled?: boolean;
    readonly externalSyncWaitTimeoutSeconds?: ExternalSyncWaitTimeoutSeconds;
  }) => {
    void persistClientSettingsUpdate((current) => ({
      ...current,
      ...patch,
    })).catch((error) => {
      toastManager.add(
        stackedThreadToast({
          type: "error",
          title: gt("Could not save sync preference"),
          description: error instanceof Error ? error.message : gt("An error occurred."),
        }),
      );
    });
  };

  // Group all root rules across environments by shared ruleId.
  const combinedRules = new Map<
    string,
    {
      readonly ruleId: string;
      readonly label: string;
      readonly entries: Array<{
        readonly environmentId: EnvironmentId;
        readonly environmentLabel: string;
        readonly rootPath: string;
      }>;
    }
  >();

  for (const env of ruleCapableEnvs) {
    const envRules = rulesByEnv[env.environmentId];
    if (!envRules) continue;
    for (const [ruleId, entry] of Object.entries(envRules.roots)) {
      const existing = combinedRules.get(ruleId);
      const row = {
        environmentId: env.environmentId,
        environmentLabel: env.label,
        rootPath: entry.rootPath,
      };
      if (existing) {
        existing.entries.push(row);
      } else {
        combinedRules.set(ruleId, {
          ruleId,
          label: entry.label,
          entries: [row],
        });
      }
    }
  }

  const handleSaveNewRootRule = async () => {
    const label = newRuleLabel.trim();
    if (!label) return;
    const targets = ruleCapableEnvs
      .filter((env) => writableSettingsEnvs.has(env.environmentId))
      .map((env) => ({
        env,
        rootPath: (newRulePathsByEnv[env.environmentId] ?? "").trim(),
      }))
      .filter((item) => item.rootPath.length > 0);

    if (targets.length === 0) return;

    setIsSavingRules(true);
    const bridge = getExternalSyncBackendBridge();
    const ruleId = generateExternalSyncGroupId();
    const failures: string[] = [];
    const updatedMap: Record<string, ExternalSyncRulesSettings> = { ...rulesByEnv };

    for (const { env, rootPath } of targets) {
      try {
        const current = rulesByEnv[env.environmentId];
        const next = await bridge.updateExternalSyncRules(env.environmentId, {
          expectedRevision: current?.revision ?? 0,
          upserts: {
            [ruleId]: { label, rootPath },
          },
        });
        updatedMap[env.environmentId] = next;
      } catch (error) {
        failures.push(
          `${env.label}: ${error instanceof Error ? error.message : gt("Unknown error")}`,
        );
      }
    }

    setRulesByEnv(updatedMap);
    setIsSavingRules(false);

    if (failures.length === 0) {
      setRootDialogOpen(false);
      setNewRulePathsByEnv({});
      toastManager.add(
        stackedThreadToast({
          type: "success",
          title: gt("Saved sync root rule"),
          description: label,
        }),
      );
      return;
    }

    toastManager.add(
      stackedThreadToast({
        type: "warning",
        title: gt("Some environments could not save the sync root rule"),
        description: failures.join(" · "),
      }),
    );
  };

  const handleRemoveRootRule = async (ruleId: string, label: string) => {
    setIsSavingRules(true);
    const bridge = getExternalSyncBackendBridge();
    const updatedMap: Record<string, ExternalSyncRulesSettings> = { ...rulesByEnv };
    const failures: string[] = [];

    for (const env of ruleCapableEnvs) {
      const current = rulesByEnv[env.environmentId];
      if (!current || !(ruleId in current.roots) || !writableSettingsEnvs.has(env.environmentId)) {
        continue;
      }
      try {
        const next = await bridge.updateExternalSyncRules(env.environmentId, {
          expectedRevision: current.revision,
          removeIds: [ruleId],
        });
        updatedMap[env.environmentId] = next;
      } catch (error) {
        failures.push(
          `${env.label}: ${error instanceof Error ? error.message : gt("Unknown error")}`,
        );
      }
    }

    setRulesByEnv(updatedMap);
    setIsSavingRules(false);
    if (failures.length > 0) {
      toastManager.add(
        stackedThreadToast({
          type: "error",
          title: gt("Could not remove sync root rule"),
          description: failures.join(" · "),
        }),
      );
    } else {
      toastManager.add(
        stackedThreadToast({
          type: "info",
          title: gt("Removed sync root rule"),
          description: label,
        }),
      );
    }
  };

  const handleToggleMarkers = async (environmentId: EnvironmentId, enabled: boolean) => {
    const current = rulesByEnv[environmentId];
    const bridge = getExternalSyncBackendBridge();
    setIsSavingRules(true);
    try {
      const next = await bridge.updateExternalSyncRules(environmentId, {
        expectedRevision: current?.revision ?? 0,
        markersEnabled: enabled,
      });
      setRulesByEnv((prev) => ({ ...prev, [environmentId]: next }));
    } catch (error) {
      toastManager.add(
        stackedThreadToast({
          type: "error",
          title: gt("Could not update marker setting"),
          description: error instanceof Error ? error.message : gt("An error occurred."),
        }),
      );
    }
    setIsSavingRules(false);
  };

  return (
    <>
      <SettingsSection
        id="external-file-sync"
        title={gt("External file sync")}
        icon={<FolderSyncIcon className="size-4 text-muted-foreground" />}
        headerAction={
          ruleCapableEnvs.some((env) => writableSettingsEnvs.has(env.environmentId)) ? (
            <Button
              size="sm"
              variant="outline"
              disabled={isSavingRules}
              onClick={() => setRootDialogOpen(true)}
            >
              <PlusIcon />
              <T>Add sync root</T>
            </Button>
          ) : null
        }
      >
        <SettingsRow
          title={gt("Verified local open for synced files")}
          description={gt(
            "Open remote files directly in local apps when both sides match by full SHA-256. Turning this off disables local synced opening and falls back to preview or download. Remote Office lock warnings are always shown.",
          )}
          devicePreference
          control={
            <Switch
              checked={localOpenEnabled}
              onCheckedChange={(checked) =>
                updateClientSyncSetting({ externalSyncLocalOpenEnabled: Boolean(checked) })
              }
              aria-label={gt("Verified local open for synced files")}
            />
          }
        />

        <SettingsRow
          title={gt("Wait for external sync before prompting")}
          description={gt(
            "When a remote file is newer or not yet on disk locally, Bottega watches the local path read-only and opens automatically once SHA-256 matches.",
          )}
          devicePreference
          control={
            <Select
              value={String(waitTimeoutSeconds)}
              disabled={!localOpenEnabled}
              onValueChange={(value) => {
                const parsed = parseWaitTimeout(value);
                if (parsed !== null) {
                  updateClientSyncSetting({ externalSyncWaitTimeoutSeconds: parsed });
                }
              }}
            >
              <SelectTrigger size="sm" aria-label={gt("Wait for external sync before prompting")}>
                <SelectValue>
                  {waitTimeoutSeconds === 10
                    ? gt("Wait 10 seconds (Recommended)")
                    : waitTimeoutSeconds === 20
                      ? gt("Wait 20 seconds")
                      : gt("Do not wait")}
                </SelectValue>
              </SelectTrigger>
              <SelectPopup align="end" alignItemWithTrigger={false}>
                <SelectItem hideIndicator value="10">
                  <T>Wait 10 seconds (Recommended)</T>
                </SelectItem>
                <SelectItem hideIndicator value="20">
                  <T>Wait 20 seconds</T>
                </SelectItem>
                <SelectItem hideIndicator value="0">
                  <T>Do not wait</T>
                </SelectItem>
              </SelectPopup>
            </Select>
          }
        />

        {!trustedLocal.isDesktop &&
        !trustedLocal.isHostedWeb &&
        trustedLocal.registerableCandidate ? (
          <SettingsRow
            title={gt("This browser's local machine")}
            description={gt(
              "Because localhost can be forwarded over SSH, confirm that {label} ({url}) runs on this computer before opening synced files locally.",
              {
                label: trustedLocal.registerableCandidate.label,
                url: trustedLocal.registerableCandidate.httpBaseUrl,
              },
            )}
            devicePreference
            status={
              trustedLocal.source === "registered-browser" ? (
                <Badge variant="success" size="sm">
                  <T>Registered as this computer</T>
                </Badge>
              ) : (
                <Badge variant="outline" size="sm">
                  <T>Not registered</T>
                </Badge>
              )
            }
            control={
              trustedLocal.source === "registered-browser" ? (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => void registerBrowserLocalHost(null)}
                >
                  <T>Unregister</T>
                </Button>
              ) : (
                <Button
                  size="sm"
                  variant="default"
                  onClick={() =>
                    void registerBrowserLocalHost(
                      trustedLocal.registerableCandidate?.environmentId ?? null,
                    )
                  }
                >
                  <LaptopIcon />
                  <T>Trust as this computer</T>
                </Button>
              )
            }
          />
        ) : null}

        {ruleCapableEnvs.length > 0 ? (
          <SettingsRow
            title={gt("Detect .bottega-sync marker files")}
            description={gt(
              "Opt-in per environment. When enabled, Bottega reads a .bottega-sync UUID file in registered project roots so Synology or NAS folders match automatically.",
            )}
          >
            <div className="space-y-2 pb-3 pt-2">
              {ruleCapableEnvs.map((env) => {
                const envRules = rulesByEnv[env.environmentId];
                const canWrite = writableSettingsEnvs.has(env.environmentId);
                return (
                  <div
                    key={env.environmentId}
                    className="flex items-center justify-between gap-3 rounded-lg border border-border/50 bg-background/70 px-3 py-2"
                  >
                    <span className="truncate text-xs font-medium text-foreground">
                      {env.label}
                    </span>
                    <Switch
                      checked={envRules?.markersEnabled === true}
                      disabled={isSavingRules || !canWrite}
                      onCheckedChange={(checked) =>
                        void handleToggleMarkers(env.environmentId, Boolean(checked))
                      }
                      aria-label={gt("Detect .bottega-sync marker files on {environment}", {
                        environment: env.label,
                      })}
                    />
                  </div>
                );
              })}
            </div>
          </SettingsRow>
        ) : null}

        {combinedRules.size > 0 ? (
          <SettingsRow
            title={gt("Global sync root rules")}
            description={gt(
              "Subfolders under matching roots across environments derive the same sync identity automatically.",
            )}
          >
            <div className="space-y-2 pb-3 pt-2">
              {Array.from(combinedRules.values()).map((rule) => (
                <div
                  key={rule.ruleId}
                  className="rounded-lg border border-border/50 bg-background/70 p-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs font-medium text-foreground">
                      <HardDriveIcon className="size-3.5 text-muted-foreground" />
                      <span>{rule.label}</span>
                    </div>
                    <Button
                      size="xs"
                      variant="ghost-muted"
                      disabled={isSavingRules}
                      onClick={() => void handleRemoveRootRule(rule.ruleId, rule.label)}
                    >
                      <Trash2Icon />
                      <T>Remove</T>
                    </Button>
                  </div>
                  <div className="mt-2 grid gap-1.5 sm:grid-cols-2">
                    {rule.entries.map((entry) => (
                      <div
                        key={`${rule.ruleId}:${entry.environmentId}`}
                        className="rounded-md border border-border/40 bg-muted/20 px-2.5 py-1.5"
                      >
                        <div className="text-2xs font-medium text-foreground">
                          {entry.environmentLabel}
                        </div>
                        <div className="truncate font-mono text-2xs text-muted-foreground">
                          {entry.rootPath}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </SettingsRow>
        ) : null}
      </SettingsSection>

      <Dialog open={rootDialogOpen} onOpenChange={setRootDialogOpen}>
        <DialogPopup className="max-w-md">
          <DialogHeader>
            <DialogTitle>
              <T>Add global sync root rule</T>
            </DialogTitle>
            <DialogDescription>
              <T>
                Enter each machine's root path for the same synced drive or NAS share. Subfolders
                registered as projects will inherit the same sync identity automatically.
              </T>
            </DialogDescription>
          </DialogHeader>
          <DialogPanel>
            <div className="space-y-3">
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-foreground" htmlFor="sync-root-label">
                  <T>Rule name</T>
                </label>
                <Input
                  id="sync-root-label"
                  size="sm"
                  value={newRuleLabel}
                  onChange={(event) => setNewRuleLabel(event.target.value)}
                />
              </div>
              {ruleCapableEnvs
                .filter((env) => writableSettingsEnvs.has(env.environmentId))
                .map((env) => (
                  <div key={env.environmentId} className="space-y-1.5">
                    <label
                      className="text-xs font-medium text-foreground"
                      htmlFor={`sync-root-path-${env.environmentId}`}
                    >
                      <T>
                        Path on <Var>{env.label}</Var>
                      </T>
                    </label>
                    <Input
                      id={`sync-root-path-${env.environmentId}`}
                      size="sm"
                      placeholder="/Users/you/SynologyDrive"
                      value={newRulePathsByEnv[env.environmentId] ?? ""}
                      onChange={(event) =>
                        setNewRulePathsByEnv((prev) => ({
                          ...prev,
                          [env.environmentId]: event.target.value,
                        }))
                      }
                    />
                  </div>
                ))}
            </div>
          </DialogPanel>
          <DialogFooter>
            <DialogClose render={<Button size="sm" variant="ghost" />}>
              <T>Cancel</T>
            </DialogClose>
            <DialogAction
              size="sm"
              disabled={isSavingRules || newRuleLabel.trim().length === 0}
              onClick={() => void handleSaveNewRootRule()}
            >
              <T>Save rule</T>
            </DialogAction>
          </DialogFooter>
        </DialogPopup>
      </Dialog>
    </>
  );
}
