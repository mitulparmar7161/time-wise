"use client";

import { useState } from "react";

import type { Media } from "@/lib/chat";
import { getGifUrl, getStillUrl } from "@/lib/gifs";

const MAX_WIDTH = 280;
const MAX_HEIGHT = 260;

/** A picture or GIF in a message. The space for it is there before it has loaded. */
export function ChatMedia({ media, url, label }: { media: Media; url: string; label: string }) {
  const [isMissing, setIsMissing] = useState(false);
  const { width, height } = media;
  const scale = Math.min(MAX_WIDTH / width, MAX_HEIGHT / height, 1);
  const style = { width: Math.max(48, width * scale), aspectRatio: `${width} / ${height}` };

  if (isMissing) {
    return (
      <p className="rounded-2xl border px-3.5 py-2 text-sm text-muted-foreground">
        {media.type === "gif" ? "This GIF can't be shown." : "This picture can't be shown."}
      </p>
    );
  }

  const shared = {
    width,
    height,
    loading: "lazy" as const,
    referrerPolicy: "no-referrer" as const,
    onError: () => setIsMissing(true),
    className: "h-full w-full object-cover",
  };

  if (media.type === "gif") {
    return (
      <picture className="block max-w-full overflow-hidden rounded-2xl bg-muted" style={style}>
        <source media="(prefers-reduced-motion: reduce)" srcSet={getStillUrl(media.id)} />
        <img {...shared} src={getGifUrl(media.id)} alt={media.title || "GIF"} />
      </picture>
    );
  }
  return (
    <a
      href={url}
      target="_blank"
      rel="noopener"
      title="Open the picture"
      className="block max-w-full overflow-hidden rounded-2xl bg-muted outline-none focus-visible:ring-2 focus-visible:ring-ring"
      style={style}
    >
      {/* eslint-disable-next-line @next/next/no-img-element -- only people in the chat may load it */}
      <img {...shared} src={url} alt={label} />
    </a>
  );
}
