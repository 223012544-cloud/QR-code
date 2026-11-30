/**
 * Streaming QR Encoder
 * Splits payload into sequenced chunks, generates QR frames, animates them.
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
    el.textContent = msg;
    el.classList.toggle("active", active);
  }

  /**
   * Create frames from text.
   * Each frame payload: JSON { i, n, c, d }  (index, total, checksum, data)
   * Checksum is simple sum of char codes of data for basic integrity.
   */
  function buildFrames(text, chunkSize) {
    const encoder = new TextEncoder();
    const bytes = encoder.encode(text);
    const chunks = [];
    for (let i = 0; i < bytes.length; i += chunkSize) {
      chunks.push(bytes.slice(i, i + chunkSize));
    }
    if (chunks.length === 0) chunks.push(new Uint8Array(0));

    const total = chunks.length;
    const frames = chunks.map((chunk, i) => {
      // base64 the binary chunk so it survives QR text encoding cleanly
      let binary = "";
      chunk.forEach((b) => (binary += String.fromCharCode(b)));
      const dataB64 = btoa(binary);

      let checksum = 0;
      for (let j = 0; j < chunk.length; j++) checksum = (checksum + chunk[j]) % 256;

      const payload = JSON.stringify({
        i,          // 0-based index
        n: total,   // total frames
        c: checksum,
        d: dataB64,
      });
      return payload;
    });
    return frames;
  }

  function drawQR(text) {
    const c = canvas();
    // Clear
    const ctx = c.getContext("2d");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, c.width, c.height);

    // Generate QR into the canvas
    QRCode.toCanvas(
      c,
      text,
      {
        width: c.width,
        margin: 1,
        errorCorrectionLevel: "M",
        color: {
          dark: "#000000",
          light: "#ffffff",
        },
      },
      (err) => {
        if (err) console.error("QR generate error", err);
      }
    );
  }

  function tick() {
    if (frames.length === 0) return;
    const payload = frames[frameIndex];
    drawQR(payload);
    setStatus(
      `Streaming frame ${frameIndex + 1} / ${frames.length}`,
      true
    );
    frameIndex = (frameIndex + 1) % frames.length;
  }

  function start(text, chunkSize, targetFps) {
    stop();
    fps = targetFps;
    frames = buildFrames(text, chunkSize);
    frameIndex = 0;

    if (frames.length === 0) {
      setStatus("Nothing to encode");
      return;
    }

    // Draw first frame immediately
    tick();
    // Then loop
    const interval = Math.max(50, Math.round(1000 / fps));
    timer = setInterval(tick, interval);
    setStatus(`Streaming ${frames.length} frames @ ${fps} FPS`, true);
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

  return { start, stop, isRunning, drawQR };
})();
