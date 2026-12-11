// Replaces file:// access. iPad Safari has no file URLs, so files come from
// the Files picker through a hidden <input type="file">.

export function pickFile(accept: string): Promise<File | null> {
  return new Promise(resolve => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    // Some browsers only open the picker for inputs that are in the DOM.
    input.style.position = 'fixed';
    input.style.left = '-9999px';
    document.body.appendChild(input);

    let settled = false;
    const finish = (file: File | null) => {
      if (settled) return;
      settled = true;
      input.remove();
      resolve(file);
    };

    input.addEventListener('change', () => finish(input.files?.[0] ?? null), { once: true });
    // Safari 16.4+ fires 'cancel' when the picker closes with no file.
    input.addEventListener('cancel', () => finish(null), { once: true });
    input.click();
  });
}

export function pickPdf(): Promise<File | null> {
  return pickFile('application/pdf,.pdf');
}
