const pageLinkPattern =
  /^showai:\/\/project\/([a-zA-Z0-9][a-zA-Z0-9._-]{0,199})\/page\/([a-zA-Z0-9][a-zA-Z0-9._-]{0,199})$/;

export function isShowAiPageLink(value: string): boolean {
  return pageLinkPattern.test(value);
}

export function showAiPageMessage(projectId: string, pageId: string, title: string): string {
  const label = title.replace(/[\[\]\r\n]/g, " ").trim() || "ShowAI";
  return "[" + label + "](showai://project/" + projectId + "/page/" + pageId + ")";
}

export function readShowAiPageMessage(text: string): { title: string; url: string } | null {
  const match = text.trim().match(/^\[([^\]\r\n]+)\]\(([^\s)]+)\)$/);
  return match?.[1] && match[2] && isShowAiPageLink(match[2])
    ? { title: match[1], url: match[2] }
    : null;
}
