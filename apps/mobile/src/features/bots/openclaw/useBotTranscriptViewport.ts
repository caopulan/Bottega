import { useEffect, useState, type ComponentRef, type RefObject } from "react";
import type { NativeScrollEvent, ScrollView, View } from "react-native";

function createViewport(scroll: RefObject<ComponentRef<typeof ScrollView> | null>) {
  type Tile = { visible: () => void; top: number | null; height: number; measuring: boolean };
  const media = new Map<ComponentRef<typeof View>, Tile>();
  const messages = new Map<string, Set<ComponentRef<typeof View>>>();
  let frame: number | null = null;
  let top = 0;
  let height = 0;
  let contentHeight: number | null = null;
  let revision = 0;
  const enter = (view: ComponentRef<typeof View>, tile: Tile) => {
    if (
      tile.top === null ||
      !height ||
      tile.top + tile.height < top - 120 ||
      tile.top > top + height + 120 ||
      media.get(view) !== tile
    )
      return;
    media.delete(view);
    tile.visible();
  };
  const schedule = () => {
    if (frame !== null || !media.size || !scroll.current) return;
    frame = requestAnimationFrame(() => {
      frame = null;
      const host = scroll.current;
      const inner = host?.getInnerViewRef();
      if (!host || !inner) return;
      if (!height)
        host.measureInWindow((_x, _y, _w, h) => {
          if (h > 0 && !height) {
            height = h;
            schedule();
          }
        });
      for (const [view, tile] of media) {
        if (tile.top !== null) {
          enter(view, tile);
          continue;
        }
        if (tile.measuring) continue;
        tile.measuring = true;
        const layoutRevision = revision;
        view.measureLayout(
          inner,
          (_x, y, _w, h) => {
            tile.measuring = false;
            if (layoutRevision !== revision) {
              schedule();
              return;
            }
            if (h <= 0) return;
            tile.top = y;
            tile.height = h;
            enter(view, tile);
          },
          () => {
            tile.measuring = false;
          },
        );
      }
    });
  };
  return {
    refresh() {
      revision++;
      for (const tile of media.values()) tile.top = null;
      schedule();
    },
    onScroll(event: NativeScrollEvent) {
      const sameLayout =
        height === event.layoutMeasurement.height && contentHeight === event.contentSize.height;
      top = event.contentOffset.y;
      height = event.layoutMeasurement.height;
      contentHeight = event.contentSize.height;
      schedule();
      // Resizing the viewport changes the distance to the bottom without the reader scrolling away.
      return sameLayout ? contentHeight - height - top < 80 : null;
    },
    observe(view: ComponentRef<typeof View>, visible: () => void) {
      media.set(view, { visible, top: null, height: 0, measuring: false });
      schedule();
      return () => {
        media.delete(view);
      };
    },
    message(id: string, view: ComponentRef<typeof View>) {
      const group = messages.get(id) ?? new Set<ComponentRef<typeof View>>();
      group.add(view);
      messages.set(id, group);
      return () => {
        group.delete(view);
        if (!group.size) messages.delete(id);
      };
    },
    reveal(id: string) {
      const view = messages.get(id)?.values().next().value;
      const host = scroll.current;
      const inner = host?.getInnerViewRef();
      if (host && view && inner)
        view.measureLayout(inner, (_x, y) =>
          host.scrollTo({ y: Math.max(0, y - 8), animated: true }),
        );
    },
    dispose() {
      if (frame !== null) cancelAnimationFrame(frame);
      frame = null;
      media.clear();
      messages.clear();
    },
  };
}

export type BotTranscriptViewport = ReturnType<typeof createViewport>;

export function useBotTranscriptViewport(
  scroll: RefObject<ComponentRef<typeof ScrollView> | null>,
) {
  const [viewport] = useState(() => createViewport(scroll));
  // oxlint-disable-next-line bottega/no-unreasoned-state-sync -- release measurements when the conversation scroll host unmounts
  useEffect(() => () => viewport.dispose(), [viewport]);
  return viewport;
}
