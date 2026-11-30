/**
 * Migration 12: mail driver and email verification codes.
 * - Creates `mail_configs` (Settings → Mail Driver; the SMTP password is stored encrypted).
 * - Creates `email_otps` (one-time codes for sign-up, password change and forgotten password;
 *   only a hash of each code is stored).
 * Nothing existing is changed. Idempotent: safe on fresh and existing databases.
 * (The website also creates these two tables by itself the first time they are needed.)
 */
module.exports = {
  name: '20261127000012-mail-driver-and-email-codes.js',

  async up() {
    console.log('Running migration: 20261127000012-mail-driver-and-email-codes.js...');
    const models = require('../models');
    await models.MailConfig.sync();
    console.log('  + mail_configs ready');
    await models.EmailOtp.sync();
    console.log('  + email_otps ready');
    console.log('Migration 12 completed successfully.');
  },

  async down() {
    console.log('Migration 12 has no automatic rollback (additive).');
  }
};
