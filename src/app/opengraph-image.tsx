import { ImageResponse } from "next/og";

export const alt =
  "ChronoDeck MK-I — Tactile 3D Browser Synthesizer & Multiplayer Jam Room";
export const size = {
  width: 1200,
  height: 630,
};
export const contentType = "image/png";

const ENCODER_DOTS = [
  { label: "CUTOFF", color: "#2563EB" },
  { label: "RESO", color: "#EAB308" },
  { label: "WARMTH", color: "#374151" },
  { label: "SPACE", color: "#FF5500" },
] as const;

const WAVE_BARS = [18, 34, 52, 28, 66, 44, 72, 38, 60, 48, 30, 64, 42, 24] as const;

const SPEC_BADGES = [
  "WEBGL PBR",
  "AUDIOWORKLET DSP",
  "4P JAM ROOMS",
  ".WAV EXPORT",
] as const;

export default function Image() {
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
          {/* Top Header */}
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              borderBottom: "1px solid #1E232B",
              paddingBottom: 20,
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
              <div
                style={{
                  width: 10,
                  height: 10,
                  borderRadius: 999,
                  backgroundColor: "#10B981",
                }}
              />
              <span
                style={{
                  fontSize: 18,
                  fontWeight: 700,
                  letterSpacing: "0.18em",
                  color: "#ECEEF2",
                }}
              >
                CHRONODECK // MK-I
              </span>
            </div>
            <span
              style={{
                fontSize: 15,
                letterSpacing: "0.16em",
                color: "#717882",
              }}
            >
              MODEL CD-01 · 48KHZ DSP
            </span>
          </div>

          {/* Center Hero */}
          <div
            style={{
              display: "flex",
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 36,
            }}
          >
            {/* Left Copy & Encoders */}
            <div
              style={{
                display: "flex",
                flexDirection: "column",
                flex: 1,
                gap: 20,
              }}
            >
              <div
                style={{
                  display: "flex",
                  flexDirection: "column",
                  gap: 12,
                }}
              >
                <span
                  style={{
                    fontSize: 54,
                    fontWeight: 700,
                    letterSpacing: "0.06em",
                    lineHeight: 1.05,
                    color: "#ECEEF2",
                  }}
                >
                  CHRONODECK // MK-I
                </span>
                <span
                  style={{
                    fontSize: 18,
                    letterSpacing: "0.1em",
                    lineHeight: 1.45,
                    color: "#8A9099",
                  }}
                >
                  TACTILE 3D BROWSER SYNTHESIZER &amp; MULTIPLAYER JAM ROOM
                </span>
              </div>

              {/* Signature 4 Rotary Encoders */}
              <div
                style={{
                  display: "flex",
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 22,
                  marginTop: 8,
                }}
              >
                {ENCODER_DOTS.map((enc) => (
                  <div
                    key={enc.label}
                    style={{
                      display: "flex",
                      flexDirection: "column",
                      alignItems: "center",
                      gap: 8,
                    }}
                  >
                    <div
                      style={{
                        width: 52,
                        height: 52,
                        borderRadius: 999,
                        border: "1px solid #2A303A",
                        backgroundColor: "#14181F",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                      }}
                    >
                      <div
                        style={{
                          width: 34,
                          height: 34,
                          borderRadius: 999,
                          backgroundColor: enc.color,
                          display: "flex",
                        }}
                      />
                    </div>
                    <span
                      style={{
                        fontSize: 11,
                        letterSpacing: "0.14em",
                        color: "#717882",
                      }}
                    >
                      {enc.label}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            {/* Right Procedural OLED Module */}
            <div
              style={{
                width: 390,
                display: "flex",
                flexDirection: "column",
                gap: 18,
                backgroundColor: "#07090B",
                border: "1px solid #232830",
                borderRadius: 10,
                padding: 22,
              }}
            >
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  fontSize: 13,
                  letterSpacing: "0.16em",
                  color: "#8A9099",
                }}
              >
                <span>OLED // TAPE</span>
                <span style={{ color: "#10B981" }}>120.0 BPM</span>
              </div>

              {/* Twin Tape Reels */}
              <div
                style={{
                  display: "flex",
                  flexDirection: "row",
                  alignItems: "center",
                  justifyContent: "space-around",
                  padding: "6px 0",
                }}
              >
                <div
                  style={{
                    width: 64,
                    height: 64,
                    borderRadius: 999,
                    border: "2px solid #2A313C",
                    backgroundColor: "#0D1014",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  <div
                    style={{
                      width: 18,
                      height: 18,
                      borderRadius: 999,
                      border: "2px solid #ECEEF2",
                      display: "flex",
                    }}
                  />
                </div>
                <div
                  style={{
                    width: 64,
                    height: 64,
                    borderRadius: 999,
                    border: "2px solid #2A313C",
                    backgroundColor: "#0D1014",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  <div
                    style={{
                      width: 18,
                      height: 18,
                      borderRadius: 999,
                      border: "2px solid #FF5500",
                      display: "flex",
                    }}
                  />
                </div>
              </div>

              {/* Emerald Waveform Bars */}
              <div
                style={{
                  height: 78,
                  display: "flex",
                  flexDirection: "row",
                  alignItems: "flex-end",
                  justifyContent: "space-between",
                  gap: 6,
                  borderTop: "1px solid #191E26",
                  borderBottom: "1px solid #191E26",
                  padding: "10px 4px",
                }}
              >
                {WAVE_BARS.map((height, idx) => (
                  <div
                    key={idx}
                    style={{
                      flex: 1,
                      height,
                      backgroundColor: idx % 4 === 2 ? "#34D399" : "#10B981",
                      borderRadius: 2,
                      display: "flex",
                    }}
                  />
                ))}
              </div>

              {/* 16-Step Sequencer LED Strip */}
              <div
                style={{
                  display: "flex",
                  flexDirection: "row",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 6,
                }}
              >
                {Array.from({ length: 16 }, (_, idx) => {
                  const isPlayhead = idx === 4;
                  const isProgrammed = idx % 4 === 0 || idx === 6 || idx === 10;
                  return (
                    <div
                      key={idx}
                      style={{
                        flex: 1,
                        height: 8,
                        borderRadius: 2,
                        backgroundColor: isPlayhead
                          ? "#10B981"
                          : isProgrammed
                            ? "#F59E0B"
                            : "#1D222B",
                        display: "flex",
                      }}
                    />
                  );
                })}
              </div>
            </div>
          </div>

          {/* Bottom Hairline Spec Bar */}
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
              {SPEC_BADGES.map((badge) => (
                <div
                  key={badge}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    padding: "8px 14px",
                    borderRadius: 5,
                    border: "1px solid #232830",
                    backgroundColor: "#12161B",
                    fontSize: 13,
                    letterSpacing: "0.14em",
                    color: "#B8BEC8",
                  }}
                >
                  {badge}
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
              CHRONODECK.APP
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
