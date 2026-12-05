import { MAX_AVATAR_SIZE_BYTES } from '../../application/use-cases/UploadAvatarUseCase.js';
import { extractMultipartBoundary, parseMultipartImagePart } from './multipartImageHelpers.js';

const MAX_MULTIPART_STREAM_BYTES = MAX_AVATAR_SIZE_BYTES + 64 * 1024;

export {
  extractMultipartBoundary as extractBoundary,
  parseMultipartImagePart as parseMultipartImage,
} from './multipartImageHelpers.js';

/**
 * Express middleware that parses a multipart/form-data request for `POST /v1/profiles/me/avatar`
 * and attaches `req.file`.
 *
 * @param {import('express').Request} req
 * @param {import('express').Response} res
 * @param {import('express').NextFunction} next
 */
export function multipartAvatarMiddleware(req, res, next) {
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
      const err = new Error('The image exceeds the maximum size of 2 MB.');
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
      const err = new Error('Avatar image file is required');
      err.code = 'VALIDATION_ERROR';
      err.statusCode = 400;
      return next(err);
    }

    req.file = parsedFile;
    return next();
  });
}
