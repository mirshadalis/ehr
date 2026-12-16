export const siteConfig = {
  name: "EHR",
  description: "Medical records, doctor sharing, and appointment management.",
  version: "1.0.0",
  url: process.env.NEXT_PUBLIC_SITE_URL ?? "https://ehr-portal.vercel.app",
  author: {
    name: "mirshadalis",
    url: "https://github.com/mirshadalis",
  },
} as const;
