import { HStack, Image, ProgressView, Spacer, Text, VStack } from "@expo/ui/swift-ui";
import {
  accessibilityElement,
  accessibilityLabel,
  containerBackground,
  font,
  foregroundStyle,
  frame,
  lineLimit,
  minimumScaleFactor,
  progressViewStyle,
  widgetURL,
} from "@expo/ui/swift-ui/modifiers";
import { createWidget, type WidgetEnvironment } from "expo-widgets";
import type { WorkspaceStatusWidgetProps } from "./workspaceStatusWidgetTimeline";

function WorkspaceStatusWidget(
  publishedProps: Partial<WorkspaceStatusWidgetProps> | undefined,
  environment: WidgetEnvironment,
) {
  "widget";
  const props = publishedProps ?? {};
  const now = Math.max(environment.date?.getTime() ?? 0, Date.now());
  const loaded = props.observedAt !== undefined;
  const stale = loaded && now >= (props.observedAt ?? 0) + 10 * 60_000;
  const current = loaded && props.connected && !stale;
  const primary = { type: "hierarchical", style: "primary" } as const;
  const secondary = { type: "hierarchical", style: "secondary" } as const;
  const quotas = props.quotas ?? [];
  const compact = quotas.length > 2;
  const hidden = props.hiddenQuotaCount ?? 0;
  const working = props.workingCount ?? 0;
  const attention = props.attentionCount ?? 0;
  const stateLabel = !loaded
    ? "Open Bottega"
    : !props.connected
      ? (props.text?.disconnected ?? "Disconnected")
      : (props.text?.stale ?? "Out of date");
  return (
    <VStack
      alignment="leading"
      spacing={compact ? 1 : 3}
      modifiers={[
        containerBackground("clear", "widget"),
        ...(props.url ? [widgetURL(props.url)] : []),
      ]}
    >
      <HStack spacing={4}>
        <Text modifiers={[font({ size: 12, weight: "bold" }), foregroundStyle(primary)]}>
          Bottega
        </Text>
        {hidden > 0 ? (
          <Text
            modifiers={[font({ size: 10, weight: "medium" }), foregroundStyle(secondary)]}
          >{`+${hidden}`}</Text>
        ) : null}
        <Spacer minLength={2} />
        {current ? (
          <HStack
            spacing={9}
            modifiers={[
              accessibilityElement("ignore"),
              accessibilityLabel(
                `${props.text?.working ?? "Working"}: ${working}, ${props.text?.attention ?? "Needs attention"}: ${attention}`,
              ),
            ]}
          >
            <HStack spacing={3}>
              <Image
                systemName="play.circle"
                modifiers={[font({ size: 12 }), foregroundStyle(working ? primary : secondary)]}
              />
              <Text
                modifiers={[
                  font({ size: 12, weight: "semibold" }),
                  foregroundStyle(working ? primary : secondary),
                ]}
              >{`${working}`}</Text>
            </HStack>
            <HStack spacing={3}>
              <Image
                systemName={
                  attention > 0 ? "exclamationmark.circle.fill" : "exclamationmark.circle"
                }
                modifiers={[font({ size: 12 }), foregroundStyle(attention ? primary : secondary)]}
              />
              <Text
                modifiers={[
                  font({ size: 12, weight: "bold" }),
                  foregroundStyle(attention ? primary : secondary),
                ]}
              >{`${attention}`}</Text>
            </HStack>
          </HStack>
        ) : (
          <HStack spacing={3}>
            <Image
              systemName="clock"
              modifiers={[font({ size: 10 }), foregroundStyle(secondary)]}
            />
            <Text
              modifiers={[
                font({ size: 10, weight: "medium" }),
                lineLimit(1),
                minimumScaleFactor(0.75),
                foregroundStyle(secondary),
              ]}
            >
              {stateLabel}
            </Text>
          </HStack>
        )}
      </HStack>
      {quotas.length > 0 ? (
        quotas.map((quota) => {
          const expired = now >= quota.expiresAt || !props.connected;
          const detail = `${quota.name} · ${quota.label}`;
          const title = (
            <Text
              modifiers={[
                font({ size: compact ? 9.5 : 10, weight: "medium" }),
                lineLimit(1),
                minimumScaleFactor(0.8),
                foregroundStyle(expired ? secondary : primary),
                ...(compact ? [frame({ width: 68, alignment: "leading" })] : []),
              ]}
            >
              {compact ? quota.name : detail}
            </Text>
          );
          const reading = (
            <HStack
              spacing={2}
              modifiers={compact ? [frame({ width: 38, alignment: "trailing" })] : []}
            >
              {expired ? (
                <Image
                  systemName="clock"
                  modifiers={[font({ size: 9 }), foregroundStyle(secondary)]}
                />
              ) : quota.remaining <= 10 ? (
                <Image
                  systemName="exclamationmark.triangle.fill"
                  modifiers={[font({ size: 9 }), foregroundStyle(primary)]}
                />
              ) : null}
              <Text
                modifiers={[
                  font({ size: compact ? 9.5 : 10, weight: "semibold" }),
                  lineLimit(1),
                  foregroundStyle(expired ? secondary : primary),
                  ...(compact ? [frame({ width: 27, alignment: "trailing" })] : []),
                ]}
              >{`${quota.remaining}%`}</Text>
            </HStack>
          );
          const bar = (
            <ProgressView
              value={quota.remaining / 100}
              modifiers={[
                progressViewStyle("linear"),
                frame({ height: 3 }),
                foregroundStyle(expired ? secondary : primary),
              ]}
            />
          );
          const accessible = [
            accessibilityElement("ignore"),
            accessibilityLabel(
              `${detail}, ${quota.remaining}%${expired ? `, ${props.text?.stale ?? "Out of date"}` : ""}`,
            ),
          ];
          return compact ? (
            <HStack key={quota.name} spacing={3} modifiers={accessible}>
              {title}
              {bar}
              {reading}
            </HStack>
          ) : (
            <VStack key={quota.name} alignment="leading" spacing={1} modifiers={accessible}>
              <HStack spacing={3}>
                {title}
                <Spacer minLength={2} />
                {reading}
              </HStack>
              {bar}
            </VStack>
          );
        })
      ) : props.text ? (
        <Text modifiers={[font({ size: 11 }), foregroundStyle(secondary), lineLimit(2)]}>
          {props.text.noUsage}
        </Text>
      ) : null}
    </VStack>
  );
}

export default createWidget<WorkspaceStatusWidgetProps>("WorkspaceStatus", WorkspaceStatusWidget);
