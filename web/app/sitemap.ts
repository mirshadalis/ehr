import { siteConfig } from "@/config/site";
import type { MetadataRoute } from "next";

const PUBLIC_ROUTES: Array<{ href: string; priority: number }> = [
  { href: "/", priority: 1 },
  { href: "/login", priority: 0.7 },
  { href: "/register", priority: 0.7 },
  { href: "/test", priority: 0.8 },
];

export default function sitemap(): MetadataRoute.Sitemap {
  return PUBLIC_ROUTES.map(({ href, priority }) => ({
    url: `${siteConfig.url}${href === "/" ? "" : href}`,
    changeFrequency: "monthly",
    priority,
  }));
}
