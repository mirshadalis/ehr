import { cn } from "@/lib/utils";

interface LogoMarkProps {
  className?: string;
  showWordmark?: boolean;
}

export function LogoMark({ className, showWordmark = true }: LogoMarkProps) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 text-[16px] font-bold tracking-tight text-foreground",
        className,
      )}
    >
      <span
        aria-hidden="true"
        className="h-2 w-2 shrink-0 rounded-full bg-primary"
      />
      {showWordmark ? <span>EHR</span> : <span className="text-sm font-extrabold">E</span>}
    </span>
  );
}
