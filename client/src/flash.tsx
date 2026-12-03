/** Flash messages ("Saved.", "That receipt was already uploaded.") that survive a page change. */
import { createContext, type ReactNode, useCallback, useContext, useMemo, useState } from "react";

export type FlashKind = "ok" | "error";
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
      {messages.map((m) => (
        <div key={m.id} className={`flash ${m.kind}`} role={m.kind === "error" ? "alert" : "status"}>
          <span>{m.text}</span>
          <button type="button" aria-label="Dismiss" onClick={() => dismiss(m.id)}>×</button>
        </div>
      ))}
    </>
  );
}
