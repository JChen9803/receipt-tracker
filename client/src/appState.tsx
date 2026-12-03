/** App-wide state: the receipt reader's status, the review count, and receipt uploads
 * (buttons, camera, drag-and-drop or paste anywhere on the page). */
import { IconUpload } from "@tabler/icons-react";
import {
  type ChangeEvent, createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState,
} from "react";
import { useNavigate } from "react-router";
import type { ParserStatus } from "../../shared/types.ts";
import { api, ApiRequestError } from "./api.ts";
import { useFlash } from "./flash.tsx";

interface AppState {
  status: ParserStatus | null;
  refreshStatus: () => void;
  /** Receipts waiting for review. */
  reviewCount: number;
  /** Bumped after every upload/save/delete so pages can reload their data. */
  version: number;
  changed: () => void;
  /** Opens the camera (phones) or the file picker. */
  pick: (source: "camera" | "files") => void;
  uploading: { done: number; total: number } | null;
}

/** Marks the phone "paste a receipt" box, the one editable spot where an image paste is expected. */
export const PASTE_ZONE_ATTR = "data-paste-zone";

/** Images on the clipboard, from a paste event. Browsers expose them as files or as file items. */
function clipboardImages(data: DataTransfer | null): File[] {
  if (!data) return [];
  const files = [...data.files];
  const fromItems = [...data.items].flatMap((it) => {
    const file = it.kind === "file" ? it.getAsFile() : null;
    return file ? [file] : [];
  });
  const all = files.length ? files : fromItems;
  return all.filter((f) => f.type.startsWith("image/"));
}

const Ctx = createContext<AppState | null>(null);

export function useApp(): AppState {
  const value = useContext(Ctx);
  if (!value) throw new Error("useApp must be used inside <AppStateProvider>");
  return value;
}

export function AppStateProvider({ children }: { children: ReactNode }) {
  const navigate = useNavigate();
  const { flash, clear } = useFlash();
  const [status, setStatus] = useState<ParserStatus | null>(null);
  const [reviewCount, setReviewCount] = useState(0);
  const [version, setVersion] = useState(0);
  const [uploading, setUploading] = useState<{ done: number; total: number } | null>(null);
  const [dragging, setDragging] = useState(false);
  const cameraInput = useRef<HTMLInputElement>(null);
  const filesInput = useRef<HTMLInputElement>(null);

  const refreshStatus = useCallback(() => {
    api.status().then(setStatus).catch(() => setStatus(null));
  }, []);
  const changed = useCallback(() => setVersion((v) => v + 1), []);

  useEffect(() => {
    refreshStatus();
    const timer = setInterval(refreshStatus, 30_000);
    return () => clearInterval(timer);
  }, [refreshStatus]);

  useEffect(() => {
    api.listReceipts({ status: "needs_review" }).then((r) => setReviewCount(r.length)).catch(() => {});
  }, [version]);

  const upload = useCallback(async (files: File[]) => {
    const images = files.filter((f) => f.type.startsWith("image/") || /\.(jpe?g|png|webp|bmp|tiff?)$/i.test(f.name));
    if (!images.length) {
      flash("error", "That isn't an image. Use a JPG, PNG or WebP photo of the receipt.");
      return;
    }
    clear();
    const added: number[] = [];
    const problems: string[] = [];
    let lastWarning: string | undefined;
    let duplicateOf: number | undefined;
    for (const [i, file] of images.entries()) {
      setUploading({ done: i, total: images.length });
      try {
        const { receipt, warning } = await api.upload(file);
        added.push(receipt.id);
        lastWarning = warning ?? lastWarning;
      } catch (err) {
        if (err instanceof ApiRequestError && err.status === 409 && err.body.id) duplicateOf = err.body.id;
        problems.push(`${file.name}: ${err instanceof Error ? err.message : "upload failed"}`);
      }
    }
    setUploading(null);
    changed();
    refreshStatus();

    if (images.length === 1) {
      if (added.length) {
        flash(lastWarning ? "error" : "ok", lastWarning ?? "Receipt read. Check the details and confirm.");
        navigate(`/receipts/${added[0]}`);
      } else if (duplicateOf) {
        flash("error", "That receipt was already added.");
        navigate(`/receipts/${duplicateOf}`);
      } else {
        flash("error", problems[0] ?? "Upload failed.");
      }
      return;
    }
    const summary = `${added.length} of ${images.length} receipts added.`;
    flash(problems.length ? "error" : "ok", problems.length ? `${summary} ${problems.join(" ")}` : `${summary} Review them below.`);
    navigate("/receipts?status=needs_review");
  }, [changed, clear, flash, navigate, refreshStatus]);

  const onPick = (e: ChangeEvent<HTMLInputElement>) => {
    const files = [...(e.currentTarget.files ?? [])];
    e.currentTarget.value = ""; // allows picking the same file again
    if (files.length) void upload(files);
  };

  const pick = useCallback((source: "camera" | "files") => {
    (source === "camera" ? cameraInput : filesInput).current?.click();
  }, []);

  // Paste a copied photo anywhere on the page (Ctrl+V on a PC), or into the phone's paste box.
  useEffect(() => {
    const paste = (e: ClipboardEvent) => {
      const target = e.target instanceof Element ? e.target : null;
      const inPasteZone = !!target?.closest(`[${PASTE_ZONE_ATTR}]`);
      // Leave ordinary pasting into the form fields alone.
      if (!inPasteZone && target?.closest("input, textarea, select, [contenteditable]")) return;
      const images = clipboardImages(e.clipboardData);
      if (inPasteZone) e.preventDefault(); // never insert anything into the box itself
      if (!images.length) {
        if (inPasteZone) flash("error", "There's no photo on the clipboard. Copy one in Photos first, then paste here.");
        return;
      }
      e.preventDefault();
      // Pasted photos are usually all named "image.png"; give each a readable name for messages.
      const named = images.map((img, i) =>
        new File([img], `pasted-receipt${images.length > 1 ? `-${i + 1}` : ""}.${img.type.split("/")[1] || "png"}`, { type: img.type }));
      if (!uploading) void upload(named);
    };
    window.addEventListener("paste", paste);
    return () => window.removeEventListener("paste", paste);
  }, [flash, upload, uploading]);

  // Drop receipts anywhere on the page.
  useEffect(() => {
    let depth = 0;
    const hasFiles = (e: DragEvent) => !!e.dataTransfer?.types.includes("Files");
    const enter = (e: DragEvent) => { if (hasFiles(e)) { depth++; setDragging(true); } };
    const leave = (e: DragEvent) => { if (hasFiles(e) && --depth <= 0) { depth = 0; setDragging(false); } };
    const over = (e: DragEvent) => { if (hasFiles(e)) e.preventDefault(); };
    const drop = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      depth = 0;
      setDragging(false);
      if (!uploading) void upload([...(e.dataTransfer?.files ?? [])]);
    };
    window.addEventListener("dragenter", enter);
    window.addEventListener("dragleave", leave);
    window.addEventListener("dragover", over);
    window.addEventListener("drop", drop);
    return () => {
      window.removeEventListener("dragenter", enter);
      window.removeEventListener("dragleave", leave);
      window.removeEventListener("dragover", over);
      window.removeEventListener("drop", drop);
    };
  }, [upload, uploading]);

  const value = useMemo<AppState>(
    () => ({ status, refreshStatus, reviewCount, version, changed, pick, uploading }),
    [status, refreshStatus, reviewCount, version, changed, pick, uploading],
  );

  return (
    <Ctx.Provider value={value}>
      {children}
      {/* capture="environment" opens the back camera on phones. */}
      <input ref={cameraInput} className="visually-hidden" type="file" accept="image/*" capture="environment"
             tabIndex={-1} aria-hidden="true" onChange={onPick} />
      <input ref={filesInput} className="visually-hidden" type="file" accept="image/*" multiple
             tabIndex={-1} aria-hidden="true" onChange={onPick} />
      {dragging && (
        <div className="drop-overlay"><IconUpload size={28} aria-hidden="true" />Drop receipts to add them</div>
      )}
      {uploading && (
        <div className="progress-toast" role="status">
          <span className="spinner" aria-hidden="true" />
          {uploading.total > 1 ? `Reading receipt ${uploading.done + 1} of ${uploading.total}…` : "Reading receipt…"}
        </div>
      )}
    </Ctx.Provider>
  );
}
