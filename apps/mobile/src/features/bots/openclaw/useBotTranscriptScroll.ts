import {
  INITIAL_THREAD_HISTORY_AUTO_LOAD_STATE,
  transitionThreadHistoryAutoLoad,
  type ThreadHistoryAutoLoadState,
} from "@renaissancemind/client-runtime/state/threads";
import {
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  type ComponentRef,
  type RefObject,
} from "react";
import type {
  LayoutChangeEvent,
  NativeScrollEvent,
  NativeSyntheticEvent,
  ScrollView,
} from "react-native";

import type { BotTranscriptViewport } from "./useBotTranscriptViewport";

export function useBotTranscriptScroll(options: {
  readonly scrollRef: RefObject<ComponentRef<typeof ScrollView> | null>;
  readonly viewport: BotTranscriptViewport;
  readonly scopeKey: string;
  readonly hasData: boolean;
  readonly hasMore: boolean;
  readonly loadingEarlier: boolean;
  readonly historyError: string | null;
  readonly leadingItemId: string | null;
  readonly onLoadEarlier: () => void;
}) {
  const {
    scrollRef,
    viewport,
    scopeKey,
    hasData,
    hasMore,
    loadingEarlier,
    historyError,
    leadingItemId,
  } = options;
  const atEndRef = useRef(true);
  const [atLatest, setAtLatest] = useState(true);
  const activeScopeRef = useRef(scopeKey);
  const isDraggingRef = useRef(false);
  const hasInitializedScrollRef = useRef(false);
  const pendingHistoryPrependRef = useRef(false);
  const contentInsetsRef = useRef({ top: 0, bottom: 0 });
  const scrollMetricsRef = useRef({ scrollOffset: 0, viewportSize: 0, contentSize: 0 });
  const historyAutoLoadRef = useRef<ThreadHistoryAutoLoadState>(
    INITIAL_THREAD_HISTORY_AUTO_LOAD_STATE,
  );
  const settleFrameRef = useRef<number | null>(null);
  const settleFollowupFrameRef = useRef<number | null>(null);

  const cancelSettleFrame = () => {
    if (settleFrameRef.current !== null) {
      cancelAnimationFrame(settleFrameRef.current);
      settleFrameRef.current = null;
    }
    if (settleFollowupFrameRef.current !== null) {
      cancelAnimationFrame(settleFollowupFrameRef.current);
      settleFollowupFrameRef.current = null;
    }
  };

  const scheduleSettleFrame = () => {
    cancelSettleFrame();
    settleFrameRef.current = requestAnimationFrame(() => {
      settleFrameRef.current = null;
      settleFollowupFrameRef.current = requestAnimationFrame(() => {
        settleFollowupFrameRef.current = null;
        if (historyAutoLoadRef.current.phase === "settling") {
          runAutoLoad("layout-settled");
        }
      });
    });
  };

  const markHistoryPrepend = () => {
    pendingHistoryPrependRef.current = true;
    const metrics = scrollMetricsRef.current;
    if (metrics.viewportSize > 0 && metrics.contentSize > metrics.viewportSize + 32) {
      atEndRef.current = false;
      setAtLatest(false);
    }
  };

  const runAutoLoad = (
    type: "scroll" | "intent-up" | "sync" | "layout-settled",
    explicitMetrics?: { scrollOffset: number; viewportSize: number; contentSize: number },
  ) => {
    const metrics = explicitMetrics ?? scrollMetricsRef.current;
    if (!options.hasData) return;
    if (!options.hasMore && historyAutoLoadRef.current.phase === "idle") return;
    const next = transitionThreadHistoryAutoLoad(historyAutoLoadRef.current, {
      type,
      viewport: {
        scrollOffset: metrics.scrollOffset,
        viewportSize: metrics.viewportSize,
        contentSize: metrics.contentSize,
        timestampMs: Date.now(),
        suppressed: !hasInitializedScrollRef.current,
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
      atEndRef.current = false;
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
      if (activeScopeRef.current !== options.scopeKey) {
        activeScopeRef.current = options.scopeKey;
        isDraggingRef.current = false;
        hasInitializedScrollRef.current = false;
        pendingHistoryPrependRef.current = false;
        contentInsetsRef.current = { top: 0, bottom: 0 };
        scrollMetricsRef.current = { scrollOffset: 0, viewportSize: 0, contentSize: 0 };
        cancelSettleFrame();
        atEndRef.current = true;
        setAtLatest(true);
        historyAutoLoadRef.current = INITIAL_THREAD_HISTORY_AUTO_LOAD_STATE;
      }
      runAutoLoad("sync");
      if (historyAutoLoadRef.current.phase === "settling") {
        if (!pendingHistoryPrependRef.current) {
          scheduleSettleFrame();
        }
      } else {
        cancelSettleFrame();
      }
      const metrics = scrollMetricsRef.current;
      if (
        hasInitializedScrollRef.current &&
        options.hasData &&
        options.hasMore &&
        !options.loadingEarlier &&
        options.historyError === null &&
        historyAutoLoadRef.current.phase === "idle" &&
        metrics.viewportSize > 0 &&
        metrics.contentSize > 0 &&
        metrics.contentSize <= metrics.viewportSize + 32
      ) {
        options.onLoadEarlier();
      }
    },
  );

  // oxlint-disable-next-line bottega/no-unreasoned-state-sync -- synchronize the scroll history auto-loader with conversation pagination state
  useEffect(() => {
    syncBoundary(scopeKey, hasData, hasMore, loadingEarlier, historyError, leadingItemId);
  }, [scopeKey, hasData, hasMore, loadingEarlier, historyError, leadingItemId]);

  // oxlint-disable-next-line bottega/no-unreasoned-state-sync -- cancel pending settle animation frames on unmount
  useEffect(
    () => () => {
      if (settleFrameRef.current !== null) {
        cancelAnimationFrame(settleFrameRef.current);
        settleFrameRef.current = null;
      }
      if (settleFollowupFrameRef.current !== null) {
        cancelAnimationFrame(settleFollowupFrameRef.current);
        settleFollowupFrameRef.current = null;
      }
    },
    [],
  );

  const onLayout = (event: LayoutChangeEvent) => {
    viewport.refresh();
    const viewportSize = Math.max(
      0,
      event.nativeEvent.layout.height - contentInsetsRef.current.top,
    );
    scrollMetricsRef.current = {
      ...scrollMetricsRef.current,
      viewportSize,
    };
    if (
      atEndRef.current &&
      (historyAutoLoadRef.current.phase === "idle" ||
        historyAutoLoadRef.current.phase === "paused-error")
    ) {
      scrollMetricsRef.current = {
        ...scrollMetricsRef.current,
        scrollOffset: Math.max(0, scrollMetricsRef.current.contentSize - viewportSize),
      };
      scrollRef.current?.scrollToEnd({ animated: false });
    }
  };

  const onScrollBeginDrag = () => {
    isDraggingRef.current = true;
    hasInitializedScrollRef.current = true;
  };

  const onScrollEndDrag = () => {
    isDraggingRef.current = false;
  };

  const onScroll = ({ nativeEvent }: NativeSyntheticEvent<NativeScrollEvent>) => {
    viewport.onScroll(nativeEvent);
    const { contentOffset, contentSize, layoutMeasurement } = nativeEvent;
    const topInset = nativeEvent.contentInset?.top ?? 0;
    const bottomInset = nativeEvent.contentInset?.bottom ?? 0;
    contentInsetsRef.current = { top: topInset, bottom: bottomInset };
    const scrollOffset = contentOffset.y + topInset;
    const previousOffset = scrollMetricsRef.current.scrollOffset;
    const scrollingUp = isDraggingRef.current && scrollOffset < previousOffset - 1;
    const distanceFromBottom =
      contentSize.height + bottomInset - layoutMeasurement.height - contentOffset.y;
    const metrics = {
      scrollOffset,
      viewportSize: Math.max(0, layoutMeasurement.height - topInset),
      contentSize: contentSize.height + bottomInset,
    };
    scrollMetricsRef.current = metrics;

    if (scrollingUp) {
      if (distanceFromBottom >= 24) {
        atEndRef.current = false;
        setAtLatest(false);
      }
    } else if (
      distanceFromBottom < 80 &&
      (historyAutoLoadRef.current.phase === "idle" ||
        historyAutoLoadRef.current.phase === "paused-error")
    ) {
      atEndRef.current = true;
      setAtLatest(true);
    }

    if (!options.hasMore && historyAutoLoadRef.current.phase === "idle") {
      return;
    }
    runAutoLoad(isDraggingRef.current && scrollOffset < -1 ? "intent-up" : "scroll", metrics);
  };

  const onContentSizeChange = (_contentWidth: number, contentHeight: number) => {
    viewport.refresh();
    const previousContentSize = scrollMetricsRef.current.contentSize;
    const totalHeight = contentHeight + contentInsetsRef.current.bottom;
    const historyPrepended = pendingHistoryPrependRef.current;
    const deltaHeight = totalHeight - previousContentSize;
    scrollMetricsRef.current = {
      ...scrollMetricsRef.current,
      contentSize: totalHeight,
      ...(historyPrepended && deltaHeight > 0
        ? { scrollOffset: scrollMetricsRef.current.scrollOffset + deltaHeight }
        : {}),
    };
    if (!options.hasData) return;

    if (historyPrepended) {
      pendingHistoryPrependRef.current = false;
      if (historyAutoLoadRef.current.phase === "settling") {
        scheduleSettleFrame();
      }
      if (
        atEndRef.current &&
        scrollMetricsRef.current.viewportSize > 0 &&
        totalHeight <= scrollMetricsRef.current.viewportSize + 32
      ) {
        scrollRef.current?.scrollToEnd({ animated: false });
      } else {
        atEndRef.current = false;
        setAtLatest(false);
      }
      hasInitializedScrollRef.current = true;
      return;
    }

    if (historyAutoLoadRef.current.phase === "settling") {
      scheduleSettleFrame();
    }

    if (
      atEndRef.current &&
      (historyAutoLoadRef.current.phase === "idle" ||
        historyAutoLoadRef.current.phase === "paused-error")
    ) {
      scrollMetricsRef.current = {
        ...scrollMetricsRef.current,
        scrollOffset: Math.max(0, totalHeight - scrollMetricsRef.current.viewportSize),
      };
      scrollRef.current?.scrollToEnd({ animated: false });
    }
    hasInitializedScrollRef.current = true;
  };

  const scrollToEnd = (animated = false) => {
    pendingHistoryPrependRef.current = false;
    atEndRef.current = true;
    setAtLatest(true);
    scrollRef.current?.scrollToEnd({ animated });
  };

  const stopFollowing = () => {
    atEndRef.current = false;
    setAtLatest(false);
  };

  return {
    atLatest,
    showScrollToEnd: options.hasData && !atLatest,
    markHistoryPrepend,
    onLayout,
    onScrollBeginDrag,
    onScrollEndDrag,
    onScroll,
    onContentSizeChange,
    scrollToEnd,
    stopFollowing,
  };
}
