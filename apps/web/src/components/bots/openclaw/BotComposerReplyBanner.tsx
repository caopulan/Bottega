import { useGT } from "gt-react";
import { ReplyIcon } from "lucide-react";

import { ComposerBanner } from "../../chat/ComposerBanner";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../../ui/tooltip";

export function BotComposerReplyBanner({
  author,
  preview,
  onReveal,
  onCancel,
}: {
  readonly author?: string | undefined;
  readonly preview: string;
  readonly onReveal?: (() => void) | undefined;
  readonly onCancel: () => void;
}) {
  const gt = useGT();
  const body = (
    <>
      {author ? <span className="shrink-0 font-medium text-foreground">{author}</span> : null}
      {author ? <ComposerBanner.Separator /> : null}
      <span className="min-w-0 flex-1 truncate text-muted-foreground">
        {preview || gt("Earlier message")}
      </span>
    </>
  );

  return (
    <ComposerBanner.Attachment>
      <ComposerBanner.Root density="comfortable">
        <ComposerBanner.Row>
          <ComposerBanner.Icon>
            <ReplyIcon className="text-primary" />
          </ComposerBanner.Icon>
          <ComposerBanner.Content className="min-w-0 overflow-hidden">
            {onReveal ? (
              <Tooltip>
                <TooltipTrigger
                  render={
                    <button
                      type="button"
                      onClick={onReveal}
                      className="flex min-w-0 flex-1 cursor-pointer items-center gap-1 overflow-hidden text-left transition-colors hover:text-foreground focus:outline-none focus-visible:underline"
                    />
                  }
                >
                  {body}
                </TooltipTrigger>
                <TooltipPopup>{gt("Jump to quoted message")}</TooltipPopup>
              </Tooltip>
            ) : (
              <span className="flex min-w-0 flex-1 items-center gap-1 overflow-hidden">{body}</span>
            )}
          </ComposerBanner.Content>
          <ComposerBanner.Actions>
            <ComposerBanner.Dismiss
              type="button"
              aria-label={gt("Cancel reply")}
              onClick={onCancel}
            />
          </ComposerBanner.Actions>
        </ComposerBanner.Row>
      </ComposerBanner.Root>
    </ComposerBanner.Attachment>
  );
}
