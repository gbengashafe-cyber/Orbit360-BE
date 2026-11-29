import { existsSync, mkdirSync, readFileSync, writeFileSync, renameSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { Model, ModelStatic, QueryTypes } from 'sequelize';
import { db } from './index';
import { Employee } from '../features/employee/employee.model';
import { Department } from '../features/department/department.model';
import { JobRole } from '../features/job-role/job-role.model';
import {
  MovementBranch,
  MovementLocation,
  MovementGrade,
  MovementCostCentre,
  MovementLegalEntity,
  MovementPosition,
  MovementHeadcount,
  MovementRequestDetail,
} from '../features/staff-movement/staff-movement.models';
const models = {
  branches: MovementBranch,
  locations: MovementLocation,
  grades: MovementGrade,
  costs: MovementCostCentre,
  entities: MovementLegalEntity,
  positions: MovementPosition,
  headcount: MovementHeadcount,
};
type Kind = keyof typeof models;
type Entry = { kind: Kind; id: number; created: string; companyId: number; values: Record<string, string | number> };
const file = resolve('node_modules/.cache/orbit360/manual-movement-seed.json');
async function main() {
  const env = process.env;
  if (
    env.NODE_ENV !== 'development' ||
    env.DB_NAME !== 'orbit360_dev' ||
    !['localhost', '127.0.0.1', '::1'].includes(env.DB_HOST_NAME || '')
  )
    throw Error('Local development orbit360_dev required');
  const cleanup = process.argv.includes('--cleanup');
  const prior: Entry[] = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : [];
  const added: Entry[] = [];
  await db.transaction(async (transaction) => {
    const opt = { transaction, logging: false as const };
    const [target] = await db.query<{ name: string }>('SELECT DATABASE() name', { ...opt, type: QueryTypes.SELECT });
    if (target.name !== 'orbit360_dev') throw Error('Wrong connected database');
    if (cleanup) {
      for (const entry of [...prior].reverse()) {
        if (await MovementRequestDetail.count({ where: { companyId: entry.companyId }, ...opt }))
          throw Error('Requests exist in this company. Retain the seed to protect historical references.');
        const row = await models[entry.kind].findByPk(entry.id, { ...opt, lock: true });
        if (!row) continue;
        if (
          new Date(String(row.get('createdAt'))).getTime() !== Date.parse(entry.created) ||
          Object.entries(entry.values).some(([k, v]) => String(row.get(k)) !== String(v))
        )
          throw Error('Seed row has changed. Manual review required.');
        if (entry.kind === 'positions' && (await MovementHeadcount.count({ where: { positionId: entry.id }, ...opt })))
          throw Error('Position has additional headcount dependencies');
        await row.destroy(opt);
      }
      return;
    }
    async function ensure(
      kind: Kind,
      key: Record<string, string | number>,
      values: Record<string, string | number>,
      companyId: number,
    ) {
      const model: ModelStatic<Model> = models[kind];
      const rows = await model.findAll({ where: key, ...opt, lock: true });
      if (rows.length) {
        if (rows.length !== 1 || Object.entries(values).some(([k, v]) => String(rows[0].get(k)) !== String(v)))
          throw Error('Seed key collision in ' + kind);
        return Number(rows[0].get('id'));
      }
      const row = await model.create({ ...key, ...values }, opt);
      await row.reload(opt);
      added.push({
        kind,
        id: Number(row.get('id')),
        created: new Date(String(row.get('createdAt'))).toISOString(),
        companyId,
        values: { ...key, ...values },
      });
      return Number(row.get('id'));
    }
    const anchors = await Employee.findAll({
      where: { email: ['test-employee@gmail.com', 'test-hr@gmail.com'] },
      ...opt,
      lock: true,
    });
    if (anchors.length !== 2) throw Error('Expected existing local test account mappings');
    for (const companyId of new Set(anchors.map((p) => p.companyId))) {
      const sets: [Kind, string[][]][] = [
        [
          'branches',
          [
            ['TEST-HQ', 'Test Head Office'],
            ['TEST-BR-A', 'Test Branch A'],
            ['TEST-BR-B', 'Test Branch B'],
          ],
        ],
        [
          'locations',
          [
            ['TEST-LOS', 'Test Lagos Office'],
            ['TEST-ABV', 'Test Abuja Office'],
          ],
        ],
        ['grades', Array.from({ length: 5 }, (_, i) => ['TEST-G0' + (i + 1), 'Test Grade 0' + (i + 1)])],
        ['costs', ['HR', 'FIN', 'OPS'].map((v) => ['TEST-' + v + '-001', 'Test ' + v + ' cost centre'])],
        [
          'entities',
          [
            ['TEST-PARENT', 'Test Parent Company'],
            ['TEST-SUB-A', 'Test Subsidiary A'],
          ],
        ],
      ];
      for (const [kind, rows] of sets)
        for (const [code, name] of rows) await ensure(kind, { companyId, code }, { name }, companyId);
      const departments = await Department.findAll({ where: { companyId }, ...opt });
      for (const [code, name, match, roleName, groupRole] of [
        ['TEST-POS-HR', 'Test HR Officer', 'HR and Admin', 'HR/Admin', 'Employee Matters Officer'],
        ['TEST-POS-OPS', 'Test Operations Officer', 'Operations', 'Core Banking Operations', 'Group Admin Manager'],
      ]) {
        const local = departments.find((d) => d.name === match),
          department = local || departments.find((d) => d.name === 'Group - Human Resources');
        if (!department) throw Error('Missing department for ' + name);
        const role = await JobRole.findOne({
          where: { departmentId: department.id, title: local ? roleName : groupRole },
          ...opt,
        });
        if (!role) throw Error('Missing matching designation for ' + name);
        const positionId = await ensure(
          'positions',
          { departmentId: department.id, code },
          { jobRoleId: role.id, name },
          companyId,
        );
        await ensure(
          'headcount',
          { departmentId: department.id, positionId, effectiveFrom: '2026-01-01' },
          { approvedCount: 3 },
          companyId,
        );
      }
    }
  });
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file + '.tmp', JSON.stringify(cleanup ? [] : [...prior, ...added], null, 2));
  renameSync(file + '.tmp', file);
  console.log(cleanup ? 'Removed unchanged owned seed rows.' : 'Created ' + added.length + ' synthetic records in orbit360_dev.');
}
main()
  .catch((e) => {
    console.error(e.message);
    process.exitCode = 1;
  })
  .finally(() => db.close());
