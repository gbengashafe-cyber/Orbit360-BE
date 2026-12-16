import { globSync } from 'glob';
import path from 'node:path';
import { logger } from '../utils/logger';

const loadModels = () => {
  const baseDir = path.resolve(__dirname, '..');

  const pattern = '**/*.model.@(ts|js)';

  const files = globSync(pattern, {
    cwd: baseDir,
    ignore: ['**/node_modules/**', '**/*.d.ts'],
    absolute: true,
  });

  console.info(files);
  logger.info(`Loading ${files.length} model files`);

  for (const file of files) {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    require(file);
  }
};

export { loadModels };
