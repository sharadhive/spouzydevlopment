/**
 * Migration 19: SPOUZY Secure Chat
 *  - tables: secure_chat_threads, secure_chat_messages, secure_chat_media, secure_chat_blocks,
 *    secure_chat_team_members, secure_chat_push_subscriptions, secure_chat_settings
 *  - role `chat_counsellor` (team chat app only) and the settings row
 * Idempotent and additive: safe on fresh and existing databases, nothing is removed.
 */
const { ROLE_DEFINITIONS } = require('../config/permissions');

module.exports = {
  name: '20261203000019-secure-chat.js',

  async up({ sequelize }) {
    console.log('Running migration: 20261203000019-secure-chat.js...');
    const models = require('../models');
    for (const name of [
      'SecureChatThread', 'SecureChatMessage', 'SecureChatMedia', 'SecureChatBlock',
      'SecureChatTeamMember', 'SecureChatPushSubscription', 'SecureChatSettings'
    ]) {
      await models[name].sync();
      console.log(`  + ${models[name].getTableName()} table ready`);
    }

    const role = ROLE_DEFINITIONS.find(r => r.slug === 'chat_counsellor');
    const [rows] = await sequelize.query('SELECT `id` FROM `roles` WHERE `slug` = ?;', { replacements: [role.slug] });
    if (!rows.length) {
      await sequelize.query(
        'INSERT INTO `roles` (`slug`, `name`, `description`, `permissions`, `created_at`, `updated_at`) VALUES (?, ?, ?, ?, NOW(), NOW());',
        { replacements: [role.slug, role.name, role.description, JSON.stringify(role.permissions)] }
      );
      console.log('  + Inserted role `chat_counsellor` (Secure Chat Counsellor)');
    }

    if (!(await models.SecureChatSettings.count())) {
      await models.SecureChatSettings.create({});
      console.log('  + Secure Chat settings created (chat on, team emails ending @spouzy.com)');
    }
    console.log('Migration 19 completed successfully.');
  },

  async down() {
    console.log('Migration 19 has no automatic rollback (additive).');
  }
};
