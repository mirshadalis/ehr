import { siteConfig } from "@/config/site";

export function Footer() {
  return (
    <footer className="mt-8 flex flex-col gap-2 border-t border-border/80 pt-4 text-xs text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span>&copy; 2026 {siteConfig.name}</span>
        <span aria-hidden="true">·</span>
        <span>
          Designed &amp; developed by{" "}
          <a
            href={siteConfig.author.url}
            target="_blank"
            rel="noopener noreferrer"
            className="font-semibold text-foreground underline-offset-4 transition-colors hover:text-primary hover:underline"
          >
            {siteConfig.author.name}
          </a>
        </span>
      </div>
      <p className="font-mono text-2xs text-muted-foreground/80">
        AES-256-GCM · Base Sepolia
      </p>
    </footer>
  );
}
