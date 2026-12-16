import { Suspense } from "react";
import type { Metadata } from "next";
import { AccessView } from "./view";

export const metadata: Metadata = {
  title: "Sharing & Access",
};

export default function AccessPage() {
  return (
    <Suspense>
      <AccessView />
    </Suspense>
  );
}
