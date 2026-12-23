import { pastedSecretReferenceFiles } from "@renaissancemind/client-runtime/secret-request";
import {
  formatComposerContextHref,
  toComposerContextId,
} from "@renaissancemind/shared/composerContextReferences";
import { markdownLinkExclusionRanges } from "@renaissancemind/shared/markdownPipeline";
import { SavedSecretChip } from "./SavedSecretChip";
import type {
  EnvironmentId,
  ScopedThreadRef,
  ServerProviderSkill,
} from "@renaissancemind/contracts";
import { readShowAiPageMessage } from "@renaissancemind/shared/showAiPageLink";
import { T } from "gt-react";
import { useState, type ReactNode } from "react";
import { cn } from "~/lib/utils";
import type { MarkdownExtensions } from "~/markdown/wordsHast";
import ChatMarkdown, { type ChatMarkdownContextReference } from "../ChatMarkdown";
import { Button } from "../ui/button";
import { findRevealRef } from "./markdownFindContext";
import { ShowAiCard } from "./ShowAiActions";
import { MESSAGE_HEADING_LEVEL } from "./TimelineRowParts";
import { useTallEnoughToFold } from "./useTallEnoughToFold";

const BUBBLE_CHIP_CLASS_NAME =
  "[&_[data-slot=context-chip]]:[--context-chip-message-ink:var(--context-chip-message)]";

export function UserMessageBubble({
  children,
  className,
  filled = true,
  padded = true,
}: {
  children: ReactNode;
  className?: string | undefined;
  filled?: boolean;
  padded?: boolean;
}) {
  return (
    <div
      className={cn(
        "min-w-0 max-w-[80%] rounded-2xl text-message-foreground",
        BUBBLE_CHIP_CLASS_NAME,
        filled && "bg-message",
        padded && "p-3",
        className,
      )}
      data-user-message-bubble=""
    >
      {children}
    </div>
  );
}

const COLLAPSED_USER_MESSAGE_FADE_HEIGHT_REM = 1.75;

const COLLAPSED_USER_MESSAGE_FADE_MASK = `linear-gradient(to bottom, black calc(100% - ${COLLAPSED_USER_MESSAGE_FADE_HEIGHT_REM}rem), transparent)`;

type UserBodyProps = {
  text: string;
  renderContextReference?: ((reference: ChatMarkdownContextReference) => ReactNode) | undefined;
  skills?: ReadonlyArray<ServerProviderSkill> | undefined;
  markdownCwd?: string | undefined;
  environmentId?: EnvironmentId | undefined;
  threadRef?: ScopedThreadRef | undefined;
};

export function CollapsibleUserMessageBody({
  collapsible,
  ...props
}: UserBodyProps & {
  collapsible?: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  const revealForFind = () => setExpanded(true);
  const revealRef = findRevealRef(revealForFind);
  const hasVisibleBody = props.text.trim().length > 0;
  const { ref: contentRef, tallEnough: canCollapse } = useTallEnoughToFold(
    collapsible !== false && hasVisibleBody,
  );
  const isCollapsed = canCollapse && !expanded;

  return (
    <div>
      {hasVisibleBody ? (
        <div
          ref={revealRef}
          className={cn("relative", isCollapsed && "max-h-44 overflow-hidden")}
          data-user-message-body="true"
          data-thread-find-text="true"
          data-thread-find-fold={isCollapsed ? "" : undefined}
          data-user-message-collapsed={isCollapsed ? "true" : "false"}
          data-user-message-collapsible={canCollapse ? "true" : "false"}
          data-user-message-fade={isCollapsed ? "true" : "false"}
          style={
            isCollapsed
              ? {
                  WebkitMaskImage: COLLAPSED_USER_MESSAGE_FADE_MASK,
                  maskImage: COLLAPSED_USER_MESSAGE_FADE_MASK,
                }
              : undefined
          }
        >
          <div ref={contentRef}>
            <UserMessageBody {...props} />
          </div>
        </div>
      ) : null}
      {canCollapse ? (
        <div className="mt-1.5 flex items-center justify-end gap-2" data-user-message-footer="true">
          <Button
            type="button"
            size="xs"
            variant="ghost-muted"
            aria-expanded={expanded}
            data-scroll-anchor-ignore
            onClick={() => setExpanded((value) => !value)}
            className="-ml-1"
          >
            {expanded ? <T>Show less</T> : <T>Show full message</T>}
          </Button>
        </div>
      ) : null}
    </div>
  );
}

const USER_MESSAGE_MARKDOWN: MarkdownExtensions = { userMessage: true, leadingWhitespace: true };

export function UserMessageBody(props: UserBodyProps) {
  const page = props.threadRef && readShowAiPageMessage(props.text);
  if (page && props.threadRef) return <ShowAiCard threadRef={props.threadRef} page={page} />;
  if (props.text.length === 0) {
    return null;
  }
  // Only the display copy uses context links. The actual prompt keeps its full file references.
  const secrets = pastedSecretReferenceFiles(props.text);
  const excluded = secrets.length ? markdownLinkExclusionRanges(props.text) : [];
  let text = props.text;
  for (let index = secrets.length - 1; index >= 0; index--) {
    const { name, start, end } = secrets[index]!;
    if (excluded.some((range) => range.start <= start && start < range.end)) continue;
    const href = formatComposerContextHref("secret", toComposerContextId(String(index)));
    text = text.slice(0, start) + `[${name}](${href})` + text.slice(end);
  }
  const renderReference = (reference: ChatMarkdownContextReference) => {
    if (reference.kind === "secret") {
      const secret = secrets[Number(reference.contextId)];
      if (secret) {
        return (
          <SavedSecretChip
            name={secret.name}
            copyMarkdown={props.text.slice(secret.start, secret.end)}
          />
        );
      }
    }
    return props.renderContextReference ? props.renderContextReference(reference) : reference.label;
  };
  return (
    <ChatMarkdown
      text={text}
      cwd={props.markdownCwd}
      environmentId={props.environmentId}
      threadRef={props.threadRef}
      {...(props.skills && { skills: props.skills })}
      className="text-message-foreground user-message-markdown"
      lineBreaks
      parseRawHtml={false}
      extensions={USER_MESSAGE_MARKDOWN}
      renderContextReference={secrets.length ? renderReference : props.renderContextReference}
      headingLevelOffset={MESSAGE_HEADING_LEVEL}
    />
  );
}
