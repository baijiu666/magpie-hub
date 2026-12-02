import { useEffect, useRef, useState } from "react";
import { Database, Plus, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { AuthorChip } from "@/components/AuthorChip";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import type { Provider } from "@/lib/data";
import { ownerKey } from "@/lib/keys";

export interface SourceConfig {
  provider: Provider;
  owner: string;
}

function parseSource(value: string): SourceConfig | null {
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
  avatars: Map<string, string | null>;
  liveOnLoad: boolean;
  onSave: (sources: SourceConfig[], liveOnLoad: boolean) => Promise<void> | void;
  onReset: () => void;
}

export function SettingsDialog({
  open,
  onOpenChange,
  sources,
  avatars,
  liveOnLoad,
  onSave,
  onReset
}: SettingsDialogProps) {
  const [draft, setDraft] = useState<SourceConfig[]>(sources);
  const [draftLive, setDraftLive] = useState(liveOnLoad);
  const [input, setInput] = useState("");
  const contentRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    setDraft(sources);
    setDraftLive(liveOnLoad);
    setInput("");
    if (scrollRef.current) scrollRef.current.scrollTop = 0;
  }, [open]);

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

  function removeSource(source: SourceConfig) {
    setDraft(
      draft.filter((item) => ownerKey(item.provider, item.owner) !== ownerKey(source.provider, source.owner))
    );
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        ref={contentRef}
        tabIndex={-1}
        className="flex max-h-[min(84dvh,720px)] w-[calc(100%_-_2rem)] max-w-[440px] flex-col gap-0 overflow-hidden rounded-[16px] border-border bg-card p-4 shadow-card sm:p-6"
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          window.setTimeout(() => contentRef.current?.focus(), 20);
        }}
      >
        <DialogHeader className="shrink-0 pr-8">
          <DialogTitle className="text-[17px] font-semibold tracking-[-0.01em]">设置</DialogTitle>
        </DialogHeader>

        <div ref={scrollRef} className="mt-3 min-h-0 flex-1 space-y-4 overflow-y-auto pb-1">
          <div className="flex flex-wrap gap-1.5 text-xs">
            {draft.length === 0 ? (
              <p className="w-full rounded-[10px] border border-dashed px-3 py-2 text-ink-3">还没有作者</p>
            ) : (
              draft.map((source) => (
                <AuthorChip
                  key={`${source.provider}:${source.owner}`}
                  provider={source.provider}
                  owner={source.owner}
                  avatar={avatars.get(ownerKey(source.provider, source.owner)) ?? null}
                  onRemove={() => removeSource(source)}
                />
              ))
            )}
          </div>

          <div className="space-y-1.5 border-t pt-4">
            <Label htmlFor="add-author" className="text-xs text-ink-2">
              添加作者
            </Label>
            <div className="flex items-center gap-2">
              <Input
                id="add-author"
                aria-label="添加作者"
                value={input}
                onChange={(event) => setInput(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && !event.nativeEvent.isComposing) {
                    event.preventDefault();
                    addSource();
                  }
                }}
                placeholder="作者名或主页链接"
                autoComplete="off"
                autoCapitalize="off"
                spellCheck={false}
                className="h-11 min-w-0 flex-1 text-base sm:h-9 sm:text-sm"
              />
              <Button
                variant="secondary"
                size="icon"
                aria-label="添加作者"
                title="添加作者"
                className="size-11 shrink-0 sm:size-9"
                onClick={addSource}
              >
                <Plus className="size-4" />
              </Button>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 rounded-[10px] border p-3">
            <Label htmlFor="settings-live">每次打开都同步</Label>
            <Switch id="settings-live" checked={draftLive} onCheckedChange={setDraftLive} />
          </div>
        </div>

        <DialogFooter className="mt-3 flex shrink-0 flex-row flex-wrap items-center justify-between gap-2 sm:justify-between">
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
          <Button size="sm" disabled={draft.length === 0} onClick={() => void onSave(draft, draftLive)}>
            <Database className="size-4" />
            保存并同步
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
