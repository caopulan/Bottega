import {
  DEFAULT_SERVER_SETTINGS,
  EnvironmentId,
  ServerProvider,
  type ServerSettingsPatch,
} from "@renaissancemind/contracts";
import { applyServerSettingsPatch } from "@renaissancemind/shared/serverSettings";
import * as Schema from "effect/Schema";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import {
  CODEX_PROVIDER,
  CLAUDE_PROVIDER,
  installFakeEnvironment,
} from "../../../test/fakeEnvironment";
import { render } from "../../../test/render";
import "../../index.css";

const state = vi.hoisted(() => ({
  scope: null as unknown,
  write: vi.fn<(patch: ServerSettingsPatch) => void>(),
}));
vi.mock(import("./SettingsScopeContext"), async (original) => ({
  ...(await original()),
  useSettingsScope: (() => state.scope) as never,
  useOptionalSettingsScope: (() => state.scope) as never,
}));
vi.mock(import("../../state/session"), async (original) => ({
  ...(await original()),
  useEnvironmentsWithScope: (environments) => new Set(environments.map((env) => env.environmentId)),
}));
vi.mock(import("./useScopedSettings"), async (original) => ({
  ...(await original()),
  useUpdateScopedSettings: () => state.write,
}));
import { AgentInstructionsSettings } from "./AgentInstructionsSettings";

const decodeProvider = Schema.decodeUnknownSync(ServerProvider);

it("saves separate provider instructions and restores inheritance without losing shared text", async () => {
  await page.viewport(1200, 850);
  using _env = installFakeEnvironment([]);
  let settings = DEFAULT_SERVER_SETTINGS;
  const providers = [CODEX_PROVIDER, CLAUDE_PROVIDER].map((p) => decodeProvider(p));
  const content = () => {
    const environmentId = EnvironmentId.make("local");
    const target = {
      environmentId,
      projectId: null,
      settings,
      sources: { agentInstructions: "environment" },
    };
    const environments = [
      {
        environmentId,
        label: "Local",
        serverConfig: { settings, environment: { platform: { os: "linux", arch: "x64" } } },
      },
    ];
    state.scope = {
      scope: { kind: "all", members: [], environmentIds: [environmentId] },
      targets: [target],
      target,
      environments,
      connectedEnvironments: environments,
      groups: [],
    };
    return (
      <div className="mx-auto max-w-3xl p-6">
        <AgentInstructionsSettings providers={providers} />
      </div>
    );
  };
  await using screen = await render(content());
  state.write.mockReset().mockImplementation((patch) => {
    settings = applyServerSettingsPatch(settings, patch);
    void screen.rerender(content());
  });
  const select = async (label: string, option: string) => {
    await userEvent.click(page.getByRole("combobox", { name: label }));
    await userEvent.click(page.getByRole("option", { name: option, exact: false }));
  };
  const save = () => userEvent.click(page.getByRole("button", { name: "Save" }));
  const common = page.getByRole("textbox", { name: "Shared instructions" });

  await common.fill("Use Chinese.");
  await save();
  await userEvent.click(page.getByRole("button", { name: "Append" }));
  const extra = page.getByRole("textbox", { name: "Provider instructions" });
  await extra.fill("Run the formatter.");
  await save();

  await userEvent.click(page.getByRole("button", { name: "Claude" }));
  await expect.element(extra).not.toBeInTheDocument();
  await userEvent.click(page.getByRole("button", { name: "Off" }));
  await save();
  await page.viewport(414, 850);
  await select("Provider", "Codex");
  await expect.element(extra).toHaveValue("Run the formatter.");
  await select("Instruction mode", "Inherit");
  await save();
  await expect.element(common).toHaveValue("Use Chinese.");
  expect(settings.providerAgentInstructions).toEqual({ claudeAgent: { mode: "off", text: "" } });
});
