import type { Metadata } from "next";
import { LandingView } from "./landing-view";

export const metadata: Metadata = {
  title: { absolute: "EHR" },
};

export default function HomePage() {
  return <LandingView />;
}
