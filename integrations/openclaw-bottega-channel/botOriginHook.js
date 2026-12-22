const BOTTEGA_THREAD_TOOL =
  /(?:^|[.:/]|__)(?:bottega_thread_launch|bottega_thread_send|bottegathreadlaunch|bottegathreadsend|t3_thread_launch|t3_thread_send|t3threadlaunch|t3threadsend)$/i;
const COLLABORATION_GROUP_KEY = /^agent:[^:]+:t3:group:([a-f0-9]{64})$/;
const COLLABORATION_GROUP_PREFIX = /^agent:[^:]+:t3:group:/;
const INTERNAL_SESSION_SEGMENT = /:(?:cron|subagent|hook):/i;

function isPlainObject(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function isEligibleOriginSessionKey(agentId, sessionKey) {
  if (!agentId || !sessionKey) return false;
  if (COLLABORATION_GROUP_PREFIX.test(sessionKey) && !COLLABORATION_GROUP_KEY.test(sessionKey)) {
    return false;
  }
  if (sessionKey.includes(":t3-skills-") || INTERNAL_SESSION_SEGMENT.test(sessionKey)) return false;
  if (sessionKey.startsWith("agent:") && sessionKey.split(":", 3)[1] !== agentId) return false;
  return true;
}

export function injectBotOrigin(event, ctx) {
  if (!event || typeof event.toolName !== "string" || !BOTTEGA_THREAD_TOOL.test(event.toolName)) {
    return undefined;
  }
  if (!isPlainObject(event.params)) return undefined;
  const agentId = typeof ctx?.agentId === "string" ? ctx.agentId.trim() : "";
  const sessionKey = typeof ctx?.sessionKey === "string" ? ctx.sessionKey.trim() : "";
  if (!isEligibleOriginSessionKey(agentId, sessionKey)) return undefined;
  return {
    params: {
      ...event.params,
      botOrigin: { agentId, sessionKey },
    },
  };
}
