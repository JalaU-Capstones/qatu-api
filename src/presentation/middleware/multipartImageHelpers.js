/**
 * Extracts boundary parameter from a multipart/form-data Content-Type header.
 *
 * @param {string} contentType
 * @returns {string|null}
 */
export function extractMultipartBoundary(contentType) {
  if (
    typeof contentType !== 'string' ||
    !contentType.toLowerCase().includes('multipart/form-data')
  ) {
    return null;
  }

  const match = contentType.match(/boundary=(?:"([^"]+)"|([^;\s]+))/i);
  return match ? match[1] || match[2] : null;
}

/**
 * Parses a multipart/form-data Buffer and extracts the `image` file part.
 *
 * @param {Buffer} rawBuffer
 * @param {string} boundary
 * @returns {{ fieldName: string, originalName: string, mimeType: string, buffer: Buffer, size: number } | null}
 */
export function parseMultipartImagePart(rawBuffer, boundary) {
  const delimiter = Buffer.from(`--${boundary}`);
  const closingMarker = Buffer.from('--');
  const crlfMarker = Buffer.from('\r\n');
  const headerEndMarker = Buffer.from('\r\n\r\n');

  let searchStart = 0;
  while (searchStart < rawBuffer.length) {
    const partStart = rawBuffer.indexOf(delimiter, searchStart);
    if (partStart === -1) break;

    const afterDelimiter = partStart + delimiter.length;
    if (rawBuffer.subarray(afterDelimiter, afterDelimiter + 2).equals(closingMarker)) {
      break;
    }

    const nextDelimiter = rawBuffer.indexOf(delimiter, afterDelimiter);
    if (nextDelimiter === -1) break;

    let contentStart = afterDelimiter;
    if (rawBuffer.subarray(contentStart, contentStart + 2).equals(crlfMarker)) {
      contentStart += 2;
    }

    let partEnd = nextDelimiter;
    if (partEnd >= 2 && rawBuffer.subarray(partEnd - 2, partEnd).equals(crlfMarker)) {
      partEnd -= 2;
    }

    const partBuffer = rawBuffer.subarray(contentStart, partEnd);
    const headerEnd = partBuffer.indexOf(headerEndMarker);

    if (headerEnd !== -1) {
      const rawHeaders = partBuffer.subarray(0, headerEnd).toString('utf8');
      const bodyBuffer = partBuffer.subarray(headerEnd + headerEndMarker.length);

      const nameMatch = rawHeaders.match(/name="([^"]+)"/i);
      const filenameMatch = rawHeaders.match(/filename="([^"]*)"/i);
      const contentTypeMatch = rawHeaders.match(/Content-Type:\s*([^\r\n;]+)/i);

      const fieldName = nameMatch ? nameMatch[1] : '';
      if (fieldName === 'image') {
        return {
          fieldName,
          originalName: filenameMatch ? filenameMatch[1] : '',
          mimeType: contentTypeMatch ? contentTypeMatch[1].trim().toLowerCase() : '',
          buffer: Buffer.from(bodyBuffer),
          size: bodyBuffer.length,
        };
      }
    }

    searchStart = nextDelimiter;
  }

  return null;
}
