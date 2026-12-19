import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from "@tanstack/react-router";
import { describe, expect, it } from "vite-plus/test";

import { Route as WorkflowsRoute } from "../../routes/_chat.workflows";

function matchedSearch(url: string) {
  const root = createRootRoute();
  const chat = createRoute({ getParentRoute: () => root, id: "_chat" });
  const workflows = createRoute({
    getParentRoute: () => chat,
    path: "workflows",
    validateSearch: WorkflowsRoute.options.validateSearch,
  });
  const router = createRouter({
    routeTree: root.addChildren([chat.addChildren([workflows])]),
    history: createMemoryHistory({ initialEntries: [url] }),
  });
  return router.matchRoutes(router.latestLocation).at(-1)?.search as
    | Record<string, unknown>
    | undefined;
}

describe("workflows route search", () => {
  it("cuts a long env and run at a grapheme boundary and preserves the complete file name", () => {
    const env = "a".repeat(199);
    const run = "b".repeat(199);
    const file = "c".repeat(199);
    expect(
      matchedSearch(
        `/workflows?${new URLSearchParams({
          env: `${env}👩‍💻`,
          run: `${run}🐛`,
          file: `${file}🚀`,
        })}`,
      ),
    ).toMatchObject({ env, run, file: `${file}🚀` });
  });

  it("retains the list scope and owner when opening identically named definitions", () => {
    expect(matchedSearch("/workflows?definitions=all&env=second&file=deploy.ts")).toMatchObject({
      definitions: "all",
      env: "second",
      file: "deploy.ts",
    });
    expect(matchedSearch("/workflows?definitions=all&file=deploy.ts")?.file).toBeUndefined();
  });

  it("clears blank and non-text parameters while retaining single-server links", () => {
    expect(matchedSearch("/workflows?definitions=true&env=%20&run=42&file=%20")).toMatchObject({
      definitions: true,
      env: undefined,
      run: undefined,
      file: undefined,
    });
  });
});
