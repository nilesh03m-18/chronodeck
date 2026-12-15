"use client";

import dynamic from "next/dynamic";

const ChronoDeckViewport = dynamic(
  () =>
    import("@/components/ChronoDeckViewport").then(
      (mod) => mod.ChronoDeckViewport
    ),
  {
    ssr: false,
    loading: () => (
      <div className="flex h-screen w-screen items-center justify-center bg-[#E6E9EF] font-mono text-xs tracking-[0.16em] text-[#23262D]">
        <div className="flex items-center gap-2.5 border border-[#C9CFD9] bg-[#F4F5F7] px-4 py-2.5">
          <span className="h-2 w-2 rounded-full bg-[#FF5500]" />
          <span>CHRONODECK MK-I // INITIALIZING OPTICS</span>
        </div>
      </div>
    ),
  }
);

interface ChronoDeckLoaderProps {
  roomCode?: string;
}

export function ChronoDeckLoader({ roomCode }: ChronoDeckLoaderProps) {
  return <ChronoDeckViewport roomCode={roomCode} />;
}
