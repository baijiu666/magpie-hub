import { useEffect, useState } from "react";
import { animate } from "motion";
import { ChevronDown, ChevronUp } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const EASE = [0.22, 1, 0.36, 1] as const;

function scrollToY(target: number) {
  const root = document.documentElement;
  const from = root.scrollTop || window.scrollY || 0;
  const distance = Math.abs(target - from);
  if (distance < 2) return;

  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    const previous = root.style.scrollBehavior;
    root.style.scrollBehavior = "auto";
    root.scrollTop = target;
    document.body.scrollTop = target;
    root.style.scrollBehavior = previous;
    return;
  }

  const previousBehavior = root.style.scrollBehavior;
  root.style.scrollBehavior = "auto";

  let cancelled = false;
  const cancel = () => {
    cancelled = true;
  };
  window.addEventListener("wheel", cancel, { passive: true, once: true });
  window.addEventListener("touchstart", cancel, { passive: true, once: true });

  const duration = Math.min(0.9, 0.32 + distance / 7000);
  const controls = animate(from, target, {
    duration,
    ease: EASE,
    onUpdate: (value) => {
      root.scrollTop = value;
      document.body.scrollTop = value;
    }
  });

  window.setTimeout(() => {
    controls.stop();
    window.removeEventListener("wheel", cancel);
    window.removeEventListener("touchstart", cancel);
    root.style.scrollBehavior = previousBehavior;
    if (cancelled) return;
    const current = root.scrollTop || window.scrollY || 0;
    if (Math.abs(current - target) >= 8) {
      root.style.scrollBehavior = "auto";
      root.scrollTop = target;
      document.body.scrollTop = target;
      root.style.scrollBehavior = previousBehavior;
    }
  }, duration * 1000 + 250);
}

export function ScrollButtons() {
  const [state, setState] = useState({ scrollable: false, atTop: true, atBottom: false });

  useEffect(() => {
    const update = () => {
      const root = document.documentElement;
      const y = window.scrollY || root.scrollTop || 0;
      const max = root.scrollHeight - root.clientHeight;
      const next = { scrollable: max > 160, atTop: y < 8, atBottom: y > max - 8 };
      setState((previous) =>
        previous.scrollable === next.scrollable &&
        previous.atTop === next.atTop &&
        previous.atBottom === next.atBottom
          ? previous
          : next
      );
    };
    update();
    window.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update);
    const observer = new ResizeObserver(update);
    observer.observe(document.documentElement);
    return () => {
      window.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
      observer.disconnect();
    };
  }, []);

  if (!state.scrollable) return null;

  return (
    <div className="fixed bottom-[calc(1rem+env(safe-area-inset-bottom))] right-3 z-40 flex flex-col gap-2 sm:right-6">
      <Button
        variant="outline"
        size="icon"
        aria-label="回到顶部"
        disabled={state.atTop}
        onClick={() => scrollToY(0)}
        className={cn("size-9 bg-background/90 shadow-sm backdrop-blur transition-opacity", state.atTop && "opacity-40")}
      >
        <ChevronUp className="size-4" />
      </Button>
      <Button
        variant="outline"
        size="icon"
        aria-label="到最底部"
        disabled={state.atBottom}
        onClick={() => scrollToY(document.documentElement.scrollHeight)}
        className={cn(
          "size-9 bg-background/90 shadow-sm backdrop-blur transition-opacity",
          state.atBottom && "opacity-40"
        )}
      >
        <ChevronDown className="size-4" />
      </Button>
    </div>
  );
}
