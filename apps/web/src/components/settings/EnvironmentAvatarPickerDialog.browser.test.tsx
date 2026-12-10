import { DEFAULT_CLIENT_SETTINGS, EnvironmentId } from "@renaissancemind/contracts";
import { useState } from "react";
import { expect, it } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { render } from "../../../test/render";
import { readBrowserClientSettings } from "../../clientPersistenceStorage";
import { __setClientSettingsForTests, getClientSettings } from "../../hooks/useSettings";
import { SidebarProjectFavicon } from "../EnvironmentAvatar";
import { EnvironmentAvatarPickerDialog } from "./EnvironmentAvatarPickerDialog";

const environmentId = EnvironmentId.make("remote");

function AvatarSettings() {
  const [open, setOpen] = useState(true);
  return (
    <>
      <SidebarProjectFavicon
        project={{
          environmentId: EnvironmentId.make("local"),
          workspaceRoot: "/project",
          title: "Project",
          faviconPath: null,
          projectIcon: { kind: "monogram", text: "P", color: "blue" },
        }}
        memberEnvironmentIds={[EnvironmentId.make("local"), environmentId, environmentId]}
        className="size-4"
      />
      <button type="button" onClick={() => setOpen(true)}>
        Configure
      </button>
      <EnvironmentAvatarPickerDialog
        environmentId={environmentId}
        open={open}
        onOpenChange={setOpen}
      />
    </>
  );
}

it("saves a Windows or uploaded avatar and removes its overlay when cleared", async () => {
  using cleanup = new DisposableStack();
  const previousSettings = getClientSettings();
  const storageKey = "bottega:client-settings:v1";
  const previousStorage = localStorage.getItem(storageKey);
  cleanup.defer(() => {
    __setClientSettingsForTests(previousSettings);
    if (previousStorage === null) localStorage.removeItem(storageKey);
    else localStorage.setItem(storageKey, previousStorage);
  });
  __setClientSettingsForTests(DEFAULT_CLIENT_SETTINGS);
  await using screen = await render(<AvatarSettings />);
  const badge = `[data-environment-avatar="${environmentId}"]`;
  expect(screen.container.querySelector(badge)).toBeNull();
  await userEvent.click(page.getByRole("button", { name: "Windows", exact: true }));
  await expect.element(page.getByRole("dialog")).not.toBeInTheDocument();
  expect(screen.container.querySelectorAll(badge)).toHaveLength(1);
  expect(readBrowserClientSettings()?.environmentAvatars).toEqual({
    [environmentId]: { kind: "windows" },
  });

  await userEvent.click(screen.getByRole("button", { name: "Configure" }));
  const pngBytes = Uint8Array.from(
    atob(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2dIAAAAASUVORK5CYII=",
    ),
    (ch) => ch.charCodeAt(0),
  );
  const input = document.querySelector<HTMLInputElement>('input[type="file"]')!;
  await userEvent.upload(input, new File([pngBytes], "avatar.png", { type: "image/png" }));
  await expect.element(page.getByRole("dialog")).not.toBeInTheDocument();
  expect(readBrowserClientSettings()?.environmentAvatars[environmentId]?.kind).toBe("image");
  expect(screen.container.querySelector(`${badge} img`)).not.toBeNull();

  await userEvent.click(screen.getByRole("button", { name: "Configure" }));
  await userEvent.click(page.getByRole("button", { name: "None", exact: true }));
  await expect.element(page.getByRole("dialog")).not.toBeInTheDocument();
  expect(readBrowserClientSettings()?.environmentAvatars).toEqual({});
  expect(screen.container.querySelector(badge)).toBeNull();
});
