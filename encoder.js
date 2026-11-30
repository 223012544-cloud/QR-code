/**
 * Streaming QR Encoder
 * Supports both plain text and binary files (music, video, images, documents).
 */
const Encoder = (() => {
  let timer = null;
  let frames = [];
  let frameIndex = 0;
  let fps = 6;

  const canvas = () => document.getElementById("qr-canvas");
  const statusEl = () => document.getElementById("encode-status");

  function setStatus(msg, active = false) {
    const el = statusEl();
    if (!el) return;
    el.textContent = msg;
    el.classList.toggle("active", active);
  }

  function buildFrames(bytes, chunkSize, meta = { name: "message.txt", type: "text/plain", isFile: false }) {
    const chunks = [];
    for (let i = 0; i < bytes.length; i += chunkSize) {
      chunks.push(bytes.slice(i, i + chunkSize));
    }
    if (chunks.length === 0) chunks.push(new Uint8Array(0));

    const total = chunks.length;
    return chunks.map((chunk, i) => {
      let binary = "";
      for (let k = 0; k < chunk.length; k++) {
        binary += String.fromCharCode(chunk[k]);
      }
      const dataB64 = btoa(binary);

      let checksum = 0;
      for (let j = 0; j < chunk.length; j++) {
        checksum = (checksum + chunk[j]) % 256;
      }

      const packet = {
        i,
        n: total,
        c: checksum,
        d: dataB64,
      };

      // Embed file metadata on frame 0
      if (i === 0) {
        packet.fn = meta.name;
        packet.mt = meta.type;
        packet.fl = meta.isFile ? 1 : 0;
      }

      return JSON.stringify(packet);
    });
  }

  function drawQR(text) {
    const c = canvas();
    if (!c) return;
    const ctx = c.getContext("2d");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, c.width, c.height);

    if (typeof QRCode === "undefined") {
      setStatus("Error: QRCode library did not load");
      return;
    }

    QRCode.toCanvas(
      c,
      text,
      {
        width: c.width,
        margin: 1,
        errorCorrectionLevel: "L",
        color: {
          dark: "#000000",
          light: "#ffffff",
        },
      },
      (err) => {
        if (err) {
          console.error("QR generate error:", err);
          setStatus("QR Error: " + err.message);
        }
      }
    );
  }

  function tick() {
    if (frames.length === 0) return;
    if (typeof QRCode === "undefined") {
      stop();
      setStatus("Error: QRCode library did not load");
      return;
    }
    drawQR(frames[frameIndex]);
    setStatus(`Streaming frame ${frameIndex + 1} / ${frames.length}`, true);
    frameIndex = (frameIndex + 1) % frames.length;
  }

  function startBytes(bytes, chunkSize, targetFps, meta) {
    stop();
    fps = targetFps;
    frames = buildFrames(bytes, chunkSize, meta);
    frameIndex = 0;

    if (frames.length === 0) {
      setStatus("Nothing to encode");
      return;
    }

    tick();
    const interval = Math.max(50, Math.round(1000 / fps));
    timer = setInterval(tick, interval);
    setStatus(`Streaming ${frames.length} frames @ ${fps} FPS`, true);
  }

  function start(text, chunkSize, targetFps) {
    const bytes = new TextEncoder().encode(text);
    startBytes(bytes, chunkSize, targetFps, {
      name: "message.txt",
      type: "text/plain",
      isFile: false,
    });
  }

  function stop() {
    if (timer) {
      clearInterval(timer);
      timer = null;
    }
    setStatus("Stopped");
  }

  function isRunning() {
    return timer !== null;
  }

  return { start, startBytes, stop, isRunning, drawQR };
})();
