import {
  DEFAULT_CLIENT_SETTINGS,
  type SidebarStatusRingMode,
} from "@renaissancemind/contracts/settings";
import {
  isDefaultSidebarStatusGroupVisibility,
  resolveSidebarStatusGroupVisibility,
  setSidebarStatusGroupVisibility,
  SIDEBAR_STATUS_GROUP_ORDER,
  type SidebarStatusGroupKind,
} from "@renaissancemind/client-runtime/state/sidebar-status-summary";
import { msg, T, useGT, useMessages, Var } from "gt-react";
import { ArrowDownIcon, ArrowUpIcon, ChartNoAxesColumnIcon, ChevronDownIcon } from "lucide-react";

import {
  getClientSettings,
  updateClientSettings,
  useClientSettings,
} from "../../hooks/useSettings";
import { IssueGlyph } from "../issue/issuePresentation";
import { PullRequestGlyph } from "../pullRequest/pullRequestIcons";
import {
  isDefaultSidebarFooterSettings,
  moveSidebarFooterItem,
  RESET_SIDEBAR_FOOTER_SETTINGS,
  resolveSidebarFooterOrder,
  resolveSidebarFooterVisibility,
  setSidebarFooterItem,
  SIDEBAR_FOOTER_ITEMS,
  type SidebarFooterItemId,
} from "../sidebar/sidebarFooterPreferences";
import { Button } from "../ui/button";
import {
  Menu,
  MenuCheckboxItem,
  MenuGroup,
  MenuGroupLabel,
  MenuItem,
  MenuPopup,
  MenuSeparator,
  MenuTrigger,
} from "../ui/menu";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { Switch } from "../ui/switch";
import { SettingResetButton, SettingsRow, SettingsSection } from "./settingsLayout";
import { useSearchableSetting } from "./settingsSearch";

const STATUS_RING_MODE_LABELS: Record<Exclude<SidebarStatusRingMode, "expanded">, string> = {
  auto: msg("Separate rings", { $context: "sidebar status ring display mode" }),
  compact: msg("Single summary ring", { $context: "sidebar status ring display mode" }),
  hidden: msg("Hidden", { $context: "sidebar status ring display mode" }),
};

const STATUS_RING_GROUP_LABELS: Record<SidebarStatusGroupKind, string> = {
  working: msg("Working", { $context: "sidebar footer status group heading" }),
  waiting: msg("Waiting", { $context: "thread status" }),
  attention: msg("Needs attention", { $context: "sidebar footer status group heading" }),
  failed: msg("Failed", { $context: "sidebar footer status group heading" }),
  done: msg("Completed", { $context: "sidebar footer status group heading" }),
};

function SidebarFooterItemIcon({ itemId }: { readonly itemId: SidebarFooterItemId }) {
  switch (itemId) {
    case "pullRequests":
      return (
        <PullRequestGlyph.pullRequest
          aria-hidden
          className="size-3.5 shrink-0 text-muted-foreground"
        />
      );
    case "issues":
      return <IssueGlyph.issue aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />;
    case "usage":
      return (
        <ChartNoAxesColumnIcon aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
      );
  }
}

export function SidebarBarSettingsSection() {
  const gt = useGT();
  const m = useMessages();
  const searchableSetting = useSearchableSetting();
  const sidebarFooterItems = useClientSettings((settings) => settings.sidebarFooterItems);
  const sidebarFooterOrder = useClientSettings((settings) => settings.sidebarFooterOrder);
  const statusRingMode = useClientSettings((settings) => settings.sidebarStatusRingMode);
  const statusRingGroups = useClientSettings((settings) => settings.sidebarStatusRingGroups);
  const statusRingFlow = useClientSettings((settings) => settings.sidebarStatusRingFlow);
  const statusRingShowEmpty = useClientSettings((settings) => settings.sidebarStatusRingShowEmpty);

  const footerVisibility = resolveSidebarFooterVisibility({ sidebarFooterItems });
  const orderedFooterItems = resolveSidebarFooterOrder(sidebarFooterOrder);
  const footerIsDefault = isDefaultSidebarFooterSettings({
    sidebarFooterItems,
    sidebarFooterOrder,
  });

  const normalizedRingMode: Exclude<SidebarStatusRingMode, "expanded"> =
    statusRingMode === "expanded" ? "auto" : statusRingMode;
  const ringsHidden = normalizedRingMode === "hidden";
  const groupVisibility = resolveSidebarStatusGroupVisibility(statusRingGroups);
  const enabledGroupCount = SIDEBAR_STATUS_GROUP_ORDER.filter(
    (kind) => groupVisibility[kind],
  ).length;

  return (
    <SettingsSection id="appearance-sidebar-bar" title={gt("Sidebar bar")}>
      <SettingsRow
        {...searchableSetting("sidebar-footer-items")}
        devicePreference
        description={gt(
          "Choose which buttons appear in the bottom-left sidebar bar and their order. Settings always stays visible.",
        )}
        resetAction={
          footerIsDefault ? null : (
            <SettingResetButton
              ariaLabel={gt("Reset sidebar buttons to default")}
              onClick={() => updateClientSettings(RESET_SIDEBAR_FOOTER_SETTINGS)}
            />
          )
        }
      >
        <ul className="divide-y divide-border/60 rounded-lg border border-border/70 bg-muted/20">
          {orderedFooterItems.map((itemId, index) => {
            const item = SIDEBAR_FOOTER_ITEMS.find((candidate) => candidate.id === itemId);
            if (!item) return null;
            const label = m(item.label);
            const visible = footerVisibility[itemId];
            return (
              <li
                key={itemId}
                data-testid={`sidebar-footer-setting-${itemId}`}
                className="flex items-center justify-between gap-3 px-3 py-2"
              >
                <span className="flex min-w-0 items-center gap-2 text-sm text-foreground">
                  <SidebarFooterItemIcon itemId={itemId} />
                  <span className="truncate">{label}</span>
                </span>
                <span className="flex shrink-0 items-center gap-1.5">
                  <Button
                    type="button"
                    size="icon-xs"
                    variant="ghost-muted"
                    disabled={index === 0}
                    aria-label={gt("Move {name} up", { name: label })}
                    onClick={() =>
                      updateClientSettings({
                        sidebarFooterOrder: moveSidebarFooterItem(
                          getClientSettings().sidebarFooterOrder,
                          itemId,
                          index - 1,
                        ),
                      })
                    }
                  >
                    <ArrowUpIcon />
                  </Button>
                  <Button
                    type="button"
                    size="icon-xs"
                    variant="ghost-muted"
                    disabled={index === orderedFooterItems.length - 1}
                    aria-label={gt("Move {name} down", { name: label })}
                    onClick={() =>
                      updateClientSettings({
                        sidebarFooterOrder: moveSidebarFooterItem(
                          getClientSettings().sidebarFooterOrder,
                          itemId,
                          index + 1,
                        ),
                      })
                    }
                  >
                    <ArrowDownIcon />
                  </Button>
                  <Switch
                    checked={visible}
                    aria-label={gt("Show {name} button", { name: label })}
                    onCheckedChange={(checked) =>
                      updateClientSettings({
                        sidebarFooterItems: setSidebarFooterItem(
                          getClientSettings(),
                          itemId,
                          Boolean(checked),
                        ),
                      })
                    }
                  />
                </span>
              </li>
            );
          })}
        </ul>
      </SettingsRow>

      <SettingsRow
        {...searchableSetting("sidebar-status-ring-mode")}
        devicePreference
        description={gt("Choose how session status rings appear in the sidebar bar.")}
        resetAction={
          normalizedRingMode !== DEFAULT_CLIENT_SETTINGS.sidebarStatusRingMode ? (
            <SettingResetButton
              ariaLabel={gt("Reset status ring display to default")}
              onClick={() =>
                updateClientSettings({
                  sidebarStatusRingMode: DEFAULT_CLIENT_SETTINGS.sidebarStatusRingMode,
                })
              }
            />
          ) : null
        }
        control={
          <div className="w-full sm:w-44">
            <Select
              value={normalizedRingMode}
              onValueChange={(value) => {
                if (value === "auto" || value === "compact" || value === "hidden") {
                  updateClientSettings({ sidebarStatusRingMode: value });
                }
              }}
            >
              <SelectTrigger size="sm" className="w-full min-w-0" aria-label={gt("Status rings")}>
                <SelectValue>{m(STATUS_RING_MODE_LABELS[normalizedRingMode])}</SelectValue>
              </SelectTrigger>
              <SelectPopup align="end" alignItemWithTrigger={false}>
                <SelectItem value="auto">{gt("Separate rings (default)")}</SelectItem>
                <SelectItem value="compact">{m(STATUS_RING_MODE_LABELS.compact)}</SelectItem>
                <SelectItem value="hidden">{m(STATUS_RING_MODE_LABELS.hidden)}</SelectItem>
              </SelectPopup>
            </Select>
          </div>
        }
      />

      <SettingsRow
        {...searchableSetting("sidebar-status-ring-groups")}
        devicePreference
        description={gt("Choose which session statuses count toward the status rings.")}
        resetAction={
          isDefaultSidebarStatusGroupVisibility(groupVisibility) ? null : (
            <SettingResetButton
              ariaLabel={gt("Reset status ring categories to default")}
              onClick={() => updateClientSettings({ sidebarStatusRingGroups: {} })}
            />
          )
        }
        control={
          <Menu>
            <MenuTrigger
              render={
                <Button
                  variant="outline"
                  size="sm"
                  disabled={ringsHidden}
                  className="w-full justify-between sm:w-44"
                  aria-label={gt("Status ring categories: {enabled} of {total} on", {
                    enabled: enabledGroupCount,
                    total: SIDEBAR_STATUS_GROUP_ORDER.length,
                  })}
                />
              }
            >
              <T>
                <Var>{enabledGroupCount}</Var> of <Var>{SIDEBAR_STATUS_GROUP_ORDER.length}</Var> on
              </T>
              <ChevronDownIcon aria-hidden />
            </MenuTrigger>
            <MenuPopup align="end">
              <MenuGroup>
                <MenuGroupLabel>
                  <T>Show in status rings</T>
                </MenuGroupLabel>
                {SIDEBAR_STATUS_GROUP_ORDER.map((kind) => (
                  <MenuCheckboxItem
                    key={kind}
                    checked={groupVisibility[kind]}
                    onCheckedChange={(checked) =>
                      updateClientSettings({
                        sidebarStatusRingGroups: setSidebarStatusGroupVisibility(
                          getClientSettings().sidebarStatusRingGroups,
                          kind,
                          checked,
                        ),
                      })
                    }
                  >
                    {m(STATUS_RING_GROUP_LABELS[kind])}
                  </MenuCheckboxItem>
                ))}
              </MenuGroup>
              <MenuSeparator />
              <MenuItem
                disabled={isDefaultSidebarStatusGroupVisibility(groupVisibility)}
                onClick={() => updateClientSettings({ sidebarStatusRingGroups: {} })}
              >
                <T>Reset to default</T>
              </MenuItem>
            </MenuPopup>
          </Menu>
        }
      />

      <SettingsRow
        {...searchableSetting("sidebar-status-ring-flow")}
        devicePreference
        description={gt("Animate status rings that need attention, fail, or complete.")}
        resetAction={
          statusRingFlow !== DEFAULT_CLIENT_SETTINGS.sidebarStatusRingFlow ? (
            <SettingResetButton
              ariaLabel={gt("Reset status ring animation to default")}
              onClick={() =>
                updateClientSettings({
                  sidebarStatusRingFlow: DEFAULT_CLIENT_SETTINGS.sidebarStatusRingFlow,
                })
              }
            />
          ) : null
        }
        control={
          <Switch
            checked={statusRingFlow}
            disabled={ringsHidden}
            aria-label={gt("Animate status rings")}
            onCheckedChange={(checked) =>
              updateClientSettings({ sidebarStatusRingFlow: Boolean(checked) })
            }
          />
        }
      />

      <SettingsRow
        {...searchableSetting("sidebar-status-ring-empty")}
        devicePreference
        description={gt("Show a neutral 0 ring when no sessions match the selected statuses.")}
        resetAction={
          statusRingShowEmpty !== DEFAULT_CLIENT_SETTINGS.sidebarStatusRingShowEmpty ? (
            <SettingResetButton
              ariaLabel={gt("Reset zero status ring to default")}
              onClick={() =>
                updateClientSettings({
                  sidebarStatusRingShowEmpty: DEFAULT_CLIENT_SETTINGS.sidebarStatusRingShowEmpty,
                })
              }
            />
          ) : null
        }
        control={
          <Switch
            checked={statusRingShowEmpty}
            disabled={ringsHidden}
            aria-label={gt("Show zero ring when idle")}
            onCheckedChange={(checked) =>
              updateClientSettings({ sidebarStatusRingShowEmpty: Boolean(checked) })
            }
          />
        }
      />
    </SettingsSection>
  );
}
