import { useEffect, useRef, useState } from 'react';

/** Signale brièvement qu'une étape conseillée vient d'être remplacée. */
export function useAdviceCompletion(title: string, duration = 1_200): boolean {
  const previous = useRef(title);
  const [completed, setCompleted] = useState(false);

  useEffect(() => {
    if (previous.current === title) return;
    previous.current = title;
    setCompleted(true);
    const timer = window.setTimeout(() => setCompleted(false), duration);
    return () => window.clearTimeout(timer);
  }, [title, duration]);

  return completed;
}
