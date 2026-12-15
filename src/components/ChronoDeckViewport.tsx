"use client";

import { Component, type ErrorInfo, type ReactNode } from "react";
import { AudioBridge } from "@/components/AudioBridge";
import { JamRoomBridge } from "@/components/JamRoomBridge";
import { KeyboardController } from "@/components/KeyboardController";
import { PatchUrlBridge } from "@/components/PatchUrlBridge";
import { StudioHud } from "@/components/StudioHud";
import { StudioStage } from "@/scene/StudioStage";

interface BoundaryProps {
  children: ReactNode;
}

interface BoundaryState {
  hasError: boolean;
  message: string;
}

class WebGLBoundary extends Component<BoundaryProps, BoundaryState> {
  constructor(props: BoundaryProps) {
    super(props);
    this.state = { hasError: false, message: "" };
  }

  static getDerivedStateFromError(error: Error): BoundaryState {
    return {
      hasError: true,
      message: error.message || "WebGL initialization error",
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error("ChronoDeck WebGL Boundary:", error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex h-screen w-screen flex-col items-center justify-center bg-[#15171B] p-6 font-mono text-[#E8EAEF]">
          <div className="max-w-md border border-[#2C313C] bg-[#181B21] p-6">
            <div className="mb-2 flex items-center gap-2 text-xs font-semibold tracking-widest text-[#FF5500]">
              <span className="h-2 w-2 rounded-full bg-[#FF5500]" />
              CHRONODECK MK-I // GRAPHICS FAULT
            </div>
            <p className="text-xs leading-relaxed text-[#A7AEBC]">
              Hardware WebGL context could not be initialized in this browser
              environment: {this.state.message}
            </p>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

interface ChronoDeckViewportProps {
  roomCode?: string;
}

export function ChronoDeckViewport({ roomCode }: ChronoDeckViewportProps) {
  return (
    <WebGLBoundary>
      <main className="relative h-screen w-screen touch-none select-none overflow-hidden">
        <StudioStage />
        <StudioHud />
        <KeyboardController />
        <AudioBridge />
        {!roomCode ? <PatchUrlBridge /> : null}
        {roomCode ? <JamRoomBridge roomCode={roomCode} /> : null}
      </main>
    </WebGLBoundary>
  );
}
