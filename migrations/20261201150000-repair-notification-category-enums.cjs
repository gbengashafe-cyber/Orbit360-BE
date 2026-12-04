// Reconcile databases that already applied the original category migration.
const categories = require('./20261201120000-add-disciplinary-notification-category.cjs');
module.exports = { up: categories.up, async down() { /* Keep the corrected enum until the category migration is undone. */ } };
