import { createClient } from 'npm:@supabase/supabase-js@2.117.3';
import { authorizedWorker } from '../_shared/push-event.ts';
import { collectEaHistory, type HistoryJob } from '../_shared/ea-history-worker.ts';
import { collectTransferPlay, type RelayJob } from '../_shared/transferplay-relay-worker.ts';
Deno.serve(async request => {
  if (!authorizedWorker(request.headers.get('authorization'), Deno.env.get('EA_HISTORY_WORKER_SECRET'))) return new Response('Unauthorized', { status: 401 });
  if (request.method !== 'POST') return new Response('Method not allowed', { status: 405 });
  const url = Deno.env.get('SUPABASE_URL'), key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !key) return new Response('Worker unavailable', { status: 503 });
  const client = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error } = await client.rpc('claim_ea_history_sync', { p_limit: 4 });
  if (error) return new Response('Worker unavailable', { status: 503 });
  let recorded = 0, failed = 0;
  const collected = new Map<string, Awaited<ReturnType<typeof collectEaHistory>>>();
  for (const job of (data ?? []) as HistoryJob[]) {
    try {
      const sourceKey = `${job.platform}:${job.ea_club_id}`;
      const batch = collected.get(sourceKey) ?? await collectEaHistory(job);
      collected.set(sourceKey, batch);
      const { data: count, error } = await client.rpc('record_ea_history_sync', {
        p_period_id: job.period_id, p_lease_id: job.lease_id, p_matches: batch.matches,
        p_snapshots: batch.snapshots, p_errors: batch.errors, p_retry_seconds: batch.retrySeconds,
      });
      if (error) throw error;
      recorded += Number(count ?? 0);
      if (batch.errors.length) failed++;
      if (batch.rateLimited) { await client.rpc('pause_ea_history_sync', { p_seconds: batch.retrySeconds }); break; }
    } catch { failed++; }
  }
  // Keep the existing EA archive independent: TransferPlay errors cannot
  // discard EA results or prevent them from being recorded.
  let relayRecorded = 0, relayFailed = false;
  try {
    const { data: job, error: claimError } = await client.rpc('claim_transferplay_relay_sync');
    if (claimError) throw claimError;
    if (job) {
      const lease = job as RelayJob;
      const batch = await collectTransferPlay(lease);
      const { data: matches, error: recordError } = await client.rpc('record_transferplay_relay_sync', {
        p_club_id: lease.club_id, p_lease_id: lease.lease_id, p_events: batch.events, p_status: batch.status, p_checks: batch.checks, p_more: batch.more,
      });
      if (recordError) throw recordError;
      relayRecorded = Number(matches ?? 0);
      relayFailed = batch.status !== 'ok';
    }
  } catch { relayFailed = true; }
  return Response.json({ jobs: data?.length ?? 0, recorded, failed, relayRecorded, relayFailed });
});
