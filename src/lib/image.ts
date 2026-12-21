/** Shrinks a photo in the browser before upload (saves data and storage). */
export async function shrinkImage(file: File, max = 512, quality = 0.82): Promise<Blob> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((ok, bad) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => bad(new Error("That image couldn't be opened")); i.src = url; });
    const s = Math.min(1, max / Math.max(img.width, img.height));
    const w = Math.round(img.width * s), h = Math.round(img.height * s);
    const c = document.createElement("canvas"); c.width = w; c.height = h;
    c.getContext("2d")!.drawImage(img, 0, 0, w, h);
    return await new Promise<Blob>((ok, bad) => c.toBlob((b) => (b ? ok(b) : bad(new Error("Couldn't process the image"))), "image/jpeg", quality));
  } finally { URL.revokeObjectURL(url); }
}

/** Square crop from the centre, for profile and group photos. */
export async function squareAvatar(file: File, size = 512): Promise<Blob> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((ok, bad) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => bad(new Error("That image couldn't be opened")); i.src = url; });
    const side = Math.min(img.width, img.height);
    const c = document.createElement("canvas"); c.width = size; c.height = size;
    c.getContext("2d")!.drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, size, size);
    return await new Promise<Blob>((ok, bad) => c.toBlob((b) => (b ? ok(b) : bad(new Error("Couldn't process the image"))), "image/jpeg", 0.85));
  } finally { URL.revokeObjectURL(url); }
}
