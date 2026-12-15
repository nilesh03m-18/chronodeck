"use client";

import { useEffect } from "react";
import {
  JamClient,
  setActiveJamClient,
} from "@/lib/jamClient";
import { useJamStore } from "@/store/jamStore";

interface JamRoomBridgeProps {
  roomCode: string;
}

/**
 * Headless multiplayer WebSocket sync bridge mounted strictly inside /room/[code].
 * Solo visits to / never mount this component and remain 100% offline.
 */
export function JamRoomBridge({ roomCode }: JamRoomBridgeProps) {
  useEffect(() => {
    const storedCallsign = useJamStore.getState().callsign || undefined;
    const client = new JamClient({
      roomCode,
      initialCallsign: storedCallsign,
      seedFromLocalState: true,
    });
    setActiveJamClient(client);
    client.connect();

    return () => {
      setActiveJamClient(null);
      client.disconnect();
    };
  }, [roomCode]);

  return null;
}
