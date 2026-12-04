import { useAtomValue } from "@effect/atom-react";
import type { EnvironmentId } from "@t3tools/contracts";
import { useNavigate } from "@tanstack/react-router";
import { useGT } from "gt-react";
import { BotIcon, DownloadIcon, LayoutTemplateIcon, PlusIcon } from "lucide-react";
import { useRef, useState } from "react";
import { serverEnvironment } from "../../state/server";
import { Button } from "../ui/button";
import { Menu, MenuTrigger, MenuPopup, MenuItem } from "../ui/menu";
import { NewBotDialog } from "./orca/NewBotDialog";

export function BotCreateMenu({ env }: { env: EnvironmentId }) {
  const gt = useGT(),
    navigate = useNavigate();
  const [view, setView] = useState<"new" | "templates" | null>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const imports = useAtomValue(serverEnvironment.configValueAtom(env))?.botGrokImport;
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
      {view && (
        <NewBotDialog
          initialHost={env}
          templates={view === "templates"}
          returnFocus={trigger}
          onClose={() => setView(null)}
          onCreated={() => setView(null)}
        />
      )}
    </>
  );
}
