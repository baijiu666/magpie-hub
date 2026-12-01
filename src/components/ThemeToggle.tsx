import { useEffect, useState } from "react";
import { flushSync } from "react-dom";
import { motion } from "motion/react";
import { useTheme } from "next-themes";
import { Moon, Sun } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

type ViewTransitionDocument = Document & {
  startViewTransition?: (callback: () => void) => { ready: Promise<void> };
};

const FADE_MS = 420;

export function ThemeToggle() {
  const { resolvedTheme, setTheme } = useTheme();
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  const dark = mounted && resolvedTheme === "dark";

  function toggleTheme(event: React.MouseEvent<HTMLButtonElement>) {
    const next = dark ? "light" : "dark";
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const doc = document as ViewTransitionDocument;
    if (reduceMotion || typeof doc.startViewTransition !== "function") {
      document.documentElement.classList.add("theme-fade");
      setTheme(next);
      window.setTimeout(() => document.documentElement.classList.remove("theme-fade"), FADE_MS);
      return;
    }

    const rect = event.currentTarget.getBoundingClientRect();
    const x = event.clientX || rect.left + rect.width / 2;
    const y = event.clientY || rect.top + rect.height / 2;
    const radius = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y));
    document.documentElement.style.setProperty("--theme-x", `${x}px`);
    document.documentElement.style.setProperty("--theme-y", `${y}px`);
    document.documentElement.style.setProperty("--theme-r", `${radius}px`);

    doc.startViewTransition(() => {
      flushSync(() => setTheme(next));
    });
  }

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          aria-label="切换主题"
          onClick={toggleTheme}
        >
          <motion.span
            key={dark ? "sun" : "moon"}
            initial={{ rotate: -35, scale: 0.6, opacity: 0 }}
            animate={{ rotate: 0, scale: 1, opacity: 1 }}
            transition={{ type: "spring", stiffness: 320, damping: 22 }}
            className="inline-flex"
          >
            {dark ? <Sun className="size-4" /> : <Moon className="size-4" />}
          </motion.span>
        </Button>
      </TooltipTrigger>
      <TooltipContent>{dark ? "切换到浅色" : "切换到深色"}</TooltipContent>
    </Tooltip>
  );
}
