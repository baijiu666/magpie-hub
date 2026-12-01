import { useEffect, useRef, useState } from "react";
import { Database, Plus, RotateCcw, X } from "lucide-react";
import { toast } from "sonner";
import { GithubMark } from "@/components/GithubMark";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import type { Provider } from "@/lib/data";
import { ownerKey } from "@/lib/keys";

export interface SourceConfig {
  provider: Provider;
  owner: string;
}

export function parseSource(value: string): SourceConfig | null {
  const raw = value.trim().replace(/^@/, "");
  if (!raw) return null;
  const github = raw.match(/github\.com\/([A-Za-z0-9-]+)/i);
  if (github) return { provider: "github", owner: github[1] };
  const gitee = raw.match(/gitee\.com\/([A-Za-z0-9_.-]+)/i);
  if (gitee) return { provider: "gitee", owner: gitee[1] };
  if (/^[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?$/.test(raw)) return { provider: "github", owner: raw };
  return null;
}

interface SettingsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  sources: SourceConfig[];
  liveOnLoad: boolean;
  onSave: (sources: SourceConfig[], liveOnLoad: boolean) => Promise<void> | void;
  onReset: () => void;
}

export function SettingsDialog({
  open,
  onOpenChange,
  sources,
  liveOnLoad,
  onSave,
  onReset
}: SettingsDialogProps) {
  const [draft, setDraft] = useState<SourceConfig[]>(sources);
  const [draftLive, setDraftLive] = useState(liveOnLoad);
  const [input, setInput] = useState("");
  const [saving, setSaving] = useState(false);
  const contentRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (open) {
      setDraft(sources);
      setDraftLive(liveOnLoad);
      setInput("");
    }
  }, [open, sources, liveOnLoad]);

  function addSource() {
    const parsed = parseSource(input);
    if (!parsed) {
      toast.error("没看懂，填作者名（如 MYCF711）或主页链接");
      return;
    }
    if (parsed.provider === "gitee") {
      toast.error("Gitee 作者要写进 config.json 再跑 npm run data");
      return;
    }
    if (draft.some((item) => ownerKey(item.provider, item.owner) === ownerKey(parsed.provider, parsed.owner))) {
      toast.error("这个作者已经在列表里了");
      return;
    }
    setDraft([...draft, parsed]);
    setInput("");
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        ref={contentRef}
        tabIndex={-1}
        className="flex max-h-[min(84vh,720px)] max-w-[440px] flex-col gap-0 overflow-hidden rounded-[16px] border-border bg-card p-5 shadow-card sm:max-w-[440px] sm:p-6"
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          window.setTimeout(() => contentRef.current?.focus(), 20);
        }}
      >
        <DialogHeader className="shrink-0 space-y-1.5">
          <DialogTitle className="text-[17px] font-semibold tracking-[-0.01em]">设置</DialogTitle>
        </DialogHeader>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto py-4">
          <div className="space-y-2">
            {draft.length === 0 ? (
              <div className="rounded-[14px] border border-dashed px-3 py-2 text-xs text-ink-3">还没有作者</div>
            ) : null}
            {draft.map((source) => (
              <Card
                key={`${source.provider}:${source.owner}`}
                className="flex items-center gap-2.5 p-3"
              >
                <span className="grid size-8 shrink-0 place-items-center rounded-[10px] border bg-bg-2 text-ink-2">
                  {source.provider === "github" ? (
                    <GithubMark className="size-4" />
                  ) : (
                    <span className="text-[11px] font-semibold">G</span>
                  )}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13px] font-medium">@{source.owner}</p>
                  <p className="text-[11px] text-ink-3">{source.provider === "github" ? "GitHub" : "Gitee"}</p>
                </div>
                <Button
                  variant="ghost"
                  size="icon"
                  className="size-7 shrink-0 text-muted-foreground"
                  aria-label={`移除 ${source.owner}`}
                  onClick={() =>
                    setDraft(
                      draft.filter(
                        (item) => ownerKey(item.provider, item.owner) !== ownerKey(source.provider, source.owner)
                      )
                    )
                  }
                >
                  <X className="size-3.5" />
                </Button>
              </Card>
            ))}

            <div className="relative">
              <Input
                id="add-author"
                aria-label="添加作者"
                value={input}
                onChange={(event) => setInput(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    event.preventDefault();
                    addSource();
                  }
                }}
                placeholder="作者名或主页链接"
                autoComplete="off"
                autoCapitalize="off"
                spellCheck={false}
                className="h-11 pr-10 text-base sm:h-9 sm:text-sm"
              />
              <Button
                variant="ghost"
                size="icon"
                aria-label="添加作者"
                title="添加作者"
                className="absolute right-1 top-1/2 size-8 -translate-y-1/2 text-ink-3 hover:text-ink"
                onClick={addSource}
              >
                <Plus className="size-4" />
              </Button>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 rounded-[10px] border bg-card p-3">
            <Label htmlFor="settings-live">每次打开都同步</Label>
            <Switch id="settings-live" checked={draftLive} onCheckedChange={setDraftLive} />
          </div>

        </div>

        <DialogFooter className="mt-1 flex shrink-0 flex-row items-center justify-between gap-2">
          <Button
            variant="ghost"
            size="sm"
            className="text-muted-foreground"
            onClick={() => {
              if (window.confirm("清除所有本地设置（作者、收藏、公告记录）并刷新？")) onReset();
            }}
          >
            <RotateCcw className="size-4" />
            清除本地数据
          </Button>
          <Button
            size="sm"
            disabled={saving || draft.length === 0}
            onClick={async () => {
              setSaving(true);
              try {
                await onSave(draft, draftLive);
              } finally {
                setSaving(false);
              }
            }}
          >
            <Database className={saving ? "size-4 animate-pulse" : "size-4"} />
            {saving ? "同步中…" : "保存并同步"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
