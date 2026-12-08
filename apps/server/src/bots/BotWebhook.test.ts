// @effect-diagnostics-next-line nodeBuiltinImport:off -- The test signs independent GitHub-compatible inputs with Node's native crypto implementation.
import * as NodeCrypto from "node:crypto";
import * as PlatformCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, it } from "@effect/vitest";
import { ProjectId } from "@renaissancemind/contracts";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Redacted from "effect/Redacted";
import * as SecretStore from "../auth/ServerSecretStore.ts";
import * as ServerConfig from "../config.ts";
import * as Sqlite from "../persistence/Sqlite.ts";
import * as Settings from "../serverSettings.ts";
import * as Store from "./BotStore.ts";
import * as WorkspaceTest from "./testWorkspaceLayer.ts";
import * as Webhook from "./BotWebhook.ts";
import { installationJwt } from "./GitHubInstallation.ts";

it("signs a short-lived installation JWT with the specified app key", () => {
  const { publicKey, privateKey } = NodeCrypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
  const instant = 1_800_000_000_000;
  const token = Redacted.value(
    installationJwt("293", privateKey.export({ type: "pkcs8", format: "pem" }).toString(), instant),
  );
  const [head, claims, signature] = token.split(".");
  assert.isTrue(
    NodeCrypto.verify(
      "RSA-SHA256",
      Buffer.from(head + "." + claims),
      publicKey,
      Buffer.from(signature!, "base64url"),
    ),
  );
  assert.deepEqual(JSON.parse(Buffer.from(claims!, "base64url").toString()), {
    iss: "293",
    iat: instant / 1000 - 60,
    exp: instant / 1000 + 480,
  });
});
const layer = Layer.merge(
  Store.layer.pipe(
    Layer.provide(WorkspaceTest.layer),
    Layer.provideMerge(Layer.merge(Sqlite.layerMemory, Settings.layerTest())),
  ),
  SecretStore.layer.pipe(
    Layer.provide(ServerConfig.layerTest(process.cwd(), { prefix: "bot-webhook-" })),
  ),
).pipe(Layer.provide(Layer.merge(NodeServices.layer, PlatformCrypto.layer)));
it.effect(
  "verifies the original signed bytes and records a delivery exactly once across receivers",
  () =>
    Effect.gen(function* () {
      const store = yield* Store.BotStore,
        secrets = yield* SecretStore.ServerSecretStore,
        projectId = ProjectId.make("project");
      yield* store.save({
        botId: "review",
        name: "Review",
        projectIds: [projectId],
        expectedRevision: 0,
        purpose: "",
        modelSelection: null,
        runtimeMode: "approval-required",
        lifecycle: "active",
        pinned: false,
      });
      yield* store.sql`INSERT INTO bot_github_bindings (id,bot_id,project_id,repo_id,repository,app_id,app_slug,installation_id,hook_token,started_at,cursor)
   VALUES('binding','review',${projectId},'7','example/source','8','review-app','9','endpoint','start','start')`;
      const key = yield* secrets.getOrCreateRandom(Webhook.hookKey("binding"), 32);
      const signed = (text: string) => {
        const body = new TextEncoder().encode(text);
        return {
          body,
          headers: {
            "x-github-event": "pull_request",
            "x-github-delivery": "test-delivery",
            "x-hub-signature-256":
              "sha256=" +
              NodeCrypto.createHmac("sha256", Buffer.from(key).toString("hex"))
                .update(body)
                .digest("hex"),
          },
        };
      };
      const call = signed(
        '{"installation":{"id":9},"repository":{"id":7},"number":1,"action":"opened"}',
      );
      const address = Webhook.hookPrefix + "binding";
      const first = yield* Webhook.make;
      assert.equal(yield* first(address, "endpoint", call.body, call.headers), "accepted");
      const recovered = yield* Webhook.make;
      assert.equal(yield* recovered(address, "endpoint", call.body, call.headers), "duplicate");
      const other = signed(
        '{"installation":{"id":9},"repository":{"id":8},"number":1,"action":"opened"}',
      );
      assert.equal(
        (yield* Effect.flip(recovered(address, "endpoint", other.body, other.headers)))._tag,
        "BotGitHubError",
      );
      assert.equal(
        (yield* Effect.flip(recovered(address, "endpoint", other.body, call.headers)))._tag,
        "BotGitHubError",
      );
      const rows = yield* store.sql<{
        number: number;
        processed: number;
      }>`SELECT number,processed FROM bot_github_deliveries`;
      assert.deepEqual(rows, [{ number: 1, processed: 0 }]);
      assert.lengthOf(yield* store.sql`SELECT id FROM bot_items`, 0);
    }).pipe(Effect.provide(layer)),
);
