import { useAtomMount, useAtomValue } from "@effect/atom-react";
import { threadKey } from "@renaissancemind/client-runtime/state/entities";
import type { ScopedThreadRef } from "@renaissancemind/contracts";
import { useDeferredValue } from "react";

import { useAppForeground } from "../../lib/appState";
import { recentThreadRefsAtom } from "../../state/recent-thread-subscriptions";
import { environmentThreads } from "../../state/threads";

function SyncThread({ target }: { readonly target: ScopedThreadRef }) {
  useAtomMount(environmentThreads.stateAtom(target.environmentId, target.threadId));
  return null;
}

function ForegroundThreads() {
  const threads = useAtomValue(recentThreadRefsAtom);
  const deferred = useDeferredValue(threads);
  return deferred.map((target) => <SyncThread key={threadKey(target)} target={target} />);
}

export function RecentThreadSync() {
  return useAppForeground() ? <ForegroundThreads /> : null;
}
