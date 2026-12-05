import { createMultipartImageMiddleware } from './multipartImageHelpers.js';

const MAX_MULTIPART_STREAM_BYTES = 5 * 1024 * 1024 + 64 * 1024;
const parseProductImageMultipart = createMultipartImageMiddleware({
  maxBytes: MAX_MULTIPART_STREAM_BYTES,
  maxSizeMessage: 'The image exceeds the maximum size of 5 MB.',
  missingFileMessage: 'image field is required',
  shapeFile: ({ buffer, mimeType, size, originalName }) => ({
    buffer,
    mimeType,
    size,
    originalName,
  }),
});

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
  return parseProductImageMultipart(req, res, next);
}
