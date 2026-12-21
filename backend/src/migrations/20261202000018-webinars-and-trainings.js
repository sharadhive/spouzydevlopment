/**
 * Migration 18: Webinars & Trainings (`training_events`), global popup setting (`events_popup_enabled`),
 * and additive role permissions (`events:*`).
 * Idempotent: safe on fresh and existing databases; seeds zero events automatically.
 */
const { ADDED_PERMISSIONS } = require('../config/permissions');

module.exports = {
  name: '20261202000018-webinars-and-trainings.js',

  async up({ sequelize }) {
    console.log('Running migration: 20261202000018-webinars-and-trainings.js...');
    const models = require('../models');
    await models.TrainingEvent.sync();
    console.log('  + training_events table ready');

    // Global kill-switch / toggle for the floating event popup
    await models.SiteSetting.findOrCreate({
      where: { setting_key: 'events_popup_enabled' },
      defaults: {
        setting_key: 'events_popup_enabled',
        setting_value: 'true',
        category: 'events',
        description: 'Show the right-side event announcement popup for eligible upcoming webinars and trainings'
      }
    });
    console.log('  + events_popup_enabled setting ready');

    const additions = ADDED_PERMISSIONS['20261202000018'] || {};
    for (const [slug, perms] of Object.entries(additions)) {
      const [rows] = await sequelize.query('SELECT `id`, `permissions` FROM `roles` WHERE `slug` = ?;', { replacements: [slug] });
      if (!rows.length) continue;
      let current = rows[0].permissions;
      if (typeof current === 'string') {
        try { current = JSON.parse(current); } catch (e) { current = []; }
      }
      current = Array.isArray(current) ? current : [];
      const merged = Array.from(new Set([...current, ...perms]));
      if (merged.length !== current.length) {
        await sequelize.query('UPDATE `roles` SET `permissions` = ?, `updated_at` = NOW() WHERE `id` = ?;', {
          replacements: [JSON.stringify(merged), rows[0].id]
        });
        console.log(`  ~ Added event permissions to role \`${slug}\``);
      }
    }
    console.log('Migration 18 completed successfully.');
  },

  async down() {
    console.log('Migration 18 has no automatic rollback (additive).');
  }
};
