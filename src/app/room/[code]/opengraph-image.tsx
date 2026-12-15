import { ImageResponse } from "next/og";
import { normalizeRoomCode, PLAYER_PALETTE } from "@/lib/jamProtocol";

export const alt = "Join ChronoDeck MK-I Live Jam Room";
export const size = {
  width: 1200,
  height: 630,
};
export const contentType = "image/png";

const PLAYER_SLOTS = [
  { callsign: "OP-01", color: PLAYER_PALETTE[0] },
  { callsign: "OP-02", color: PLAYER_PALETTE[1] },
  { callsign: "OP-03", color: PLAYER_PALETTE[2] },
  { callsign: "OP-04", color: PLAYER_PALETTE[3] },
] as const;

const ROOM_FEATURES = [
  "SHARED CLOCK SYNC",
  "3D GHOST HANDS",
  "4-TRACK TAPE LOOPER",
  "MAX 4 PLAYERS",
] as const;

const ROOM_WAVE = [16, 42, 26, 56, 38, 62, 32, 48, 58, 28, 44, 22] as const;

export default async function Image({
  params,
}: {
  params: Promise<{ code: string }>;
}) {
  const { code } = await params;
  const roomCode = normalizeRoomCode(code) ?? "LIVE";

  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          backgroundColor: "#0B0D0F",
          padding: 28,
          fontFamily: "monospace",
          color: "#ECEEF2",
        }}
      >
        <div
          style={{
            width: "100%",
            height: "100%",
            display: "flex",
            flexDirection: "column",
            justifyContent: "space-between",
            backgroundColor: "#0E1115",
            border: "1px solid #232830",
            borderRadius: 12,
            padding: "36px 44px",
          }}
        >
          {/* Top Bar */}
          <div
            style={{
              display: "flex",
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-between",
              borderBottom: "1px solid #1E232B",
              paddingBottom: 20,
            }}
          >
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: 10,
                backgroundColor: "#FF5500",
                color: "#111317",
                borderRadius: 6,
                padding: "8px 16px",
                fontSize: 15,
                fontWeight: 700,
                letterSpacing: "0.14em",
              }}
            >
              <div
                style={{
                  width: 9,
                  height: 9,
                  borderRadius: 999,
                  backgroundColor: "#111317",
                }}
              />
              <span>LIVE JAM SESSION</span>
            </div>

            <span
              style={{
                fontSize: 16,
                letterSpacing: "0.18em",
                color: "#8A9099",
              }}
            >
              CHRONODECK // MK-I
            </span>
          </div>

          {/* Main Room Invitation */}
          <div
            style={{
              display: "flex",
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 36,
            }}
          >
            <div
              style={{
                display: "flex",
                flexDirection: "column",
                gap: 18,
                flex: 1,
              }}
            >
              <span
                style={{
                  fontSize: 54,
                  fontWeight: 700,
                  letterSpacing: "0.06em",
                  color: "#ECEEF2",
                }}
              >
                JOIN LIVE JAM ROOM · {roomCode}
              </span>
              <span
                style={{
                  fontSize: 19,
                  letterSpacing: "0.12em",
                  color: "#8A9099",
                }}
              >
                REAL-TIME MULTIPLAYER 3D SYNTHESIZER SESSION
              </span>

              {/* 4 Player Slot Badges */}
              <div
                style={{
                  display: "flex",
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 14,
                  marginTop: 8,
                }}
              >
                {PLAYER_SLOTS.map((slot) => (
                  <div
                    key={slot.callsign}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 10,
                      padding: "10px 16px",
                      borderRadius: 6,
                      border: "1px solid #232830",
                      backgroundColor: "#12161B",
                    }}
                  >
                    <div
                      style={{
                        width: 11,
                        height: 11,
                        borderRadius: 999,
                        backgroundColor: slot.color,
                      }}
                    />
                    <span
                      style={{
                        fontSize: 14,
                        letterSpacing: "0.14em",
                        color: "#ECEEF2",
                      }}
                    >
                      {slot.callsign}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            {/* Right Telemetry Mini-Box */}
            <div
              style={{
                width: 280,
                display: "flex",
                flexDirection: "column",
                gap: 14,
                backgroundColor: "#07090B",
                border: "1px solid #232830",
                borderRadius: 10,
                padding: 20,
              }}
            >
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  fontSize: 13,
                  letterSpacing: "0.15em",
                  color: "#8A9099",
                }}
              >
                <span>ROOM CODE</span>
                <span style={{ color: "#FF5500", fontWeight: 700 }}>
                  {roomCode}
                </span>
              </div>
              <div
                style={{
                  height: 76,
                  display: "flex",
                  flexDirection: "row",
                  alignItems: "flex-end",
                  justifyContent: "space-between",
                  gap: 6,
                  borderTop: "1px solid #191E26",
                  borderBottom: "1px solid #191E26",
                  padding: "10px 2px",
                }}
              >
                {ROOM_WAVE.map((height, idx) => (
                  <div
                    key={idx}
                    style={{
                      flex: 1,
                      height,
                      backgroundColor: "#10B981",
                      borderRadius: 2,
                      display: "flex",
                    }}
                  />
                ))}
              </div>
              <span
                style={{
                  fontSize: 12,
                  letterSpacing: "0.14em",
                  color: "#717882",
                }}
              >
                CLICK LINK TO JOIN SESSION
              </span>
            </div>
          </div>

          {/* Bottom Spec Strip */}
          <div
            style={{
              display: "flex",
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-between",
              borderTop: "1px solid #1E232B",
              paddingTop: 20,
            }}
          >
            <div style={{ display: "flex", flexDirection: "row", gap: 12 }}>
              {ROOM_FEATURES.map((item) => (
                <div
                  key={item}
                  style={{
                    display: "flex",
                    padding: "8px 14px",
                    borderRadius: 5,
                    border: "1px solid #232830",
                    backgroundColor: "#12161B",
                    fontSize: 13,
                    letterSpacing: "0.14em",
                    color: "#B8BEC8",
                  }}
                >
                  {item}
                </div>
              ))}
            </div>
            <span
              style={{
                fontSize: 14,
                letterSpacing: "0.16em",
                color: "#717882",
              }}
            >
              /ROOM/{roomCode}
            </span>
          </div>
        </div>
      </div>
    ),
    {
      ...size,
    }
  );
}
