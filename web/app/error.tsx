"use client";

import { Button, buttonVariants } from "@/components/ui/button";
import Link from "next/link";

export default function GlobalError({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-background p-6 text-center">
      <p className="font-mono text-7xl font-bold tracking-tight text-destructive">500</p>
      <h1 className="mt-4 text-2xl font-bold text-foreground">Something Went Wrong</h1>
      <p className="mt-2 max-w-md text-sm text-muted-foreground">
        An unexpected error occurred while loading this page.
      </p>
      <div className="mt-6 flex items-center gap-3">
        <Button size="lg" onClick={() => reset()}>
          Try Again
        </Button>
        <Link href="/dashboard" className={buttonVariants({ size: "lg", variant: "outline" })}>
          Go Home
        </Link>
      </div>
    </div>
  );
}
