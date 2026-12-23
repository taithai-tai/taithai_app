
export async function share(blob, name, title, text, url) {
  const file = new File([blob], name, { type: 'image/png' }), data = { files: [file], title };
  if (!navigator.canShare?.({ files: [file] })) return false;
  if (text) data.text = text;
  if (url && navigator.canShare({ ...data, url })) data.url = url;
  try { await navigator.share(data); } catch (error) { if (error?.name !== 'AbortError') throw error; }
  return true;
}
