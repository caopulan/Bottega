import { HStack, Image, Spacer, Text, VStack } from "@expo/ui/swift-ui";
import {
  activityBackgroundTint,
  font,
  foregroundStyle,
  frame,
  lineLimit,
  minimumScaleFactor,
  padding,
  resizable,
  widgetURL,
} from "@expo/ui/swift-ui/modifiers";
import {
  createLiveActivity,
  type LiveActivityComponent,
  type LiveActivityLayout,
} from "expo-widgets";
import type { WorkspaceActivityProps } from "./workspaceActivitySnapshot";

type Environment = Parameters<LiveActivityComponent<WorkspaceActivityProps>>[1];

function WorkspaceActivity(
  props: WorkspaceActivityProps,
  environment: Environment,
): LiveActivityLayout {
  "widget";
  const stale = environment.isStale === true || !props.connected;
  const monochrome =
    environment.widgetRenderingMode === "accented" ||
    environment.widgetRenderingMode === "vibrant" ||
    environment.isLuminanceReduced;
  const primary = { type: "hierarchical", style: "primary" } as const;
  const secondary = { type: "hierarchical", style: "secondary" } as const;
  const accent = monochrome ? primary : environment.colorScheme === "light" ? "#b45309" : "#fbbf24";
  const danger = monochrome ? primary : environment.colorScheme === "light" ? "#b91c1c" : "#fca5a5";
  const quotas = props.quotas ?? [];
  const attention = props.attention ?? [];
  const usageStale = quotas.some((quota) => Date.now() >= quota.expiresAt);
  const count = props.attentionCount ?? 0;
  const tightest = quotas[0]?.windows[0]?.remaining;
  const link = attention[0]?.url ?? props.usageUrl;
  const logo = (size: number) => (
    <HStack modifiers={[frame({ width: size * 1.5, height: size }), foregroundStyle(primary)]}>
      <Image assetName="T3Mark" modifiers={[resizable()]} />
    </HStack>
  );
  const quotaRows = (max: number) => (
    <VStack alignment="leading" spacing={3}>
      {quotas.length === 0 ? (
        <Text modifiers={[font({ size: 11 }), foregroundStyle(secondary), lineLimit(1)]}>
          {props.text.noUsage}
        </Text>
      ) : (
        quotas.slice(0, max).map((quota) => (
          <HStack key={quota.name} spacing={6} modifiers={[widgetURL(props.usageUrl)]}>
            <Text
              modifiers={[
                font({ size: 13, weight: "semibold" }),
                foregroundStyle(primary),
                lineLimit(1),
              ]}
            >
              {quota.name}
            </Text>
            <Spacer minLength={4} />
            {quota.windows.map((window) => (
              <HStack key={window.label} spacing={3}>
                <Text modifiers={[font({ size: 10 }), foregroundStyle(secondary), lineLimit(1)]}>
                  {window.label}
                </Text>
                <Text
                  modifiers={[
                    font({ size: 13, weight: "semibold" }),
                    foregroundStyle(
                      stale || Date.now() >= quota.expiresAt
                        ? secondary
                        : window.remaining <= 10
                          ? danger
                          : primary,
                    ),
                    lineLimit(1),
                  ]}
                >{`${window.remaining}%`}</Text>
              </HStack>
            ))}
          </HStack>
        ))
      )}
    </VStack>
  );
  const attentionRows = (max: number) => (
    <VStack alignment="leading" spacing={4}>
      <HStack>
        <Text
          modifiers={[
            font({ size: 11, weight: "semibold" }),
            foregroundStyle(count > 0 ? accent : secondary),
          ]}
        >
          {count > 0 ? `${props.text.needsAttention} · ${count}` : props.text.noAttention}
        </Text>
        <Spacer />
      </HStack>
      {attention.slice(0, max).map((item) => (
        <HStack key={item.url} spacing={6} modifiers={[widgetURL(item.url)]}>
          <Text
            modifiers={[
              font({ size: 12, weight: "medium" }),
              foregroundStyle(primary),
              lineLimit(1),
            ]}
          >
            {item.project ? `${item.project} · ${item.title}` : item.title}
          </Text>
          <Spacer minLength={4} />
          <Text
            modifiers={[
              font({ size: 11 }),
              foregroundStyle(item.failed ? danger : accent),
              lineLimit(1),
            ]}
          >
            {item.status}
          </Text>
        </HStack>
      ))}
    </VStack>
  );
  const body = (quotaCount: number, attentionCount: number) => (
    <VStack
      alignment="leading"
      spacing={6}
      modifiers={[
        padding({ all: 12 }),
        activityBackgroundTint(environment.isLiquidGlassAvailable ? "clear" : null),
        widgetURL(link),
      ]}
    >
      <HStack spacing={6}>
        {logo(14)}
        <Text modifiers={[font({ size: 13, weight: "semibold" }), foregroundStyle(primary)]}>
          {props.text.usage}
        </Text>
        <Spacer />
        {stale || usageStale ? (
          <Text modifiers={[font({ size: 10 }), foregroundStyle(secondary), lineLimit(1)]}>
            {props.connected ? props.text.stale : props.text.disconnected}
          </Text>
        ) : props.checkedAt > 0 ? (
          <Text modifiers={[font({ size: 10 }), foregroundStyle(secondary), lineLimit(1)]}>
            {new Date(props.checkedAt).toLocaleTimeString(undefined, {
              hour: "2-digit",
              minute: "2-digit",
            })}
          </Text>
        ) : null}
      </HStack>
      {quotaRows(quotaCount)}
      {attentionRows(attentionCount)}
    </VStack>
  );
  return {
    banner: body(3, 3),
    bannerSmall: body(1, 1),
    compactLeading: (
      <HStack spacing={3} modifiers={[widgetURL(props.usageUrl)]}>
        {logo(11)}
        {tightest === undefined ? null : (
          <Text
            modifiers={[
              font({ size: 12, weight: "semibold" }),
              foregroundStyle(stale ? secondary : primary),
              minimumScaleFactor(0.7),
            ]}
          >{`${tightest}%`}</Text>
        )}
      </HStack>
    ),
    compactTrailing: (
      <Text
        modifiers={[
          font({ size: 13, weight: "semibold" }),
          foregroundStyle(count > 0 && !stale ? accent : secondary),
          widgetURL(props.attentionUrl),
        ]}
      >
        {count > 0 ? `! ${count}` : "0"}
      </Text>
    ),
    minimal: (
      <Text
        modifiers={[
          font({ size: 13, weight: "semibold" }),
          foregroundStyle(count > 0 && !stale ? accent : primary),
          widgetURL(link),
        ]}
      >
        {count > 0 ? `${count}` : tightest === undefined ? "0" : `${tightest}%`}
      </Text>
    ),
    expandedLeading: logo(14),
    expandedTrailing: (
      <Text
        modifiers={[
          font({ size: 14, weight: "semibold" }),
          foregroundStyle(count > 0 ? accent : secondary),
          widgetURL(props.attentionUrl),
        ]}
      >{`${count}`}</Text>
    ),
    expandedCenter: null,
    expandedBottom: (
      <VStack
        alignment="leading"
        spacing={6}
        modifiers={[padding({ horizontal: 8, vertical: 4 }), widgetURL(link)]}
      >
        {quotaRows(2)}
        {attentionRows(2)}
        {stale || usageStale ? (
          <Text modifiers={[font({ size: 10 }), foregroundStyle(secondary), lineLimit(1)]}>
            {props.text.stale}
          </Text>
        ) : null}
      </VStack>
    ),
  };
}
export default createLiveActivity<WorkspaceActivityProps>("WorkspaceActivity", WorkspaceActivity);
