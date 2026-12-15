export const SITE_NAME = "ChronoDeck MK-I";
export const DEFAULT_SITE_URL = "http://localhost:3000";

/**
 * Resolve a validated public HTTP/HTTPS site origin without a trailing slash.
 */
export function getSiteUrl(raw?: string): string {
  const candidate = (raw ?? process.env.NEXT_PUBLIC_SITE_URL ?? "").trim();
  if (!candidate) return DEFAULT_SITE_URL;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return DEFAULT_SITE_URL;
    }
    return parsed.origin;
  } catch {
    return DEFAULT_SITE_URL;
  }
}

export function getSiteMetadataBase(raw?: string): URL {
  return new URL(getSiteUrl(raw));
}
