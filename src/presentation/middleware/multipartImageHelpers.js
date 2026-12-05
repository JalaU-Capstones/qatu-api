const CLOSING_MARKER = Buffer.from('--');
const CRLF_MARKER = Buffer.from('\r\n');
const HEADER_END_MARKER = Buffer.from('\r\n\r\n');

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

  const match = /boundary=(?:"([^"]+)"|([^;\s]+))/i.exec(contentType);
  return match ? match[1] || match[2] : null;
}

function getNextMultipartPart(rawBuffer, delimiter, searchStart) {
  const partStart = rawBuffer.indexOf(delimiter, searchStart);
  if (partStart === -1) return null;

  const afterDelimiter = partStart + delimiter.length;
  if (rawBuffer.subarray(afterDelimiter, afterDelimiter + 2).equals(CLOSING_MARKER)) {
    return null;
  }

  const nextDelimiter = rawBuffer.indexOf(delimiter, afterDelimiter);
  if (nextDelimiter === -1) return null;

  let contentStart = afterDelimiter;
  if (rawBuffer.subarray(contentStart, contentStart + 2).equals(CRLF_MARKER)) {
    contentStart += 2;
  }

  let partEnd = nextDelimiter;
  if (partEnd >= 2 && rawBuffer.subarray(partEnd - 2, partEnd).equals(CRLF_MARKER)) {
    partEnd -= 2;
  }

  return {
    buffer: rawBuffer.subarray(contentStart, partEnd),
    nextSearchStart: nextDelimiter,
  };
}

function extractImagePart(partBuffer) {
  const headerEnd = partBuffer.indexOf(HEADER_END_MARKER);
  if (headerEnd === -1) return null;

  const rawHeaders = partBuffer.subarray(0, headerEnd).toString('utf8');
  const nameMatch = /name="([^"]+)"/i.exec(rawHeaders);
  if (!nameMatch || nameMatch[1] !== 'image') return null;

  const filenameMatch = /filename="([^"]*)"/i.exec(rawHeaders);
  const contentTypeMatch = /Content-Type:\s*([^\r\n;]+)/i.exec(rawHeaders);
  const bodyBuffer = partBuffer.subarray(headerEnd + HEADER_END_MARKER.length);

  return {
    fieldName: nameMatch[1],
    originalName: filenameMatch ? filenameMatch[1] : '',
    mimeType: contentTypeMatch ? contentTypeMatch[1].trim().toLowerCase() : '',
    buffer: Buffer.from(bodyBuffer),
    size: bodyBuffer.length,
  };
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
  let searchStart = 0;
  while (searchStart < rawBuffer.length) {
    const part = getNextMultipartPart(rawBuffer, delimiter, searchStart);
    if (!part) return null;

    searchStart = part.nextSearchStart;
    const imagePart = extractImagePart(part.buffer);
    if (imagePart) return imagePart;
  }

  return null;
}

/**
 * Creates a bounded middleware for extracting an image from a multipart stream.
 *
 * @param {Object} options
 * @param {number} options.maxBytes
 * @param {string} options.maxSizeMessage
 * @param {string} options.missingFileMessage
 * @param {(file: Object) => Object} [options.shapeFile]
 * @returns {import('express').RequestHandler}
 */
export function createMultipartImageMiddleware({
  maxBytes,
  maxSizeMessage,
  missingFileMessage,
  shapeFile = (file) => file,
}) {
  return function multipartImageMiddleware(req, res, next) {
    if (req.file) {
      return next();
    }

    const contentType = req.headers?.['content-type'] || '';
    const boundary = extractMultipartBoundary(contentType);

    if (!boundary) {
      const err = new Error('Content-Type must be multipart/form-data');
      err.code = 'VALIDATION_ERROR';
      err.statusCode = 400;
      return next(err);
    }

    const chunks = [];
    let totalBytes = 0;
    let aborted = false;

    req.on('data', (chunk) => {
      if (aborted) return;
      const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      totalBytes += buffer.length;

      if (totalBytes > maxBytes) {
        aborted = true;
        const err = new Error(maxSizeMessage);
        err.code = 'FILE_TOO_LARGE';
        err.statusCode = 422;
        return next(err);
      }

      chunks.push(buffer);
    });

    req.on('error', (err) => {
      if (aborted) return;
      aborted = true;
      return next(err);
    });

    req.on('end', () => {
      if (aborted) return;

      const rawBuffer = Buffer.concat(chunks);
      const parsedFile = parseMultipartImagePart(rawBuffer, boundary);
      if (!parsedFile || parsedFile.size === 0) {
        const err = new Error(missingFileMessage);
        err.code = 'VALIDATION_ERROR';
        err.statusCode = 400;
        return next(err);
      }

      req.file = shapeFile(parsedFile);
      return next();
    });
  };
}
