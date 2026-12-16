import type { Metadata } from "next";
import { DemoSignInView } from "./view";

export const metadata: Metadata = {
  title: "Demo Sign In",
};

export default function TestDemoPage() {
  return <DemoSignInView />;
}
