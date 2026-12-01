/**
 * The lowercased extension of a file name or path — the final `.`-suffix of
 * the last path segment. Returns '' for dotfiles (`.env`), trailing-dot names,
 * and extension-less names. Single source for every extension lookup (viewer
 * selection, icon choice, content-type serving, CLI uploads) so they cannot
 * drift apart.
 */
export function extensionOf(fileName: string): string {
  const lastSegment = fileName.split('/').pop() ?? fileName;
  const dotIndex = lastSegment.lastIndexOf('.');
  if (dotIndex <= 0 || dotIndex === lastSegment.length - 1) return '';
  return lastSegment.slice(dotIndex + 1).toLowerCase();
}

const CONTENT_TYPE_BY_EXTENSION: Record<string, string> = {
  html: 'text/html; charset=utf-8',
  htm: 'text/html; charset=utf-8',
  pdf: 'application/pdf',
  csv: 'text/csv; charset=utf-8',
  md: 'text/markdown; charset=utf-8',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  json: 'application/json; charset=utf-8',
  txt: 'text/plain; charset=utf-8',
  zip: 'application/zip',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  bmp: 'image/bmp',
  tif: 'image/tiff',
  tiff: 'image/tiff',
  heic: 'image/heic',
  avif: 'image/avif',
  svg: 'image/svg+xml',
  tsv: 'text/tab-separated-values; charset=utf-8',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  doc: 'application/msword',
  xls: 'application/vnd.ms-excel',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  ppt: 'application/vnd.ms-powerpoint',
  rtf: 'application/rtf',
  gz: 'application/gzip',
  tar: 'application/x-tar',
};

/** The `Content-Type` header value to serve a file under, by its extension. */
export function contentTypeForFilePath(filePath: string): string {
  return CONTENT_TYPE_BY_EXTENSION[extensionOf(filePath)] ?? 'application/octet-stream';
}

/**
 * The bare MIME type of a file (`text/csv`, never `text/csv; charset=utf-8`) —
 * what an upload declares and what a step's `acceptedTypes` is matched against.
 */
export function mimeTypeForFilePath(filePath: string): string {
  const [mimeType] = contentTypeForFilePath(filePath).split(';');
  return (mimeType ?? '').trim();
}
