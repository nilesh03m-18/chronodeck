import type { Metadata } from "next";
import Link from "next/link";
import { ChronoDeckLoader } from "@/components/ChronoDeckLoader";
import { generateRoomCode, normalizeRoomCode } from "@/lib/jamProtocol";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ code: string }>;
}): Promise<Metadata> {
  const { code } = await params;
  const normalized = normalizeRoomCode(code);

  if (!normalized) {
    return {
      title: "Invalid Jam Room",
      description: "Invalid ChronoDeck MK-I multiplayer room code.",
      robots: {
        index: false,
        follow: false,
      },
    };
  }

  const title = `Join Live Jam Room · ${normalized}`;
  const description = `Join live ChronoDeck MK-I multiplayer synth room ${normalized} with shared transport clock sync, 3D ghost hands, and 4-track tape looping.`;

  return {
    title,
    description,
    openGraph: {
      type: "website",
      title: `${title} | ChronoDeck MK-I`,
      description,
      url: `/room/${normalized}`,
    },
    twitter: {
      card: "summary_large_image",
      title: `${title} | ChronoDeck MK-I`,
      description,
    },
    robots: {
      index: false,
      follow: false,
    },
  };
}

export default async function JamRoomPage({
  params,
}: {
  params: Promise<{ code: string }>;
}) {
  const { code } = await params;
  const normalized = normalizeRoomCode(code);

  if (!normalized) {
    const freshCode = generateRoomCode();
    return (
      <div className="flex h-screen w-screen flex-col items-center justify-center bg-[#0B0D0F] p-6 font-mono text-[#ECEEF2]">
        <div className="w-full max-w-md rounded-[8px] border border-white/[0.10] bg-[#101317]/95 p-6">
          <div className="mb-3 flex items-center gap-2.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-[#FF5500]">
            <span className="h-2 w-2 rounded-full bg-[#FF5500]" />
            <span>CHRONODECK MK-I // INVALID ROOM CODE</span>
          </div>
          <p className="mb-5 text-xs leading-relaxed tracking-[0.04em] text-[#8A9099]">
            Room codes must be 4 valid uppercase characters (excluding ambiguous
            O/0/I/1). Received: <span className="text-[#ECEEF2]">{code}</span>
          </p>
          <div className="flex items-center gap-3">
            <Link
              href={`/room/${freshCode}`}
              className="rounded-[4px] bg-[#FF5500] px-3.5 py-2 text-[10px] font-semibold uppercase tracking-[0.14em] text-[#111317] transition-colors hover:bg-[#FF661A]"
            >
              CREATE {freshCode}
            </Link>
            <Link
              href="/"
              className="rounded-[4px] border border-white/[0.10] bg-white/[0.04] px-3.5 py-2 text-[10px] uppercase tracking-[0.14em] text-[#ECEEF2] transition-colors hover:bg-white/[0.08]"
            >
              RETURN SOLO
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return <ChronoDeckLoader roomCode={normalized} />;
}
