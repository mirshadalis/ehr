import Link from "next/link";
import { siteConfig } from "@/config/site";

export function Footer() {
  return (
    <footer className="mt-8 flex flex-col items-center justify-center gap-1 border-t border-border/80 pt-4 text-center text-xs text-muted-foreground">
      <div className="flex flex-wrap items-center justify-center gap-x-2 gap-y-1">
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
        <span aria-hidden="true">·</span>
        <Link
          href="/status"
          className="inline-flex items-center gap-1.5 font-medium underline-offset-4 transition-colors hover:text-primary hover:underline"
        >
          <span className="h-1.5 w-1.5 rounded-full bg-success" aria-hidden="true" />
          System Status
        </Link>
      </div>
    </footer>
  );
}
