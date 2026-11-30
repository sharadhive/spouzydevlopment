/**
 * Migration 15: 9 extra policy pages were merged into the 5 main policies.
 * Links to the old pages that are already saved in the admin (FAQs, answered visitor questions,
 * blog articles, homepage banners, tips) are pointed to their new place.
 * Text only; safe to run more than once.
 */
const { MOVED_PAGES } = require('../config/moved-pages');

// [table, column]
const FIELDS = [
  ['faqs', 'answer_html'],
  ['visitor_questions', 'answer_html'],
  ['blog_articles', 'body_html'],
  ['blog_articles', 'excerpt'],
  ['hero_banners', 'description'],
  ['tips', 'tip_text']
];

module.exports = {
  name: '20261130000015-merged-policy-links.js',

  async up({ sequelize }) {
    console.log('Running migration: 20261130000015-merged-policy-links.js...');
    let changed = 0;
    for (const [table, column] of FIELDS) {
      try {
        // the homepage FAQ that named both pages
        const [r0] = await sequelize.query(
          `UPDATE \`${table}\` SET \`${column}\` = REPLACE(\`${column}\`, ?, ?) WHERE \`${column}\` LIKE ?;`,
          { replacements: ['<a href="confidentiality.htm">Confidentiality Pledge</a> and <a href="privacy-policy.htm">Privacy Policy</a>', '<a href="privacy-policy.htm#confidentiality">Privacy Policy</a>', '%confidentiality.htm%'] }
        );
        changed += (r0 && r0.affectedRows) || 0;
        for (const [from, to] of Object.entries(MOVED_PAGES)) {
          for (const q of ['"', "'"]) {
            const [r] = await sequelize.query(
              `UPDATE \`${table}\` SET \`${column}\` = REPLACE(\`${column}\`, ?, ?) WHERE \`${column}\` LIKE ?;`,
              { replacements: [`href=${q}${from}`, `href=${q}${to}`, `%href=${q}${from}%`] }
            );
            changed += (r && r.affectedRows) || 0;
          }
        }
      } catch (e) {
        console.log(`  - skipped ${table}.${column}: ${e.message}`);
      }
    }
    console.log(`Migration 15 completed successfully (${changed} updates).`);
  },

  async down() {
    console.log('Migration 15 has no automatic rollback (link text only).');
  }
};
