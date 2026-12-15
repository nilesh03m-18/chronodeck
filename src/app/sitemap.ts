import type { MetadataRoute } from "next";
import { getSiteUrl } from "@/lib/siteConfig";

export default function sitemap(): MetadataRoute.Sitemap {
  return [
    {
      url: getSiteUrl(),
      lastModified: "2026-12-15",
      changeFrequency: "weekly",
      priority: 1,
    },
  ];
}
