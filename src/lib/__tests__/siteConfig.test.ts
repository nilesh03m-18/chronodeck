import { describe, expect, it } from "vitest";
import { DEFAULT_JAM_WS_URL, resolveJamWsUrl } from "../jamClient";
import { DEFAULT_SITE_URL, getSiteMetadataBase, getSiteUrl } from "../siteConfig";

describe("siteConfig & WS URL helpers", () => {
  it("normalizes valid http/https site URLs and falls back safely", () => {
    expect(getSiteUrl("")).toBe(DEFAULT_SITE_URL);
    expect(getSiteUrl("https://chronodeck.vercel.app/")).toBe(
      "https://chronodeck.vercel.app"
    );
    expect(getSiteUrl("  https://chronodeck.app/room/XK92  ")).toBe(
      "https://chronodeck.app"
    );
    expect(getSiteUrl("ftp://chronodeck.app")).toBe(DEFAULT_SITE_URL);
    expect(getSiteUrl("not a url")).toBe(DEFAULT_SITE_URL);
    expect(getSiteMetadataBase("https://chronodeck.vercel.app/").origin).toBe(
      "https://chronodeck.vercel.app"
    );
  });

  it("validates ws:// and wss:// Jam Server endpoints", () => {
    expect(resolveJamWsUrl("")).toBe(DEFAULT_JAM_WS_URL);
    expect(resolveJamWsUrl("wss://chronodeck-jam.onrender.com/")).toBe(
      "wss://chronodeck-jam.onrender.com"
    );
    expect(resolveJamWsUrl("ws://127.0.0.1:4001")).toBe("ws://127.0.0.1:4001");
    expect(resolveJamWsUrl("https://not-a-ws-url.example")).toBe(
      DEFAULT_JAM_WS_URL
    );
    expect(resolveJamWsUrl("invalid-url")).toBe(DEFAULT_JAM_WS_URL);
  });
});
