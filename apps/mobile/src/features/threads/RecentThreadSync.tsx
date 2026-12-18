import { useAtomMount, useAtomValue } from "@effect/atom-react";
import { threadKey } from "@renaissancemind/client-runtime/state/entities";
import type { ScopedThreadRef } from "@renaissancemind/contracts";
import { useDeferredValue, useState } from "react";

import { useAppForeground } from "../../lib/appState";
import { useDeadlinePassed } from "../../lib/clock";
import { recentThreadRefsAtom } from "../../state/recent-thread-subscriptions";
import { environmentThreads } from "../../state/threads";

// Let the active thread or Bot chat finish syncing before mounting background preloads.
const RECENT_THREAD_SYNC_SETTLE_MS = 1_500;

function SyncThread({ target }: { readonly target: ScopedThreadRef }) {
  useAtomMount(environmentThreads.stateAtom(target.environmentId, target.threadId));
  return null;
}

function ForegroundThreads() {
  const threads = useAtomValue(recentThreadRefsAtom);
  const deferred = useDeferredValue(threads);
  const hasThreads = deferred.length > 0;
  // Defer background preloads after foregrounding or reconnecting so active chats sync first.
  const [readyAt, setReadyAt] = useState<number | null>(() =>
    hasThreads ? Date.now() + RECENT_THREAD_SYNC_SETTLE_MS : null,
  );
  if (hasThreads !== (readyAt !== null)) {
    // oxlint-disable-next-line react/purity -- Captures transition time once when background preload targets appear.
    setReadyAt(hasThreads ? Date.now() + RECENT_THREAD_SYNC_SETTLE_MS : null);
  }
  const ready = useDeadlinePassed(readyAt);
  if (!hasThreads || !ready) return null;
  return deferred.map((target) => <SyncThread key={threadKey(target)} target={target} />);
}

export function RecentThreadSync() {
  return useAppForeground() ? <ForegroundThreads /> : null;
}
