/**
 * Migration 16: website wording that follows Meta, Google Ads and payment-gateway rules.
 * Applies the phrase list in config/wording-updates.js to text already saved in the admin:
 * homepage sections, banners, tips, FAQs and answers, blog articles, packages, offers, services,
 * team profiles, career openings and site settings. Also renames 3 page addresses and 2 blog
 * addresses (the old addresses keep working through redirects).
 * Exact phrases only: anything the admin wrote differently is left as it is.
 * Prices, offers' amounts, service keys and customers' own stories are not touched. Safe to run again.
 */
const { allPairs, RENAMED_BLOG_SLUGS } = require('../config/wording-updates');

// [table, column]
const FIELDS = [
  ['hero_banners', 'admin_title'], ['hero_banners', 'tag_eyebrow'], ['hero_banners', 'category_sub'],
  ['hero_banners', 'headline'], ['hero_banners', 'headline_emphasis'], ['hero_banners', 'description'],
  ['hero_banners', 'cta_label'], ['hero_banners', 'cta_url'], ['hero_banners', 'secondary_cta_label'],
  ['hero_banners', 'secondary_cta_url'], ['hero_banners', 'image_path'], ['hero_banners', 'mobile_image_path'],
  ['hero_banners', 'alt_text'], ['hero_banners', 'pills'],
  ['tips', 'category'], ['tips', 'tip_text'], ['tips', 'photo_url'], ['tips', 'alt_text'], ['tips', 'cta_label'], ['tips', 'cta_url'],
  ['homepage_sections', 'headline'], ['homepage_sections', 'subheadline'], ['homepage_sections', 'body_text'], ['homepage_sections', 'content_json'],
  ['faqs', 'question'], ['faqs', 'answer_html'], ['faqs', 'category'],
  ['visitor_questions', 'answer_html'],
  ['blog_articles', 'title'], ['blog_articles', 'excerpt'], ['blog_articles', 'body_html'], ['blog_articles', 'alt_text'],
  ['blog_articles', 'cover_image'], ['blog_articles', 'banner_image'], ['blog_articles', 'thumbnail_image'],
  ['packages', 'name'], ['packages', 'tagline'], ['packages', 'description'], ['packages', 'features'], ['packages', 'badge'],
  ['offers', 'title'], ['offers', 'description'], ['offers', 'image_path'], ['offers', 'image_alt'], ['offers', 'badge_text'],
  ['offers', 'cta_label'], ['offers', 'cta_url'], ['offers', 'terms'],
  ['services', 'name'], ['services', 'description'],
  ['practitioners', 'name'], ['practitioners', 'title'], ['practitioners', 'qualifications'], ['practitioners', 'bio'], ['practitioners', 'photo_url'],
  ['career_openings', 'summary'], ['career_openings', 'responsibilities'], ['career_openings', 'required_skills'], ['career_openings', 'preferred_background'],
  ['site_settings', 'setting_value']
];

module.exports = {
  name: '20261130000016-policy-safe-wording.js',

  async up({ sequelize }) {
    console.log('Running migration: 20261130000016-policy-safe-wording.js...');
    const pairs = allPairs();
    let changed = 0;
    for (const [table, column] of FIELDS) {
      try {
        // read the column once, then run only the replacements that occur in it
        const [rows] = await sequelize.query(`SELECT CAST(\`${column}\` AS CHAR) AS v FROM \`${table}\`;`);
        const text = rows.map(r => (r.v == null ? '' : String(r.v))).join('\n');
        for (const [from, to] of pairs) {
          if (!text.includes(from)) continue;
          const [r] = await sequelize.query(
            `UPDATE \`${table}\` SET \`${column}\` = REPLACE(\`${column}\`, ?, ?) WHERE INSTR(\`${column}\`, ?) > 0;`,
            { replacements: [from, to, from] }
          );
          changed += (r && r.affectedRows) || 0;
        }
      } catch (e) {
        console.log(`  - skipped ${table}.${column}: ${e.message}`);
      }
    }
    // blog addresses (only when the new address is free)
    for (const [from, to] of Object.entries(RENAMED_BLOG_SLUGS)) {
      try {
        const [taken] = await sequelize.query('SELECT `id` FROM `blog_articles` WHERE `slug` = ?;', { replacements: [to] });
        if (!taken.length) {
          await sequelize.query('UPDATE `blog_articles` SET `slug` = ? WHERE `slug` = ?;', { replacements: [to, from] });
        }
      } catch (e) {
        console.log(`  - skipped blog address ${from}: ${e.message}`);
      }
    }
    console.log(`Migration 16 completed successfully (${changed} updates).`);
  },

  async down() {
    console.log('Migration 16 has no automatic rollback (text only; a backup of the database is the way back).');
  }
};
