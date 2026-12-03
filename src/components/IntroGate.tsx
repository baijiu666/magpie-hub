import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { AppWindow, ArrowRight, ArrowUpRight, Copy } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { copyWithToast } from "@/lib/clipboard";
import type { Plugin } from "@/lib/data";
import { storageKeys } from "@/lib/storage";
import { AuthorAvatar } from "@/components/AuthorAvatar";

function hasSeen() {
  try {
    if (localStorage.getItem(storageKeys.intro)) return true;
  } catch {
  }
  try {
    return Boolean(sessionStorage.getItem(storageKeys.intro));
  } catch {
    return false;
  }
}

function markSeen() {
  const now = String(Date.now());
  try {
    sessionStorage.setItem(storageKeys.intro, now);
  } catch {
  }
  try {
    localStorage.setItem(storageKeys.intro, now);
  } catch {
  }
}

function buildPrompt(sample?: Plugin) {
  const name = sample?.repo ?? "<插件名>";
  const url = sample?.repoUrl ? `（${sample.repoUrl}）` : "";
  return `插件：${name}${url}

我遇到的问题：<用一句话说清楚就行，比如：登录之后模型列表是空的>

帮我看看是怎么回事。如果确认是插件本身的问题，请直接给作者提 issue 或 PR。`;
}

const QQ_GROUP_URL =
  "https://qun.qq.com/universal-share/share?ac=1&authKey=7cguHnrscYonZKJI1Kln8CpxK62Ma44x%2F6jDvino2jDy5CwtPFlXuKp3i9cfisRA&busi_data=eyJncm91cENvZGUiOiI0NTExMjk0NzkiLCJ0b2tlbiI6IlZxUWtnb3BZY1c5d09WTjNNSlJ4K0NHMlVqYUE1K1g1Y3c5bEFFYnlkTnRSL3FWRmVJTFZKbDEvQ3hBVXA2WGsiLCJ1aW4iOiIzMzgwNTUzMTQyIn0%3D&data=MH1Kea-GFCBP__71JCtckZ2r7sCZqIUbLoFOqZn92UbcQXyR3p1y6aT_yM4QrvYihOBs4Y7b-cEnHdDy2WbX1Q&svctype=4&tempid=h5_group_info";
const QQ_GROUP_NAME = "赛博鸡蛋孵化场｜magpie-provider";
const QQ_GROUP_IMAGE = "img/qq-group.jpg";

interface IntroGateProps {
  seconds: number;
  sample?: Plugin;
  canOpenInMagpie: boolean;
}

export function IntroGate({ seconds, sample, canOpenInMagpie }: IntroGateProps) {
  const params = new URLSearchParams(location.search);
  const forced = params.get("gate") === "1";
  const skipped = params.get("gate") === "0";

  const [open, setOpen] = useState(() => {
    if (skipped) return false;
    if (forced) return true;
    return !hasSeen();
  });
  const [ready, setReady] = useState(seconds <= 0);
  const [left, setLeft] = useState(seconds);
  const reduceMotion = useReducedMotion();
  const rootRef = useRef<HTMLDivElement>(null);
  const prompt = buildPrompt(sample);
  const install = sample?.install ?? "magpie plugin add github:<作者>/<仓库>";
  const qqImage = new URL(QQ_GROUP_IMAGE, document.baseURI).href;
  const onNpm = Boolean(sample?.npmVersion);
  const hasSample = Boolean(sample);

  const enter = useCallback(() => {
    setOpen(false);
    markSeen();
  }, []);

  const copyOnClick = useCallback((text: string, message: string) => {
    if (window.getSelection()?.toString().trim()) return;
    copyWithToast(text, message);
  }, []);

  function installNow() {
    if (!sample) return;
    window.location.href = `magpie://plugin?name=${encodeURIComponent(sample.npmName ?? sample.repo)}`;
  }

  useEffect(() => {
    if (!open) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const readyTimer = window.setTimeout(() => setReady(true), Math.max(0, seconds) * 1000);
    setLeft(seconds);
    const tick = window.setInterval(() => {
      setLeft((value) => (value <= 1 ? 0 : value - 1));
    }, 1000);

    const setShellInert = (inert: boolean) => {
      const shell = document.getElementById("app-shell");
      if (shell) shell.inert = inert;
    };
    setShellInert(true);

    const blockKeys = (event: KeyboardEvent) => {
      if (event.key === "Escape" || event.key === "Esc") {
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      if (event.key !== "Tab") return;
      const root = rootRef.current;
      if (!root) return;
      const focusables = Array.from(
        root.querySelectorAll<HTMLElement>('button:not([disabled]), [href], input, [tabindex]:not([tabindex="-1"])')
      );
      if (!focusables.length) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", blockKeys, true);

    rootRef.current?.focus();

    return () => {
      window.clearTimeout(readyTimer);
      window.clearInterval(tick);
      document.removeEventListener("keydown", blockKeys, true);
      setShellInert(false);
      document.body.style.overflow = previousOverflow;
    };
  }, [open, seconds]);

  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div
          ref={rootRef}
          id="intro-gate"
          role="dialog"
          aria-modal="true"
          aria-labelledby="intro-gate-title"
          tabIndex={-1}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: 0.22, ease: "easeOut" }}
          className="fixed inset-0 z-[100] overflow-y-auto overscroll-contain bg-background/85 p-3 backdrop-blur-md sm:p-6"
        >
          <div className="mx-auto flex min-h-full w-full max-w-[440px] items-center justify-center">
            <motion.div
              initial={{ opacity: 0, y: 14, scale: 0.985 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
              className="w-full rounded-[16px] border bg-card p-5 text-ink shadow-card sm:p-6"
            >
              <div className="flex items-center gap-2">
                <AuthorAvatar src="owner.png" name="M" className="size-6 rounded-md border" />
                <h2 id="intro-gate-title" className="text-[17px] font-semibold tracking-[-0.01em]">
                  使用公告
                </h2>
              </div>

              <div className="mt-4 space-y-4">
                <section className="space-y-2">
                  <p className="text-sm font-medium">1 · 复制指令直接安装</p>
                  <div className="flex items-start gap-2">
                    <code
                      role="button"
                      tabIndex={0}
                      title="点击复制"
                      aria-label="复制安装命令"
                      onClick={() => copyOnClick(install, "安装命令已复制")}
                      onKeyDown={(event) => {
                        if (event.key !== "Enter" && event.key !== " ") return;
                        event.preventDefault();
                        copyOnClick(install, "安装命令已复制");
                      }}
                      className="scrollbar-none min-w-0 flex-1 cursor-pointer overflow-x-auto rounded-lg border bg-code px-2.5 py-2 font-mono text-[11.5px] leading-relaxed whitespace-nowrap text-ink-2 transition-colors hover:border-ink/25"
                    >
                      {install}
                    </code>
                    <Button
                      size="icon"
                      variant="secondary"
                      className="size-8 shrink-0"
                      aria-label="复制安装命令"
                      disabled={!hasSample}
                      onClick={() => copyWithToast(install, "安装命令已复制")}
                    >
                      <Copy className="size-3.5" />
                    </Button>
                    {onNpm && canOpenInMagpie ? (
                      <Button
                        size="icon"
                        className="size-8 shrink-0"
                        aria-label="在 magpie 中安装"
                        disabled={!hasSample}
                        title="在 magpie 中打开，按 Install"
                        onClick={installNow}
                      >
                        <AppWindow className="size-3.5" />
                      </Button>
                    ) : null}
                  </div>
                  {onNpm ? (
                    <p className="text-xs text-ink-3">
                      {canOpenInMagpie
                        ? "右侧按钮会在 magpie 里打开插件页，按 Install 完成。"
                        : "手机/平板没有本机 magpie：复制命令，在装了 magpie 的终端里执行。"}
                    </p>
                  ) : null}
                </section>

                <section className="space-y-2">
                  <p className="text-sm font-medium">2 · 遇到问题，直接把这段发给你的 AI</p>
                  <div className="relative">
                    <pre
                      role="button"
                      tabIndex={0}
                      title="点击复制"
                      aria-label="复制问题描述"
                      onClick={() => copyOnClick(prompt, "问题描述已复制")}
                      onKeyDown={(event) => {
                        if (event.key !== "Enter" && event.key !== " ") return;
                        event.preventDefault();
                        copyOnClick(prompt, "问题描述已复制");
                      }}
                      className="max-h-[34dvh] cursor-pointer overflow-auto rounded-lg border bg-bg-2 p-3 pr-12 font-mono text-[11.5px] leading-relaxed break-words whitespace-pre-wrap transition-colors hover:border-ink/25"
                    >
                      {prompt}
                    </pre>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <Button
                          size="icon"
                          variant="secondary"
                          className="absolute right-2 top-2 size-7"
                          aria-label="复制这段描述"
                          disabled={!hasSample}
                          onClick={() => copyWithToast(prompt, "问题描述已复制")}
                        >
                          <Copy className="size-3.5" />
                        </Button>
                      </TooltipTrigger>
                      <TooltipContent>复制这段</TooltipContent>
                    </Tooltip>
                  </div>
                </section>

                <section className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-sm font-medium">3 · 加入交流群</p>
                    <a
                      href={QQ_GROUP_URL}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex shrink-0 items-center gap-0.5 text-xs font-medium text-ink-2 transition-colors hover:text-ink"
                    >
                      直接加入群聊
                      <ArrowUpRight className="size-3.5" />
                    </a>
                  </div>
                  <a
                    href={qqImage}
                    download="magpie-qq-group.jpg"
                    className="inline-block rounded-lg border bg-white p-1 transition-opacity hover:opacity-90"
                    aria-label="保存 QQ 群二维码"
                    title="点击保存二维码"
                  >
                    <img
                      src={qqImage}
                      alt={`${QQ_GROUP_NAME} QQ 群二维码`}
                      className="w-[180px] rounded-md"
                    />
                  </a>
                </section>
              </div>

              <div className="mt-5">
                <Button
                  className="group relative h-11 w-full overflow-hidden text-[15px]"
                  variant={ready ? "default" : "secondary"}
                  disabled={!ready}
                  onClick={enter}
                >
                  {!ready && (
                    <motion.span
                      aria-hidden
                      className="absolute inset-y-0 left-0 bg-ink/12"
                      initial={{ width: "0%" }}
                      animate={{ width: "100%" }}
                      transition={{ duration: reduceMotion ? 0 : Math.max(seconds, 0.1), ease: "linear" }}
                    />
                  )}
                  <span className="relative inline-flex items-center gap-2">
                    {ready ? (
                      <>
                        进入插件列表
                        <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" />
                      </>
                    ) : (
                      "马上就好…"
                    )}
                  </span>
                  <span className="sr-only" aria-live="polite">
                    {ready ? "" : `还有 ${left} 秒`}
                  </span>
                </Button>
              </div>
            </motion.div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body
  );
}
