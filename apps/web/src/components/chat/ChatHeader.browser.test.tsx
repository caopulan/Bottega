import { EnvironmentId, ThreadId } from "@renaissancemind/contracts";
import { expect, it, vi } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";

const persisted = vi.hoisted(() => ({ title: "" }));
const openMenu = vi.hoisted(() => vi.fn());
vi.mock(import("../../state/session"), async (importOriginal) => ({
  ...(await importOriginal()),
  useEnvironmentScope: () => true,
  readEnvironmentScope: () => true,
}));
vi.mock(import("../../state/use-orchestration-command"), async (importOriginal) => ({
  ...(await importOriginal()),
  useOrchestrationCommand: (() =>
    async ({ input }: { input: { title: string } }) => {
      persisted.title = input.title;
      return { _tag: "Success" };
    }) as never,
}));
vi.mock(import("~/hooks/useThreadActionMenu"), () => ({
  useThreadActionMenu: () => ({ openMenu, closeMenu: () => {}, readMenu: () => null }),
}));

import { render, stubGlobal } from "../../../test/render";
import { useWindowSessionStore } from "../../windowSession";
import { ChatHeader } from "./ChatHeader";

function header(title: string) {
  return (
    <>
      <ChatHeader
        activeThreadEnvironmentId={EnvironmentId.make("environment")}
        activeThreadId={ThreadId.make("thread")}
        activeThreadTitle={title}
        isServerThread
        activeProject={null}
        parentThreadLink={null}
        onOpenThread={() => {}}
        rightPanelOpen={false}
        onNewThreadInProject={() => {}}
      />
      <div tabIndex={0}>Outside rename</div>
    </>
  );
}

it.each(["blur", "Enter"] as const)(
  "preserves a concurrent title update when an untouched rename ends with %s",
  async (finish) => {
    persisted.title = "New thread";
    await using screen = await render(header(persisted.title));
    await screen.getByRole("button", { name: "Thread actions for New thread" }).dblClick();
    const input = screen.getByRole("textbox", { name: "Thread title" });
    await expect.element(input).toHaveValue("New thread");

    persisted.title = "Fix login redirect";
    await screen.rerender(header(persisted.title));
    openMenu.mockClear();
    const outside = screen.getByText("Outside rename");
    if (finish === "Enter") await userEvent.keyboard("{Enter}");
    else await outside.click();

    await expect.element(input).not.toBeInTheDocument();
    await expect
      .element(
        finish === "Enter"
          ? screen.getByRole("button", { name: "Thread actions for Fix login redirect" })
          : outside,
      )
      .toHaveFocus();
    expect(openMenu).not.toHaveBeenCalled();
    expect(persisted.title).toBe("Fix login redirect");

    await screen.rerender(header(persisted.title));
    await screen.getByRole("button", { name: "Thread actions for Fix login redirect" }).dblClick();
    await screen.getByRole("textbox", { name: "Thread title" }).fill("My edited title");
    persisted.title = "Another concurrent title";
    await screen.rerender(header(persisted.title));
    await userEvent.keyboard("{Enter}");
    await expect
      .element(screen.getByRole("textbox", { name: "Thread title" }))
      .not.toBeInTheDocument();
    await expect
      .element(screen.getByRole("button", { name: "Thread actions for Another concurrent title" }))
      .toHaveFocus();
    expect(persisted.title).toBe("My edited title");
  },
);

it("opens the thread menu on a desktop title click without waiting", async () => {
  openMenu.mockClear();
  using _bridge = stubGlobal("desktopBridge", {});
  await using screen = await render(header("New thread"));
  await screen.getByRole("button", { name: "Thread actions for New thread" }).click();
  expect(openMenu).toHaveBeenCalledOnce();
});

it("keeps the Escape that cancels a rename from also reaching window shortcuts", async () => {
  persisted.title = "New thread";
  await using screen = await render(header(persisted.title));
  const titleButton = screen.getByRole("button", { name: "Thread actions for New thread" });
  await titleButton.dblClick();
  const input = screen.getByRole("textbox", { name: "Thread title" });
  await input.fill("Unsaved title");

  // The thread find bar closes from a window keydown listener that skips handled events.
  const windowEscapes: boolean[] = [];
  const recordEscape = (event: KeyboardEvent) => {
    if (event.key === "Escape") windowEscapes.push(event.defaultPrevented);
  };
  window.addEventListener("keydown", recordEscape);
  using _listener = {
    [Symbol.dispose]: () => window.removeEventListener("keydown", recordEscape),
  };
  await userEvent.keyboard("{Escape}");

  await expect.element(input).not.toBeInTheDocument();
  await expect.element(titleButton).toHaveFocus();
  expect(persisted.title).toBe("New thread");
  expect(windowEscapes).not.toContain(false);
});

it("renders pop-out action in workspace windows and pin/expand/dock controls in focused thread windows", async () => {
  const open = vi.fn(async () => ({ windowId: "win-2", reused: false }));
  const setAlwaysOnTop = vi.fn(async (next: boolean) => ({
    windowId: "win-2",
    isPrimary: false,
    mode: "focused" as const,
    alwaysOnTop: next,
    focused: true,
    routePath: "/environment/thread",
    projectScopeKeys: [],
    customGroupId: null,
  }));
  const setMode = vi.fn(async (mode: "workspace" | "focused") => ({
    windowId: "win-2",
    isPrimary: false,
    mode,
    alwaysOnTop: true,
    focused: true,
    routePath: "/environment/thread",
    projectScopeKeys: [],
    customGroupId: null,
  }));
  const dockBack = vi.fn(async () => true);
  const initialSessionState = useWindowSessionStore.getState();

  using _bridge = stubGlobal("desktopBridge", {
    windows: {
      getCurrentState: () => null,
      open,
      focusWindow: vi.fn(async () => true),
      setAlwaysOnTop,
      setMode,
      dockBack,
      closeCurrent: vi.fn(async () => undefined),
      reportRoute: vi.fn(async () => undefined),
      onStateChange: () => () => {},
      onNavigateRequest: () => () => {},
    },
  });
  using _restoreSession = {
    [Symbol.dispose]: () => useWindowSessionStore.setState(initialSessionState),
  };

  useWindowSessionStore.setState({ mode: "workspace", alwaysOnTop: false, peersByWindowId: {} });
  await using screen = await render(header("Focused task"));
  const popoutButton = screen.getByRole("button", { name: "Open thread in new window" });
  await popoutButton.click();
  expect(open).toHaveBeenCalledWith({
    mode: "focused",
    routePath: "/environment/thread",
  });

  useWindowSessionStore.setState({
    windowId: "win-2",
    isPrimary: false,
    mode: "focused",
    alwaysOnTop: false,
  });
  await screen.rerender(header("Focused task"));

  await screen.getByRole("button", { name: "Keep window on top" }).click();
  expect(setAlwaysOnTop).toHaveBeenCalledWith(true);

  await screen.getByRole("button", { name: "Dock back to main window" }).click();
  expect(dockBack).toHaveBeenCalledWith("/environment/thread");

  await screen.getByRole("button", { name: "Expand to full workspace" }).click();
  expect(setMode).toHaveBeenCalledWith("workspace");
});
