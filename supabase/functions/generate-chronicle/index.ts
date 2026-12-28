import { createClient } from '@supabase/supabase-js';
import { appendChronicleProgress, ChronicleValidationError, reconcileChronicleSamples, requestChronicleDraft } from '../_shared/chronicle-ai.ts';
import { ChronicleProviderError, workersAiChronicle } from '../_shared/chronicle-workers-ai.ts';
import { chronicleOpponentEvidence, chronicleOpponentText, collectChronicleOpponents } from '../_shared/chronicle-opponents.ts';
import { reviewedChronicleParagraphs } from '../_shared/chronicle-reviewed-video.ts';
import { authorizedWorker } from '../_shared/push-event.ts';

Deno.serve(async request => {
  if (!authorizedWorker(request.headers.get('authorization'), Deno.env.get('CHRONICLE_WORKER_SECRET'))) {
    return new Response('Unauthorized', {status:401});
  }
  if (request.method !== 'POST') return new Response('Method not allowed', {status:405});
  const mode = Deno.env.get('CHRONICLE_AI_MODE');
  const accountId = Deno.env.get('CHRONICLE_CF_ACCOUNT_ID');
  const token = Deno.env.get('CHRONICLE_CF_TOKEN');
  const url = Deno.env.get('SUPABASE_URL');
  const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (mode !== 'workers-free' || !accountId || !/^[a-f0-9]{32}$/i.test(accountId) || !token || !url || !key) {
    return Response.json({state:'paused'}, {status:503});
  }
  const database = createClient(url, key, {auth:{persistSession:false,autoRefreshToken:false}});
  const job = await database.rpc('claim_chronicle_ai');
  if (job.error) return Response.json({state:'claim_failed'},{status:503});
  if (!job.data) return Response.json({state:'idle'});
  const write = workersAiChronicle({mode,accountId,token});
  let state: 'draft'|'quota'|'failed' = 'failed';
  let draft: unknown = null;
  let attributionRecovered = false;
  let scoringRecovered = false;
  let usedVerifiedFallback = false;
  let unsupportedShotsRecovered = false;
  try {
    const [team, opponents, reviewedVideo] = await Promise.all([
      (async () => {
        try {
          const progress = await database.rpc('read_chronicle_team_progress', {p_token:job.data.token})
            .abortSignal(AbortSignal.timeout(6_000));
          if (!progress.error) return progress.data;
        } catch { /* Optional, keep the draft. */ }
        console.warn('chronicle_team_progress_unavailable');
        return null;
      })(),
      (async () => {
        try {
          const rows = await database.rpc('read_chronicle_opponents', {p_token:job.data.token})
            .abortSignal(AbortSignal.timeout(4_000));
          if (!rows.error) return await collectChronicleOpponents(rows.data);
        } catch { /* Optional, keep the draft. */ }
        console.warn('chronicle_opponents_unavailable');
        return [];
      })(),
      (async () => {
        if (Deno.env.get('CHRONICLE_VIDEO_MODE') !== 'reviewed-pilot') return [];
        try {
          const rows = await database.rpc('read_chronicle_reviewed_video', {p_token:job.data.token})
            .abortSignal(AbortSignal.timeout(6_000));
          if (!rows.error) return rows.data;
        } catch { /* Missing video does not invalidate EA evidence. */ }
        console.warn('chronicle_reviewed_video_unavailable');
        return [];
      })(),
    ]);
    const session = reconcileChronicleSamples(job.data.session,reviewedVideo);
    const result = await requestChronicleDraft(session, Date.now(), write, {
      useVerifiedScoringFallback:true, useVerifiedUnsupportedShotsFallback:true,useVerifiedVideoFallback:true, teamProgress:team,reviewedVideo, opponentContext:chronicleOpponentEvidence(opponents),
    });
    if (result.state === 'draft') {
      state = 'draft'; draft = appendChronicleProgress(result.draft,session,team,chronicleOpponentText(opponents),reviewedChronicleParagraphs(reviewedVideo,result.usedReviewedFacts));
      attributionRecovered = result.attributionRecovered === true;
      scoringRecovered = result.scoringRecovered === true;
      usedVerifiedFallback = result.usedVerifiedFallback === true;
      unsupportedShotsRecovered = result.unsupportedShotsRecovered === true;
    }
  } catch (e) {
    if (e instanceof ChronicleProviderError && e.kind === 'quota') state = 'quota';
    // Never log prompts, reports, player names, or job identifiers.
    const reason = e instanceof ChronicleValidationError ? `validation_${e.kind}`
      : e instanceof ChronicleProviderError ? `provider_${e.kind}` : 'unexpected';
    if (e instanceof ChronicleValidationError && e.kind === 'prose' && e.prose) {
      console.warn('chronicle_generation_failed', reason, e.prose.area, e.prose.rule);
    } else {
      console.warn('chronicle_generation_failed', reason);
    }
  }
  const done = await database.rpc('finish_chronicle_ai', {p_token:job.data.token,p_state:state,p_draft:draft});
  if (done.error) return Response.json({state:'save_failed'},{status:503});
  if (done.data && attributionRecovered) console.info('chronicle_attribution_recovered');
  if (done.data && scoringRecovered) console.info('chronicle_scoring_observation_omitted');
  if (done.data && unsupportedShotsRecovered) console.info('chronicle_verified_shots_fallback_saved');
  else if (done.data && usedVerifiedFallback) console.info('chronicle_verified_scoring_fallback_saved');
  return Response.json({state:done.data ? state : 'superseded'});
});
