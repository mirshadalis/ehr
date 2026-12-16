import type { Metadata } from "next";
import { RegisterView } from "./view";

export const metadata: Metadata = {
  title: "Register Profile",
};

export default function RegisterPage() {
  return <RegisterView />;
}
