import { useEffect, useRef } from 'react';

/** Rückmeldung auf die letzte Aktion, immer an derselben Stelle über der Steuerung. Bleibt so lange, wie man zum Lesen braucht. */
export function Echo({ text, onDone }: { text: string | null; onDone: () => void }) {
  const done = useRef(onDone);
  useEffect(() => { done.current = onDone; });
  useEffect(() => {
    if (!text) return;
    const id = window.setTimeout(() => done.current(), 2600 + text.length * 55);
    return () => window.clearTimeout(id);
  }, [text]);
  return (
    <div className="echo" role="status" aria-live="polite">
      {text && <button key={text} type="button" className="echo-text" onClick={onDone}>{text}</button>}
    </div>
  );
}
