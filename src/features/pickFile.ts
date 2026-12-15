/**
 * Ask the user for a file. The input is attached to the page while the picker is open: iOS Safari can drop
 * the change event of an input that isn't in the document. Resolves null when the picker is cancelled.
 */
export function pickFile(accept: string): Promise<File | null> {
  return new Promise((resolve) => {
    const input = Object.assign(document.createElement('input'), { type: 'file', accept });
    input.style.cssText = 'position:fixed;left:-9999px;width:1px;height:1px;opacity:0';
    let settled = false;
    const finish = (f: File | null) => {
      if (settled) return;
      settled = true;
      input.remove();
      resolve(f);
    };
    input.addEventListener('change', () => finish(input.files?.[0] ?? null));
    input.addEventListener('cancel', () => finish(null));
    document.body.appendChild(input);
    input.click();
  });
}
