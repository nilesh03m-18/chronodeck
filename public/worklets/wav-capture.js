class ChronoDeckWavCaptureProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.chunkSize = 4096;
    this.bufL = new Float32Array(this.chunkSize);
    this.bufR = new Float32Array(this.chunkSize);
    this.writeIdx = 0;
    this.capturing = false;
    this.maxFrames = 0;
    this.capturedFrames = 0;
    this.batchPeak = 0;

    this.port.onmessage = (event) => {
      const msg = event.data;
      if (!msg || typeof msg.type !== "string") return;

      if (msg.type === "start") {
        const rawMax = typeof msg.maxFrames === "number" ? msg.maxFrames : 0;
        this.maxFrames = Math.max(1, Math.floor(rawMax));
        this.capturedFrames = 0;
        this.writeIdx = 0;
        this.batchPeak = 0;
        this.capturing = true;
      } else if (msg.type === "stop") {
        if (this.capturing) {
          this.capturing = false;
          this.flush(true);
        }
      }
    };
  }

  flush(done) {
    const frames = this.writeIdx;
    const left = frames > 0 ? this.bufL.slice(0, frames) : new Float32Array(0);
    const right = frames > 0 ? this.bufR.slice(0, frames) : new Float32Array(0);

    this.port.postMessage(
      {
        type: "chunk",
        left,
        right,
        frames,
        peak: this.batchPeak,
        totalFrames: this.capturedFrames,
        done,
      },
      [left.buffer, right.buffer]
    );

    this.writeIdx = 0;
    this.batchPeak = 0;
  }

  process(inputs) {
    if (!this.capturing) {
      return true;
    }

    const input = inputs[0];
    const inL = input && input[0];
    if (!inL || inL.length === 0) {
      return true;
    }
    const inR = (input && input[1]) || inL;

    const blockLen = inL.length;
    for (let i = 0; i < blockLen; i++) {
      if (this.capturedFrames >= this.maxFrames) {
        break;
      }

      const l = inL[i] || 0;
      const r = inR[i] || 0;
      this.bufL[this.writeIdx] = l;
      this.bufR[this.writeIdx] = r;

      const absL = l < 0 ? -l : l;
      const absR = r < 0 ? -r : r;
      if (absL > this.batchPeak) this.batchPeak = absL;
      if (absR > this.batchPeak) this.batchPeak = absR;

      this.writeIdx += 1;
      this.capturedFrames += 1;

      if (this.writeIdx >= this.chunkSize) {
        const hitLimit = this.capturedFrames >= this.maxFrames;
        if (hitLimit) {
          this.capturing = false;
        }
        this.flush(hitLimit);
        if (hitLimit) {
          return true;
        }
      }
    }

    if (this.capturedFrames >= this.maxFrames && this.capturing) {
      this.capturing = false;
      this.flush(true);
    }

    return true;
  }
}

registerProcessor("chronodeck-wav-capture", ChronoDeckWavCaptureProcessor);
