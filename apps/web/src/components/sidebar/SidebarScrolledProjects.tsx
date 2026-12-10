import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";

import { cn } from "../../lib/utils";
import { observeResize } from "../../lib/observeResize";
import { Button } from "../ui/button";

interface ProjectShortcut {
  readonly rowId: string;
  readonly displayName: string;
  readonly icon: ReactNode;
}

export function SidebarScrolledProjects({
  projects,
  contentRef,
  label,
}: {
  readonly projects: readonly ProjectShortcut[];
  readonly contentRef: RefObject<HTMLDivElement | null>;
  readonly label: string;
}) {
  const [count, setCount] = useState(0);
  const stripRef = useRef<HTMLDivElement>(null);
  const followEnd = useRef(true);

  // oxlint-disable-next-line bottega/no-unreasoned-state-sync -- Folder bounds in the live scroll viewport determine which shortcuts are visible.
  useEffect(() => {
    const content = contentRef.current;
    const viewport = content?.closest<HTMLElement>("[data-slot=scroll-area-viewport]");
    if (!content || !viewport) return;
    const byRow = new Map(
      Array.from(
        content.querySelectorAll<HTMLButtonElement>(
          'li:not([inert]) > button[data-sidebar-row^="folder:"]',
        ),
        (header) => [header.dataset.sidebarRow, header] as const,
      ),
    );
    const headers = projects.flatMap(({ rowId }) => {
      const header = byRow.get(rowId);
      return header ? [header] : [];
    });
    let previous = -1;
    const measure = () => {
      // A fast scroll can skip several headers between paints, including ones never seen on screen.
      const top = viewport.getBoundingClientRect().top;
      let low = 0;
      let high = headers.length;
      while (low < high) {
        const mid = (low + high) >>> 1;
        if (headers[mid]!.getBoundingClientRect().bottom <= top) low = mid + 1;
        else high = mid;
      }
      if (previous !== low) {
        previous = low;
        setCount(low);
      }
    };
    const stopObserving = observeResize([content, viewport], measure);
    viewport.addEventListener("scroll", measure, { passive: true });
    measure();
    return () => {
      viewport.removeEventListener("scroll", measure);
      stopObserving();
    };
  }, [contentRef, projects]);

  // oxlint-disable-next-line bottega/no-unreasoned-state-sync -- Keep the horizontal viewport on newly appended logos until the user scrolls away from its end.
  useLayoutEffect(() => {
    const strip = stripRef.current;
    if (count === 0) followEnd.current = true;
    else if (strip && followEnd.current) strip.scrollLeft = strip.scrollWidth;
  }, [count]);

  const reveal = (rowId: string) => {
    const selector = `li:not([inert]) > [data-sidebar-row="${CSS.escape(rowId)}"]`;
    const header = contentRef.current?.querySelector<HTMLButtonElement>(selector);
    if (!header) return;
    header.focus({ preventScroll: true });
    header.scrollIntoView({
      block: "start",
      inline: "nearest",
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
        ? "instant"
        : "smooth",
    });
  };
  return (
    <div
      role="navigation"
      aria-label={label}
      aria-hidden={count === 0}
      inert={count === 0}
      className={cn(
        "overflow-hidden transition-[height,opacity] duration-150 ease-out motion-reduce:transition-none",
        count > 0 ? "h-9 opacity-100" : "h-0 opacity-0",
      )}
    >
      <div
        ref={stripRef}
        className="flex h-9 items-end gap-1 overflow-x-auto overscroll-x-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        onScroll={(event) => {
          const strip = event.currentTarget;
          followEnd.current = strip.scrollWidth - strip.clientWidth - strip.scrollLeft <= 1;
        }}
      >
        {projects.slice(0, count + 1).map((project, index) => (
          <span
            key={project.rowId}
            aria-hidden={index >= count}
            inert={index >= count}
            className={cn(
              "shrink-0 transition-[opacity,translate,display] transition-discrete duration-150 ease-out motion-reduce:transition-none",
              index < count
                ? "inline-flex starting:-translate-y-1 starting:opacity-0"
                : "hidden -translate-y-1 opacity-0",
            )}
          >
            <Button
              variant="ghost-muted"
              size="icon-sm"
              aria-label={project.displayName}
              title={project.displayName}
              onClick={() => reveal(project.rowId)}
            >
              {project.icon}
            </Button>
          </span>
        ))}
      </div>
    </div>
  );
}
