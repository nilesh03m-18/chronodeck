"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowRight, X } from "lucide-react";
import { useRouter } from "next/navigation";
import {
  normalizeRoomCode,
  ROOM_CODE_ALPHABET,
  sanitizeCallsign,
} from "@/lib/jamProtocol";
import { useJamStore } from "@/store/jamStore";

interface JoinRoomModalProps {
  onClose: () => void;
}

const ALLOWED_CHARS = new Set(ROOM_CODE_ALPHABET.split(""));

export function JoinRoomModal({ onClose }: JoinRoomModalProps) {
  const router = useRouter();
  const initialCallsign = useJamStore.getState().callsign;

  const [codeInput, setCodeInput] = useState("");
  const [callsignInput, setCallsignInput] = useState(initialCallsign);
  const [error, setError] = useState<string | null>(null);
  const codeInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    codeInputRef.current?.focus();
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.code === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [onClose]);

  const handleCodeChange = (raw: string) => {
    const upper = raw.toUpperCase();
    let filtered = "";
    for (let i = 0; i < upper.length && filtered.length < 4; i++) {
      const ch = upper[i];
      if (ch && ALLOWED_CHARS.has(ch)) {
        filtered += ch;
      }
    }
    setCodeInput(filtered);
    if (error) setError(null);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const normalized = normalizeRoomCode(codeInput);
    if (!normalized) {
      setError("ENTER A 4-CHARACTER ROOM CODE (E.G. XK92)");
      return;
    }
    const cleanCallsign = sanitizeCallsign(callsignInput, "");
    if (cleanCallsign) {
      useJamStore.getState().setSelfCallsign(cleanCallsign);
    }
    onClose();
    router.push(`/room/${normalized}`);
  };

  return (
    <div
      className="animate-hud-fade pointer-events-auto fixed inset-0 z-30 flex items-center justify-center bg-black/55 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="w-full max-w-sm rounded-[8px] border border-white/[0.10] bg-[#101317]/92 p-5 font-mono text-[#ECEEF2] backdrop-blur-xl"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="Join Jam Room"
      >
        <div className="mb-4 flex items-center justify-between border-b border-white/[0.08] pb-3">
          <div className="flex items-center gap-2.5">
            <span className="h-2 w-2 rounded-full bg-[#FF5500]" />
            <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#ECEEF2]">
              JOIN JAM ROOM
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="inline-flex cursor-pointer items-center gap-1 rounded-[4px] border border-white/[0.08] bg-white/[0.04] px-2 py-1 text-[10px] uppercase tracking-[0.14em] text-[#8A9099] transition-colors hover:bg-white/[0.08] hover:text-[#ECEEF2]"
          >
            <span>ESC</span>
            <X className="h-3 w-3" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <label
              htmlFor="jam-room-code-input"
              className="block text-[10px] uppercase tracking-[0.14em] text-[#8A9099]"
            >
              ROOM CODE (4 CHARS)
            </label>
            <input
              id="jam-room-code-input"
              ref={codeInputRef}
              type="text"
              value={codeInput}
              onChange={(e) => handleCodeChange(e.target.value)}
              placeholder="XK92"
              maxLength={4}
              autoComplete="off"
              spellCheck={false}
              className="w-full rounded-[5px] border border-white/[0.12] bg-white/[0.04] px-3 py-2.5 font-mono text-lg font-semibold uppercase tracking-[0.35em] text-[#ECEEF2] placeholder:text-white/20 focus:border-[#FF5500] focus:outline-none"
            />
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="jam-callsign-input"
              className="block text-[10px] uppercase tracking-[0.14em] text-[#8A9099]"
            >
              OPERATOR CALLSIGN (OPTIONAL)
            </label>
            <input
              id="jam-callsign-input"
              type="text"
              value={callsignInput}
              onChange={(e) =>
                setCallsignInput(e.target.value.toUpperCase().slice(0, 12))
              }
              placeholder="OP-02"
              maxLength={12}
              autoComplete="off"
              spellCheck={false}
              className="w-full rounded-[5px] border border-white/[0.10] bg-white/[0.03] px-3 py-2 font-mono text-xs uppercase tracking-[0.14em] text-[#ECEEF2] placeholder:text-white/20 focus:border-white/30 focus:outline-none"
            />
          </div>

          {error && (
            <div className="rounded-[4px] border border-[#EF4444]/40 bg-[#EF4444]/10 px-2.5 py-1.5 text-[10px] uppercase tracking-[0.12em] text-[#FCA5A5]">
              {error}
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="cursor-pointer rounded-[4px] border border-white/[0.08] bg-white/[0.03] px-3 py-2 text-[10px] uppercase tracking-[0.14em] text-[#8A9099] transition-colors hover:bg-white/[0.07] hover:text-[#ECEEF2]"
            >
              CANCEL
            </button>
            <button
              type="submit"
              disabled={codeInput.length !== 4}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-[4px] bg-[#FF5500] px-3.5 py-2 text-[10px] font-semibold uppercase tracking-[0.14em] text-[#111317] transition-colors hover:bg-[#FF661A] disabled:cursor-not-allowed disabled:opacity-40"
            >
              <span>JOIN ROOM</span>
              <ArrowRight className="h-3 w-3" />
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
