/**
 * Migration 14: Tracking & Ads driver and "where customers come from".
 * - tracking_configs: Google Analytics 4, Google Ads (+ conversion labels), Meta Pixel, Microsoft Clarity,
 *   Google Tag Manager IDs and the cookie-banner switch (Settings & Drivers → Tracking & Ads).
 * - lead_sources: the ad campaign / search / social / direct source saved with each booking, enquiry,
 *   customer account and order (our own database only).
 * Additive and idempotent (the website also creates these tables by itself when they are missing).
 */
module.exports = {
  name: '20261128000014-tracking-and-lead-sources.js',

  async up() {
    console.log('Running migration: 20261128000014-tracking-and-lead-sources.js...');
    const models = require('../models');
    await models.TrackingConfig.sync();
    await models.LeadSource.sync();
    console.log('Migration 14 completed successfully.');
  },

  async down() {
    console.log('Migration 14 has no automatic rollback (additive).');
  }
};
