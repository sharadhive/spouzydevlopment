/**
 * Migration 13: "Log in with an email code" switch for the mail driver.
 * - mail_configs.otp_login (on by default): customers may log in with a 6-digit code sent to their
 *   account email instead of the password. Changed in Settings → Mail Driver.
 * Additive and idempotent (the website also adds this column by itself when it is missing).
 */
module.exports = {
  name: '20261127000013-login-with-email-code.js',

  async up({ sequelize }) {
    console.log('Running migration: 20261127000013-login-with-email-code.js...');
    const models = require('../models');
    await models.MailConfig.sync();
    const [cols] = await sequelize.query("SHOW COLUMNS FROM `mail_configs` LIKE 'otp_login';");
    if (cols.length === 0) {
      await sequelize.query('ALTER TABLE `mail_configs` ADD COLUMN `otp_login` TINYINT(1) NOT NULL DEFAULT 1;');
      console.log('  + Added column `mail_configs`.`otp_login`');
    }
    console.log('Migration 13 completed successfully.');
  },

  async down() {
    console.log('Migration 13 has no automatic rollback (additive).');
  }
};
