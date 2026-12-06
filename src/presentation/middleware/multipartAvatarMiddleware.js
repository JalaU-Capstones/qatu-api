import { MAX_AVATAR_SIZE_BYTES } from '../../application/use-cases/UploadAvatarUseCase.js';
import { createMultipartImageMiddleware } from './multipartImageHelpers.js';

const MAX_MULTIPART_STREAM_BYTES = MAX_AVATAR_SIZE_BYTES + 64 * 1024;
const parseAvatarMultipart = createMultipartImageMiddleware({
  maxBytes: MAX_MULTIPART_STREAM_BYTES,
  maxSizeMessage: 'The image exceeds the maximum size of 2 MB.',
  missingFileMessage: 'Avatar image file is required',
});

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
  return parseAvatarMultipart(req, res, next);
}
