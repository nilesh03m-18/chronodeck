"use client";

import { useEffect } from "react";
import { getPatchDefinition } from "@/audio/dspMath";
import {
  decodePatchToken,
  formatPatchSummary,
  readPatchTokenFromSearch,
} from "@/lib/patchCodec";
import { useJamStore } from "@/store/jamStore";
import { useSynthStore } from "@/store/useSynthStore";

/**
 * Hydrates solo ChronoDeck sessions from URL-encoded `?p=v1_...` patch tokens.
 * Never mounted on multiplayer `/room/[code]` routes so authoritative room state wins.
 */
export function PatchUrlBridge() {
  useEffect(() => {
    if (typeof window === "undefined") return;
    const token = readPatchTokenFromSearch(window.location.search);
    if (!token) return;

    const decoded = decodePatchToken(token);
    if (decoded.ok) {
      useSynthStore.getState().hydrateFromPatchPayload(decoded.data);
      const patch = getPatchDefinition(decoded.data.patchIndex);
      useJamStore
        .getState()
        .showHudToast(
          "PATCH LOADED",
          formatPatchSummary({
            bpm: decoded.data.bpm,
            patchLabel: patch.displayLabel,
          })
        );
    } else {
      useJamStore
        .getState()
        .showHudToast("INVALID PATCH URL", "LOADED DEFAULT GROOVE");
    }
  }, []);

  return null;
}
