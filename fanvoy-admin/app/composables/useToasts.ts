export interface Toast { id: number; text: string; tone: 'good' | 'stop' }
let last = 0;

/** Short news after something was done: `useToasts().say(words.done(name))`. Errors belong beside what failed, not here. */
export function useToasts() {
  const toasts = useState<Toast[]>('toasts', () => []);
  const close = (id: number) => { toasts.value = toasts.value.filter((t) => t.id !== id); };
  function say(text: string, tone: Toast['tone'] = 'good') {
    toasts.value = [...toasts.value.slice(-2), { id: ++last, text, tone }];
  }
  return { toasts, say, close };
}
