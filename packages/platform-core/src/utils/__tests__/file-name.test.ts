import { describe, it, expect } from 'vitest';
import { contentTypeForFilePath, extensionOf, mimeTypeForFilePath } from '../file-name';

describe('file-name helpers', () => {
  it('reads the extension of the last path segment, lowercased', () => {
    expect(extensionOf('out/Report.PDF')).toBe('pdf');
    expect(extensionOf('dir.v2/README')).toBe('');
    expect(extensionOf('.env')).toBe('');
    expect(extensionOf('trailing.')).toBe('');
  });

  it('serves known types with their charset and unknown ones as octet-stream', () => {
    expect(contentTypeForFilePath('ae.csv')).toBe('text/csv; charset=utf-8');
    expect(contentTypeForFilePath('blob.bin')).toBe('application/octet-stream');
  });

  it('gives the bare MIME type an upload declares', () => {
    expect(mimeTypeForFilePath('ae.csv')).toBe('text/csv');
    expect(mimeTypeForFilePath('protocol.pdf')).toBe('application/pdf');
    expect(mimeTypeForFilePath('blob.bin')).toBe('application/octet-stream');
  });

  it('declares the MIME type a browser would for common upload formats, so `image/*` steps accept them', () => {
    expect(mimeTypeForFilePath('photo.gif')).toBe('image/gif');
    expect(mimeTypeForFilePath('photo.webp')).toBe('image/webp');
    expect(mimeTypeForFilePath('scan.TIFF')).toBe('image/tiff');
    expect(mimeTypeForFilePath('legacy.xls')).toBe('application/vnd.ms-excel');
    expect(mimeTypeForFilePath('deck.pptx')).toBe(
      'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    );
    expect(mimeTypeForFilePath('listing.tsv')).toBe('text/tab-separated-values');
  });
});
