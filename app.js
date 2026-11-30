/**
 * UI wiring for the Streaming QR prototype
 */

document.addEventListener("DOMContentLoaded", () => {
  const payloadEl = document.getElementById("payload");
  const fpsEl = document.getElementById("fps");
  const fpsLabel = document.getElementById("fps-label");
  const chunkEl = document.getElementById("chunk-size");
  const chunkLabel = document.getElementById("chunk-label");
  const startEncodeBtn = document.getElementById("start-encode");
  const stopEncodeBtn = document.getElementById("stop-encode");

  const startCamBtn = document.getElementById("start-camera");
  const stopCamBtn = document.getElementById("stop-camera");
  const resetBtn = document.getElementById("reset-decode");

  // Live labels
  fpsEl.addEventListener("input", () => {
    fpsLabel.textContent = fpsEl.value;
  });
  chunkEl.addEventListener("input", () => {
    chunkLabel.textContent = chunkEl.value;
  });

  // Encoder controls
  startEncodeBtn.addEventListener("click", () => {
    const text = payloadEl.value || "";
    const fps = parseInt(fpsEl.value, 10);
    const chunkSize = parseInt(chunkEl.value, 10);
    Encoder.start(text, chunkSize, fps);
    startEncodeBtn.disabled = true;
    stopEncodeBtn.disabled = false;
  });

  stopEncodeBtn.addEventListener("click", () => {
    Encoder.stop();
    startEncodeBtn.disabled = false;
    stopEncodeBtn.disabled = true;
  });

  // Decoder controls
  startCamBtn.addEventListener("click", async () => {
    startCamBtn.disabled = true;
    await Decoder.startCamera();
    if (document.getElementById("video").srcObject) {
      stopCamBtn.disabled = false;
    } else {
      startCamBtn.disabled = false;
    }
  });

  stopCamBtn.addEventListener("click", () => {
    Decoder.stopCamera();
    startCamBtn.disabled = false;
    stopCamBtn.disabled = true;
  });

  resetBtn.addEventListener("click", () => {
    Decoder.reset();
  });

  // Draw a friendly initial QR on the sticker so it never looks empty
  Encoder.drawQR("Scan me! – Streaming QR prototype ready");
});
