/**
 * Streaming QR Decoder
 * Reassembles plain text or binary files (audio, video, images, documents) and renders previews.
 */
const Decoder = (() => {
  let stream = null;
  let animId = null;
  let loopbackTimer = null;
  let collected = new Map();
  let expectedTotal = null;
  let lastScan = 0;
  let fileMeta = { name: "message.txt", type: "text/plain", isFile: false };

  const video = () => document.getElementById("video");
  const scanCanvas = () => document.getElementById("scan-canvas");
  const qrCanvas = () => document.getElementById("qr-canvas");
  const statusEl = () => document.getElementById("decode-status");
  const progressEl = () => document.getElementById("progress");
  const resultEl = () => document.getElementById("result");

  function setStatus(msg, active = false) {
    const el = statusEl();
    if (!el) return;
    el.textContent = msg;
    el.classList.toggle("active", active);
  }

  function updateProgress() {
    const got = collected.size;
    const total = expectedTotal ?? "?";
    if (expectedTotal !== null && got < expectedTotal) {
      const missing = [];
      for (let i = 0; i < expectedTotal; i++) {
        if (!collected.has(i)) missing.push(i + 1);
      }
      const previewMissing = missing.slice(0, 6).join(", ") + (missing.length > 6 ? "…" : "");
      progressEl().textContent = `Chunks: ${got} / ${total} (Waiting for: ${previewMissing})`;
    } else {
      progressEl().textContent = `Chunks: ${got} / ${total}`;
    }
  }

  function tryReassemble() {
    if (expectedTotal === null || collected.size < expectedTotal) return false;

    for (let i = 0; i < expectedTotal; i++) {
      if (!collected.has(i)) return false;
    }

    const parts = [];
    for (let i = 0; i < expectedTotal; i++) {
      const item = collected.get(i);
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

    const blob = new Blob([combined], { type: fileMeta.type || "application/octet-stream" });
    const url = URL.createObjectURL(blob);

    if (fileMeta.isFile) {
      resultEl().value = `[Binary File Received: ${fileMeta.name} (${totalLen} bytes)]`;
      const outBox = document.getElementById("media-output");
      const dlLink = document.getElementById("download-link");
      const preview = document.getElementById("media-preview");

      if (outBox && dlLink && preview) {
        outBox.hidden = false;
        dlLink.href = url;
        dlLink.download = fileMeta.name || "received-file";
        dlLink.textContent = `Download ${fileMeta.name} (${(totalLen / 1024).toFixed(1)} KB)`;

        preview.innerHTML = "";
        if (fileMeta.type.startsWith("audio/")) {
          preview.innerHTML = `<audio controls src="${url}" style="width:100%;margin-top:8px;"></audio>`;
        } else if (fileMeta.type.startsWith("video/")) {
          preview.innerHTML = `<video controls src="${url}" style="width:100%;max-height:240px;margin-top:8px;"></video>`;
        } else if (fileMeta.type.startsWith("image/")) {
          preview.innerHTML = `<img src="${url}" alt="Received" style="max-width:100%;border-radius:8px;margin-top:8px;" />`;
        }
      }
    } else {
      resultEl().value = new TextDecoder().decode(combined);
    }

    setStatus(`Complete! Recovered ${totalLen} bytes`, true);
    stopLoopback();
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

    if (typeof jsQR !== "undefined") {
      const code = jsQR(imageData.data, imageData.width, imageData.height, {
        inversionAttempts: "dontInvert",
      });

      if (code && code.data) {
        const now = performance.now();
        if (now - lastScan > 60) {
          lastScan = now;
          handlePayload(code.data);
        }
      }
    }

    animId = requestAnimationFrame(processFrame);
  }

  function handlePayload(raw) {
    let obj;
    try {
      obj = JSON.parse(raw);
    } catch {
      return;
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
      collected.clear();
      expectedTotal = n;
      resultEl().value = "";
    }

    if (i === 0 && obj.fn) {
      fileMeta = {
        name: obj.fn,
        type: obj.mt || "application/octet-stream",
        isFile: obj.fl === 1,
      };
    }

    if (collected.has(i)) {
      updateProgress();
      return;
    }

    try {
      const binary = atob(d);
      const bytes = new Uint8Array(binary.length);
      for (let j = 0; j < binary.length; j++) {
        bytes[j] = binary.charCodeAt(j);
      }
      collected.set(i, { data: bytes, checksum: c });
      updateProgress();
      setStatus(`Got chunk ${i + 1}/${n}`, true);
      tryReassemble();
    } catch (e) {
      console.warn("Chunk decode error", e);
    }
  }

  async function startCamera() {
    stopLoopback();
    if (stream) return;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: "environment",
          width: { ideal: 1280 },
          height: { ideal: 720 },
        },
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
    if (v) v.srcObject = null;
    setStatus("Camera off");
  }

  function startLoopback() {
    stopCamera();
    stopLoopback();
    if (typeof jsQR === "undefined") {
      setStatus("Error: jsQR library did not load");
      return;
    }
    setStatus("Loopback active – reading encoder canvas…", true);
    loopbackTimer = setInterval(() => {
      const src = qrCanvas();
      if (!src) return;
      const ctx = src.getContext("2d", { willReadFrequently: true });
      const imageData = ctx.getImageData(0, 0, src.width, src.height);
      const code = jsQR(imageData.data, imageData.width, imageData.height, {
        inversionAttempts: "dontInvert",
      });
      if (code && code.data) {
        handlePayload(code.data);
      }
    }, 40);
  }

  function stopLoopback() {
    if (loopbackTimer) {
      clearInterval(loopbackTimer);
      loopbackTimer = null;
    }
  }

  function reset() {
    stopLoopback();
    collected.clear();
    expectedTotal = null;
    fileMeta = { name: "message.txt", type: "text/plain", isFile: false };
    resultEl().value = "";
    const outBox = document.getElementById("media-output");
    if (outBox) outBox.hidden = true;
    updateProgress();
    setStatus(stream ? "Camera active – waiting for stream" : "Camera off");
  }

  return { startCamera, stopCamera, startLoopback, stopLoopback, reset };
})();
