import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs/promises';
import path from 'node:path';
import { QueryTypes } from 'sequelize';
import { db } from '../../db';
import { AuditLog } from '../../audit-log/audit-log.model';
import { ApiError } from '../../utils/api-error';
import { DisciplinaryUser } from './disciplinary.service';

export const MAX_EVIDENCE_SIZE = 50 * 1024 * 1024;
const STORAGE_ROOT =
  process.env.DISCIPLINARY_PRIVATE_STORAGE_PATH || path.join(process.cwd(), 'private', 'disciplinary-evidence');
const EXTENSIONS = new Set([
  '.pdf',
  '.doc',
  '.docx',
  '.xls',
  '.xlsx',
  '.eml',
  '.msg',
  '.jpg',
  '.jpeg',
  '.png',
  '.gif',
  '.webp',
  '.mp3',
  '.wav',
  '.m4a',
  '.mp4',
  '.mov',
  '.avi',
]);

const has = (user: DisciplinaryUser, permission: string) =>
  (user.permissions ?? []).some((item) => item.toUpperCase() === permission);
const allowed = (user: DisciplinaryUser) =>
  has(user, 'VIEW_DISCIPLINARY') ||
  has(user, 'MANAGE_DISCIPLINARY') ||
  has(user, 'INITIATE_DISCIPLINARY') ||
  has(user, 'APPROVE_DISCIPLINARY');

export function sniffEvidenceType(buffer: Buffer, extension: string, claimed: string) {
  if (buffer.subarray(0, 5).toString() === '%PDF-') return 'application/pdf';
  if (buffer.subarray(0, 4).toString() === 'PK\x03\x04') return 'application/zip';
  if (buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (buffer.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return 'image/jpeg';
  if (buffer.subarray(0, 4).toString() === 'RIFF') return 'audio/wav';
  if (buffer.subarray(0, 4).toString() === 'OggS') return 'audio/ogg';
  if (buffer.subarray(0, 4).toString() === 'ftyp' || buffer.subarray(4, 8).toString() === 'ftyp') return 'video/mp4';
  if (extension === '.eml' && /^(From:|Received:|Date:|Subject:)/im.test(buffer.subarray(0, 4096).toString('utf8')))
    return 'message/rfc822';
  if (extension === '.msg' && buffer.subarray(0, 8).equals(Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])))
    return 'application/vnd.ms-outlook';
  if (
    buffer.subarray(0, 8).equals(Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])) &&
    ['.doc', '.xls'].includes(extension)
  )
    return claimed || 'application/octet-stream';
  // Office files are ZIP containers; require the claimed content family and extension.
  if (buffer.subarray(0, 4).toString() === 'PK\x03\x04' && ['.docx', '.xlsx'].includes(extension))
    return claimed || 'application/zip';
  return null;
}

export function isEvidenceExtensionAllowed(fileName: string) {
  return EXTENSIONS.has(path.extname(fileName).toLowerCase());
}

function validateUpload(file: Express.Multer.File) {
  if (!file || !Buffer.isBuffer(file.buffer)) throw ApiError.badRequest('No file uploaded');
  if (file.size <= 0 || file.size > MAX_EVIDENCE_SIZE) throw ApiError.validationError('Evidence must be between 1 byte and 50MB');
  const ext = path.extname(file.originalname).toLowerCase();
  if (!isEvidenceExtensionAllowed(file.originalname)) throw ApiError.validationError('Unsupported evidence file type');
  const detected = sniffEvidenceType(file.buffer, ext, file.mimetype);
  if (!detected || (detected === 'application/octet-stream' && !['.doc', '.xls'].includes(ext)))
    throw ApiError.validationError('The uploaded file type could not be verified');
  return { ext, detected };
}
async function scanFile(executable: string, absolute: string) {
  try {
    await promisify(execFile)(
      executable,
      [
        ...(process.env.DISCIPLINARY_CLAMD_CONFIG ? ['--config-file', process.env.DISCIPLINARY_CLAMD_CONFIG] : []),
        '--stream',
        '--no-summary',
        absolute,
      ],
      {
        timeout: 60000,
      },
    );
  } catch (error) {
    if ((error as { code?: unknown }).code === 1) throw ApiError.validationError('Evidence failed malware screening.');
    throw ApiError.conflict('Evidence scanner unavailable. Retry the upload later.');
  }
}
export class DisciplinaryEvidenceService {
  static async add(user: DisciplinaryUser, caseId: number, file: Express.Multer.File, metadata: any) {
    if (!has(user, 'MANAGE_DISCIPLINARY') && !has(user, 'INITIATE_DISCIPLINARY'))
      throw ApiError.forbidden('You cannot upload disciplinary evidence');
    const { ext, detected } = validateUpload(file);
    const transaction = await db.transaction();
    let storageKey: string | undefined;
    let cleanPath: string | undefined;
    try {
      const [cases] = await db.query<any>(
        'SELECT id,case_reference,company_id,initiated_by_user_id,assigned_hr_officer_user_id,status FROM disciplinary_cases WHERE id=:caseId AND company_id=(SELECT company_id FROM employees WHERE email=:email) LIMIT 1 FOR UPDATE',
        { replacements: { caseId, email: user.email }, type: QueryTypes.SELECT, transaction },
      );
      if (!cases) throw ApiError.notFound('Disciplinary case not found');
      const ownDraft = cases.status === 'DRAFT' && cases.initiated_by_user_id === user.id && has(user, 'INITIATE_DISCIPLINARY');
      const supplementary =
        has(user, 'MANAGE_DISCIPLINARY') &&
        cases.assigned_hr_officer_user_id === user.id &&
        [
          'UNDER_REVIEW',
          'UNDER_INVESTIGATION',
          'DC_SCHEDULED',
          'DC_HEARING_COMPLETED',
          'REPORT_IN_DRAFT',
          'RETURNED_FOR_EDIT',
          'PENDING_IMPLEMENTATION',
        ].includes(cases.status);
      if (!ownDraft && !supplementary) throw ApiError.notFound('Editable case not found.');
      const token = crypto.randomUUID();
      storageKey = `${cases.company_id}/${cases.case_reference}/${token}${ext}`;
      const absolute = path.join(STORAGE_ROOT, 'quarantine', storageKey);
      await fs.mkdir(path.dirname(absolute), { recursive: true });
      await fs.writeFile(absolute, file.buffer, { flag: 'wx', mode: 0o600 });
      let scanStatus = 'PENDING_SCAN';
      if (process.env.DISCIPLINARY_CLAMDSCAN_PATH) {
        await scanFile(process.env.DISCIPLINARY_CLAMDSCAN_PATH, absolute);
        cleanPath = path.join(STORAGE_ROOT, storageKey);
        await fs.mkdir(path.dirname(cleanPath), { recursive: true, mode: 0o700 });
        await fs.rename(absolute, cleanPath);
        scanStatus = 'CLEAN';
      }
      await db.query(
        "INSERT INTO disciplinary_evidence_attachments (case_id,uploaded_by_user_id,file_name,mime_type,storage_key,file_size_bytes,evidence_category,description,is_original_submission,scan_status,detected_mime_type,quarantined_at,created_by,updated_by,created_at,updated_at,record_version) VALUES (:caseId,:userId,:name,:mime,:key,:size,:category,:description,:original,'PENDING_SCAN',:detected,NOW(),:userId,:userId,NOW(),NOW(),1)",
        {
          replacements: {
            caseId,
            userId: user.id,
            name: file.originalname,
            mime: detected,
            detected,
            key: storageKey,
            size: file.size,
            category: metadata?.evidenceCategory || 'OTHER',
            description: metadata?.description || null,
            original: cases.status === 'DRAFT',
          },
          transaction,
        },
      );
      if (cleanPath)
        await db.query(
          "UPDATE disciplinary_evidence_attachments SET scan_status='CLEAN', verified_at=NOW() WHERE case_id=:caseId AND storage_key=:storageKey",
          { replacements: { caseId, storageKey }, transaction },
        );
      await AuditLog.create(
        {
          entity: 'DisciplinaryEvidence',
          entityId: storageKey,
          userId: user.id,
          action: 'CREATE',
          description: `Evidence uploaded for ${cases.case_reference}`,
        },
        { transaction },
      );
      await transaction.commit();
      return {
        fileName: file.originalname,
        storageReference: storageKey,
        fileSize: file.size,
        detectedMimeType: detected,
        scanStatus,
        status: cleanPath ? 'AVAILABLE' : 'QUARANTINED',
      };
    } catch (error) {
      await transaction.rollback();
      if (cleanPath) await fs.rm(cleanPath, { force: true });
      if (storageKey) await fs.rm(path.join(STORAGE_ROOT, 'quarantine', storageKey), { force: true }).catch(() => undefined);
      throw error;
    }
  }

  static async download(user: DisciplinaryUser, evidenceId: number) {
    if (!allowed(user)) throw ApiError.forbidden('You cannot access disciplinary evidence');
    const [row] = await db.query<any>(
      'SELECT e.*, c.company_id,c.department_id,c.status,c.initiated_by_user_id,c.assigned_hr_officer_user_id FROM disciplinary_evidence_attachments e JOIN disciplinary_cases c ON c.id=e.case_id WHERE e.id=:evidenceId AND c.company_id=(SELECT company_id FROM employees WHERE email=:email) LIMIT 1',
      { replacements: { evidenceId, email: user.email }, type: QueryTypes.SELECT },
    );
    if (!row) throw ApiError.notFound('Evidence not found');
    const permitted =
      (row.initiated_by_user_id === user.id && row.is_original_submission) ||
      (has(user, 'MANAGE_DISCIPLINARY') && row.assigned_hr_officer_user_id === user.id) ||
      (has(user, 'APPROVE_DISCIPLINARY') &&
        user.permissions?.includes('APPROVE_DISCIPLINARY') &&
        [
          'PENDING_APPROVAL',
          'RESUBMITTED',
          'APPROVED',
          'DECLINED',
          'RETURNED_FOR_EDIT',
          'PENDING_IMPLEMENTATION',
          'CLOSED',
        ].includes(row.status));
    if (!permitted) throw ApiError.notFound('Evidence not found');
    if (row.scan_status !== 'CLEAN') throw ApiError.conflict('Evidence is not available until security scanning is complete');
    const root = path.resolve(STORAGE_ROOT);
    const absolute = path.resolve(root, row.storage_key);
    if (!absolute.startsWith(`${root}${path.sep}`)) throw ApiError.conflict('Invalid evidence storage reference');
    return { absolute, fileName: row.file_name, mimeType: row.detected_mime_type || row.mime_type };
  }
}
