import {
  PROJECT_IMAGE_ICON_DATA_URL_PATTERN,
  PROJECT_IMAGE_ICON_MAX_DATA_URL_LENGTH,
} from "@renaissancemind/contracts";

const MAX_ICON_EDGE_PX = 128;

export const PROJECT_ICON_IMAGE_ACCEPT =
  "image/png,image/jpeg,image/webp,image/gif,image/avif,image/svg+xml";

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Could not decode image."));
    img.src = src;
  });
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") resolve(reader.result);
      else reject(new Error("Could not read image."));
    };
    reader.onerror = () => reject(new Error("Could not read image."));
    reader.readAsDataURL(file);
  });
}

export async function encodeProjectIconImageFile(file: File): Promise<string> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await loadImageElement(objectUrl);
    const sourceWidth = img.naturalWidth > 0 ? img.naturalWidth : MAX_ICON_EDGE_PX;
    const sourceHeight = img.naturalHeight > 0 ? img.naturalHeight : MAX_ICON_EDGE_PX;
    const scale = Math.min(1, MAX_ICON_EDGE_PX / Math.max(sourceWidth, sourceHeight));
    const width = Math.max(1, Math.round(sourceWidth * scale));
    const height = Math.max(1, Math.round(sourceHeight * scale));

    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (ctx) {
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(img, 0, 0, width, height);
      const candidates = [
        canvas.toDataURL("image/png"),
        canvas.toDataURL("image/webp", 0.85),
        canvas.toDataURL("image/jpeg", 0.85),
      ];
      for (const candidate of candidates) {
        if (
          candidate.length <= PROJECT_IMAGE_ICON_MAX_DATA_URL_LENGTH &&
          PROJECT_IMAGE_ICON_DATA_URL_PATTERN.test(candidate)
        ) {
          return candidate;
        }
      }
    }
  } finally {
    URL.revokeObjectURL(objectUrl);
  }

  const raw = await readFileAsDataUrl(file);
  if (
    raw.length <= PROJECT_IMAGE_ICON_MAX_DATA_URL_LENGTH &&
    PROJECT_IMAGE_ICON_DATA_URL_PATTERN.test(raw)
  ) {
    return raw;
  }
  throw new Error("Image is too large or unsupported.");
}
