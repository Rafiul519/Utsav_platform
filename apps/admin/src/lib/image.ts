// Inspection of uploaded images WITHOUT decoding them (Architecture 12.1 and 12.2 step 3).
// We only read file headers, so a 41-megapixel bomb is refused before anything decodes it.

export const MAX_UPLOAD_BYTES = 15 * 1024 * 1024;
export const MIN_SHORT_SIDE = 200;
export const MAX_PIXELS = 40_000_000;

export type RejectReason =
  | "bad_type"
  | "too_small"
  | "too_many_pixels"
  | "too_large"
  | "could_not_process";

export type Inspect =
  | { ok: true; type: "jpeg" | "png" | "webp"; width: number; height: number }
  | { ok: false; reason: RejectReason };

const ascii = (b: Uint8Array, at: number, n: number) => String.fromCharCode(...b.slice(at, at + n));
const u16be = (b: Uint8Array, i: number) => ((b[i] ?? 0) << 8) | (b[i + 1] ?? 0);
const u32be = (b: Uint8Array, i: number) =>
  (((b[i] ?? 0) << 24) | ((b[i + 1] ?? 0) << 16) | ((b[i + 2] ?? 0) << 8) | (b[i + 3] ?? 0)) >>> 0;
const u24le = (b: Uint8Array, i: number) =>
  (b[i] ?? 0) | ((b[i + 1] ?? 0) << 8) | ((b[i + 2] ?? 0) << 16);

function jpegSize(b: Uint8Array): { width: number; height: number } | null {
  let i = 2;
  while (i + 9 < b.length) {
    if (b[i] !== 0xff) {
      i++;
      continue;
    }
    const m = b[i + 1] ?? 0;
    if (m === 0xff) {
      i++;
      continue;
    }
    if (m === 0xd8 || (m >= 0xd0 && m <= 0xd7) || m === 0x01) {
      i += 2;
      continue;
    }
    const len = u16be(b, i + 2);
    // SOF0..SOF15 except DHT(C4), JPG(C8), DAC(CC)
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) {
      return { height: u16be(b, i + 5), width: u16be(b, i + 7) };
    }
    if (len < 2) return null;
    i += 2 + len;
  }
  return null;
}

function webpSize(b: Uint8Array): { width: number; height: number } | null {
  const fmt = ascii(b, 12, 4);
  if (fmt === "VP8X") return { width: u24le(b, 24) + 1, height: u24le(b, 27) + 1 };
  if (fmt === "VP8L") {
    const bits = (b[21] ?? 0) | ((b[22] ?? 0) << 8) | ((b[23] ?? 0) << 16) | ((b[24] ?? 0) << 24);
    return { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 };
  }
  if (fmt === "VP8 ")
    return {
      width: ((b[26] ?? 0) | ((b[27] ?? 0) << 8)) & 0x3fff,
      height: ((b[28] ?? 0) | ((b[29] ?? 0) << 8)) & 0x3fff,
    };
  return null;
}

/** Type is decided by the first bytes only, never by file name or the browser's claim. */
export function inspectImage(b: Uint8Array): Inspect {
  if (b.length > MAX_UPLOAD_BYTES) return { ok: false, reason: "too_large" };
  let type: "jpeg" | "png" | "webp";
  let size: { width: number; height: number } | null;
  if (b.length > 4 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) {
    type = "jpeg";
    size = jpegSize(b);
  } else if (
    b.length > 24 &&
    ascii(b, 1, 3) === "PNG" &&
    b[0] === 0x89 &&
    ascii(b, 12, 4) === "IHDR"
  ) {
    type = "png";
    size = { width: u32be(b, 16), height: u32be(b, 20) };
  } else if (b.length > 30 && ascii(b, 0, 4) === "RIFF" && ascii(b, 8, 4) === "WEBP") {
    type = "webp";
    size = webpSize(b);
  } else return { ok: false, reason: "bad_type" };
  if (!size || size.width < 1 || size.height < 1) return { ok: false, reason: "bad_type" };
  if (size.width * size.height > MAX_PIXELS) return { ok: false, reason: "too_many_pixels" };
  if (Math.min(size.width, size.height) < MIN_SHORT_SIDE) return { ok: false, reason: "too_small" };
  return { ok: true, type, ...size };
}

/** Output check (step 5): must be a real WebP container. */
export const isWebp = (b: Uint8Array): boolean =>
  b.length > 30 && ascii(b, 0, 4) === "RIFF" && ascii(b, 8, 4) === "WEBP";
