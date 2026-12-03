import { mFallback, msg } from "gt-i18n";
import type { MFunctionType } from "gt-i18n/types";
const reasons = {
  thread_request: msg("Open the execution thread to answer its pending request."),
  completion_requested: msg("The draft is ready. Check the completion condition."),
  text_reviewing: msg("Reviewing the diff without tools."),
  text_review_uncertain: msg(
    "The text-only review could not be confirmed. Check the item before retrying.",
  ),
  external_question: msg("A follow-up is waiting for your review."),
  followup_failed: msg("The follow-up could not be sent. Check the thread before retrying."),
  external_review: msg("External input is waiting for you to review it before starting an agent."),
  launch_failed: msg("The environment could not start the agent. Check its project and provider."),
  skill: msg("A required skill is unavailable for this project and provider."),
  memory_limit: msg("Shorten the bot responsibilities or memory to fit the session context."),
  thread_missing: msg("The execution thread was removed."),
  pr_closed: msg("The pull request is closed."),
  waiting_ci: msg("The draft is ready and CI is still running."),
  failed_ci: msg("CI reported a failure. Review the checks."),
  publish_ready: msg("The draft is ready for publication."),
  posted: msg("The comment was published."),
  model: msg("Choose an available model for this project."),
  project: msg("This project is no longer bound to the bot."),
  interrupted: msg("The run was interrupted."),
  cancelled: msg("The run was cancelled."),
  failed: msg("The agent run failed."),
  rolled_back: msg("The run was rolled back."),
};
const checks = {
  pending: msg("Pending"),
  passed: msg("Passed"),
  failed: msg("Failed"),
  none: msg("No checks"),
};
export function botCheckStatus(status: string, resolve: MFunctionType): string {
  return Object.hasOwn(checks, status) ? resolve(checks[status as keyof typeof checks]) : status;
}
export function botWorkspaceChild(directory: string, name: string) {
  return directory ? directory + "/" + name : name;
}
export function botWorkspaceTextFile(path: string) {
  return /\.(?:md|markdown|txt)$/i.test(path);
}
export function botWorkspaceProtectedFile(path: string) {
  return (
    /^(?:IDENTITY|SOUL|USER|MEMORY|AGENTS|CLAUDE)\.md$/i.test(path) ||
    /^projects\/[^/]+\/MEMORY\.md$/i.test(path) ||
    /^(?:projects\/[^/]+\/)?memory\/(?:archive\.md$|(?:journal|archive)\/)/i.test(path)
  );
}
export function botWorkReason(reason: string, resolve: MFunctionType = mFallback): string {
  const key = Object.hasOwn(reasons, reason) ? (reason as keyof typeof reasons) : null;
  return key === null ? reason : resolve(reasons[key]);
}
