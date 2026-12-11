export async function expireExhaustedMediaJobs(sql,maxAttempts=5){
  return sql`with expired as materialized (
      select id,aggregate_id,attempts,payload from job_outbox
      where job_type='process_upload' and state='running' and (locked_at is null or locked_at<now()-interval '10 minutes') and attempts>=${maxAttempts}
      for update skip locked
    ), dead as (
      update job_outbox j set state='dead',locked_at=null,last_error_code='worker_lease_expired',updated_at=now()
      from expired e where j.id=e.id and j.state='running' and j.attempts=e.attempts
      returning j.id,j.aggregate_id,j.attempts,j.payload
    ), failed_media as (
      update media_assets m set state='failed',updated_at=now()
      from dead d where m.id=d.aggregate_id and m.state in ('uploaded','processing')
        and coalesce(d.payload->>'generatePoster','false')<>'true'
        and coalesce(d.payload->>'stripPublishedImageMetadata','false')<>'true'
      returning m.id
    ), failed_detectors as (
      update detector_runs detector set state='failed',result_code='worker_lease_expired',safe_summary='Upload worker repeatedly lost its lease before processing completed; author retry is available',completed_at=now()
      where detector.provider='upload_processor' and detector.state='pending'
        and detector.case_id in(select c.id from moderation_cases c join dead d on d.aggregate_id=c.media_id
          where coalesce(d.payload->>'generatePoster','false')<>'true' and coalesce(d.payload->>'stripPublishedImageMetadata','false')<>'true')
      returning detector.id
    ), logged as (
      insert into audit_events(event_type,entity_type,entity_id,request_id,reason,new_value)
      select case when d.payload->>'generatePoster'='true' then 'video_poster_generation_failed'
        when d.payload->>'stripPublishedImageMetadata'='true' then 'published_image_metadata_cleanup_failed'
        else 'upload_worker_lease_expired' end,
        'media_asset',d.aggregate_id::text,'media-worker-expired:'||d.id::text||':'||d.attempts::text,
        'Media worker lease expired after the maximum processing attempts',
        jsonb_build_object('jobId',d.id::text,'attempt',d.attempts,'lastStage',d.payload->>'progressStage')
      from dead d returning id
    ) select (select count(*)::int from dead) dead_count,(select count(*)::int from failed_media) failed_media_count,
      (select count(*)::int from failed_detectors) failed_detector_count,(select count(*)::int from logged) logged_count`;
}

export async function claimNextMediaJob(sql,maxAttempts=5){
  await expireExhaustedMediaJobs(sql,maxAttempts);
  const rows=await sql`with candidate as (
      select id from job_outbox where job_type='process_upload'
        and ((state in ('queued','retry') and available_at<=now())
          or (state='running' and (locked_at is null or locked_at<now()-interval '10 minutes') and attempts<${maxAttempts}))
      order by created_at for update skip locked limit 1
    ), claimed as (
      update job_outbox j set state='running',attempts=j.attempts+1,locked_at=now(),updated_at=now(),
        payload=coalesce(j.payload,'{}'::jsonb)||jsonb_build_object('progressStage','claimed','progressAt',now())
      from candidate c where j.id=c.id returning j.id,j.aggregate_id,j.attempts,j.payload
    ) select * from claimed`;
  return rows[0];
}
