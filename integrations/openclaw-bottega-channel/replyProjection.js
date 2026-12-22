// A linked discussion has an internal proposal envelope. Only its reply string belongs to the UI.
function readString(source, start) {
  if (source[start] !== '"') return null;
  let text = "";
  let index = start + 1;
  while (index < source.length) {
    const char = source[index++];
    if (char === '"') return { text, next: index, complete: true };
    if (char !== "\\") {
      if (char.charCodeAt(0) < 32) return null;
      text += char;
      continue;
    }
    const escape = source[index++];
    if (escape === undefined) break;
    if (escape === "u") {
      const digits = source.slice(index, index + 4);
      if (digits.length < 4) break;
      if (!/^[0-9a-f]{4}$/i.test(digits)) return null;
      text += String.fromCharCode(Number.parseInt(digits, 16));
      index += 4;
    } else {
      const value = { '"': '"', "\\": "\\", "/": "/", b: "\b", f: "\f", n: "\n", r: "\r", t: "\t" }[
        escape
      ];
      if (value === undefined) return null;
      text += value;
    }
  }
  return { text: text.replace(/[\uD800-\uDBFF]$/u, ""), next: index, complete: false };
}

const SILENCE_TOKEN = "NO_REPLY";
const WORKER_PROPOSAL_BLOCK = /<worker_proposal\b[^>]*>([\s\S]*?)<\/worker_proposal>/giu;
const UNCLOSED_WORKER_PROPOSAL = /<worker_proposal\b[\s\S]*$/iu;

function stripTrailingProposalTagPrefix(value) {
  const lastBracket = value.lastIndexOf("<");
  if (lastBracket === -1) return value;
  const tail = value.slice(lastBracket).toLowerCase();
  if ("<worker_proposal>".startsWith(tail) || "</worker_proposal>".startsWith(tail)) {
    return value.slice(0, lastBracket);
  }
  return value;
}

function stripStreamingWorkerProposals(value) {
  return stripTrailingProposalTagPrefix(
    value.replace(WORKER_PROPOSAL_BLOCK, "").replace(UNCLOSED_WORKER_PROPOSAL, ""),
  ).trimEnd();
}

export function discussionPreview(raw, workerLinked) {
  const value = raw.trimStart();
  if (!value) return "";
  if (SILENCE_TOKEN.startsWith(value.trimEnd())) return "";
  if (!workerLinked) return value.slice(0, 32_000);
  const prefix = value.replace(/^```(?:json)?\s*/iu, "");
  if (!prefix.startsWith("{")) {
    // Do not briefly expose a split Markdown JSON fence before the envelope opens.
    if (/^`{1,3}(?:j(?:s(?:o(?:n)?)?)?)?\s*$/iu.test(value)) return "";
    return stripStreamingWorkerProposals(value).slice(0, 32_000);
  }
  let index = 1;
  const skipWhitespace = () => {
    while (index < prefix.length && /\s/u.test(prefix[index])) index++;
  };
  while (index < prefix.length) {
    skipWhitespace();
    const key = readString(prefix, index);
    if (!key?.complete) return "";
    index = key.next;
    skipWhitespace();
    if (prefix[index++] !== ":") return "";
    skipWhitespace();
    const part = readString(prefix, index);
    if (key.text === "reply") {
      const replyText = part?.text ?? "";
      if (SILENCE_TOKEN.startsWith(replyText.trim()) && replyText.trim().length > 0) return "";
      return replyText.slice(0, 32_000);
    }
    if (part?.complete) index = part.next;
    else if (prefix.slice(index, index + 4) === "null") index += 4;
    else return "";
    skipWhitespace();
    if (prefix[index++] !== ",") return "";
  }
  return "";
}

export function parseRoomReply(raw, workerLinked) {
  const value = typeof raw === "string" ? raw.trim() : "";
  if (!value || value === SILENCE_TOKEN) {
    return { text: "", proposal: null, silent: true };
  }
  if (!workerLinked) {
    return { text: value.slice(0, 32_000), proposal: null };
  }
  try {
    const parsed = JSON.parse(value.replace(/^```(?:json)?\s*|\s*```$/gu, ""));
    if (
      parsed &&
      typeof parsed.reply === "string" &&
      (parsed.proposal === null || typeof parsed.proposal === "string")
    ) {
      const proposal = parsed.proposal?.trim().slice(0, 16_000) || null;
      if (parsed.reply.trim() === SILENCE_TOKEN && proposal === null) {
        return { text: "", proposal: null, silent: true };
      }
      return {
        text: parsed.reply.slice(0, 32_000),
        proposal,
      };
    }
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
  }
  const proposals = [];
  for (const match of value.matchAll(WORKER_PROPOSAL_BLOCK)) {
    const extracted = match[1]?.trim();
    if (extracted) proposals.push(extracted);
  }
  const proposal = proposals.join("\n\n").trim().slice(0, 16_000) || null;
  const cleaned = value
    .replace(WORKER_PROPOSAL_BLOCK, "")
    .replace(UNCLOSED_WORKER_PROPOSAL, "")
    .trim();
  if ((!cleaned || cleaned === SILENCE_TOKEN) && proposal === null) {
    return { text: "", proposal: null, silent: true };
  }
  return {
    text: cleaned.slice(0, 32_000),
    proposal,
  };
}

export function discussionAttachments(payload) {
  if (payload.sensitiveMedia === true) return [];
  const result = [];
  const seen = new Set();
  for (const entry of [
    ...(payload.attachments ?? []),
    ...(payload.mediaUrls ?? []).map((url) => ({ url })),
    ...(payload.mediaUrl ? [{ url: payload.mediaUrl }] : []),
  ]) {
    const source = entry.url ?? entry.mediaUrl;
    if (typeof source !== "string" || source.length > 4096 || seen.has(source)) continue;
    const url = URL.parse(source);
    if (!url || !["https:", "http:"].includes(url.protocol) || url.username || url.password)
      continue;
    seen.add(source);
    const mimeType = typeof entry.mimeType === "string" ? entry.mimeType.slice(0, 200) : undefined;
    const kind = ["image", "video", "audio"].includes(entry.type)
      ? entry.type
      : mimeType?.split("/")[0];
    const type = ["image", "video", "audio"].includes(kind) ? kind : "file";
    const name = (
      typeof entry.name === "string" ? entry.name : url.pathname.split("/").at(-1) || url.hostname
    )
      .split(/[\\/]/)
      .at(-1)
      .replace(/[\r\n]/gu, " ")
      .slice(0, 180);
    result.push({
      type,
      name,
      ...(mimeType && { mimeType }),
      ...(Number.isSafeInteger(entry.sizeBytes) &&
        entry.sizeBytes >= 0 && { sizeBytes: entry.sizeBytes }),
      reference: { kind: "external", url: url.href },
    });
    if (result.length >= 32) break;
  }
  return result;
}

const defaultTurnError =
  "The Agent could not complete the Bottega turn. Check model authentication and session state in OpenClaw.";
const genericExternalFailure = "Your request couldn't be completed.";

function normalizeTurnError(value) {
  if (typeof value !== "string") return "";
  return value
    .replace(/\s+/gu, " ")
    .trim()
    .replace(/^⚠️\s*/u, "")
    .trim()
    .slice(0, 1000)
    .replace(/[\uD800-\uDBFF]$/u, "");
}

export function discussionTurnError(entry, deliveryId, errorPayloads = []) {
  const sameRun =
    typeof deliveryId === "string" &&
    deliveryId.length > 0 &&
    (entry?.lastRunId === deliveryId ||
      (!entry?.lastRunId && entry?.activeWriterRunId === deliveryId));
  const runError = sameRun ? normalizeTurnError(entry?.lastRunError) : "";
  if (runError && runError !== genericExternalFailure) return runError;
  for (let index = errorPayloads.length - 1; index >= 0; index--) {
    const detail = normalizeTurnError(errorPayloads[index]);
    if (detail && detail !== genericExternalFailure) return detail;
  }
  return runError || defaultTurnError;
}
