function resolveSiteUrl(): string {
  const explicit = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  if (explicit) return explicit.replace(/\/$/, "");
  const vercelProd = process.env.VERCEL_PROJECT_PRODUCTION_URL?.trim();
  if (vercelProd) return `https://${vercelProd.replace(/^https?:\/\//, "").replace(/\/$/, "")}`;
  const vercelPreview = process.env.VERCEL_URL?.trim();
  if (vercelPreview) return `https://${vercelPreview.replace(/^https?:\/\//, "").replace(/\/$/, "")}`;
  return "https://ehr-eosin.vercel.app";
}

export const siteConfig = {
  name: "EHR",
  description:
    "Patient-controlled Electronic Health Records on Base Sepolia with client-side AES-256-GCM encryption, IPFS storage, clinical vitals, and escrow consultations.",
  version: "1.0.0",
  url: resolveSiteUrl(),
  author: {
    name: "mirshadalis",
    url: "https://github.com/mirshadalis",
  },
} as const;
