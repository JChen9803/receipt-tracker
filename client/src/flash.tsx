/** Flash messages ("Saved.", "That receipt was already uploaded.") that survive a page change.
 * Each one fades away after 5 seconds; hovering or focusing it holds it until you move away. */
import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useState } from "react";

const SHOW_MS = 5000;
const FADE_MS = 250;

type FlashKind = "ok" | "error";
interface Flash { id: number; kind: FlashKind; text: string }

interface FlashApi {
  flash: (kind: FlashKind, text: string) => void;
  clear: () => void;
}

const FlashContext = createContext<FlashApi | null>(null);
const MessagesContext = createContext<{ messages: Flash[]; dismiss: (id: number) => void }>({
  messages: [], dismiss: () => {},
});

let nextId = 1;

export function FlashProvider({ children }: { children: ReactNode }) {
  const [messages, setMessages] = useState<Flash[]>([]);
  const flash = useCallback((kind: FlashKind, text: string) => {
    setMessages((m) => [...m, { id: nextId++, kind, text }]);
  }, []);
  const clear = useCallback(() => setMessages([]), []);
  const dismiss = useCallback((id: number) => setMessages((m) => m.filter((x) => x.id !== id)), []);
  const api = useMemo(() => ({ flash, clear }), [flash, clear]);
  const view = useMemo(() => ({ messages, dismiss }), [messages, dismiss]);
  return (
    <FlashContext.Provider value={api}>
      <MessagesContext.Provider value={view}>{children}</MessagesContext.Provider>
    </FlashContext.Provider>
  );
}

export function useFlash(): FlashApi {
  const api = useContext(FlashContext);
  if (!api) throw new Error("useFlash must be used inside <FlashProvider>");
  return api;
}

export function FlashMessages() {
  const { messages, dismiss } = useContext(MessagesContext);
  return (
    <>
      {messages.map((m) => <FlashMessage key={m.id} message={m} dismiss={dismiss} />)}
    </>
  );
}

function FlashMessage({ message, dismiss }: { message: Flash; dismiss: (id: number) => void }) {
  const [held, setHeld] = useState(false);
  const [leaving, setLeaving] = useState(false);

  useEffect(() => {
    if (held) return;
    const timer = setTimeout(() => setLeaving(true), SHOW_MS);
    return () => clearTimeout(timer);
  }, [held]);

  useEffect(() => {
    if (!leaving) return;
    const timer = setTimeout(() => dismiss(message.id), FADE_MS);
    return () => clearTimeout(timer);
  }, [leaving, dismiss, message.id]);

  return (
    <div className={`flash ${message.kind}${leaving ? " leaving" : ""}`} role={message.kind === "error" ? "alert" : "status"}
         onMouseEnter={() => setHeld(true)} onMouseLeave={() => setHeld(false)}
         onFocus={() => setHeld(true)} onBlur={() => setHeld(false)}>
      <span>{message.text}</span>
      <button type="button" aria-label="Dismiss" onClick={() => dismiss(message.id)}>×</button>
    </div>
  );
}
