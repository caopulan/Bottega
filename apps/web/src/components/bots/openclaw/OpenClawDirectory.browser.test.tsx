import {
  EnvironmentId,
  type OpenClawDirectory,
  type OpenClawSessions,
} from "@renaissancemind/contracts";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from "@tanstack/react-router";
import { Atom } from "effect/reactivity";
import { expect, it, vi } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";

import { render } from "../../../../test/render";
import { useEnvironment } from "~/state/environments";
import { useEnvironmentQuery } from "~/state/query";
import { serverEnvironment } from "~/state/server";
import { SidebarProvider } from "../../ui/sidebar";
import { OpenClawDirectoryRows } from "./OpenClawDirectory";

vi.mock("~/state/environments", { spy: true });
vi.mock("~/state/query", { spy: true });

const env = EnvironmentId.make("env-bot-test");
const childKey = `agent:research:t3-chat-${"a".repeat(64)}`;

const directory: typeof OpenClawDirectory.Type = {
  state: "ready",
  auth: "token",
  bindingId: "binding-1",
  url: "http://127.0.0.1:4319",
  consoleUrl: null,
  publicConsoleUrl: null,
  detail: null,
  scopes: ["chat"],
  agents: [{ id: "research", name: "Research", running: true, pendingSessionKeys: [childKey] }],
};

const sessions: typeof OpenClawSessions.Type = {
  sessions: [
    {
      key: "agent:research:main",
      title: "main",
      sessionId: "s-main",
      updatedAt: Date.parse("2026-12-12T06:00:00Z"),
      active: false,
    },
    {
      key: childKey,
      title: "Audit sidebar hierarchy",
      sessionId: "s-child",
      updatedAt: Date.parse("2026-12-12T06:05:00Z"),
      active: false,
    },
  ],
  hasMore: false,
  sidebar: [],
};

it("opens Main from the bot header without expanding and lists only child chats when expanded", async () => {
  vi.mocked(useEnvironment).mockReturnValue({
    environmentId: env,
    connection: { phase: "connected" },
  } as ReturnType<typeof useEnvironment>);
  vi.mocked(useEnvironmentQuery).mockReturnValue({
    data: sessions,
    error: null,
    isPending: false,
    refresh: () => {},
  } as unknown as ReturnType<typeof useEnvironmentQuery>);
  using _permission = vi
    .spyOn(serverEnvironment.openClawOperate, "permissionAtom")
    .mockReturnValue(Atom.make(true));

  const rootRoute = createRootRoute({
    component: () => (
      <SidebarProvider>
        <OpenClawDirectoryRows env={env} directory={directory} compact />
        <Outlet />
      </SidebarProvider>
    ),
  });
  const chatLayout = createRoute({
    getParentRoute: () => rootRoute,
    id: "_chat",
    component: Outlet,
  });
  const indexRoute = createRoute({
    getParentRoute: () => chatLayout,
    path: "/",
    component: () => null,
  });
  const botsRoute = createRoute({
    getParentRoute: () => chatLayout,
    path: "/bots",
    validateSearch: (search: Record<string, unknown>) => search,
    component: () => null,
  });
  const router = createRouter({
    routeTree: rootRoute.addChildren([chatLayout.addChildren([indexRoute, botsRoute])]),
    history: createMemoryHistory({ initialEntries: ["/"] }),
    disableGlobalCatchBoundary: true,
  });

  // Custom route tree provides the /_chat/bots match that tracks active bot and session search params.
  await using screen = await render(<RouterProvider router={router} />, { router: false });

  const toggle = screen.getByRole("button", { name: "Bot chats · Research" });
  const headerLink = screen.getByRole("link", { name: "Research, Needs you" });
  await expect.element(toggle).toHaveAttribute("aria-expanded", "false");
  await expect.element(screen.getByText("Audit sidebar hierarchy")).not.toBeInTheDocument();

  await userEvent.click(headerLink);
  await vi.waitFor(() =>
    expect(router.state.location.search).toMatchObject({
      env,
      claw: "binding-1",
      agent: "research",
      conversation: "agent:research:main",
    }),
  );
  await expect.element(toggle).toHaveAttribute("aria-expanded", "false");
  await expect.element(headerLink).toHaveAttribute("aria-current", "page");
  await expect.element(screen.getByText("Audit sidebar hierarchy")).not.toBeInTheDocument();

  await userEvent.click(toggle);
  await expect.element(toggle).toHaveAttribute("aria-expanded", "true");
  const childLink = screen.getByRole("link", { name: /Audit sidebar hierarchy/ });
  await expect.element(childLink).toBeVisible();
  await expect.element(childLink.getByText("Input")).toBeVisible();
  await expect.element(screen.getByRole("link", { name: "Main" })).not.toBeInTheDocument();

  await userEvent.click(childLink);
  await vi.waitFor(() =>
    expect(router.state.location.search).toMatchObject({
      conversation: childKey,
    }),
  );
  await expect.element(childLink).toHaveAttribute("aria-current", "page");
  await expect.element(headerLink).not.toHaveAttribute("aria-current");

  await userEvent.click(headerLink);
  await vi.waitFor(() =>
    expect(router.state.location.search).toMatchObject({
      conversation: "agent:research:main",
    }),
  );
  await expect.element(toggle).toHaveAttribute("aria-expanded", "true");
  await expect.element(headerLink).toHaveAttribute("aria-current", "page");
});
