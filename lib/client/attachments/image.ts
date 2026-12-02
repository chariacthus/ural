/*
 * Making a picked image small enough to send: at most 1600 pixels on its
 * longest side, as a JPEG data URL (PLAN.md section 8.4).
 *
 * The browser does the decoding, so what works depends on the browser:
 * HEIC photos open in Safari but not in Chrome. Of an animated GIF or WebP
 * only the first frame is kept. Photos come out upright: the browser applies
 * the camera's orientation tag itself, and rotating again here would turn
 * them twice.
 */

/** The longest side of an image as sent, in pixels. */
const MAX_SIDE = 1600;

/**
 * What to try, best first, until the result fits. The first step is the
 * normal one. After that the quality drops once, which roughly halves the
 * size without visibly hurting a photo, and then the picture gets smaller.
 */
const STEPS: readonly { maxSide: number; quality: number }[] = [
  { maxSide: MAX_SIDE, quality: 0.85 },
  { maxSide: MAX_SIDE, quality: 0.7 },
  { maxSide: 1280, quality: 0.7 },
  { maxSide: 1024, quality: 0.7 },
  { maxSide: 768, quality: 0.7 },
];

const DATA_URL_PREFIX = "data:image/jpeg;base64,";

export type Rendition = { width: number; height: number; quality: number };

/** The size of an image scaled to fit in a square of `maxSide` pixels. Never larger than the original. */
export function fitWithin(
  width: number,
  height: number,
  maxSide: number,
): { width: number; height: number } {
  const scale = Math.min(1, maxSide / Math.max(width, height));
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

/** The versions of an image of this size to try, best first. Steps that would repeat the one before are left out. */
export function renditions(width: number, height: number): Rendition[] {
  const list: Rendition[] = [];
  for (const step of STEPS) {
    const next = { ...fitWithin(width, height, step.maxSide), quality: step.quality };
    const previous = list.at(-1);
    const repeats =
      previous?.width === next.width &&
      previous.height === next.height &&
      previous.quality === next.quality;
    if (!repeats) list.push(next);
  }
  return list;
}

/** How long the data URL of a JPEG of this many bytes is: base64 turns every 3 bytes into 4 characters. */
export function dataUrlChars(bytes: number): number {
  return DATA_URL_PREFIX.length + 4 * Math.ceil(bytes / 3);
}

export type ImageRead =
  | {
      ok: true;
      dataUrl: string;
      width: number;
      height: number;
      /** True if the normal version did not fit and a lesser one was used. */
      reduced: boolean;
    }
  | { ok: false; reason: "unreadable" | "no-room" };

type Decoded = { source: CanvasImageSource; width: number; height: number; close(): void };

async function decode(file: Blob): Promise<Decoded> {
  try {
    // "from-image" applies the orientation the camera stored, so width and height are those of the upright picture.
    const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
    return {
      source: bitmap,
      width: bitmap.width,
      height: bitmap.height,
      close: () => bitmap.close(),
    };
  } catch {
    // Browsers without createImageBitmap or without that option. An <img> element orients photos the same way.
    const url = URL.createObjectURL(file);
    try {
      const image = new Image();
      image.src = url;
      await image.decode(); // rejects if the browser cannot decode the file
      return { source: image, width: image.naturalWidth, height: image.naturalHeight, close() {} };
    } finally {
      URL.revokeObjectURL(url);
    }
  }
}

async function encode(source: CanvasImageSource, rendition: Rendition): Promise<Blob> {
  const { width, height, quality } = rendition;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  try {
    const context = canvas.getContext("2d");
    if (!context) throw new Error("No 2D canvas");

    // JPEG has no transparency: whatever is see-through must be given a
    // colour, and without this it turns black. White, not the app's dark
    // canvas, because the model should see the picture the way its maker did.
    // Transparent images are nearly always dark artwork made for a light
    // page (diagrams, charts, logos, signatures), image viewers and documents
    // show them on white, and on a near-black background they would all but
    // disappear.
    context.fillStyle = "white";
    context.fillRect(0, 0, width, height);
    context.imageSmoothingQuality = "high";
    context.drawImage(source, 0, 0, width, height);

    const blob = await new Promise<Blob | null>((resolve) => {
      canvas.toBlob(resolve, "image/jpeg", quality);
    });
    if (!blob) throw new Error("Could not encode the image");
    return blob;
  } finally {
    // Gives the canvas memory back now rather than at the next garbage collection (matters on iPhones).
    canvas.width = 0;
    canvas.height = 0;
  }
}

function toDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

/**
 * Resizes an image and returns it as a JPEG data URL of at most `maxChars`
 * characters. "unreadable" means the browser could not decode the file;
 * "no-room" means even the smallest version is longer than `maxChars`.
 */
export async function readImage(file: Blob, maxChars: number): Promise<ImageRead> {
  let decoded: Decoded;
  try {
    decoded = await decode(file);
  } catch {
    return { ok: false, reason: "unreadable" };
  }

  try {
    if (!decoded.width || !decoded.height) return { ok: false, reason: "unreadable" };

    const options = renditions(decoded.width, decoded.height);
    for (const rendition of options) {
      const blob = await encode(decoded.source, rendition);
      if (dataUrlChars(blob.size) > maxChars) continue;
      return {
        ok: true,
        dataUrl: await toDataUrl(blob),
        width: rendition.width,
        height: rendition.height,
        reduced: rendition !== options[0],
      };
    }
    return { ok: false, reason: "no-room" };
  } catch {
    return { ok: false, reason: "unreadable" };
  } finally {
    decoded.close();
  }
}
