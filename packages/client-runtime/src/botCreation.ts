import {
  BOT_MASCOTS,
  BOT_TILE_COLORS,
  type BotAppearance,
  type EnvironmentId,
  type ProjectId,
} from "@renaissancemind/contracts";
import * as Hash from "effect/Hash";
import { msg } from "gt-i18n";
import { isPickableProjectMember } from "./state/projectGrouping.ts";
import type { EnvironmentProject } from "./state/models.ts";
import { isScratchProject } from "./state/projects.ts";

// Orca retired S2 from the picker but keeps it on the meeting prep template.
export const pickableBotMascots = BOT_MASCOTS.filter((mascot) => mascot !== "S2");

export function newBotAppearance(id: string): BotAppearance {
  return {
    mascot: pickableBotMascots[(Hash.string(id) >>> 0) % pickableBotMascots.length]!,
    color: BOT_TILE_COLORS[0],
  };
}

// The selectable projects belong to the computer that owns this bot. Keep bound archives available for removal.
export function botProjectChoices(
  projects: readonly EnvironmentProject[],
  env: EnvironmentId,
  scratchRoot: string | null | undefined,
  selected: readonly ProjectId[],
  query = "",
) {
  const search = query.trim().toLocaleLowerCase();
  return projects
    .filter(
      (p) =>
        p.environmentId === env &&
        !isScratchProject(p, scratchRoot) &&
        (isPickableProjectMember(p) || selected.includes(p.id)) &&
        (!search ||
          p.title.toLocaleLowerCase().includes(search) ||
          p.workspaceRoot.toLocaleLowerCase().includes(search)),
    )
    .sort(
      (a, b) =>
        Number(!!b.pinnedAt) - Number(!!a.pinnedAt) ||
        a.title.localeCompare(b.title) ||
        a.workspaceRoot.localeCompare(b.workspaceRoot),
    );
}

// Orca's built-in bot identities. T3 binds projects and runs automations through its own services.
export const botIdentityTemplates = [
  {
    id: "pr-review",
    mascot: "B1",
    name: msg("Pull request review"),
    line: msg("Reviews pull requests you’re asked to review and lists risky changes."),
    does: msg("Reviews each one and lists risky changes and missing tests, with file and line."),
  },
  {
    id: "bug-investigation",
    mascot: "H1",
    name: msg("Bug investigation"),
    line: msg("Reproduces a reported bug and finds where it starts."),
    does: msg("Reproduces the bug in a new workspace, finds where it starts, and proposes a fix."),
  },
  {
    id: "dependency-updates",
    mascot: "M1",
    name: msg("Dependency updates"),
    line: msg("Checks for outdated and vulnerable packages and proposes upgrades."),
    does: msg(
      "Lists advisories and outdated packages, most urgent first; upgrades one group per pull request once agreed.",
    ),
  },
  {
    id: "unreviewed-work",
    mascot: "K2",
    name: msg("Unreviewed agent work"),
    line: msg("A daily list of finished agent work nobody has looked at yet."),
    does: msg(
      "Lists workspaces whose agent finished with changes nobody reviewed or opened a pull request for.",
    ),
  },
  {
    id: "workspace-cleanup",
    mascot: "J1",
    name: msg("Workspace cleanup"),
    line: msg("Finds finished or abandoned workspaces and offers to remove them."),
    does: msg(
      "Lists workspaces that are done or abandoned, with uncommitted changes; removes only the ones you pick.",
    ),
  },
  {
    id: "security-check",
    mascot: "N1",
    name: msg("Security check"),
    line: msg("Looks at merged changes for leaked secrets and risky code."),
    does: msg("Checks them for leaked secrets, injection, missing auth and unsafe defaults."),
  },
  {
    id: "release",
    mascot: "D1",
    name: msg("Release readiness"),
    line: msg("Tracks what’s blocking the next release."),
    does: msg(
      "Keeps a short readiness list: failing checks, pull requests waiting for review, open blockers.",
    ),
  },
  {
    id: "release-notes",
    mascot: "E1",
    name: msg("Release notes"),
    line: msg("Drafts the next release’s notes from merged pull requests."),
    does: msg("Drafts release notes for users in three groups: new, fixed, changed."),
  },
  {
    id: "ci-failures",
    mascot: "G1",
    name: msg("CI failures"),
    line: msg("Explains failed checks and keeps a list of flaky ones."),
    does: msg(
      "Tells flaky checks from real failures, explains each failure, and keeps a list of flaky checks.",
    ),
  },
  {
    id: "deploy-watch",
    mascot: "I1",
    name: msg("Deploy watch"),
    line: msg("Posts what changed in each deploy and flags failed ones."),
    does: msg("Summarizes each deploy from the pull requests it shipped, and flags failed ones."),
  },
  {
    id: "support",
    mascot: "A1",
    name: msg("Support triage"),
    line: msg("Keeps a list of questions nobody has answered."),
    does: msg(
      "Lists unanswered questions with links, and notes which already have a Linear issue.",
    ),
  },
  {
    id: "feedback",
    mascot: "F1",
    name: msg("Feedback digest"),
    line: msg("Turns feedback into a weekly list of themes."),
    does: msg(
      "Groups feedback into themes with quotes and counts, and links existing Linear issues.",
    ),
  },
  {
    id: "bug-intake",
    mascot: "Q1",
    name: msg("Bug report intake"),
    line: msg("Turns bug reports in Slack into tracked issues with repro steps."),
    does: msg(
      "Drafts a Linear issue with repro steps for each bug report; files it once approved.",
    ),
  },
  {
    id: "issue-triage",
    mascot: "R3",
    name: msg("GitHub issue triage"),
    line: msg("Labels new issues, finds duplicates and asks for missing details."),
    does: msg("Proposes labels and duplicates, and lists missing details, for each new issue."),
  },
  {
    id: "briefing",
    mascot: "G1",
    name: msg("Project briefing"),
    line: msg("A weekly brief on the projects you pick."),
    does: msg("Writes what changed, what’s blocked and what needs a decision."),
  },
  {
    id: "docs-upkeep",
    mascot: "L2",
    name: msg("Docs upkeep"),
    line: msg("Flags docs that no longer match merged code."),
    does: msg(
      "Lists docs pages that no longer match what merged, with the line that is now wrong.",
    ),
  },
  {
    id: "spec-drafts",
    mascot: "T1",
    name: msg("Spec drafting"),
    line: msg("Turns a discussion into a short spec you can share."),
    does: msg("Drafts a one-page spec: problem, decision, scope, open questions."),
  },
  {
    id: "backlog-cleanup",
    mascot: "P3",
    name: msg("Backlog cleanup"),
    line: msg("Finds stale, duplicate and unowned issues."),
    does: msg("Lists stale issues, likely duplicates and issues with no owner."),
  },
  {
    id: "incident-notes",
    mascot: "H2",
    name: msg("Incident notes"),
    line: msg("Keeps a timeline in an incident channel and drafts the write-up."),
    does: msg("Keeps a timestamped timeline, then drafts a blameless write-up."),
  },
  {
    id: "oncall-handoff",
    mascot: "B1",
    name: msg("On-call handoff"),
    line: msg("A weekly summary of alerts, incidents and open follow-ups."),
    does: msg("Summarizes the week’s alerts and incidents, and lists open follow-ups."),
  },
  {
    id: "followup",
    mascot: "E1",
    name: msg("Replies you owe"),
    line: msg("Reminds you of replies you still owe."),
    does: msg("Finds questions to you with no reply, and things you said you’d do."),
  },
  {
    id: "standup",
    mascot: "O1",
    name: msg("Daily standup notes"),
    line: msg("What you and your agents did yesterday, and what’s next."),
    does: msg("Writes yesterday’s notes and today’s plan."),
  },
  {
    id: "email-digest",
    mascot: "I1",
    name: msg("Email digest"),
    line: msg("Twice a day, the emails that need a reply from you."),
    does: msg("Lists emails that need a reply from you, newest first. Never sends email."),
  },
  {
    id: "meeting-prep",
    mascot: "S2",
    name: msg("Meeting prep"),
    line: msg("Before each meeting, the issues, pull requests and docs it’s about."),
    does: msg("Before each meeting, lists the issues, pull requests and docs it is about."),
  },
] as const;
