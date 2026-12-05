import { extractMultipartBoundary, parseMultipartImagePart } from './multipartImageHelpers.js';

const MAX_MULTIPART_STREAM_BYTES = 5 * 1024 * 1024 + 64 * 1024;

export {
  extractMultipartBoundary as extractBoundary,
  parseMultipartImagePart as parseMultipartProductImage,
} from './multipartImageHelpers.js';

/**
 * Express middleware that parses a multipart/form-data request for product image uploads.
 *
 * @param {import('express').Request} req
 * @param {import('express').Response} res
 * @param {import('express').NextFunction} next
 */
export function multipartProductImageMiddleware(req, res, next) {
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
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    totalBytes += buf.length;

    if (totalBytes > MAX_MULTIPART_STREAM_BYTES) {
      aborted = true;
      const err = new Error('The image exceeds the maximum size of 5 MB.');
      err.code = 'FILE_TOO_LARGE';
      err.statusCode = 422;
      return next(err);
    }

    chunks.push(buf);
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
      const err = new Error('image field is required');
      err.code = 'VALIDATION_ERROR';
      err.statusCode = 400;
      return next(err);
    }

    req.file = {
      buffer: parsedFile.buffer,
      mimeType: parsedFile.mimeType,
      size: parsedFile.size,
      originalName: parsedFile.originalName,
    };

    return next();
  });
}
