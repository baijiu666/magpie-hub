import { useEffect, useRef, useState } from "react";
import { ArrowUpRight, Loader2 } from "lucide-react";
import { GithubMark } from "@/components/GithubMark";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import type { GithubViewer } from "@/lib/github";
import { pollDeviceToken, requestDeviceCode, type DeviceCodeGrant, type GithubOAuthConfig } from "@/lib/githubOAuth";

const NEW_TOKEN_URL =
  "https://github.com/settings/tokens/new?scopes=public_repo&description=magpie%20hub";

interface GithubDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  viewer: GithubViewer | null;
  error: string | null;
  oauth: GithubOAuthConfig | null;
  onConnect: (token: string) => Promise<void>;
  onDisconnect: () => void;
}

export function GithubDialog({
  open,
  onOpenChange,
  viewer,
  error,
  oauth,
  onConnect,
  onDisconnect
}: GithubDialogProps) {
  const [value, setValue] = useState("");
  const [pending, setPending] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [grant, setGrant] = useState<DeviceCodeGrant | null>(null);
  const abortRef = useRef<{ cancelled: boolean }>({ cancelled: false });

  useEffect(() => {
    if (open) {
      setValue("");
      setLocalError(null);
      setPending(false);
      setGrant(null);
      abortRef.current.cancelled = true;
      abortRef.current = { cancelled: false };
    }
  }, [open]);

  async function submit() {
    const token = value.trim();
    if (!token || pending) return;
    setPending(true);
    setLocalError(null);
    try {
      await onConnect(token);
    } catch (failure) {
      setLocalError(failure instanceof Error ? failure.message : "连接失败");
    } finally {
      setPending(false);
    }
  }

  async function startDeviceFlow() {
    if (!oauth || pending) return;
    setPending(true);
    setLocalError(null);
    try {
      const nextGrant = await requestDeviceCode(oauth);
      setGrant(nextGrant);
      const tracker = { cancelled: false };
      abortRef.current = tracker;
      const token = await pollDeviceToken(
        oauth,
        nextGrant.deviceCode,
        nextGrant.intervalSeconds,
        nextGrant.expiresInSeconds
      );
      if (tracker.cancelled) return;
      setGrant(null);
      await onConnect(token);
    } catch (failure) {
      if (!abortRef.current.cancelled) {
        setLocalError(failure instanceof Error ? failure.message : "授权失败");
      }
    } finally {
      setPending(false);
    }
  }

  const shown = localError ?? error;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-[440px] rounded-[16px] border-border bg-card p-5 shadow-card sm:p-6">
        <DialogHeader className="space-y-1.5">
          <DialogTitle className="text-[17px] font-semibold tracking-[-0.01em]">连接 GitHub</DialogTitle>
        </DialogHeader>

        {viewer ? (
          <div className="flex items-center gap-3 rounded-[12px] border bg-bg-2 px-3.5 py-3">
            {viewer.avatar ? (
              <img src={viewer.avatar} alt="" className="size-9 rounded-full border" />
            ) : (
              <span className="grid size-9 place-items-center rounded-full border bg-card text-ink-3">
                <GithubMark className="size-[18px]" />
              </span>
            )}
            <div className="min-w-0 flex-1">
              <p className="truncate text-[14px] font-medium">@{viewer.login}</p>
              <p className="text-[12px] text-ink-3">已连接 · 收藏会写进 GitHub</p>
            </div>
            <Button variant="outline" size="sm" onClick={onDisconnect}>
              断开
            </Button>
          </div>
        ) : grant ? (
          <div className="space-y-3">
            <p className="text-[13px] text-ink-2">在 GitHub 输入下面的验证码：</p>
            <p className="rounded-[12px] border bg-bg-2 px-4 py-3 text-center font-mono text-[22px] tracking-[0.18em]">
              {grant.userCode}
            </p>
            <Button variant="outline" size="sm" className="w-full gap-1.5" asChild>
              <a href={grant.verificationUri} target="_blank" rel="noreferrer">
                <GithubMark className="size-3.5" />
                打开 GitHub 确认页
              </a>
            </Button>
            <p className="flex items-center gap-1.5 text-[12px] text-ink-3">
              <Loader2 className="size-3.5 animate-spin" />
              等待你在 GitHub 上确认…
            </p>
            {shown && (
              <p className="rounded-[10px] border border-[#c0392b]/30 bg-[#c0392b]/5 px-3 py-2 text-[12.5px] text-[#c0392b] dark:border-[#f08b7d]/30 dark:bg-[#f08b7d]/10 dark:text-[#f08b7d]">
                {shown}
              </p>
            )}
          </div>
        ) : (
          <div className="space-y-3">
            {oauth && (
              <>
                <Button className="w-full gap-1.5" onClick={() => void startDeviceFlow()} disabled={pending}>
                  {pending ? <Loader2 className="size-4 animate-spin" /> : <GithubMark className="size-4" />}
                  用 GitHub 授权
                </Button>
                <p className="text-center text-[12px] text-ink-3">或使用 token 手动连接</p>
              </>
            )}
            <div className="space-y-1.5">
              <label htmlFor="gh-token" className="text-[12.5px] font-medium text-ink-2">
                Personal access token
              </label>
              <div className="relative">
                <Input
                  id="gh-token"
                  type="password"
                  autoComplete="off"
                  spellCheck={false}
                  placeholder="ghp_… 或 github_pat_…"
                  value={value}
                  onChange={(event) => setValue(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") void submit();
                  }}
                  className="h-10 rounded-[10px] pr-10 font-mono text-[13px]"
                />
                <a
                  href={NEW_TOKEN_URL}
                  target="_blank"
                  rel="noreferrer"
                  aria-label="在 GitHub 生成 token"
                  title="在 GitHub 生成 token"
                  className="absolute right-1 top-1/2 grid size-8 -translate-y-1/2 place-items-center rounded-[8px] text-ink-3 transition-colors hover:bg-secondary hover:text-ink"
                >
                  <ArrowUpRight className="size-4" />
                </a>
              </div>
            </div>
            {shown && (
              <p className="rounded-[10px] border border-[#c0392b]/30 bg-[#c0392b]/5 px-3 py-2 text-[12.5px] text-[#c0392b] dark:border-[#f08b7d]/30 dark:bg-[#f08b7d]/10 dark:text-[#f08b7d]">
                {shown}
              </p>
            )}
          </div>
        )}

        <DialogFooter className="mt-1 gap-2">
          {viewer ? (
            <Button size="sm" onClick={() => onOpenChange(false)}>
              完成
            </Button>
          ) : grant ? (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                abortRef.current.cancelled = true;
                setGrant(null);
                setPending(false);
              }}
            >
              取消
            </Button>
          ) : (
            <>
              <Button variant="ghost" size="sm" onClick={() => onOpenChange(false)}>
                稍后
              </Button>
              <Button size="sm" className="gap-1.5" onClick={() => void submit()} disabled={pending || !value.trim()}>
                {pending && <Loader2 className="size-3.5 animate-spin" />}
                连接
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
