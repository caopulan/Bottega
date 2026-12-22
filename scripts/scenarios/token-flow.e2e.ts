import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import { expect } from "e2e";
import { BOTTEGA_HOME } from "../e2e.config.ts";
import { runPromise, test, WEB } from "./t3.ts";

const collector = `
if (process.argv[2] === "--version") {
  console.log("0.2.98");
  process.exit(0);
}
const request = await new Promise(resolve => process.stdin.once("data", data => resolve(JSON.parse(data))));
const scannedAt = new Date(Math.floor(Date.now()/60000)*60000).toISOString();
const totals = { total_tokens:"3281130", input_tokens:"3221010",cached_input_tokens:"2190288",output_tokens:"60120",reasoning_output_tokens:"0",total_cost_usd:"3.725067",unpriced_buckets:"0" };
let result = {};
if (request.action === "state") result = {config:{deviceName:"Scenario"},summary:{scannedAt},background:null};
if (request.action === "dashboard") {
  const api = new URL(request.params.path, "https://tokenflow.local");
  const end = Date.parse(api.searchParams.get("to"));
  const days = Array.from({length:30},(_,i)=>({
    date:new Date(end-(29-i)*86400000).toISOString().slice(0,10),
    total_tokens:String(93471+(i%7)*5600+(i===29?1000:0)),total_cost_usd:i===29?"0.245067":"0.12"
  }));
  if (api.pathname.endsWith("/summary")) result = {totals,models:[{agent:"codex",model:"gpt-5.4",...totals}],devices:[{device_name:"Scenario",...totals}]};
  if (api.pathname.endsWith("/heatmap")) result = {days};
  if (api.pathname.endsWith("/hourly")) result = {hours:days.map((day,i)=>({...day,hour:day.date+"T"+String(10+i%10)}))};
}
if (request.action === "session-usage") result = {agent:"codex",scannedAt,skippedLogs:0,sessions:
  ["Cache invalidation","Device names","Account settings"].map((title,i)=>({
    title,projectPath:i===2 ? "/work/Mobile" : "/work/Collector",sessionId:"codex-"+i,models:["gpt-5.4"],lastUsedAt:scannedAt,
    totalTokens:[2500000,600000,181130][i],cachedInputTokens:[1800000,300000,90288][i],outputTokens:20040,costUsd:["2.7","0.8","0.225067"][i],unpricedTokens:0
  }))};
console.log(JSON.stringify({type:"result",result}));
`;

test(
  "Token Flow drills from a project into just its Codex sessions",
  WEB,
  async ({ t3, app, screen, browser }) => {
    await t3.project("demo");
    await runPromise(
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const dir =
          BOTTEGA_HOME + "/userdata/token-flow-cli/node_modules/@renaissancemind/tokenflow/dist";
        yield* fs.makeDirectory(dir, { recursive: true });
        yield* fs.writeFileString(dir + "/cli.js", "(async () => {" + collector + "})();");
      }),
    );
    await t3.open("/usage?tab=tokenFlow");
    const setup = screen.getByText("Set up Token Flow", { exact: true });
    await setup.waitFor();
    await app.screenshot("token-flow-setup");
    await setup.tap();
    const enable = screen.getByRole("button", "Enable Token Flow", { exact: true });
    await enable.waitFor();
    await screen.getByRole("button", "Sign in to Token Flow", { exact: true }).waitFor();
    await app.screenshot("token-flow-settings");
    await enable.tap();
    await screen.getByText("Local only", { exact: false }).waitFor();
    await expect(screen.getByRole("button", "Scan this device", { exact: true })).toBeVisible();
    await expect(
      screen.getByRole("button", "Connect this device only", { exact: true }),
    ).toBeVisible();
    await app.screenshot("token-flow-enabled");
    await screen.getByText("Open dashboard", { exact: true }).tap();
    await screen.getByText("gpt-5.4", { exact: true }).waitFor();
    await expect(screen.getByText("Sync now", { exact: true })).not.toBeVisible();
    await screen.getByRole("button", "All devices", { exact: true }).tap();
    await expect(screen.getByRole("menuitemcheckbox", "Scenario", { exact: false })).toBeVisible();
    await screen.getByRole("menuitemcheckbox", "Scenario", { exact: false }).tap();
    await screen.getByRole("button", "All devices", { exact: true }).tap();
    await screen.getByRole("button", "Refresh usage", { exact: true }).tap();
    const dashboard = browser.frameLocator('iframe[title="Token Flow"]');
    await expect(dashboard.locator("#totalTokens")).toHaveAttribute("title", "3,281,130");
    await expect(dashboard.locator("#dailyTrend canvas")).toBeVisible();
    await expect(dashboard.locator("#punchCard canvas")).toBeVisible();
    await app.screenshot("token-flow-overview");
    await dashboard.locator("#activityViewWeekly").tap();
    await expect(dashboard.locator("#activityViewWeekly")).toHaveAttribute("aria-pressed", "true");
    await dashboard.locator("#modelShareViewPie").tap();
    await expect(dashboard.locator("#modelShareViewPie")).toHaveAttribute("aria-pressed", "true");
    await screen.getByRole("button", "Projects", { exact: true }).tap();
    await screen.getByText("Collector", { exact: true }).tap();
    await screen.getByText("Cache invalidation", { exact: true }).waitFor();
    await expect(screen.getByText("Device names", { exact: true })).toBeVisible();
    await expect(screen.getByText("Account settings", { exact: true })).not.toBeVisible();
    await expect(screen.getByText("3,100,000", { exact: true })).toBeVisible();
    await app.screenshot("token-flow-sessions");
    await screen.getByText("All projects", { exact: true }).tap();
    await screen.getByText("Mobile", { exact: true }).waitFor();
    await screen.getByText("Settings", { exact: true }).tap();
    await screen.getByRole("button", "Disable integration", { exact: true }).tap();
    await enable.waitFor();
    await screen.getByRole("button", "Remove CLI", { exact: true }).tap();
    await screen.getByRole("alertdialog").getByRole("button", "Confirm", { exact: true }).tap();
    await expect(screen.getByText("Remove CLI", { exact: true })).not.toBeVisible();
  },
);
