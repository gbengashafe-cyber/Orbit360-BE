# Replace `db.define` model values with the project model-declaration pattern

Triage: needs-triage
Status: open

Source: Naming-convention remediation, 17 Dec 2026

## Backlog item

The backend uses Sequelize model values returned from `db.define(...)` in several places, including `src/features/employee/employee-assignment.ts` and `src/features/staff-movement/staff-movement.models.ts`. Their former PascalCase value names resembled class declarations without being classes and violated the backend's variable naming convention.

Inventory every affected `db.define(...)` model value, then assess and replace the pattern with the codebase's preferred model-declaration approach. Preserve each table mapping, association, hook, and existing service behaviour. Add focused model and regression coverage before replacing any declaration, with particular attention to the append-only `employee_assignment_history` table.

## Comments

- Logged at the user's request during naming-convention remediation. The immediate lint fix only renames values; it does not redesign the persistence models.
