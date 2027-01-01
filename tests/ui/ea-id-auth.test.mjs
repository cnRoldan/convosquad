import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import path from 'node:path';
import process from 'node:process';
import { after, before, test } from 'node:test';
import { chromium } from 'playwright';
import { swipeTouch } from './touch-gestures.mjs';

let browser, server, origin;
const ratingRadio=(page,player,score)=>page.getByRole('radio',{
  name:score===''?`Sin valorar: ${player}`:`Nota ${score} para ${player}`,exact:true,
});
const selectRating=(page,player,score)=>score==='not_selected'
  ? page.getByRole('button',{name:`No alineado: ${player}`,exact:true}).click()
  : ratingRadio(page,player,score).click();
const assertRating=async(page,player,score)=>{
  assert.equal(await ratingRadio(page,player,score).getAttribute('aria-checked'),'true');
};
before(async () => {
  const root = path.resolve('dist-ui');
  server = createServer((req, res) => {
    let file = path.resolve(root, '.' + new URL(req.url, 'http://localhost').pathname);
    if (!file.startsWith(root + path.sep)) file = path.join(root, 'index.html');
    if (!existsSync(file) || statSync(file).isDirectory()) file = existsSync(file + '.html') ? file + '.html' : path.join(root, 'index.html');
    res.setHeader('Content-Type', file.endsWith('.js') ? 'text/javascript' : file.endsWith('.html') ? 'text/html' : 'application/octet-stream');
    res.end(readFileSync(file));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  origin = `http://127.0.0.1:${server.address().port}`;
  const executablePath = process.env.CHROMIUM_EXECUTABLE_PATH || (existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined);
  browser = await chromium.launch({ headless: true, ...(executablePath ? { executablePath } : {}), args: ['--no-sandbox'] });
});
after(async () => { await browser?.close(); await new Promise(resolve => server?.close(resolve)); });

async function fixture({ missingOwnPlayer = false, failMyPlayer = false, failRoster = false, logoutFailure = false, deletionBlocked = false, deletionRace = false, confirmed = true, available = true, clubRole = null, creator = false, wrongPassword = false, failCrestUploadOnce = false, rosterTrials = false, failTrialContacts = false, failTrialPromotion = false, performance = false, ratingFuture = false, ratingAgeHours = 1, multipleRatingCalls = false, ratingConflict = false, ratingsVisibility = 'captains', seedRatings = false, pendingJoinRequests = false, ratingAvailability = ['available', 'available'], ratingStarters = [0,1], ratingPublished = true, browserLanguage = 'es-ES', profileLanguage = null, renameAccount = false, renameError = null, inactiveLinkedPlayer = false, staleUnlinkOnce = false, hasTouch = false, avatarDetailBackendMissing = false } = {}) {
  const context = await browser.newContext({ locale: browserLanguage, viewport: { width: 390, height: 844 }, hasTouch });
  const userId = '00000000-0000-4000-8000-000000000901';
  const candidateId = '00000000-0000-4000-8000-000000000902';
  const club = { id: '00000000-0000-4000-8000-000000000903', name: 'Club de prueba', timezone: 'UTC', ratings_visibility: ratingsVisibility, created_by: creator ? userId : '00000000-0000-4000-8000-000000000904', reminder_minutes: null };
  const accounts = [
    { id: 'own', club_id: club.id, user_id: userId, role: clubRole, is_active: true, profiles: { username: 'EA-Player_9' } },
    { id: 'candidate', club_id: club.id, user_id: candidateId, role: 'player', is_active: true, profiles: { username: 'Candidate' } },
    { id: 'unlinked', club_id: club.id, user_id: '00000000-0000-4000-8000-000000000905', role: 'player', is_active: true, profiles: { username: 'SinFicha' } },
  ];
  const players = [userId, candidateId].map((user_id, i) => ({ id: `player-${i}`, club_id: club.id, user_id, ea_id: i ? 'Candidate' : 'EA-Player_9', category: 'backups', sort_order: i, jersey_number: i + 1, is_active: true }));
  for (const [i, player] of players.entries()) player.account_link_version = `00000000-0000-4000-8000-0000000009${10+i}`;
  if (inactiveLinkedPlayer) players[1].is_active = false;
  if (missingOwnPlayer) { players[0].user_id = null; players[0].ea_id = 'Otra ficha'; }
  if (clubRole) await context.addInitScript(({ userId }) => {
    if (sessionStorage.getItem('fixture-session-initialized')) return;
    sessionStorage.setItem('fixture-session-initialized','1');
    const user = { id: userId, aud: 'authenticated', role: 'authenticated', email: 'ea.player@accounts.convosquad.invalid', user_metadata: {}, app_metadata: {}, created_at: new Date().toISOString() };
    const expires_at = Math.floor(Date.now() / 1000) + 3600;
    const token = `${btoa('{}')}.${btoa(JSON.stringify({ sub: userId, exp: expires_at }))}.fixture`;
    localStorage.setItem('sb-auth-auth-token', JSON.stringify({ user, access_token: token, refresh_token: 'fixture', expires_at, expires_in: 3600, token_type: 'bearer' }));
  }, { userId });
  const trials = rosterTrials ? [
    {id: 'trial-one', club_id: club.id, ea_id: 'Prueba primera', status: 'active', sort_order: 0, created_at: '2026-10-16T12:00:00Z', notes: null, player_id: null},
    {id: 'trial-two', club_id: club.id, ea_id: 'Prueba segunda', status: 'active', sort_order: 1, created_at: '2026-10-16T12:00:00Z', notes: null, player_id: null},
    {id: 'trial-retired', club_id: club.id, ea_id: 'Prueba retirada', status: 'withdrawn', sort_order: 2, created_at: '2026-10-16T12:00:00Z', notes: null, player_id: null},
  ] : [];
  const channels = [];
  const joinRequests = pendingJoinRequests ? [{id:'00000000-0000-4000-8000-000000000921',club_id:club.id,user_id:candidateId,club_name_snapshot:club.name,status:'pending',profiles:{username:'Solicitante'},created_at:new Date().toISOString()}] : [];
  await context.routeWebSocket('**/realtime/v1/websocket*',socket=>{
    socket.onMessage(message=>{
      const raw=JSON.parse(String(message));
      const frame=Array.isArray(raw)?{join_ref:raw[0],ref:raw[1],topic:raw[2],event:raw[3],payload:raw[4]}:raw;
      function send(event,payload){const reply={join_ref:frame.join_ref,ref:frame.ref,topic:frame.topic,event,payload};socket.send(JSON.stringify(Array.isArray(raw)?[reply.join_ref,reply.ref,reply.topic,reply.event,reply.payload]:reply));}
      if(frame.event==='phx_join'){
        const bindings=frame.payload.config.postgres_changes.map((binding,index)=>({...binding,id:index+1}));channels.push({send,bindings});
        send('phx_reply',{status:'ok',response:{postgres_changes:bindings}});
      }else if(['heartbeat','phx_leave'].includes(frame.event))send('phx_reply',{status:'ok',response:{}});
    });
  });
  function emitRequest(event,record){
    for(const channel of channels){
      const binding=channel.bindings.find(binding=>binding.table==='join_requests'&&binding.event===event);
      if(binding)channel.send('postgres_changes',{ids:[binding.id],data:{schema:'public',table:'join_requests',type:event,columns:[],record,old_record:{},commit_timestamp:new Date().toISOString()}});
    }
  }
  const trialContacts = rosterTrials ? [{trial_id: 'trial-one', phone: '+34600000000'}] : [];
  const trialNotes = rosterTrials ? [{trial_id: 'trial-one', notes: 'Valoración privada del capitán'}] : [];
  let createdCall = null;
  const matchAt = new Date(Date.now() - 86400000).toISOString();
  const ratingCall = {id: '00000000-0000-4000-8000-000000000906', club_id: club.id, starts_at: matchAt, local_date: matchAt.slice(0,10),
    timezone: 'UTC', status: 'closed', ends_at: new Date(Date.now() + (ratingFuture ? 3600000 : -ratingAgeHours*3600000)).toISOString(), evaluation_at: new Date(Date.now() + (ratingFuture ? 3600000 : -ratingAgeHours*3600000)).toISOString(), closes_at: null};
  const ratingPlayers = players.map((player,index) => ({id: `rated-${index}`, club_id: club.id, call_up_id: ratingCall.id, source_player_id: player.id,
    user_id: player.user_id, ea_id_snapshot: player.ea_id, category_snapshot: player.category, sort_order_snapshot: index,
    availability: ratingAvailability[index], responded_at: matchAt, auto_response: false}));
  const ratings = seedRatings ? ratingPlayers.map((entry,index)=>({call_up_player_id:entry.id,call_up_id:ratingCall.id,club_id:club.id,player_id:entry.source_player_id,player_name:entry.ea_id_snapshot,score:index?4:8,not_selected:false,updated_at:matchAt})) : [];
  let accountName = 'EA-Player_9';
  const avatars = new Map();
  const avatarDetails = new Map();
  let preferredLanguage = profileLanguage;
  let recurringRule = null;
  let voteNotifications = true;
  const transparentPng = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAC0lEQVQImWNgQAcAABIAAW/6Y7cAAAAASUVORK5CYII=', 'base64');
  const page = await context.newPage(); const requests = []; const errors = [];
  page.setDefaultTimeout(10000);
  page.on('pageerror', error => errors.push(error.message));
  await context.route('**/*', async route => {
    const req = route.request(); const url = new URL(req.url());
    if (url.origin === origin) return route.continue();
    if (url.hostname !== 'auth.example.test') throw new Error('External request blocked');
    if (url.pathname.includes('/storage/v1/object/')) {
      if (req.method() === 'GET') return route.fulfill({contentType: 'image/png', body: transparentPng});
      if (url.pathname.includes('/object/sign/')) { requests.push({endpoint:'crest-sign',body:null}); return route.fulfill({json: {signedURL: `/object/sign/club-crests/${club.id}/crest.png?token=fixture`}}); }
      const bytes = req.postDataBuffer();
      requests.push({endpoint: 'crest-upload', body: {contentType: req.headers()['content-type'], pngSignature: bytes?.subarray(0,8).toString('hex'), bytes: bytes?.toString('base64')}});
      if (failCrestUploadOnce) { failCrestUploadOnce = false; return route.fulfill({status: 500, json: {message: 'Fixture upload failure'}}); }
      return route.fulfill({json: {Key: `club-crests/${club.id}/crest.png`}});
    }
    const endpoint = url.pathname.split('/').at(-1); const body = req.postData() ? req.postDataJSON() : null;
    requests.push({ endpoint, body, ...(endpoint === 'logout' ? { scope: url.searchParams.get('scope') } : {}) });
    if (endpoint === 'profile_avatars') {
      const filter = url.searchParams.get('user_id');
      requests.push({ endpoint: 'avatar-operation', method: req.method(), filter, select:url.searchParams.get('select'), body });
      if(avatarDetailBackendMissing && (url.searchParams.get('select')?.includes('detail_jpeg_base64') || body?.detail_jpeg_base64 !== undefined)) return route.fulfill({status:400,json:{code:'PGRST204',message:'Missing detail column'}});
      if (req.method() === 'GET') return route.fulfill({ json: [...avatars].flatMap(([id, jpeg_base64]) =>
        filter.includes(id) ? [{user_id:id,jpeg_base64,...(url.searchParams.get('select')?.includes('detail_jpeg_base64') ? {detail_jpeg_base64:avatarDetails.get(id)??null} : {})}] : []) });
      if (req.method() === 'POST') { assert.equal(body.user_id,userId); avatars.set(userId,body.jpeg_base64); avatarDetails.set(userId,body.detail_jpeg_base64??null); }
      else { assert.equal(req.method(),'DELETE'); assert.equal(filter,`eq.${userId}`); avatars.delete(userId); avatarDetails.delete(userId); }
      return route.fulfill({status: req.method() === 'POST' ? 201 : 204});
    }
    if (endpoint === 'read_club_ea_link') return route.fulfill({json:null});
    if (endpoint === 'read_club_dashboard_records') return route.fulfill({json:{since:null,leaders:{},goalkeepers:[],callRank:[]}});
    if (endpoint === 'read_club_vpg_awards') return route.fulfill({json:[]});
    if (endpoint === 'read_club_tournament_record') return route.fulfill({json:{titles:0,tournamentCount:0,tournaments:[]}});
    if (endpoint === 'read_player_linked_account') {
      assert.equal(clubRole,'admin');
      assert.equal(body.p_club_id,club.id);
      const card=players.find(p=>p.id===body.p_player_id && p.account_link_version===body.p_expected_link_version);
      return route.fulfill({json:card?.user_id===candidateId?'CuentaDePrueba':null});
    }
    if (endpoint === 'read_club_activation') return route.fulfill({json:{activated:true,canCreateCallUps:true,trialEndsAt:null}});
    if (endpoint === 'join_requests') {
      const rows=url.searchParams.has('user_id')?joinRequests.filter(row=>row.user_id===userId):clubRole==='admin'?joinRequests.filter(row=>row.status==='pending'&&row.club_id===club.id):[];
      return route.fulfill({json:rows});
    }
    if (endpoint === 'review_join_request') {
      assert.equal(clubRole,'admin');const row=joinRequests.find(row=>row.id===body.p_request_id);assert.equal(row.status,'pending');row.status=body.p_approve?'approved':'rejected';return route.fulfill({json:row});
    }
    if (endpoint === 'club_decision_locks') return route.fulfill({json: []});
    if (endpoint === 'create_invitation_for_hours') return route.fulfill({json:{id:'fixture-invitation',token:'a'.repeat(64),expires_at:new Date(Date.now()+86400000).toISOString()}});
    if (endpoint === 'club_invitations') return route.fulfill({json:[]});
    if (endpoint === 'redeem_club_invitation') return route.fulfill({status:400,json:{code:'22023',message:'Expired fixture invitation'}});
    if (endpoint === 'create_club') { club.name = body.p_name; club.timezone = body.p_timezone; return route.fulfill({json: club}); }
    if (endpoint === 'set_club_crest') { club.crest_path = body.p_has_crest ? `${club.id}/crest.png` : null; return route.fulfill({json: club}); }
    if (endpoint === 'notification_preferences') return route.fulfill({ json: [{ vote_notifications: voteNotifications }] });
    if (endpoint === 'set_notification_preferences') { voteNotifications = body.p_vote_notifications; return route.fulfill({ json: { user_id: userId, vote_notifications: voteNotifications } }); }
    if (endpoint === 'recurring_call_ups') return route.fulfill({json:recurringRule});
    if (endpoint === 'stop_recurring_call_up') { assert.equal(clubRole,'admin'); recurringRule.enabled=false; return route.fulfill({json:null}); }
    if (endpoint === 'create_recurring_call_up') {
      assert.equal(clubRole,'admin');
      recurringRule={id:'weekly-rule',club_id:club.id,enabled:true,timezone:club.timezone,weekdays:body.p_weekdays,start_time:body.p_start_time,next_date:'2038-01-13',last_error:null};
      createdCall={id:'new-call',club_id:club.id,starts_at:`${body.p_first_date}T${body.p_start_time}:00Z`,local_date:body.p_first_date,timezone:club.timezone,status:'open',ends_at:`${body.p_first_date}T23:59:00Z`,evaluation_at:null,last_notice_at:null,closes_at:null};
      return route.fulfill({json:createdCall});
    }
    if (endpoint === 'create_call_up_with_end') {
      createdCall = {id: 'new-call', club_id: club.id, starts_at: body.p_starts_at, local_date: body.p_starts_at.slice(0,10), timezone: club.timezone,
        status: body.p_status, last_notice_at: body.p_last_notice_at ?? null, closes_at: body.p_closes_at ?? null, ends_at: body.p_ends_at, evaluation_at: body.p_ratings_enabled ? body.p_ends_at : null};
      return route.fulfill({json: createdCall});
    }
    if (endpoint === 'set_rating_visibility') { assert.equal(clubRole,'admin'); club.ratings_visibility=body.p_visibility; return route.fulfill({json:null}); }
    if (endpoint === 'read_rating_lineup') { assert.equal(clubRole,'admin'); return route.fulfill({json:{published:ratingPublished,entryIds:ratingPublished?ratingStarters.map(index=>ratingPlayers[index].id):[]}}); }
    if (endpoint === 'list_player_incidents') { assert.equal(clubRole,'admin'); return route.fulfill({json:[]}); }
    if (endpoint === 'list_player_link_requests') { assert.equal(clubRole,'admin'); return route.fulfill({json:[]}); }
    if (endpoint === 'read_my_player_ratings' || endpoint === 'read_call_up_rating_averages') {
      assert.equal(clubRole,'admin'); assert.equal(body.p_call_up_id,ratingCall.id);
      if (endpoint === 'read_my_player_ratings') return route.fulfill({json:ratings});
      return route.fulfill({json:ratings.map(rating=>({
        call_up_player_id:rating.call_up_player_id,
        average_score:rating.not_selected?null:rating.score,
        rating_count:rating.not_selected?0:1,
      }))});
    }
    if (['list_rating_call_ups','get_player_performance','get_player_rating_history','save_my_player_ratings','player_ratings'].includes(endpoint)) {
      const visibleRatings = clubRole === 'admin' || club.ratings_visibility === 'members' ? ratings : club.ratings_visibility === 'self' ? ratings.filter(rating=>rating.player_id==='player-0') : [];
      if (['list_rating_call_ups','save_my_player_ratings'].includes(endpoint)) assert.equal(clubRole,'admin');
      else assert.ok(clubRole === 'admin' || club.ratings_visibility !== 'captains');
      if (endpoint === 'list_rating_call_ups') return route.fulfill({json: performance && ratingPublished ? [...(multipleRatingCalls?[{...ratingCall,id:'older-call',ends_at:new Date(Date.parse(ratingCall.ends_at)-3600000).toISOString()}]:[]),ratingCall] : []});
      if (endpoint === 'player_ratings') return route.fulfill({json: visibleRatings});
      if (endpoint === 'save_my_player_ratings') {
        assert.equal(body.p_call_up_id,ratingCall.id);
        if (ratingConflict) return route.fulfill({status:409,json:{code:'40001',message:'Changed'}});
        for (const value of body.p_ratings) {
          const entry=ratingPlayers.find(player=>player.id===value.entry_id);
          const existing=ratings.findIndex(rating=>rating.call_up_player_id===entry.id);
          if (existing>=0) ratings.splice(existing,1);
          if (!value.clear) ratings.push({call_up_player_id:entry.id,call_up_id:ratingCall.id,club_id:club.id,player_id:entry.source_player_id,
            player_name:entry.ea_id_snapshot,score:value.not_selected?null:value.score,not_selected:Boolean(value.not_selected),updated_at:new Date().toISOString()});
        }
        return route.fulfill({json:body.p_ratings.length});
      }
      if (endpoint === 'get_player_performance') return route.fulfill({json: visibleRatings.map(rating=>({player_id:rating.player_id,player_name:rating.player_name,
        average_score:rating.score,rated_matches:rating.not_selected?0:1,not_selected_matches:rating.not_selected?1:0,last_match_at:ratingCall.starts_at}))});
      if (endpoint === 'get_player_rating_history') return route.fulfill({json:visibleRatings.filter(rating=>rating.player_id===body.p_player_id).map(rating=>({
        call_up_id:ratingCall.id,starts_at:ratingCall.starts_at,timezone:ratingCall.timezone,score:rating.score,not_selected:rating.not_selected,updated_at:rating.updated_at}))});
    }
    if (clubRole) {
      if (endpoint === 'club_trials') return route.fulfill({json: trials.filter(trial => url.searchParams.get('status') !== 'eq.active' || trial.status === 'active').sort((a,b) => a.sort_order - b.sort_order)});
      if (endpoint === 'club_trial_notes') {
        assert.equal(clubRole, 'admin');
        return route.fulfill({json: trialNotes});
      }
      if (endpoint === 'club_trial_contacts') {
        assert.equal(clubRole, 'admin');
        if (failTrialContacts) return route.fulfill({status: 400, json: {message: 'Contacts unavailable'}});
        return route.fulfill({json: trialContacts});
      }
      if (endpoint === 'save_scheduled_club_trial') {
        assert.equal(clubRole, 'admin');
        let trial = trials.find(row => row.id === body.p_trial_id);
        if (!trial) { trial = {id: 'trial-new', club_id: club.id, status: 'active', sort_order: trials.length, created_at: '2026-10-16T12:00:00Z'}; trials.push(trial); }
        Object.assign(trial, {ea_id: body.p_name, notes: null, scheduled_on: body.p_scheduled_on ?? null});
        const previousNote = trialNotes.findIndex(row => row.trial_id === trial.id);
        if (previousNote >= 0) trialNotes.splice(previousNote, 1);
        if (body.p_notes) trialNotes.push({trial_id: trial.id, notes: body.p_notes});
        const previous = trialContacts.findIndex(row => row.trial_id === trial.id);
        if (previous >= 0) trialContacts.splice(previous, 1);
        if (body.p_phone) trialContacts.push({trial_id: trial.id, phone: body.p_phone});
        return route.fulfill({json: trial});
      }
      if (endpoint === 'promote_trial') {
        assert.equal(clubRole, 'admin');
        if (failTrialPromotion) { failTrialPromotion = false; return route.fulfill({status:409,json:{code:'23505',message:'Duplicate player'}}); }
        const trial = trials.find(row => row.id === body.p_trial_id);
        assert.equal(trial.status, 'active');
        const player = {id:'promoted-player',club_id:club.id,ea_id:trial.ea_id,jersey_number:null,category:body.p_category,user_id:null,is_active:true,sort_order:2};
        players.push(player); Object.assign(trial,{status:'incorporated',player_id:player.id});
        return route.fulfill({json:player});
      }
      if (endpoint === 'withdraw_trial') {
        assert.equal(clubRole, 'admin');
        const trial = trials.find(row => row.id === body.p_trial_id); trial.status = 'withdrawn';
        return route.fulfill({json: trial});
      }
      if (endpoint === 'reorder_trials') {
        body.p_ids.forEach((id, index) => { trials.find(row => row.id === id).sort_order = index; });
        return route.fulfill({json: null});
      }
      if (endpoint === 'clubs') {
        if (req.method() === 'PATCH') Object.assign(club, body);
        return route.fulfill({ json: req.headers().accept?.includes('object') ? club : [club] });
      }
      if (endpoint === 'club_members') return route.fulfill({ json: accounts });
      if (endpoint === 'list_roster_helpers') return route.fulfill({json:[]});
      if (endpoint === 'list_roster_notification_status') return route.fulfill({json:players.map(p=>({player_id:p.id,status:'enabled',checked_at:new Date().toISOString(),vote_notifications:true}))});
      if (endpoint === 'players') {
        if (failRoster) return route.fulfill({status:503,json:{message:'Roster unavailable'}});
        const matchId = url.searchParams.get('id')?.slice(3);
        const active = url.searchParams.get('is_active');
        const matches = players.filter(player => (!matchId || player.id === matchId) && (!active || player.is_active === (active === 'eq.true')));
        return route.fulfill({json:req.headers().accept?.includes('object') ? matches[0] ?? null : matches});
      }
      if (endpoint === 'unlink_player_account') {
        assert.equal(clubRole, 'admin');
        assert.equal(body.p_club_id, club.id);
        const card = players.find(player => player.id === body.p_player_id);
        assert.equal(body.p_expected_user_id, card.user_id);
        assert.equal(body.p_expected_link_version, card.account_link_version);
        if (staleUnlinkOnce) {
          staleUnlinkOnce = false;
          card.account_link_version = '00000000-0000-4000-8000-000000000912';
          return route.fulfill({status:400,json:{code:'P0059',message:'Fixture stale link'}});
        }
        card.user_id = null;
        card.account_link_version = '00000000-0000-4000-8000-000000000913';
        return route.fulfill({json:card});
      }
      if (endpoint === 'create_my_player') {
        assert.equal(clubRole,'admin');
        if (failMyPlayer) { failMyPlayer=false; return route.fulfill({status:503,json:{message:'Temporary failure'}}); }
        let own=players.find(player=>player.user_id===userId);
        if (!own) {
          own={id:'my-player',club_id:club.id,user_id:userId,ea_id:'EA-Player_9',category:body.p_category,jersey_number:body.p_jersey_number??null,is_active:true,sort_order:2};
          players.push(own);
        }
        return route.fulfill({json:own});
      }
      if (endpoint === 'call_ups') {
        const current = createdCall ?? (performance ? ratingCall : null);
        return route.fulfill({json:req.headers().accept?.includes('object') ? current : current ? [current] : []});
      }
      if (endpoint === 'call_up_players') return route.fulfill({json:performance ? ratingPlayers : []});
      if (['call_up_trials','call_up_aids','call_up_guest_votes'].includes(endpoint)) return route.fulfill({json:[]});
      if (['call_up_trial_notes','call_up_contacts'].includes(endpoint)) { assert.equal(clubRole,'admin'); return route.fulfill({json:[]}); }
      if (endpoint === 'read_club_premium') return route.fulfill({ json: false });
      if (endpoint === 'set_club_member') {
        const account = accounts.find(row => row.user_id === body.p_user_id);
        account.role = body.p_role;
        return route.fulfill({ json: account });
      }
    }
    if (endpoint === 'change_my_ea_id') {
      assert.equal(renameAccount,true);assert.equal(body.p_current_ea_id,accountName);
      if(renameError)return route.fulfill({status:409,json:{code:renameError,message:'Private backend detail'}});
      accountName=body.p_new_ea_id;accounts[0].profiles.username=accountName;return route.fulfill({json:accountName});
    }
    if (endpoint === 'account_deletion_blockers') return route.fulfill({json: deletionBlocked ? [{club_id:club.id,club_name:club.name}] : []});
    if (endpoint === 'delete_my_account') return route.fulfill(deletionRace
      ? {status:400,json:{code:'P4002',message:'Private server details'}} : {status:204});
    if (endpoint === 'settings') return route.fulfill({ json: { mailer_autoconfirm: confirmed, disable_signup: false } });
    if (endpoint === 'is_ea_id_available') return route.fulfill({ json: available });
    if (endpoint === 'user') return route.fulfill({ json: { id: userId, aud: 'authenticated', role: 'authenticated', email: renameAccount ? `ea.${accountName.toLowerCase()}@accounts.convosquad.invalid` : 'ea.player@accounts.convosquad.invalid', user_metadata: renameAccount ? {username:accountName,login_type:'ea_id'} : {}, app_metadata: {}, created_at: new Date().toISOString() } });
    if (endpoint === 'logout') return route.fulfill(logoutFailure ? { status: 503, json: { msg: 'Private server detail' } } : { json: {} });
    if (endpoint === 'token' && wrongPassword) return route.fulfill({ status: 400, headers: { 'X-Supabase-Api-Version': '2024-01-01', 'Access-Control-Expose-Headers': 'X-Supabase-Api-Version' }, json: { code: 'invalid_credentials', msg: 'Invalid login credentials' } });
    if (endpoint === 'signup' || endpoint === 'token') {
      const user = { id: '00000000-0000-4000-8000-000000000901', aud: 'authenticated', role: 'authenticated', email: renameAccount ? `ea.${accountName.toLowerCase()}@accounts.convosquad.invalid` : body.email, user_metadata: renameAccount ? {username:accountName,login_type:'ea_id'} : body.data ?? {}, app_metadata: {}, created_at: new Date().toISOString() };
      const token = `${Buffer.from('{}').toString('base64url')}.${Buffer.from(JSON.stringify({ sub: user.id, exp: Math.floor(Date.now() / 1000) + 3600 })).toString('base64url')}.fixture`;
      return route.fulfill({ json: { user, access_token: token, refresh_token: 'fixture-refresh', expires_in: 3600, token_type: 'bearer' } });
    }
    if (endpoint === 'record_account_activity') return route.fulfill({json:null});
    if (endpoint === 'list_inactive_club_members' || endpoint === 'list_unlinked_club_members') return route.fulfill({json:[]});
    if (endpoint === 'set_preferred_language') { preferredLanguage = body.p_language; return route.fulfill({json: null}); }
    if (endpoint === 'profiles') return route.fulfill({ json: { id: '00000000-0000-4000-8000-000000000901', username: accountName, preferred_language: preferredLanguage } });
    if (['clubs', 'club_members', 'search_clubs', 'join_requests', 'club_directory'].includes(endpoint)) return route.fulfill({ json: [] });
    throw new Error(`Unexpected fixture endpoint: ${endpoint}`);
  });
  return { page, requests, players, club, ratingCall, joinRequests, emitRequest, seedAvatar: data=>avatars.set(userId,data), crestFixture: transparentPng, async close() { assert.deepEqual(errors, []); await context.close(); } };
}

test('registro móvil: dos campos, sesión inmediata y navegación a clubes sin confirmar correo', async () => {
  const f = await fixture();
  try {
    await f.page.goto(`${origin}/register`);
    assert.equal(await f.page.getByText('ID: EA-Player_9', { exact: true }).count(), 0);
    await f.page.getByLabel('ID de EA', { exact: true }).fill('EA-Player_9');
    await f.page.getByLabel('Contraseña', { exact: true }).fill('test-only-password');
    assert.equal(await f.page.getByLabel('Correo electrónico', { exact: true }).count(), 0);
    await f.page.getByRole('button', { name: 'Crear cuenta', exact: true }).click();
    await f.page.waitForURL('**/clubs*');
    await f.page.getByText('EA-Player_9', { exact: true }).waitFor();
    assert.equal(f.requests.find(r => r.endpoint === 'signup').body.email, 'ea.ea-player_9@accounts.convosquad.invalid');
    assert.equal(f.requests.some(r => r.endpoint === 'recover'), false);
  } finally { await f.close(); }
});
test('registro muestra duplicados y configuración pendiente sin crear usuarios', async () => {
  for (const [options, message] of [[{ available: false }, 'Este ID de EA ya está registrado.'], [{ confirmed: false }, 'El registro por ID de EA todavía no está habilitado.']]) {
    const f = await fixture(options);
    try {
      await f.page.goto(`${origin}/register`);
      await f.page.getByLabel('ID de EA', { exact: true }).fill('EA-Player_9');
      await f.page.getByLabel('Contraseña', { exact: true }).fill('test-only-password');
      await f.page.getByRole('button', { name: 'Crear cuenta', exact: true }).click();
      await f.page.getByText(message, { exact: false }).waitFor();
      assert.equal(f.requests.some(r => r.endpoint === 'signup'), false);
    } finally { await f.close(); }
  }
});
test('login solo por ID de EA y ayuda manual sin formularios de correo', async () => {
  const f = await fixture();
  try {
    await f.page.goto(`${origin}/login`);
    await f.page.getByLabel('ID de EA', { exact: true }).waitFor();
    assert.equal(await f.page.getByRole('button', { name: 'He olvidado mi contraseña', exact: true }).count(), 0);
    assert.equal(await f.page.getByLabel('Correo electrónico', { exact: true }).count(), 0);
    assert.equal(await f.page.getByRole('button', { name: 'Tengo una cuenta anterior con correo', exact: true }).count(), 0);
    await f.page.getByLabel('ID de EA', { exact: true }).fill('EA-Player_9');
    await f.page.getByLabel('Contraseña', { exact: true }).fill('test-only-password');
    await f.page.getByRole('button', { name: 'Iniciar sesión', exact: true }).click();
    await f.page.waitForURL('**/clubs*');
    assert.equal(f.requests.find(r => r.endpoint === 'token').body.email, 'ea.ea-player_9@accounts.convosquad.invalid');
    await f.page.goto(`${origin}/recover`);
    await f.page.getByText('La recuperación se gestiona de forma manual.', { exact: false }).waitFor();
    assert.equal(await f.page.getByLabel('Correo electrónico', { exact: true }).count(), 0);
  } finally { await f.close(); }
});

test('capitán designa un jugador registrado, sin avisos globales ni eliminación de club', async () => {
  const f = await fixture({ clubRole: 'admin' });
  try {
    await f.page.goto(`${origin}/club-settings`);
    assert.equal(await f.page.getByText('ID: EA-Player_9', { exact: true }).count(),0);
    await f.page.getByRole('button', { name: 'Designar capitán a Candidate', exact: true }).waitFor();
    assert.equal(await f.page.getByRole('button', { name: 'Designar capitán a SinFicha', exact: true }).count(), 0);
    assert.equal(await f.page.getByRole('button', { name: 'Eliminar club', exact: true }).count(), 0);
    assert.equal(await f.page.getByRole('button', { name: 'Guardar avisos', exact: true }).count(), 0);
    await f.page.getByRole('button', { name: 'Capitanes actuales', exact: true }).click();
    assert.equal(await f.page.getByRole('button', { name: 'Designar capitán a Candidate', exact: true }).count(), 0);
    await f.page.getByRole('button', { name: 'No capitanes', exact: true }).click();
    await f.page.getByRole('button', { name: 'Designar capitán a Candidate', exact: true }).click();
    assert.equal(f.requests.some(r => r.endpoint === 'set_club_member'), false);
    await f.page.getByRole('button', { name: 'Confirmar', exact: true }).click();
    await f.page.getByRole('button', { name: 'Capitanes actuales', exact: true }).click();
    await f.page.getByRole('button', { name: 'Quitar capitanía a Candidate', exact: true }).waitFor();
    assert.equal(f.requests.find(r => r.endpoint === 'set_club_member').body.p_role, 'admin');
  } finally { await f.close(); }
});
test('solo el creador ve eliminación y un jugador no accede a la administración', async () => {
  const owner = await fixture({ clubRole: 'admin', creator: true });
  try {
    await owner.page.goto(`${origin}/club-settings`);
    await owner.page.getByRole('button', { name: 'Designar capitán a Candidate', exact: true }).waitFor();
    assert.equal(await owner.page.getByRole('button', { name: 'Eliminar club', exact: true }).count(), 0);
    await owner.page.goto(`${origin}/club-info`);
    await owner.page.getByRole('button', { name: 'Eliminar club', exact: true }).click();
    await owner.page.getByRole('button', { name: 'Eliminar definitivamente', exact: true }).waitFor();
    assert.equal(owner.requests.some(r => r.endpoint === 'delete_club'), false);
  } finally { await owner.close(); }
  const player = await fixture({ clubRole: 'player' });
  try {
    await player.page.goto(`${origin}/club-info`);
    await player.page.waitForURL('**/home');
    assert.equal(await player.page.getByRole('button', { name: 'Guardar avisos', exact: true }).count(), 0);
  } finally { await player.close(); }
});

test('cambiar contraseña desde clubes: validación, guardado y sesión original conservada', async () => {
  const f = await fixture({ clubRole: 'player' });
  try {
    await f.page.goto(`${origin}/clubs`);
    await f.page.getByRole('button', { name: 'Cambiar mi contraseña', exact: true }).click();
    const current = f.page.getByLabel('Contraseña actual', { exact: true });
    const next = f.page.getByLabel('Nueva contraseña', { exact: true });
    const confirmation = f.page.getByLabel('Confirmar nueva contraseña', { exact: true });
    assert.equal(await current.getAttribute('type'), 'password');
    await current.fill('old-fixture-password'); await next.fill('new-fixture-password'); await confirmation.fill('does-not-match');
    await f.page.getByRole('button', { name: 'Guardar contraseña', exact: true }).click();
    await f.page.getByText('Las contraseñas nuevas no coinciden.', { exact: true }).waitFor();
    assert.equal(f.requests.some(r => r.endpoint === 'token'), false);
    await current.fill('old-fixture-password'); await next.fill('new-fixture-password'); await confirmation.fill('new-fixture-password');
    await f.page.getByRole('button', { name: 'Guardar contraseña', exact: true }).click();
    await f.page.getByText('Contraseña actualizada.', { exact: false }).waitFor();
    const update = f.requests.find(r => r.endpoint === 'user' && r.body?.password);
    assert.equal(update.body.password, 'new-fixture-password');
    assert.equal(update.body.current_password, 'old-fixture-password');
    const session = await f.page.evaluate(() => JSON.parse(localStorage.getItem('sb-auth-auth-token')));
    assert.equal(session.user.id, '00000000-0000-4000-8000-000000000901');
    assert.equal(session.refresh_token, 'fixture');
    assert.equal(JSON.stringify(session).includes('new-fixture-password'), false);
    await f.page.getByRole('button', { name: 'Volver a mis clubes', exact: true }).click();
    await f.page.waitForURL('**/clubs');
  } finally { await f.close(); }
});
test('contraseña anterior incorrecta: error español, campos vacíos y ninguna actualización', async () => {
  const f = await fixture({ clubRole: 'player', wrongPassword: true });
  try {
    await f.page.goto(`${origin}/change-password`);
    await f.page.getByLabel('Contraseña actual', { exact: true }).fill('incorrect');
    await f.page.getByLabel('Nueva contraseña', { exact: true }).fill('new-fixture-password');
    await f.page.getByLabel('Confirmar nueva contraseña', { exact: true }).fill('new-fixture-password');
    await f.page.getByRole('button', { name: 'Guardar contraseña', exact: true }).click();
    await f.page.getByText('La contraseña actual no es correcta.', { exact: true }).waitFor();
    assert.equal(await f.page.getByLabel('Contraseña actual', { exact: true }).inputValue(), '');
    assert.equal(f.requests.some(r => r.endpoint === 'user' && r.body?.password), false);
  } finally { await f.close(); }
});
test('cambiar contraseña exige iniciar sesión', async () => {
  const f = await fixture();
  try {
    await f.page.goto(`${origin}/change-password`);
    await f.page.waitForURL('**/login');
    assert.equal(f.requests.some(r => r.endpoint === 'token' || r.endpoint === 'user'), false);
  } finally { await f.close(); }
});

test('convocatoria mantiene inicio y cierre independientes, valida el último aviso y guarda cada hora', async () => {
  const f=await fixture({clubRole:'admin'});
  try {
    await f.page.goto(`${origin}/create-call-up`);
    const notice=f.page.getByLabel('Último aviso para votar (HH:mm)',{exact:true});
    assert.equal(await notice.inputValue(),'18:45');
    await f.page.getByLabel('Fecha (AAAA-MM-DD)',{exact:true}).fill('2035-06-01');
    const start=f.page.getByLabel('Hora de convocatoria (HH:mm)',{exact:true});
    const closing=f.page.getByLabel('Hora de cierre de votación (HH:mm)',{exact:true});
    await start.fill('18:00');
    assert.equal(await closing.inputValue(),'19:00');
    await f.page.getByRole('button',{name:'Revisar convocatoria',exact:true}).click();
    await f.page.getByText('El último aviso debe ser anterior a la hora de la convocatoria.',{exact:true}).waitFor();
    assert.equal(f.requests.some(r=>r.endpoint==='create_call_up_with_end'),false);
    await closing.fill('20:45');
    await start.fill('22:15');
    assert.equal(await closing.inputValue(),'20:45');
    await closing.fill('21:00');
    assert.equal(await start.inputValue(),'22:15');
    await f.page.getByRole('button',{name:'Revisar convocatoria',exact:true}).click();
    await f.page.getByRole('button',{name:'Crear convocatoria',exact:true}).click();
    await f.page.waitForURL('**/call-up*');
    const request=f.requests.find(r=>r.endpoint==='create_call_up_with_end');
    assert.equal(request.body.p_last_notice_at,'2035-06-01T18:45:00.000Z');
    assert.equal(request.body.p_status,'open');
    assert.equal(request.body.p_starts_at,'2035-06-01T22:15:00.000Z');
    assert.equal(request.body.p_closes_at,'2035-06-01T21:00:00.000Z');
  }finally{await f.close();}
});
test('preferencia personal de votos se guarda sin pedir datos de otras cuentas',async()=>{
  const f=await fixture({clubRole:'player'});
  try{
    await f.page.goto(`${origin}/notifications`);
    const toggle=f.page.getByRole('switch',{name:'Avisarme cuando otro jugador vote',exact:true});
    await toggle.waitFor();
    await f.page.waitForFunction(()=>!document.querySelector('[role="switch"]').disabled);
    await toggle.click();
    await f.page.getByText('Preferencia guardada para todos tus dispositivos y clubes.',{exact:true}).waitFor();
    assert.deepEqual(f.requests.find(r=>r.endpoint==='set_notification_preferences').body,{p_vote_notifications:false});
    await f.page.reload();
    await f.page.getByRole('switch',{name:'Avisarme cuando otro jugador vote',exact:true,checked:false}).waitFor();
  }finally{await f.close();}
});

test('escudo PNG se selecciona, se convierte sin perder alfa y aparece junto al club y en cabecera', async () => {
  const f = await fixture({clubRole: 'admin'});
  try {
    const {page} = f;
    await page.goto(`${origin}/club-info`);
    const chooserPromise = page.waitForEvent('filechooser');
    await page.getByRole('button', {name: 'Añadir escudo (opcional)', exact: true}).click();
    const chooser = await chooserPromise;
    // PNG transparente de dos píxeles por lado, sin datos externos.
    await chooser.setFiles({name: 'escudo.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAC0lEQVQImWNgQAcAABIAAW/6Y7cAAAAASUVORK5CYII=','base64')});
    await page.getByRole('img', {name: 'Vista previa del escudo', exact: true}).waitFor();
    await page.getByRole('button', {name: 'Guardar escudo', exact: true}).click();
    await page.getByText('Escudo actualizado.', {exact: true}).waitFor();
    const upload = f.requests.find(request => request.endpoint === 'crest-upload');
    assert.equal(upload.body.contentType, 'image/png');
    assert.equal(upload.body.pngSignature, '89504e470d0a1a0a');
    const alpha = await page.evaluate(async base64 => {
      const image = new Image(); image.src = `data:image/png;base64,${base64}`; await image.decode();
      const canvas = document.createElement('canvas'); canvas.width = image.width; canvas.height = image.height;
      const context = canvas.getContext('2d'); context.drawImage(image, 0, 0);
      return context.getImageData(0, 0, 1, 1).data[3];
    }, upload.body.bytes);
    assert.equal(alpha, 0, 'PNG transparency must survive conversion and upload');
    const crestCard = page.getByText('Escudo del club', {exact: true}).locator('..');
    const currentCrest = crestCard.getByRole('img', {name: 'Escudo de Club de prueba', exact: true});
    await currentCrest.waitFor();
    const crestBox = await currentCrest.boundingBox();
    const cardBox = await crestCard.boundingBox();
    assert.equal(crestBox.width, 160); assert.equal(crestBox.height, 160);
    assert.ok(Math.abs(crestBox.x + crestBox.width / 2 - cardBox.x - cardBox.width / 2) < 1);
    assert.equal(await crestCard.getByRole('button', {name: 'Añadir escudo (opcional)', exact: true}).count(), 0);
    const replacementChooser = page.waitForEvent('filechooser');
    await crestCard.getByRole('button', {name: 'Cambiar escudo', exact: true}).click();
    await (await replacementChooser).setFiles({name: 'nuevo-escudo.png', mimeType: 'image/png', buffer: f.crestFixture});
    await crestCard.getByRole('img', {name: 'Vista previa del escudo', exact: true}).waitFor();
    assert.equal(await crestCard.getByRole('img').count(), 1, 'La vista previa sustituye al escudo actual');
    const previewBox = await crestCard.getByRole('img').boundingBox();
    assert.equal(previewBox.width, 160);
    assert.ok(Math.abs(previewBox.x + previewBox.width / 2 - cardBox.x - cardBox.width / 2) < 1);
    await page.getByRole('button', {name: 'Guardar escudo', exact: true}).click();
    await currentCrest.waitFor();
    assert.equal(await crestCard.getByRole('img').count(), 1);
    assert.equal(f.requests.filter(request => request.endpoint === 'crest-upload').length, 2);
    await crestCard.getByRole('button', {name: 'Cambiar escudo', exact: true}).waitFor();

    await page.goto(`${origin}/clubs`);
    const cardImage = page.getByRole('img', {name: 'Escudo de Club de prueba', exact: true});
    await cardImage.waitFor();
    const imageBox = await cardImage.boundingBox(); const nameBox = await page.getByText('Club de prueba', {exact: true}).boundingBox();
    assert.ok(imageBox.x > nameBox.x);
    await page.getByRole('button', {name: 'Entrar al club', exact: true}).click();
    const headerImage = page.getByRole('button', {name: 'Abrir menú del club', exact: true}).locator('img'); await headerImage.waitFor();
    const headerBox = await headerImage.boundingBox(); assert.equal(headerBox.width, 32); assert.ok(headerBox.x < 60);
  } finally { await f.close(); }
});

test('crear club con escudo permite reintentar una subida fallida sin duplicar el club', async () => {
  const f = await fixture({clubRole: 'admin', failCrestUploadOnce: true});
  try {
    const {page} = f;
    await page.goto(`${origin}/create-club`);
    await page.getByRole('textbox', {name: 'Nombre del club', exact: true}).fill('Club con escudo');
    const choosing = page.waitForEvent('filechooser');
    await page.getByRole('button', {name: 'Añadir escudo (opcional)', exact: true}).click();
    await (await choosing).setFiles({name: 'escudo.png', mimeType: 'image/png', buffer: f.crestFixture});
    await page.getByRole('img', {name: 'Vista previa del escudo', exact: true}).waitFor();
    await page.getByRole('button', {name: 'Crear club', exact: true}).click();
    await page.getByText(/El club ya está creado, pero falta completar el escudo/).waitFor();
    assert.equal(f.requests.filter(request => request.endpoint === 'create_club').length, 1);
    await page.getByRole('button', {name: 'Entrar al club creado', exact: true}).click();
    await page.waitForURL('**/home');
    assert.equal(f.requests.filter(request => request.endpoint === 'create_club').length, 1);
    assert.equal(f.requests.filter(request => request.endpoint === 'crest-upload').length, 2);
    await page.getByRole('button', {name: 'Abrir menú del club', exact: true}).locator('img').waitFor();
  } finally { await f.close(); }
});

test('crear club usa selector con GMT y Madrid por defecto, admite Canarias y Reino Unido', async () => {
  for (const timezone of ['Europe/Madrid', 'Atlantic/Canary', 'Europe/London']) {
    const f = await fixture({clubRole: 'admin'});
    try {
      const {page} = f;
      await page.goto(`${origin}/create-club`);
      const picker = page.getByRole('combobox', {name: 'Zona horaria', exact: true});
      await picker.waitFor();
      assert.equal(await picker.inputValue(), 'Europe/Madrid');
      assert.equal(await page.getByRole('textbox', {name: 'Zona horaria', exact: true}).count(), 0);
      assert.match(await picker.locator('option:checked').textContent(), /Madrid.*GMT/);
      await picker.selectOption(timezone);
      await page.getByRole('textbox', {name: 'Nombre del club', exact: true}).fill('Club horario');
      await page.getByRole('button', {name: 'Crear club', exact: true}).click();
      await page.waitForURL('**/home');
      assert.equal(f.requests.find(request => request.endpoint === 'create_club').body.p_timezone, timezone);
    } finally { await f.close(); }
  }
});


test('editar información desde inicio: nombre, descripción, visibilidad y zona; capitán sin eliminación', async () => {
  const f = await fixture({ clubRole: 'admin' });
  try {
    await f.page.goto(`${origin}/home`);
    await f.page.getByRole('button',{name:'Abrir menú del club',exact:true}).click();await f.page.getByRole('button', { name: 'Editar información del club', exact: true }).click();
    await f.page.getByLabel('Nombre del club', { exact: true }).fill('Nuevo nombre');
    await f.page.getByLabel('Descripción (opcional)', { exact: true }).fill('Nueva descripción');
    await f.page.getByLabel('Zona horaria', { exact: true }).selectOption('Atlantic/Canary');
    await f.page.getByRole('switch', { name: 'Mostrar el club en el buscador público', exact: true }).click();
    await f.page.getByRole('button', { name: 'Guardar información', exact: true }).click();
    await f.page.getByText('Información del club actualizada.', { exact: true }).waitFor();
    assert.deepEqual(f.requests.find(r => r.endpoint === 'clubs' && r.body).body, {
      name: 'Nuevo nombre', description: 'Nueva descripción', timezone: 'Atlantic/Canary', is_public: true,
    });
    assert.equal(await f.page.getByRole('button', { name: 'Eliminar club', exact: true }).count(), 0);
    await f.page.getByLabel('Nombre del club', { exact: true }).fill(' ');
    await f.page.getByRole('button', { name: 'Guardar información', exact: true }).click();
    await f.page.getByText('El nombre debe tener entre 2 y 80 caracteres.', { exact: true }).waitFor();
    assert.equal(f.requests.filter(r => r.endpoint === 'clubs' && r.body).length, 1);
  } finally { await f.close(); }
});


test('plantilla: capitanes ordenan, abren WhatsApp y retiran pruebas con confirmación', async () => {
  const f = await fixture({clubRole: 'admin', rosterTrials: true});
  try {
    const {page} = f;
    await page.goto(`${origin}/roster`);
    const edit = page.getByRole('button', {name: 'Editar prueba de Prueba primera', exact: true});
    await edit.waitFor();
    const actions = edit.locator('..');
    assert.equal(await actions.getByRole('button').count(), 5);
    for (const action of await actions.getByRole('button').all()) {
      const box = await action.boundingBox(); assert.ok(box.width >= 44 && box.height >= 44);
      const editBox = await edit.boundingBox(); assert.equal(box.y, editBox.y);
    }
    assert.equal(await page.getByText('Prueba retirada', {exact: true}).count(), 0);
    assert.equal(await page.getByRole('button', {name: 'Subir prueba de Prueba primera', exact: true}).getAttribute('aria-disabled'), 'true');
    assert.equal(await page.getByRole('button', {name: 'Bajar prueba de Prueba segunda', exact: true}).getAttribute('aria-disabled'), 'true');
    await page.getByRole('button', {name: 'Bajar prueba de Prueba primera', exact: true}).click();
    await page.getByRole('button', {name: 'Bajar prueba de Prueba primera', exact: true, disabled: true}).waitFor();
    assert.deepEqual(f.requests.find(r => r.endpoint === 'reorder_trials').body.p_ids, ['trial-two', 'trial-one']);
    await page.evaluate(() => { window.open = url => { window.__trialWhatsapp = String(url); return null; }; });
    await page.getByRole('button', {name: 'WhatsApp de Prueba primera', exact: true, disabled: false}).click();
    await page.waitForFunction(() => window.__trialWhatsapp === 'https://wa.me/34600000000');
    assert.equal(await page.getByRole('button', {name: 'WhatsApp de Prueba segunda', exact: true}).getAttribute('aria-disabled'), 'true');
    await page.getByRole('button', {name: 'Quitar prueba de Prueba primera', exact: true}).click();
    assert.equal(f.requests.some(r => r.endpoint === 'withdraw_trial'), false);
    await page.getByRole('button', {name: 'Cancelar', exact: true}).click();
    assert.equal(f.requests.some(r => r.endpoint === 'withdraw_trial'), false);
    await page.getByRole('button', {name: 'Quitar prueba de Prueba primera', exact: true}).click();
    await page.getByRole('button', {name: 'Quitar prueba', exact: true}).click();
    await page.getByText('Prueba retirada de la plantilla. Las convocatorias anteriores conservan sus datos.', {exact: true}).waitFor();
    await page.getByText('Prueba primera', {exact: true}).waitFor({state: 'detached'});
    assert.equal(f.requests.filter(r => r.endpoint === 'withdraw_trial').length, 1);
  } finally { await f.close(); }
});

test('plantilla: jugadores no reciben teléfonos ni acciones de gestión de pruebas', async () => {
  const f = await fixture({clubRole: 'player', rosterTrials: true});
  try {
    await f.page.goto(`${origin}/roster`);
    await f.page.getByText('Prueba primera', {exact: true}).waitFor();
    assert.equal(f.requests.some(r => r.endpoint === 'club_trial_contacts' || r.endpoint === 'club_trial_notes'), false);
    assert.equal(await f.page.getByText('Valoración privada del capitán', {exact: true}).count(), 0);
    assert.equal(await f.page.getByRole('button', {name: /WhatsApp de Prueba|Quitar prueba de|Editar prueba de|Subir prueba de/}).count(), 0);
    assert.equal(await f.page.getByText('Prueba retirada', {exact: true}).count(), 0);
  } finally { await f.close(); }
});


test('login y registro permiten cambiar idioma sin sesión y lo conservan al recargar', async () => {
 const f=await fixture({browserLanguage:'en-US'});
 try {
  const {page}=f;await page.goto(`${origin}/login`);
  await page.getByRole('button',{name:'Change language',exact:true}).click();
  await page.getByRole('radio',{name:'Español',exact:true}).click();
  await page.getByRole('heading',{name:'Nos vemos en el campo',exact:true}).waitFor();
  await page.reload();await page.getByRole('button',{name:'Cambiar idioma',exact:true}).waitFor();
  await page.getByRole('button',{name:'Quiero registrarme',exact:true}).click();
  await page.getByRole('button',{name:'Cambiar idioma',exact:true}).click();
  await page.getByRole('radio',{name:'Français',exact:true}).click();
  await page.getByRole('button',{name:'Changer de langue',exact:true}).waitFor();
  assert.equal(f.requests.some(request=>request.endpoint==='set_preferred_language'),false);
 } finally {await f.close();}
});

test('idioma junto al ID cambia en modal, se conserva al recargar y no cambia nombres del club', async () => {
 const f=await fixture({clubRole:'admin'});
 try {
  const {page}=f;await page.goto(`${origin}/home`);
  const languageButton = page.getByRole('button',{name:'Cambiar idioma',exact:true});
  await languageButton.waitFor();
  assert.equal(await languageButton.locator('svg').count(), 1);
  assert.equal((await languageButton.textContent()).trim(), '');
  await languageButton.click();
  for (const name of ['Español', 'English', 'Deutsch', 'Français']) {
    assert.equal(await page.getByRole('radio',{name,exact:true}).locator('svg').count(), 1);
  }
  await page.evaluate(() => Promise.all(document.getAnimations().filter(animation => animation.effect?.getTiming().iterations !== Infinity).map(animation => animation.finished)));
  await page.screenshot({path: 'test-results/language-flags.png'});
  await page.getByRole('radio',{name:'English',exact:true}).click();
  await page.getByRole('button',{name:'Edit information',exact:true}).waitFor();
  await page.getByText('Club de prueba',{exact:true}).waitFor();
  assert.equal(f.requests.filter(r=>r.endpoint==='set_preferred_language').at(-1).body.p_language,'en');
  await page.reload();await page.getByRole('button',{name:'Change language',exact:true}).click();
  await page.getByRole('radio',{name:'Deutsch',exact:true}).click();
  await page.getByRole('button',{name:'Sprache ändern',exact:true}).click();
  await page.getByRole('radio',{name:'Français',exact:true}).click();
  await page.getByRole('button',{name:'Changer de langue',exact:true}).waitFor();
  await page.getByText('Club de prueba',{exact:true}).waitFor();
 }finally{await f.close();}
});

test('escudos reutilizan URL al navegar y se invalidan al guardar una sustitución', async () => {
 const f=await fixture({clubRole:'admin'});
 try {
  const {page}=f;await page.goto(`${origin}/home`);await page.getByRole('button',{name:'Abrir menú del club',exact:true}).click();await page.getByRole('button',{name:'Editar información del club',exact:true}).click();
  const choosing=page.waitForEvent('filechooser');await page.getByRole('button',{name:'Añadir escudo (opcional)',exact:true}).click();
  await (await choosing).setFiles({name:'escudo.png',mimeType:'image/png',buffer:f.crestFixture});
  await page.getByRole('button',{name:'Guardar escudo',exact:true}).click();await page.getByText('Escudo actualizado.',{exact:true}).waitFor();
  await page.getByRole('img',{name:/Club de prueba/}).last().waitFor();
  const signedBefore=f.requests.filter(r=>r.endpoint==='crest-sign').length;
  await page.goBack();await page.getByRole('button',{name:'Abrir menú del club',exact:true}).locator('img').waitFor();
  await page.getByRole('button',{name:'Cambiar idioma',exact:true}).click();
  await page.getByRole('radio',{name:'English',exact:true}).click();
  await page.getByRole('tab',{name:'Roster',exact:true}).click();await page.getByRole('button',{name:'Open club menu',exact:true}).locator('img').waitFor();
  assert.equal(f.requests.filter(r=>r.endpoint==='crest-sign').length,signedBefore);
 }finally{await f.close();}
});


test('capitán sin ficha: aviso en el club y creación personal con cuenta vinculada automáticamente',async()=>{
 const f=await fixture({clubRole:'admin',missingOwnPlayer:true});
 try {
  const {page}=f;
  for(const path of ['/home','/roster','/create-call-up']) {
   await page.goto(origin+path);
   await page.getByText('Aún no cuentas con ficha de jugador en plantilla',{exact:true}).waitFor();
   await page.getByRole('button',{name:'Crear mi ficha',exact:true}).waitFor();
  }
  await page.goto(origin+'/call-up');
  await page.getByRole('heading',{name:'Convocatoria',exact:true}).waitFor();
  assert.equal(await page.getByText('Aún no cuentas con ficha de jugador en plantilla',{exact:true}).count(),0);
  await page.goto(origin+'/create-call-up');
  await page.getByRole('button',{name:'Crear mi ficha',exact:true}).click();
  const id=page.getByLabel('ID de EA Sports FC',{exact:true});
  assert.equal(await id.inputValue(),'EA-Player_9');assert.equal(await id.isEditable(),false);
  await page.getByLabel('Dorsal (opcional)',{exact:true}).fill('7');
  await page.getByRole('button',{name:'ATACANTES',exact:true}).click();
  await page.getByRole('button',{name:'Crear mi ficha',exact:true}).click();
  await page.waitForURL('**/roster');
  await page.getByRole('button',{name:'Editar EA-Player_9',exact:true}).waitFor();
  assert.equal(await page.getByText('Aún no cuentas con ficha de jugador en plantilla',{exact:true}).count(),0);
  const calls=f.requests.filter(request=>request.endpoint==='create_my_player');
  assert.equal(calls.length,1);assert.deepEqual(calls[0].body,{p_club_id:'00000000-0000-4000-8000-000000000903',p_category:'attackers',p_jersey_number:7});
  await page.goto(origin+'/home');
  await page.getByText('3 jugadores en plantilla',{exact:true}).waitFor();
  assert.equal(await page.getByRole('button',{name:'Crear mi ficha',exact:true}).count(),0);
 } finally {await f.close();}
});

test('crear mi ficha: un fallo conserva la posición y permite reintentar sin anunciar éxito',async()=>{
 const f=await fixture({clubRole:'admin',missingOwnPlayer:true,failMyPlayer:true});
 try {
  const {page}=f;await page.goto(origin+'/home');
  await page.getByRole('button',{name:'Crear mi ficha',exact:true}).click();
  await page.getByRole('button',{name:'PORTEROS',exact:true}).click();
  const save=page.getByRole('button',{name:'Crear mi ficha',exact:true});
  await save.click();
  await page.getByText('No se pudo completar la operación. Comprueba tu conexión y vuelve a intentarlo.',{exact:true}).waitFor();
  await page.getByText('Categoría principal · PORTEROS',{exact:true}).waitFor();
  await save.click();await page.waitForURL('**/roster');
  await page.getByRole('button',{name:'Editar EA-Player_9',exact:true}).waitFor();
  assert.equal(f.requests.filter(request=>request.endpoint==='create_my_player').length,2);
  assert.ok(f.requests.filter(request=>request.endpoint==='create_my_player').every(request=>request.body.p_category==='goalkeepers'));
 } finally {await f.close();}
});

test('aviso de ficha: se oculta si existe ficha, no es capitán o falla la carga de la plantilla',async()=>{
 for(const options of [{clubRole:'admin'},{clubRole:'player',missingOwnPlayer:true},{clubRole:'admin',missingOwnPlayer:true,failRoster:true}]) {
  const f=await fixture(options);
  try {
   await f.page.goto(origin+'/home');
   await f.page.getByRole('button',{name:'Ver plantilla',exact:true}).waitFor();
   if(options.failRoster) await f.page.getByText('No se pudieron cargar los datos',{exact:true}).waitFor();
   else await f.page.getByText('2 jugadores en plantilla',{exact:true}).waitFor();
   assert.equal(await f.page.getByRole('button',{name:'Crear mi ficha',exact:true}).count(),0);
  } finally {await f.close();}
 }
});

test('gestionar prueba: carga teléfono privado y guarda con prefijo normalizado para WhatsApp', async () => {
  const f = await fixture({clubRole: 'admin', rosterTrials: true});
  try {
    const {page} = f;
    await page.goto(`${origin}/roster`);
    await page.getByRole('button', {name: 'Editar prueba de Prueba primera', exact: true}).click();
    const phone = page.getByLabel('Teléfono de la prueba (solo capitanes, opcional)', {exact: true});
    await phone.waitFor(); assert.equal(await phone.inputValue(), '+34600000000');
    assert.equal(await page.getByLabel('Observaciones', {exact: true}).inputValue(), 'Valoración privada del capitán');
    await page.getByText('Solo los capitanes pueden ver estas observaciones.', {exact: true}).waitFor();
    await page.getByLabel('Observaciones', {exact: true}).fill('Seguir observando');
    await page.getByText('Solo los capitanes pueden ver este número.', {exact: true}).waitFor();
    await phone.fill('666666666');
    await page.getByRole('button', {name: 'Guardar prueba', exact: true}).click();
    await page.getByText('Introduce el teléfono con prefijo internacional, por ejemplo +34 612 345 678.', {exact: true}).waitFor();
    assert.equal(f.requests.some(r => r.endpoint === 'save_scheduled_club_trial'), false);
    await phone.fill('+34 612 345 678');
    await page.getByRole('button', {name: 'Guardar prueba', exact: true}).click();
    await page.getByRole('button', {name: 'WhatsApp de Prueba primera', exact: true, disabled: false}).waitFor();
    assert.equal(f.requests.find(r => r.endpoint === 'save_scheduled_club_trial').body.p_phone, '+34612345678');
    assert.equal(f.requests.find(r => r.endpoint === 'save_scheduled_club_trial').body.p_notes, 'Seguir observando');
    await page.getByText('Seguir observando', {exact: true}).filter({visible: true}).waitFor();
    await page.evaluate(() => { window.open = url => { window.__trialWhatsapp = String(url); return null; }; });
    await page.getByRole('button', {name: 'WhatsApp de Prueba primera', exact: true, disabled: false}).click();
    await page.waitForFunction(() => window.__trialWhatsapp === 'https://wa.me/34612345678');
  } finally { await f.close(); }
});

test('gestionar prueba: convertir exige posición, permite cancelar y actualiza la plantilla', async () => {
 const f = await fixture({clubRole:'admin',rosterTrials:true});
 try {
  const {page} = f;
  await page.goto(`${origin}/roster`);
  await page.getByRole('button',{name:'Editar prueba de Prueba primera',exact:true}).click();
  const convert = page.getByRole('button',{name:'Convertir a jugador de plantilla',exact:true});
  const name = page.getByLabel('Nombre de la prueba',{exact:true});
  await name.fill('Cambio sin guardar'); assert.equal(await convert.isDisabled(),true);
  await name.fill('Prueba primera');
  await convert.click();
  const confirm = page.getByRole('button',{name:'Incorporar a la plantilla',exact:true});
  assert.equal(await confirm.isDisabled(),true);
  await page.getByRole('button',{name:'CENTRALES',exact:true}).click();
  await page.getByRole('button',{name:'Cancelar',exact:true}).click();
  assert.equal(f.requests.some(r=>r.endpoint==='promote_trial'),false);
  await convert.click(); assert.equal(await confirm.isDisabled(),true);
  await page.getByRole('button',{name:'ATACANTES',exact:true}).click();
  await confirm.click();
  await page.waitForURL('**/roster');
  await page.getByRole('button',{name:'Editar Prueba primera',exact:true}).waitFor();
  assert.equal(await page.getByRole('button',{name:'Editar prueba de Prueba primera',exact:true}).count(),0);
  const requests = f.requests.filter(r=>r.endpoint==='promote_trial');
  assert.equal(requests.length,1); assert.deepEqual(requests[0].body,{p_trial_id:'trial-one',p_category:'attackers'});
 } finally {await f.close();}
});

test('gestionar prueba: un error al incorporar se muestra en el selector y permite reintentar', async () => {
 const f = await fixture({clubRole:'admin',rosterTrials:true,failTrialPromotion:true});
 try {
  const {page} = f;
  await page.goto(`${origin}/roster`);
  await page.getByRole('button',{name:'Editar prueba de Prueba primera',exact:true}).click();
  await page.getByRole('button',{name:'Convertir a jugador de plantilla',exact:true}).click();
  await page.getByRole('button',{name:'PORTEROS',exact:true}).click();
  const confirm = page.getByRole('button',{name:'Incorporar a la plantilla',exact:true});
  await confirm.click();
  await page.getByText('Ya hay un jugador de plantilla con ese nombre. Revisa su ficha antes de incorporar esta prueba.',{exact:true}).waitFor();
  assert.equal(await confirm.isDisabled(),false);
  await confirm.click(); await page.waitForURL('**/roster');
  await page.getByRole('button',{name:'Editar Prueba primera',exact:true}).waitFor();
  assert.equal(f.requests.filter(r=>r.endpoint==='promote_trial').length,2);
 } finally {await f.close();}
});

test('nueva prueba admite teléfono opcional; fallo al cargar contacto impide sobrescribirlo', async () => {
  const f = await fixture({clubRole: 'admin'});
  try {
    await f.page.goto(`${origin}/roster`);
    await f.page.getByRole('button', {name: 'Añadir prueba', exact: true}).click();
    assert.equal(await f.page.getByRole('button', {name: 'Convertir a jugador de plantilla', exact: true}).count(), 0);
    await f.page.getByLabel('Nombre de la prueba', {exact: true}).fill('Nueva prueba');
    await f.page.getByLabel('Teléfono de la prueba (solo capitanes, opcional)', {exact: true}).fill('+44 7000 000000');
    await f.page.getByRole('button', {name: 'Guardar prueba', exact: true}).click();
    await f.page.getByRole('button', {name: 'WhatsApp de Nueva prueba', exact: true, disabled: false}).waitFor();
    assert.equal(f.requests.find(r => r.endpoint === 'save_scheduled_club_trial').body.p_phone, '+447000000000');
  } finally { await f.close(); }
  const failed = await fixture({clubRole: 'admin', rosterTrials: true, failTrialContacts: true});
  try {
    await failed.page.goto(`${origin}/roster`);
    await failed.page.getByRole('button', {name: 'Editar prueba de Prueba primera', exact: true}).click();
    await failed.page.getByRole('button', {name: 'Volver a la plantilla', exact: true}).waitFor();
    assert.equal(await failed.page.getByRole('button', {name: 'Guardar prueba', exact: true}).count(), 0);
    assert.equal(failed.requests.some(r => r.endpoint === 'save_scheduled_club_trial'), false);
  } finally { await failed.close(); }
});


test('valoraciones: capitán guarda cero y No convocado, consulta media e historial privados', async()=>{
  const f=await fixture({clubRole:'admin',performance:true});
  try {
    const {page}=f;await page.goto(`${origin}/home`);
    await page.getByRole('button',{name:'Abrir menú del club',exact:true}).click();await page.getByRole('button',{name:'Valoraciones y rendimiento',exact:true}).click();
    await page.getByRole('button',{name:/^Valorar convocatoria del /}).click();
    await page.getByText('Solo los capitanes del club pueden ver estas valoraciones.',{exact:true}).filter({visible:true}).waitFor();
    await selectRating(page,'EA-Player_9','0');
    await selectRating(page,'Candidate','not_selected');
    await page.getByRole('button',{name:'Guardar valoraciones',exact:true}).click();
    await page.getByText('Valoraciones guardadas.',{exact:true}).waitFor();
    const saved=f.requests.find(request=>request.endpoint==='save_my_player_ratings');
    assert.equal(saved.body.p_ratings[0].score,0);assert.equal(saved.body.p_ratings[1].not_selected,true);
    assert.equal(saved.body.p_ratings[0].expected_updated_at,null);
    await assertRating(page,'EA-Player_9','0');
    await page.getByRole('button',{name:'Ver rendimiento del club',exact:true}).click();
    await page.getByText('Media capitanes: 0 / 10',{exact:true}).filter({visible:true}).waitFor();
    await page.getByText('Sin media',{exact:true}).filter({visible:true}).waitFor();
    await page.getByRole('button',{name:'Ver historial de EA-Player_9',exact:true}).click();
    await page.getByText(/ · 0 \/ 10$/).filter({visible:true}).waitFor();
    await page.screenshot({path:'test-results/player-performance.png'});
  } finally {await f.close();}
});
test('valoraciones: hora futura bloquea notas y jugadores no entran a la gestión',async()=>{
  const f=await fixture({clubRole:'admin',performance:true,ratingFuture:true});
  try {
    await f.page.goto(`${origin}/home`);await f.page.getByRole('button',{name:'Abrir menú del club',exact:true}).click();await f.page.getByRole('button',{name:'Valoraciones y rendimiento',exact:true}).click();
    assert.equal(await f.page.getByRole('button',{name:/^Valorar convocatoria del /}).count(),0);
    await f.page.goto(`${origin}/call-up-ratings?id=00000000-0000-4000-8000-000000000906`);
    await f.page.getByText('Solo puedes valorar la última convocatoria finalizada durante las 24 horas siguientes a su finalización.',{exact:true}).waitFor();
    assert.equal(await ratingRadio(f.page,'EA-Player_9','0').isDisabled(),true);
    assert.equal(f.requests.some(request=>request.endpoint==='save_my_player_ratings'),false);
  } finally {await f.close();}
  const player=await fixture({clubRole:'player',performance:true});
  try {
    await player.page.goto(`${origin}/performance`);await player.page.waitForURL('**/home');
    assert.equal(player.requests.some(request=>['get_player_performance','list_rating_call_ups','player_ratings'].includes(request.endpoint)),false);
    assert.equal(await player.page.getByRole('button',{name:'Valoraciones y rendimiento',exact:true}).count(),0);
  } finally {await player.close();}
});
test('valoraciones: solo titulares inicialmente; añadir un suplente conserva su voto y su nota al consultarlo de nuevo',async()=>{
  const f=await fixture({clubRole:'admin',performance:true,ratingAvailability:['available','backup'],ratingStarters:[0]});
  try {
    const {page}=f;await page.goto(`${origin}/call-up-ratings?id=00000000-0000-4000-8000-000000000906`);
    await page.getByLabel('Valoración de EA-Player_9',{exact:true}).waitFor();
    assert.equal(await page.getByLabel('Valoración de Candidate',{exact:true}).count(),0);
    await selectRating(page,'EA-Player_9','8');
    await page.getByRole('button',{name:'Añadir jugador a la valoración',exact:true}).click();
    assert.equal(await page.getByRole('button',{name:'Añadir a la valoración',exact:true}).isDisabled(),true);
    const picker=page.getByLabel('Jugador que añadir a la valoración',{exact:true});
    assert.deepEqual(await picker.locator('option').allTextContents(),['Selecciona un jugador','Candidate']);
    await picker.selectOption('rated-1');
    await page.getByRole('button',{name:'Añadir a la valoración',exact:true}).click();
    await assertRating(page,'EA-Player_9','8');
    await assertRating(page,'Candidate','');
    assert.equal(f.requests.some(r=>r.endpoint==='save_my_player_ratings'),false);
    assert.equal(await page.getByRole('button',{name:'Añadir jugador a la valoración',exact:true}).count(),0);
    await selectRating(page,'Candidate','7');
    await page.getByRole('button',{name:'Guardar valoraciones',exact:true}).click();
    await page.getByText('Valoraciones guardadas.',{exact:true}).waitFor();
    await page.getByRole('button',{name:'Añadir jugador a la valoración',exact:true}).click();
    await page.getByLabel('Jugador que añadir a la valoración',{exact:true}).selectOption('rated-1');
    await page.getByRole('button',{name:'Añadir a la valoración',exact:true}).click();
    await assertRating(page,'Candidate','7');
    assert.deepEqual(f.requests.find(r=>r.endpoint==='save_my_player_ratings').body.p_ratings.map(r=>[r.entry_id,r.score]),[['rated-0',8],['rated-1',7]]);
    await page.reload();
    await page.getByRole('button',{name:'Añadir jugador a la valoración',exact:true}).click();
    await page.getByLabel('Jugador que añadir a la valoración',{exact:true}).selectOption('rated-1');
    await page.getByRole('button',{name:'Añadir a la valoración',exact:true}).click();
    await assertRating(page,'Candidate','7');
    assert.equal(f.requests.some(r=>['respond_to_call_up','refresh_call_up_roster'].includes(r.endpoint)),false);
  } finally {await f.close();}
});
test('valoraciones: sin once publicado no se pide ni permite valorar',async()=>{
  const f=await fixture({clubRole:'admin',performance:true,ratingPublished:false});
  try {
    const {page}=f;
    await page.goto(`${origin}/call-up-ratings?id=00000000-0000-4000-8000-000000000906`);
    await page.getByText('No se publicó un once para esta convocatoria. No se puede valorar.',{exact:true}).waitFor();
    assert.equal(await page.getByRole('button',{name:'Guardar valoraciones',exact:true}).count(),0);
    assert.equal(await page.getByRole('button',{name:'Añadir jugador a la valoración',exact:true}).count(),0);
    assert.equal(f.requests.some(r=>r.endpoint==='save_my_player_ratings'),false);
  } finally {await f.close();}
});

test('valoraciones: conserva notas previas de no disponibles y bloquea añadir antes de la hora programada',async()=>{
  const saved=await fixture({clubRole:'admin',performance:true,ratingAvailability:['unavailable','unanswered'],seedRatings:true});
  try {
    await saved.page.goto(`${origin}/call-up-ratings?id=00000000-0000-4000-8000-000000000906`);
    await saved.page.getByLabel('Valoración de Candidate',{exact:true}).waitFor();
    await assertRating(saved.page,'Candidate','4');
    await assertRating(saved.page,'EA-Player_9','8');
  } finally {await saved.close();}
  const future=await fixture({clubRole:'admin',performance:true,ratingAvailability:['available','backup'],ratingStarters:[0],ratingFuture:true});
  try {
    await future.page.goto(`${origin}/call-up-ratings?id=00000000-0000-4000-8000-000000000906`);
    await future.page.getByRole('button',{name:'Añadir jugador a la valoración',exact:true,disabled:true}).waitFor();
    assert.equal(future.requests.some(r=>r.endpoint==='save_my_player_ratings'),false);
  } finally {await future.close();}
});
test('crear convocatoria programa finalización tras medianoche y activa las valoraciones por defecto',async()=>{
  const f=await fixture({clubRole:'admin'});
  try {
    const {page}=f;await page.goto(`${origin}/create-call-up`);
    await page.getByLabel('Fecha (AAAA-MM-DD)',{exact:true}).fill('2038-01-10');
    assert.equal(await page.getByRole('switch',{name:'Habilitar valoración de jugadores',exact:true}).isChecked(),true);
    assert.equal(await page.getByLabel('Hora de finalización (HH:mm)',{exact:true}).inputValue(),'00:00');
    assert.equal(await page.getByLabel('Hora de valoración (HH:mm)',{exact:true}).count(),0);
    await page.getByLabel('Hora de finalización (HH:mm)',{exact:true}).fill('01:00');
    await page.getByRole('button',{name:'Revisar convocatoria',exact:true}).click();
    await page.getByRole('button',{name:'Crear convocatoria',exact:true}).click();
    await page.waitForURL('**/call-up*');
    assert.equal(f.requests.find(request=>request.endpoint==='create_call_up_with_end').body.p_ends_at,'2038-01-11T01:00:00.000Z');
  } finally {await f.close();}
});


test('visibilidad: por defecto privada, capitán puede compartir y el modo personal filtra las notas',async()=>{
  const captain=await fixture({clubRole:'admin',performance:true});
  try {
    const {page}=captain;await page.goto(`${origin}/home`);await page.getByRole('button',{name:'Abrir menú del club',exact:true}).click();await page.getByRole('button',{name:'Valoraciones y rendimiento',exact:true}).click();
    await page.getByRole('button',{name:'Todos los miembros del club',exact:true}).click();
    await page.getByRole('button',{name:'Guardar visibilidad',exact:true}).click();
    await page.getByText('Los miembros del club pueden ver las valoraciones.',{exact:true}).waitFor();
    assert.equal(captain.requests.find(request=>request.endpoint==='set_rating_visibility').body.p_visibility,'members');
  } finally {await captain.close();}
  for (const visibility of ['self','members']) {
    const f=await fixture({clubRole:'player',performance:true,ratingsVisibility:visibility,seedRatings:true});
    try {
      const {page}=f;await page.goto(`${origin}/home`);await page.getByRole('button',{name:'Abrir menú del club',exact:true}).click();await page.getByRole('button',{name:'Valoraciones y rendimiento',exact:true}).click();
      await page.getByText('Media capitanes: 8 / 10',{exact:true}).waitFor();
      assert.equal(await page.getByText('Media capitanes: 4 / 10',{exact:true}).count(),visibility==='self'?0:1);
      assert.equal(await page.getByRole('button',{name:'Guardar visibilidad',exact:true}).count(),0);
      assert.equal(await page.getByRole('button',{name:/^Valorar convocatoria del /}).count(),0);
    } finally {await f.close();}
  }
});


test('eliminar cuenta: confirmación cancelable, contraseña y cierre de sesión sin modificar a otros',async()=>{
 const f=await fixture({clubRole:'player'});
 try {
  await f.page.goto(`${origin}/home`);
  await f.page.getByRole('button',{name:'Sesión iniciada como EA-Player_9',exact:true}).click();
  await f.page.getByRole('menuitem',{name:'Eliminar mi cuenta',exact:true}).click();
  await f.page.getByText('Cuenta: EA-Player_9',{exact:true}).waitFor();
  const remove=f.page.getByRole('button',{name:'Eliminar mi cuenta',exact:true});
  assert.equal(await remove.getAttribute('aria-disabled'),'true');
  await f.page.getByLabel('Contraseña actual',{exact:true}).fill('test-only-password');
  await f.page.getByLabel('Escribe tu ID de EA para confirmar',{exact:true}).fill('EA-Player_9');
  await remove.click();
  await f.page.getByRole('button',{name:'Cancelar',exact:true}).click();
  assert.equal(f.requests.some(r=>r.endpoint==='delete_my_account'),false);
  await remove.click();
  await f.page.getByRole('button',{name:'Eliminar definitivamente',exact:true}).click();
  await f.page.getByText('Tu cuenta y sus datos vinculados se han eliminado. Se ha cerrado tu sesión.',{exact:true}).waitFor();
  assert.deepEqual(f.requests.filter(r=>r.endpoint==='delete_my_account').map(r=>r.body),[{p_confirmation:'EA-Player_9'}]);
  assert.equal(await f.page.evaluate(()=>localStorage.getItem('sb-auth-auth-token')),null);
  await f.page.reload();
  await f.page.getByRole('button',{name:'Iniciar sesión para eliminar mi cuenta',exact:true}).waitFor();
 } finally {await f.close();}
});
test('eliminar cuenta: último capitán, contraseña incorrecta y cambio de permisos impiden anunciar éxito',async()=>{
 for(const options of [{deletionBlocked:true},{wrongPassword:true},{deletionRace:true}]) {
  const f=await fixture({clubRole:'admin',...options});
  try {
   await f.page.goto(`${origin}/delete-account`);
   await f.page.getByText('Cuenta: EA-Player_9',{exact:true}).waitFor();
   if(options.deletionBlocked) {
    await f.page.getByText('Antes de eliminar tu cuenta',{exact:true}).waitFor();
    assert.equal(await f.page.getByRole('button',{name:'Eliminar mi cuenta',exact:true}).count(),0);
    await f.page.getByRole('button',{name:'Club de prueba',exact:true}).click();
    await f.page.waitForURL('**/home');
   } else {
    await f.page.getByLabel('Contraseña actual',{exact:true}).fill('test-only-password');
    await f.page.getByLabel('Escribe tu ID de EA para confirmar',{exact:true}).fill('EA-Player_9');
    await f.page.getByRole('button',{name:'Eliminar mi cuenta',exact:true}).click();
    await f.page.getByRole('button',{name:'Eliminar definitivamente',exact:true}).click();
    await f.page.getByText(options.wrongPassword ? 'Introduce tu contraseña actual correctamente.' : 'Eres el único capitán de un club. Nombra a otro capitán o elimina ese club antes de borrar tu cuenta.',{exact:true}).waitFor();
    assert.equal(await f.page.getByText('Tu cuenta y sus datos vinculados se han eliminado. Se ha cerrado tu sesión.',{exact:true}).count(),0);
   }
   if(!options.deletionRace) assert.equal(f.requests.some(r=>r.endpoint==='delete_my_account'),false);
  } finally {await f.close();}
 }
});
test('página pública de eliminación permite autenticarse sin instalar la app y no borra al iniciar sesión',async()=>{
 const f=await fixture();
 try {
  await f.page.goto(`${origin}/delete-account`);
  await f.page.getByText('Puedes eliminar tu cuenta desde esta página, sin tener la app instalada.',{exact:true}).waitFor();
  await f.page.getByLabel('ID de EA',{exact:true}).fill('EA-Player_9');
  await f.page.getByLabel('Contraseña',{exact:true}).fill('test-only-password');
  await f.page.getByRole('button',{name:'Iniciar sesión para eliminar mi cuenta',exact:true}).click();
  await f.page.getByText('Cuenta: EA-Player_9',{exact:true}).waitFor();
  assert.ok(f.page.url().endsWith('/delete-account'));
  assert.equal(f.requests.some(r=>r.endpoint==='delete_my_account'),false);
  await f.page.screenshot({path:'test-results/delete-account.png',fullPage:true});
 } finally {await f.close();}
});

test('privacidad pública: acceso sin cuenta, contacto, eliminación y vuelta a bienvenida sin consultar datos privados',async()=>{
 const f=await fixture();
 try {
  await f.page.goto(`${origin}/privacy`);
  await f.page.getByRole('heading',{name:'Política de privacidad',exact:true}).waitFor();
  await f.page.getByText('El responsable del servicio es Claudio Roldán Ramos, particular establecido en España.',{exact:false}).waitFor();
  assert.equal(await f.page.getByRole('link',{name:'convosquad.soporte@gmail.com',exact:true}).getAttribute('href'),'mailto:convosquad.soporte@gmail.com');
  assert.equal(await f.page.getByRole('link',{name:'Eliminar mi cuenta',exact:true}).getAttribute('href'),'/delete-account');
  await f.page.reload();
  await f.page.getByRole('heading',{name:'Política de privacidad',exact:true}).waitFor();
  assert.equal(f.requests.length,0);
  await f.page.getByRole('link',{name:'Eliminar mi cuenta',exact:true}).click();
  await f.page.getByRole('button',{name:'Iniciar sesión para eliminar mi cuenta',exact:true}).waitFor();
  await f.page.getByRole('button',{name:'Política de privacidad',exact:true}).click();
  await f.page.getByRole('heading',{name:'Política de privacidad',exact:true}).waitFor();
 } finally {await f.close();}
});

test('privacidad sigue los cuatro idiomas y conserva responsable y contacto',async()=>{
 const f=await fixture();
 try {
  await f.page.goto(`${origin}/privacy`);
  for(const [button,language,title,section] of [
   ['Cambiar idioma','English','Privacy policy','8. Retention and deletion'],
   ['Change language','Deutsch','Datenschutzerklärung','8. Aufbewahrung und Löschung'],
   ['Sprache ändern','Français','Politique de confidentialité','8. Conservation et suppression'],
   ['Changer de langue','Español','Política de privacidad','8. Conservación y eliminación'],
  ]) {
   await f.page.getByRole('button',{name:button,exact:true}).click();
   await f.page.getByRole('radio',{name:language,exact:true}).click();
   await f.page.getByRole('radio',{name:language,exact:true}).waitFor({state:'hidden'});
   await f.page.getByRole('heading',{name:title,exact:true}).waitFor();
   await f.page.getByRole('heading',{name:section,exact:true}).waitFor({state:'attached'});
   assert.equal(await f.page.getByRole('link',{name:'convosquad.soporte@gmail.com',exact:true}).count(),1);
  }
  assert.equal(f.requests.length,0);
  await f.page.screenshot({path:'test-results/privacy-policy.png'});
 } finally {await f.close();}
});

test('privacidad accesible desde bienvenida, registro, login y clubes con sesión',async()=>{
 for(const [route,options] of [['/',{}],['/register',{}],['/login',{}],['/clubs',{clubRole:'player'}]]) {
  const f=await fixture(options);
  try {
   await f.page.goto(`${origin}${route}`);
   assert.equal(await f.page.getByRole('button',{name:'Explorar la demo',exact:true}).count(),0);
   assert.equal(await f.page.getByText('Prueba la demo sin crear una cuenta. Los equipos y jugadores son de ejemplo.',{exact:true}).count(),0);
   await f.page.getByRole('button',{name:'Política de privacidad',exact:true}).click();
   await f.page.getByRole('heading',{name:'Política de privacidad',exact:true}).waitFor();
   await f.page.getByRole('button',{name:'Volver',exact:true}).click();
   await f.page.getByRole('button',{name:'Política de privacidad',exact:true}).waitFor();
   assert.equal(new URL(f.page.url()).pathname,route);
  } finally {await f.close();}
 }
});

test('navegación móvil: rendimiento vuelve al club sin perder sesión y hay regreso en pantallas internas', async()=>{
 const f=await fixture({clubRole:'admin',performance:true});
 try {
  const {page}=f; await page.goto(`${origin}/home`);
  await page.getByRole('button',{name:'Abrir menú del club',exact:true}).click();await page.getByRole('button',{name:'Valoraciones y rendimiento',exact:true}).click();
  await page.waitForURL('**/performance');
  await page.getByRole('button',{name:'Volver',exact:true}).click();
  await page.waitForURL('**/home');
  await page.getByRole('button',{name:'Ver plantilla',exact:true}).waitFor();
  assert.equal(f.requests.filter(r=>r.endpoint==='logout').length,0);
  await page.goto(`${origin}/create-club`);
  await page.getByRole('button',{name:'Volver',exact:true}).first().waitFor();
  await page.goto(`${origin}/my-requests`);
  await page.getByRole('button',{name:'Volver',exact:true}).first().waitFor();
 } finally {await f.close();}
});

test('fecha y hora usan controles específicos y el formulario expandido permite llegar a confirmar',async()=>{
 const f=await fixture({clubRole:'admin'});
 try {
  const {page}=f;await page.goto(`${origin}/create-call-up`);
  assert.equal(await page.getByLabel('Fecha (AAAA-MM-DD)',{exact:true}).getAttribute('type'),'date');
  assert.equal(await page.getByLabel('Hora de convocatoria (HH:mm)',{exact:true}).getAttribute('type'),'time');
  await page.getByLabel('Habilitar valoración de jugadores',{exact:true}).click();
  await page.getByLabel('Hora de finalización (HH:mm)',{exact:true}).fill('23:50');
  await page.getByRole('button',{name:'Revisar convocatoria',exact:true}).scrollIntoViewIfNeeded();
  assert.ok(await page.getByRole('button',{name:'Revisar convocatoria',exact:true}).isVisible());
 } finally {await f.close();}
});

test('aviso de admisión actualiza clubes y abre el admitido; otra cuenta o club revocado no entra',async()=>{
 const user='00000000-0000-4000-8000-000000000901';
 const club='00000000-0000-4000-8000-000000000903';
 for(const mode of ['accepted','other-account','revoked']) {
  const f=await fixture({clubRole:'player'});
  try {
   const targetClub=mode==='revoked'?'00000000-0000-4000-8000-000000000999':club;
   const targetUser=mode==='other-account'?'00000000-0000-4000-8000-000000000998':user;
   await f.page.goto(`${origin}/notification?admission=1&club=${targetClub}&user=${targetUser}`);
   if(mode==='accepted') {await f.page.waitForURL('**/home');await f.page.getByRole('button',{name:'Ver plantilla',exact:true}).waitFor();}
   else await f.page.getByText(mode==='other-account'?'Este aviso pertenece a otra cuenta. Inicia sesión con la cuenta admitida.':'No se pudo comprobar el acceso al club. Actualiza tus clubes o consulta con un capitán.',{exact:true}).waitFor();
   assert.equal(f.requests.some(r=>r.endpoint==='respond_to_call_up'),false);
  } finally {await f.close();}
 }
});

test('actualizar plantilla muestra un alta remota sin salir del club ni reiniciar el filtro',async()=>{
 const f=await fixture({clubRole:'player'});
 try {
  const {page}=f;await page.goto(`${origin}/roster`);
  await page.getByText('EA-Player_9',{exact:true}).first().waitFor();
  await page.getByRole('button',{name:'Sin registrar',exact:true}).click();
  let reads=0;
  await page.route('**/rest/v1/players?*',async route=>{
   reads++;
   return route.fulfill({json:[{id:'remote-player',club_id:'00000000-0000-4000-8000-000000000903',ea_id:'NuevoDesdeWeb',jersey_number:9,category:'attackers',sort_order:10,user_id:null,is_active:true},{id:'remote-registered',club_id:'00000000-0000-4000-8000-000000000903',ea_id:'RegistradoRemoto',jersey_number:10,category:'attackers',sort_order:11,user_id:'00000000-0000-4000-8000-000000000902',is_active:true}]});
  });
  await page.getByRole('button',{name:'Actualizar plantilla',exact:true}).click();
  await page.getByText('NuevoDesdeWeb',{exact:true}).waitFor();
  assert.ok(reads>0);assert.ok(page.url().endsWith('/roster'));
  assert.equal(await page.getByText('RegistradoRemoto',{exact:true}).count(),0);
 } finally {await f.close();}
});

test('solicitudes recibidas: chip en directo, aprobar sin cambiar de club y conservar solicitudes enviadas',async()=>{
 const f=await fixture({clubRole:'admin',pendingJoinRequests:true});
 try{
  f.joinRequests.push({id:'00000000-0000-4000-8000-000000000923',club_id:'00000000-0000-4000-8000-000000000999',user_id:'00000000-0000-4000-8000-000000000901',club_name_snapshot:'Otro club solicitado',status:'pending',created_at:new Date().toISOString()});
  const {page}=f;await page.goto(`${origin}/clubs`);
  await page.getByRole('button',{name:'Mis solicitudes, 1 pendientes de revisión',exact:true}).waitFor();
  const next={...f.joinRequests[0],id:'00000000-0000-4000-8000-000000000922',user_id:'00000000-0000-4000-8000-000000000925',profiles:{username:'OtraSolicitud'}};
  f.joinRequests.push(next);f.emitRequest('INSERT',next);
  const badge=page.getByRole('button',{name:'Mis solicitudes, 2 pendientes de revisión',exact:true});
  await badge.screenshot({path:'test-results/join-request-badge.png'});
  await badge.click();
  await page.getByText('Solicitante',{exact:true}).waitFor();await page.getByText('OtraSolicitud',{exact:true}).waitFor();
  await page.getByText('Solicitudes que he enviado',{exact:true}).waitFor();
  await page.getByText('Otro club solicitado',{exact:true}).waitFor();
  await page.getByRole('button',{name:'Aprobar',exact:true}).first().click();
  await page.getByText('Solicitud aprobada. El usuario ya puede acceder al club.',{exact:true}).waitFor();
  await page.getByText('Solicitante',{exact:true}).waitFor({state:'hidden'});
  assert.equal(f.requests.find(r=>r.endpoint==='review_join_request').body.p_approve,true);
  next.status='rejected';f.emitRequest('UPDATE',next);
  await page.getByText('No hay solicitudes pendientes.',{exact:true}).waitFor();
  await page.goto(`${origin}/clubs`);
  await page.getByRole('button',{name:'Mis solicitudes',exact:true}).waitFor();
 }finally{await f.close();}
});

test('solicitudes: jugador no muestra pendientes de otros y al tocar push solo capitán destinatario entra a revisión',async()=>{
 const club='00000000-0000-4000-8000-000000000903',user='00000000-0000-4000-8000-000000000901';
 for(const mode of ['captain','player','wrong-account']){
  const f=await fixture({clubRole:mode==='player'?'player':'admin',pendingJoinRequests:true});
  try{
   if(mode==='player'){
    await f.page.goto(`${origin}/clubs`);await f.page.getByRole('button',{name:'Mis solicitudes',exact:true}).click();
    await f.page.getByText('No tienes solicitudes.',{exact:true}).waitFor();assert.equal(await f.page.getByText('Solicitante',{exact:true}).count(),0);
   }
   await f.page.goto(`${origin}/notification?requests=1&club=${club}&user=${mode==='wrong-account'?'00000000-0000-4000-8000-000000000998':user}`);
   if(mode==='captain'){await f.page.waitForURL('**/join-requests');await f.page.getByText('Solicitante',{exact:true}).waitFor();}
   else await f.page.getByText(mode==='player'?'Ya no tienes permisos para revisar las solicitudes de este club.':'Este aviso pertenece a otra cuenta. Inicia sesión con la cuenta destinataria.',{exact:true}).waitFor();
   assert.equal(f.requests.some(r=>r.endpoint==='review_join_request'),false);
  }finally{await f.close();}
 }
});


test('desactivar valoraciones conserva la finalización y no envía una hora de valoración',async()=>{
 const f=await fixture({clubRole:'admin'});
 try {
  const {page}=f;await page.goto(`${origin}/create-call-up`);
  await page.getByLabel('Fecha (AAAA-MM-DD)',{exact:true}).fill('2038-01-12');
  await page.getByRole('switch',{name:'Habilitar valoración de jugadores',exact:true}).click();
  assert.equal(await page.getByLabel('Hora de finalización (HH:mm)',{exact:true}).inputValue(),'00:00');
  await page.getByRole('button',{name:'Revisar convocatoria',exact:true}).click();
  await page.getByRole('button',{name:'Crear convocatoria',exact:true}).click();
  await page.waitForURL('**/call-up*');
  const request=f.requests.find(r=>r.endpoint==='create_call_up_with_end');
  assert.equal(request.body.p_ends_at,'2038-01-13T00:00:00.000Z');
  assert.equal(request.body.p_ratings_enabled,false);
  assert.ok(!('p_evaluation_at' in request.body));
 } finally {await f.close();}
});


test('rendimiento solo ofrece valorar convocatorias finalizadas, incluso si el servidor devuelve una activa',async()=>{
 for(const future of [true,false]){
  const f=await fixture({clubRole:'admin',performance:true,ratingFuture:future});
  try{
   await f.page.goto(`${origin}/performance`);
   await f.page.getByText('Cargando valoraciones…',{exact:true}).waitFor({state:'hidden'});
   if(future){
    await f.page.getByText('No hay convocatorias dentro del plazo de valoración de 24 horas.',{exact:true}).waitFor();
    assert.equal(await f.page.getByRole('button',{name:/^Valorar convocatoria del /}).count(),0);
   }else{
    await f.page.getByRole('button',{name:/^Valorar convocatoria del /}).waitFor();
   }
  }finally{await f.close();}
 }
});

test('valoración de 24 horas: solo una convocatoria, las vencidas se ocultan y un enlace antiguo no permite guardar',async()=>{
 for(const age of [1,25]) {
  const f=await fixture({clubRole:'admin',performance:true,ratingAgeHours:age,multipleRatingCalls:true});
  try {
   await f.page.goto(`${origin}/performance`);
   if(age===1) await f.page.getByRole('button',{name:/^Valorar convocatoria del /}).first().waitFor();
   else await f.page.getByText('No hay convocatorias dentro del plazo de valoración de 24 horas.',{exact:true}).waitFor();
   assert.equal(await f.page.getByRole('button',{name:/^Valorar convocatoria del /}).count(),age===1?1:0);
   if(age===25) {
    await f.page.goto(`${origin}/call-up-ratings?id=00000000-0000-4000-8000-000000000906`);
    await f.page.getByText('Solo puedes valorar la última convocatoria finalizada durante las 24 horas siguientes a su finalización.',{exact:true}).waitFor();
    assert.equal(await ratingRadio(f.page,'EA-Player_9','0').isDisabled(),true);
    assert.equal(await f.page.getByRole('button',{name:'Guardar valoraciones',exact:true}).isDisabled(),true);
    assert.equal(f.requests.some(r=>r.endpoint==='save_my_player_ratings'),false);
   }
  } finally {await f.close();}
 }
});

test('el editor abierto desactiva las notas al vencer las 24 horas sin tener que salir de la pantalla',async()=>{
 const f=await fixture({clubRole:'admin',performance:true,ratingAgeHours:23.99});
 try {
  await f.page.clock.install({time:new Date()});
  await f.page.goto(`${origin}/call-up-ratings?id=00000000-0000-4000-8000-000000000906`);
  const choice=ratingRadio(f.page,'EA-Player_9','8');await choice.waitFor();
  await choice.click();assert.equal(await f.page.getByRole('button',{name:'Guardar valoraciones',exact:true}).isEnabled(),true);
  await f.page.clock.fastForward(60000);
  await f.page.getByText('Solo puedes valorar la última convocatoria finalizada durante las 24 horas siguientes a su finalización.',{exact:true}).waitFor();
  assert.equal(await choice.isDisabled(),true);assert.equal(await f.page.getByRole('button',{name:'Guardar valoraciones',exact:true}).isDisabled(),true);
  assert.equal(f.requests.some(r=>r.endpoint==='save_my_player_ratings'),false);
 } finally {await f.close();}
});

test('aviso de valoración lleva al editor de la finalizada y comprueba capitán y cuenta destinataria',async()=>{
 const club='00000000-0000-4000-8000-000000000903',user='00000000-0000-4000-8000-000000000901',call='00000000-0000-4000-8000-000000000906';
 for(const mode of ['captain','player','wrong-account']) {
  const f=await fixture({clubRole:mode==='player'?'player':'admin',performance:true});
  try {
   await f.page.goto(`${origin}/notification?rating=1&club=${club}&call=${call}&user=${mode==='wrong-account'?'00000000-0000-4000-8000-000000000998':user}`);
   if(mode==='captain') {await f.page.waitForURL('**/call-up-ratings?*');await f.page.getByRole('button',{name:'Guardar valoraciones',exact:true}).waitFor();}
   else await f.page.getByText(mode==='player'?'Solo los capitanes de este club pueden gestionar las valoraciones.':'Este aviso pertenece a otra cuenta. Inicia sesión con la cuenta destinataria.',{exact:true}).waitFor();
   assert.equal(f.requests.some(r=>['respond_to_call_up','save_my_player_ratings'].includes(r.endpoint)),false);
  } finally {await f.close();}
 }
});


test('el menú del ID se abre junto al identificador, se cierra al tocar fuera y permite cerrar sesión desde el club', async () => {
 for (const width of [320, 390]) {
  const f = await fixture({clubRole:'admin'});
  try {
   await f.page.setViewportSize({width,height:844});
   await f.page.goto(`${origin}/home`);
   const trigger = f.page.getByRole('button',{name:'Sesión iniciada como EA-Player_9',exact:true});
   await trigger.click();
   const menu = f.page.getByRole('menu'); await menu.waitFor();
   const badgeBounds = await trigger.boundingBox(), menuBounds = await menu.boundingBox();
   assert.ok(menuBounds.y >= badgeBounds.y + badgeBounds.height);
   assert.ok(menuBounds.x >= 0 && menuBounds.x + menuBounds.width <= width);
   if (width === 390) await f.page.screenshot({path:'test-results/session-menu.png', animations:'disabled'});
   for (const dismiss of ['outside', 'escape']) {
    await f.page.getByRole('dialog').waitFor();
    await menu.evaluate(element => {
     window.sessionMenuFrames = [];
     const sample = () => {
      if (!element.isConnected) return;
      const { x, y } = element.getBoundingClientRect();
      window.sessionMenuFrames.push({ x, y });
      requestAnimationFrame(sample);
     };
     sample();
    });
    if (dismiss === 'outside') await f.page.getByRole('button',{name:'Cerrar',exact:true}).click({position:{x:8,y:500}});
    else await f.page.keyboard.press('Escape');
    await menu.waitFor({state:'detached'});
    const frames = await f.page.evaluate(() => window.sessionMenuFrames);
    assert.ok(frames.length > 1, 'se comprueba también la animación de salida');
    assert.ok(frames.every(frame => Math.abs(frame.x - menuBounds.x) < 1 && Math.abs(frame.y - menuBounds.y) < 1), `el menú conserva su posición al cerrar (${dismiss}, ${width}px)`);
    await trigger.click();
    await menu.waitFor();
   }
   await f.page.getByRole('menuitem',{name:'Cerrar sesión',exact:true}).click();
   await f.page.waitForURL(origin + '/');
   await f.page.getByRole('button',{name:'Iniciar sesión',exact:true}).waitFor();
   assert.deepEqual(f.requests.filter(r=>r.endpoint==='logout').map(r=>r.scope),['local']);
   // No reload: the native failure left an invisible menu over these buttons.
   assert.equal(await f.page.getByRole('menu').count(),0);
   await f.page.getByRole('button',{name:'Crear una cuenta',exact:true}).click();
   await f.page.waitForURL('**/register');
   await f.page.getByRole('button',{name:'Ya tengo una cuenta',exact:true}).click();
   await f.page.waitForURL('**/login');
   await f.page.getByLabel('ID de EA',{exact:true}).fill('EA-Player_9');
   await f.page.getByLabel('Contraseña',{exact:true}).fill('Review-test-password');
   await f.page.getByRole('button',{name:'Iniciar sesión',exact:true}).click();
   await f.page.waitForURL(/\/(clubs|home)(\?|$)/);
   assert.equal(f.requests.filter(r=>r.endpoint==='token').length,1,'buttons and authentication work again in the same app session');
   await f.page.goto(`${origin}/home`);
   await f.page.getByRole('button',{name:'Sesión iniciada como EA-Player_9',exact:true}).click();
   await f.page.getByRole('menuitem',{name:'Cerrar sesión',exact:true}).click();
   await f.page.waitForURL(origin+'/');
   assert.equal(f.requests.filter(r=>r.endpoint==='logout').length,2,'repeated sign-in/sign-out does not retain a blocking modal');
   await f.page.reload();
   await f.page.goto(`${origin}/home`);
   await f.page.waitForURL('**/login');
  } finally { await f.close(); }
 }
});

test('cerrar sesión desde clubes termina correctamente aunque la revocación remota devuelva un error tras borrar la sesión local', async () => {
 const f = await fixture({clubRole:'admin',logoutFailure:true});
 try {
  await f.page.goto(`${origin}/clubs`);
  await f.page.getByRole('button',{name:'Cerrar sesión',exact:true}).click();
  await f.page.waitForURL(origin + '/');
  await f.page.getByRole('button',{name:'Iniciar sesión',exact:true}).waitFor();
  assert.deepEqual(f.requests.filter(r=>r.endpoint==='logout').map(r=>r.scope),['local']);
  await f.page.reload();
  assert.equal(await f.page.getByText('ID: EA-Player_9',{exact:true}).count(),0);
 } finally { await f.close(); }
});


for(const [language,toggle,review,create,days] of [
 ['es','Repetir convocatoria cada semana','Revisar convocatoria','Crear convocatoria',['lunes','miércoles','viernes']],
 ['en','Repeat call-up every week','Review call-up','Create call-up',['Monday','Wednesday','Friday']],
 ['de','Spieltermin jede Woche wiederholen','Überprüfungsanruf','Aufgebot erstellen',['Montag','Mittwoch','Freitag']],
 ['fr','Répéter la convocation chaque semaine','Revoir la convocation','Créer une convocation',['lundi','mercredi','vendredi']],
 ['it','Ripeti la convocazione ogni settimana','Rivedi convocazione','Crea convocazione',['lunedì','mercoledì','venerdì']],
 ['pt','Repetir a convocatória todas as semanas','Rever convocatória','Criar convocatória',['segunda-feira','quarta-feira','sexta-feira']],
])test(`weekly recurrence selection and submission in ${language}`,async()=>{
 const f=await fixture({clubRole:'admin',profileLanguage:language});
 try{
  const {page}=f;await page.goto(origin+'/create-call-up');
  await page.getByRole('switch',{name:toggle,exact:true}).click();
  await page.setViewportSize({width:320,height:844});
  const boxes=page.getByRole('checkbox');assert.equal(await boxes.count(),7);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  for(const box of await boxes.all())if(await box.isChecked()) await box.click();
  for(const name of days)await page.getByRole('checkbox',{name,exact:true}).click();
  await page.locator('input[type="date"]').fill('2038-01-11');
  await page.getByRole('button',{name:review,exact:true}).click();
  await page.getByRole('button',{name:create,exact:true}).click();await page.waitForURL('**/call-up*');
  const request=f.requests.find(r=>r.endpoint==='create_recurring_call_up');assert.deepEqual(request.body.p_weekdays,[1,3,5]);assert.equal(request.body.p_start_time,'21:50');assert.equal(request.body.p_end_time,'00:00');assert.equal(f.requests.some(r=>r.endpoint==='create_call_up_with_end'),false);
 }finally{await f.close();}
});
test('weekly recurrence explains a shifted date before creating its first occurrence',async()=>{
 const f=await fixture({clubRole:'admin'});
 try {
  const {page}=f;await page.goto(origin+'/create-call-up');
  await page.getByRole('switch',{name:'Repetir convocatoria cada semana',exact:true}).click();
  for(const box of await page.getByRole('checkbox').all())if(await box.isChecked()) await box.click();
  await page.getByRole('checkbox',{name:'lunes',exact:true}).click();
  const date=page.locator('input[type="date"]');
  await date.fill('2038-01-10');
  const warning='La fecha elegida no coincide con los días de repetición. La primera convocatoria será el lunes, 11 de enero de 2038.';
  await page.getByText(warning,{exact:true}).waitFor();
  const review=page.getByRole('button',{name:'Revisar convocatoria',exact:true});
  await review.click();
  await page.getByText(/Inicio de la sesión: lunes, 11 de enero de 2038/).waitFor();
  await page.getByRole('button',{name:'Cancelar',exact:true}).click();
  assert.equal(await date.inputValue(),'2038-01-10');
  assert.equal(f.requests.some(r=>r.endpoint==='create_recurring_call_up'),false);
  await review.click();
  await page.getByRole('button',{name:'Crear para el lunes, 11 de enero de 2038',exact:true}).click();
  await page.waitForURL('**/call-up*');
  assert.equal(f.requests.find(r=>r.endpoint==='create_recurring_call_up').body.p_first_date,'2038-01-11');
 } finally {await f.close();}
});
test('captain can stop recurrence without deleting existing call-ups',async()=>{
 const f=await fixture({clubRole:'admin'});
 try{
  const {page}=f;await page.goto(origin+'/create-call-up');await page.getByRole('switch',{name:'Repetir convocatoria cada semana',exact:true}).click();const monday=page.getByRole('checkbox',{name:'lunes',exact:true});if(!await monday.isChecked())await monday.click();await page.locator('input[type="date"]').fill('2038-01-11');await page.getByRole('button',{name:'Revisar convocatoria',exact:true}).click();await page.getByRole('button',{name:'Crear convocatoria',exact:true}).click();await page.waitForURL('**/call-up*');
  await page.goto(origin+'/recurring-call-ups');await page.getByRole('button',{name:'Detener repetición',exact:true}).click();await page.getByRole('button',{name:'Detener repetición',exact:true}).last().click();await page.getByText('No hay una repetición semanal activa.',{exact:true}).waitFor();assert.equal(f.requests.filter(r=>r.endpoint==='stop_recurring_call_up').length,1);assert.equal(f.requests.some(r=>r.endpoint==='delete_cancelled_call_up'),false);
 }finally{await f.close();}
});


test('adding a trial accepts a phone copied from WhatsApp with invisible formatting',async()=>{
 const f=await fixture({clubRole:'admin'});
 try{
  const {page}=f;await page.goto(origin+'/trials/new');
  await page.getByLabel('Nombre de la prueba',{exact:true}).fill('Prueba pegada');
  await page.getByLabel('Teléfono de la prueba (solo capitanes, opcional)',{exact:true}).fill('\u202a+34 612 34 56 78\u202c');
  await page.getByRole('button',{name:'Guardar prueba',exact:true}).click();
  await page.waitForURL('**/roster');
  const request=f.requests.find(r=>r.endpoint==='save_scheduled_club_trial');assert.equal(request.body.p_phone,'+34612345678');
  await page.getByRole('button',{name:'WhatsApp de Prueba pegada',exact:true,disabled:false}).waitFor();
 }finally{await f.close();}
});


test('captain shares a clickable public HTTPS invitation with the token in its fragment',async()=>{
 const f=await fixture({clubRole:'admin'});
 try{
  const {page}=f;await page.goto(origin+'/invitations');await page.getByRole('button',{name:'Generar invitación',exact:true}).click();
  const navigation=await page.context().newCDPSession(page);await navigation.send('Page.enable');let sharedInvitation;navigation.on('Page.frameRequestedNavigation',event=>{if(event.url.startsWith('https://wa.me/'))sharedInvitation=event.url;});await page.route('https://wa.me/**',route=>route.abort());
  await page.getByRole('button',{name:'Abrir WhatsApp',exact:true}).click({noWaitAfter:true});await assert.doesNotReject(async()=>{for(let i=0;i<50&&!sharedInvitation;i++)await new Promise(resolve=>setTimeout(resolve,20));assert.ok(sharedInvitation);});
  const share=sharedInvitation;const text=new URL(share).searchParams.get('text');const address=text.match(/https:\/\/[^\s]+/)[0];const url=new URL(address);
  assert.equal(url.origin,'https://convosquad.com');assert.equal(url.pathname,'/invite');assert.equal(url.searchParams.get('token'),null);assert.equal(new URLSearchParams(url.hash.slice(1)).get('token'),'a'.repeat(64));
 }finally{await f.close();}
});
test('public invitation offers app downloads without installation and survives login-page reload',async()=>{
 const f=await fixture();
 try{
  const {page}=f;const token='a'.repeat(64),club='00000000-0000-4000-8000-000000000903';
  await page.goto(origin+'/invite?club='+club+'#token='+token);
  await page.getByRole('button',{name:'Descargar en App Store',exact:true}).waitFor();await page.getByRole('button',{name:'Descargar en Google Play',exact:true}).waitFor();
  await page.evaluate(()=>{window.open=url=>{window.__nativeInvite=String(url);return null;};});
  await page.getByRole('button',{name:'Abrir invitación en la app',exact:true}).click();await page.waitForFunction(()=>Boolean(window.__nativeInvite));
  const app=new URL(await page.evaluate(()=>window.__nativeInvite));assert.equal(app.protocol,'convosquad:');assert.equal(app.searchParams.get('token'),token);
  assert.equal(f.requests.some(r=>r.endpoint==='redeem_club_invitation'),false);
  await page.getByRole('button',{name:'Continuar en el navegador',exact:true}).click();await page.waitForURL('**/login');await page.reload();
  await page.getByLabel('ID de EA',{exact:true}).fill('EA-Player_9');await page.getByLabel('Contraseña',{exact:true}).fill('test-only-password');await page.getByRole('button',{name:'Iniciar sesión',exact:true}).click();
  await page.waitForURL('**/invite');await page.getByRole('button',{name:'Aceptar invitación',exact:true}).click();
  await page.getByText('La invitación no es válida, ha caducado, está revocada o se han agotado sus usos. Solicita un enlace nuevo.',{exact:true}).waitFor();
  assert.equal(f.requests.find(r=>r.endpoint==='redeem_club_invitation').body.p_token,token);
  await page.getByRole('button',{name:'Cancelar',exact:true}).click();assert.equal(await page.evaluate(()=>sessionStorage.getItem('convosquad:pending-invite')),null);
 }finally{await f.close();}
});
test('public invitation keeps its context through registration without joining automatically',async()=>{
 const f=await fixture();
 try{
  const {page}=f;await page.goto(origin+'/invite?club=00000000-0000-4000-8000-000000000903#token='+'a'.repeat(64));
  await page.getByRole('button',{name:'Crear cuenta para unirme',exact:true}).click();await page.waitForURL('**/register');await page.reload();
  await page.getByLabel('ID de EA',{exact:true}).fill('EA-Player_9');await page.getByLabel('Contraseña',{exact:true}).fill('test-only-password');await page.getByRole('button',{name:'Crear cuenta',exact:true}).click();
  await page.waitForURL('**/invite');await page.getByRole('button',{name:'Aceptar invitación',exact:true}).waitFor();assert.equal(f.requests.some(r=>r.endpoint==='redeem_club_invitation'),false);
 }finally{await f.close();}
});


test('correct EA ID from the identity menu preserves the account and refreshes the displayed login',async()=>{
 const f=await fixture({clubRole:'player',renameAccount:true});try{
  const p=f.page;await p.goto(origin+'/home');await p.getByRole('button',{name:'Sesión iniciada como EA-Player_9',exact:true}).click();await p.getByRole('menuitem',{name:'Cambiar mi ID de EA',exact:true}).click();await p.waitForURL('**/change-ea-id');
  await p.getByLabel('Nuevo ID de EA',{exact:true}).fill('Correct_Player');await p.getByLabel('Contraseña actual',{exact:true}).fill('fixture-password');await p.getByRole('button',{name:'Guardar nuevo ID',exact:true}).click();
  await p.getByText('ID actualizado a Correct_Player. A partir de ahora, inicia sesión con este ID y tu contraseña habitual.',{exact:true}).waitFor();await p.getByRole('button',{name:'Volver',exact:true}).click();await p.waitForURL('**/home');await p.getByRole('button',{name:'Sesión iniciada como Correct_Player',exact:true}).waitFor();
  const session=await p.evaluate(()=>JSON.parse(localStorage.getItem('sb-auth-auth-token')));assert.equal(session.user.id,'00000000-0000-4000-8000-000000000901');assert.equal(session.user.email,'ea.correct_player@accounts.convosquad.invalid');assert.equal(JSON.stringify(session).includes('fixture-password'),false);assert.equal(f.requests.filter(r=>r.endpoint==='change_my_ea_id').length,1);
 }finally{await f.close();}
});
test('taken EA ID shows a safe error, clears the password and keeps the original account name',async()=>{
 const f=await fixture({clubRole:'player',renameAccount:true,renameError:'P4102'});try{
  const p=f.page;await p.goto(origin+'/change-ea-id');await p.getByLabel('Nuevo ID de EA',{exact:true}).fill('Taken_Player');await p.getByLabel('Contraseña actual',{exact:true}).fill('fixture-password');await p.getByRole('button',{name:'Guardar nuevo ID',exact:true}).click();await p.getByText('Este ID de EA ya está registrado. Elige otro.',{exact:true}).waitFor();assert.equal(await p.getByLabel('Contraseña actual',{exact:true}).inputValue(),'');assert.equal(await p.getByLabel('ID de EA actual',{exact:true}).inputValue(),'EA-Player_9');assert.equal((await p.locator('body').innerText()).includes('Private backend detail'),false);
 }finally{await f.close();}
});

for(const[language,label,login]of[['it','Italiano','Accedi'],['pt','Português','Iniciar sessão']])test(`language picker supports ${language} on a small screen and keeps the guest preference after reload`,async()=>{
 const f=await fixture();try{const p=f.page;await p.setViewportSize({width:320,height:568});await p.goto(origin+'/login');await p.getByRole('button',{name:'Cambiar idioma',exact:true}).click();assert.equal(await p.getByRole('radio').count(),6);await p.getByRole('radio',{name:label,exact:true}).click();await p.getByRole('button',{name:login,exact:true}).waitFor();await p.reload();await p.getByRole('button',{name:login,exact:true}).waitFor();assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);assert.equal(f.requests.some(r=>r.endpoint==='set_preferred_language'),false);}finally{await f.close();}
});

test('home rating card identifies the eligible call by its club-local start date and opens it for captains without Premium',async()=>{
 const f=await fixture({clubRole:'admin',performance:true});
 try {
  const p=f.page;
  await p.setViewportSize({width:320,height:640});
  const now=Date.parse('2026-12-02T00:30:00Z');
  await p.clock.install({time:now});
  Object.assign(f.ratingCall,{
    starts_at:'2026-12-01T22:50:00Z',ends_at:'2026-12-02T00:25:00Z',evaluation_at:'2026-12-02T00:25:00Z',
    local_date:'2026-12-01',timezone:'Europe/Madrid',
  });
  const next={id:'00000000-0000-4000-8000-000000000910',club_id:'00000000-0000-4000-8000-000000000903',starts_at:new Date(now+3600000).toISOString(),
    ends_at:new Date(now+7200000).toISOString(),local_date:new Date(now+3600000).toISOString().slice(0,10),timezone:'UTC',status:'open',closes_at:null};
  await p.route('**/rest/v1/call_ups?*',route=>new URL(route.request().url()).searchParams.has('ends_at')
    ? route.fulfill({json:[next]}) : route.fallback());
  for(const endpoint of ['read_my_player_ratings','read_call_up_rating_averages'])await p.route('**/rest/v1/rpc/'+endpoint,route=>route.fulfill({json:[]}));
  await p.goto(origin+'/home');
  await p.getByRole('button',{name:'Ver convocatoria',exact:true}).waitFor();
  await p.getByText('Valoración de jugadores',{exact:true}).waitFor();
  await p.getByText('Convocatoria · martes, 1 de diciembre de 2026, 23:50',{exact:true}).waitFor();
  await p.getByText('Aún estás a tiempo de valorar a tus jugadores.',{exact:true}).waitFor();
  assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  await p.getByRole('button',{name:'Valorar jugadores',exact:true}).click();
  await p.waitForURL('**/call-up-ratings?*');
  assert.equal(new URL(p.url()).searchParams.get('id'),'00000000-0000-4000-8000-000000000906');
  await p.getByRole('button',{name:'Guardar valoraciones',exact:true}).waitFor();
 } finally {await f.close();}
});

test('home player rating card is unavailable to members and expires for captains',async()=>{
 const member=await fixture({clubRole:'player',performance:true,ratingsVisibility:'members'});
 try {
  await member.page.goto(origin+'/home');
  await member.page.getByRole('button',{name:'Ver plantilla',exact:true}).waitFor();
  assert.equal(await member.page.getByRole('button',{name:'Valorar jugadores',exact:true}).count(),0);
  assert.equal(await member.page.getByText('Aún estás a tiempo de valorar a tus jugadores.',{exact:true}).count(),0);
  assert.equal(member.requests.some(request=>request.endpoint==='list_rating_call_ups'),false);
 } finally {await member.close();}
 const f=await fixture({clubRole:'admin',performance:true,ratingAgeHours:23.99});
 try {
  const p=f.page;
  await p.clock.install({time:new Date()});
  await p.route('**/rest/v1/call_ups?*',route=>new URL(route.request().url()).searchParams.has('ends_at')
    ? route.fulfill({json:[]}) : route.fallback());
  await p.goto(origin+'/home');
  const shortcut=p.getByRole('button',{name:'Valorar jugadores',exact:true});
  await shortcut.waitFor();
  await p.clock.fastForward(38000);
  await shortcut.waitFor({state:'hidden'});
  assert.equal(await p.getByText('Valoración de jugadores',{exact:true}).count(),0);
 } finally {await f.close();}
});

test('home rating card stays mounted and clickable during a delayed background roster poll',async()=>{
 const f=await fixture({clubRole:'admin',performance:true,missingOwnPlayer:true});let release;let hold=false;let entered;
 const gate=new Promise(resolve=>{release=resolve;});const waiting=new Promise(resolve=>{entered=resolve;});
 try{
  const p=f.page;await p.clock.install({time:new Date()});
  for(const endpoint of ['read_my_player_ratings','read_call_up_rating_averages'])await p.route('**/rest/v1/rpc/'+endpoint,route=>route.fulfill({json:[]}));
  await p.route('**/rest/v1/call_ups?*',async route=>{if(!new URL(route.request().url()).searchParams.has('ends_at'))return route.fallback();if(hold){entered();await gate;}return route.fulfill({json:[]});});
  await p.goto(origin+'/home');const shortcut=p.getByRole('button',{name:'Valorar jugadores',exact:true});await shortcut.waitFor();await p.clock.runFor(500);await shortcut.waitFor();
  const before=await shortcut.boundingBox();
  await shortcut.evaluate(node=>{window.__homeRatingNode=node;window.__homeRatingRemoved=false;window.__homeRatingObserver=new MutationObserver(()=>{if(!node.isConnected)window.__homeRatingRemoved=true;});window.__homeRatingObserver.observe(document.body,{childList:true,subtree:true});});
  f.players.push({id:'refreshed-player',club_id:'00000000-0000-4000-8000-000000000903',user_id:null,ea_id:'New_Player',category:'midfielders',sort_order:2,is_active:true});
  hold=true;await p.clock.fastForward(30000);await p.clock.runFor(200);await waiting;
  assert.equal(await shortcut.count(),1,'background polling must not hide the rating shortcut');
  assert.equal(await p.getByText('Cargando datos del vestuario…',{exact:true}).count(),0);assert.equal(await p.getByText('2 jugadores en plantilla',{exact:true}).count(),1);
  assert.equal(await p.evaluate(()=>window.__homeRatingNode.isConnected&&!window.__homeRatingRemoved),true);
  assert.equal(await p.getByText('Aún no cuentas con ficha de jugador en plantilla',{exact:true}).count(),1);
  const during=await shortcut.boundingBox();assert.equal(during.y,before.y,'background polling must not move the shortcut');
  release();await p.clock.runFor(200);await p.getByText('3 jugadores en plantilla',{exact:true}).waitFor();await shortcut.click();await p.waitForURL('**/call-up-ratings?*');await p.getByRole('button',{name:'Guardar valoraciones',exact:true}).waitFor();
 }finally{release();await f.close();}
});
test('home waits for the initial roster before showing the rating card',async()=>{
 const f=await fixture({clubRole:'admin',performance:true});let release,entered;const gate=new Promise(r=>{release=r;});const waiting=new Promise(r=>{entered=r;});
 try{const p=f.page;await p.route('**/rest/v1/call_ups?*',async route=>{if(!new URL(route.request().url()).searchParams.has('ends_at'))return route.fallback();entered();await gate;return route.fulfill({json:[]});});await p.goto(origin+'/home');await waiting;await p.getByText('Cargando datos del vestuario…',{exact:true}).waitFor();assert.equal(await p.getByRole('button',{name:'Valorar jugadores',exact:true}).count(),0);release();await p.getByRole('button',{name:'Valorar jugadores',exact:true}).waitFor();
 }finally{release();await f.close();}
});

for(const [profileLanguage,title,prompt,action] of [
 ['en','Player ratings','There’s still time to rate your players.','Rate players'],
 ['de','Spielerbewertungen','Du kannst deine Spieler noch bewerten.','Spieler bewerten'],
 ['fr','Évaluation des joueurs','Tu peux encore évaluer tes joueurs.','Évaluer les joueurs'],
 ['it','Valutazione dei giocatori','Sei ancora in tempo per valutare i tuoi giocatori.','Valuta i giocatori'],
 ['pt','Avaliação dos jogadores','Ainda vais a tempo de avaliar os teus jogadores.','Avaliar jogadores'],
])test(`home rating card is localized in ${profileLanguage} at mobile width`,async()=>{
 const f=await fixture({clubRole:'admin',performance:true,profileLanguage});
 try{
  const p=f.page;await p.setViewportSize({width:320,height:640});await p.goto(origin+'/home');
  await p.getByText(title,{exact:true}).waitFor();await p.getByText(prompt,{exact:true}).waitFor();
  const button=p.getByRole('button',{name:action,exact:true});
  await button.scrollIntoViewIfNeeded();
  const rect=await button.boundingBox();
  assert.ok(rect.x>=0&&rect.x+rect.width<=320);
  assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
 }finally{await f.close();}
});

test('competitions is the fourth club tab and starts with EA search, not a VPG link field',async()=>{
 const f=await fixture({clubRole:'admin'});
 try{const p=f.page;await p.route('**/rest/v1/rpc/read_club_ea_link',route=>route.fulfill({json:null}));await p.goto(origin+'/competitions');await p.getByRole('button',{name:'Buscar club en EA',exact:true}).waitFor();
 assert.equal(await p.getByRole('tab',{name:'VPG',exact:true}).count(),1);
 assert.equal(await p.getByRole('textbox',{name:'Nombre del club en EA',exact:true}).count(),1);
 assert.equal(await p.getByRole('button',{name:'Consultar equipo',exact:true}).count(),0);
 }finally{await f.close();}
});

test('only captains can link EA; players read the club association without relinking it',async()=>{
 const f=await fixture({clubRole:'player',hasTouch:true});
 let saved=null;
 try{const p=f.page;await p.route('**/rest/v1/rpc/read_club_ea_link',route=>route.fulfill({json:saved}));
 await p.route('**/.netlify/functions/ea-clubs?*',route=>route.fulfill({json:{club:{id:'16306',name:'Wabi Sabi',platform:'common-gen5'},teams:[],incomplete:false}}));
 await p.goto(origin+'/competitions');await p.getByText('Un capitán debe vincular el club de EA. Después todos los miembros podrán ver las competiciones.',{exact:true}).waitFor();
 assert.equal(await p.getByRole('button',{name:'Buscar club en EA',exact:true}).count(),0);
 saved={ea_club_id:'16306',ea_name:'Wabi Sabi',platform:'common-gen5'};
 assert.equal(await p.getByRole('button',{name:'Actualizar',exact:true}).count(),0);
 await swipeTouch(p);await p.getByText('Todavía no encontramos un equipo de VPG con este identificador de EA. Volveremos a comprobarlo al actualizar.',{exact:true}).waitFor();
 await p.getByRole('tab',{name:'Inicio',exact:true}).click();await p.getByText('Club de EA vinculado',{exact:true}).waitFor();
 assert.equal(await p.getByRole('button',{name:'Cambiar club de EA',exact:true}).count(),0);
 assert.equal(await p.getByRole('button',{name:'Desvincular club de EA',exact:true}).count(),0);
 assert.equal(f.requests.some(r=>r.endpoint==='link_club_ea'),false);
 }finally{await f.close();}
});

test('captain explicitly confirms an EA club and the shared link is read back on reload',async()=>{
 const f=await fixture({clubRole:'admin'});let saved=null;const writes=[];
 try{const p=f.page;
 await p.route('**/rest/v1/rpc/read_club_ea_link',route=>route.fulfill({json:saved}));
 await p.route('**/rest/v1/rpc/link_club_ea',route=>{const body=route.request().postDataJSON();writes.push(body);saved={ea_club_id:body.p_ea_club_id,ea_name:body.p_ea_name,platform:body.p_platform};return route.fulfill({json:saved});});
 await p.route('**/.netlify/functions/ea-clubs?*',route=>{const url=new URL(route.request().url());return route.fulfill({json:url.searchParams.has('q')?{clubs:[{id:'16306',name:'Wabi Sabi',platform:'common-gen5',stadium:'Siempre Wabi'}]}:{club:{id:'16306',name:'Wabi Sabi',platform:'common-gen5'},teams:[],incomplete:false}});});
 await p.goto(origin+'/competitions');await p.getByRole('textbox',{name:'Nombre del club en EA',exact:true}).fill('Wabi Sabi');
 await p.getByRole('button',{name:'Buscar club en EA',exact:true}).click();await p.getByRole('button',{name:'Seleccionar este club',exact:true}).click();assert.equal(writes.length,0);
 await p.getByRole('button',{name:'Confirmar vinculación',exact:true}).click();await p.getByRole('tab',{name:'Inicio',exact:true}).click();await p.getByText('ID 16306',{exact:true}).waitFor();
 assert.equal(writes.length,1);assert.equal(writes[0].p_club_id,'00000000-0000-4000-8000-000000000903');assert.equal(writes[0].p_ea_club_id,'16306');
 await p.reload();await p.getByText('Club de EA vinculado',{exact:true}).waitFor();assert.equal(await p.getByRole('textbox',{name:'Nombre del club en EA',exact:true}).count(),0);assert.equal(writes.length,1);
 }finally{await f.close();}
});

test('captain unlinks only after confirmation and returns to EA search without deleting the local club',async()=>{
 const f=await fixture({clubRole:'admin'});let saved={ea_club_id:'16306',ea_name:'Wabi Sabi',platform:'common-gen5'};const writes=[];
 try{const p=f.page;
 await p.route('**/rest/v1/rpc/read_club_ea_link',route=>route.fulfill({json:saved}));
 await p.route('**/rest/v1/rpc/unlink_club_ea',route=>{writes.push(route.request().postDataJSON());saved=null;return route.fulfill({json:true});});
 await p.route('**/.netlify/functions/ea-clubs?*',route=>route.fulfill({json:{club:{id:'16306',name:'Wabi Sabi',platform:'common-gen5',regionCode:'SEU3',stadium:'Siempre Wabi'},teams:[],incomplete:false}}));
 await p.goto(origin+'/competitions');await p.getByRole('tab',{name:'Jornada',exact:true}).waitFor();assert.equal(await p.getByRole('button',{name:'Desvincular club de EA',exact:true}).count(),0);
 await p.goto(origin+'/club-info');await p.getByText('Región de EA: Sur de Europa 3 (SEU3)',{exact:true}).waitFor();
 await p.getByRole('button',{name:'Desvincular club de EA',exact:true}).click();assert.equal(writes.length,0);await p.getByRole('button',{name:'Cancelar',exact:true}).click();assert.equal(writes.length,0);
 await p.getByRole('button',{name:'Desvincular club de EA',exact:true}).click();await p.getByRole('button',{name:'Confirmar desvinculación',exact:true}).click();await p.getByRole('button',{name:'Buscar club en EA',exact:true}).waitFor();
 assert.deepEqual(writes,[{p_club_id:'00000000-0000-4000-8000-000000000903',p_expected_ea_id:'16306'}]);
 await p.reload();await p.getByRole('button',{name:'Buscar club en EA',exact:true}).waitFor();assert.equal(writes.length,1);
 assert.equal(f.requests.some(r=>r.endpoint==='delete_club'),false);
 }finally{await f.close();}
});

test('stale unlink confirmation keeps its original target and cannot silently unlink a replacement',async()=>{
 const f=await fixture({clubRole:'admin'});let saved={ea_club_id:'16306',ea_name:'Wabi Sabi',platform:'common-gen5'};const writes=[];
 try{const p=f.page;
 await p.route('**/rest/v1/rpc/read_club_ea_link',route=>route.fulfill({json:saved}));
 await p.route('**/rest/v1/rpc/unlink_club_ea',route=>{writes.push(route.request().postDataJSON());saved={ea_club_id:'999',ea_name:'Otro equipo',platform:'common-gen5'};return route.fulfill({status:400,json:{code:'P4201',message:'changed'}});});
 await p.route('**/.netlify/functions/ea-clubs?*',route=>route.fulfill({json:{club:{id:saved.ea_club_id,name:saved.ea_name,platform:'common-gen5'},teams:[],incomplete:false}}));
 await p.goto(origin+'/club-info');await p.getByRole('button',{name:'Desvincular club de EA',exact:true}).click();await p.getByRole('button',{name:'Confirmar desvinculación',exact:true}).click();
 await p.getByText('La vinculación cambió. Cancela y comprueba el club vinculado antes de continuar.',{exact:true}).waitFor();
 await p.getByRole('button',{name:'Confirmar desvinculación',exact:true}).click();assert.deepEqual(writes.map(w=>w.p_expected_ea_id),['16306','16306']);assert.equal(saved.ea_club_id,'999');
 await p.getByRole('button',{name:'Cancelar',exact:true}).click();await p.getByText('Otro equipo',{exact:true}).waitFor();
 }finally{await f.close();}
});

test('club history ranks EA players independently of local call-ups and filters friendlies without collecting from the browser',async()=>{
 const f=await fixture({clubRole:'player'});const reads=[];
 try{const p=f.page;await p.route('**/rest/v1/rpc/read_ea_club_history',route=>{
  const body=route.request().postDataJSON();reads.push(body);const old=body.p_ea_club_id==='999';return route.fulfill({json:{eaClubId:old?'999':'16306',since:'2026-11-28T10:00:00Z',totalMatches:2,lastSync:'2026-11-28T11:00:00Z',warning:false,active:!old,sources:[{id:'16306',name:'Wabi Sabi'},{id:'999',name:'Club anterior'}],players:old?[{player_id:'3',name:'Archivo anterior',goals:9,assists:0,matches:1,mvp:1,rating:8}]:[{player_id:'1',name:'EA_A',goals:2,assists:8,matches:2,mvp:1,rating:7.5},{player_id:'2',name:'EA_B',goals:5,assists:1,matches:2,mvp:0,rating:8}],callUps:[{player_id:'local',name:'Local_convocado',calls:3,starts:2,bench:1}],matches:[{id:'1001',type:'friendlyMatch',at:'2026-11-28T10:30:00Z',club:{score:'3'},opponents:[{score:'0',details:{name:'Rival relámpago'}}]}]}});
 });
 await p.goto(origin+'/club-history');await p.getByText('EA_B',{exact:true}).waitFor();
 assert.ok((await p.getByText('EA_B',{exact:true}).boundingBox()).y<(await p.getByText('EA_A',{exact:true}).boundingBox()).y);
 const before=reads.length;await p.getByRole('button',{name:'Asistentes',exact:true}).click();assert.ok((await p.getByText('EA_A',{exact:true}).boundingBox()).y<(await p.getByText('EA_B',{exact:true}).boundingBox()).y);assert.equal(reads.length,before);
 await p.getByText('Local_convocado',{exact:true}).waitFor();await p.getByText('3 convocatorias · 2 como titular · 1 como suplente',{exact:true}).waitFor();
 await p.getByRole('button',{name:'Amistosos',exact:true}).click();await p.getByText('EA_A',{exact:true}).waitFor();assert.equal(reads.at(-1).p_match_type,'friendlyMatch');
 await p.getByRole('button',{name:'Club anterior · 999',exact:true}).click();await p.getByText('Archivo anterior',{exact:true}).waitFor();assert.equal(await p.getByText('EA_A',{exact:true}).count(),0);assert.equal(reads.at(-1).p_ea_club_id,'999');
 await p.setViewportSize({width:320,height:700});assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
 assert.equal(f.requests.some(r=>r.endpoint==='claim_ea_history_sync'||r.endpoint==='record_ea_history_sync'),false);
 }finally{await f.close();}
});

test('cuenta vinculada: el capitán puede cancelar, confirma la revisión exacta y conserva la ficha', async () => {
  const f = await fixture({clubRole:'admin'});
  try {
    const {page} = f;
    await page.goto(origin+'/roster');
    await page.getByRole('button',{name:'Editar Candidate',exact:true}).click();
    const unlink = page.locator('#root').getByRole('button',{name:'Desvincular cuenta',exact:true});
    const confirm = page.getByRole('button',{name:'Desvincular cuenta',exact:true}).last();
    const jersey = page.getByLabel('Dorsal (opcional)',{exact:true});
    await unlink.waitFor();
    await page.getByText('ID de la cuenta vinculada: CuentaDePrueba',{exact:true}).waitFor();
    await jersey.fill('5');
    assert.equal(await unlink.isDisabled(),true);
    await jersey.fill('2');
    await unlink.click();
    await page.getByText(/ID de la cuenta vinculada: CuentaDePrueba\s+Se desvinculará la cuenta de Candidate/).waitFor();
    await page.getByRole('button',{name:'Cancelar',exact:true}).click();
    await page.getByText(/Se desvinculará la cuenta de Candidate/).waitFor({state:'hidden'});
    assert.equal(f.requests.filter(r=>r.endpoint==='unlink_player_account').length,0);
    await unlink.click();
    await page.getByText(/Se desvinculará la cuenta de Candidate/).waitFor();
    await confirm.click();
    await page.getByText('Cuenta desvinculada. La ficha y su historial se conservan.',{exact:true}).waitFor();
    await page.getByRole('button',{name:'Vincular con Candidate',exact:true}).waitFor();
    assert.equal(await page.getByLabel('ID de EA Sports FC',{exact:true}).inputValue(),'Candidate');
    assert.equal(await jersey.inputValue(),'2');
    assert.equal(f.players[1].user_id,null);
    const requests = f.requests.filter(r=>r.endpoint==='unlink_player_account');
    assert.equal(requests.length,1);
    assert.deepEqual(requests[0].body, {
      p_club_id:'00000000-0000-4000-8000-000000000903',
      p_player_id:'player-1',
      p_expected_user_id:'00000000-0000-4000-8000-000000000902',
      p_expected_link_version:'00000000-0000-4000-8000-000000000911',
    });
  } finally { await f.close(); }
});

test('cuenta vinculada: la ficha inactiva sigue inactiva y una confirmación obsoleta se debe repetir', async () => {
  const f = await fixture({clubRole:'admin',inactiveLinkedPlayer:true,staleUnlinkOnce:true});
  try {
    const {page} = f;
    await page.goto(origin+'/inactive-players');
    await page.getByRole('button',{name:'Consultar y reincorporar Candidate',exact:true}).click();
    const unlink = page.locator('#root').getByRole('button',{name:'Desvincular cuenta',exact:true});
    const confirm = page.getByRole('button',{name:'Desvincular cuenta',exact:true}).last();
    await unlink.click();
    await page.getByText(/Se desvinculará la cuenta de Candidate/).waitFor();
    await confirm.click();
    await page.getByText('La vinculación cambió. Comprueba la ficha antes de volver a intentarlo.',{exact:true}).waitFor();
    assert.equal(f.players[1].user_id,'00000000-0000-4000-8000-000000000902');
    await page.getByText(/Se desvinculará la cuenta de Candidate/).waitFor({state:'hidden'});
    await unlink.click();
    await page.getByText(/Se desvinculará la cuenta de Candidate/).waitFor();
    await confirm.click();
    await page.getByText('Cuenta desvinculada. La ficha y su historial se conservan.',{exact:true}).waitFor();
    await page.getByText('Jugador inactivo · no se incluye en nuevas convocatorias.',{exact:true}).waitFor();
    assert.equal(f.players[1].is_active,false);
    assert.deepEqual(f.requests.filter(r=>r.endpoint==='unlink_player_account').map(r=>r.body.p_expected_link_version), [
      '00000000-0000-4000-8000-000000000911', '00000000-0000-4000-8000-000000000912',
    ]);
  } finally { await f.close(); }
});

test('linking from club settings opens the competitions dashboard with the saved EA ID even while VPG is unavailable', async () => {
  const f = await fixture({ clubRole: 'admin', hasTouch: true });
  let saved = null, unavailable = true, release;
  const pending = new Promise(resolve => { release = resolve; });
  const writes = [];
  const sample = JSON.parse(readFileSync('src/features/competitions/example.json', 'utf8'));
  try {
    const p = f.page;
    await p.route('**/rest/v1/rpc/read_club_ea_link', route => route.fulfill({ json: saved }));
    await p.route('**/rest/v1/rpc/link_club_ea', route => {
      const body = route.request().postDataJSON(); writes.push(body);
      saved = { ea_club_id: body.p_ea_club_id, ea_name: body.p_ea_name, platform: body.p_platform };
      return route.fulfill({ json: saved });
    });
    await p.route('**/.netlify/functions/ea-clubs?*', async route => {
      if (new URL(route.request().url()).searchParams.has('q')) return route.fulfill({ json: { clubs: [{ id: '16306', name: 'Wabi Sabi', platform: 'common-gen5' }] } });
      if (unavailable) return route.fulfill({ status: 503, json: { error: 'SOURCE_UNAVAILABLE' } });
      await pending;
      return route.fulfill({ json: { club: { id: '16306', name: 'Wabi Sabi', platform: 'common-gen5' }, teams: [{ slug: sample.team.slug, name: sample.team.name, id: 36786 }], incomplete: false } });
    });
    await p.route('**/.netlify/functions/vpg?*', route => route.fulfill({ json: sample }));
    await p.goto(origin + '/competitions');
    await p.getByRole('button', { name: 'Buscar club en EA', exact: true }).waitFor();
    await p.getByRole('tab', { name: 'Inicio', exact: true }).click();
    await p.getByRole('button',{name:'Abrir menú del club',exact:true}).click();await p.getByRole('button', { name: 'Editar información del club', exact: true }).click();
    await p.getByRole('button', { name: 'Buscar club en EA', exact: true }).click();
    await p.getByRole('button', { name: 'Seleccionar este club', exact: true }).click();
    const confirmButton = p.getByRole('button', { name: 'Confirmar vinculación', exact: true });
    await confirmButton.waitFor();
    assert.equal(await p.getByRole('textbox', { name: 'Nombre del club en EA', exact: true }).count(), 0);
    assert.equal(writes.length, 0);
    const rect = await confirmButton.boundingBox();
    assert.ok(rect.y >= 0 && rect.y + rect.height <= 844, 'confirmation is visible without scrolling the results');
    await confirmButton.click();
    await p.waitForURL('**/competitions');
    await p.getByRole('tab', {name:'Jornada',exact:true}).waitFor();
    assert.equal(writes.length, 1);
    assert.equal(writes[0].p_ea_club_id, '16306');
    await p.getByText('EA está vinculado, pero no se pudo consultar VPG. Tu vinculación se conserva.', { exact: true }).filter({ visible: true }).waitFor();
    assert.equal(await p.getByRole('tab', { name: 'Jornada', exact: true }).count(), 1);
    assert.equal(await p.getByRole('tab', { name: 'VPG', exact: true }).count(), 1);
    assert.equal(await p.getByRole('button', { name: 'Histórico del club', exact: true }).count(), 0);
    assert.equal(await p.getByRole('button', { name: 'Buscar club en EA', exact: true }).count(), 0);
    assert.equal(await p.getByRole('button', { name: 'Desvincular club de EA', exact: true }).count(), 0);
    assert.equal(await p.getByText('No hay partidos en este período', { exact: true }).filter({ visible: true }).count(), 0);
    unavailable = false;
    await p.getByRole('button', { name: 'Reintentar', exact: true }).click();
    await p.getByText('Buscando tus competiciones en VPG…', { exact: true }).filter({ visible: true }).waitFor();
    await p.getByRole('tab', { name: 'Ligas', exact: true }).click();
    release();
    await p.getByRole('button', { name: 'Ver clasificación: CUARTA DIVISION B', exact: true }).waitFor();
    unavailable = true;
    assert.equal(await p.getByRole('button', { name: 'Actualizar', exact: true }).count(), 0);
    await swipeTouch(p);
    await p.getByText('EA está vinculado, pero no se pudo consultar VPG. Tu vinculación se conserva.', { exact: true }).filter({ visible: true }).waitFor();
    await p.getByRole('button', { name: 'Ver clasificación: CUARTA DIVISION B', exact: true }).click();
    await p.getByText('Desliza las estadísticas para ver todas las columnas.', { exact: true }).filter({ visible: true }).waitFor();
    assert.equal(await p.getByRole('button', { name: /^Ver equipo:/ }).count(), 17);
    assert.equal(writes.length, 1, 'reading competitions never relinks the club');
    await p.setViewportSize({ width: 320, height: 700 });
    assert.equal(await p.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
  } finally { release(); await f.close(); }
});

test('EA confirmation cannot leave the dialog or show a linked club until the server acknowledges the ID', async () => {
  const f = await fixture({ clubRole: 'admin' });
  let attempts = 0;
  try {
    const p = f.page;
    await p.route('**/.netlify/functions/ea-clubs?*', route => route.fulfill({ json: { clubs: [{ id: '16306', name: 'Wabi Sabi', platform: 'common-gen5' }] } }));
    await p.route('**/rest/v1/rpc/link_club_ea', route => { attempts++; return route.fulfill({ json: null }); });
    await p.goto(origin + '/competitions');
    await p.getByRole('button', { name: 'Buscar club en EA', exact: true }).click();
    await p.getByRole('button', { name: 'Seleccionar este club', exact: true }).click();
    await p.getByRole('button', { name: 'Confirmar vinculación', exact: true }).click();
    await p.getByText('No se pudo vincular el club. Inténtalo de nuevo.', { exact: true }).waitFor();
    assert.equal(attempts, 1);
    assert.equal(await p.getByRole('textbox', { name: 'Nombre del club en EA', exact: true }).count(), 0);
    assert.equal(await p.getByText('Club de EA vinculado', { exact: true }).count(), 0);
    await p.getByRole('button', { name: 'Cancelar', exact: true }).click();
    await p.getByRole('button', { name: 'Buscar club en EA', exact: true }).waitFor();
  } finally { await f.close(); }
});

test('Hoy muestra todos los partidos del club de ese día, incluidos los ya disputados', async () => {
  const f=await fixture({clubRole:'player'});
  const sample=JSON.parse(readFileSync('src/features/competitions/example.json','utf8'));
  const [m]=sample.matches;
  const match=(id, date, status, away, league)=>({...m,id,date,status,away,league,awaySlug:`rival-${id}`,homeScore:status==='complete'?2:null,awayScore:status==='complete'?1:null});
  sample.matches=[
    match(4,'2026-11-30T22:40:00Z','scheduled','Rival tarde hoy','Liga B'),
    match(5,'2026-12-01T17:00:00Z','scheduled','Rival de mañana','Liga B'),
    match(2,'2026-11-30T18:00:00Z','complete','Rival ya jugado','Liga A'),
    match(3,'2026-11-30T19:00:00Z','scheduled','Rival pronto hoy','Liga A'),
  ];
  const logoRoot='https://virtualprogaming.com/cdn-cgi/imagedelivery/cl8ocWLdmZDs72LEaQYaYw/';
  sample.matches[0].awayLogoUrl=logoRoot+'logo-unavailable/smThumb';
  sample.matches[2].awayLogoUrl=logoRoot+'logo-available/smThumb';
  try {
    const p=f.page;
    await p.route(logoRoot+'**',route=>route.request().url().includes('logo-unavailable')
      ? route.fulfill({status:404,body:'not found'}) : route.fulfill({path:path.resolve('assets/images/icon.png'),contentType:'image/png'}));
    await p.clock.install({time:new Date('2026-11-30T18:30:00Z')});
    await p.route('**/rest/v1/rpc/read_club_ea_link',r=>r.fulfill({json:{ea_club_id:'16306',ea_name:'Wabi Sabi',platform:'common-gen5'}}));
    await p.route('**/.netlify/functions/ea-clubs?*',r=>r.fulfill({json:{club:{id:'16306',name:'Wabi Sabi',platform:'common-gen5'},teams:[sample.team],incomplete:false}}));
    await p.route('**/.netlify/functions/vpg?*',r=>r.fulfill({json:sample}));
    await p.goto(origin+'/competitions');
    await p.getByText('Rival tarde hoy',{exact:true}).waitFor();
    const today=await p.getByText(/^Rival (ya jugado|pronto hoy|tarde hoy)$/).allTextContents();
    assert.deepEqual(today,['Rival ya jugado','Rival pronto hoy','Rival tarde hoy']);
    assert.equal(await p.getByText('Rival de mañana',{exact:true}).count(),0);
    assert.equal(await p.getByText('Próximo partido',{exact:true}).count(),0);
    assert.equal(await p.getByText('2 – 1',{exact:true}).count(),1);
    await p.waitForFunction(url=>[...document.images].some(image=>image.src===url && image.naturalWidth>0),logoRoot+'logo-available/smThumb');
    await p.getByText('RT',{exact:true}).waitFor();
    assert.equal(await p.getByRole('tab',{name:'Hoy',exact:true}).getAttribute('aria-selected'),'true');
    await p.getByRole('tab',{name:'Próxima jornada',exact:true}).click();
    await p.getByText('Rival de mañana',{exact:true}).waitFor();
  } finally { await f.close(); }
});

test('Palmarés shows official tournaments and scores without adding them to the EA match count',async()=>{
 const f=await fixture({clubRole:'player'});
 try {
  const p=f.page;
  await p.route('**/rest/v1/rpc/read_ea_club_history', route=>route.fulfill({json:{eaClubId:'16306',since:'2026-11-29T01:47:00Z',totalMatches:2,lastSync:null,warning:false,active:true,sources:[{id:'16306',name:'Wabi Sabi'}],players:[],callUps:[],matches:[]}}));
  await p.route('**/rest/v1/rpc/read_club_tournament_record',route=>{
    assert.equal(route.request().postDataJSON().p_ea_club_id,'16306');
    return route.fulfill({json:{
      vpgHonours:[{id:'quinta-11',name:'Quinta División D',slug:'quinta-division-d',season:11,played:30,points:66}],
      titles:2,tournamentCount:2,officialMatches:3,officialWins:2,officialDraws:0,officialLosses:1,officialGoalsFor:4,officialGoalsAgainst:2,
      archive:{matches:2,scored:2,wins:1,draws:1,losses:0,goalsFor:4,goalsAgainst:2,linked:1},
      playerMatchCoverage:1,officialPlayers:[{id:'7',name:'Jugador de prueba',edition:27,platform:'common-gen5',appearances:1,goals:2,assists:null}],
      tournaments:[
        {id:'1',edition:27,organizer:'DAEMON LEGENDS',name:'Relámpago 1 (26/11)',day:'2026-11-26',placement:1,sourceUrl:'https://transferplay.app/en/organizations/daemon-legends-1/leagues/relampagos-daemon/relampago-1-2611',matches:[{id:'pijadores',opponent:'PIJADORES FC',goalsFor:3,goalsAgainst:1,sourceUrl:'https://transferplay.app/en/matches/190d711c-5322-4231-bd59-186a86a3e76e',linked:true}]},
        {id:'2',edition:27,organizer:'Comunidad AST',name:'Relámpago 7/10',day:'2026-10-07',placement:null,sourceUrl:'https://transferplay.app/en/organizations/comunidad-ast-relampago-y-liga/leagues/relampago-fc27/relampago-710',matches:[]},
      ],
    }});
  });
  await p.setViewportSize({width:320,height:700});
  await p.goto(origin+'/club-history');
  await p.getByText('Títulos verificados: 2 · Torneos registrados: 3',{exact:true}).waitFor();
  await p.getByText('Participación',{exact:true}).waitFor();
  await p.getByText('Quinta División D',{exact:true}).waitFor();
  await p.getByText('VPG España · Temporada 11',{exact:true}).waitFor();
  await p.getByText('30 partidos · 66 puntos',{exact:true}).waitFor();
  await p.getByRole('tab',{name:'Solo títulos',exact:true}).click();
  assert.equal(await p.getByText('Relámpago 7/10',{exact:true}).count(),0);
  await p.getByRole('button',{name:'Ver resultados oficiales: Relámpago 1 (26/11)',exact:true}).click();
  await p.getByText('3–1 · PIJADORES FC',{exact:true}).waitFor();
  await p.getByText('Enlazado con el archivo de EA',{exact:true}).waitFor();
  await p.getByText('Partidos guardados: 2',{exact:true}).waitFor();
  await p.getByText('3 partidos · 2 V · 0 E · 1 D · 4–2 en goles',{exact:true}).waitFor();
  await p.getByText('Estadísticas de EA disponibles en 1 de 3 resultados oficiales.',{exact:true}).waitFor();
  await p.getByText('Jugador de prueba · FC 27',{exact:true}).waitFor();
  await p.getByText('1 partido · 2 goles · — asistencias',{exact:true}).waitFor();
  assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
 } finally {await f.close();}
});

test('club drawer moves admin shortcuts out of Inicio and opens Playoffs from Estadísticas', async () => {
  const f = await fixture({ clubRole: 'admin' });
  const { page } = f;
  try {
    await page.setViewportSize({ width: 320, height: 660 });
    await page.route('**/rest/v1/rpc/read_ea_club_history', route => route.fulfill({ json: {
      eaClubId: '16306', since: '2026-11-29T01:47:00Z', totalMatches: 1, lastSync: '2026-11-29T16:00:00Z', active: true, warning: false,
      sources: [{ id: '16306', name: 'Club de prueba' }], players: [], callUps: [],
      matches: [{ id: 'fixture-playoff', type: 'playoffMatch', at: '2026-11-29T15:30:00Z', club: { score: '5' }, opponents: [{ score: '3', details: { name: 'Rival Playoff' } }] }],
    } }));
    await page.goto(origin + '/home');
    await page.getByRole('button',{name:'Ver plantilla',exact:true}).waitFor();
    assert.equal(await page.getByText('Administrar el club',{exact:true}).count(),0);
    assert.equal(await page.getByRole('button',{name:'Cambiar de club',exact:true}).count(),0);
    const trigger = page.getByRole('button',{name:'Abrir menú del club',exact:true});
    await trigger.click();
    const drawer = page.getByTestId('club-side-menu');
    await drawer.waitFor();
    await drawer.getByRole('button',{name:'Editar información del club',exact:true}).waitFor();
    assert.deepEqual((await drawer.getByRole('button').allTextContents()).filter(Boolean).slice(0,5),[
      'Editar información del club','Capitanes','Historial de convocatorias','Palmarés','Estadísticas de equipo',
    ]);
    assert.equal(await drawer.getByText('Administrar el club',{exact:true}).count(),0);
    const version=drawer.getByText(/^ConvoSquad \d+\.\d+\.\d+(?: \(build42\))? · Web$/);
    await version.waitFor();
    if(process.env.COMMIT_REF==='build42fixture') assert.match(await version.textContent(),/\(build42\)/);
    await drawer.getByRole('button',{name:'Cambiar de club',exact:true}).waitFor();
    await page.waitForFunction(() => document.querySelector('[data-testid="club-side-menu"]')?.getBoundingClientRect().x === 0);
    const box = await drawer.boundingBox();
    assert.equal(box.x,0);
    assert.ok(box.width < 320);
    const footer = await version.boundingBox();
    assert.ok(box.y + box.height - (footer.y + footer.height) <= 20);
    assert.ok(footer.x < box.x + box.width / 2);
    if (process.env.MENU_SCREENSHOT) await page.screenshot({path:process.env.MENU_SCREENSHOT});
    await page.keyboard.press('Escape');
    await drawer.waitFor({state:'hidden'});
    await trigger.click();
    await drawer.getByRole('button',{name:'Estadísticas de equipo',exact:true}).click();
    await page.waitForURL('**/club-history?*');
    await drawer.waitFor({state:'hidden'});
    const matchesTab=page.getByRole('tab',{name:'Partidos',exact:true});
    await matchesTab.waitFor();
    assert.equal(await matchesTab.getAttribute('aria-selected'),'true');
    const filtered = page.waitForRequest(request => request.url().includes('/rpc/read_ea_club_history') && request.postDataJSON()?.p_match_type === 'playoffMatch');
    await page.getByRole('button',{name:'Playoffs de EA',exact:true}).click();
    await filtered;
    await page.getByText('5 – 3 · Rival Playoff',{exact:true}).waitFor();
    await page.getByRole('tab',{name:'Jugadores',exact:true}).click();
    await page.getByText('Clasificaciones históricas',{exact:true}).waitFor();
    assert.equal(await page.getByText('5 – 3 · Rival Playoff',{exact:true}).count(),0);
    await page.getByRole('button',{name:'Volver',exact:true}).first().click();
    await page.waitForURL('**/home');
  } finally { await f.close(); }
});

test('club drawer has one outlined crest button with a tappable menu glyph at 320px', async () => {
  const f = await fixture({clubRole:'player',hasTouch:true});
  const {page} = f;
  try {
    await page.setViewportSize({width:320,height:680});
    // Exercise a club with a signed crest in addition to the fallback in the other drawer tests.
    f.club.crest_path=`${f.club.id}/crest.png`;
    await page.goto(origin+'/home');
    const trigger=page.getByRole('button',{name:'Abrir menú del club',exact:true});
    const glyph=trigger.locator('svg');
    await glyph.waitFor();
    await trigger.locator('img').waitFor();
    assert.equal(await trigger.count(),1);
    assert.equal(await trigger.getByRole('img').count(),0,'decorative children do not get a separate accessible name');
    assert.equal(await trigger.getAttribute('aria-expanded'),'false');
    assert.equal(await trigger.evaluate(node=>getComputedStyle(node).borderTopWidth),'1px');
    assert.ok((await trigger.boundingBox()).height>=44);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
    const icon=await glyph.boundingBox();
    await page.touchscreen.tap(icon.x+icon.width/2,icon.y+icon.height/2);
    const drawer=page.getByRole('dialog',{name:'Menú del club',exact:true});
    await drawer.waitFor();
    assert.equal(await page.locator('[aria-label="Abrir menú del club"]').getAttribute('aria-expanded'),'true');
    await drawer.getByRole('button',{name:'Cerrar menú del club',exact:true}).click();
    await drawer.waitFor({state:'hidden'});
    assert.equal(await trigger.getAttribute('aria-expanded'),'false');
  } finally {await f.close();}
});

test('club swipes move between visible tabs and open the drawer on Inicio', async () => {
  const f = await fixture({clubRole:'player',hasTouch:true});
  const {page} = f;
  try {
    await page.setViewportSize({width:320,height:680});
    await page.goto(origin+'/clubs');
    await page.getByRole('button',{name:'Entrar al club',exact:true}).waitFor();
    await page.goto(origin+'/clubs?picker=1');
    await page.getByRole('button',{name:'Entrar al club',exact:true}).click();
    await page.waitForURL('**/home');
    const trigger=page.getByRole('button',{name:'Abrir menú del club',exact:true});
    const drawer=page.getByRole('dialog',{name:'Menú del club',exact:true});
    const dismiss=async()=>{
      await drawer.getByRole('button',{name:'Cerrar menú del club',exact:true}).click();
      await drawer.waitFor({state:'hidden'});
    };
    await trigger.waitFor();
    await page.waitForFunction(()=>document.documentElement.style.overscrollBehaviorX==='none');
    for (const gesture of [{x:156,y:240,dx:4,dy:118},{x:156,y:240,dx:42,dy:4}]) {
      await swipeTouch(page,gesture);
      assert.equal(await trigger.getAttribute('aria-expanded'),'false');
      assert.equal(new URL(page.url()).pathname,'/home');
    }
    for (const x of [1, 18, 125, 221]) {
      await swipeTouch(page,{x,y:240,dx:85,dy:5});
      await drawer.waitFor();
      assert.equal(new URL(page.url()).pathname,'/home');
      await dismiss();
    }
    for (const path of ['roster','call-up','competitions','analyst']) {
      await swipeTouch(page,{x:220,y:240,dx:-90,dy:5});
      await page.waitForURL(`**/${path}`);
      await trigger.waitFor();
      assert.equal(await trigger.getAttribute('aria-expanded'),'false');
    }
    await swipeTouch(page,{x:220,y:240,dx:-90,dy:5});
    assert.equal(new URL(page.url()).pathname,'/analyst','last tab does not wrap');
    for (const path of ['competitions','call-up','roster','home']) {
      await swipeTouch(page,{x:1,y:240,dx:90,dy:5});
      await page.waitForURL(`**/${path}`);
      await trigger.waitFor();
      assert.equal(await trigger.getAttribute('aria-expanded'),'false');
    }
    await page.getByRole('tab',{name:'Plantilla',exact:true}).click();
    await page.waitForURL('**/roster');
    await page.getByRole('button',{name:'Buscar jugadores',exact:true}).click();
    const search=page.getByRole('textbox',{name:'Buscar jugador',exact:true});
    await search.waitFor();
    const box=await search.boundingBox();
    assert.ok(box);
    await swipeTouch(page,{x:box.x+25,y:box.y+box.height/2,dx:90,dy:2});
    assert.equal(new URL(page.url()).pathname,'/roster','leave text field control alone');
    await trigger.click();
    await drawer.waitFor();
    await swipeTouch(page,{x:215,y:240,dx:-90,dy:4});
    assert.equal(new URL(page.url()).pathname,'/roster','do not navigate behind the drawer');
    await drawer.getByRole('button',{name:'Capitanes',exact:true}).click();
    await page.waitForURL('**/club-settings');
    await page.waitForFunction(()=>document.documentElement.style.overscrollBehaviorX==='');
    await swipeTouch(page,{x:125,y:240,dx:95,dy:5});
    assert.equal(await drawer.count(),0,'no drawer gesture in nested screens');
    assert.equal(new URL(page.url()).pathname,'/club-settings');
    await page.getByRole('button',{name:'Volver',exact:true}).click();
    await page.waitForURL('**/roster');
  } finally { await f.close(); }
});

test('club swipes do not steal horizontal standings or leave a VPG detail', async () => {
  const f=await fixture({clubRole:'player',hasTouch:true});
  const {page}=f;
  try {
    await page.setViewportSize({width:320,height:680});
    const sample=JSON.parse(readFileSync('src/features/competitions/example.json','utf8'));
    await page.route('**/rest/v1/rpc/read_club_ea_link',r=>r.fulfill({json:{ea_club_id:'16306',ea_name:'Equipo de prueba',platform:'common-gen5'}}));
    await page.route('**/.netlify/functions/ea-clubs?*',r=>r.fulfill({json:{club:{id:'16306'},teams:[sample.team],incomplete:false}}));
    await page.route('**/.netlify/functions/vpg?*',r=>r.fulfill({json:sample}));
    await page.goto(origin+'/competitions');
    await page.getByRole('tab',{name:'Ligas',exact:true}).click();
    await page.getByRole('button',{name:'Ver clasificación: CUARTA DIVISION B'}).click();
    const standings=page.getByTestId('standings-scroll');
    await standings.waitFor();
    await page.waitForFunction(()=>document.documentElement.style.overscrollBehaviorX==='');
    const box=await standings.boundingBox();
    assert.ok(box);
    const from = await standings.evaluate(element=>{ element.scrollLeft=145; return element.scrollLeft; });
    assert.ok(from>0);
    await swipeTouch(page,{x:box.x+10,y:Math.max(220,box.y+55),dx:75,dy:2});
    await page.waitForFunction(previous=>document.querySelector('[data-testid="standings-scroll"]').scrollLeft<previous,from);
    await swipeTouch(page,{x:18,y:240,dx:90,dy:5});
    await page.getByRole('heading',{name:'CUARTA DIVISION B',exact:true}).waitFor();
    assert.equal(new URL(page.url()).pathname,'/competitions');
    await page.getByRole('button',{name:'Volver',exact:true}).click();
    await page.getByRole('tab',{name:'Ligas',exact:true}).waitFor();
    await page.waitForFunction(()=>document.documentElement.style.overscrollBehaviorX==='none');
    await swipeTouch(page,{x:18,y:240,dx:90,dy:5});
    await page.waitForURL('**/call-up');
  } finally { await f.close(); }
});

test('club drawer updates the captain badge when a request arrives and removes it when resolved', async () => {
  const f=await fixture({clubRole:'admin'});
  const {page}=f;
  try {
    await page.goto(origin+'/home');
    const trigger=page.getByRole('button',{name:'Abrir menú del club',exact:true});
    await trigger.click();
    const drawer=page.getByTestId('club-side-menu');
    const empty=drawer.getByRole('button',{name:'Solicitudes pendientes',exact:true});
    await empty.waitFor();
    const request={id:'00000000-0000-4000-8000-000000000922',club_id:f.club.id,user_id:'00000000-0000-4000-8000-000000000925',status:'pending',created_at:new Date().toISOString()};
    f.joinRequests.push(request);
    f.emitRequest('INSERT',request);
    const pending=drawer.getByRole('button',{name:'Solicitudes pendientes, 1 pendientes de revisión',exact:true});
    await pending.waitFor();
    assert.match(await pending.innerText(),/1$/);
    request.status='approved';
    f.emitRequest('UPDATE',request);
    await empty.waitFor();
    await drawer.getByRole('button',{name:'Cerrar menú del club',exact:true}).click();
    await drawer.waitFor({state:'hidden'});
    // No realtime event: opening the drawer itself refreshes the captain's list.
    request.status='pending';
    await trigger.click();
    await pending.waitFor();
  } finally { await f.close(); }
});

test('club drawer slides horizontally, dims the backdrop, and restores focus after dismissal', async () => {
  const f = await fixture({ clubRole: 'player' });
  const { page } = f;
  try {
    await page.setViewportSize({ width: 390, height: 700 });
    await page.goto(origin + '/home');
    const trigger = page.getByRole('button', { name: 'Abrir menú del club', exact: true });
    const drawer = page.getByTestId('club-side-menu');
    await trigger.waitFor();
    await page.evaluate(() => {
      window.drawerFrames = [];
      function sample() {
        const el = document.querySelector('[data-testid="club-side-menu"]');
        if (el) {
          const box = el.getBoundingClientRect();
          window.drawerFrames.push({ x: box.x, y: box.y, opacity: Number(getComputedStyle(el.parentElement.firstElementChild).opacity) });
        }
        requestAnimationFrame(sample);
      }
      requestAnimationFrame(sample);
    });
    await trigger.focus();
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => window.drawerFrames.some(frame => frame.x === 0 && frame.opacity === 1));
    const entrance = await page.evaluate(() => window.drawerFrames.splice(0));
    assert.ok(entrance.some(({ x, y, opacity }) => x < -5 && x > -335 && y === 0 && opacity > 0 && opacity < 1));
    assert.ok(entrance.find(({ x }) => x < -10).x < entrance.at(-1).x);

    // Tap outside the panel. The still-mounted modal owns the screen until the slide completes.
    await page.mouse.click(378, 180);
    await drawer.waitFor({ state: 'hidden' });
    const exit = await page.evaluate(() => window.drawerFrames.splice(0));
    assert.ok(exit.some(({ x, y, opacity }) => x < -5 && x > -335 && y === 0 && opacity > 0 && opacity < 1));
    assert.ok(exit.at(-1).x < exit[0].x);
    await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === 'Abrir menú del club');
  } finally { await f.close(); }
});

test('club drawer skips the slide when reduced motion is requested', async () => {
  const f = await fixture({ clubRole: 'player' });
  const { page } = f;
  try {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto(origin + '/home');
    const trigger = page.getByRole('button', { name: 'Abrir menú del club', exact: true });
    await trigger.click();
    const drawer = page.getByTestId('club-side-menu');
    await drawer.waitFor();
    assert.equal((await drawer.boundingBox()).x, 0);
    await page.keyboard.press('Escape');
    await drawer.waitFor({ state: 'hidden' });
    await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === 'Abrir menú del club');
  } finally { await f.close(); }
});

test('club drawer keeps captain tools and private request reads out of the member view', async () => {
  const f = await fixture({clubRole:'player',ratingsVisibility:'captains'});
  try {
    await f.page.goto(origin+'/home');
    await f.page.getByRole('button',{name:'Abrir menú del club',exact:true}).click();
    const drawer=f.page.getByTestId('club-side-menu');
    await drawer.getByRole('button',{name:'Estadísticas de equipo',exact:true}).waitFor();
    await drawer.getByRole('button',{name:'Cambiar de club',exact:true}).waitFor();
    assert.equal(await drawer.getByRole('button',{name:'Editar información del club',exact:true}).count(),0);
    assert.equal(await drawer.getByRole('button',{name:'Valoraciones y rendimiento',exact:true}).count(),0);
    assert.equal(f.requests.some(r=>r.endpoint==='list_player_link_requests'),false);
    await drawer.getByRole('button',{name:'Cerrar menú del club',exact:true}).click();
    await drawer.waitFor({state:'hidden'});
  } finally { await f.close(); }
});

test('Porteros is the third statistics tab and keeps the selected match filter',async()=>{
 const f=await fixture({clubRole:'player'});
 try {
  await f.page.setViewportSize({width:320,height:680});
  await f.page.route('**/rest/v1/rpc/read_ea_club_history',r=>{
   const {p_match_type}=r.request().postDataJSON();
   return r.fulfill({json:{eaClubId:'1',active:true,totalMatches:1,players:[{player_id:'out',name:'Campo',matches:1,goals:1}],goalkeepers:p_match_type==='leagueMatch'?[]:[{player_id:'gk',name:'Portero de prueba',keeper_matches:3,saves:9,clean_sheets:1}],sources:[],callUps:[],matches:[]}});
  });
  await f.page.goto(origin+'/club-history?view=stats');
  const tabs=f.page.getByRole('tablist').filter({has:f.page.getByRole('tab',{name:'Porteros',exact:true})});
  await tabs.getByRole('tab',{name:'Porteros',exact:true}).waitFor();
  assert.deepEqual(await tabs.getByRole('tab').allTextContents(),['Partidos','Jugadores','Porteros']);
  const boxes=await tabs.getByRole('tab').evaluateAll(nodes=>nodes.map(node=>{const box=node.getBoundingClientRect();return {x:box.x,y:box.y};}));
  assert.ok(boxes[0].x<boxes[1].x && boxes[1].x<boxes[2].x && boxes.every(box=>Math.abs(box.y-boxes[0].y)<1),'three tabs stay in one row on mobile');
  await tabs.getByRole('tab',{name:'Jugadores',exact:true}).click();
  await f.page.getByText('Campo',{exact:true}).waitFor();
  assert.equal(await f.page.getByText('Portero de prueba',{exact:true}).count(),0);
  await f.page.getByRole('button',{name:'Liga de EA',exact:true}).click();
  await tabs.getByRole('tab',{name:'Porteros',exact:true}).click();
  await f.page.getByText('Todavía no hay registros verificables de porteros.',{exact:true}).waitFor();
  assert.equal(await f.page.getByRole('button',{name:'Goleadores',exact:true}).count(),0);
  await f.page.getByRole('button',{name:'Todos los partidos',exact:true}).click();
  await f.page.getByText('Portero de prueba',{exact:true}).waitFor();
  assert.equal(await f.page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  await f.page.goto(origin+'/club-history?view=stats&tab=goalkeepers');
  await f.page.getByText('Portero de prueba',{exact:true}).waitFor();
  assert.equal(await f.page.getByRole('tab',{name:'Porteros',exact:true}).getAttribute('aria-selected'),'true');
 } finally {await f.close();}
});

test('EA rankings hide unnamed players before assigning rank numbers', async () => {
  const f = await fixture({clubRole:'player'});
  const {page} = f;
  try {
    await page.route('**/rest/v1/rpc/read_ea_club_history', route => route.fulfill({json:{
      eaClubId:'16306',active:true,totalMatches:3,sources:[],matches:[],callUps:[],
      players:[
        {player_id:'7',name:'-',matches:1,goals:77,assists:77,passes_completed:77},
        {player_id:'8',name:' — ',matches:1,goals:88},
        {player_id:'9',name:'',matches:1,goals:99},
        {player_id:'1',name:'Nombre-con-guion',matches:1,goals:4,assists:1,minutes_per_goal:null,passes_completed:5},
      ],
      goalkeepers:[
        {player_id:'7',name:'-',keeper_matches:3,saves:77,clean_sheets:3},
        {player_id:'1',name:'Portero identificado',keeper_matches:2,saves:5,clean_sheets:1},
      ],
    }}));
    await page.goto(origin+'/club-history?view=stats&tab=players');
    const namedPlayer = page.getByText('Nombre-con-guion',{exact:true}).locator('../..');
    await namedPlayer.getByText('Minutos por gol: —',{exact:true}).waitFor();
    assert.equal(await namedPlayer.getByText('1',{exact:true}).count(),1);
    const table = page.getByRole('table',{name:'Porterías a cero y paradas',exact:true});
    assert.equal(await table.count(),0);
    for(const text of ['-','77','88','99']) assert.equal(await page.getByText(text,{exact:true}).count(),0);
    for (const metric of ['Asistentes','Pases completados']) {
      await page.getByRole('button',{name:metric,exact:true}).click();
      await namedPlayer.waitFor();
      assert.equal(await page.getByText('77',{exact:true}).count(),0);
    }
    await page.getByRole('tab',{name:'Porteros',exact:true}).click();
    await table.getByText('Portero identificado',{exact:true}).waitFor();
    assert.equal(await table.getByRole('row').count(),2);
    assert.equal(await page.getByText('77',{exact:true}).count(),0);
  } finally { await f.close(); }
});

test('EA statistical rankings show linked player thumbnails, preserve anonymous rows and update metrics without new photo requests', async () => {
  const f = await fixture({clubRole:'player'});
  const {page} = f;
  const own = f.players[0].user_id, peer = f.players[1].user_id;
  const photos = new Map([[own,'/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAMCAgICAgMCAgIDAwMDBAYEBAQEBAgGBgUGCQgKCgkICQkKDA8MCgsOCwkJDRENDg8QEBEQCgwSExIQEw8QEBD/2wBDAQMDAwQDBAgEBAgQCwkLEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBD/wAARCAACAAIDAREAAhEBAxEB/8QAFAABAAAAAAAAAAAAAAAAAAAACP/EABQQAQAAAAAAAAAAAAAAAAAAAAD/xAAVAQEBAAAAAAAAAAAAAAAAAAAHCf/EABQRAQAAAAAAAAAAAAAAAAAAAAD/2gAMAwEAAhEDEQA/ADoDFU3/2Q=='],[peer,'/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAMCAgICAgMCAgIDAwMDBAYEBAQEBAgGBgUGCQgKCgkICQkKDA8MCgsOCwkJDRENDg8QEBEQCgwSExIQEw8QEBD/2wBDAQMDAwQDBAgEBAgQCwkLEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBD/wAARCAACAAIDAREAAhEBAxEB/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/xAAVAQEBAAAAAAAAAAAAAAAAAAAGCf/EABQRAQAAAAAAAAAAAAAAAAAAAAD/2gAMAwEAAhEDEQA/AD3VTB3/2Q==']]);
  const reads = [];
  try {
    await page.setViewportSize({width:320,height:700});
    await page.route('**/rest/v1/profile_avatars?*', route => {
      const url = new URL(route.request().url()), filter = url.searchParams.get('user_id') ?? '';
      reads.push(filter);
      assert.equal(url.searchParams.get('select'),'user_id,jpeg_base64');
      return route.fulfill({json:[...photos].flatMap(([user_id,jpeg_base64]) => filter.includes(user_id) ? [{user_id,jpeg_base64}] : [])});
    });
    const eaPlayers = [
      {player_id:'ea-own',name:'ea-player_9',goals:3,assists:1,matches:2,mvp:0,rating:7},
      {player_id:'ea-peer',name:'Candidate',goals:2,assists:4,matches:3,mvp:1,rating:8},
      {player_id:'player-0',name:'Otro jugador',goals:1,assists:2,matches:1,mvp:0,rating:7},
    ];
    await page.route('**/rest/v1/rpc/read_ea_club_history', route => route.fulfill({json:{
      eaClubId:'16306',totalMatches:3,active:true,players:eaPlayers,
      goalkeepers:[{player_id:'ea-own',name:'ea-player_9',keeper_matches:2,saves:5,clean_sheets:1}],
      callUps:[],sources:[],matches:[],
    }}));
    await page.goto(origin+'/club-history?view=stats&tab=players');
    const card = (name) => page.getByText(name,{exact:true}).first().locator('../..');
    const avatar = row => row.getByTestId('profile-avatar');
    await avatar(card('ea-player_9')).locator('img[src^="data:image/jpeg;base64,"]').waitFor();
    assert.equal(await avatar(card('ea-player_9')).locator('img').getAttribute('src'),'data:image/jpeg;base64,'+photos.get(own));
    await avatar(card('Candidate')).locator('img[src^="data:image/jpeg;base64,"]').waitFor();
    assert.equal(await avatar(card('Candidate')).locator('img').getAttribute('src'),'data:image/jpeg;base64,'+photos.get(peer));
    await avatar(card('Otro jugador')).waitFor();
    assert.equal(await avatar(card('Otro jugador')).locator('img').count(),0);
    const keeper = page.getByRole('table',{name:'Porterías a cero y paradas',exact:true});
    assert.equal(await keeper.count(),0);
    assert.ok(reads.some(filter=>filter.includes(own)&&filter.includes(peer)), 'all ranking thumbnails share one batched request');
    const before = reads.length;
    await page.getByRole('button',{name:'Asistentes',exact:true}).click();
    assert.ok((await card('Candidate').boundingBox()).y < (await card('Otro jugador').boundingBox()).y);
    assert.equal(reads.length,before);
    await page.getByRole('tab',{name:'Porteros',exact:true}).click();
    await keeper.getByTestId('profile-avatar').locator('img[src^="data:image/jpeg;base64,"]').waitFor();
    assert.equal(await keeper.getByTestId('profile-avatar').locator('img').getAttribute('src'),'data:image/jpeg;base64,'+photos.get(own));
    assert.equal(reads.length,before);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  } finally { await f.close(); }
});

test('EA player rankings show passing accuracy and tackle totals without inventing missing values', async () => {
  const f = await fixture({ clubRole: 'player' });
  const { page } = f;
  try {
    await page.setViewportSize({ width: 320, height: 700 });
    await page.route('**/rest/v1/rpc/read_ea_club_history', route => {
      const { p_match_type } = route.request().postDataJSON();
      const players = [
        { player_id: '1', name: 'Pase de prueba', matches: 2, goals: 4, assists: 3, minutes_per_goal: 45, minutes_per_assist: 62.5, passes_completed: 24, pass_accuracy: 75.5, tackles_attempted: 8, tackles_successful: 3, expulsions: 2 },
        { player_id: '2', name: 'EA sin métricas', matches: 3, passes_completed: null, pass_accuracy: null, tackles_attempted: null, tackles_successful: null },
        { player_id: '3', name: 'Cero auténtico', matches: 1, goals: 0, assists: 0, minutes_per_goal: null, minutes_per_assist: null, passes_completed: 0, pass_accuracy: 0, tackles_attempted: 1, tackles_successful: 0, expulsions: 0 },
        { player_id: '4', name: 'Pases sin porcentaje', matches: 1, passes_completed: 18, pass_accuracy: null },
        { player_id: '5', name: 'Solo goles', matches: 1, goals: 2, assists: 0 },
        { player_id: '6', name: 'Solo asistencias', matches: 1, goals: 0, assists: 2 },
      ];
      return route.fulfill({ json: { eaClubId: '16306', totalMatches: 3, active: true, players: p_match_type === 'playoffMatch' ? players.slice(1,2) : p_match_type === 'leagueMatch' ? players.slice(2,3) : players, goalkeepers: p_match_type ? [] : [{player_id:'1',name:'Francis_Dembow21',keeper_matches:6,saves:18,clean_sheets:2}], callUps: [], sources: [], matches: [] } });
    });
    await page.goto(origin + '/club-history?view=stats&tab=players');
    const row = name => page.getByText(name, { exact: true }).locator('../..');
    await row('Pase de prueba').getByText('Minutos por gol: 45', { exact: true }).waitFor();
    await row('Solo goles').getByText('Minutos por gol: —', { exact: true }).waitFor();
    for (const name of ['Cero auténtico', 'Solo asistencias', 'EA sin métricas']) {
      assert.equal(await page.getByText(name, { exact: true }).count(), 0);
    }
    await page.getByRole('button', { name: 'Asistentes', exact: true }).click();
    await row('Pase de prueba').getByText('Minutos por asistencia: 62,5', { exact: true }).waitFor();
    await row('Solo asistencias').getByText('Minutos por asistencia: —', { exact: true }).waitFor();
    for (const name of ['Cero auténtico', 'Solo goles', 'EA sin métricas']) {
      assert.equal(await page.getByText(name, { exact: true }).count(), 0);
    }
    await page.getByRole('button', { name: 'Liga de EA', exact: true }).click();
    await page.getByText('No hay jugadores con registros en esta clasificación para los partidos seleccionados.', { exact: true }).waitFor();
    await page.getByRole('button', { name: 'Todos los partidos', exact: true }).click();
    await page.getByRole('tab',{name:'Porteros',exact:true}).click();
    const keeperTable = page.getByRole('table', { name: 'Porterías a cero y paradas', exact: true });
    const cleanSheetHeading = keeperTable.getByRole('columnheader', { name: 'Porterías a cero', exact: true });
    await cleanSheetHeading.waitFor();
    assert.equal(await cleanSheetHeading.textContent(), 'P. a cero');
    await keeperTable.getByRole('columnheader', { name: 'Paradas', exact: true }).waitFor();
    const keeperRow = keeperTable.getByRole('row').filter({ hasText: 'Francis_Dembow21' });
    assert.deepEqual((await keeperRow.getByRole('cell').allTextContents()).slice(1), ['2','18']);
    const readAlignment = elements => elements.map(element => getComputedStyle(element).textAlign);
    assert.deepEqual(await keeperTable.getByRole('columnheader').evaluateAll(readAlignment), ['left','center','right']);
    const cells = keeperRow.getByRole('cell');
    assert.deepEqual(await cells.evaluateAll(elements => elements.map((cell, index) => getComputedStyle(index === 0 ? cell.firstElementChild : cell).textAlign)), ['left','center','right']);
    const name = keeperTable.getByText('Francis_Dembow21', { exact: true });
    assert.equal(await name.evaluate(element => getComputedStyle(element).whiteSpace), 'nowrap');
    const boxes = await cells.evaluateAll(elements => elements.map(element => element.getBoundingClientRect().width));
    assert.ok(boxes[0] > boxes[1] && boxes[1] === boxes[2], 'the name keeps the wider column');
    await page.setViewportSize({ width: 414, height: 700 });
    assert.equal(await name.evaluate(element => element.scrollWidth > element.clientWidth), false);
    await page.setViewportSize({ width: 320, height: 700 });

    assert.equal(await page.getByRole('button', { name: 'Porterías a cero y paradas', exact: true }).count(),0);
    assert.equal(await page.getByRole('dialog', { name: 'Porterías a cero y paradas', exact: true }).count(),0);
    await page.getByRole('tab',{name:'Jugadores',exact:true}).click();
    await page.getByRole('button', { name: 'Expulsiones', exact: true }).click();
    await row('Pase de prueba').getByText('2', { exact: true }).waitFor();
    assert.equal(await page.getByText('Cero auténtico', { exact: true }).count(), 0);
    await page.getByRole('button', { name: 'Liga de EA', exact: true }).click();
    await page.getByText('No hay expulsiones registradas en los partidos seleccionados.', { exact: true }).waitFor();
    await page.getByRole('button', { name: 'Todos los partidos', exact: true }).click();
    for (const [filter, value, zero] of [
      ['Pases completados','24','0'], ['Entradas intentadas','8','1'],
    ]) {
      await page.getByRole('button', { name: filter, exact: true }).click();
      await page.getByText('Pase de prueba', { exact: true }).locator('../..').getByText(value, { exact: true }).waitFor();
      await page.getByText('Cero auténtico', { exact: true }).locator('../..').getByText(zero, { exact: true }).waitFor();
      assert.equal(await page.getByText('EA sin métricas',{exact:true}).count(),0);
      assert.equal(await page.getByRole('button', { name: 'Acierto en pases', exact: true }).count(), 0);
      assert.equal(await page.getByRole('button', { name: 'Entradas con éxito', exact: true }).count(), 0);
      if (filter === 'Pases completados') {
        await row('Pase de prueba').getByText(/^Acierto en pases: 75,5\s?%$/).waitFor();
        await row('Cero auténtico').getByText(/^Acierto en pases: 0\s?%$/).waitFor();
        await row('Pases sin porcentaje').getByText('Acierto en pases: —', { exact: true }).waitFor();
        const zero = await row('Cero auténtico').boundingBox();
        const higher = await row('Pases sin porcentaje').boundingBox();
        assert.ok(higher.y < zero.y, 'missing percentage does not change the completed-pass sorting');
      } else {
        assert.equal(await page.getByText(/^Acierto en pases:/).count(), 0);
        await row('Pase de prueba').getByText('Entradas con éxito: 3', { exact: true }).waitFor();
        await row('Cero auténtico').getByText('Entradas con éxito: 0', { exact: true }).waitFor();
      }
    }
    await page.getByRole('button', { name: 'Playoffs de EA', exact: true }).click();
    await page.getByText('EA no devolvió datos para esta estadística en los partidos seleccionados.',{exact:true}).waitFor();
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
  } finally { await f.close(); }
});

for (const [language, title, keeper, full, short, saves] of [
  ['en', 'Clean sheets and saves', 'Goalkeeper', 'Clean sheets', 'CS', 'Saves'],
  ['de', 'Weiße Westen und Paraden', 'Torwart', 'Spiele ohne Gegentor', 'Zu null', 'Paraden'],
  ['fr', 'Matchs sans encaisser et arrêts', 'Gardien de but', 'Matchs sans encaisser', 'Sans enc.', 'Arrêts'],
  ['it', 'Porte inviolate e parate', 'Portiere', 'Partite senza subire gol', 'P. inviolate', 'Parate'],
  ['pt', 'Jogos sem sofrer golos e defesas', 'Guarda-redes', 'Jogos sem sofrer golos', 'Sem sofrer', 'Defesas'],
]) test(`goalkeeper table uses localized compact labels in ${language}`, async () => {
  const f = await fixture({ clubRole: 'player', profileLanguage: language });
  try {
    const { page } = f;
    await page.setViewportSize({ width: 320, height: 670 });
    await page.route('**/rest/v1/rpc/read_ea_club_history', r => r.fulfill({ json: {
      sources: [], callUps: [], players: [], matches: [], totalMatches: 1,
      goalkeepers: [{ player_id: '1', name: 'Francis_Dembow21', keeper_matches: 1, saves: 4, clean_sheets: 1 }],
    } }));
    await page.goto(origin + '/club-history?view=stats&tab=goalkeepers');
    const table = page.getByRole('table', { name: title, exact: true });
    await table.getByRole('columnheader', { name: keeper, exact: true }).waitFor();
    assert.equal(await table.getByRole('columnheader', { name: full, exact: true }).textContent(), short);
    await table.getByRole('columnheader', { name: saves, exact: true }).waitFor();
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
  } finally { await f.close(); }
});

test('saved EA matches distinguish wins, losses, draws and incomplete scores', async () => {
  const f = await fixture({ clubRole: 'player' });
  const { page } = f;
  const at = '2026-11-29T15:30:00Z';
  try {
    await page.setViewportSize({ width: 320, height: 700 });
    await page.route('**/rest/v1/rpc/read_ea_club_history', route => route.fulfill({ json: {
      eaClubId: '16306', totalMatches: 4, active: true,
      players: [], callUps: [], sources: [],
      matches: [
        { id: 'won', at, type: 'playoffMatch', club: { score: '10' }, opponents: [{ score: '2', details: { name: 'Rival Uno' } }] },
        { id: 'lost', at, type: 'leagueMatch', club: { goals: '1' }, opponents: [{ goals: '4', details: { name: 'Rival Dos' } }] },
        { id: 'drawn', at, type: 'friendlyMatch', club: { score: 0 }, opponents: [{ score: '0', details: { name: 'Rival Tres' } }] },
        { id: 'unknown', at, type: 'friendlyMatch', club: { score: '' }, opponents: [{ score: '0', details: { name: 'Rival Cuatro' } }] },
      ],
    } }));
    await page.goto(origin + '/club-history?view=stats');
    for (const [score, label, color] of [
      ['10 – 2 · Rival Uno', 'Victoria', 'rgb(180, 241, 108)'],
      ['1 – 4 · Rival Dos', 'Derrota', 'rgb(255, 169, 169)'],
      ['0 – 0 · Rival Tres', 'Empate', 'rgb(242, 212, 120)'],
      ['— – 0 · Rival Cuatro', null, 'rgb(243, 248, 241)'],
    ]) {
      const result = page.getByText(score, { exact: true });
      await result.waitFor();
      assert.equal(await result.evaluate(node => getComputedStyle(node).color), color);
      if (label) assert.equal(await result.locator('..').getByText(label, { exact: true }).count(), 1);
      else assert.equal(await result.locator('..').getByText(/^(Victoria|Derrota|Empate)$/).count(), 0);
    }
  } finally { await f.close(); }
});

test('Inicio preserves the next call-up, moves the EA link, shows scoped records and links to details', async () => {
  const f=await fixture({clubRole:'player',performance:true,ratingFuture:true});
  const {page}=f;
  try {
    await page.setViewportSize({width:320,height:700});
    await page.route('**/rest/v1/rpc/read_club_ea_link', r=>r.fulfill({json:{ea_club_id:'16306',ea_name:'EA Equipo de prueba',platform:'common-gen5'}}));
    await page.route('**/rest/v1/rpc/read_club_dashboard_records', r=>{
      assert.equal(r.request().postDataJSON().p_club_id,'00000000-0000-4000-8000-000000000903');
      return r.fulfill({json:{eaClubId:'16306',since:'2026-11-29T01:47:00Z',coverageWarning:false,leaders:{
        goals:{value:7,names:['Goleador A','Goleador B']},assists:{value:3,names:['Asistente']},calls:{value:11,names:['Capitán local']},cleanSheets:{value:2,names:['Portera']}
      },goalkeepers:[{player_id:'13',name:'Portera',clean_sheets:2,keeper_matches:3}],callRank:[{id:'local',name:'Capitán local',value:11}]}});
    });
    await page.route('**/rest/v1/rpc/read_club_tournament_record',r=>r.fulfill({json:{vpgHonours:[{name:'Quinta División D',season:11}]}}));
    await page.route('**/rest/v1/rpc/read_ea_club_history',r=>r.fulfill({json:{eaClubId:'16306',totalMatches:4,players:[],callUps:[],matches:[],sources:[]}}));
    await page.route('**/.netlify/functions/ea-clubs?*',r=>r.fulfill({json:{club:{id:'16306',name:'EA Equipo de prueba'},teams:[],incomplete:false}}));
    await page.goto(origin+'/home');
    await page.getByText('Activa',{exact:true}).waitFor();
    await page.getByText('Club de EA vinculado',{exact:true}).waitFor();
    await page.getByText('ID 16306',{exact:true}).waitFor();
    await page.getByText('Goleador A · Goleador B',{exact:true}).waitFor();
    await page.getByText('Máximo asistente · Asistencias: 3',{exact:true}).waitFor();
    await page.getByText('Más convocatorias · Convocatorias: 11',{exact:true}).waitFor();
    await page.getByText('Más porterías a cero · Porterías a cero: 2',{exact:true}).waitFor();
    await page.getByText('Quinta División D',{exact:true}).waitFor();
    const subtitle = page.getByText('Archivo de EA desde 29 nov 2026', { exact: true });
    await subtitle.waitFor();
    assert.equal(await subtitle.evaluate(node => {
      const title = node.previousElementSibling;
      return title?.textContent === 'Hitos y récords' && parseFloat(getComputedStyle(node).fontSize) < parseFloat(getComputedStyle(title).fontSize);
    }), true);
    assert.equal(await page.getByText('Las convocatorias cuentan titulares y suplentes de alineaciones publicadas.', { exact: true }).count(), 0);
    assert.equal(await page.getByRole('button',{name:'Gestionar vinculación de EA',exact:true}).count(),0);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
    await page.getByRole('button',{name:'Ver estadísticas',exact:true}).click();
    await page.getByRole('tab',{name:'Jugadores',exact:true}).click();
    assert.equal(await page.getByText('Porterías a cero y paradas',{exact:true}).count(),0);
    await page.getByRole('tab',{name:'Porteros',exact:true}).click();
    await page.getByText('Porterías a cero y paradas',{exact:true}).waitFor();
    await page.getByText('Solo se cuentan las porterías a cero que EA acredita a un portero.',{exact:true}).waitFor();
    await page.getByText('Todavía no hay registros verificables de porteros.',{exact:true}).waitFor();
    assert.equal(await page.getByRole('tab',{name:'Convocatorias',exact:true}).count(),0);
    await page.getByRole('tab',{name:'Convocatoria',exact:true}).waitFor();
    await page.goto(origin+'/competitions');
    await page.getByRole('tab',{name:'Jornada',exact:true}).waitFor();
    assert.equal(await page.getByText('Club de EA vinculado',{exact:true}).filter({visible:true}).count(),0);
  } finally {await f.close();}
});

test('Palmarés groups club honours, while the verified VPG XI lives in the Jugadores section', async () => {
  const f = await fixture({clubRole:'player'});
  const {page}=f;
  try {
    const source='https://pbs.twimg.com/media/HVVNVnXW4AEntZZ.jpg';
    await page.setViewportSize({width:320,height:690});
    await page.addInitScript(()=>{window.open=url=>{window.__awardLink=String(url);return null;};});
    let awardReads=0;
    await page.route('**/rest/v1/rpc/read_club_vpg_awards',route=>{
      awardReads++;
      assert.equal(route.request().postDataJSON().p_club_id,'00000000-0000-4000-8000-000000000903');
      return route.fulfill({json:[{id:'season-fixture',kind:'season_xi',league:'Quinta División D',season:11,period:'season',players:['MANOLIKO91','K1MBOWX','JD1EGOO','LADEUNQUERA'],source}]});
    });
    await page.route('**/rest/v1/rpc/read_club_tournament_record',route=>route.fulfill({json:{
      titles:4, tournamentCount:26, officialMatches:25, officialWins:18, officialDraws:2, officialLosses:5, officialGoalsFor:46, officialGoalsAgainst:23, archive:{linked:0},
      vpgHonours:[{id:'quinta-11',name:'Quinta División D',slug:'quinta-division-d',season:11,played:30,points:66}],
      tournaments:[
        {id:'relay-win',name:'Relámpago 1 (26/11)',organizer:'DAEMON LEGENDS',day:'2026-11-26',edition:27,placement:1,matches:[],sourceUrl:'https://transferplay.app/en/organizations/daemon-legends-1/leagues/relampagos-daemon/relampago-1-2611'},
        {id:'relay-second',name:'Relampago 1 (12/11)',organizer:'DAEMON LEGENDS',day:'2026-11-12',edition:27,placement:2,matches:[],sourceUrl:''},
        {id:'other-win',name:'Torneo de 16/10',organizer:'TORNEITOS NIVEL80',day:'2026-10-16',edition:27,placement:1,matches:[],sourceUrl:''},
        {id:'relay-third',name:'Relámpago 3 (10/11)',organizer:'DAEMON LEGENDS',day:'2026-11-10',edition:27,placement:3,matches:[],sourceUrl:''},
        {id:'unknown',name:'Relámpago sin podio',organizer:'DAEMON LEGENDS',day:'2026-10-07',edition:27,placement:null,matches:[],sourceUrl:''},
      ],
    }}));
    await page.route('**/rest/v1/rpc/read_ea_club_history',route=>route.fulfill({json:{sources:[],players:[],matches:[],callUps:[],totalMatches:0}}));
    const menu=()=>page.getByRole('button',{name:'Abrir menú del club',exact:true}).click();
    await page.goto(origin+'/home');
    await menu();
    await page.getByTestId('club-side-menu').getByRole('button',{name:'Palmarés',exact:true}).click();
    const mainTabs=async()=>{
      for(const name of ['Inicio','Plantilla','Convocatoria','VPG','Analista']) assert.equal(await page.getByRole('tab',{name,exact:true}).count(),1);
      for(const name of ['Estadísticas','Palmarés','Histórico del club']) assert.equal(await page.getByRole('tab',{name,exact:true}).count(),0);
    };
    await page.waitForURL(url=>url.pathname==='/club-history'&&url.searchParams.get('view')==='awards');
    await mainTabs();
    await page.getByRole('heading',{name:'Palmarés',exact:true}).first().waitFor();
    const titleCard = page.getByRole('button',{name:'Ver tabla final en VPG',exact:true}).locator('..');
    const honoursContent=titleCard.locator('..');
    await titleCard.getByText('Quinta División D',{exact:true}).waitFor();
    const total = page.getByTestId('palmares-title-total');
    assert.equal(await total.textContent(), '4', 'the header uses the full verified total, not the visible podiums');
    assert.equal(await total.locator('..').getByText('Títulos verificados', { exact: true }).count(), 1);
    const totalBox = await total.boundingBox();
    const firstSection = await page.getByRole('heading', { name: 'VPG', exact: true }).boundingBox();
    assert.ok(totalBox.y < firstSection.y);

    await page.getByRole('heading',{name:'Relámpagos de TransferPlay',exact:true}).waitFor();
    await page.getByText('Relámpago 1 (26/11)',{exact:true}).waitFor();
    await page.getByText('Subcampeón',{exact:true}).waitFor();
    await page.getByText('3.º puesto',{exact:true}).waitFor();
    for (const [name, place, color, medal] of [
      ['Quinta División D', 1, '#F0C96D', false],
      ['Relámpago 1 (26/11)', 1, '#F0C96D', false],
      ['Relampago 1 (12/11)', 2, '#D2DFE9', true],
      ['Relámpago 3 (10/11)', 3, '#E6AB7F', true],
    ]) {
      const header = page.getByText(name,{exact:true}).locator('..');
      const icon = header.getByTestId(`palmares-podium-${place}`);
      await icon.waitFor();
      assert.equal(await icon.evaluate(el => el.getAttribute('aria-hidden')), 'true');
      const svg = icon.locator('svg');
      assert.equal((await svg.getAttribute('stroke'))?.toUpperCase(), color);
      assert.equal(await svg.locator('circle').count(), medal ? 1 : 0);
    }

    await page.getByRole('heading',{name:'Otros torneos de TransferPlay',exact:true}).waitFor();
    await page.getByText('Torneo de 16/10',{exact:true}).waitFor();
    for(const label of ['Hitos y récords','Once de la Temporada','Resultados oficiales','Relámpago sin podio']) {
      assert.equal(await honoursContent.getByText(label,{exact:true}).count(),0,label);
    }
    assert.equal(awardReads,0);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
    await page.getByRole('button',{name:'Volver',exact:true}).first().click();
    await page.waitForURL('**/home');
    await menu();
    await page.getByTestId('club-side-menu').getByRole('button',{name:'Estadísticas de equipo',exact:true}).click();
    const matchesTab=page.getByRole('tab',{name:'Partidos',exact:true});
    await page.getByText('25 partidos · 18 V · 2 E · 5 D · 46–23 en goles',{exact:true}).waitFor();
    assert.equal(await matchesTab.getAttribute('aria-selected'),'true');
    await page.getByRole('tab',{name:'Jugadores',exact:true}).click();
    await page.getByText('Once de la Temporada',{exact:true}).waitFor();
    await page.getByText('MANOLIKO91 · K1MBOWX · JD1EGOO · LADEUNQUERA',{exact:true}).waitFor();
    const officialButton = page.getByRole('button',{name:'Ver publicación oficial de VPG',exact:true});
    await officialButton.waitFor();
    assert.equal(await officialButton.evaluate(button => getComputedStyle(button).backgroundColor), 'rgb(180, 241, 108)');
    await officialButton.click();
    await page.waitForFunction(expected=>window.__awardLink===expected,source);
    assert.equal(await page.getByText('Relámpagos de TransferPlay',{exact:true}).count(),0);
    await page.getByRole('tab',{name:'Partidos',exact:true}).click();
    await page.getByText('25 partidos · 18 V · 2 E · 5 D · 46–23 en goles',{exact:true}).waitFor();
    assert.equal(await page.getByText('Once de la Temporada',{exact:true}).count(),0);
    await mainTabs();
  } finally {await f.close();}
});

test('VPG keeps tomorrow out of Hoy, orders calendar by matchday, and does not request TransferPlay', async () => {
  const f=await fixture({clubRole:'player'});
  const {page}=f;
  try {
    await page.setViewportSize({width:320,height:700});
    await page.clock.install({time:new Date('2026-11-29T18:00:00Z')});
    const sample=JSON.parse(readFileSync('src/features/competitions/example.json','utf8'));
    const sampleFixture=sample.matches[0];
    sample.matches=[
      {...sampleFixture,id:1,round:17,date:'2026-11-30T20:00Z',status:'scheduled',away:'Rival jornada 17'},
      {...sampleFixture,id:2,round:3,date:'2026-11-30T20:20Z',status:'scheduled',away:'Rival jornada 3'},
      {...sampleFixture,id:3,round:1,date:'2026-12-07T20:00Z',status:'scheduled',away:'Rival jornada 1'},
    ];
    await page.route('**/rest/v1/rpc/read_club_ea_link',r=>r.fulfill({json:{ea_club_id:'16306',ea_name:'Equipo de prueba',platform:'common-gen5'}}));
    await page.route('**/.netlify/functions/ea-clubs?*',r=>r.fulfill({json:{club:{id:'16306'},teams:[sample.team],incomplete:false}}));
    await page.route('**/.netlify/functions/vpg?*',r=>r.fulfill({json:sample}));
    const transferPlayReads=[];
    await page.route('**/rest/v1/rpc/{read_club_relay_schedules,read_club_tournament_record}',route=>{
      transferPlayReads.push(route.request().url());
      return route.fulfill({ json: [] });
    });
    const tab=name=>page.getByRole('tab',{name,exact:true});
    await page.goto(origin+'/competitions');
    await page.getByText('No hay partidos para hoy.',{exact:true}).waitFor();
    assert.equal(await page.getByText(/^Rival jornada/).count(),0);
    await tab('Próxima jornada').click();
    assert.deepEqual(await page.getByText(/^Rival jornada/).allTextContents(),['Rival jornada 17','Rival jornada 3']);
    await tab('Próxima semana').click();
    assert.equal(await page.getByText('Rival jornada 1',{exact:true}).count(),0);
    await tab('Calendario').click();
    assert.deepEqual(await page.getByRole('heading',{name:/^Jornada \d+$/}).allTextContents(),['Jornada 1','Jornada 3','Jornada 17']);
    assert.deepEqual(await page.getByText(/^Rival jornada/).allTextContents(),['Rival jornada 1','Rival jornada 3','Rival jornada 17']);
    await page.getByRole('heading',{name:'VPG',exact:true}).waitFor();
    assert.equal(await tab('VPG').count(),1);
    assert.equal(await tab('Competiciones').count(),0);
    assert.equal(await tab('Relámpagos').count(),0);
    await tab('Ligas').click();
    await page.getByRole('button',{name:'Ver clasificación: CUARTA DIVISION B'}).click();
    await page.getByRole('tab',{name:'Clasificación',exact:true}).waitFor();
    assert.deepEqual(transferPlayReads,[]);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  } finally { await f.close(); }
});

test('Analista is the fifth main tab and is read-only for an ordinary club member', async () => {
  const f = await fixture({clubRole:'player'});
  const {page}=f;
  try {
    await page.setViewportSize({width:320,height:700});
    await page.goto(origin+'/home');
    const analyst=page.getByRole('tab',{name:'Analista',exact:true});
    await analyst.waitFor();
    assert.deepEqual(await page.getByRole('tab').allTextContents(),['Inicio','Plantilla','Convocatoria','VPG','Analista']);
    await analyst.click();
    await page.waitForURL('**/analyst');
    await page.getByRole('heading',{name:'Analista',exact:true}).waitFor();
    await page.getByText('En desarrollo',{exact:true}).waitFor();
    assert.equal(await page.getByRole('textbox').count(),0);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  } finally { await f.close(); }
});

test('Analista chat is temporary across tab changes, app background and delayed responses',async()=>{
 const f=await fixture({clubRole:'admin'});
 const {page}=f;
 let releaseRequest, requested, modelCalls=0;
 const requestedPromise=new Promise(resolve=>{requested=resolve;});
 const lateResponse=new Promise(resolve=>{releaseRequest=resolve;});
 try {
  await page.context().grantPermissions(['clipboard-read','clipboard-write']);
  await page.route('**/rest/v1/rpc/read_club_premium',r=>r.fulfill({json:true}));
  await page.route('**/rest/v1/rpc/read_latest_published_club_chronicle',r=>r.fulfill({json:null}));
  await page.route('**/rest/v1/rpc/read_latest_club_chronicle',r=>r.fulfill({json:null}));
  await page.route('**/rest/v1/rpc/list_published_club_chronicles',r=>r.fulfill({json:[]}));
  await page.route('**/rest/v1/rpc/list_analyst_reviewed_video',r=>r.fulfill({json:[]}));
  await page.route('**/rest/v1/rpc/read_ea_club_history',r=>r.fulfill({json:{matches:[{id:'123456789',at:'2026-12-20T22:00:00Z',type:'friendlyMatch',club:{score:2},opponents:[{score:0,details:{name:'Rival de prueba'}}]}]}}));
  await page.route('**/rest/v1/rpc/read_analyst_scoped_archive',r=>r.fulfill({json:[{id:'123456789',players:[{name:'Medio A',position:'midfielder',stats:{valoracion_ea:8.7,goles:1,asistencias:1}},{name:'Medio B',position:'midfielder',stats:{valoracion_ea:7.8,goles:0,asistencias:1}},{name:'Delantero',position:'forward',stats:{valoracion_ea:10,goles:2,asistencias:0}}]}]}));
  await page.route('**/functions/v1/club-analyst',async r=>{
    const q=r.request().postDataJSON().question;modelCalls++;
    if(q.includes('temporada')){requested();await lateResponse;}
    await r.fulfill({json:{state:'answer',answer:{text:q.includes('temporada')?'RESPUESTA RETRASADA':'Respuesta de prueba',sources:[]}}}).catch(()=>{});
  });
  const button=(name)=>page.getByRole('button',{name,exact:true});
  const question=page.getByRole('textbox',{name:'Tu pregunta',exact:true});
  const ask=async q=>{await question.fill(q);await button('Enviar').click();};
  await page.goto(origin+'/analyst');
  await question.waitFor();
  await ask('¿Qué tiempo hace en Madrid?');
  await page.getByText('Solo puedo responder preguntas sobre tu equipo, sus jugadores, partidos, estadísticas y crónicas.',{exact:true}).waitFor();
  assert.equal(modelCalls,0);
  await page.getByText('Pregunta a la IA cuestiones sobre el club o el rendimiento individual de los jugadores',{exact:true}).waitFor();
  const composer=page.getByTestId('analyst-composer');
  assert.equal(await composer.getByRole('textbox',{name:'Tu pregunta',exact:true}).count(),1);
  assert.equal(await composer.getByRole('button',{name:'Enviar',exact:true}).count(),1);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  assert.equal(await button('Instrucciones del chat').count(),0);
  assert.equal(await page.getByText('Según la pregunta',{exact:true}).count(),0);
  await page.getByRole('tab',{name:'Inicio',exact:true}).click();
  await page.getByRole('tab',{name:'Analista',exact:true}).click();
  await question.waitFor();
  await ask('Quién es el centrocampista con mejor rendimiento ?');
  await page.getByText(/Medio A tiene la mayor valoración media de EA/).waitFor();
  assert.equal(modelCalls,0);
  assert.equal(await page.getByText(/Medio A.*Delantero/).count(),0);
  await page.getByRole('tab',{name:'Inicio',exact:true}).click();
  await page.getByRole('tab',{name:'Analista',exact:true}).click();
  await question.waitFor();
  const first='¿Cómo quedó el último partido?';
  await ask(first);
  await button('Copiar respuesta').waitFor();
  await button('Copiar respuesta').click();
  await page.getByText('Respuesta copiada.',{exact:true}).waitFor();
  assert.ok((await page.evaluate(()=>navigator.clipboard.readText())).length>0);
  assert.equal(await page.evaluate(text=>Object.values(localStorage).some(value=>value.includes(text)),first),false);
  await question.fill('pregunta sin enviar');
  await page.getByRole('tab',{name:'Inicio',exact:true}).click();
  await page.getByRole('tab',{name:'Analista',exact:true}).click();
  await question.waitFor();
  assert.equal(await question.inputValue(),'');
  assert.equal(await button('Copiar respuesta').count(),0);
  await ask(first);
  await button('Copiar respuesta').waitFor();
  await page.getByRole('tab',{name:'Crónicas',exact:true}).click();
  await page.getByRole('tab',{name:'Chat',exact:true}).click();
  await question.waitFor();
  assert.equal(await button('Copiar respuesta').count(),0);
  await ask(first);
  await button('Copiar respuesta').waitFor();
  // Simulate the real browser lifecycle without altering storage.
  await page.evaluate(()=>window.dispatchEvent(new Event('pagehide')));
  await question.waitFor({state:'hidden'});
  await page.evaluate(()=>window.dispatchEvent(new Event('pageshow')));
  await question.waitFor();
  assert.equal(await question.inputValue(),'');
  assert.equal(await button('Copiar respuesta').count(),0);
  await ask('¿Cómo ha evolucionado el equipo durante toda la temporada?');
  await Promise.race([requestedPromise,new Promise((_,reject)=>setTimeout(()=>reject(new Error("Analyst request not observed")),10000))]);
  await page.getByRole('tab',{name:'Inicio',exact:true}).click();
  releaseRequest();
  await page.getByRole('tab',{name:'Analista',exact:true}).click();
  await question.waitFor();
  assert.equal(await page.getByText('RESPUESTA RETRASADA',{exact:true}).count(),0);
  assert.equal(await button('Copiar respuesta').count(),0);
  await page.reload();
  await question.waitFor();
  assert.equal(await button('Copiar respuesta').count(),0);
 } finally {releaseRequest?.();await f.close();}
});

for(const failure of ['friendlies page','ratings batch']){
 test(`Analista refuses an incomplete ranking when a ${failure} fails and retries the full archive`,async()=>{
  const f=await fixture({clubRole:'admin'});
  const {page}=f;
  let failing=true,failedRequests=0,modelCalls=0;
  // Three recent friendly appearances plus nine league fixtures for A.
  // Three older friendlies for B change the winner of the friendly ranking.
  const matches=Array.from({length:15},(_,i)=>({
    id:String(123456780+i),
    at:new Date(Date.UTC(2026,11,1+i,22)).toISOString(),
    type:i<6?'friendlyMatch':'leagueMatch',
    club:{score:2},opponents:[{score:0,details:{name:'Rival de prueba'}}],
  }));
  const sheets=matches.map((m,i)=>({id:m.id,players:[{
    name:i<3?'Medio Amistoso':'Medio Mixto',position:'midfielder',
    stats:{valoracion_ea:i<3?8:i<6?6:9,goles:0,asistencias:0},
  }]}));
  try{
   await page.route('**/rest/v1/rpc/read_club_premium',r=>r.fulfill({json:true}));
   await page.route('**/rest/v1/rpc/read_latest_published_club_chronicle',r=>r.fulfill({json:null}));
   await page.route('**/rest/v1/rpc/read_latest_club_chronicle',r=>r.fulfill({json:null}));
   await page.route('**/rest/v1/rpc/list_published_club_chronicles',r=>r.fulfill({json:[]}));
   await page.route('**/rest/v1/rpc/list_analyst_reviewed_video',r=>r.fulfill({json:[]}));
   await page.route('**/rest/v1/rpc/read_ea_club_history',r=>{
     const type=r.request().postDataJSON().p_match_type;
     if(failing&&failure==='friendlies page'&&type==='friendlyMatch'){
       failedRequests++;return r.fulfill({status:503,json:{message:'fixture unavailable'}});
     }
     return r.fulfill({json:{matches:(type?matches.filter(m=>m.type===type):matches.slice(3)).slice().reverse()}});
   });
   await page.route('**/rest/v1/rpc/read_analyst_scoped_archive',r=>{
     const ids=r.request().postDataJSON().p_match_ids;
     if(failing&&failure==='ratings batch'&&ids.includes(matches[0].id)){
       failedRequests++;return r.fulfill({status:503,json:{message:'fixture unavailable'}});
     }
     return r.fulfill({json:sheets.filter(s=>ids.includes(s.id))});
   });
   await page.route('**/functions/v1/club-analyst',r=>{
     modelCalls++;
     return r.fulfill({json:{state:'answer',answer:{text:'NO DEBE INVOCAR IA',sources:[]}}});
   });
   await page.goto(origin+'/analyst');
   await page.getByText('No se pudo cargar el archivo del club.',{exact:true}).waitFor();
   assert.ok(failedRequests>0);
   const question=page.getByRole('textbox',{name:'Tu pregunta',exact:true});
   const send=page.getByRole('button',{name:'Enviar',exact:true});
   assert.equal(await question.count(),0);
   assert.equal(modelCalls,0);
   failing=false;
   await page.getByRole('button',{name:'Reintentar',exact:true}).click();
   await question.waitFor();
   await question.fill('¿Quién es el centrocampista con mejor rendimiento?');
   await send.click();
   await page.getByText(/Medio Mixto tiene la mayor valoración media de EA/).waitFor();
   await question.fill('Y contando solo amistosos?');
   await send.click();
   const friendlyAnswer=page.getByText(/Medio Amistoso tiene la mayor valoración media de EA/);
   await friendlyAnswer.waitFor();
   const friendlyText=await friendlyAnswer.innerText();
   assert.match(friendlyText,/Medio Amistoso: 8\/10 de valoración media en 3 partidos/);
   assert.match(friendlyText,/solo amistosos/);
   assert.equal(modelCalls,0);
  }finally{await f.close();}
 });
}

test('Analista keeps video and archive evidence distinct with AI unavailable',async()=>{
 const f=await fixture({clubRole:'admin'});
 const {page}=f;
 let modelCalls=0;
 const twitch='https://www.twitch.tv/videos/2971569764',youtube='https://www.youtube.com/watch?v=RGmMhLcOIm0';
 const entries=[{id:'123456789',at:'2026-12-29T22:00:00Z'},{id:'123456788',at:'2026-12-28T22:00:00Z'}];
 try{
   await page.addInitScript(()=>{window.open=url=>{window.__analystSource=String(url);return null;};});
   await page.route('**/rest/v1/rpc/read_club_premium',r=>r.fulfill({json:true}));
   await page.route('**/rest/v1/rpc/read_latest_published_club_chronicle',r=>r.fulfill({json:null}));
   await page.route('**/rest/v1/rpc/read_latest_club_chronicle',r=>r.fulfill({json:null}));
   await page.route('**/rest/v1/rpc/list_published_club_chronicles',r=>r.fulfill({json:[]}));
   await page.route('**/rest/v1/rpc/read_ea_club_history',r=>r.fulfill({json:{matches:entries.map((m,i)=>({...m,type:'friendlyMatch',club:{score:2},opponents:[{score:0,details:{name:i?'Otro':'Legacy'}}]}))}}));
   await page.route('**/rest/v1/rpc/read_analyst_scoped_archive',r=>r.fulfill({json:[{id:entries[0].id,players:[{name:'manoliko91',position:'forward',stats:{pases:17,pases_completados:12}}]}]}));
   await page.route('**/rest/v1/rpc/list_analyst_reviewed_video',r=>r.fulfill({json:entries.map((m,i)=>({...m,stage:'full_time',provider:i?'youtube':'twitch',video_id:i?'RGmMhLcOIm0':'2971569764',
     evidence:{rival:i?'Otro':'Legacy',score:[2,0],players:[],videoTimeline:{kind:'final_scoreboard',sourceSecond:2928}}}))}));
   await page.route('**/functions/v1/club-analyst',r=>{modelCalls++;return r.fulfill({json:{state:'paused'}});});
   await page.goto(origin+'/analyst');
   const question=page.getByRole('textbox',{name:'Tu pregunta',exact:true});
   const send=page.getByRole('button',{name:'Enviar',exact:true});
   const sources=page.getByRole('button',{name:'Fuentes',exact:true});
   const ask=async q=>{await question.fill(q);await send.click();};
   await question.waitFor();
   await ask('¿Cuál fue el marcador del último partido?');
   await page.getByText(/Legacy: 2–0/).waitFor();
   await sources.last().waitFor();
   assert.equal(await page.getByRole('link',{name:/Vídeo revisado.*Legacy/}).count(),0,'source link remains collapsed before expanding');
   await sources.last().click();
   await page.getByRole('link',{name:/Vídeo revisado.*Legacy.*48:48/}).click();
   await page.waitForFunction(url=>window.__analystSource===url,twitch);
   const before=modelCalls;
   await ask('¿Cuántos pases dio Manu solo a partir del vídeo, sin los datos de EA?');
   await page.getByText(/No hay datos individuales de pases intentados.*vídeo revisado/).waitFor();
   assert.equal(modelCalls,before);
   assert.equal(await page.getByText(/manoliko91: 17/).count(),0);
   await ask('¿Cuántos pases dio Manu según el archivo de EA?');
   await page.getByText(/manoliko91: 17/).waitFor();
   assert.equal(modelCalls,before);
   await sources.last().click();
   await page.getByText(/Archivo EA.*Legacy.*Final/).waitFor();
   assert.equal(await page.getByRole('link',{name:/Legacy/}).count(),0);
   await ask('¿Cuál fue el marcador del partido del 2026-12-28?');
   await page.getByText(/Otro: 2–0/).waitFor();
   await sources.last().click();
   await page.getByRole('link',{name:/Vídeo revisado.*Otro/}).click();
   await page.waitForFunction(url=>window.__analystSource===url,youtube);
 }finally{await f.close();}
});

test('Analista keeps the composer in view while the conversation scrolls in a reduced viewport',async()=>{
 const f=await fixture({clubRole:'admin'});
 const {page}=f;
 try {
  await page.route('**/rest/v1/rpc/read_club_premium',r=>r.fulfill({json:true}));
  await page.route('**/rest/v1/rpc/read_latest_published_club_chronicle',r=>r.fulfill({json:null}));
  await page.route('**/rest/v1/rpc/read_latest_club_chronicle',r=>r.fulfill({json:null}));
  await page.route('**/rest/v1/rpc/list_published_club_chronicles',r=>r.fulfill({json:[]}));
  await page.route('**/rest/v1/rpc/list_analyst_reviewed_video',r=>r.fulfill({json:[]}));
  await page.route('**/rest/v1/rpc/read_ea_club_history',r=>r.fulfill({json:{matches:[{id:'123456789',at:'2026-12-20T22:00:00Z',type:'friendlyMatch',club:{score:2},opponents:[{score:0,details:{name:'Rival de prueba'}}]}]}}));
  await page.route('**/rest/v1/rpc/read_analyst_scoped_archive',r=>r.fulfill({json:[]}));
  // A sparse archive may legitimately need the model. Never let this layout
  // regression test reach a real provider or depend on an external response.
  await page.route('**/functions/v1/club-analyst',r=>r.fulfill({json:{state:'answer',answer:{text:'El equipo ganó 2-0. '+('Una observación de rendimiento para comprobar el desplazamiento del chat. ').repeat(8),sources:[]}}}));
  await page.setViewportSize({width:375,height:667});
  await page.goto(origin+'/analyst');
  const composer=page.getByTestId('analyst-composer');
  const history=page.getByTestId('analyst-history');
  const question=composer.getByRole('textbox',{name:'Tu pregunta',exact:true});
  const send=composer.getByRole('button',{name:'Enviar',exact:true});
  await question.waitFor();
  for(let i=0;i<5;i++){
    await question.fill('¿Cómo quedó el último partido?');
    await send.click();
    await history.getByRole('button',{name:'Copiar respuesta',exact:true}).nth(i).waitFor();
  }
  // Height change simulates the smaller space available above a keyboard.
  // Native keyboard avoidance is specific to iOS and still requires device QA.
  await page.setViewportSize({width:375,height:430});
  await question.focus();
  await question.fill('¿Cómo quedó el último partido?');
  const before=await composer.boundingBox();
  assert.ok(before&&before.y>=0&&before.y+before.height<=430,'the entire composer fits');
  const sendBox=await send.boundingBox();
  assert.ok(sendBox&&sendBox.y+sendBox.height<=430,'the send action fits');
  assert.equal(await history.evaluate(el=>el.scrollHeight>el.clientHeight),true,'messages overflow their own scroller');
  await history.evaluate(el=>{el.scrollTop=0;});
  const after=await composer.boundingBox();
  assert.ok(after&&Math.abs(after.y-before.y)<2,'scrolling messages does not move the composer');
  await send.click();
  await history.getByRole('button',{name:'Copiar respuesta',exact:true}).nth(5).waitFor();
  assert.equal(await question.inputValue(),'');
 }finally{await f.close();}
});

test('ordinary members can view the active captain names, without management actions', async () => {
  const f = await fixture({ clubRole: 'player' });
  const { page } = f;
  try {
    let directoryRequests = 0;
    await page.route('**/rest/v1/club_members?*', route => {
      const args = new URL(route.request().url()).searchParams;
      if (args.get('role') !== 'eq.admin') return route.fallback();
      assert.equal(args.get('club_id'),'eq.00000000-0000-4000-8000-000000000903');
      assert.equal(args.get('is_active'),'eq.true');
      assert.equal(args.get('select'),'id,profiles!club_members_user_id_fkey(username)');
      directoryRequests++;
      return route.fulfill({ json: [
        { id: 'captain-1', profiles: { username: 'Capitana Alba' } },
        { id: 'captain-2', profiles: { username: 'Capitán Bruno' } },
      ] });
    });
    // The member home legitimately checks Premium to decide whether to show
    // the chronicle preview. The read-only captain directory itself must not
    // request the management quota or change a captain's role.
    const dashboardPremium=page.waitForRequest(req=>req.url().endsWith('/read_club_premium'));
    await page.goto(origin+'/home');
    await dashboardPremium;
    const premiumBefore=f.requests.filter(req=>req.endpoint==='read_club_premium').length;
    await page.getByRole('button',{name:'Abrir menú del club',exact:true}).click();
    await page.getByTestId('club-side-menu').getByRole('button',{name:'Capitanes',exact:true}).click();
    await page.waitForURL('**/club-settings');
    await page.getByText('Capitana Alba',{exact:true}).waitFor();
    await page.getByText('Capitán Bruno',{exact:true}).waitFor();
    assert.ok(directoryRequests>0);
    assert.equal(await page.getByRole('button',{name:/Designar|Quitar capitanía/}).count(),0);
    assert.equal(f.requests.some(req=>req.endpoint==='set_club_member'),false);
    assert.equal(f.requests.filter(req=>req.endpoint==='read_club_premium').length,premiumBefore);
    await page.getByRole('button',{name:'Volver',exact:true}).click();
    await page.waitForURL('**/home');
  } finally { await f.close(); }
});

for (const state of ['premium', 'free', 'error']) {
  test(`Total por jugador only shows the Prémium modal after an explicit denial (${state})`, async () => {
    const f = await fixture({clubRole:'admin'});
    const {page}=f;
    let grant;
    const waiting = new Promise(resolve => { grant = resolve; });
    let checks=0, totals=0;
    try {
      await page.addInitScript(() => {
        window.__premiumModalSeen = false;
        const observer = new MutationObserver(() => {
          if (document.body?.textContent?.includes('⭐ Funcionalidad Prémium')) window.__premiumModalSeen = true;
        });
        observer.observe(document, {childList:true, characterData:true, subtree:true});
      });
      await page.route(/\/rest\/v1\/rpc\/list_call_up_history(?:_ratings)?$/,route=>route.fulfill({json:[]}));
      await page.route('**/rest/v1/rpc/read_club_premium',async route=>{
        checks++;
        assert.equal(route.request().postDataJSON().p_club_id,'00000000-0000-4000-8000-000000000903');
        await waiting;
        if(state==='error' && checks===1) return route.fulfill({status:503,json:{message:'Temporary failure'}});
        return route.fulfill({json:state!=='free'});
      });
      await page.route('**/rest/v1/rpc/get_call_up_player_totals',route=>{
        totals++;
        return route.fulfill({json:[{player_id:'history-player',player_name:'Historial Uno',available_count:3,backup_count:1,total_call_ups:4,substitute_count:1,pending_non_backup_count:0,longest_unavailable_streak:0,average_response_seconds:60}]});
      });
      await page.goto(origin+'/call-up-history');
      await page.getByRole('button',{name:'Total por jugador',exact:true}).click();
      await page.getByText('Comprobando acceso Prémium…',{exact:true}).waitFor();
      const modal=page.getByText('⭐ Funcionalidad Prémium',{exact:true});
      assert.equal(await modal.count(),0);
      assert.equal(totals,0);
      grant();
      if(state==='free') {
        await modal.waitFor();
        assert.equal(totals,0);
        assert.equal(checks,1);
        await page.getByRole('button',{name:'Regresar',exact:true}).click();
        await page.waitForURL('**/call-up-history');
        return;
      }
      if(state==='error') {
        await page.getByText('No se pudo comprobar el acceso Prémium.',{exact:true}).waitFor();
        assert.equal(await modal.count(),0);
        assert.equal(totals,0);
        await page.getByRole('button',{name:'Reintentar',exact:true}).click();
      }
      await page.getByText('Historial Uno',{exact:true}).waitFor();
      await page.getByText('Disponibilidad: 4 de 4',{exact:true}).waitFor();
      assert.equal(await page.evaluate(()=>window.__premiumModalSeen),false);
      assert.equal(checks,state==='premium'?1:2);
      assert.equal(totals,1,'rendering the data must not restart either request');
    } finally { grant(); await f.close(); }
  });
}

test('club picker flow hides identity, crest menu and language throughout its destinations', async () => {
  const f = await fixture({ clubRole: 'admin' });
  const { page } = f;
  const button = name => page.getByRole('button', { name, exact: true });
  const controls = [button('Abrir menú del club'), page.getByRole('button', { name: /^Sesión iniciada como / }), button('Cambiar idioma')];
  const clean = async () => {
    assert.equal(new URL(page.url()).searchParams.get('picker'), '1');
    for (const control of controls) assert.equal(await control.count(), 0);
  };
  const at = (pathname, picker = true) => page.waitForURL(url => url.pathname === pathname && (!picker || url.searchParams.get('picker') === '1'));
  const back = async () => { await button('Volver').click(); };
  try {
    await page.setViewportSize({ width: 320, height: 740 });
    await page.goto(origin + '/home');
    for (const control of controls) await control.waitFor();
    await controls[0].click();
    await page.getByRole('dialog', { name: 'Menú del club', exact: true }).getByRole('button', { name: 'Cambiar de club', exact: true }).click();
    await at('/clubs');
    await button('Entrar al club').waitFor();
    await clean();

    await button('Buscar clubes').click();
    await at('/search-clubs');
    await button('Buscar').waitFor();
    await clean();
    await button('Ver mis solicitudes').click();
    await at('/my-requests');
    await button('Buscar clubes').waitFor();
    await clean();
    await back();
    await at('/search-clubs');
    await button('Buscar').waitFor();
    await clean();
    await back();
    await at('/clubs');

    for (const [label, pathname, heading] of [
      ['Crear un club', '/create-club', 'Tu propio vestuario'],
      ['Notificaciones', '/notifications', 'Notificaciones'],
      ['Cambiar mi ID de EA', '/change-ea-id', 'Cambiar mi ID de EA'],
      ['Cambiar mi contraseña', '/change-password', 'Cambiar mi contraseña'],
    ]) {
      await button(label).click();
      await at(pathname);
      await page.getByRole('heading', { name: heading, exact: true }).last().waitFor();
      await clean();
      await back();
      await at('/clubs');
    }

    await button('Política de privacidad').click();
    await at('/privacy');
    await page.getByRole('link', { name: 'Eliminar mi cuenta', exact: true }).waitFor();
    await clean();
    await page.getByRole('link', { name: 'Eliminar mi cuenta', exact: true }).click();
    await at('/delete-account');
    await page.getByRole('heading', { name: 'Eliminar mi cuenta', exact: true }).waitFor();
    await clean();
    await button('Volver a mis clubes').click();
    await at('/clubs');
    await clean();

    await page.evaluate(() => sessionStorage.setItem('convosquad:pending-invite', JSON.stringify({
      clubId: '00000000-0000-4000-8000-000000000903', token: 'a'.repeat(64), savedAt: Date.now(),
    })));
    await page.reload();
    await button('Continuar invitación').click();
    await at('/invite');
    await button('Abrir mi club').waitFor();
    await clean();
    await button('Cancelar').click();
    await at('/clubs');
    await clean();

    await button('Entrar al club').click();
    await at('/home', false);
    for (const control of controls) await control.waitFor();
    assert.equal(new URL(page.url()).searchParams.get('picker'), null);
    await page.goto(origin + '/clubs');
    await button('Entrar al club').waitFor();
    for (const control of controls) assert.equal(await control.count(),0);
    await button('Cambiar mi ID de EA').waitFor();
    await button('Cerrar sesión').waitFor();
  } finally { await f.close(); }
});

for (const input of ['mouse', 'touch']) test(`own avatar crops with ${input}, saves in header and roster, then removes`,async()=>{
  const f = await fixture({clubRole:'admin', hasTouch: input === 'touch'});
  const {page} = f;
  const button = name => page.getByRole('button',{name, exact:true});
  const header = button('Sesión iniciada como EA-Player_9');
  const photo = scope => scope.locator('img[src^="data:image/jpeg;base64,"]');
  const open = async () => {
    await header.click();
    await page.getByRole('menuitem',{name:'Foto de perfil',exact:true}).click();
    await button('Elegir foto').waitFor();
  };
  const ops = (method) => f.requests.filter(x=>x.endpoint==='avatar-operation' && x.method===method);
  try {
    await page.goto(origin+'/roster');
    await header.waitFor();
    await page.getByTestId('profile-avatar').nth(1).waitFor();
    const before = await header.getByTestId('profile-avatar').boundingBox();
    assert.equal(before.width,26);
    assert.ok(before.x > (await header.getByText('ID: EA-Player_9',{exact:true}).boundingBox()).x);
    const png = await page.evaluate(() => {
      const canvas = document.createElement('canvas'); canvas.width=600; canvas.height=320;
      const ctx = canvas.getContext('2d'); ctx.fillStyle = '#db6774'; ctx.fillRect(0,0,600,320); ctx.fillStyle = '#1644dd'; ctx.fillRect(390,0,210,320);
      return canvas.toDataURL('image/png').split(',')[1];
    });
    await open();
    const choose = page.waitForEvent('filechooser');
    await button('Elegir foto').click();
    await (await choose).setFiles({name:'avatar.png',mimeType:'image/png',buffer:Buffer.from(png,'base64')});
    const frame = page.getByTestId('avatar-crop-frame');
    await frame.waitFor();
    assert.equal(ops('POST').length,0);
    await button('Cancelar').click();
    assert.equal(await frame.count(),0);
    assert.equal(await button('Guardar').isDisabled(),true);
    const chooseAgain = page.waitForEvent('filechooser');
    await button('Elegir foto').click();
    await (await chooseAgain).setFiles({name:'avatar.png',mimeType:'image/png',buffer:Buffer.from(png,'base64')});
    await frame.waitFor();
    await button('Acercar').click();
    await button('Acercar').click();
    const box = await frame.boundingBox();
    if (input === 'touch') await swipeTouch(page, { x:box.x+box.width*.85, y:box.y+box.height*.5, dx:-box.width*.75, dy:0 });
    else {
      await page.mouse.move(box.x+box.width*.85,box.y+box.height*.5);
      await page.mouse.down();
      await page.mouse.move(box.x+box.width*.1,box.y+box.height*.5,{steps:10});
      await page.mouse.up();
    }
    await button('Usar recorte').click();
    await photo(page).waitFor();
    assert.equal(ops('POST').length,0);
    await button('Guardar').click();
    await photo(header).waitFor();
    const card = page.getByText('EA-Player_9',{exact:true}).first().locator('../..');
    await photo(card).waitFor();
    const top = await header.getByTestId('profile-avatar').boundingBox();
    const roster = await card.getByTestId('profile-avatar').boundingBox();
    assert.equal(top.width,26); assert.equal(roster.width,44);
    const [{body: sent}] = ops('POST');
    assert.ok(sent.jpeg_base64.length < 32768);
    assert.equal(Buffer.from(sent.jpeg_base64,'base64').subarray(0,3).toString('hex'),'ffd8ff');
    const size = await page.evaluate(async data => {
      const img = new Image(); img.src = 'data:image/jpeg;base64,'+data; await img.decode();
      return [img.width,img.height];
    },sent.jpeg_base64);
    assert.deepEqual(size,[128,128]);
    assert.ok(sent.detail_jpeg_base64 && sent.detail_jpeg_base64.length < 393216);
    const detailSize=await page.evaluate(async data=>{const img=new Image();img.src='data:image/jpeg;base64,'+data;await img.decode();return [img.width,img.height];},sent.detail_jpeg_base64);
    assert.ok(detailSize[0]>128 && detailSize[0]===detailSize[1] && detailSize[0]<=768);
    // Opening the roster image must fetch the detail, not stretch the thumbnail.
    await button('Ampliar foto de EA-Player_9').click();
    const expanded=page.getByTestId('expanded-profile-avatar');
    await expanded.waitFor();
    await page.waitForFunction(expected=>{const node=document.querySelector('[data-testid=expanded-profile-avatar]');return (node?.tagName==='IMG'?node:node?.querySelector('img'))?.getAttribute('src')===expected;},'data:image/jpeg;base64,'+sent.detail_jpeg_base64);
    await button('Cerrar').click();
    await expanded.waitFor({state:'hidden'});
    const pixel = await page.evaluate(async data => {
      const img = new Image(); img.src = 'data:image/jpeg;base64,'+data; await img.decode();
      const canvas = document.createElement('canvas'); canvas.width=128; canvas.height=128;
      const ctx = canvas.getContext('2d'); ctx.drawImage(img,0,0);
      return Array.from(ctx.getImageData(64,64,1,1).data);
    },sent.jpeg_base64);
    assert.ok(pixel[2] > 170 && pixel[0] < 65, 'the saved crop contains the far-right blue region, not the original center');
    assert.ok(ops('GET').some(op=>op.filter.includes(',')), 'one roster query contains multiple member IDs');
    await open();
    await button('Quitar foto').click();
    await button('Cancelar').click();
    assert.equal(ops('DELETE').length,0);
    await photo(header).waitFor();
    await open();
    await button('Quitar foto').click();
    await button('Guardar').click();
    await photo(header).waitFor({state:'hidden'});
    await photo(card).waitFor({state:'hidden'});
    assert.equal(ops('DELETE').length,1);
    assert.equal((await header.getByTestId('profile-avatar').boundingBox()).width,26);
    assert.equal((await card.getByTestId('profile-avatar').boundingBox()).width,44);
  } finally { await f.close(); }
});


for(const avatarDetailBackendMissing of [false,true]) test(`legacy roster avatar opens at thumbnail size without artificial upscaling (old backend: ${avatarDetailBackendMissing})`,async()=>{
 const f=await fixture({clubRole:'admin',avatarDetailBackendMissing});
 try {
  await f.page.goto(origin+'/roster');
  const data=await f.page.evaluate(()=>{const canvas=document.createElement('canvas');canvas.width=128;canvas.height=128;const ctx=canvas.getContext('2d');ctx.fillStyle='#ff8040';ctx.fillRect(0,0,128,128);return canvas.toDataURL('image/jpeg').split(',')[1]});
  f.seedAvatar(data);
  await f.page.reload();
  const tap=f.page.getByRole('button',{name:'Ampliar foto de EA-Player_9',exact:true});
  await tap.waitFor();
  assert.equal(f.requests.some(r=>r.endpoint==='avatar-operation' && r.method==='GET' && r.select?.includes('detail_jpeg_base64')),false);
  await tap.click();
  const viewer=f.page.getByTestId('expanded-profile-avatar');
  await viewer.waitFor();
  await f.page.getByText('Esta foto solo se guardó como miniatura. Para verla con más detalle, hay que volver a subirla.',{exact:true}).waitFor();
  assert.ok((await viewer.boundingBox()).width<=128);
  await f.page.getByRole('button',{name:'Cerrar',exact:true}).click();
  await viewer.waitFor({state:'hidden'});
 } finally {await f.close();}
});

test('a captain can add, edit and clear the optional trial date', async()=>{
  const f=await fixture({clubRole:'admin'});
  const {page}=f;
  const button = name=>page.getByRole('button',{name,exact:true});
  const writes = ()=>f.requests.filter(r=>r.endpoint==='save_scheduled_club_trial');
  try {
    await page.goto(origin+'/roster');
    await button('Añadir prueba').click();
    await page.getByLabel('Nombre de la prueba',{exact:true}).fill('Prueba agendada');
    assert.equal(await page.getByLabel('Fecha de la prueba',{exact:true}).count(),0);
    await button('Programar fecha (opcional)').click();
    await page.getByLabel('Fecha de la prueba',{exact:true}).fill('2027-04-15');
    await button('Guardar prueba').click();
    await page.waitForURL('**/roster');
    await button('Editar prueba de Prueba agendada').waitFor();
    await page.getByText(/^Fecha de la prueba:/).filter({visible:true}).last().waitFor();
    assert.equal(writes().at(-1).body.p_scheduled_on,'2027-04-15');
    await button('Editar prueba de Prueba agendada').click();
    const date=page.getByLabel('Fecha de la prueba',{exact:true});
    await date.waitFor();
    assert.equal(await date.inputValue(),'2027-04-15');
    await date.fill('2027-04-19');
    await button('Guardar prueba').click();
    await page.waitForURL('**/roster');
    assert.equal(writes().at(-1).body.p_scheduled_on,'2027-04-19');
    await button('Editar prueba de Prueba agendada').click();
    await button('Quitar fecha').click();
    await button('Guardar prueba').click();
    await page.waitForURL('**/roster');
    await button('Editar prueba de Prueba agendada').waitFor();
    assert.equal('p_scheduled_on' in writes().at(-1).body,false);
    await page.getByText(/^Fecha de la prueba:/).filter({visible:true}).last().waitFor({state:'hidden'});
  } finally {await f.close();}
});

test('only the five club tabs display account controls, not player editing or trial forms', async()=>{
  const f = await fixture({clubRole:'admin'});
  const {page} = f;
  const button = name => page.getByRole('button',{name,exact:true});
  const controls = [button('Abrir menú del club'), button('Sesión iniciada como EA-Player_9'), button('Cambiar idioma')];
  try {
    await page.goto(origin+'/home');
    for (const [label,path] of [['Inicio','home'],['Plantilla','roster'],['Convocatoria','call-up'],['VPG','competitions'],['Analista','analyst']]) {
      await page.getByRole('tab',{name:label,exact:true}).click();
      await page.waitForURL('**/'+path);
      for (const control of controls) await control.waitFor();
    }
    await page.getByRole('tab',{name:'Plantilla',exact:true}).click();
    await button('Editar Candidate').click();
    await page.getByRole('heading',{name:'Editar ficha',exact:true}).waitFor();
    for (const control of controls) assert.equal(await control.count(),0);
    await button('Volver').click();
    await page.waitForURL('**/roster');
    await button('Añadir prueba').click();
    await page.getByRole('heading',{name:'Añadir prueba',exact:true}).waitFor();
    for (const control of controls) assert.equal(await control.count(),0);
    await button('Volver').click();
    await page.waitForURL('**/roster');
    for (const control of controls) await control.waitFor();
  } finally { await f.close(); }
});

test('ID menu options share an aligned icon and text column', async()=>{
  const f = await fixture({clubRole:'admin'});
  const {page}=f;
  try {
    await page.setViewportSize({width:320,height:680});
    await page.goto(origin+'/home');
    await page.getByRole('button',{name:'Sesión iniciada como EA-Player_9',exact:true}).click();
    const rows = page.getByRole('menuitem');
    await rows.first().waitFor();
    assert.deepEqual(await rows.allTextContents(),['Foto de perfil','Cambiar mi ID de EA','Cerrar sesión','Eliminar mi cuenta']);
    const layout = await rows.evaluateAll(items => items.map(item=>{
      const icon=item.querySelector('svg');
      const text=[...item.children].at(-1);
      const ix=icon?.getBoundingClientRect(),tx=text.getBoundingClientRect();
      return { x:ix?.x,width:ix?.width,labelX:tx.x,hidden:icon?.getAttribute('aria-hidden') };
    }));
    assert.ok(layout.every(row=>row.width===20 && row.hidden==='true' && row.x===layout[0].x && row.labelX===layout[0].labelX));
  } finally { await f.close(); }
});

test('Inicio puts the current call-up first and clamps the private chronicle preview', async () => {
  const f=await fixture({clubRole:'admin',performance:true,ratingFuture:true});
  const p=f.page;
  try {
    await p.setViewportSize({width:320,height:650});
    const excerpt='Una observación muy extensa sobre cómo salió jugando el equipo. '.repeat(11).trim();
    await p.route('**/rest/v1/rpc/read_club_premium', r=>r.fulfill({json:true}));
    await p.route('**/rest/v1/rpc/read_latest_published_club_chronicle', r=>r.fulfill({json:null}));
    await p.route('**/rest/v1/rpc/read_latest_club_chronicle', r=>r.fulfill({json:{
      callId:f.ratingCall.id, startsAt:f.ratingCall.starts_at, timezone:'UTC', headline:'Resumen ficticio', excerpt,
    }}));
    await p.goto(origin+'/home');
    const active=p.getByText('Activa',{exact:true});
    const preview=p.getByText(excerpt,{exact:true});
    await active.waitFor();
    await preview.waitFor();
    assert.ok((await active.boundingBox()).y < (await preview.boundingBox()).y);
    assert.ok((await active.boundingBox()).y < (await p.getByText('El vestuario',{exact:true}).boundingBox()).y);
    assert.equal(await preview.evaluate(el=>getComputedStyle(el).webkitLineClamp),'2');
    assert.equal(await p.getByRole('button',{name:'Leer crónica',exact:true}).count(),1);
  } finally { await f.close(); }
});

test('Inicio shows no call-up for today even when there is a later one', async () => {
  const f=await fixture({clubRole:'player'});
  const p=f.page;
  try {
    const start=new Date(Date.now()+36*3600000);
    const later={...f.ratingCall,status:'open',starts_at:start.toISOString(),
      local_date:start.toISOString().slice(0,10),ends_at:new Date(+start+3600000).toISOString()};
    await p.route('**/rest/v1/call_ups?*',r=>r.fulfill({json:[later]}));
    await p.goto(origin+'/home');
    const empty=p.getByText('No hay convocatoria disponible para hoy.',{exact:true});
    const future=p.getByText('Próxima convocatoria',{exact:true});
    await empty.waitFor();
    await future.waitFor();
    assert.ok((await empty.boundingBox()).y < (await p.getByText('El vestuario',{exact:true}).boundingBox()).y);
    assert.ok((await empty.boundingBox()).y < (await future.boundingBox()).y);
  } finally { await f.close(); }
});
