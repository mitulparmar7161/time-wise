"use client";

import { useEffect, useState } from "react";

import { PickerPanel } from "@/components/features/picker-panel";
import { findGifs, FoundGif, Gif, TooManySearches } from "@/lib/gifs";

/** Free GIPHY keys allow 100 searches an hour, so it waits for a pause in typing. */
const PAUSE_MS = 600;

export function GifPicker({
  searchKey,
  onPick,
  onClose,
}: {
  searchKey: string;
  onPick: (gif: Gif) => void;
  onClose: () => void;
}) {
  const [search, setSearch] = useState("");
  const [gifs, setGifs] = useState<FoundGif[] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const term = search.trim();

  useEffect(() => {
    const request = new AbortController();
    const timeout = setTimeout(
      async () => {
        try {
          const found = await findGifs(searchKey, term, request.signal);
          setGifs(found);
          setProblem(null);
        } catch (error) {
          if (request.signal.aborted) return;
          setProblem(
            error instanceof TooManySearches
              ? "That's all the GIF searches for this hour. Try again later."
              : "Can't reach GIPHY right now."
          );
        }
      },
      term ? PAUSE_MS : 0
    );
    return () => {
      clearTimeout(timeout);
      request.abort();
    };
  }, [searchKey, term]);

  return (
    <PickerPanel
      label="GIFs"
      placeholder="Search GIFs"
      search={search}
      onSearch={setSearch}
      onClose={onClose}
      note="Powered by GIPHY"
    >
      {problem || !gifs?.length ? (
        <p role="status" className="py-6 text-center text-sm text-muted-foreground">
          {problem ?? (gifs ? "No GIFs for this." : "Loading GIFs…")}
        </p>
      ) : (
        <div className="columns-2 gap-2 min-[360px]:columns-3">
          {gifs.map(({ preview, ...gif }) => (
            <button
              key={gif.id}
              type="button"
              aria-label={gif.title || "GIF"}
              onClick={() => onPick(gif)}
              className="mb-2 block w-full overflow-hidden rounded-lg bg-muted outline-none hover:opacity-80 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
              style={{ aspectRatio: `${gif.width} / ${gif.height}` }}
            >
              {/* eslint-disable-next-line @next/next/no-img-element -- GIPHY wants its files loaded directly */}
              <img
                src={preview}
                alt=""
                loading="lazy"
                referrerPolicy="no-referrer"
                className="h-full w-full object-cover"
              />
            </button>
          ))}
        </div>
      )}
    </PickerPanel>
  );
}
