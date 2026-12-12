import { useAtomValue } from "@effect/atom-react";
import type { EnvironmentId } from "@renaissancemind/contracts";
import { useNavigate } from "@tanstack/react-router";
import { useGT } from "gt-react";
import { BotIcon, MessagesSquareIcon, PlusIcon, SettingsIcon } from "lucide-react";
import { serverEnvironment } from "../../state/server";
import { Button } from "../ui/button";
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "../ui/menu";
import { useClawDirectory } from "./openclaw/shared";

export function BotCreateMenu({ env, labeled = false }: { env: EnvironmentId; labeled?: boolean }) {
  const gt = useGT();
  const navigate = useNavigate();
  const directory = useClawDirectory(env);
  const config = useAtomValue(serverEnvironment.configValueAtom(env));
  const configure = useAtomValue(serverEnvironment.openClawConfigure.permissionAtom(env));
  const collaborate = useAtomValue(serverEnvironment.collaborationCommand.permissionAtom(env));
  const open = (view: "new-agent" | "new-room" | "gateway") =>
    void navigate({ to: "/bots", search: { env, view } });
  return (
    <Menu>
      <MenuTrigger
        render={
          <Button size={labeled ? "sm" : "icon-xs"} variant={labeled ? "outline" : "ghost-muted"} />
        }
        aria-label={gt("Bot actions")}
      >
        <PlusIcon />
        {labeled && gt("New")}
      </MenuTrigger>
      <MenuPopup align="end">
        <MenuItem
          disabled={!configure || !directory.data?.canCreateAgent}
          onClick={() => open("new-agent")}
        >
          <BotIcon />
          {gt("New bot")}
        </MenuItem>
        <MenuItem
          disabled={!config?.openClawCollaboration || !collaborate}
          onClick={() => open("new-room")}
        >
          <MessagesSquareIcon />
          {gt("New bot room")}
        </MenuItem>
        <MenuItem
          disabled={!configure && !directory.data?.bindingId}
          onClick={() => open("gateway")}
        >
          <SettingsIcon />
          {gt("Gateway connection")}
        </MenuItem>
      </MenuPopup>
    </Menu>
  );
}
