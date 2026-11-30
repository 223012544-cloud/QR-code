/**
 * Self-contained Streaming QR Encoder (Zero external dependencies)
 * Generates standard QR codes (Versions 1-10, Error Correction L) directly on canvas.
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

  // Minimal QR Code Matrix Generator (Byte mode, EC Level L, Versions 1-10)
  const QRGen = (() => {
    const EXP = new Uint8Array(512);
    const LOG = new Uint8Array(256);
    for (let i = 0, x = 1; i < 255; i++) {
      EXP[i] = EXP[i + 255] = x;
      LOG[x] = i;
      x = (x << 1) ^ (x & 128 ? 0x11d : 0);
    }
    const gfMul = (a, b) => (a && b ? EXP[LOG[a] + LOG[b]] : 0);

    function rsGenPoly(deg) {
      let p =;
      for (let i = 0; i < deg; i++) {
        const next = new Array(p.length + 1).fill(0);
        for (let j = 0; j < p.length; j++) {
          next[j] ^= p[j];
          next[j + 1] ^= gfMul(p[j], EXP[i]);
        }
        p = next;
      }
      return p;
    }

    function rsEncode(data, ecLen) {
      const gen = rsGenPoly(ecLen);
      const res = new Uint8Array(data.length + ecLen);
      res.set(data);
      for (let i = 0; i < data.length; i++) {
        const coef = res[i];
        if (coef !== 0) {
          for (let j = 0; j < gen.length; j++) {
            res[i + j] ^= gfMul(gen[j], coef);
          }
        }
      }
      return res.slice(data.length);
    }

    // [ver, totalCodewords, ecPerBlock, numBlocks, alignmentCoords]
    const SPECS = [
      null,
      [1, 26, 7, 1, []],
      [2, 44, 10, 1, [6, 18]],
      [3, 70, 15, 1, [6, 22]],
      [4, 100, 20, 1, [6, 26]],
      [5, 134, 26, 1, [6, 30]],
      [6, 172, 18, 2, [6, 34]],
      [7, 196, 20, 2, [6, 22, 38]],
      [8, 242, 24, 2, [6, 24, 42]],
      [9, 292, 30, 2, [6, 26, 46]],
      [10, 346, 18, 4, [6, 28, 50]],
    ];

    function makeMatrix(text) {
      const bytes = new TextEncoder().encode(text);
      let spec = null;
      for (let v = 1; v < SPECS.length; v++) {
        const s = SPECS[v];
        const dataCap = s[1] - s[2] * s[3];
        const headerBytes = v <= 9 ? 2 : 3;
        if (bytes.length + headerBytes <= dataCap) {
          spec = s;
          break;
        }
      }
      if (!spec) throw new Error("Chunk too large for QR v1-10");

      const [ver, totalCW, ecCW, numBlocks, align] = spec;
      const dataCW = totalCW - ecCW * numBlocks;
      const size = 17 + 4 * ver;

      // Build bit stream
      const bits = [];
      const pushBits = (val, len) => {
        for (let i = len - 1; i >= 0; i--) bits.push((val >> i) & 1);
      };
      pushBits(4, 4); // Byte mode
      pushBits(bytes.length, ver <= 9 ? 8 : 16);
      bytes.forEach((b) => pushBits(b, 8));
      pushBits(0, Math.min(4, dataCW * 8 - bits.length));
      while (bits.length % 8 !== 0) bits.push(0);

      const cw = new Uint8Array(dataCW);
      for (let i = 0; i < bits.length / 8; i++) {
        let b = 0;
        for (let j = 0; j < 8; j++) b = (b << 1) | bits[i * 8 + j];
        cw[i] = b;
      }
      const pads = [0xec, 0x11];
      for (let i = bits.length / 8, p = 0; i < dataCW; i++, p++) {
        cw[i] = pads[p % 2];
      }

      // Split into RS blocks & interleave
      const baseLen = Math.floor(dataCW / numBlocks);
      const extra = dataCW % numBlocks;
      const dBlocks = [];
      const eBlocks = [];
      let off = 0;
      for (let b = 0; b < numBlocks; b++) {
        const len = baseLen + (b >= numBlocks - extra ? 1 : 0);
        const slice = cw.slice(off, off + len);
        off += len;
        dBlocks.push(slice);
        eBlocks.push(rsEncode(slice, ecCW));
      }

      const finalCW = [];
      for (let i = 0; i < baseLen + 1; i++) {
        for (let b = 0; b < numBlocks; b++) {
          if (i < dBlocks[b].length) finalCW.push(dBlocks[b][i]);
        }
      }
      for (let i = 0; i < ecCW; i++) {
        for (let b = 0; b < numBlocks; b++) {
          finalCW.push(eBlocks[b][i]);
        }
      }

      // Initialize grid (0=empty, 1=light, 2=dark, +4=reserved)
      const grid = Array.from({ length: size }, () => new Uint8Array(size));
      const setMod = (r, c, dark, res = true) => {
        if (r >= 0 && r < size && c >= 0 && c < size) {
          grid[r][c] = (dark ? 2 : 1) | (res ? 4 : 0);
        }
      };

      // Finder patterns + separators
      const drawFinder = (r0, c0) => {
        for (let r = -1; r <= 7; r++) {
          for (let c = -1; c <= 7; c++) {
            const dark =
              r >= 0 &&
              r <= 6 &&
              c >= 0 &&
              c <= 6 &&
              (r === 0 ||
                r === 6 ||
                c === 0 ||
                c === 6 ||
                (r >= 2 && r <= 4 && c >= 2 && c <= 4));
            setMod(r0 + r, c0 + c, dark);
          }
        }
      };
      drawFinder(0, 0);
      drawFinder(0, size - 7);
      drawFinder(size - 7, 0);

      // Alignment patterns
      for (const r of align) {
        for (const c of align) {
          if (
            (r === 6 && c === 6) ||
            (r === 6 && c === size - 7) ||
            (r === size - 7 && c === 6)
          ) {
            continue;
          }
          for (let dr = -2; dr <= 2; dr++) {
            for (let dc = -2; dc <= 2; dc++) {
              setMod(
                r + dr,
                c + dc,
                Math.abs(dr) === 2 || Math.abs(dc) === 2 || (dr === 0 && dc === 0)
              );
            }
          }
        }
      }

      // Timing patterns & dark module
      for (let i = 8; i < size - 8; i++) {
        setMod(6, i, i % 2 === 0);
        setMod(i, 6, i % 2 === 0);
      }
      setMod(size - 8, 8, true);

      // Reserve format & version info
      for (let i = 0; i < 9; i++) {
        if (i !== 6) {
          setMod(8, i, false);
          setMod(i, 8, false);
        }
      }
      for (let i = 0; i < 8; i++) {
        setMod(8, size - 1 - i, false);
        if (i < 7) setMod(size - 1 - i, 8, false);
      }
      if (ver >= 7) {
        for (let i = 0; i < 6; i++) {
          for (let j = 0; j < 3; j++) {
            setMod(i, size - 11 + j, false);
            setMod(size - 11 + j, i, false);
          }
        }
      }

      // Place data bits with mask 0 ((r + c) % 2 === 0)
      let bitIdx = 0;
      let up = true;
      for (let col = size - 1; col > 0; col -= 2) {
        if (col === 6) col--;
        for (let step = 0; step < size; step++) {
          const r = up ? size - 1 - step : step;
          for (let dc = 0; dc < 2; dc++) {
            const c = col - dc;
            if ((grid[r][c] & 4) === 0) {
              const byteIdx = bitIdx >> 3;
              const bit =
                byteIdx < finalCW.length
                  ? (finalCW[byteIdx] >> (7 - (bitIdx & 7))) & 1
                  : 0;
              bitIdx++;
              const masked = bit ^ ((r + c) % 2 === 0 ? 1 : 0);
              setMod(r, c, masked === 1, false);
            }
          }
        }
        up = !up;
      }

      // Format info for EC Level L (01), Mask 0 (000) -> 0x77c4
      const fmt = 0x77c4;
      for (let i = 0; i < 15; i++) {
        const bit = ((fmt >> i) & 1) === 1;
        if (i < 6) setMod(8, i, bit);
        else if (i < 8) setMod(8, i + 1, bit);
        else setMod(8, size - 15 + i, bit);

        if (i < 8) setMod(size - 1 - i, 8, bit);
        else if (i < 9) setMod(15 - i, 8, bit);
        else setMod(14 - i, 8, bit);
      }

      // Version info for ver >= 7
      const VER_BITS = { 7: 0x07c94, 8: 0x085bc, 9: 0x09a99, 10: 0x0a4d3 };
      if (ver >= 7) {
        const vBits = VER_BITS[ver];
        for (let i = 0; i < 18; i++) {
          const bit = ((vBits >> i) & 1) === 1;
          const r = Math.floor(i / 3);
          const c = size - 11 + (i % 3);
          setMod(r, c, bit);
          setMod(c, r, bit);
        }
      }

      return grid.map((row) => Array.from(row, (v) => (v & 2) !== 0));
    }

    return { makeMatrix };
  })();

  function buildFrames(text, chunkSize) {
    const bytes = new TextEncoder().encode(text);
    const chunks = [];
    for (let i = 0; i < bytes.length; i += chunkSize) {
      chunks.push(bytes.slice(i, i + chunkSize));
    }
    if (chunks.length === 0) chunks.push(new Uint8Array(0));

    const total = chunks.length;
    return chunks.map((chunk, i) => {
      let binary = "";
      chunk.forEach((b) => (binary += String.fromCharCode(b)));
      const dataB64 = btoa(binary);

      let checksum = 0;
      for (let j = 0; j < chunk.length; j++) {
        checksum = (checksum + chunk[j]) % 256;
      }

      return JSON.stringify({ i, n: total, c: checksum, d: dataB64 });
    });
  }

  function drawQR(text) {
    const c = canvas();
    if (!c) return;
    const ctx = c.getContext("2d");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, c.width, c.height);

    try {
      const matrix = QRGen.makeMatrix(text);
      const count = matrix.length;
      const margin = 1;
      const scale = Math.floor(c.width / (count + margin * 2));
      const offset = Math.floor((c.width - count * scale) / 2);

      ctx.fillStyle = "#000000";
      for (let r = 0; r < count; r++) {
        for (let col = 0; col < count; col++) {
          if (matrix[r][col]) {
            ctx.fillRect(offset + col * scale, offset + r * scale, scale, scale);
          }
        }
      }
    } catch (err) {
      console.error("QR generate error:", err);
      setStatus("Error: " + err.message);
    }
  }

  function tick() {
    if (frames.length === 0) return;
    drawQR(frames[frameIndex]);
    setStatus(`Streaming frame ${frameIndex + 1} / ${frames.length}`, true);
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
tick();
const interval = Math.max(50, Math.round(1000 / fps));
timer = setInterval(tick, interval);
setStatus(Streaming ${frames.length} frames @ ${fps} FPS, true);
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
