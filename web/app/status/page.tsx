import type { Metadata } from "next";
import { StatusView } from "./view";

export const metadata: Metadata = {
  title: "System Status",
  description:
    "Live operational status for the EHR API, PostgreSQL database, Base Sepolia RPC, Pinata IPFS storage, and finality indexer.",
};

export default function StatusPage() {
  return <StatusView />;
}
