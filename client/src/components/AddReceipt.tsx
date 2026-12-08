import { IconCamera, IconChevronDown, IconClipboard, IconPencil, IconPhoto, IconPlus } from "@tabler/icons-react";
import { type FormEvent, type KeyboardEvent, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router";
import { PASTE_ZONE_ATTR, useApp } from "../appState.tsx";

/** "Add Receipt" opens a menu: upload photos (several at once is fine) or type one in by hand.
 * On touch screens a camera button sits beside it. */
export function AddReceiptButtons({ large = false }: { large?: boolean }) {
  const { pick, uploading } = useApp();
  const navigate = useNavigate();
  if (large) {
    return (
      <div className="stack" style={{ gap: 8 }}>
        <button type="button" className="btn primary large" disabled={!!uploading} onClick={() => pick("camera")}>
          <IconCamera size={18} aria-hidden="true" />Scan a Receipt
        </button>
        <div className="btn-pair">
          <button type="button" className="btn large" disabled={!!uploading} onClick={() => pick("files")}>
            <IconPhoto size={17} aria-hidden="true" />Choose from Photos
          </button>
          <button type="button" className="btn large" onClick={() => navigate("/receipts/new")}>
            <IconPencil size={17} aria-hidden="true" />Enter Manually
          </button>
        </div>
        <PasteBox />
      </div>
    );
  }
  return (
    <>
      <button type="button" className="btn camera-only" disabled={!!uploading} onClick={() => pick("camera")} aria-label="Take Photo">
        <IconCamera size={16} aria-hidden="true" />
      </button>
      <AddMenu />
    </>
  );
}

/** The Add Receipt button and its two-item menu. */
function AddMenu() {
  const { pick, uploading } = useApp();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    wrap.current?.querySelector<HTMLElement>("[role=menuitem]")?.focus();
    const away = (e: PointerEvent) => { if (!wrap.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [open]);

  const choose = (action: () => void) => () => { setOpen(false); action(); };

  function onKeyDown(e: KeyboardEvent) {
    if (!open) return;
    const items = [...(wrap.current?.querySelectorAll<HTMLElement>("[role=menuitem]") ?? [])];
    const at = items.indexOf(document.activeElement as HTMLElement);
    if (e.key === "Escape") {
      e.preventDefault();
      setOpen(false);
      button.current?.focus();
    } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      items[(at + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length]?.focus();
    } else if (e.key === "Tab") {
      setOpen(false);
    }
  }

  return (
    <div className="menu-wrap" ref={wrap} onKeyDown={onKeyDown}>
      <button type="button" ref={button} className="btn primary" disabled={!!uploading}
              aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <IconPlus size={16} aria-hidden="true" />Add Receipt
        <IconChevronDown size={14} aria-hidden="true" className={`menu-chevron${open ? " open" : ""}`} />
      </button>
      {open && (
        <div className="menu" role="menu" aria-label="Add Receipt">
          <button type="button" role="menuitem" className="menu-item" onClick={choose(() => pick("files"))}>
            <IconPhoto size={18} aria-hidden="true" />
            <span><span className="menu-title">Upload Photo</span><span className="menu-hint">Or drop or paste one anywhere</span></span>
          </button>
          <button type="button" role="menuitem" className="menu-item" onClick={choose(() => navigate("/receipts/new"))}>
            <IconPencil size={18} aria-hidden="true" />
            <span><span className="menu-title">Enter Manually</span><span className="menu-hint">Type in the total and items</span></span>
          </button>
        </div>
      )}
    </div>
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
