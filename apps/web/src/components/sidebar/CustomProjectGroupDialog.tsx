import type { ProjectCustomGroup, ProjectIconOverride } from "@renaissancemind/contracts";
import { T, useGT } from "gt-react";
import { lazy, Suspense, useRef, useState } from "react";

import { Button } from "../ui/button";
import {
  Dialog,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "../ui/dialog";
import { Input } from "../ui/input";
import { Label } from "../ui/label";
import { CustomProjectGroupIcon } from "./CustomProjectGroupIcon";

const ProjectIconPickerDialog = lazy(() =>
  import("../settings/ProjectIconPickerDialog").then((module) => ({
    default: module.ProjectIconPickerDialog,
  })),
);

export type CustomProjectGroupDraft = Pick<ProjectCustomGroup, "name" | "icon">;

export function CustomProjectGroupDialog({
  initial,
  onClose,
  onSave,
}: {
  readonly initial: ProjectCustomGroup | null;
  readonly onClose: () => void;
  readonly onSave: (draft: CustomProjectGroupDraft) => Promise<boolean>;
}) {
  const gt = useGT();
  const [name, setName] = useState(initial?.name ?? "");
  const [icon, setIcon] = useState<ProjectIconOverride>(
    initial?.icon ?? { kind: "lucide", name: "folder", color: "blue" },
  );
  const [iconPickerOpen, setIconPickerOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const nameInputRef = useRef<HTMLInputElement>(null);
  const trimmedName = name.trim();
  return (
    <Dialog open onOpenChange={(open) => !open && !saving && !iconPickerOpen && onClose()}>
      <DialogPopup className="sm:max-w-sm" initialFocus={nameInputRef}>
        <form
          className="flex min-h-0 flex-col"
          onSubmit={(event) => {
            event.preventDefault();
            if (!trimmedName || saving) return;
            setSaving(true);
            void onSave({ name: trimmedName, icon }).then((saved) => {
              setSaving(false);
              if (saved) onClose();
            });
          }}
        >
          <DialogHeader>
            <DialogTitle>{initial ? <T>Edit group</T> : <T>New group</T>}</DialogTitle>
          </DialogHeader>
          <DialogPanel>
            <div className="flex items-end gap-2">
              <Button
                type="button"
                variant="outline"
                size="icon"
                aria-label={gt("Choose group icon")}
                onClick={() => setIconPickerOpen(true)}
              >
                <CustomProjectGroupIcon group={{ name: trimmedName, icon }} className="size-4" />
              </Button>
              <div className="flex min-w-0 flex-1 flex-col gap-2">
                <Label htmlFor="custom-project-group-name">
                  <T>Group name</T>
                </Label>
                <Input
                  ref={nameInputRef}
                  id="custom-project-group-name"
                  value={name}
                  maxLength={80}
                  required
                  autoComplete="off"
                  onChange={(event) => setName(event.currentTarget.value)}
                />
              </div>
            </div>
          </DialogPanel>
          <DialogFooter>
            <Button type="button" variant="outline" disabled={saving} onClick={onClose}>
              <T>Cancel</T>
            </Button>
            <Button type="submit" disabled={!trimmedName || saving}>
              {initial ? <T>Save</T> : <T>Create group</T>}
            </Button>
          </DialogFooter>
        </form>
      </DialogPopup>
      {iconPickerOpen ? (
        <Suspense fallback={null}>
          <ProjectIconPickerDialog
            current={icon}
            projectName={trimmedName || "Group"}
            subject="group"
            open={iconPickerOpen}
            onOpenChange={setIconPickerOpen}
            onSelect={setIcon}
          />
        </Suspense>
      ) : null}
    </Dialog>
  );
}
