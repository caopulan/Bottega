import { msg } from "gt-i18n";

export const openClawRoleTemplates = [
  {
    id: "pr-review",
    name: msg("Pull request review"),
    does: msg("Reviews each one and lists risky changes and missing tests, with file and line."),
  },
  {
    id: "bug-investigation",
    name: msg("Bug investigation"),
    does: msg("Reproduces the bug in a new workspace, finds where it starts, and proposes a fix."),
  },
  {
    id: "dependency-updates",
    name: msg("Dependency updates"),
    does: msg(
      "Lists advisories and outdated packages, most urgent first; upgrades one group per pull request once agreed.",
    ),
  },
  {
    id: "unreviewed-work",
    name: msg("Unreviewed agent work"),
    does: msg(
      "Lists workspaces whose agent finished with changes nobody reviewed or opened a pull request for.",
    ),
  },
  {
    id: "workspace-cleanup",
    name: msg("Workspace cleanup"),
    does: msg(
      "Lists workspaces that are done or abandoned, with uncommitted changes; removes only the ones you pick.",
    ),
  },
  {
    id: "security-check",
    name: msg("Security check"),
    does: msg("Checks them for leaked secrets, injection, missing auth and unsafe defaults."),
  },
  {
    id: "release",
    name: msg("Release readiness"),
    does: msg(
      "Keeps a short readiness list: failing checks, pull requests waiting for review, open blockers.",
    ),
  },
  {
    id: "release-notes",
    name: msg("Release notes"),
    does: msg("Drafts release notes for users in three groups: new, fixed, changed."),
  },
  {
    id: "ci-failures",
    name: msg("CI failures"),
    does: msg(
      "Tells flaky checks from real failures, explains each failure, and keeps a list of flaky checks.",
    ),
  },
  {
    id: "deploy-watch",
    name: msg("Deploy watch"),
    does: msg("Summarizes each deploy from the pull requests it shipped, and flags failed ones."),
  },
  {
    id: "support",
    name: msg("Support triage"),
    does: msg(
      "Lists unanswered questions with links, and notes which already have a Linear issue.",
    ),
  },
  {
    id: "feedback",
    name: msg("Feedback digest"),
    does: msg(
      "Groups feedback into themes with quotes and counts, and links existing Linear issues.",
    ),
  },
  {
    id: "bug-intake",
    name: msg("Bug report intake"),
    does: msg(
      "Drafts a Linear issue with repro steps for each bug report; files it once approved.",
    ),
  },
  {
    id: "issue-triage",
    name: msg("GitHub issue triage"),
    does: msg("Proposes labels and duplicates, and lists missing details, for each new issue."),
  },
  {
    id: "briefing",
    name: msg("Project briefing"),
    does: msg("Writes what changed, what’s blocked and what needs a decision."),
  },
  {
    id: "docs-upkeep",
    name: msg("Docs upkeep"),
    does: msg(
      "Lists docs pages that no longer match what merged, with the line that is now wrong.",
    ),
  },
  {
    id: "spec-drafts",
    name: msg("Spec drafting"),
    does: msg("Drafts a one-page spec: problem, decision, scope, open questions."),
  },
  {
    id: "backlog-cleanup",
    name: msg("Backlog cleanup"),
    does: msg("Lists stale issues, likely duplicates and issues with no owner."),
  },
  {
    id: "incident-notes",
    name: msg("Incident notes"),
    does: msg("Keeps a timestamped timeline, then drafts a blameless write-up."),
  },
  {
    id: "oncall-handoff",
    name: msg("On-call handoff"),
    does: msg("Summarizes the week’s alerts and incidents, and lists open follow-ups."),
  },
  {
    id: "followup",
    name: msg("Replies you owe"),
    does: msg("Finds questions to you with no reply, and things you said you’d do."),
  },
  {
    id: "standup",
    name: msg("Daily standup notes"),
    does: msg("Writes yesterday’s notes and today’s plan."),
  },
  {
    id: "email-digest",
    name: msg("Email digest"),
    does: msg("Lists emails that need a reply from you, newest first. Never sends email."),
  },
  {
    id: "meeting-prep",
    name: msg("Meeting prep"),
    does: msg("Before each meeting, lists the issues, pull requests and docs it is about."),
  },
] as const;
