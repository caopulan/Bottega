import { shouldPreserveAssistantLineBreaks } from "@t3tools/shared/assistantInsights";
import type { ComponentProps, ReactNode } from "react";
import { cn } from "~/lib/utils";
import ChatMarkdown from "../ChatMarkdown";
import { MESSAGE_HEADING_LEVEL, MessageAuthorHeading } from "./TimelineRowParts";

export function AssistantMessageFrame({
  author = "T3 Code",
  className,
  children,
}: {
  author?: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div className={cn("min-w-0 px-1 py-0.5", className)}>
      <MessageAuthorHeading>{author}</MessageAuthorHeading>
      {children}
    </div>
  );
}

export function AssistantMessageBody(props: ComponentProps<typeof ChatMarkdown>) {
  return (
    <ChatMarkdown
      {...props}
      lineBreaks={props.lineBreaks ?? shouldPreserveAssistantLineBreaks(props.text)}
      headingLevelOffset={MESSAGE_HEADING_LEVEL}
    />
  );
}
