import { cn } from "@/lib/utils";

interface LogoMarkProps {
  className?: string;
  showWordmark?: boolean;
}

export function LogoMark({ className, showWordmark = true }: LogoMarkProps) {
  return (
    <div className={cn("flex items-center gap-2.5", className)}>
      <span
        aria-hidden="true"
        className="relative flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-[#2E37A4] to-[#0E9384] shadow-card"
      >
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none">
          <path
            d="M12 4.5v15M4.5 12h15"
            stroke="#FFFFFF"
            strokeWidth="2.8"
            strokeLinecap="round"
            opacity="0.32"
          />
          <path
            d="M3.5 12.5h4.2l2.1-5.2 3.4 9.4 2.2-4.2h5.1"
            stroke="#FFFFFF"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </span>
      {showWordmark && (
        <span className="truncate text-[17px] font-bold tracking-tight text-[#0A1B39] dark:text-white">
          EHR
        </span>
      )}
    </div>
  );
}
