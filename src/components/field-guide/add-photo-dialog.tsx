"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Check, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogClose, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { typeForFileName } from "@/lib/image-types";
import { createSessionGuard } from "@/lib/field-guide/session-guard";
import { checkFile, failureMessage, linkFailure } from "@/lib/field-guide/photo-errors";
import { cn } from "@/lib/utils";
import type { ActionResult } from "@/lib/admin/types";

/** A photo the person chose: a file held here, or a link the server already checked and kept (`token`, previewed from `preview`). */
type Item = { id: string; file?: File; token?: string; preview: string };
type Step = "choose" | "attribute" | "sending" | "failed" | "done";

/** Posts a photo form and always answers with an ActionResult, so the dialog is never left waiting on an HTML error page. */
/** What the routes answer: an ActionResult, and for the bottle route the ids of the photos it stored even when a later one failed. */
type SendResult = ActionResult & { imageIds?: number[] };

async function send(url: string, data: FormData): Promise<SendResult> {
  try {
    const response = await fetch(url, { method: "POST", body: data });
    try {
      return (await response.json()) as SendResult;
    } catch {
      return { ok: false, error: failureMessage(response.status === 413 ? "too-big" : "did-not-finish") };
    }
  } catch {
    return { ok: false, error: failureMessage("did-not-finish") };
  }
}

/** A photo with the success check on its corner, as on Housekeeping's cards; a type the browser cannot draw (HEIC) shows its name. */
function Preview({ item, className }: { item: Item; className?: string }) {
  const [broken, setBroken] = React.useState(false);
  return (
    <div className={cn("relative flex items-center justify-center overflow-hidden border border-border bg-muted/30", className)}>
      {broken ? (
        <p className="break-all p-3 text-center text-sm text-muted-foreground">{item.file?.name ?? "Photo"}</p>
      ) : (
        // eslint-disable-next-line @next/next/no-img-element -- a blob or staged preview, not an optimizable asset
        <img src={item.preview} alt="" className="max-h-full max-w-full object-contain" onError={() => setBroken(true)} />
      )}
      <span
        role="img"
        aria-label="Photo accepted"
        className="absolute right-2 top-2 flex size-7 items-center justify-center rounded-full bg-success text-white shadow"
      >
        <Check className="size-4" aria-hidden />
      </span>
    </div>
  );
}

/**
 * Add photo: choose files, drop them, paste one (only while this dialog is open) or give a link. The photos wait here until the
 * person says Bottle or Label, and only then is anything sent. A file the app would refuse is turned away before it is sent, and a
 * mixed batch keeps its good photos and says how many were skipped.
 */
export function AddPhotoDialog({
  bottleId,
  expressionId,
  trigger,
  initialError = null,
}: {
  bottleId: number;
  expressionId: number;
  trigger: React.ReactNode;
  /** Said on arrival, as when the bottle saved but its photos did not upload; opens the dialog on the failure. */
  initialError?: string | null;
}) {
  const router = useRouter();
  const [open, setOpen] = React.useState(initialError !== null);
  const [step, setStep] = React.useState<Step>(initialError ? "failed" : "choose");
  const [items, setItems] = React.useState<Item[]>([]);
  const [skipped, setSkipped] = React.useState<string | null>(null);
  const [note, setNote] = React.useState<string | null>(null);
  const [message, setMessage] = React.useState<string>(initialError ?? "");
  const [dragOver, setDragOver] = React.useState(false);
  const [link, setLink] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const inputRef = React.useRef<HTMLInputElement>(null);
  const urls = React.useRef<string[]>([]);
  // Photos stored by an attempt that failed part way; they are not sent again and still count in the message.
  const stored = React.useRef(0);
  // Closing the dialog ends its session; an upload or link check started in an earlier session must not touch the next one.
  const session = React.useRef(createSessionGuard());
  // A link check has its own guard: accepting files ends a pending check without touching an upload in flight.
  const linkGuard = React.useRef(createSessionGuard());

  function forget() {
    for (const url of urls.current) URL.revokeObjectURL(url);
    urls.current = [];
  }
  React.useEffect(() => forget, []);

  function reset() {
    session.current.invalidate();
    linkGuard.current.invalidate();
    forget();
    stored.current = 0;
    setItems([]);
    setSkipped(null);
    setNote(null);
    setLink("");
    setBusy(false);
    setStep("choose");
  }

  function take(files: File[]) {
    if (files.length === 0) return;
    const good: Item[] = [];
    let first = null as ReturnType<typeof checkFile>;
    for (const original of files) {
      // A browser that gives HEIC no type would have the server refuse it; say what it is.
      const type = original.type || typeForFileName(original.name);
      const file = type && type !== original.type ? new File([original], original.name, { type }) : original;
      const bad = checkFile(file);
      if (bad) first ??= bad;
      else {
        const preview = URL.createObjectURL(file);
        urls.current.push(preview);
        good.push({ id: crypto.randomUUID(), file, preview });
      }
    }
    if (good.length === 0) {
      setNote(failureMessage(first!));
      return;
    }
    linkGuard.current.invalidate();
    setBusy(false);
    setLink("");
    setNote(null);
    const count = files.length - good.length;
    setSkipped(count > 0 ? `${count} skipped. ${failureMessage(first!)}` : null);
    setItems(good);
    setStep("attribute");
  }

  async function addLink() {
    const mine = linkGuard.current.begin();
    const dialogSession = session.current.begin();
    setBusy(true);
    setNote(null);
    try {
      const response = await fetch("/api/photos/stage", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ url: link.trim() }),
      });
      const staged = (await response.json()) as { ok: true; token: string; previewUrl: string } | { ok: false; warning: string };
      if (!linkGuard.current.isCurrent(mine) || !session.current.isCurrent(dialogSession)) return;
      if (staged.ok) {
        setItems([{ id: staged.token, token: staged.token, preview: staged.previewUrl }]);
        setSkipped(null);
        setLink("");
        setStep("attribute");
      } else setNote(failureMessage(linkFailure(staged.warning)));
    } catch {
      if (!linkGuard.current.isCurrent(mine) || !session.current.isCurrent(dialogSession)) return;
      setNote(failureMessage("link-unreachable"));
    }
    setBusy(false);
  }

  async function attach(target: "bottle" | "label") {
    const mine = session.current.begin();
    setStep("sending");
    const append = (data: FormData, item: Item, name: string) => (item.file ? data.append(name, item.file) : data.append("staged", item.token!));
    let attached = 0;
    let failure: string | null = null;
    if (target === "bottle") {
      const data = new FormData();
      data.append("bottleOnly", "1");
      for (const item of items) append(data, item, "images");
      const result = await send(`/api/bottles/${bottleId}/images`, data);
      if (!session.current.isCurrent(mine)) {
        if (result.ok || (result.imageIds?.length ?? 0) > 0) router.refresh();
        return;
      }
      if (result.ok) attached = items.length;
      else {
        // Some may have been stored before one failed; those stay attached and are not sent again.
        attached = Math.min(result.imageIds?.length ?? 0, items.length);
        failure = result.error;
      }
    } else {
      // The label route takes one photo at a time; they go in the order chosen and stop at the first that fails.
      for (const item of items) {
        const data = new FormData();
        data.append("hero", "0");
        append(data, item, "photo");
        const result = await send(`/api/expressions/${expressionId}/photo`, data);
        if (!session.current.isCurrent(mine)) {
          if (result.ok) router.refresh();
          return;
        }
        if (!result.ok) {
          failure = result.error;
          break;
        }
        attached += 1;
      }
    }
    if (attached > 0) router.refresh();
    if (failure !== null) {
      // What was attached stays attached; what was not stays here to try again.
      stored.current += attached;
      setItems((current) => current.slice(attached));
      setMessage(failure);
      setStep("failed");
      return;
    }
    const where = target === "bottle" ? "the bottle" : "the label";
    const total = stored.current + attached;
    setMessage(`${total === 1 ? "1 photo" : `${total} photos`} added to ${where}.${skipped ? ` ${skipped.split(".")[0]}.` : ""}`);
    setStep("done");
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) reset();
      }}
    >
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent
        className="max-w-xl"
        aria-describedby={undefined}
        onPaste={(event) => {
          // Pasting into the link box is for the link box; a paste anywhere else in the dialog stages the copied image.
          if (step !== "choose" || (event.target as HTMLElement).closest("input, textarea")) return;
          const files = Array.from(event.clipboardData.files);
          if (files.length === 0) return;
          event.preventDefault();
          take(files);
        }}
      >
        <DialogHeader>
          <DialogTitle>{step === "failed" ? "Upload Failed" : "Add Photo"}</DialogTitle>
        </DialogHeader>
        <div className="flex flex-col gap-4 overflow-y-auto p-6">
          {step === "choose" ? (
            <>
              <div
                className={cn(
                  "flex flex-col items-center justify-center gap-3 border border-dashed border-border px-6 py-10",
                  dragOver && "border-foreground bg-muted/40",
                )}
                onDragOver={(event) => {
                  event.preventDefault();
                  setDragOver(true);
                }}
                onDragLeave={() => setDragOver(false)}
                onDrop={(event) => {
                  event.preventDefault();
                  setDragOver(false);
                  take(Array.from(event.dataTransfer.files));
                }}
              >
                <p className="text-sm text-muted-foreground">Drop photos here</p>
                <Button type="button" variant="outline" size="sm" onClick={() => inputRef.current?.click()}>
                  Choose files
                </Button>
                <input
                  ref={inputRef}
                  type="file"
                  accept="image/*,.heic,.heif"
                  multiple
                  className="sr-only"
                  tabIndex={-1}
                  aria-label="Choose photos"
                  onChange={(event) => {
                    take(Array.from(event.target.files ?? []));
                    event.target.value = "";
                  }}
                />
              </div>
              <form
                className="flex gap-2"
                onSubmit={(event) => {
                  event.preventDefault();
                  if (link.trim() !== "") void addLink();
                }}
              >
                <Input
                  type="url"
                  value={link}
                  onChange={(event) => setLink(event.target.value)}
                  placeholder="Or paste a link to a photo"
                  aria-label="Link to a photo"
                  autoComplete="off"
                />
                <Button type="submit" size="sm" disabled={busy || link.trim() === ""}>
                  {busy ? <Loader2 className="size-4 animate-spin" /> : null}
                  Add
                </Button>
              </form>
              {note ? (
                <p role="alert" className="text-sm text-destructive">
                  {note}
                </p>
              ) : null}
            </>
          ) : null}

          {step === "attribute" || step === "sending" || step === "done" ? (
            <>
              <div className={cn("grid gap-3", items.length > 1 ? "grid-cols-2 sm:grid-cols-3" : "grid-cols-1")}>
                {items.map((item) => (
                  <Preview key={item.id} item={item} className={items.length > 1 ? "aspect-square" : "h-[min(60dvh,28rem)]"} />
                ))}
              </div>
              {step === "done" ? (
                <div className="flex items-center justify-between gap-3">
                  <p role="status" className="text-sm text-success">
                    {message}
                  </p>
                  <DialogClose asChild>
                    <Button type="button" size="sm">
                      Done
                    </Button>
                  </DialogClose>
                </div>
              ) : (
                <div className="flex flex-wrap items-center gap-2">
                  <div role="group" aria-label="Attach to" className="flex gap-2">
                    <Button type="button" size="sm" disabled={step === "sending"} onClick={() => void attach("bottle")}>
                      {step === "sending" ? <Loader2 className="size-4 animate-spin" /> : null}
                      Bottle
                    </Button>
                    <Button type="button" variant="outline" size="sm" disabled={step === "sending"} onClick={() => void attach("label")}>
                      Label
                    </Button>
                  </div>
                  {skipped ? (
                    <p role="status" className="text-sm text-muted-foreground">
                      {skipped}
                    </p>
                  ) : null}
                </div>
              )}
            </>
          ) : null}

          {step === "failed" ? (
            <div className="flex flex-col items-start gap-3">
              <p role="alert" className="text-sm text-destructive">
                {message}
              </p>
              <Button type="button" size="sm" onClick={() => setStep(items.length > 0 ? "attribute" : "choose")}>
                Try again
              </Button>
            </div>
          ) : null}
        </div>
      </DialogContent>
    </Dialog>
  );
}
