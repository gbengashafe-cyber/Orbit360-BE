import path from 'node:path';
import { NextFunction, Request, Response } from 'express';
import multer from 'multer';
import { ApiError } from '../../utils/api-error';

const MAX_FILE_SIZE_IN_MB = 50;

const startsWith = (buffer: Buffer, signature: number[]) => buffer.subarray(0, signature.length).equals(Buffer.from(signature));
const isPdf = (buffer: Buffer) => buffer.subarray(0, 1024).includes('%PDF-');
const isPng = (buffer: Buffer) => startsWith(buffer, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const isJpeg = (buffer: Buffer) => startsWith(buffer, [0xff, 0xd8, 0xff]);
// Legacy Office files, and password-protected modern ones, use the OLE container.
const isOle = (buffer: Buffer) => startsWith(buffer, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
const isOpenXml = (folder: string) => (buffer: Buffer) =>
  isOle(buffer) ||
  (startsWith(buffer, [0x50, 0x4b, 0x03, 0x04]) && buffer.includes('[Content_Types].xml') && buffer.includes(folder));
// Binary content has NUL bytes; so does genuine UTF-16 text, which is identified by its byte-order mark.
const isText = (buffer: Buffer) => startsWith(buffer, [0xff, 0xfe]) || startsWith(buffer, [0xfe, 0xff]) || !buffer.includes(0);

/** Accepted extensions and the content each must actually contain. The browser-supplied MIME type is not trusted. */
const CONTENT_CHECKS = new Map<string, (buffer: Buffer) => boolean>([
  ['.pdf', isPdf],
  ['.doc', isOle],
  ['.xls', isOle],
  ['.ppt', isOle],
  ['.docx', isOpenXml('word/')],
  ['.xlsx', isOpenXml('xl/')],
  ['.pptx', isOpenXml('ppt/')],
  ['.txt', isText],
  ['.csv', isText],
  ['.png', isPng],
  ['.jpg', isJpeg],
  ['.jpeg', isJpeg],
]);

const extensionOf = (file: Express.Multer.File) => path.extname(file.originalname).toLowerCase();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_FILE_SIZE_IN_MB * 1024 * 1024, files: 1 },
  // Unsupported types are refused before their content is buffered.
  fileFilter: (_req, file, callback) => {
    if (CONTENT_CHECKS.has(extensionOf(file))) return callback(null, true);
    return callback(
      ApiError.badRequest('This file type is not supported. Upload a PDF, Word, Excel, PowerPoint, text, CSV, PNG or JPEG file.'),
    );
  },
});

export const receiveDocumentFile = upload.single('file');

export const validateDocumentContent = (req: Request, _res: Response, next: NextFunction) => {
  const file = (req as Request & { file?: Express.Multer.File }).file;
  if (file && !file.buffer.length) throw ApiError.badRequest('This file is empty. Choose another file.');
  if (file && !CONTENT_CHECKS.get(extensionOf(file))?.(file.buffer)) {
    throw ApiError.badRequest(`This file's content does not match its ${extensionOf(file)} type. Choose another file.`);
  }
  next();
};
