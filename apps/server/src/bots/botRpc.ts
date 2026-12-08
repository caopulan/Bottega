import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Stream from "effect/Stream";

export function optionalRpc<S, Failure>(
  service: Option.Option<S>,
  mapError: (error: unknown) => Failure,
) {
  const available = Option.isSome(service);
  const get = Effect.fromOption(service);
  return {
    available,
    stream: <A, E>(read: (service: S) => Stream.Stream<A, E>) =>
      Stream.unwrap(get.pipe(Effect.map(read))).pipe(Stream.mapError(mapError)),
    command: <A, E, R>(run: (service: S) => Effect.Effect<A, E, R>) =>
      Effect.flatMap(get, run).pipe(Effect.mapError(mapError)),
  };
}
