# Disciplinary local acceptance fixtures

These fixtures are restricted to the guarded `orbit360_dev` database. They are synthetic accounts and must not be used against production.

## Accounts

| Account | Email | Local job role | Disciplinary permissions |
| --- | --- | --- | --- |
| HR Officer | `test-hr@gmail.com` | `Orbit360 Local Test HR Officer` | `INITIATE_DISCIPLINARY`, `MANAGE_DISCIPLINARY`, `LIST_EMPLOYEES` |
| HR Manager | `test-hr-manager@gmail.com` | `Orbit360 Local Test HR Manager` | `VIEW_DISCIPLINARY`, `APPROVE_DISCIPLINARY` |
| Supervisor | `test-supervisor@gmail.com` | Existing local supervisor role | None |
| Employee | `test-employee@gmail.com` | Existing local employee role | None |

The local seed utility uses the development-only password configured by `TEST_PASSWORD` and refuses to run unless `NODE_ENV` and the database name identify `orbit360_dev`. Passwords are intentionally not recorded here.

`LIST_EMPLOYEES` is the minimum additional grant required because Case Intake loads its employee selector from the existing `GET /employees` endpoint, which is protected by that permission.

## Provision and cleanup

From `Orbit360-BE`:

```sh
npm run seed:local-test-accounts
npx ts-node src/db/seed-local-test-accounts.ts --cleanup
```

The cleanup command removes only these four synthetic email fixtures, their synthetic HR job roles and their disciplinary job-role permission rows.

## Configuration and case fixtures

The guarded seed also upserts the minimum existing-policy decision configuration for local acceptance:

| Configuration | Key | Behaviour |
| --- | --- | --- |
| DC Decisions | `WARNING` | Written Warning; description `Written warning issued`; final outcome; requires implementation |

The current synthetic acceptance records are:

- Case `DISC-2026-000001` (database id `1`): completed officer workflow, approved Written Warning outcome, implementation completed, case closed.
- Case `DISC-2026-000002` (database id `2`): evidence-quarantine and stale-transition fixture; contains `disciplinary-local-evidence.eml` and is intentionally left in `UNDER_REVIEW` for inspection.
- Case `DISC-2026-000003` (database id `3`): returned-report correction and resubmission fixture; manager return, stale-version rejection, corrected resubmission and subsequent approval were verified.

The `.eml` file is synthetic and contains no real employee or investigation information. Remove the two synthetic cases, their evidence rows/storage, the `WARNING` configuration row and the four account fixtures together using a reviewed local cleanup operation; do not run this cleanup against any non-development database.
