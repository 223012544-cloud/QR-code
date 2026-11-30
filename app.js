/**
 * UI wiring for Ubuqili Buyaphela QR Transfer
 */
document.addEventListener("DOMContentLoaded", () => {
  const fileInput = document.getElementById("file-input");
  const clearFileBtn = document.getElementById("clear-file");
  const fileInfo = document.getElementById("file-info");
  const payloadEl = document.getElementById("payload");

  const fpsEl = document.getElementById("fps");
  const fpsLabel = document.getElementById("fps-label");
  const chunkEl = document.getElementById("chunk-size");
  const chunkLabel = document.getElementById("chunk-label");
  const startEncodeBtn = document.getElementById("start-encode");
  const stopEncodeBtn = document.getElementById("stop-encode");

  const startCamBtn = document.getElementById("start-camera");
  const stopCamBtn = document.getElementById("stop-camera");
  const loopbackBtn = document.getElementById("loopback-decode");
  const resetBtn = document.getElementById("reset-decode");

  let selectedFileBytes = null;
  let selectedFileMeta = null;

  // File selection handler
  fileInput.addEventListener("change", async (e) => {
    const file = e.target.files[0];
    if (!file) {
      selectedFileBytes = null;
      selectedFileMeta = null;
      fileInfo.textContent = "Mode: Plain text";
      clearFileBtn.hidden = true;
      return;
    }

    const buf = await file.arrayBuffer();
    selectedFileBytes = new Uint8Array(buf);
    selectedFileMeta = {
      name: file.name,
      type: file.type || "application/octet-stream",
      isFile: true,
    };
    fileInfo.textContent = `File ready: ${file.name} (${(file.size / 1024).toFixed(1)} KB)`;
    clearFileBtn.hidden = false;
  });

  clearFileBtn.addEventListener("click", () => {
    fileInput.value = "";
    selectedFileBytes = null;
    selectedFileMeta = null;
    fileInfo.textContent = "Mode: Plain text";
    clearFileBtn.hidden = true;
  });

  // Live slider labels
  fpsEl.addEventListener("input", () => {
    fpsLabel.textContent = fpsEl.value;
  });

  chunkEl.addEventListener("input", () => {
    chunkLabel.textContent = chunkEl.value;
  });

  // Encoder controls
  startEncodeBtn.addEventListener("click", () => {
    const fps = parseInt(fpsEl.value, 10);
    const chunkSize = parseInt(chunkEl.value, 10);

    if (selectedFileBytes && selectedFileMeta) {
      Encoder.startBytes(selectedFileBytes, chunkSize, fps, selectedFileMeta);
    } else {
      const text = payloadEl.value || "";
      Encoder.start(text, chunkSize, fps);
    }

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

  loopbackBtn.addEventListener("click", () => {
    Decoder.reset();
    Decoder.startLoopback();
  });

  resetBtn.addEventListener("click", () => {
    Decoder.reset();
  });

  // Draw initial QR code on load
  Encoder.drawQR("Scan me! – Ubuqili Buyaphela QR Transfer ready");
});
