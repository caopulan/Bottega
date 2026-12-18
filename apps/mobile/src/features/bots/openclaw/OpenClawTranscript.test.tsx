import type { BotTimelineMessage } from "@renaissancemind/client-runtime/openClawTranscript";
import { EnvironmentId } from "@renaissancemind/contracts";
import type { ReactNode } from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vite-plus/test";

const harness = vi.hoisted(() => ({
  selectableMarkdownCalls: [] as Array<{
    readonly markdown: string;
    readonly onCiteText?: ((text: string) => void) | undefined;
  }>,
  menuMounted: false,
}));

type Children = { children?: ReactNode };

vi.mock("react-native", () => ({
  Platform: { OS: "ios" },
  Pressable: ({
    children,
    accessibilityLabel,
    onPress,
  }: Children & { accessibilityLabel?: string; onPress?: () => void }) => (
    <button type="button" aria-label={accessibilityLabel} onClick={onPress}>
      {children}
    </button>
  ),
  ScrollView: ({ children }: Children) => <div>{children}</div>,
  View: ({ children }: Children) => <div>{children}</div>,
}));

vi.mock("@effect/atom-react", () => ({
  useAtomValue: () => ({}),
}));

vi.mock("expo-haptics", () => ({
  selectionAsync: async () => undefined,
}));

vi.mock("gt-react-native", () => ({
  useGT: () => (text: string) => text,
  useMessages: () => (text: unknown) => String(text),
}));

vi.mock("../../../components/ui/AppSymbol", () => ({ SymbolView: () => null }));
vi.mock("../../../components/ui/AppText", () => ({
  AppText: ({ children, selectable }: Children & { selectable?: boolean }) => (
    <span data-app-text="true" data-selectable={selectable ? "true" : "false"}>
      {children}
    </span>
  ),
}));
vi.mock("../../../components/ui/Button", () => ({
  Button: ({ label, onPress }: { label: string; onPress?: () => void }) => (
    <button type="button" onClick={onPress}>
      {label}
    </button>
  ),
}));
vi.mock("../../../components/ui/Menu", () => ({
  Menu: ({ children }: Children) => {
    harness.menuMounted = true;
    return <div data-menu="true">{children}</div>;
  },
}));
vi.mock("../../../lib/copyTextWithHaptic", () => ({
  copyTextWithHaptic: () => undefined,
}));
vi.mock("../../../lib/openExternalUrl", () => ({
  tryOpenWebLink: () => undefined,
}));
vi.mock("../../../native/SelectableMarkdownText", () => ({
  SelectableMarkdownText: (props: {
    markdown: string;
    onCiteText?: ((text: string) => void) | undefined;
  }) => {
    harness.selectableMarkdownCalls.push({
      markdown: props.markdown,
      onCiteText: props.onCiteText,
    });
    return <div data-selectable-markdown="true">{props.markdown}</div>;
  },
}));
vi.mock("../../../state/atom-registry", () => ({ appAtomRegistry: { get: () => undefined } }));
vi.mock("../../../state/entities", () => ({ resolveThreadLink: () => null }));
vi.mock("../../../state/preferences", () => ({ mobilePreferencesAtom: {} }));
vi.mock("../../../state/server", () => ({ serverEnvironment: { openClawPanelRequest: {} } }));
vi.mock("../../../state/use-atom-command", () => ({
  useAtomCommand: () => async () => ({ _tag: "Failure" }),
}));
vi.mock("../../threads/CollapsibleUserMessageBody", () => ({
  CollapsibleUserMessageBody: ({ children }: Children) => <div>{children}</div>,
}));
vi.mock("../../threads/CopyTextButton", () => ({
  CopyTextButton: (props: { accessibilityLabel: string; text: string }) => (
    <button type="button" aria-label={props.accessibilityLabel} data-copy-text={props.text} />
  ),
}));
vi.mock("../../threads/thread-context-divider", () => ({ ThreadContextDivider: () => null }));
vi.mock("../../threads/thread-work-log", () => ({ ThreadDisclosureChevron: () => null }));
vi.mock("../../threads/use-visible-second-clock", () => ({ useVisibleSecondClock: () => 0 }));
vi.mock("../../threads/useChatMarkdownStyles", () => ({
  useChatMarkdownStyles: () => ({
    userBubble: "#eee",
    subtleIcon: "#666",
    user: { nativeTextStyle: {} },
    assistant: { nativeTextStyle: {} },
  }),
}));
vi.mock("../../threads/UserMessageBubble", () => ({
  UserMessageBubble: ({ children }: Children) => <div>{children}</div>,
}));
vi.mock("../../threads/useMessageTimeFormatter", () => ({
  useMessageTimeFormatter: () => () => "12:00",
}));
vi.mock("../../threads/useOpenThreadLink", () => ({
  useOpenThreadLink: () => () => undefined,
}));
vi.mock("../../threads/work-log-layout", () => ({
  WorkLogBlock: ({ children }: Children) => <div>{children}</div>,
  WorkLogIconSlot: ({ children }: Children) => <div>{children}</div>,
  WorkLogLabel: ({ children }: Children) => <span>{children}</span>,
  WorkLogPressable: ({ children }: Children) => <div>{children}</div>,
  WorkLogRows: ({ children }: Children) => <div>{children}</div>,
}));
vi.mock("./BotSourceHeader", () => ({ BotSourceHeader: () => null }));
vi.mock("../BotHostIcon", () => ({ BotHostIcon: () => null }));
vi.mock("./controls", () => ({ useOpenClawNavigation: () => () => undefined }));
vi.mock("./OpenClawAgentAvatar", () => ({ OpenClawAgentAvatar: () => null }));
vi.mock("./OpenClawAttachment", () => ({
  OpenClawMediaGroup: () => null,
  OpenClawSessionFileModal: () => null,
}));

import { OpenClawTranscript } from "./OpenClawTranscript";

describe("OpenClawTranscript text selection", () => {
  it("renders user and assistant messages selectable without long-press Menu wrappers and keeps chrome non-selectable", () => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    harness.selectableMarkdownCalls = [];
    harness.menuMounted = false;

    const quoted: Array<{ text: string; messageId?: string | undefined }> = [];
    const messages: BotTimelineMessage[] = [
      {
        id: "user-1",
        sourceMessageId: "src-user-1",
        role: "user",
        text: "Can you inspect foo/bar.ts?",
        at: 1_700_000_000_000,
      },
      {
        id: "bot-1",
        sourceMessageId: "src-bot-1",
        role: "assistant",
        text: "Look at the parser logic in foo/bar.ts.",
        at: 1_700_000_005_000,
      },
    ];

    const container = document.createElement("div");
    const root = createRoot(container);
    act(() => {
      root.render(
        <OpenClawTranscript
          environmentId={EnvironmentId.make("env-1")}
          messages={messages}
          botLabel="Mina"
          onReply={() => undefined}
          onQuoteMessage={(text, message) => quoted.push({ text, messageId: message?.id })}
        />,
      );
    });

    try {
      expect(harness.menuMounted).toBe(false);
      expect(harness.selectableMarkdownCalls.map((call) => call.markdown)).toEqual([
        "Can you inspect foo/bar.ts?",
        "Look at the parser logic in foo/bar.ts.",
      ]);

      // Selecting partial text in an assistant message quotes just the selected range.
      const botMarkdown = harness.selectableMarkdownCalls[1];
      expect(botMarkdown?.onCiteText).toBeTypeOf("function");
      botMarkdown?.onCiteText?.("parser logic");
      expect(quoted).toEqual([{ text: "parser logic", messageId: "bot-1" }]);

      // Tapping the explicit Quote button quotes the full message.
      const quoteButton = container.querySelector('button[aria-label="Quote"]');
      expect(quoteButton).not.toBeNull();
      act(() => {
        quoteButton?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      });
      expect(quoted[1]).toEqual({
        text: "Look at the parser logic in foo/bar.ts.",
        messageId: "bot-1",
      });

      // UI chrome labels (author name, timestamps) stay non-selectable.
      const chromeTexts = [...container.querySelectorAll('[data-app-text="true"]')];
      expect(chromeTexts.length).toBeGreaterThan(0);
      expect(chromeTexts.every((el) => el.getAttribute("data-selectable") === "false")).toBe(true);
    } finally {
      act(() => root.unmount());
    }
  });
});
