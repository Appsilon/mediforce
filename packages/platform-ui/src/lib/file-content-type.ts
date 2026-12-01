/**
 * RFC 6266 `attachment` disposition: plain `filename` for legacy agents plus
 * percent-encoded `filename*` for full Unicode and special-char safety.
 */
export function attachmentContentDisposition(fileName: string): string {
  const encodedFileName = encodeURIComponent(fileName);
  return `attachment; filename="${fileName.replace(/"/g, '\\"')}"; filename*=UTF-8''${encodedFileName}`;
}
