import { IconCamera, IconClipboard, IconPlus } from "@tabler/icons-react";
import type { FormEvent } from "react";
import { PASTE_ZONE_ATTR, useApp } from "../appState.tsx";

/** "Add receipt" opens the file picker (several files at once is fine).
 * On touch screens a camera button sits beside it. */
export function AddReceiptButtons({ large = false }: { large?: boolean }) {
  const { pick, uploading } = useApp();
  if (large) {
    return (
      <div className="stack" style={{ gap: 8 }}>
        <button type="button" className="btn primary large" disabled={!!uploading} onClick={() => pick("camera")}>
          <IconCamera size={18} aria-hidden="true" />Scan a Receipt
        </button>
        <button type="button" className="btn large" disabled={!!uploading} onClick={() => pick("files")}>
          Choose from Photos
        </button>
        <PasteBox />
      </div>
    );
  }
  return (
    <>
      <button type="button" className="btn camera-only" disabled={!!uploading} onClick={() => pick("camera")} aria-label="Take Photo">
        <IconCamera size={16} aria-hidden="true" />
      </button>
      <button type="button" className="btn primary" disabled={!!uploading} onClick={() => pick("files")}
              title="You can also drop a photo anywhere, or paste one with Ctrl+V">
        <IconPlus size={16} aria-hidden="true" />Add Receipt
      </button>
    </>
  );
}

/** iPhone Safari only offers "Paste" on something editable, so this is a tiny editable box
 * that never takes text: long-press, tap Paste, and the image goes to the app-wide paste handler. */
function PasteBox() {
  const { uploading } = useApp();
  const block = (e: FormEvent) => e.preventDefault();
  return (
    <div className="paste-box camera-only" aria-disabled={!!uploading}>
      <IconClipboard size={16} aria-hidden="true" />
      <div
        {...{ [PASTE_ZONE_ATTR]: "" }}
        className="paste-target"
        contentEditable={!uploading}
        inputMode="none"
        role="textbox"
        aria-label="Paste a copied receipt photo here"
        data-placeholder="Copied a photo? Long-press here and tap Paste"
        onBeforeInput={block}
        onDrop={block}
      />
    </div>
  );
}
