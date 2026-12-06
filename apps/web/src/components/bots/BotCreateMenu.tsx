import { useAtomValue } from "@effect/atom-react";
import type { EnvironmentId } from "@t3tools/contracts";
import { useNavigate } from "@tanstack/react-router";
import { useGT } from "gt-react";
import {
  BotIcon,
  DownloadIcon,
  LayoutTemplateIcon,
  MessagesSquareIcon,
  PlusIcon,
} from "lucide-react";
import { useRef, useState } from "react";
import { serverEnvironment } from "../../state/server";
import { Button } from "../ui/button";
import { Menu, MenuTrigger, MenuPopup, MenuItem } from "../ui/menu";
import { CollaborationCreateDialog } from "./collaboration/CollaborationDirectorySection";
import { NewBotDialog } from "./orca/NewBotDialog";

export function BotCreateMenu({ env }: { env: EnvironmentId }) {
  const gt = useGT(),
    navigate = useNavigate();
  const [view, setView] = useState<"new" | "templates" | "room" | null>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const config = useAtomValue(serverEnvironment.configValueAtom(env));
  const collaborateAllowed = useAtomValue(
    serverEnvironment.collaborationCommand.permissionAtom(env),
  );
  const imports = config?.botGrokImport;
  const canCollaborate = config?.openClawCollaboration === true && collaborateAllowed;
  return (
    <>
      <Menu>
        <MenuTrigger
          render={<Button ref={trigger} size="icon-xs" variant="ghost" />}
          aria-label={gt("New bot")}
        >
          <PlusIcon />
        </MenuTrigger>
        <MenuPopup align="start">
          {canCollaborate && (
            <MenuItem onClick={() => setView("room")}>
              <MessagesSquareIcon />
              {gt("New bot chat")}
            </MenuItem>
          )}
          <MenuItem onClick={() => setView("new")}>
            <BotIcon />
            {gt("New bot")}
          </MenuItem>
          <MenuItem onClick={() => setView("templates")}>
            <LayoutTemplateIcon />
            {gt("Browse templates")}
          </MenuItem>
          {imports && (
            <MenuItem
              onClick={() => void navigate({ to: "/bots", search: { env, view: "import" } })}
            >
              <DownloadIcon />
              {gt("Import from Grok Bot")}
            </MenuItem>
          )}
        </MenuPopup>
      </Menu>
      {(view === "new" || view === "templates") && (
        <NewBotDialog
          initialHost={env}
          templates={view === "templates"}
          returnFocus={trigger}
          onClose={() => setView(null)}
          onCreated={() => setView(null)}
        />
      )}
      {view === "room" && <CollaborationCreateDialog env={env} onClose={() => setView(null)} />}
    </>
  );
}
