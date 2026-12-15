export type SceneCaptureCallback = () => HTMLCanvasElement | null;

let activeCaptureCallback: SceneCaptureCallback | null = null;

export function registerSceneCaptureCallback(
  callback: SceneCaptureCallback
): () => void {
  activeCaptureCallback = callback;
  return () => {
    if (activeCaptureCallback === callback) {
      activeCaptureCallback = null;
    }
  };
}

export function captureLiveSceneCanvas(): HTMLCanvasElement | null {
  return activeCaptureCallback ? activeCaptureCallback() : null;
}
