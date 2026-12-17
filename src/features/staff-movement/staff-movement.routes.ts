import { Request, Router } from 'express';
import { ApiError } from '../../utils/api-error';
import { apiResponse } from '../../utils/api-response';
import { validateAuthToken } from '../authentication/auth.middleware';
import { id, parse } from './staff-movement.intake';
import { destinationDepartments, portalOptions, receivingSupervisors } from './staff-movement.portal';
import { applyCommand, createDraft, listRequests, readRequest } from './staff-movement.requests';

export const movementRequests = Router();
movementRequests.use(validateAuthToken);
const actor = (req: Request) => {
  if (!req.user?.id) {
    throw ApiError.unauthenticated('Authentication required');
  }
  return req.user.id;
};
const requestId = (req: Request) => parse(id, Number(req.params.id));
movementRequests.get('/options', async (req, res) => {
  res.json(apiResponse({ data: await portalOptions(actor(req)) }));
});
movementRequests.get('/options/departments', async (req, res) => {
  res.json(apiResponse({ data: await destinationDepartments(actor(req), req.query) }));
});
movementRequests.get('/options/receiving-supervisors', async (req, res) => {
  res.json(apiResponse({ data: await receivingSupervisors(actor(req), req.query) }));
});
movementRequests.get('/', async (req, res) => {
  res.json(apiResponse({ data: await listRequests(actor(req), req.query) }));
});
movementRequests.post('/', async (req, res) => {
  res.status(201).json(apiResponse({ data: await createDraft(actor(req), req.body) }));
});
movementRequests.get('/:id', async (req, res) => {
  res.json(apiResponse({ data: await readRequest(actor(req), requestId(req)) }));
});
movementRequests.patch('/:id', async (req, res) => {
  res.json(apiResponse({ data: await applyCommand(actor(req), requestId(req), { ...req.body, action: 'EDIT' }) }));
});
movementRequests.post('/:id/actions', async (req, res) => {
  res.json(apiResponse({ data: await applyCommand(actor(req), requestId(req), req.body) }));
});
