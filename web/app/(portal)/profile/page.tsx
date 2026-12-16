import type { Metadata } from "next";
import { ProfileView } from "./view";

export const metadata: Metadata = {
  title: "Profile & Security",
};

export default function ProfilePage() {
  return <ProfileView />;
}
