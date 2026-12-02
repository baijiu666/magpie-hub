import { X } from "lucide-react";
import { AuthorAvatar } from "@/components/AuthorAvatar";
import type { Provider } from "@/lib/data";
import { cn } from "@/lib/utils";

interface AuthorChipProps {
  provider: Provider;
  owner: string;
  avatar: string | null;
  href?: string;
  active?: boolean;
  onClick?: () => void;
  onRemove?: () => void;
}

export function AuthorChip({ provider, owner, avatar, href, active, onClick, onRemove }: AuthorChipProps) {
  const className = cn(
    "inline-flex max-w-full min-w-0 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border py-1 pl-1.5 transition-[color,background-color,border-color,transform] duration-150",
    onRemove ? "pr-1" : "pr-3",
    active ? "border-ink/30 bg-card font-medium text-ink" : "border-border bg-card text-ink-3",
    (href || onClick) && "hover:border-ink/20 hover:text-ink",
    onClick && "active:scale-[0.97]"
  );
  const title = `@${owner} · ${provider === "gitee" ? "Gitee" : "GitHub"}`;
  const label = (
    <>
      <AuthorAvatar src={avatar} name={owner} className="size-5 rounded-full" />
      <span className="min-w-0 truncate">{owner}</span>
    </>
  );

  if (href) {
    return (
      <a href={href} target="_blank" rel="noreferrer" title={title} className={className}>
        {label}
      </a>
    );
  }

  if (onClick) {
    return (
      <button type="button" onClick={onClick} aria-pressed={active} title={title} className={className}>
        {label}
      </button>
    );
  }

  return (
    <span className={className} title={title}>
      {label}
      {onRemove ? (
        <button
          type="button"
          aria-label={`移除 ${owner}`}
          onClick={onRemove}
          className="relative grid size-5 shrink-0 place-items-center rounded-full text-ink-3 transition-colors after:absolute after:-inset-1.5 after:content-[''] hover:bg-secondary hover:text-ink"
        >
          <X className="size-3" />
        </button>
      ) : null}
    </span>
  );
}
