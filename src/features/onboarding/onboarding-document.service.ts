import path from 'node:path';
import config from 'config';
import { PrivateDocumentStorage } from '../../utils/private-document-storage';

export class OnboardingDocumentService extends PrivateDocumentStorage {
  constructor(root = path.resolve(config.get<string>('onboardingDocuments.storagePath'))) {
    super(root, 'onboarding/');
  }
}

export const onboardingDocumentService = new OnboardingDocumentService();
