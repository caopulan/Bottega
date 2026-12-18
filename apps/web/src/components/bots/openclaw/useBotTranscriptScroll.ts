import {
  INITIAL_THREAD_HISTORY_AUTO_LOAD_STATE,
  transitionThreadHistoryAutoLoad,
  type ThreadHistoryAutoLoadState,
} from "@renaissancemind/client-runtime/state/threads";
import {
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
  type RefObject,
  type UIEvent,
  type WheelEvent,
} from "react";

import { observeResize } from "~/lib/observeResize";

interface PrependAnchor {
  readonly id: string | null;
  readonly offsetTop: number;
  readonly scrollHeight: number;
  readonly scrollTop: number;
}

export function useBotTranscriptScroll(options: {
  readonly scrollRef: RefObject<HTMLDivElement | null>;
  readonly contentRef: RefObject<HTMLDivElement | null>;
  readonly scopeKey: string;
  readonly hasData: boolean;
  readonly hasMore: boolean;
  readonly loadingEarlier: boolean;
  readonly historyError: string | null;
  readonly leadingItemId: string | null;
  readonly onLoadEarlier: () => void;
}) {
  const { scrollRef, contentRef } = options;
  const followingRef = useRef(true);
  const initializedRef = useRef(false);
  const activeScopeRef = useRef(options.scopeKey);
  const lastLayoutLeadingIdRef = useRef<string | null>(null);
  const lastScrollTopRef = useRef(0);
  const prependAnchorRef = useRef<PrependAnchor | null>(null);
  const historyAutoLoadRef = useRef<ThreadHistoryAutoLoadState>(
    INITIAL_THREAD_HISTORY_AUTO_LOAD_STATE,
  );
  const settleFrameRef = useRef<number | null>(null);
  const [atLatest, setAtLatest] = useState(true);
  const { scopeKey, hasData, hasMore, loadingEarlier, historyError, leadingItemId, onLoadEarlier } =
    options;

  const capturePrependAnchor = () => {
    const scrollEl = scrollRef.current;
    if (!scrollEl) return;
    if (scrollEl.scrollHeight <= scrollEl.clientHeight + 32 && followingRef.current) {
      prependAnchorRef.current = null;
      return;
    }
    followingRef.current = false;
    setAtLatest(false);
    const scrollRect = scrollEl.getBoundingClientRect();
    const nodes = scrollEl.querySelectorAll<HTMLElement>("[data-bot-anchor]");
    let pickedId: string | null = null;
    let pickedOffset = 0;
    for (const node of nodes) {
      const rect = node.getBoundingClientRect();
      if (rect.height > 0 && rect.bottom > scrollRect.top + 1) {
        pickedId = node.dataset.botAnchor ?? null;
        pickedOffset = rect.top - scrollRect.top;
        break;
      }
    }
    prependAnchorRef.current = {
      id: pickedId,
      offsetTop: pickedOffset,
      scrollHeight: scrollEl.scrollHeight,
      scrollTop: scrollEl.scrollTop,
    };
  };

  const runAutoLoad = (type: "scroll" | "intent-up" | "sync" | "layout-settled") => {
    const scrollEl = scrollRef.current;
    if (!scrollEl || !options.hasData) return;
    if (!options.hasMore && historyAutoLoadRef.current.phase === "idle") return;
    const next = transitionThreadHistoryAutoLoad(historyAutoLoadRef.current, {
      type,
      viewport: {
        scrollOffset: scrollEl.scrollTop,
        viewportSize: scrollEl.clientHeight,
        contentSize: scrollEl.scrollHeight,
        timestampMs: Date.now(),
        suppressed: !initializedRef.current,
      },
      boundary: {
        hasMoreHistory: options.hasMore,
        loading: options.loadingEarlier,
        error: options.historyError,
        leadingItemId: options.leadingItemId,
        gaps: [],
      },
    });
    historyAutoLoadRef.current = next.state;
    if (next.effect?.type === "load" && next.effect.target.kind === "top") {
      followingRef.current = false;
      setAtLatest(false);
      options.onLoadEarlier();
    }
  };

  const syncBoundary = useEffectEvent(
    (
      _scopeKey: string,
      _hasData: boolean,
      _hasMore: boolean,
      _loadingEarlier: boolean,
      _historyError: string | null,
      _leadingItemId: string | null,
    ) => {
      runAutoLoad("sync");
      if (historyAutoLoadRef.current.phase === "settling") {
        if (settleFrameRef.current !== null) {
          window.cancelAnimationFrame(settleFrameRef.current);
        }
        settleFrameRef.current = window.requestAnimationFrame(() => {
          settleFrameRef.current = null;
          if (historyAutoLoadRef.current.phase === "settling") {
            runAutoLoad("layout-settled");
          }
        });
      } else if (settleFrameRef.current !== null) {
        window.cancelAnimationFrame(settleFrameRef.current);
        settleFrameRef.current = null;
      }
      const scrollEl = scrollRef.current;
      if (
        scrollEl &&
        initializedRef.current &&
        options.hasData &&
        options.hasMore &&
        !options.loadingEarlier &&
        options.historyError === null &&
        historyAutoLoadRef.current.phase === "idle" &&
        scrollEl.clientHeight > 0 &&
        scrollEl.scrollHeight <= scrollEl.clientHeight + 32
      ) {
        onLoadEarlier();
      }
    },
  );

  // oxlint-disable-next-line bottega/no-unreasoned-state-sync -- restore exact visible message position before paint when prepending earlier history or first mounting
  useLayoutEffect(() => {
    if (activeScopeRef.current !== scopeKey) {
      activeScopeRef.current = scopeKey;
      initializedRef.current = false;
      followingRef.current = true;
      prependAnchorRef.current = null;
      lastLayoutLeadingIdRef.current = null;
      lastScrollTopRef.current = 0;
      if (settleFrameRef.current !== null) {
        window.cancelAnimationFrame(settleFrameRef.current);
        settleFrameRef.current = null;
      }
      historyAutoLoadRef.current = INITIAL_THREAD_HISTORY_AUTO_LOAD_STATE;
    }
    lastLayoutLeadingIdRef.current = leadingItemId;
    const scrollEl = scrollRef.current;
    if (!scrollEl) return;
    if (prependAnchorRef.current !== null && !loadingEarlier) {
      const anchor = prependAnchorRef.current;
      prependAnchorRef.current = null;
      const anchorNode = anchor.id
        ? scrollEl.querySelector<HTMLElement>('[data-bot-anchor="' + CSS.escape(anchor.id) + '"]')
        : null;
      if (anchorNode) {
        const currentOffset =
          anchorNode.getBoundingClientRect().top - scrollEl.getBoundingClientRect().top;
        const delta = currentOffset - anchor.offsetTop;
        if (Math.abs(delta) > 0.5) {
          scrollEl.scrollTop += delta;
        }
      } else {
        const heightDelta = scrollEl.scrollHeight - anchor.scrollHeight;
        if (heightDelta > 0) {
          scrollEl.scrollTop = anchor.scrollTop + heightDelta;
        }
      }
      lastScrollTopRef.current = scrollEl.scrollTop;
      initializedRef.current = true;
      return;
    }
    if (hasData && !initializedRef.current) {
      scrollEl.scrollTop = scrollEl.scrollHeight;
      lastScrollTopRef.current = scrollEl.scrollTop;
      initializedRef.current = true;
    }
  }, [scrollRef, scopeKey, hasData, leadingItemId, loadingEarlier]);

  // oxlint-disable-next-line bottega/no-unreasoned-state-sync -- keep the live transcript pinned to its tail while the reader follows it
  useLayoutEffect(() => {
    const scrollEl = scrollRef.current;
    const contentEl = contentRef.current;
    if (!scrollEl || !contentEl) return;
    const follow = () => {
      if (followingRef.current && prependAnchorRef.current === null) {
        scrollEl.scrollTop = scrollEl.scrollHeight;
        lastScrollTopRef.current = scrollEl.scrollTop;
      }
    };
    return observeResize(contentEl, follow);
  }, [scrollRef, contentRef]);

  // oxlint-disable-next-line bottega/no-unreasoned-state-sync -- synchronize the imperative scroll history auto-loader with pagination state changes
  useEffect(() => {
    syncBoundary(scopeKey, hasData, hasMore, loadingEarlier, historyError, leadingItemId);
  }, [scopeKey, hasData, hasMore, loadingEarlier, historyError, leadingItemId]);

  // oxlint-disable-next-line bottega/no-unreasoned-state-sync -- cancel pending animation frame on unmount
  useEffect(
    () => () => {
      if (settleFrameRef.current !== null) {
        window.cancelAnimationFrame(settleFrameRef.current);
        settleFrameRef.current = null;
      }
    },
    [],
  );

  const onScroll = (event: UIEvent<HTMLDivElement>) => {
    const el = event.currentTarget;
    const prevTop = lastScrollTopRef.current;
    const currentTop = el.scrollTop;
    lastScrollTopRef.current = currentTop;
    const distanceFromBottom = el.scrollHeight - el.clientHeight - currentTop;
    if (currentTop < prevTop - 1) {
      if (distanceFromBottom >= 24) {
        followingRef.current = false;
      }
    } else if (
      distanceFromBottom < 80 &&
      (historyAutoLoadRef.current.phase === "idle" ||
        historyAutoLoadRef.current.phase === "paused-error")
    ) {
      followingRef.current = true;
    }
    setAtLatest(followingRef.current);
    runAutoLoad("scroll");
  };

  const onWheel = (event: WheelEvent<HTMLDivElement>) => {
    if (
      event.deltaY < 0 &&
      event.currentTarget.scrollTop <= 4 &&
      options.hasMore &&
      !options.loadingEarlier
    ) {
      runAutoLoad("intent-up");
    }
  };

  const scrollToEnd = (animated = false) => {
    followingRef.current = true;
    prependAnchorRef.current = null;
    setAtLatest(true);
    const el = scrollRef.current;
    if (!el) return;
    if (animated && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
    } else {
      el.scrollTop = el.scrollHeight;
    }
    lastScrollTopRef.current = el.scrollTop;
  };

  const stopFollowing = () => {
    followingRef.current = false;
    setAtLatest(false);
  };

  return {
    atLatest,
    showScrollToEnd: options.hasData && !atLatest,
    capturePrependAnchor,
    onScroll,
    onWheel,
    scrollToEnd,
    stopFollowing,
  };
}
