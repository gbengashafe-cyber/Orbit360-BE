/* eslint-disable sonarjs/public-static-readonly */
import { Request, Response } from 'express';
import { ApiResponse } from '../../utils/api-response';
import { DisciplinaryService } from './disciplinary.service';
import { DisciplinaryEvidenceService } from './disciplinary.evidence';
import { DisciplinarySlaService } from './disciplinary.sla';

const user = (req: Request) => req.user as any;
export class DisciplinaryController {
  static create = async (req: Request, res: Response) =>
    res.status(201).json(
      ApiResponse({
        data: await DisciplinaryService.createCase(user(req), req.body),
        message: 'Disciplinary case draft created',
      }),
    );
  static update = async (req: Request, res: Response) =>
    res.json(
      ApiResponse({
        data: await DisciplinaryService.updateDraft(user(req), Number(req.params.id), req.body),
        message: 'Draft updated',
      }),
    );
  static submit = async (req: Request, res: Response) =>
    res.json(
      ApiResponse({
        data: await DisciplinaryService.submitCase(user(req), Number(req.params.id)),
        message: 'Disciplinary case submitted',
      }),
    );
  static list = async (req: Request, res: Response) =>
    res.json(ApiResponse({ ...(await DisciplinaryService.list(user(req), req.query)), message: 'Disciplinary cases fetched' }));
  static detail = async (req: Request, res: Response) =>
    res.json(
      ApiResponse({
        data: await DisciplinaryService.detail(user(req), Number(req.params.id)),
        message: 'Disciplinary case fetched',
      }),
    );
  static transition = async (req: Request, res: Response) =>
    res.json(
      ApiResponse({
        data: await DisciplinaryService.transition(
          user(req),
          Number(req.params.id),
          req.body.status,
          'MANAGE_DISCIPLINARY',
          req.body,
        ),
        message: 'Disciplinary workflow updated',
      }),
    );
  static report = async (req: Request, res: Response) =>
    res.json(
      ApiResponse({
        data: await DisciplinaryService.submitReport(user(req), Number(req.params.id), req.body.snapshot ?? req.body),
        message: 'Report submitted for approval',
      }),
    );
  static approve = async (req: Request, res: Response) =>
    res.json(
      ApiResponse({
        data: await DisciplinaryService.approval(user(req), Number(req.params.id), req.body.action, req.body),
        message: 'Approval decision recorded',
      }),
    );
  static uploadEvidence = async (req: Request, res: Response) =>
    res.status(201).json(
      ApiResponse({
        data: await DisciplinaryEvidenceService.add(user(req), Number(req.params.id), req.file as Express.Multer.File, req.body),
        message: 'Evidence uploaded and quarantined for security scanning',
      }),
    );
  static downloadEvidence = async (req: Request, res: Response) => {
    const file = await DisciplinaryEvidenceService.download(user(req), Number(req.params.evidenceId));
    res.type(file.mimeType).download(file.absolute, file.fileName);
  };
  static sla = async (req: Request, res: Response) =>
    res.json(
      ApiResponse({
        data: await DisciplinarySlaService.getCaseSla(user(req), Number(req.params.id)),
        message: 'Disciplinary SLA fetched',
      }),
    );
}
