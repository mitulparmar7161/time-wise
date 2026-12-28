"use client";

import {
  ClipboardEvent,
  KeyboardEvent,
  ReactNode,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

import { EmojiPicker } from "@/components/features/emoji-picker";
import { GifPicker } from "@/components/features/gif-picker";
import { Button } from "@/components/ui/button";
import { Icons } from "@/components/ui/icons";
import type { OutgoingMessage } from "@/hooks/use-chat";
import { MAX_TEXT_LENGTH, Media, Quote, RefusedReason } from "@/lib/chat";
import { Picture, PictureError, preparePicture } from "@/lib/chat-picture";
import { getGifUrl, Gif } from "@/lib/gifs";
import { cn } from "@/lib/utils";

export const PROBLEMS: Record<RefusedReason, string> = {
  "too-fast": "You're sending a lot at once. Wait a little.",
  gone: "This person isn't in the team any more.",
  deleted: "This message isn't there any more.",
  error: "That didn't work.",
  "too-big": "This file is too big. GIFs can be up to 2 MB.",
  "not-a-picture": "This file isn't a picture that can be shown here.",
  full: "There's no room for more pictures right now. Old ones are deleted after 7 days.",
};

/** What's open above the message field. `reactTo` is the message that gets the emoji. */
export type ChatPicker = "emoji" | "gifs" | "games" | { reactTo: string };

type Attachment = { type: "picture"; picture: Picture } | { type: "gif"; gif: Gif };

/** What's added to the message being written: a picture, or a GIF from the search. */
export function useAttachment() {
  const [attachment, setAttachment] = useState<Attachment | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const latest = useRef(0);

  const change = (next: Attachment | null) => {
    latest.current += 1;
    setAttachment(next);
    setProblem(null);
  };

  return {
    attachment,
    problem,
    change,
    /** Takes the first picture. Returns false when there is none. */
    addFiles: (files: FileList | File[]) => {
      const file = [...files].find(({ type }) => type.startsWith("image/"));
      if (!file) return false;
      const started = ++latest.current;
      setProblem(null);
      preparePicture(file)
        .then((picture) => {
          if (started === latest.current) setAttachment({ type: "picture", picture });
        })
        .catch((error) => {
          if (started !== latest.current) return;
          setProblem(PROBLEMS[error instanceof PictureError ? error.reason : "error"]);
        });
      return true;
    },
  };
}

export function Composer({
  placeholder,
  gifKey,
  added,
  picker,
  onPicker,
  draft,
  onDraft,
  reply,
  editing,
  onCancel,
  onSend,
  onSave,
  onEditLast,
  onTyping,
  canPlay,
}: {
  placeholder: string;
  /** Without one there's no GIF search. */
  gifKey: string | null;
  added: ReturnType<typeof useAttachment>;
  picker: ChatPicker | null;
  onPicker: (picker: ChatPicker | null) => void;
  /** What you were writing here before. */
  draft: string;
  onDraft: (text: string) => void;
  /** The message being answered, and the one of yours being changed. */
  reply: Quote | null;
  editing: { id: string; text: string; media?: Media } | null;
  /** Leaves the reply or the edit. */
  onCancel: () => void;
  onSend: (message: Omit<OutgoingMessage, "reply">) => void;
  onSave: (text: string) => void;
  onEditLast: () => void;
  onTyping: () => void;
  canPlay: boolean;
}) {
  const [text, setText] = useState(draft);
  /** What you were writing when you started to change an older message. */
  const setAside = useRef<string | null>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const files = useRef<HTMLInputElement>(null);
  /** Where the next emoji goes. The field forgets when it isn't focused in some browsers. */
  const caret = useRef<number | null>(null);
  const { attachment } = added;
  const canSend = Boolean(text.trim() || (editing ? editing.media : attachment));

  // Grows with the text, up to a limit
  useLayoutEffect(() => {
    if (!field.current) return;
    field.current.style.height = "0";
    field.current.style.height = `${field.current.scrollHeight + 2}px`;
  }, [text]);

  const focusField = () => {
    // On touch screens this would open the keyboard over the messages
    if (!window.matchMedia("(pointer: coarse)").matches) field.current?.focus();
  };
  useEffect(focusField, []);

  useEffect(() => {
    if (editing) {
      setAside.current ??= text;
      setText(editing.text);
      caret.current = null;
    } else if (setAside.current !== null) {
      setText(setAside.current);
      setAside.current = null;
    }
    // Only when it starts, stops, or goes to another message
  }, [editing?.id]);

  // The buttons of a message have the focus when you answer or change it
  useEffect(() => {
    if (reply || editing) field.current?.focus();
  }, [reply, editing]);

  useEffect(() => {
    if (!editing && setAside.current === null) onDraft(text);
    // Only when it changes
  }, [text]);

  const submit = () => {
    if (!canSend) return;
    onPicker(null);
    field.current?.focus();
    if (editing) return onSave(text.trim());
    onSend({
      text: text.trim(),
      picture: attachment?.type === "picture" ? attachment.picture : null,
      media: attachment?.type === "gif" ? attachment.gif : null,
    });
    setText("");
    caret.current = null;
    added.change(null);
  };

  const handleKeyDown = (event: KeyboardEvent) => {
    if (event.key === "ArrowUp" && !text && !attachment && !editing) {
      event.preventDefault();
      return onEditLast();
    }
    // While typing in Hindi, Gujarati and the like, Enter first confirms the word
    if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
    event.preventDefault();
    submit();
  };

  const handlePaste = (event: ClipboardEvent) => {
    // Text copied from a document can come with a picture of itself
    if (event.clipboardData.types.includes("text/plain")) return;
    if (added.addFiles(event.clipboardData.files)) event.preventDefault();
  };

  const insertEmoji = (char: string) => {
    const at = caret.current ?? text.length;
    if (text.length + char.length > MAX_TEXT_LENGTH) return;
    setText(text.slice(0, at) + char + text.slice(at));
    caret.current = at + char.length;
  };

  const closePicker = () => {
    onPicker(null);
    focusField();
  };
  const toggle = (which: "emoji" | "gifs" | "games") =>
    picker === which ? closePicker() : onPicker(which);

  return (
    <>
      {picker === "emoji" && <EmojiPicker onPick={insertEmoji} onClose={closePicker} />}
      {picker === "gifs" && gifKey && (
        <GifPicker
          searchKey={gifKey}
          onClose={closePicker}
          onPick={(gif) => {
            added.change({ type: "gif", gif });
            closePicker();
          }}
        />
      )}
      <form
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
        // Escape then leaves the reply or the edit, and not the whole chat
        data-own-escape={Boolean(reply || editing) || undefined}
        onKeyDown={(event) => {
          if (event.key === "Escape" && (reply || editing)) onCancel();
        }}
        className="flex-none space-y-2"
      >
        {(reply || editing) && (
          <div className="flex items-center gap-2 rounded-r-xl border-l-[3px] border-sand bg-muted/60 py-1.5 pl-3 pr-1 text-sm">
            <p className="min-w-0 flex-1 leading-snug">
              <span className="block truncate font-semibold">
                {editing
                  ? "Edit your message"
                  : reply?.name === "You"
                    ? "Reply to yourself"
                    : `Reply to ${reply?.name}`}
              </span>
              {reply && <span className="block truncate text-muted-foreground">{reply.text}</span>}
            </p>
            <button
              type="button"
              aria-label={editing ? "Stop editing" : "Don't reply"}
              onClick={onCancel}
              className="flex h-9 w-9 flex-none items-center justify-center rounded-full outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Icons.X className="h-4 w-4" />
            </button>
          </div>
        )}
        {attachment && <Added attachment={attachment} onRemove={() => added.change(null)} />}
        <p role="alert" className="text-sm text-muted-foreground empty:hidden">
          {added.problem}
        </p>
        <div className="rounded-2xl border border-input bg-background focus-within:border-foreground">
          <textarea
            ref={field}
            rows={1}
            value={text}
            maxLength={MAX_TEXT_LENGTH}
            aria-label={placeholder}
            placeholder={placeholder}
            enterKeyHint="send"
            onChange={(event) => {
              setText(event.target.value);
              if (event.target.value.trim() && !editing) onTyping();
            }}
            onSelect={({ currentTarget }) => (caret.current = currentTarget.selectionEnd)}
            onKeyDown={handleKeyDown}
            onPaste={handlePaste}
            className="block max-h-36 min-h-11 w-full resize-none rounded-2xl bg-transparent px-3.5 pb-1 pt-2.5 text-base leading-snug outline-none placeholder:text-muted-foreground sm:text-[0.9375rem]"
          />
          <div className="flex items-center gap-0.5 p-1.5 pt-0">
            <ToolButton label="Emoji" isOpen={picker === "emoji"} onClick={() => toggle("emoji")}>
              <Icons.Smile className="h-5 w-5" />
            </ToolButton>
            {!editing && (
              <>
                {gifKey && (
                  <ToolButton
                    label="GIFs"
                    isOpen={picker === "gifs"}
                    onClick={() => toggle("gifs")}
                  >
                    <span className="text-xs font-bold">GIF</span>
                  </ToolButton>
                )}
                <ToolButton label="Add a picture or GIF" onClick={() => files.current?.click()}>
                  <Icons.Image className="h-5 w-5" />
                </ToolButton>
                <button
                  type="button"
                  aria-expanded={picker === "games"}
                  disabled={!canPlay}
                  onClick={() => toggle("games")}
                  className={cn(
                    "flex h-9 items-center gap-1.5 rounded-full px-2.5 text-sm font-semibold outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50",
                    picker === "games" && "bg-foreground text-background hover:bg-foreground"
                  )}
                >
                  <Icons.Gamepad className="h-5 w-5" />
                  Games
                </button>
              </>
            )}
            <Button
              type="submit"
              aria-label={editing ? "Save" : "Send"}
              title={editing ? "Save" : "Send"}
              disabled={!canSend}
              className="ml-auto h-9 flex-none rounded-full bg-sand px-4 text-black hover:bg-sand/85"
            >
              {editing ? <Icons.Check className="h-5 w-5" /> : <Icons.Send className="h-5 w-5" />}
            </Button>
          </div>
        </div>
        <div className="hidden">
          <input
            ref={files}
            type="file"
            accept="image/png,image/jpeg,image/webp,image/gif"
            tabIndex={-1}
            aria-hidden
            className="hidden"
            onChange={({ currentTarget }) => {
              added.addFiles(currentTarget.files ?? []);
              currentTarget.value = ""; // So the same file can be picked again
              focusField();
            }}
          />
        </div>
      </form>
    </>
  );
}

function ToolButton({
  label,
  isOpen,
  onClick,
  children,
}: {
  label: string;
  /** For buttons that open a picker. */
  isOpen?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-expanded={isOpen}
      title={label}
      onClick={onClick}
      className={cn(
        "flex h-9 w-9 flex-none items-center justify-center rounded-full outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring",
        isOpen && "bg-foreground text-background hover:bg-foreground"
      )}
    >
      {children}
    </button>
  );
}

function Added({ attachment, onRemove }: { attachment: Attachment; onRemove: () => void }) {
  const isGif = attachment.type === "gif";
  return (
    <div className="flex items-center gap-3 rounded-2xl border p-2">
      {/* eslint-disable-next-line @next/next/no-img-element -- it's only in this browser, or at GIPHY */}
      <img
        src={isGif ? getGifUrl(attachment.gif.id) : attachment.picture.url}
        alt=""
        referrerPolicy="no-referrer"
        className="h-16 w-16 flex-none rounded-lg bg-muted object-cover"
      />
      <p className="min-w-0 flex-1 truncate text-sm">
        {isGif ? attachment.gif.title || "GIF" : "Your picture"}
      </p>
      <Button type="button" size="sm" variant="outline" onClick={onRemove}>
        Remove
      </Button>
    </div>
  );
}
