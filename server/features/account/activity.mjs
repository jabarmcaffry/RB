export async function clearAccountActivity(sql, accountId) {
  const [result] = await sql`with removed as (
      delete from public_post_engagement where account_id=${accountId} returning 1
    ), saved as (
      update public_account_state set state=jsonb_set(state,'{engagement}','[]'::jsonb,true),updated_at=now()
      where account_id=${accountId}
    ) select count(*)::int removed from removed`;
  return result.removed;
}
