import * as Digest from "effect/crypto/Digest";
import * as Hex from "effect/encoding/Hex";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

const encode = Schema.encodeSync(Schema.fromJsonString(Schema.Array(Schema.String)));
export const makeCollaborationId = Effect.gen(function* () {
  const digest = yield* Digest.Digest;
  return (...parts: readonly string[]) =>
    digest
      .digest(Digest.sha256, new TextEncoder().encode(encode(parts)))
      .pipe(Effect.map(Hex.encode));
});
