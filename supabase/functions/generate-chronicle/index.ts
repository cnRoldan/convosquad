import { createClient } from '@supabase/supabase-js';
import { appendChronicleProgress, ChronicleValidationError, requestChronicleDraft } from '../_shared/chronicle-legacy-ai.ts';
import { ChronicleProviderError, workersAiChronicle } from '../_shared/chronicle-legacy-workers-ai.ts';
import { appendChronicleProgress as appendPilotProgress, ChronicleValidationError as PilotValidationError, reconcileChronicleSamples, requestChronicleDraft as requestPilotDraft } from '../_shared/chronicle-ai.ts';
import { ChronicleProviderError as PilotProviderError, workersAiChronicle as pilotWorkersAi } from '../_shared/chronicle-workers-ai.ts';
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
  let modeRecovered = false;
  // The trusted claimant supplies the club ID; no client or model input controls rollout.
  const modeRecovery = job.data.clubId === '48cd1cb9-52e7-4486-aa75-15479d2c407f';
  try {
    // The RPC has a hard-coded Wabi Sabi club gate and validates the claimed
    // job token, revision, match and sporting score. All other clubs receive
    // an empty array and continue the unchanged legacy generation code.
    let reviewedVideo: unknown = [];
    try {
      const reviewed = await database.rpc('read_chronicle_reviewed_video',{p_token:job.data.token}).abortSignal(AbortSignal.timeout(6000));
      if(!reviewed.error&&Array.isArray(reviewed.data)) reviewedVideo=reviewed.data;
      else console.warn('chronicle_reviewed_video_unavailable');
    } catch { console.warn('chronicle_reviewed_video_unavailable'); }
    if(Array.isArray(reviewedVideo)&&reviewedVideo.length>0){
      const team = await database.rpc('read_chronicle_team_progress',{p_token:job.data.token}).abortSignal(AbortSignal.timeout(6000));
      if(team.error) throw new Error('Pilot team progress unavailable');
      const session = reconcileChronicleSamples(job.data.session,reviewedVideo);
      const result = await requestPilotDraft(session,Date.now(),pilotWorkersAi({mode,accountId,token}),{
        useVerifiedScoringFallback:true,useVerifiedUnsupportedShotsFallback:true,useVerifiedVideoFallback:true,useVerifiedModeRecovery:modeRecovery,
        teamProgress:team.data,reviewedVideo,
      });
      if(result.state==='draft'){
        state='draft';draft=appendPilotProgress(result.draft,session,team.data,'',reviewedChronicleParagraphs(reviewedVideo,result.usedReviewedFacts));
        attributionRecovered=result.attributionRecovered===true;
        scoringRecovered=result.scoringRecovered===true;
        usedVerifiedFallback=result.usedVerifiedFallback===true;
        unsupportedShotsRecovered=result.unsupportedShotsRecovered===true;
        modeRecovered=result.modeRecovered===true;
        console.info('chronicle_wabi_reviewed_pilot_generated');
      }
    } else {
    const result = await requestChronicleDraft(job.data.session, Date.now(), write, {useVerifiedScoringFallback:true,useVerifiedUnsupportedShotsFallback:true,useVerifiedModeRecovery:modeRecovery});
    if (result.state === 'draft') {
      let team: unknown = null;
      try {
        const progress = await database.rpc('read_chronicle_team_progress', {p_token:job.data.token})
          .abortSignal(AbortSignal.timeout(6_000));
        if (progress.error) console.warn('chronicle_team_progress_unavailable');
        else team = progress.data;
      } catch {
        console.warn('chronicle_team_progress_unavailable');
      }
      state = 'draft'; draft = appendChronicleProgress(result.draft,job.data.session,team);
      attributionRecovered = result.attributionRecovered === true;
      scoringRecovered = result.scoringRecovered === true;
      usedVerifiedFallback = result.usedVerifiedFallback === true;
      unsupportedShotsRecovered = result.unsupportedShotsRecovered === true;
      modeRecovered = result.modeRecovered === true;
    }
    }
  } catch (e) {
    if ((e instanceof ChronicleProviderError || e instanceof PilotProviderError) && e.kind === 'quota') state = 'quota';
    // Never log prompts, reports, player names, or job identifiers.
    const reason = (e instanceof ChronicleValidationError || e instanceof PilotValidationError) ? `validation_${e.kind}`
      : (e instanceof ChronicleProviderError || e instanceof PilotProviderError) ? `provider_${e.kind}` : 'unexpected';
    if ((e instanceof ChronicleValidationError || e instanceof PilotValidationError) && e.kind === 'prose' && e.prose) {
      console.warn('chronicle_generation_failed', reason, e.prose.area, e.prose.rule);
    } else {
      console.warn('chronicle_generation_failed', reason);
    }
  }
  const done = await database.rpc('finish_chronicle_ai', {p_token:job.data.token,p_state:state,p_draft:draft});
  if (done.error) return Response.json({state:'save_failed'},{status:503});
  if (done.data && attributionRecovered) console.info('chronicle_attribution_recovered');
  if (done.data && scoringRecovered) console.info('chronicle_scoring_observation_omitted');
  if (done.data && modeRecovered) console.info(usedVerifiedFallback ? 'chronicle_verified_mode_fallback_saved' : 'chronicle_mode_rewritten');
  if (done.data && unsupportedShotsRecovered) console.info('chronicle_verified_shots_fallback_saved');
  else if (done.data && usedVerifiedFallback) console.info('chronicle_verified_scoring_fallback_saved');
  return Response.json({state:done.data ? state : 'superseded'});
});
