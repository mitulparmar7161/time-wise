import { MAX_GIF_BYTES, MAX_IMAGE_BYTES, RefusedReason } from "@/lib/chat";

/** A picture that's ready to be sent. */
export interface Picture {
  blob: Blob;
  /** To show it before it's sent. */
  url: string;
  width: number;
  height: number;
}

export class PictureError extends Error {
  constructor(readonly reason: RefusedReason) {
    super(reason);
  }
}

/** Tried in this order until the picture is small enough. */
const ATTEMPTS = [
  { side: 1280, quality: 0.82 },
  { side: 1280, quality: 0.6 },
  { side: 960, quality: 0.6 },
  { side: 640, quality: 0.6 },
];

const toUrl = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new PictureError("not-a-picture"));
    reader.readAsDataURL(blob);
  });

const encode = (canvas: HTMLCanvasElement, type: string, quality: number) =>
  new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, quality));

async function draw(bitmap: ImageBitmap, side: number, quality: number) {
  const scale = Math.min(1, side / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const context = canvas.getContext("2d");
  if (!context) throw new PictureError("error");
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);

  let blob = await encode(canvas, "image/webp", quality);
  if (blob?.type !== "image/webp") {
    // Safari can't make WebP, and JPEG has no transparency
    context.globalCompositeOperation = "destination-over";
    context.fillStyle = "white";
    context.fillRect(0, 0, canvas.width, canvas.height);
    blob = await encode(canvas, "image/jpeg", quality);
  }
  return { blob, width: canvas.width, height: canvas.height };
}

/**
 * Makes a file small enough to send. Drawing it again also leaves out what cameras add to it, such
 * as the place a photo was taken. GIFs are kept as they are, or they'd stop moving.
 */
export async function preparePicture(file: File): Promise<Picture> {
  const isGif = file.type === "image/gif";
  if (isGif && file.size > MAX_GIF_BYTES) throw new PictureError("too-big");

  const bitmap = await createImageBitmap(file).catch(() => {
    throw new PictureError("not-a-picture");
  });
  try {
    if (isGif) {
      const { width, height } = bitmap;
      return { blob: file, url: await toUrl(file), width, height };
    }
    for (const { side, quality } of ATTEMPTS) {
      const { blob, width, height } = await draw(bitmap, side, quality);
      if (blob && blob.size <= MAX_IMAGE_BYTES) {
        return { blob, url: await toUrl(blob), width, height };
      }
    }
    throw new PictureError("too-big");
  } finally {
    bitmap.close();
  }
}

const imageUrl = (teamId: string, chat: string) =>
  `/api/chat/image?team=${encodeURIComponent(teamId)}&chat=${encodeURIComponent(chat)}`;

export const getImageUrl = (teamId: string, chat: string, id: string) =>
  `${imageUrl(teamId, chat)}&id=${encodeURIComponent(id)}`;

/** Uploads a picture for a chat and returns its id. */
export async function uploadPicture(teamId: string, chat: string, { blob }: Picture) {
  const response = await fetch(imageUrl(teamId, chat), { method: "POST", body: blob });
  const result = await response.json().catch(() => ({}));
  if (!response.ok || !result.id) throw new PictureError(result.reason ?? "error");
  return String(result.id);
}
