import { readFile } from 'node:fs/promises';
import pg from 'pg';
import { fileURLToPath } from 'node:url';

const connectionString = process.env.DATABASE_MIGRATION_URL;
if (!connectionString) throw new Error('Set DATABASE_MIGRATION_URL to Neon’s direct (non-pooler) connection string in the deployment environment.');
const client = new pg.Client({ connectionString, ssl: { rejectUnauthorized: true }, connectionTimeoutMillis: 10_000, query_timeout: 60_000, application_name: 'rebur-schema-migrator' });
const migrations = ['001_admin_platform.sql','002_legal_and_email_two_step.sql','002_public_social.sql','003_public_replies.sql','004_public_account_state.sql','005_editable_public_posts.sql','006_editable_public_replies.sql','007_public_notifications.sql','008_public_engagement.sql','009_public_reposts.sql','010_account_controls.sql','011_manual_media_review.sql','012_child_safety_reporting.sql','013_reconcile_approved_media_posts.sql','014_child_safety_report_record.sql','015_fresh_start_video_processing_name.sql','016_post_view_dwell.sql','017_unbounded_post_dwell.sql','018_video_posters.sql','019_ordered_post_blocks.sql','020_repair_profile_columns.sql','021_media_only_posts.sql','022_cleanup_pending_media.sql','023_search_and_feed_indexes.sql','024_reply_reposts.sql','025_profile_photos.sql','026_scope_login_challenges.sql','027_in_app_support.sql','028_launch_review.sql','029_beta_waitlist.sql','030_beta_invitations.sql','031_private_posts.sql','032_profile_names.sql','033_content_limits.sql','034_account_birthdays.sql','035_username_change_cooldown.sql','036_privacy_choices.sql','038_account_settings_security.sql','039_public_indexing_default.sql','040_public_help_url.sql'];
try {
  await client.connect();
  await client.query('select pg_advisory_lock(482946115)');
  await client.query('create table if not exists schema_migrations (version text primary key, applied_at timestamptz not null default now())');
  for (const migration of migrations) {
    const prior = await client.query('select 1 from schema_migrations where version = $1', [migration]);
    if (prior.rowCount) { console.log(`${migration} already applied.`); continue; }
    const source = await readFile(new URL(`../server/migrations/${migration}`, import.meta.url), 'utf8');
    await client.query('begin');
    try {
      await client.query(source);
      await client.query('insert into schema_migrations(version) values ($1)', [migration]);
      await client.query('commit');
      console.log(`Applied ${migration}.`);
    } catch (error) { await client.query('rollback'); throw error; }
  }
} finally {
  try { await client.query('select pg_advisory_unlock(482946115)'); } catch {}
  await client.end();
}
