import { HStack, Image, ProgressView, Spacer, Text, VStack } from "@expo/ui/swift-ui";
import {
  accessibilityElement,
  accessibilityLabel,
  activityBackgroundTint,
  font,
  foregroundStyle,
  frame,
  lineLimit,
  minimumScaleFactor,
  padding,
  progressViewStyle,
  resizable,
  tint,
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
      <Image assetName="BottegaMark" modifiers={[resizable()]} />
    </HStack>
  );
  const quotaBar = (
    quota: WorkspaceActivityProps["quotas"][number],
    remaining: number,
    height = 4,
  ) => {
    const expired = stale || Date.now() >= quota.expiresAt;
    const color = expired
      ? "#8e8e93"
      : remaining <= 10
        ? environment.colorScheme === "light"
          ? "#dc2626"
          : "#f87171"
        : remaining <= 25
          ? environment.colorScheme === "light"
            ? "#d97706"
            : "#fbbf24"
          : (quota.colors?.[environment.colorScheme] ??
            (environment.colorScheme === "light" ? "#0284c7" : "#38bdf8"));
    return (
      <ProgressView
        value={remaining / 100}
        modifiers={[
          progressViewStyle("linear"),
          frame({ height }),
          ...(monochrome ? [] : [tint(color)]),
        ]}
      />
    );
  };
  const quotaRows = (max: number) => (
    <VStack alignment="leading" spacing={4}>
      {quotas.length === 0 ? (
        <Text modifiers={[font({ size: 11 }), foregroundStyle(secondary), lineLimit(1)]}>
          {props.text.noUsage}
        </Text>
      ) : (
        quotas.slice(0, max).map((quota) => (
          <HStack
            key={quota.name}
            spacing={8}
            alignment="center"
            modifiers={[widgetURL(props.usageUrl)]}
          >
            <Text
              modifiers={[
                font({ size: 12, weight: "semibold" }),
                foregroundStyle(primary),
                lineLimit(1),
                frame({ width: 76, alignment: "leading" }),
              ]}
            >
              {quota.name}
            </Text>
            {quota.windows.map((window) => (
              <VStack
                key={window.label}
                alignment="leading"
                spacing={2}
                modifiers={[
                  frame({ maxWidth: Infinity, alignment: "leading" }),
                  accessibilityElement("ignore"),
                  accessibilityLabel(`${quota.name}, ${window.label}, ${window.remaining}%`),
                ]}
              >
                <HStack spacing={3}>
                  <Text modifiers={[font({ size: 10 }), foregroundStyle(secondary), lineLimit(1)]}>
                    {window.label}
                  </Text>
                  <Spacer minLength={2} />
                  <Text
                    modifiers={[
                      font({ size: 11, weight: "semibold" }),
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
                {quotaBar(quota, window.remaining)}
              </VStack>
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
    banner: body(3, 2),
    bannerSmall: body(1, 1),
    compactLeading: (
      <HStack spacing={3} modifiers={[widgetURL(props.usageUrl)]}>
        {logo(10)}
        {tightest === undefined || !quotas[0] ? null : (
          <VStack alignment="leading" spacing={1} modifiers={[frame({ width: 24 })]}>
            <Text
              modifiers={[
                font({ size: 11, weight: "semibold" }),
                foregroundStyle(stale ? secondary : primary),
                minimumScaleFactor(0.7),
                lineLimit(1),
              ]}
            >{`${tightest}%`}</Text>
            {quotaBar(quotas[0], tightest, 3)}
          </VStack>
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
