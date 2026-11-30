import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react';

export interface ToastOptions {
  /** One button, for example Undo. */
  action?: { label: string; run: () => void };
  /** How long it stays, in milliseconds. */
  ms?: number;
}
interface ToastItem { id: number; text: string; action?: ToastOptions['action'] }
interface Api { notify: (text: string, options?: ToastOptions) => void }

const Ctx = createContext<Api | null>(null);

/** Short messages in one polite live region, so a screen reader hears each one without being interrupted. */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const next = useRef(1);
  const dismiss = useCallback((id: number) => setItems((xs) => xs.filter((x) => x.id !== id)), []);
  const notify = useCallback((text: string, options: ToastOptions = {}) => {
    const id = next.current++;
    setItems((xs) => [...xs, { id, text, action: options.action }]);
    setTimeout(() => dismiss(id), options.ms ?? 6000);
  }, [dismiss]);
  const api = useMemo(() => ({ notify }), [notify]);
  return (
    <Ctx.Provider value={api}>
      {children}
      <div aria-live="polite" className="pointer-events-none fixed bottom-20 left-4 right-4 z-50 flex flex-col items-start gap-2 md:bottom-4 md:right-auto">
        {items.map((t) => (
          <div key={t.id} className="card pointer-events-auto flex items-center gap-3 !p-3 text-sm shadow-float">
            <span>{t.text}</span>
            {t.action && <button className="btn !min-h-8 !px-2 !py-1 text-xs" onClick={() => { t.action!.run(); dismiss(t.id); }}>{t.action.label}</button>}
          </div>
        ))}
      </div>
    </Ctx.Provider>
  );
}

/** Falls back to doing nothing outside a provider, so a component can be used in isolation. */
export function useToast(): Api {
  return useContext(Ctx) ?? { notify: () => {} };
}
