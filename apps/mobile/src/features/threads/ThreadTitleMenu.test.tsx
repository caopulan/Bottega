import type { MenuAction } from "@react-native-menu/menu";
import { EnvironmentId, ThreadId } from "@renaissancemind/contracts";
import { act, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vite-plus/test";
import { makeThreadShellFixture } from "../../test-fixtures";
import { ThreadTitleMenu } from "./ThreadTitleMenu";

const state = vi.hoisted(() => ({
  pinThread: vi.fn(),
  unpinThread: vi.fn(),
  settleThread: vi.fn(),
  snoozeThread: vi.fn(),
  unsnoozeThread: vi.fn(),
}));
vi.mock("react-native", () => ({ View: ({ children }: { children: ReactNode }) => children }));
vi.mock("../../components/ui/AppSymbol", () => ({ SymbolView: () => null }));
vi.mock("../../components/ui/Dialog", () => ({ alert: vi.fn() }));
vi.mock("../home/useThreadListActions", () => ({ useThreadListActions: () => state }));
vi.mock("./CustomSnoozeSheet", () => ({ CustomSnoozeSheet: () => <div>Custom time</div> }));
vi.mock("../../components/ui/Menu", () => ({
  Menu: ({
    children,
    actions,
    onPressAction,
  }: {
    children: ReactNode;
    actions: MenuAction[];
    onPressAction: (event: { nativeEvent: { event: string } }) => void;
  }) => (
    <>
      {children}
      {actions
        .flatMap((action) => action.subactions ?? [action])
        .map(({ id, title }) => (
          <button key={id} onClick={() => id && onPressAction({ nativeEvent: { event: id } })}>
            {title}
          </button>
        ))}
    </>
  ),
}));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
  vi.useRealTimers();
});

it("uses the active thread and its server's presets, closing the time picker across servers", () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const now = "2026-06-02T00:00:00.000Z";
  vi.useFakeTimers({ now: Date.parse(now) });
  const element = document.createElement("div");
  const root = createRoot(element);
  const first = makeThreadShellFixture({ id: ThreadId.make("same-id"), title: "Release" });
  const second = { ...first, environmentId: EnvironmentId.make("other"), pinnedAt: now };
  const render = (thread: typeof first) =>
    act(() => {
      root.render(
        <ThreadTitleMenu thread={thread} presets={[{ kind: "after", minutes: 60 }]}>
          {thread.title}
        </ThreadTitleMenu>,
      );
    });
  const click = (name: string) =>
    act(() => {
      const button = Array.from(element.querySelectorAll("button")).find(
        (item) => item.textContent === name,
      );
      expect(button).toBeDefined();
      button!.click();
    });
  try {
    render(first);
    click("Pin");
    expect(state.pinThread).toHaveBeenCalledWith(first);
    click("Custom…");
    expect(element.textContent).toContain("Custom time");
    render(second);
    expect(element.textContent).not.toContain("Custom time");
    click("Unpin");
    expect(state.unpinThread).toHaveBeenCalledWith(second);
    click("Settle");
    expect(state.settleThread).toHaveBeenCalledWith(second);
    act(() => element.querySelectorAll("button")[1]!.click());
    expect(state.snoozeThread).toHaveBeenCalledWith(second, "2026-06-02T01:00:00.000Z");
    const sleeping = { ...second, snoozedAt: now, snoozedUntil: "2026-06-02T01:00:00.000Z" };
    render(sleeping);
    click("Wake thread");
    expect(state.unsnoozeThread).toHaveBeenCalledWith(sleeping);
    render({ ...first, archivedAt: now });
    expect(element.textContent).toBe(first.title);
  } finally {
    act(() => root.unmount());
  }
});
