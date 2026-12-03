/** A chord or a pointer gesture consumes the whole press, even if Command stays down. */
export function installTaskOverviewHold(
  modifier: "Meta" | "Control",
  canOpen: () => boolean,
  onHold: () => () => void,
): () => void {
  let timer: number | undefined;
  let releaseOverview: (() => void) | undefined;
  const down = new Set<string>();
  const cancel = () => {
    window.clearTimeout(timer);
    timer = undefined;
  };
  const reset = () => {
    cancel();
    down.clear();
    const release = releaseOverview;
    releaseOverview = undefined;
    release?.();
  };
  const onKeyDown = (event: KeyboardEvent) => {
    const key = event.code || event.key;
    if (event.repeat || down.has(key)) return;
    down.add(key);
    if (
      event.key !== modifier ||
      down.size !== 1 ||
      (modifier === "Meta" ? event.ctrlKey : event.metaKey) ||
      event.altKey ||
      event.shiftKey ||
      event.isComposing ||
      event.keyCode === 229 ||
      event.defaultPrevented ||
      !canOpen()
    ) {
      cancel();
      return;
    }
    timer = window.setTimeout(() => {
      if (canOpen()) releaseOverview = onHold();
    }, 500);
  };
  const onKeyUp = (event: KeyboardEvent) => {
    // macOS can omit the letter keyup in a Command chord.
    if (event.key === modifier) reset();
    else down.delete(event.code || event.key);
  };
  const events = new AbortController();
  const options = { capture: true, signal: events.signal };
  window.addEventListener("keydown", onKeyDown, options);
  window.addEventListener("keyup", onKeyUp, options);
  window.addEventListener("pointerdown", cancel, options);
  window.addEventListener("contextmenu", cancel, options);
  window.addEventListener("dragstart", cancel, options);
  window.addEventListener("wheel", cancel, { ...options, passive: true });
  window.addEventListener("paste", cancel, options);
  window.addEventListener("compositionstart", cancel, options);
  // Moving focus from the composer into the overview also blurs an element.
  window.addEventListener("blur", reset, { signal: events.signal });
  document.addEventListener("visibilitychange", reset, options);
  return () => {
    events.abort();
    reset();
  };
}
