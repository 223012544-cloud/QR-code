/**
 * Streaming QR Decoder
 * Uses camera + jsQR to collect sequenced chunks and reassemble.
 */

const Decoder = (() => {
  let stream = null;
  let animId = null;
  let collected = new Map(); // index -> { data: Uint8Array, checksum }
  let expectedTotal = null;
  let lastScan = 0;

  const video = () => document.getElementById("video");
  const scanCanvas = () => document.getElementById("scan-canvas");
  const statusEl = () => document.getElementById("decode-status");
  const progressEl = () => document.getElementById("progress");
  const resultEl = () => document.getElementById("result");

  function setStatus(msg, active = false) {
    const el = statusEl();
    el.textContent = msg;
    el.classList.toggle("active", active);
  }

  function updateProgress() {
    const got = collected.size;
    const total = expectedTotal ?? "?";
    progressEl().textContent = `Chunks: ${got} / ${total}`;
  }

  function tryReassemble() {
    if (expectedTotal === null || collected.size < expectedTotal) return false;

    // Verify we have every index 0..n-1
    for (let i = 0; i < expectedTotal; i++) {
      if (!collected.has(i)) return false;
    }

    // Concatenate in order
    const parts = [];
    for (let i = 0; i < expectedTotal; i++) {
      const item = collected.get(i);
      // Optional: re-check checksum
      let sum = 0;
      item.data.forEach((b) => (sum = (sum + b) % 256));
      if (sum !== item.checksum) {
        setStatus(`Checksum fail on chunk ${i}`, false);
        return false;
      }
      parts.push(item.data);
    }

    const totalLen = parts.reduce((acc, p) => acc + p.length, 0);
    const combined = new Uint8Array(totalLen);
    let offset = 0;
    for (const p of parts) {
      combined.set(p, offset);
      offset += p.length;
    }

    const text = new TextDecoder().decode(combined);
    resultEl().value = text;
    setStatus(`Complete! Recovered ${totalLen} bytes`, true);
    return true;
  }

  function processFrame() {
    const v = video();
    if (!v || v.readyState !== v.HAVE_ENOUGH_DATA) {
      animId = requestAnimationFrame(processFrame);
      return;
    }

    const c = scanCanvas();
    const w = v.videoWidth;
    const h = v.videoHeight;
    if (w === 0 || h === 0) {
      animId = requestAnimationFrame(processFrame);
      return;
    }

    c.width = w;
    c.height = h;
    const ctx = c.getContext("2d", { willReadFrequently: true });
    ctx.drawImage(v, 0, 0, w, h);
    const imageData = ctx.getImageData(0, 0, w, h);

    const code = jsQR(imageData.data, imageData.width, imageData.height, {
      inversionAttempts: "dontInvert",
    });

    if (code && code.data) {
      const now = performance.now();
      // Throttle identical rapid scans a little
      if (now - lastScan > 80) {
        lastScan = now;
        handlePayload(code.data);
      }
    }

    animId = requestAnimationFrame(processFrame);
  }

  function handlePayload(raw) {
    let obj;
    try {
      obj = JSON.parse(raw);
    } catch {
      return; // not our format
    }

    if (
      typeof obj.i !== "number" ||
      typeof obj.n !== "number" ||
      typeof obj.d !== "string" ||
      typeof obj.c !== "number"
    ) {
      return;
    }

    const { i, n, d, c } = obj;
    if (expectedTotal === null) {
      expectedTotal = n;
    } else if (expectedTotal !== n) {
      // Different stream started — reset
      collected.clear();
      expectedTotal = n;
      resultEl().value = "";
    }

    if (collected.has(i)) {
      updateProgress();
      return; // already have it
    }

    // Decode base64 back to bytes
    try {
      const binary = atob(d);
      const bytes = new Uint8Array(binary.length);
      for (let j = 0; j < binary.length; j++) {
        bytes[j] = binary.charCodeAt(j);
      }
      collected.set(i, { data: bytes, checksum: c });
      updateProgress();
      setStatus(`Got chunk ${i + 1}/${n}`, true);

      if (tryReassemble()) {
        // keep collecting in case of later frames, but we have the data
      }
    } catch (e) {
      console.warn("Chunk decode error", e);
    }
  }

  async function startCamera() {
    if (stream) return;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "environment", width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false,
      });
      const v = video();
      v.srcObject = stream;
      await v.play();
      setStatus("Camera active – point at the QR stream", true);
      animId = requestAnimationFrame(processFrame);
    } catch (err) {
      console.error(err);
      setStatus("Camera permission denied or unavailable");
      stream = null;
    }
  }

  function stopCamera() {
    if (animId) {
      cancelAnimationFrame(animId);
      animId = null;
    }
    if (stream) {
      stream.getTracks().forEach((t) => t.stop());
      stream = null;
    }
    const v = video();
    v.srcObject = null;
    setStatus("Camera off");
  }

  function reset() {
    collected.clear();
    expectedTotal = null;
    resultEl().value = "";
    updateProgress();
    setStatus(stream ? "Camera active – waiting for stream" : "Camera off");
  }

  return { startCamera, stopCamera, reset };
})();
