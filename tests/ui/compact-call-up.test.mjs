import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { existsSync, readFileSync, statSync, mkdirSync } from 'node:fs';
import { createServer } from 'node:http';
import path from 'node:path';
import process from 'node:process';
import { after, before, test } from 'node:test';
import { chromium } from 'playwright';

let browser, server, origin;
const root = path.resolve(process.env.CONVOSQUAD_UI_ROOT ?? 'dist-ui');
const userId = '00000000-0000-4000-8000-000000000001';
const clubId = '00000000-0000-4000-8000-000000000002';
const callId = '00000000-0000-4000-8000-000000000003';
const categories = ['goalkeepers', 'centre_backs', 'wide_backs', 'midfielders', 'attackers', 'backups'];
const statuses = ['available', 'unavailable', 'backup', 'unanswered'];
const stateLabels = ['Disponibles', 'No disponibles', 'Backup', 'Pendientes'];
const rowName = index => index === 0 ? 'UnNombreEAEspecialmenteLargoQueDebeSeguirSiendoLegible' : `Jugador_${index + 1}`;

before(async () => {
  server = createServer((req, res) => {
    const requestPath = new URL(req.url, 'http://localhost').pathname;
    let file = path.resolve(root, '.' + decodeURIComponent(requestPath));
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

async function fixture({ width = 390, role = 'player', empty = false, status = 'open', linked = true, cooldown = false, historical = false, selectedCall = false, expandPanels = true, noCall = false, retained = false, closesAt = null, clockTime = null, endsAt = null, ratingsEnabled = false, ratingPublished = true, ownAvailability = null, chronicleReview = null, rosterGuests = false, guestBackendMissing = false } = {}) {
  const context = await browser.newContext({ locale: 'es-ES', viewport: { width, height: 844 } });
  const page = await context.newPage();
  if (clockTime !== null) await page.clock.install({time: clockTime});
  page.setDefaultTimeout(10000);
  const errors = [], unexpected = [], channels = [];
  let initialReloadComplete;
  const initialReload = new Promise(resolve => { initialReloadComplete = resolve; });
  const data = { reviewWrites: [], reads: 0, snapshotReads: 0, writes: 0, trialAdds: 0, decisionWrites: 0, updates: 0, scheduleUpdates: [], restarts: 0, deletions: 0, privateReads: 0, decisionReads: 0, trialRemovals: 0, aidRemovals: 0, refreshes: 0, release: null, rejectNext: false };
  page.on('pageerror', error => errors.push(error.message));
  const date = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
  const call = { id: callId, club_id: clubId, starts_at: `${date}T20:00:00Z`, local_date: date, timezone: 'Europe/Madrid', status, ends_at: endsAt ?? new Date(Date.parse(`${date}T22:00:00Z`)).toISOString(), evaluation_at: ratingsEnabled ? endsAt ?? `${date}T22:00:00Z` : null, status_version: 1, closes_at: closesAt, created_by: userId, created_at: `${date}T00:00:00Z`, updated_at: `${date}T00:00:00Z` };
  const pastId = '00000000-0000-4000-8000-000000000004';
  const pastCall = { ...call, id: pastId, local_date: '2020-01-01', starts_at: '2020-01-01T20:00:00Z', ends_at: '2020-01-01T22:00:00Z' };
  const players = empty ? [] : Array.from({ length: 24 }, (_, index) => ({
    id: `snapshot-${index}`, club_id: clubId, call_up_id: callId, source_player_id: `player-${index}`,
    user_id: index === 3 ? (linked ? userId : null) : index === 4 ? null : `other-${index}`,
    ea_id_snapshot: rowName(index), jersey_number_snapshot: index + 1, position_snapshot: 'MC',
    category_snapshot: categories[Math.floor(index / 4)], sort_order_snapshot: index, availability: statuses[index % 4],
    responded_at: null, created_at: call.created_at, updated_at: call.updated_at, decision_locked: retained && index === 3,
  }));
  if (ownAvailability && players[3]) players[3].availability = ownAvailability;
  if (cooldown && players[3]) { players[3].availability = 'available'; players[3].responded_at = new Date().toISOString(); }
  const privateContacts = [];
  const guestVotes = new Map();
  const rosterHelpers = rosterGuests ? [{id:'retained-helper',name:'Ayuda prevista'}] : [];
  const rosterTrials = rosterGuests ? [{id:'retained-trial',ea_id:'Prueba prevista',status:'active'}] : [];
  let decisionLock = retained ? {availability:'available'} : null;
  const aids = [{id: 'aid', body: 'Ayuda fuera del total', sort_order: 0}];
  const trialSnapshots = [{ id: 'trial', call_up_id: callId, club_id: clubId, source_trial_id: 'trial-source', ea_id_snapshot: 'Trial_fuera_del_total', jersey_number_snapshot: 99, position_snapshot: 'MC', notes_snapshot: null }];
  const user = { id: userId, aud: 'authenticated', role: 'authenticated', email: 'fixture@example.test', app_metadata: {}, user_metadata: {}, last_sign_in_at: new Date().toISOString(), created_at: call.created_at };
  const expiry = Math.floor((clockTime === null ? Date.now() : new Date(clockTime).getTime()) / 1000) + 7200;
  const jwt = `${Buffer.from('{}').toString('base64url')}.${Buffer.from(JSON.stringify({ sub: userId, exp: expiry })).toString('base64url')}.fixture`;
  await context.addInitScript(({ user, jwt, expiry }) => {
    localStorage.setItem('sb-auth-auth-token', JSON.stringify({ access_token: jwt, refresh_token: 'fixture-refresh', token_type: 'bearer', expires_in: 3600, expires_at: expiry, user }));
  }, { user, jwt, expiry });
  await context.route('https://**/*', route => { if (new URL(route.request().url()).hostname === 'auth.example.test') return route.fallback(); unexpected.push('Blocked external HTTP request'); return route.abort(); });
  await context.routeWebSocket('**/realtime/v1/websocket*', socket => {
    socket.onMessage(message => {
      const raw = JSON.parse(String(message));
      const frame = Array.isArray(raw) ? { join_ref: raw[0], ref: raw[1], topic: raw[2], event: raw[3], payload: raw[4] } : raw;
      function send(event, payload) {
        const reply = { join_ref: frame.join_ref, ref: frame.ref, topic: frame.topic, event, payload };
        socket.send(JSON.stringify(Array.isArray(raw) ? [reply.join_ref, reply.ref, reply.topic, reply.event, reply.payload] : reply));
      }
      if (frame.event === 'phx_join') {
        const bindings = frame.payload.config.postgres_changes.map((binding, index) => ({ ...binding, id: index + 1 }));
        channels.push({ send, bindings });
        send('phx_reply', { status: 'ok', response: { postgres_changes: bindings } });
      } else if (frame.event === 'heartbeat' || frame.event === 'phx_leave') send('phx_reply', { status: 'ok', response: {} });
    });
  });
  await context.route('**/*', async route => {
    const request = route.request(), url = new URL(request.url());
    if (url.origin === origin) return route.continue();
    if (url.hostname !== 'auth.example.test') { unexpected.push(url.hostname); return route.abort(); }
    const endpoint = url.pathname.split('/').at(-1);
    if (endpoint === 'profile_avatars' && request.method() === 'GET') return route.fulfill({json:[]});
    if(endpoint === 'list_player_link_requests') return route.fulfill({json:[]});
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204 });
    if (request.method() !== 'GET') {
      if (endpoint === 'read_club_premium') return route.fulfill({json:Boolean(chronicleReview)});
      if (chronicleReview && endpoint === 'read_call_up_ea_review') return route.fulfill({json:chronicleReview});
      if (chronicleReview && endpoint === 'save_call_up_ea_review') {
        const payload = request.postDataJSON();
        data.reviewWrites.push(payload);
        chronicleReview.revision = 'r2';
        chronicleReview.aiDraft = null;
        for (const match of chronicleReview.matches) match.selected = payload.p_match_ids.includes(match.id);
        return route.fulfill({json:chronicleReview});
      }
      if (endpoint === 'read_club_ea_link') return route.fulfill({json:null});
      if (endpoint === 'read_club_tournament_record') return route.fulfill({json:{vpgHonours:[]}});
      if (endpoint === 'read_club_dashboard_records') return route.fulfill({json:{leaders:{},goalkeepers:[],callRank:[]}});
      if (endpoint === 'list_roster_helpers') return route.fulfill({json:rosterHelpers});
      if (endpoint === 'list_roster_notification_status') return route.fulfill({json:[]});
      if (endpoint === 'list_rating_call_ups') return route.fulfill({json: []});
      if (endpoint === 'read_rating_lineup') { assert.equal(role,'admin'); return route.fulfill({json:{published:ratingPublished,entryIds:[]}}); }
      if (endpoint === 'delete_cancelled_call_up') {
        assert.equal(role,'admin');assert.equal(call.status,'cancelled');
        assert.deepEqual(request.postDataJSON(),{p_call_up_id:callId,p_expected_version:call.status_version});
        data.deletions++;
        return route.fulfill({json:null});
      }
      if (endpoint === 'set_club_decision_lock') {
        data.decisionWrites++;
        const body = request.postDataJSON();
        assert.equal(body.p_club_id, clubId);
        if (body.p_enabled || body.p_call_up_player_id !== undefined) assert.equal(body.p_call_up_player_id, 'snapshot-3');
        decisionLock = body.p_enabled ? {availability: players[3].availability} : null;
        players[3].decision_locked = body.p_enabled;
        return route.fulfill({json: body.p_enabled});
      }
      if (endpoint === 'set_preferred_language' || endpoint === 'record_account_activity') return route.fulfill({json: null});
      if (endpoint === 'include_roster_trial_in_call_up' || endpoint === 'include_roster_aid_in_call_up') {
        assert.equal(role,'admin');
        const body = request.postDataJSON();
        assert.equal(body.p_call_up_id,callId);
        if (endpoint.includes('trial')) {
          assert.equal(body.p_trial_id,'retained-trial');
          trialSnapshots.push({id:'planned-trial',call_up_id:callId,club_id:clubId,source_trial_id:body.p_trial_id,ea_id_snapshot:rosterTrials[0].ea_id});
        } else {
          assert.equal(body.p_guest_id,'retained-helper');
          aids.push({id:'planned-aid',body:rosterHelpers[0].name,lineup_guest_id:body.p_guest_id,sort_order:aids.length});
        }
        return route.fulfill({status:204});
      }
      if (endpoint === 'set_call_up_guest_availability') {
        assert.equal(role,'admin');
        const body=request.postDataJSON();
        assert.equal(body.p_call_up_id,callId); assert.equal(body.p_local_date,call.local_date);
        assert.ok((body.p_kind==='trial' ? trialSnapshots : aids).some(entry=>entry.id===body.p_entry_id));
        if (data.rejectGuest) { data.rejectGuest=false; return route.fulfill({status:403,json:{code:'42501',message:'Denied'}}); }
        guestVotes.set(body.p_entry_id,{trial_id:body.p_kind==='trial'?body.p_entry_id:null,aid_id:body.p_kind==='aid'?body.p_entry_id:null,available:body.p_available});
        return route.fulfill({status:204});
      }
      if (endpoint === 'save_call_up_contact') {
        assert.equal(role, 'admin');
        const body = request.postDataJSON();
        assert.equal(body.p_call_up_id, callId);
        const key = body.p_kind === 'trial' ? 'trial_id' : 'aid_id';
        const index = privateContacts.findIndex(contact => contact[key] === body.p_entry_id);
        if (index >= 0) privateContacts.splice(index, 1);
        if (body.p_phone) privateContacts.push({id: 'saved-contact', [key]: body.p_entry_id, phone: body.p_phone});
        return route.fulfill({json: null});
      }
      if (endpoint === 'remove_call_up_trial') {
        assert.equal(role, 'admin'); data.trialRemovals++;
        const index = trialSnapshots.findIndex(trial => trial.id === request.postDataJSON().p_trial_id);
        trialSnapshots.splice(index, 1);
        return route.fulfill({json: null});
      }
      if (endpoint === 'save_call_up_aid_with_contact') {
        assert.equal(role, 'admin');
        const body = request.postDataJSON();
        const aid = body.p_aid_id ? aids.find(aid => aid.id === body.p_aid_id) : {id: 'new-aid', sort_order: aids.length};
        aid.body = body.p_body;
        if (!body.p_aid_id) aids.push(aid);
        if (body.p_phone) privateContacts.push({id: 'aid-contact', aid_id: aid.id, phone: body.p_phone});
        return route.fulfill({json: aid});
      }
      if (endpoint === 'call_up_aids' && request.method() === 'DELETE') {
        assert.equal(role, 'admin'); data.aidRemovals++;
        const index = aids.findIndex(aid => `eq.${aid.id}` === url.searchParams.get('id'));
        aids.splice(index, 1);
        return route.fulfill({status: 204});
      }
      if (endpoint === 'update_call_up_with_end') {
        assert.equal(role, 'admin');
        const body = request.postDataJSON();
        assert.equal(body.p_call_up_id, callId);
        call.status = body.p_status; call.starts_at = body.p_starts_at; call.ends_at = body.p_ends_at; call.evaluation_at = body.p_ratings_enabled ? body.p_ends_at : null; call.status_version++; call.updated_at = new Date().toISOString();
        data.updates++; data.scheduleUpdates.push(body);
        return route.fulfill({json: call});
      }
      if (endpoint === 'restart_call_up') {
        assert.equal(role, 'admin');
        const body = request.postDataJSON();
        assert.equal(body.p_call_up_id, callId);
        assert.equal(body.p_expected_version, call.status_version);
        data.restarts++; call.status = 'open'; call.status_version += 2;
        call.updated_at = new Date().toISOString();
        for (const player of players) { player.availability = 'unanswered'; player.responded_at = null; }
        return route.fulfill({json: call});
      }
      if (endpoint === 'add_call_up_trial_with_contact') {
        assert.equal(role, 'admin');
        const body = request.postDataJSON();
        assert.equal(body.p_call_up_id, callId);
        assert.equal('p_ea_id' in body, false);
        const snapshot = { id: 'added-trial', call_up_id: callId, club_id: clubId, source_trial_id: 'trial-source-added', ea_id_snapshot: body.p_name, jersey_number_snapshot: null, position_snapshot: null, notes_snapshot: null };
        trialSnapshots.push(snapshot); data.trialAdds++;
        if (body.p_phone) privateContacts.push({id: 'trial-contact', trial_id: snapshot.id, phone: body.p_phone});
        return route.fulfill({ json: snapshot });
      }
      if (endpoint === 'refresh_call_up_roster') {
        assert.equal(role, 'admin');
        const body = request.postDataJSON();
        assert.equal(body.p_call_up_id, callId);
        assert.equal(body.p_reopen, status === 'cancelled');
        data.refreshes++;
        players[15].category_snapshot = 'attackers';
        if (body.p_reopen) call.status = 'open';
        call.updated_at = new Date().toISOString();
        return route.fulfill({ json: call });
      }
      if (endpoint !== 'respond_to_call_up') { unexpected.push(endpoint); return route.abort(); }
      data.writes++;
      const body = request.postDataJSON();
      assert.equal(body.p_call_up_player_id, 'snapshot-3', 'even administrators must only write their own response');
      await new Promise(resolve => { data.release = resolve; });
      data.release = null;
      if (data.rejectNext) { data.rejectNext = false; return route.fulfill({ status: 403, json: { code: '42501', message: 'Denied' } }); }
      players[3].availability = body.p_availability;
      return route.fulfill({ json: players[3] });
    }
    data.reads++;
    let result;
    if (endpoint === 'clubs') result = [{ id: clubId, name: 'Club de prueba', description: '', timezone: call.timezone }];
    else if (endpoint === 'club_members') result = [{ id: 'member', club_id: clubId, user_id: userId, role, is_active: true }];
    else if (endpoint === 'profiles') result = { id: userId, username: 'fixture' };
    else if (endpoint === 'players') result = players.map(row => ({ id: row.source_player_id, club_id: clubId, ea_id: row.ea_id_snapshot, jersey_number: row.jersey_number_snapshot, category: row.category_snapshot, sort_order: row.sort_order_snapshot, position: row.position_snapshot, user_id: row.user_id, is_active: true }));
    else if (endpoint === 'call_ups' && noCall) result = request.headers().accept?.includes('object') ? null : [];
    else if (endpoint === 'call_ups') result = request.headers().accept?.includes('object') ? (url.searchParams.get('id') === `eq.${pastId}` ? pastCall : call) : data.deletions ? [] : [call];
    else if (endpoint === 'call_up_players') { result = players; data.snapshotReads++; }
    else if (endpoint === 'club_decision_locks') { data.decisionReads++; assert.equal(url.searchParams.get('club_id'), `eq.${clubId}`); assert.equal(url.searchParams.get('user_id'), `eq.${userId}`); result = decisionLock ? [decisionLock] : []; }
    else if (endpoint === 'call_up_trials') result = trialSnapshots;
    else if (endpoint === 'call_up_trial_notes') { assert.equal(role, 'admin'); result = [{trial_id: 'trial', notes: 'Valoración privada de la convocatoria'}]; }
    else if (endpoint === 'call_up_aids') result = aids;
    else if (endpoint === 'call_up_guest_votes') { if (guestBackendMissing) return route.fulfill({status:404,json:{code:'PGRST205',message:'Table not found'}}); result = [...guestVotes.values()].filter(vote=>vote.available); }
    else if (endpoint === 'call_up_contacts') { assert.equal(role, 'admin'); data.privateReads++; result = privateContacts; }
    else if (endpoint === 'club_trial_notes') { assert.equal(role, 'admin'); result = []; }
    else if (endpoint === 'club_trial_contacts') { assert.equal(role, 'admin'); assert.equal(url.searchParams.get('club_id'), `eq.${clubId}`); result = []; }
    else if (endpoint === 'club_trials') result = rosterTrials;
    else if (endpoint === 'notification_preferences' || endpoint === 'join_requests') result = [];
    else { unexpected.push(endpoint); return route.abort(); }
    if (data.holdBackgroundReads && (endpoint === 'call_up_players' || endpoint === 'call_up_aids')) {
      if (endpoint === 'call_up_players') data.backgroundSnapshotHeld = true;
      await data.holdBackgroundReads;
    }
    await route.fulfill({ json: result });
    if (data.snapshotReads >= (status === 'open' ? 3 : 2)) initialReloadComplete();
  });
  function emit(index, availability) {
    players[index].availability = availability;
    for (const channel of channels) {
      const binding = channel.bindings.find(binding => binding.table === 'call_up_players' && binding.event === 'UPDATE');
      if (!binding) continue;
      channel.send('postgres_changes', { ids: [binding.id], data: { schema: 'public', table: 'call_up_players', type: 'UPDATE', columns: [], record: players[index], old_record: {}, commit_timestamp: new Date().toISOString() } });
    }
  }
  function emitGuestVote(id, kind, available) {
    const record = {trial_id:kind==='trial'?id:null,aid_id:kind==='aid'?id:null,call_up_id:callId,club_id:clubId,available};
    guestVotes.set(id,record);
    for (const {send,bindings} of channels) {
      const binding=bindings.find(binding=>binding.table==='call_up_guest_votes' && binding.event==='UPDATE');
      if (binding) send('postgres_changes',{ids:[binding.id],data:{schema:'public',table:'call_up_guest_votes',type:'UPDATE',columns:[],record,old_record:{},commit_timestamp:new Date().toISOString()}});
    }
  }
  await page.goto(chronicleReview ? `${origin}/historical-call-up?id=${pastId}&chronicle=1` : `${origin}/call-up${historical ? `?id=${pastId}&history=1` : selectedCall ? `?id=${callId}` : ''}`);
  if (noCall) {
    await page.getByText('No hay convocatorias accesibles en este club.',{exact:true}).waitFor();
    return { context, page, data, players, emit, emitGuestVote, close };
  }
  await page.getByRole('button', { name: `Todos: ${players.length}. Filtrar convocatoria`, exact: true }).waitFor();
  // Club context, screen snapshot, then the initial Realtime reconciliation.
  await initialReload;
  await page.waitForFunction(() => !document.body.innerText.includes('Cargando convocatoria'));
  if (!historical && !empty && linked && status === 'open' && !cooldown && (!closesAt || Date.parse(closesAt) > (clockTime === null ? Date.now() : new Date(clockTime).getTime()))) await page.getByRole('button', { name: 'Disponible para Jugador_4', exact: true, disabled: false }).waitFor();
  if (expandPanels) {
    for (const panel of await page.getByRole('button', {name: /^(PORTEROS|CENTRALES|LATERALES \/ CARRILEROS|CENTROCAMPISTAS|ATACANTES|BACKUPS|PRUEBAS|AYUDAS) \(\d+\)$/}).all()) {
      if (await panel.getAttribute('aria-expanded') === 'false') await panel.click();
    }
  }
  async function close() { assert.deepEqual(errors, []); assert.deepEqual(unexpected, []); await context.close(); }
  return { context, page, data, players, emit, emitGuestVote, close };
}

for (const width of [320, 390, 1280]) test(`filas compactas, paneles y filtros accesibles a ${width}px`, async () => {
  const f = await fixture({ width }); const { page } = f;
  try {
    assert.equal(await page.getByRole('button', { name: 'Historial de convocatorias', exact: true }).count(), 0);
    assert.equal(await page.getByRole('button', { name: 'Actualizar convocatoria', exact: true }).count(), 0);
    assert.equal(await page.getByText('Actualización en directo', { exact: true }).count(), 0);
    assert.equal(await page.getByRole('button', { name: 'Consulta el 11', exact: true }).count(), 1);
    const rows = page.locator('[data-testid^="call-up-player-"]:visible');
    assert.equal(await rows.count(), 24);
    const filters = page.getByTestId('call-up-filters');
    assert.equal(await filters.getByRole('button').count(), 5);
    assert.equal(await page.getByRole('button', {name: /\. Filtrar convocatoria$/}).count(), 5);
    for (const label of ['Todos', ...stateLabels]) assert.equal(await filters.getByText(label, { exact: true }).count(), 0);
    const filterBox=await filters.boundingBox();
    for(const button of await filters.getByRole('button').all()) {
      const box=await button.boundingBox();assert.ok(box.width>=44 && box.height>=44);assert.ok(Math.abs(box.y-filterBox.y)<1);
    }
    const height = (await page.getByTestId('call-up-player-snapshot-1').boundingBox()).height;
    assert.ok(height <= 44, `read-only player row should be compact: ${height}px`);
    assert.equal(await page.getByTestId('call-up-player-snapshot-1').getByText('#2', { exact: true }).count(), 1);
    assert.equal(await page.getByTestId('call-up-player-snapshot-1').locator('[aria-label="Dorsal 2"]').count(), 1);
    assert.equal(await page.getByTestId('call-up-player-snapshot-4').getByRole('button').count(), 0);
    assert.equal(await page.getByTestId('call-up-player-snapshot-1').getByRole('button').count(), 0);
    assert.equal(await page.getByTestId('call-up-player-snapshot-3').getByRole('button').count(), 0);
    const floating = page.getByTestId('availability-actions');
    const ownButtons = floating.getByRole('button');
    assert.equal(await ownButtons.count(), 3);
    for (const button of await ownButtons.all()) assert.ok((await button.boundingBox()).height >= 44);
    const bounds = await floating.boundingBox();
    assert.ok(bounds.x >= 0 && bounds.x + bounds.width <= width && bounds.y + bounds.height <= 844);
    const tab = await page.getByText('Inicio', { exact: true }).boundingBox();
    assert.ok(bounds.y + bounds.height <= tab.y, 'floating buttons must remain above navigation');
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
    const heading = page.getByRole('button', { name: 'PORTEROS (4)', exact: true });
    await heading.click(); assert.equal(await heading.getAttribute('aria-expanded'), 'false');
    assert.equal(await page.getByTestId('call-up-player-snapshot-1').isVisible(), false);
    const reads = f.data.reads;
    for (const label of stateLabels) {
      await page.getByRole('button', { name: `${label}: 6. Filtrar convocatoria`, exact: true }).click();
      assert.equal(await page.getByRole('button', { name: `${label}: 6. Filtrar convocatoria`, exact: true }).getAttribute('aria-pressed'), 'true');
      assert.equal(await page.getByRole('button', { name: 'PRUEBAS (1)', exact: true }).isVisible(), false);
      assert.equal(await page.getByRole('button', { name: 'AYUDAS (1)', exact: true }).isVisible(), false);
    }
    await page.getByRole('button', { name: 'Todos: 24. Filtrar convocatoria', exact: true }).click();
    assert.equal(await heading.getAttribute('aria-expanded'), 'false');
    assert.equal(f.data.reads, reads, 'changing filters must not query Supabase');
    await heading.click();
    await page.getByRole('button', { name: 'PRUEBAS (1)', exact: true }).click();
    assert.equal(await page.getByText('Trial_fuera_del_total', { exact: false }).isVisible(), false);
    await page.getByRole('button', { name: 'AYUDAS (1)', exact: true }).click();
    assert.equal(await page.getByText('Ayuda fuera del total', { exact: false }).isVisible(), false);
    await page.getByRole('button', { name: 'Disponibles: 6. Filtrar convocatoria', exact: true }).click();
    assert.equal(await rows.count(), 6);
    await page.getByRole('button', { name: 'Disponibles: 6. Filtrar convocatoria', exact: true }).click();
    assert.equal(await rows.count(), 24);
    mkdirSync('test-results', { recursive: true });
    await page.screenshot({ path: `test-results/call-up-${width}.png`, fullPage: true });
    await filters.screenshot({path: `test-results/call-up-filters-${width}.png`});
  } finally { await f.close(); }
});

test('Realtime actualiza contadores y retira una respuesta del filtro Pendientes', async () => {
  const f = await fixture();
  try {
    await f.page.getByRole('button', { name: 'Pendientes: 6. Filtrar convocatoria', exact: true }).click();
    f.emit(7, 'available');
    await f.page.getByRole('button', { name: 'Pendientes: 5. Filtrar convocatoria', exact: true }).waitFor();
    assert.equal(await f.page.getByTestId('call-up-player-snapshot-7').count(), 0);
    assert.equal(await f.page.getByRole('button', { name: 'Disponibles: 7. Filtrar convocatoria', exact: true }).count(), 1);
    assert.equal(await f.page.getByRole('button', { name: 'CENTRALES (4)', exact: true }).count(), 0);
  } finally { await f.close(); }
});

test('a Realtime refresh keeps the current call-up in place while the server is slow', async () => {
  const f = await fixture();
  const { page, data } = f;
  let release;
  try {
    const row = page.getByTestId('call-up-player-snapshot-0');
    await row.waitFor();
    const aidsPanel = page.getByRole('button', { name: 'AYUDAS (1)', exact: true });
    if (await aidsPanel.getAttribute('aria-expanded') === 'false') await aidsPanel.click();
    const aid = page.getByText('1. Ayuda fuera del total', { exact: true });
    await aid.waitFor();
    const before = await row.boundingBox();
    const aidBefore = await aid.boundingBox();
    assert.ok(before && aidBefore);
    data.holdBackgroundReads = new Promise(resolve => { release = resolve; });
    f.emit(7,'available');
    const end = Date.now()+5000;
    while (!data.backgroundSnapshotHeld && Date.now()<end) await new Promise(resolve => setTimeout(resolve,25));
    assert.equal(data.backgroundSnapshotHeld,true,'wait for the actual Realtime-triggered request');
    await page.getByRole('button', { name: 'Disponible para Jugador_4', exact: true, disabled: true }).waitFor();
    const during = await row.boundingBox();
    const aidDuring = await aid.boundingBox();
    assert.ok(during && aidDuring);
    assert.ok(Math.abs(during.y - before.y) < 1, `the roster moved from ${before.y}px to ${during.y}px`);
    assert.ok(Math.abs((aidDuring.y - during.y) - (aidBefore.y - before.y)) < 1, 'expanded aids did not move relative to the roster');
    assert.equal(await page.getByText('Cargando convocatoria…',{exact:true}).count(),0);
    assert.equal(await page.getByText('Cargando ayudas…',{exact:true}).count(),0);
    assert.equal(await page.getByRole('button',{name:'Disponibles: 6. Filtrar convocatoria',exact:true}).count(),1);
    release();
    await page.getByRole('button',{name:'Disponibles: 7. Filtrar convocatoria',exact:true}).waitFor();
  } finally { release?.(); await f.close(); }
});

test('players have a published-poster link and no captain editor button',async()=>{
 const f=await fixture();
 try {
  assert.equal(await f.page.getByRole('button',{name:'Consulta el 11',exact:true}).count(),1);
  assert.equal(await f.page.getByRole('button',{name:'¡Forma tu 11!',exact:true}).count(),0);
 }finally {await f.close();}
});

test('barra flotante permite responder con la ficha oculta y no tapa el final de la lista', async () => {
  const f = await fixture(); const { page } = f;
  try {
    const bar = page.getByTestId('availability-actions');
    const before = await bar.boundingBox();
    await page.getByRole('button', { name: 'Disponibles: 6. Filtrar convocatoria', exact: true }).click();
    assert.equal(await page.getByTestId('call-up-player-snapshot-3').count(), 0);
    await bar.getByRole('button', { name: 'Disponible para Jugador_4', exact: true }).click();
    await page.getByRole('button', { name: 'Disponibles: 7. Filtrar convocatoria', exact: true }).waitFor();
    f.data.release();
    await bar.getByText('Tu respuesta: Disponible.', { exact: true }).waitFor();
    await page.waitForFunction(() => !document.body.innerText.includes('Cargando convocatoria'));
    assert.equal(f.data.writes, 1);
    await page.getByRole('button', { name: 'Todos: 24. Filtrar convocatoria', exact: true }).click();
    const aid = page.getByText('Ayuda fuera del total', { exact: false });
    await aid.scrollIntoViewIfNeeded();
    const after = await bar.boundingBox();
    assert.ok(Math.abs(before.y - after.y) <= 1, 'the bar must not scroll with the list');
    const end = await aid.boundingBox();
    assert.ok(end.y + end.height <= after.y, 'the final content must be visible above the bar');
  } finally { await f.close(); }
});

test('barra oculta sin ficha vinculada, en canceladas y en borradores', async () => {
  for (const options of [{ linked: false }, { status: 'cancelled', role: 'admin' }, { status: 'draft', role: 'admin' }]) {
    const f = await fixture(options);
    try {
      assert.equal(await f.page.getByTestId('availability-actions').count(), 0);
      assert.equal(f.data.writes, 0);
    } finally { await f.close(); }
  }
});

test('administración con margen y actualización explícita de categorías sin esperar al día siguiente', async () => {
  const f = await fixture({ role: 'admin' }); const { page } = f;
  try {
    for (const width of [320, 390, 1280]) {
      await page.setViewportSize({ width, height: 844 });
      await page.getByRole('heading', { name: 'Convocatoria', exact: true }).scrollIntoViewIfNeeded();
      const title = await page.getByRole('heading', { name: 'Convocatoria', exact: true }).boundingBox();
      const history = await page.getByRole('button', { name: 'Historial de convocatorias', exact: true }).boundingBox();
      assert.ok(history.x >= title.x + title.width, 'history belongs to the right of the title');
      assert.ok(Math.abs(history.y + history.height / 2 - title.y - title.height / 2) <= 1, 'title and history must align vertically');
      assert.ok(history.width >= 44 && history.height >= 44 && history.x + history.width <= width);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
      assert.equal(await page.getByRole('button', { name: 'Actualizar convocatoria', exact: true }).count(), 0);
      assert.equal(await page.getByText('Actualización en directo', { exact: true }).count(), 0);
      await page.screenshot({ path: `test-results/call-up-header-${width}.png` });
    }
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole('button', { name: 'Administrar convocatoria', exact: true }).click();
    const state = await page.getByText(/^Estado: Activa · Votación abierta\./).boundingBox();
    const edit = await page.getByRole('button', { name: 'Modificar fecha y hora', exact: true }).boundingBox();
    assert.ok(edit.y - state.y - state.height >= 10, 'actions need space above the buttons');
    await page.getByRole('button', { name: 'Actualizar plantilla de convocatoria', exact: true }).click();
    assert.equal(f.data.refreshes, 0);
    await page.getByRole('button', { name: 'Actualizar plantilla', exact: true }).click();
    await page.getByText('Plantilla de la convocatoria actualizada.', { exact: false }).waitFor();
    await page.getByRole('button', { name: 'ATACANTES (5)', exact: true }).waitFor();
    await page.getByRole('button', { name: 'CENTROCAMPISTAS (3)', exact: true }).waitFor();
    assert.equal(f.data.refreshes, 1);
    assert.equal(f.data.writes, 0);
  } finally { await f.close(); }
});

test('reanudar cancelada confirma y utiliza la plantilla actual', async () => {
  const f = await fixture({ role: 'admin', status: 'cancelled' }); const { page } = f;
  try {
    await page.getByRole('button', { name: 'Administrar convocatoria', exact: true }).click();
    await page.getByRole('button', { name: 'Reanudar con plantilla actual', exact: true }).click();
    assert.equal(f.data.refreshes, 0);
    await page.getByRole('button', { name: 'Reanudar con plantilla actual', exact: true }).last().click();
    await page.getByRole('button', { name: 'ATACANTES (5)', exact: true }).waitFor();
    await page.getByTestId('availability-actions').waitFor();
    assert.equal(f.data.refreshes, 1);
  } finally { await f.close(); }
});

test('respuesta propia es inmediata, bloquea pulsaciones rápidas y vuelve al estado real si falla', async () => {
  const f = await fixture({ role: 'admin' }); const { page } = f;
  try {
    const row = page.getByTestId('availability-actions');
    const button = row.getByRole('button', { name: 'Disponible para Jugador_4', exact: true });
    await button.evaluate(element => { element.click(); element.click(); });
    await page.getByText('Guardando respuesta…', { exact: true }).first().waitFor();
    assert.equal(await button.getAttribute('aria-pressed'), 'true');
    await page.getByRole('button', { name: 'Disponibles: 7. Filtrar convocatoria', exact: true }).waitFor();
    assert.equal(f.data.writes, 1);
    assert.equal(await button.getAttribute('aria-disabled'), 'true');
    f.data.release();
    await page.getByText('Tu respuesta: Disponible.', { exact: true }).waitFor();
    await page.waitForFunction(() => !document.body.innerText.includes('Cargando convocatoria'));
    f.data.rejectNext = true;
    await row.getByRole('button', { name: 'No disponible para Jugador_4', exact: true }).click();
    await page.getByText('Guardando respuesta…', { exact: true }).first().waitFor();
    await page.getByRole('button', { name: 'No disponibles: 7. Filtrar convocatoria', exact: true }).waitFor();
    f.data.release();
    await page.getByText(/La convocatoria ya no está disponible o no tienes permiso/).waitFor();
    await page.waitForFunction(() => !document.body.innerText.includes('Cargando convocatoria'));
    assert.equal(await row.getByRole('button', { name: 'Disponible para Jugador_4', exact: true }).getAttribute('aria-pressed'), 'true');
    assert.equal(await page.getByTestId('call-up-player-snapshot-1').getByRole('button').count(), 0, 'admin cannot edit another response');
  } finally { await f.close(); }
});

test('categorías vacías, exclusión de pruebas/ayudas y retorno fácil a Todos', async () => {
  const f = await fixture({ empty: true });
  try {
    for (const category of ['PORTEROS', 'CENTRALES', 'LATERALES / CARRILEROS', 'CENTROCAMPISTAS', 'ATACANTES', 'BACKUPS']) assert.equal(await f.page.getByRole('button', { name: `${category} (0)`, exact: true }).count(), 1);
    await f.page.getByRole('button', { name: 'Disponibles: 0. Filtrar convocatoria', exact: true }).click();
    await f.page.getByText('No hay jugadores en disponibles.', { exact: true }).waitFor();
    assert.equal(await f.page.getByRole('button', { name: 'PORTEROS (0)', exact: true }).count(), 0);
    await f.page.getByRole('button', { name: 'Mostrar todos', exact: true }).click();
    assert.equal(await f.page.getByRole('button', { name: 'PRUEBAS (1)', exact: true }).isVisible(), true);
    assert.equal(await f.page.getByRole('button', { name: 'Todos: 0. Filtrar convocatoria', exact: true }).getAttribute('aria-pressed'), 'true');
    await f.page.getByText('Inicio', { exact: true }).click();
    await f.page.getByText('Jugadores: 0/0', { exact: true }).waitFor();
  } finally { await f.close(); }
});

test('enlace push verifica sesión/club y abre la convocatoria; otro club no obtiene acceso', async () => {
  const f = await fixture();
  try {
    await f.page.goto(`${origin}/notification?club=${clubId}&call=${callId}`);
    await f.page.getByRole('button', {name: 'PORTEROS (4)', exact: true}).click();
    await f.page.getByTestId('call-up-player-snapshot-3').waitFor();
    assert.equal(new URL(f.page.url()).pathname, '/call-up');
    assert.equal(new URL(f.page.url()).searchParams.get('id'), callId);
    await f.page.goto(`${origin}/notification?club=00000000-0000-4000-8000-000000000099&call=${callId}`);
    await f.page.getByText('Ya no perteneces al club de esta convocatoria o no tienes acceso.', { exact: true }).waitFor();
    await f.page.goto(`${origin}/notifications`);
    await f.page.getByText('Las notificaciones de convocatoria están disponibles en la app para Android e iOS.', { exact: true }).waitFor();
    assert.equal(await f.page.getByRole('button', { name: 'Activar notificaciones en este dispositivo', exact: true }).count(), 0);
  } finally { await f.close(); }
});

test('enlace push sin sesión permite iniciar sesión; payload inválido no navega a recursos externos', async () => {
  const context = await browser.newContext({locale:'es-ES'}); const page = await context.newPage(); let requests = 0;
  await context.route('https://auth.example.test/**', route => { requests++; return route.abort(); });
  try {
    await page.goto(`${origin}/notification?club=${clubId}&call=${callId}`);
    await page.getByRole('button', { name: 'Iniciar sesión y continuar', exact: true }).click();
    await page.getByRole('button', { name: 'Iniciar sesión', exact: true }).waitFor();
    assert.equal(new URL(page.url()).pathname, '/login');
    await page.goto(`${origin}/notification?club=invalid&call=invalid`);
    await page.getByText(/La convocatoria puede haberse cancelado o cerrado/).waitFor();
    assert.equal(requests, 0);
  } finally { await context.close(); }
});

test('bloqueo de 30 segundos visible; Realtime recupera el desbloqueo sin recargar',async()=>{
  const f=await fixture({cooldown:true});
  try{
    const action=f.page.getByRole('button',{name:'Backup para Jugador_4',exact:true});
    assert.equal(await action.getAttribute('aria-disabled'),'true');
    await f.page.getByText(/Podrás cambiar tu voto en \d+ s\./).waitFor();
    assert.equal(f.data.writes,0);
    f.players[3].responded_at=new Date(Date.now()-31_000).toISOString();f.emit(3,'available');
    await f.page.getByRole('button',{name:'Backup para Jugador_4',exact:true,disabled:false}).waitFor();
  }finally{await f.close();}
});

test('consulta histórica es de solo lectura y vuelve a la convocatoria actual sin cambiar de pestaña', async () => {
  const f = await fixture({role: 'admin', historical: true});
  try {
    const {page} = f;
    await page.getByText('CONVOSQUAD · CLUBES PRO', {exact: true}).scrollIntoViewIfNeeded();
    const back = page.getByRole('button', {name: 'Volver a la convocatoria actual', exact: true});
    const backBounds = await back.boundingBox();
    const identityBounds = await page.getByRole('button', {name: 'Sesión iniciada como fixture', exact: true}).boundingBox();
    assert.ok(backBounds.y + backBounds.height <= identityBounds.y, 'back button belongs to the top header, above the identity row');
    assert.equal(await page.getByText('Volver a la convocatoria actual', {exact: true}).count(), 0);
    mkdirSync('test-results', {recursive: true});
    await page.screenshot({path: 'test-results/historical-call-up-header.png'});
    assert.equal(await page.getByRole('button', {name: 'Crear convocatoria', exact: true}).count(), 0);
    assert.equal(await page.getByRole('button', {name: 'Historial de convocatorias', exact: true}).count(), 0);
    assert.equal(await page.getByRole('button', {name: 'Actualizar convocatoria', exact: true}).count(), 0);
    assert.equal(await page.getByText('Administrar convocatoria', {exact: true}).count(), 0);
    assert.equal(await page.getByRole('button', {name: 'Añadir ayuda', exact: true}).count(), 0);
    assert.equal(await page.getByRole('button', {name: 'Añadir prueba', exact: true}).count(), 0);
    assert.equal(await page.getByRole('button', {name: 'Reiniciar convocatoria', exact: true}).count(), 0);
    assert.equal(await page.getByTestId('availability-actions').count(), 0);
    assert.equal(f.data.writes, 0);
    await page.getByRole('button', {name: 'Volver a la convocatoria actual', exact: true}).click();
    await page.getByText('Administrar convocatoria', {exact: true}).waitFor();
    assert.equal(await page.getByRole('button', {name: 'Crear convocatoria', exact: true}).count(), 0);
    assert.equal(new URL(page.url()).searchParams.has('id'), false);
    assert.equal(new URL(page.url()).searchParams.has('history'), false);
    assert.equal(await page.getByRole('button', {name: 'Volver a la convocatoria actual', exact: true}).count(), 0);
  } finally { await f.close(); }
});

test('capitán añade prueba por nombre desde convocatoria sin EA ID ni dorsal y sin alterar totales', async () => {
  const f = await fixture({role: 'admin'});
  try {
    const {page} = f;
    await page.getByRole('textbox', {name: 'Nueva prueba', exact: true}).fill('Amigo de Selu');
    await page.getByRole('button', {name: 'Añadir prueba', exact: true}).click();
    const trialsPanel = page.getByRole('button', {name: 'PRUEBAS (2)', exact: true});
    await trialsPanel.waitFor();
    if (await trialsPanel.getAttribute('aria-expanded') === 'false') await trialsPanel.click();
    await page.getByText('Amigo de Selu', {exact: true}).waitFor();
    assert.equal(f.data.trialAdds, 1);
    assert.equal(await page.getByRole('button', {name: 'Todos: 24. Filtrar convocatoria', exact: true}).count(), 1);
    assert.equal(await page.getByText('PRUEBAS (2)', {exact: true}).count(), 1);
    assert.equal(await page.getByText('#99', {exact: true}).count(), 0);
  } finally { await f.close(); }
});

test('reiniciar pide confirmación, cancelar no escribe y confirmar elimina votos y desbloquea respuesta', async () => {
  const f = await fixture({role: 'admin', cooldown: true});
  try {
    const {page} = f;
    await page.getByRole('button', {name: 'Administrar convocatoria', exact: true}).click();
    await page.getByRole('button', {name: 'Reiniciar convocatoria', exact: true}).click();
    await page.getByText(/¿Deseas reiniciar la convocatoria\? Se eliminarán los votos sin «Mantener decisión» activo/).waitFor();
    assert.equal(await page.getByText('Las pruebas y ayudas tendrán que confirmarse de nuevo.',{exact:true}).count(),1);
    await page.getByRole('button', {name: 'Cancelar', exact: true}).click();
    assert.equal(f.data.restarts, 0);
    await page.getByRole('button', {name: 'Reiniciar convocatoria', exact: true}).click();
    await page.getByRole('button', {name: 'Reiniciar convocatoria', exact: true}).last().click();
    await page.getByRole('button', {name: 'Pendientes: 24. Filtrar convocatoria', exact: true}).waitFor();
    await page.getByRole('button', {name: 'Disponible para Jugador_4', exact: true, disabled: false}).waitFor();
    assert.equal(f.data.restarts, 1);
    const aids=page.getByRole('button',{name:'AYUDAS (1)',exact:true});
    await aids.waitFor();
    if(await aids.getAttribute('aria-expanded')==='false') await aids.click();
    await page.getByText('Ayuda fuera del total', {exact: true}).waitFor();
    assert.equal(await page.getByText('Ayuda fuera del total', {exact: true}).count(), 1);
  } finally { await f.close(); }
});

test('todos los paneles empiezan cerrados, se abren a petición y la flecha está centrada', async () => {
  const f = await fixture({role: 'admin', expandPanels: false});
  try {
    const {page} = f;
    const panels = page.getByRole('button', {name: /^(PORTEROS|CENTRALES|LATERALES \/ CARRILEROS|CENTROCAMPISTAS|ATACANTES|BACKUPS|PRUEBAS|AYUDAS) \(\d+\)$/});
    assert.equal(await panels.count(), 8);
    for (const panel of await panels.all()) assert.equal(await panel.getAttribute('aria-expanded'), 'false');
    const admin = page.getByRole('button', {name: 'Administrar convocatoria', exact: true});
    assert.equal(await admin.getAttribute('aria-expanded'), 'false');
    assert.equal(await page.getByTestId('call-up-player-snapshot-1').isVisible(), false);
    const buttonBox = await admin.boundingBox();
    const arrowBox = await admin.locator('svg').boundingBox();
    assert.ok(Math.abs(buttonBox.y + buttonBox.height / 2 - arrowBox.y - arrowBox.height / 2) <= 1);
    await page.getByRole('button', {name: 'PORTEROS (4)', exact: true}).click();
    assert.equal(await page.getByTestId('call-up-player-snapshot-1').isVisible(), true);
    assert.equal(await page.getByRole('button', {name: 'CENTRALES (4)', exact: true}).getAttribute('aria-expanded'), 'false');
    await page.getByRole('tab', {name: 'Plantilla', exact: true}).click();
    await page.getByRole('tab', {name: 'Convocatoria', exact: true}).click();
    assert.equal(await page.getByRole('button', {name: 'PORTEROS (4)', exact: true}).getAttribute('aria-expanded'), 'false');
  } finally { await f.close(); }
});

test('capitanes guardan teléfonos privados, abren WhatsApp y quitan pruebas y ayudas con confirmación', async () => {
  const f = await fixture({role: 'admin'});
  try {
    const {page} = f;
    await page.getByRole('textbox', {name: 'Nueva prueba', exact: true}).fill('Contacto de prueba');
    await page.getByRole('textbox', {name: 'Teléfono de la prueba (solo capitanes, opcional)', exact: true}).fill('+34 600 000 000');
    await page.getByRole('button', {name: 'Añadir prueba', exact: true}).click();
    const panel = page.getByRole('button', {name: 'PRUEBAS (2)', exact: true}); await panel.waitFor();
    if (await panel.getAttribute('aria-expanded') === 'false') await panel.click();
    await page.getByRole('button', {name: 'WhatsApp de Contacto de prueba', exact: true}).waitFor();
    assert.equal(await page.getByRole('textbox', {name: 'Teléfono', exact: true}).count(), 0);
    const editContact = page.getByRole('button', {name: 'Editar prueba de Contacto de prueba', exact: true});
    const actionRow = editContact.locator('..');
    assert.equal(await actionRow.getByRole('button').count(), 3);
    for (const button of await actionRow.getByRole('button').all()) {
      const bounds = await button.boundingBox(); assert.ok(bounds.width >= 44 && bounds.height >= 44);
    }
    await editContact.click();
    await page.waitForURL(url => url.pathname === '/trials/trial-source-added' && url.searchParams.get('returnTo') === 'call-up' && url.searchParams.get('callUpId') === callId);
    await page.goBack();
    const returnedPanel = page.getByRole('button', {name: 'PRUEBAS (2)', exact: true});
    await returnedPanel.waitFor(); if (await returnedPanel.getAttribute('aria-expanded') === 'false') await returnedPanel.click();
    await page.getByRole('button', {name: 'Editar prueba de Contacto de prueba', exact: true}).waitFor();
    const whatsappIcon = page.getByRole('button', {name: 'WhatsApp de Contacto de prueba', exact: true}).locator('svg');
    assert.equal(await whatsappIcon.getAttribute('fill'), '#25D366');
    assert.equal(await whatsappIcon.getAttribute('stroke'), 'none');
    assert.equal(await whatsappIcon.getAttribute('width'), '24');
    await page.evaluate(() => { window.open = url => { window.__contactUrl = String(url); return null; }; });
    await page.getByRole('button', {name: 'WhatsApp de Contacto de prueba', exact: true}).click();
    await page.waitForFunction(() => window.__contactUrl === 'https://wa.me/34600000000');
    await page.getByRole('button', {name: 'Quitar prueba Contacto de prueba', exact: true}).click();
    await page.getByRole('button', {name: 'Cancelar', exact: true}).click(); assert.equal(f.data.trialRemovals, 0);
    await page.getByRole('button', {name: 'Quitar prueba Contacto de prueba', exact: true}).click();
    await page.getByRole('button', {name: 'Confirmar', exact: true}).click();
    await page.getByRole('button', {name: 'PRUEBAS (1)', exact: true}).waitFor(); assert.equal(f.data.trialRemovals, 1);
    const aidPanel = page.getByRole('button', {name: 'AYUDAS (1)', exact: true});
    if (await aidPanel.getAttribute('aria-expanded') === 'false') await aidPanel.click();
    await page.getByRole('textbox', {name: 'Nueva ayuda', exact: true}).fill('Refuerzo invitado');
    await page.getByRole('textbox', {name: 'Teléfono de la ayuda (solo capitanes, opcional)', exact: true}).fill('+34600000000');
    await page.getByRole('button', {name: 'Añadir ayuda', exact: true}).click();
    await page.getByRole('button', {name: 'WhatsApp de ayuda 2', exact: true}).waitFor();
    await page.getByRole('button', {name: 'Eliminar ayuda 2', exact: true}).click();
    await page.getByRole('button', {name: 'Confirmar', exact: true}).click();
    await page.getByRole('button', {name: 'AYUDAS (1)', exact: true}).waitFor(); assert.equal(f.data.aidRemovals, 1);
  } finally { await f.close(); }
});

test('jugadores no solicitan teléfonos privados ni ven campos de contacto o acciones de retirar', async () => {
  const f = await fixture();
  try {
    assert.equal(f.data.privateReads, 0);
    assert.equal(await f.page.getByText('Solo los capitanes pueden ver este número.', {exact: true}).count(), 0);
    assert.equal(await f.page.getByRole('textbox', {name: /Teléfono/}).count(), 0);
    assert.equal(await f.page.getByRole('button', {name: /WhatsApp de|Quitar prueba|Eliminar ayuda/}).count(), 0);
  } finally { await f.close(); }
});


test('cierre de votación bloquea Disponible pero permite bajas y backup sin esperar Realtime ni Cron', async () => {
  const now=Date.now();
  const f=await fixture({closesAt:new Date(now+60000).toISOString(),clockTime:now});
  try {
    const button=f.page.getByRole('button',{name:'Disponible para Jugador_4',exact:true});
    await button.waitFor();
    await f.page.clock.fastForward(61000);
    await f.page.getByText('El plazo para marcar Disponible ha terminado. Puedes elegir No disponible o Backup.',{exact:true}).waitFor();
    assert.equal(await button.getAttribute('aria-disabled'),'true');
    for (const label of ['No disponible', 'Backup']) assert.notEqual(await f.page.getByRole('button',{name:`${label} para Jugador_4`,exact:true}).getAttribute('aria-disabled'),'true');
    await f.page.getByText('Votación cerrada. La convocatoria sigue activa.',{exact:true}).waitFor();
    assert.equal(f.data.writes,0);
  }finally{await f.close();}
});


test('observaciones de convocatoria solo aparecen para capitanes, también en historial', async () => {
  for (const options of [{role: 'player'}, {role: 'admin'}, {role: 'admin', historical: true}]) {
    const f = await fixture(options);
    try {
      const note = f.page.getByText('Valoración privada de la convocatoria', {exact: true});
      if (options.role === 'admin') await note.waitFor();
      else assert.equal(await note.count(), 0);
    } finally { await f.close(); }
  }
});


test('mensajes de voto y cierre siguen el idioma actual sin repetir acciones', async () => {
  const f = await fixture({role: 'admin'});
  const catalogs = Object.fromEntries(['es','de','en','fr'].map(language => [language, JSON.parse(readFileSync(new URL(`../../src/features/i18n/locales/${language}.json`, import.meta.url), 'utf8'))]));
  const noticeKey = 'Convocatoria actualizada. La fotografía y respuestas se conservan.';
  const responseKey = 'Tu respuesta: {{v0}}.';
  let language = 'es';
  async function change(next, name) {
    await f.page.getByRole('button', {name: catalogs[language]['Cambiar idioma'], exact: true}).click();
    await f.page.getByRole('radio', {name, exact: true}).click();
    await f.page.getByRole('radio', {name, exact: true}).waitFor({state: 'hidden'});
    await f.page.getByRole('button', {name: catalogs[next]['Cambiar idioma'], exact: true}).waitFor();
    language = next;
  }
  try {
    const {page} = f;
    await change('de', 'Deutsch');
    const de = catalogs.de;
    const voteLabel = de['{{v0}} para {{v1}}'].replace('{{v0}}',de.Disponible).replace('{{v1}}','Jugador_4');
    await page.getByTestId('availability-actions').getByRole('button', {name: voteLabel, exact: true}).click();
    await page.getByText(de['Guardando respuesta…'], {exact: true}).waitFor();
    await change('en', 'English');
    await page.getByText(catalogs.en['Guardando respuesta…'], {exact: true}).waitFor();
    f.data.release();
    await page.getByText(catalogs.en[responseKey].replace('{{v0}}',catalogs.en.Disponible), {exact: true}).waitFor();
    await change('de', 'Deutsch');
    await page.getByRole('button', {name: de['Administrar convocatoria'], exact: true}).click();
    await page.getByRole('button', {name: de['Cerrar votación'], exact: true}).click();
    await page.getByRole('button', {name: de['Cerrar votación'], exact: true}).last().click();
    await page.getByText(de[noticeKey], {exact: true}).waitFor();
    for (const [next,name] of [['es','Español'],['fr','Français'],['en','English'],['de','Deutsch'],['es','Español']]) {
      await change(next,name);
      await page.getByText(catalogs[next][noticeKey], {exact: true}).waitFor();
      await page.getByText(catalogs[next][responseKey].replace('{{v0}}',catalogs[next].Disponible), {exact: true}).waitFor();
      await page.getByText(catalogs[next]['Votación cerrada. La convocatoria sigue activa.'],{exact:true}).waitFor();
      assert.equal(await page.getByTestId('availability-actions').getByRole('button',{disabled:true}).count(),1);
    }
    assert.equal(f.data.writes,1);
    assert.equal(f.data.updates,1);
    assert.equal(await page.getByText(de[noticeKey], {exact: true}).count(),0);
    await page.screenshot({path: 'test-results/call-up-language-feedback.png'});
    assert.equal(f.data.refreshes,0);
    assert.equal(f.data.restarts,0);
  } finally { await f.close(); }
});


test('mantener decisión: hay que votar, el candado se guarda y puede quitarse con la convocatoria cerrada',async()=>{
  const f=await fixture({role:'admin'});
  try {
    const {page}=f;
    const lock=page.getByRole('switch',{name:'Mantener decisión',exact:true});
    await lock.waitFor();assert.equal(await lock.getAttribute('aria-disabled'),'true');
    await page.getByRole('button',{name:'No disponible para Jugador_4',exact:true}).click();
    await page.getByText('Guardando respuesta…',{exact:true}).waitFor();f.data.release();
    await page.getByText('Tu respuesta: No disponible.',{exact:true}).waitFor();
    await page.getByRole('switch',{name:'Mantener decisión',exact:true,disabled:false}).click();
    await page.getByRole('switch',{name:'Mantener decisión',exact:true,checked:true}).waitFor();
    await page.getByTestId('decision-lock-snapshot-3').waitFor();
    assert.equal(f.data.decisionWrites,1);
    await page.getByText('Se mantendrá «No disponible» en las próximas convocatorias de este club hasta que lo desactives.',{exact:true}).waitFor();
    await page.getByRole('button',{name:'Administrar convocatoria',exact:true}).click();
    await page.getByRole('button',{name:'Cerrar votación',exact:true}).click();
    await page.getByRole('button',{name:'Cerrar votación',exact:true}).last().click();
    await page.getByText('Votación cerrada. La convocatoria sigue activa.',{exact:true}).waitFor();
    await page.getByRole('switch',{name:'Mantener decisión',exact:true,checked:true,disabled:false}).click();
    await page.getByRole('switch',{name:'Mantener decisión',exact:true,checked:false}).waitFor();
    await page.getByTestId('decision-lock-snapshot-3').waitFor({state:'hidden'});
    assert.equal(f.data.writes,1);assert.equal(f.data.updates,1);
    await page.screenshot({path:'test-results/retained-decision.png'});
  } finally {await f.close();}
});

test('jugadores y capitanes ven a la izquierda el candado de otro miembro y su cambio por Realtime',async()=>{
 for(const role of ['player','admin']) {
  const f=await fixture({role});
  try {
   const icon=f.page.getByTestId('decision-lock-snapshot-1');assert.equal(await icon.count(),0);
   f.players[1].decision_locked=true;f.emit(1,f.players[1].availability);
   await icon.waitFor();assert.equal(await icon.getAttribute('aria-label'),'Decisión mantenida de Jugador_2');
   const iconBox=await icon.boundingBox(),nameBox=await f.page.getByText('Jugador_2',{exact:true}).boundingBox();
   assert.ok(iconBox.x+iconBox.width<=nameBox.x);
   await f.page.getByRole('button',{name:'No disponibles: 6. Filtrar convocatoria',exact:true}).click();
   assert.equal(await icon.isVisible(),true);
   if(role==='player')await f.page.getByTestId('call-up-player-snapshot-1').screenshot({path:'test-results/visible-decision-lock.png'});
   f.players[1].decision_locked=false;f.emit(1,f.players[1].availability);
   await icon.waitFor({state:'hidden'});
   assert.equal(f.data.writes,0);assert.equal(f.data.decisionWrites,0);
  } finally {await f.close();}
 }
});

test('eliminar convocatoria: vuelve a Convocatoria vacía, limpia el enlace y permite salir sin crear otra',async()=>{
  for(const selectedCall of [false,true]) {
  const f=await fixture({role:'admin',status:'cancelled',selectedCall});
  try {
    const {page}=f;
    await page.getByRole('button',{name:'Administrar convocatoria',exact:true}).click();
    await page.getByRole('button',{name:'Eliminar convocatoria',exact:true}).click();
    await page.getByText(/¿Eliminar definitivamente esta convocatoria\?/).waitFor();
    await page.getByRole('button',{name:'Cancelar',exact:true}).click();
    assert.equal(f.data.deletions,0);
    await page.getByRole('button',{name:'Eliminar convocatoria',exact:true}).click();
    await page.getByRole('button',{name:'Eliminar convocatoria',exact:true}).last().click();
    await page.getByText('No hay convocatorias accesibles en este club.',{exact:true}).waitFor();
    await page.waitForURL(url=>url.pathname==='/call-up'&&!url.searchParams.has('id'));
    await page.getByText('Convocatoria eliminada.',{exact:true}).waitFor();
    assert.equal(f.data.deletions,1);
    assert.equal(await page.getByRole('button',{name:'Crear convocatoria',exact:true}).count(),1);
    assert.equal(await page.getByLabel('Hora de convocatoria (HH:mm)',{exact:true}).count(),0);
    assert.equal(await page.getByRole('button',{name:'Administrar convocatoria',exact:true}).count(),0);
    await page.getByRole('button',{name:'Crear convocatoria',exact:true}).click();
    await page.waitForURL('**/create-call-up');
    await page.getByRole('button',{name:'Volver a convocatoria',exact:true}).click();
    await page.waitForURL('**/call-up');
    await page.getByText('No hay convocatorias accesibles en este club.',{exact:true}).waitFor();
    await page.getByText('Inicio',{exact:true}).click();
    await page.waitForURL('**/home');
    await page.getByRole('button',{name:'Ver plantilla',exact:true}).waitFor();
  } finally {await f.close();}
  }
  for(const options of [{role:'admin',status:'open'},{role:'player',status:'cancelled'}]) {
    const f=await fixture(options);
    try {
      if(options.role==='admin') await f.page.getByRole('button',{name:'Administrar convocatoria',exact:true}).click();
      assert.equal(await f.page.getByRole('button',{name:'Eliminar convocatoria',exact:true}).count(),0);
    } finally {await f.close();}
  }
});

test('convocatoria cerrada solo bloquea Disponible y mantiene los cambios de última hora',async()=>{
  for(const options of [{role:'player',status:'closed'},{role:'admin',status:'closed'},{role:'player',status:'closed',linked:false}]) {
    const f=await fixture(options);
    try {
      const {page}=f;
      await page.getByText('Votación cerrada. La convocatoria sigue activa.',{exact:true}).waitFor();
      assert.equal(await page.getByText('Vota primero para mantener tu decisión.',{exact:true}).count(),0);
      const panel=page.getByTestId('availability-actions');
      if(options.linked===false) assert.equal(await panel.count(),0);
      else {
        assert.equal(await panel.getByRole('button').count(),3);
        const available=panel.getByRole('button',{name:'Disponible para Jugador_4',exact:true});
        assert.equal(await available.getAttribute('aria-disabled'),'true');
        await available.evaluate(node=>node.click());
        for (const label of ['No disponible','Backup']) assert.notEqual(await panel.getByRole('button',{name:`${label} para Jugador_4`,exact:true}).getAttribute('aria-disabled'),'true');
        if(options.role==='player') await page.screenshot({path:'test-results/closed-voting-panel.png'});
      }
      assert.equal(f.data.writes,0);
      if(options.role==='admin') {
        assert.equal(await page.getByRole('button',{name:'Crear convocatoria',exact:true}).count(),0);
        await page.getByText('Inicio',{exact:true}).click();
        await page.getByRole('button',{name:'Ver plantilla',exact:true}).waitFor();
        await page.getByText('Cargando datos del vestuario…',{exact:true}).waitFor({state:'hidden'});
        assert.equal(await page.getByRole('button',{name:'Crear convocatoria',exact:true}).count(),0);
        await page.getByText('Activa · Votación cerrada',{exact:true}).waitFor();
        await page.getByText('Jugadores: 6/24',{exact:true}).waitFor();
        assert.equal(await page.getByText('Todavía no hay convocatorias.',{exact:true}).count(),0);
        f.emit(1,'available');
        await page.getByText('Jugadores: 7/24',{exact:true}).waitFor();
        await page.screenshot({path:'test-results/active-closed-home.png',fullPage:true});
        await page.getByRole('button',{name:'Ver convocatoria',exact:true}).click();
        await page.getByText('Votación cerrada. La convocatoria sigue activa.',{exact:true}).waitFor();
      }
    } finally {await f.close();}
  }
});

test('editar convocatoria: panel largo desplaza hasta valoración y botones sin desbordar en móvil',async()=>{
 const f=await fixture({role:'admin',width:320,expandPanels:false});
 try {
  const {page}=f;await page.setViewportSize({width:320,height:568});
  await page.getByRole('button',{name:'Administrar convocatoria',exact:true}).click();
  await page.getByRole('button',{name:'Modificar fecha y hora',exact:true}).click();
  await page.getByLabel('Habilitar valoración de jugadores',{exact:true}).click();
  await page.getByLabel('Hora de finalización (HH:mm)',{exact:true}).fill('23:55');
  const cancel=page.getByRole('button',{name:'Cancelar',exact:true});await cancel.scrollIntoViewIfNeeded();
  const box=await cancel.boundingBox();assert.ok(box.y>=0 && box.y+box.height<=568);
  await page.screenshot({path:'test-results/scrollable-call-up-editor.png'});
  await cancel.click();assert.equal(f.data.writes,0);
 } finally {await f.close();}
});

test('la sincronización incorpora un candidato de otro dispositivo sin actualización manual',async()=>{
 const f=await fixture({expandPanels:false});
 try {
  const before=f.data.snapshotReads;
  f.players.push({...f.players[0],id:'remote-snapshot',source_player_id:'remote-player',user_id:null,ea_id_snapshot:'AltaRemota',availability:'unanswered',responded_at:null});
  f.emit(f.players.length-1,'unanswered');
  await f.page.getByRole('button',{name:`Todos: ${f.players.length}. Filtrar convocatoria`,exact:true}).waitFor();
  assert.ok(f.data.snapshotReads>before);assert.equal(f.data.writes,0);
  assert.ok(new URL(f.page.url()).pathname==='/call-up');
 } finally {await f.close();}
});


test('mantener decisión solo se muestra dentro del cuadro de voto y no sin convocatoria',async()=>{
 for(const options of [{noCall:true,retained:true},{linked:false,retained:true},{status:'cancelled',retained:true}]) {
  const f=await fixture(options);
  try {
   assert.equal(await f.page.getByRole('switch',{name:'Mantener decisión',exact:true}).count(),0);
   assert.equal(await f.page.getByTestId('availability-actions').count(),0);
   assert.equal(f.data.decisionReads,0);
  } finally {await f.close();}
 }
 const active=await fixture({retained:true});
 try {
  await active.page.getByTestId('availability-actions').getByRole('switch',{name:'Mantener decisión',exact:true,checked:true}).waitFor();
 } finally {await active.close();}
});


test('editar finalización guarda el fin y la valoración vinculada, sin hora independiente',async()=>{
 const f=await fixture({role:'admin',expandPanels:false});
 try {
  const {page}=f;
  await page.getByRole('button',{name:'Administrar convocatoria',exact:true}).click();
  await page.getByRole('button',{name:'Modificar fecha y hora',exact:true}).click();
  assert.equal(await page.getByLabel('Hora de valoración (HH:mm)',{exact:true}).count(),0);
  await page.getByLabel('Hora de finalización (HH:mm)',{exact:true}).fill('01:00');
  await page.getByRole('switch',{name:'Habilitar valoración de jugadores',exact:true}).click();
  await page.getByRole('button',{name:'Modificar fecha y hora',exact:true}).last().click();
  await page.getByText('Convocatoria actualizada. La fotografía y respuestas se conservan.',{exact:true}).waitFor();
  const saved=f.data.scheduleUpdates[0];
  assert.equal(saved.p_ratings_enabled,true);
  assert.ok(!('p_evaluation_at' in saved));
  const end=new Date(saved.p_ends_at);
  assert.equal(new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Madrid',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(end),'01:00');
  assert.ok(end>new Date(saved.p_starts_at));
 } finally {await f.close();}
});

test('convocatoria sigue activa pasada medianoche y abre valoración al llegar a su finalización',async()=>{
 const date=new Date(Date.now()+86400000).toISOString().slice(0,10);
 const end=`${date}T23:00:00Z`;
 const f=await fixture({role:'admin',status:'closed',selectedCall:true,expandPanels:false,endsAt:end,ratingsEnabled:true,clockTime:new Date(`${date}T22:30:00Z`)});
 try {
  const {page}=f;
  await page.getByText('Votación cerrada. La convocatoria sigue activa.',{exact:true}).waitFor();
  assert.equal(await page.getByRole('button',{name:'Valorar jugadores',exact:true}).count(),0);
  await page.clock.fastForward(30*60*1000+1000);
  await page.getByText('Convocatoria finalizada.',{exact:true}).waitFor();
  await page.getByRole('button',{name:'Valorar jugadores',exact:true}).waitFor();
  assert.equal(await page.getByRole('button',{name:'Administrar convocatoria',exact:true}).count(),0);
  assert.equal(await page.getByRole('button',{name:'Mantener decisión',exact:true}).count(),0);
 } finally {await f.close();}
});


test('una convocatoria terminada sin once publicado no muestra valoración en el historial',async()=>{
 const date=new Date(Date.now()+86400000).toISOString().slice(0,10);
 const end=`${date}T23:00:00Z`;
 const f=await fixture({role:'admin',status:'closed',selectedCall:true,expandPanels:false,endsAt:end,ratingsEnabled:true,ratingPublished:false,clockTime:new Date(`${date}T22:30:00Z`)});
 try {
  await f.page.getByText('Votación cerrada. La convocatoria sigue activa.',{exact:true}).waitFor();
  await f.page.clock.fastForward(30*60*1000+1000);
  await f.page.getByText('Convocatoria finalizada.',{exact:true}).waitFor();
  assert.equal(await f.page.getByRole('button',{name:'Valorar jugadores',exact:true}).count(),0);
 } finally {await f.close();}
});

test('un jugador cambia su disponibilidad tras cerrar la votación y el equipo recibe las actualizaciones',async()=>{
 for(const timed of [false,true]) {
  const f=await fixture(timed?{closesAt:new Date(Date.now()-1000).toISOString()}:{status:'closed'});
  try {
   const {page}=f, panel=page.getByTestId('availability-actions');
   f.emit(3,'available');
   await panel.getByRole('button',{name:'Disponible para Jugador_4',exact:true,pressed:true}).waitFor();
   const dialog=page.getByRole('dialog',{name:'Cambiar voto',exact:true});
   const choose=label=>panel.getByRole('button',{name:`${label} para Jugador_4`,exact:true,disabled:false}).click();
   await choose('No disponible');
   await dialog.getByText(/ya no podrás marcarte como Disponible/).waitFor();
   assert.equal(f.data.writes,0);
   assert.equal(f.players[3].availability,'available','there is no optimistic change before confirmation');
   await dialog.getByRole('button',{name:'Cancelar',exact:true}).click();
   await dialog.waitFor({state:'hidden'});
   assert.equal(f.data.writes,0);
   for(const [label,status] of [['No disponible','unavailable'],['Backup','backup']]) {
    await choose(label);
    await dialog.getByText(`Si confirmas, tu voto cambiará a «${label}» y ya no podrás marcarte como Disponible en esta convocatoria.`,{exact:true}).waitFor();
    await dialog.getByRole('button',{name:'Confirmar',exact:true}).click();
    await panel.getByText('Guardando respuesta…',{exact:true}).waitFor();
    f.data.release();
    await panel.getByText(`Tu respuesta: ${label}.`,{exact:true}).waitFor();
    assert.equal(f.players[3].availability,status);
    await panel.getByRole('button',{name:'Disponible para Jugador_4',exact:true,disabled:true}).waitFor();
   }
   assert.equal(f.data.writes,2);
   f.emit(0,'backup');
   await page.getByRole('button',{name:'Backup: 8. Filtrar convocatoria',exact:true}).waitFor();
   if(!timed)await page.screenshot({path:'test-results/late-availability.png'});
  }finally{await f.close();}
 }
});

test('el cierre mantiene el cooldown y al finalizar desaparecen los controles de voto',async()=>{
 const now=Date.now(),f=await fixture({status:'closed',cooldown:true,clockTime:now,endsAt:new Date(now+120000).toISOString()});
 try {
  const {page}=f,panel=page.getByTestId('availability-actions');
  await panel.getByText(/Podrás cambiar tu voto en/).waitFor();
  for(const label of ['Disponible','No disponible','Backup'])assert.equal(await panel.getByRole('button',{name:`${label} para Jugador_4`,exact:true}).getAttribute('aria-disabled'),'true');
  await page.clock.fastForward(31000);
  for(const label of ['No disponible','Backup'])await panel.getByRole('button',{name:`${label} para Jugador_4`,exact:true,disabled:false}).waitFor();
  await page.clock.fastForward(90001);
  await panel.waitFor({state:'hidden'});
  assert.equal(f.data.writes,0);
 }finally{await f.close();}
});

test('un aviso pendiente no guarda el voto cuando ya finalizó la convocatoria',async()=>{
 const now=Date.now(), f=await fixture({status:'closed',clockTime:now,endsAt:new Date(now+120000).toISOString()});
 try {
  const {page}=f;
  await page.getByRole('button',{name:'No disponible para Jugador_4',exact:true}).click();
  const dialog=page.getByRole('dialog',{name:'Cambiar voto',exact:true});
  await dialog.waitFor();
  await page.clock.fastForward(121000);
  await dialog.waitFor({state:'hidden'});
  assert.equal(f.data.writes,0);
 }finally{await f.close();}
});

test('five main tabs share header and content alignment at desktop and mobile widths', async () => {
  for (const width of [1280,393]) {
    const f=await fixture({width, expandPanels:false});
    try {
      const tabs=['Inicio','Plantilla','Convocatoria','VPG','Analista'];
      const measures=[];
      for (const [index,tab] of tabs.entries()) {
        const button=f.page.getByRole('tab',{name:tab,exact:true});
        await button.click();
        await f.page.waitForURL(new RegExp('/'+['home','roster','call-up','competitions','analyst'][index]+'(?:\\?|$)'));
        const frame=f.page.getByTestId('club-tab-header').filter({visible:true});
        const scroll=frame.locator('..').getByTestId('club-tab-scroll');
        const [header,content]=await Promise.all([
          frame.evaluate(el=>({width:el.getBoundingClientRect().width,x:el.getBoundingClientRect().x,
            pad:getComputedStyle(el).paddingInlineStart})),
          scroll.evaluate(el=>{const box=el.firstElementChild, r=box.getBoundingClientRect();
            return {width:r.width,x:r.x,pad:getComputedStyle(box).paddingInlineStart};}),
        ]);
        measures.push({header,content});
      }
      assert.equal(measures[0].header.width,Math.min(width,880));
      for (const [index,measure] of measures.entries()) {
        assert.deepEqual(measure,measures[0],`width ${width}, ${tabs[index]}`);
      }
    } finally { await f.close(); }
  }
});


for (const [status, label] of [['available','Disponible'],['unavailable','No disponible'],['backup','Backup'],['unanswered','Sin responder']]) {
  test(`Tu disponibilidad destaca solo el valor de ${status}`, async () => {
    const f = await fixture({ownAvailability:status});
    try {
      const bar = f.page.getByTestId('availability-actions');
      await bar.getByText(`Tu disponibilidad: ${label}`,{exact:true}).waitFor();
      const value = bar.getByTestId('own-availability-status');
      if (status === 'unanswered') {
        assert.equal(await value.count(),0);
        return;
      }
      assert.equal(await value.innerText(),label);
      const actual = await value.evaluate(el=>({color:getComputedStyle(el).color,weight:getComputedStyle(el).fontWeight,
        prefixColor:getComputedStyle(el.parentElement).color,prefixWeight:getComputedStyle(el.parentElement).fontWeight}));
      const buttonColor = await bar.getByRole('button',{name:`${label} para Jugador_4`,exact:true})
        .getByText(label,{exact:true}).evaluate(el=>getComputedStyle(el).color);
      assert.equal(actual.color,buttonColor);
      assert.equal(actual.weight,'700');
      assert.notEqual(actual.prefixColor,actual.color);
      assert.notEqual(actual.prefixWeight,actual.weight);
    } finally { await f.close(); }
  });
}

test('confirma antes de sustituir el borrador y no permite modificar una crónica publicada', async () => {
  const match = (id, opponent, selected) => ({id, opponent, selected, suggested: true, played_at: '2020-01-01T21:00:00Z',
    match_type: 'friendlyMatch', goals_for: 2, goals_against: 0});
  const chronicleReview = {revision:'r1', matches:[match('m1','Rival Uno',true),match('m2','Rival Dos',true), match('m3','Rival Tres',false)],
    hasCoverage:true, truncated:false, chronicle:[], chroniclePublished:false,
    aiDraft:{evidenceKey:'draft-1',headline:'Borrador original',observations:[]}};
  const f=await fixture({role:'admin',status:'closed',historical:true,expandPanels:false,chronicleReview});
  const {page,data}=f;
  try {
    const save=page.getByRole('button',{name:'Guardar selección de partidos',exact:true});
    const rival=page.getByRole('checkbox',{name:/Rival Uno/});
    const modal=page.getByRole('dialog',{name:'¿Cambiar los partidos de la crónica?'});
    await page.getByText('Borrador original',{exact:true}).waitFor();
    await rival.click();
    await page.getByRole('checkbox',{name:/Rival Tres/}).click();
    await save.click();
    await modal.getByText(/Se eliminará el borrador anterior.*unos minutos/).waitFor();
    assert.equal(data.reviewWrites.length,0);
    await modal.getByRole('button',{name:'Cancelar',exact:true}).click();
    assert.equal(data.reviewWrites.length,0);
    await save.click();
    await modal.getByRole('button',{name:'Guardar y regenerar',exact:true}).click();
    await page.getByText('Selección de partidos guardada.',{exact:true}).waitFor();
    await page.getByText(/El nuevo borrador puede tardar unos minutos/).waitFor();
    assert.deepEqual(data.reviewWrites[0].p_match_ids,['m2','m3']);
    assert.equal(data.reviewWrites[0].p_expected_revision,'r1');
    chronicleReview.aiDraft={evidenceKey:'draft-2',headline:'Nuevo borrador',observations:[]};
    await page.getByRole('button',{name:'Actualizar',exact:true}).click();
    await page.getByText('Nuevo borrador',{exact:true}).waitFor();
    chronicleReview.chroniclePublished = true;
    await page.getByRole('button',{name:'Actualizar',exact:true}).click();
    await page.getByText('La crónica ya está publicada. No se puede cambiar la selección.',{exact:true}).waitFor();
    assert.equal(await rival.isDisabled(),true);
    assert.equal(await save.count(),0);
    assert.equal(data.reviewWrites.length,1);
  } finally { await f.close(); }
});

test('captain can plan roster guests for the selected date and toggle available counts without voting as a player', async () => {
  const f = await fixture({role:'admin',width:320,rosterGuests:true});
  const {page} = f;
  const filter = (name,n) => page.getByRole('button',{name:`${name}: ${n}. Filtrar convocatoria`,exact:true});
  try {
    await page.getByRole('button',{name:'Añadir prueba desde Plantilla',exact:true}).click();
    await page.getByRole('button',{name:'Prueba prevista',exact:true}).click();
    await page.getByRole('button',{name:'Incluir en esta convocatoria',exact:true}).click();
    const trial = page.getByRole('switch',{name:'Disponibilidad de Prueba prevista',exact:true});
    await trial.waitFor();
    assert.equal(await trial.isChecked(),false);
    await filter('Todos',24).waitFor();
    await page.getByRole('button',{name:'Añadir ayuda desde Plantilla',exact:true}).click();
    await page.getByRole('button',{name:'Ayuda prevista',exact:true}).click();
    await page.getByRole('button',{name:'Incluir en esta convocatoria',exact:true}).click();
    const helper = page.getByRole('switch',{name:'Disponibilidad de ayuda 2',exact:true});
    await helper.waitFor();
    await trial.click();
    await filter('Disponibles',7).waitFor();
    assert.equal(await trial.isChecked(),true);
    await helper.click();
    await filter('Todos',26).waitFor();
    assert.equal(await helper.isChecked(),true);
    await filter('Disponibles',8).click();
    await trial.waitFor();
    await helper.waitFor();
    assert.equal(await page.getByText('Trial_fuera_del_total',{exact:true}).count(),0);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth > innerWidth),false);
    await trial.click();
    await filter('Disponibles',7).waitFor();
    await trial.waitFor({state:'hidden'});
    assert.equal(f.data.writes,0);
    await filter('Todos',25).click();
    if (await page.getByRole('button',{name:'PRUEBAS (2)',exact:true}).getAttribute('aria-expanded')==='false')
      await page.getByRole('button',{name:'PRUEBAS (2)',exact:true}).click();
    f.data.rejectGuest=true;
    await trial.click();
    await page.getByText('No se pudo guardar la disponibilidad. Actualiza la convocatoria e inténtalo de nuevo.',{exact:true}).waitFor();
    assert.equal(await trial.isChecked(),false);
    await filter('Todos',25).waitFor();
  } finally { await f.close(); }
});

test('a member sees guest confirmations through Realtime with no switch or private access', async () => {
  const f = await fixture();
  try {
    f.emitGuestVote('trial','trial',true);
    await f.page.getByRole('button',{name:'Disponibles: 7. Filtrar convocatoria',exact:true}).click();
    await f.page.getByText('Trial_fuera_del_total',{exact:true}).waitFor();
    assert.equal(await f.page.getByRole('switch',{name:'Disponibilidad de Trial_fuera_del_total',exact:true}).count(),0);
    assert.equal(f.data.privateReads,0);
    f.emitGuestVote('trial','trial',false);
    await f.page.getByRole('button',{name:'Disponibles: 6. Filtrar convocatoria',exact:true}).waitFor();
    await f.page.getByText('Trial_fuera_del_total',{exact:true}).waitFor({state:'hidden'});
  } finally { await f.close(); }
});

test('old production schema keeps normal call-up and guest listings when the optional migration is absent', async () => {
  const f = await fixture({role:'admin',guestBackendMissing:true});
  try {
    await f.page.getByRole('button',{name:'Disponibles: 6. Filtrar convocatoria',exact:true}).waitFor();
    await f.page.getByText('Trial_fuera_del_total',{exact:true}).waitFor();
    assert.equal(await f.page.getByRole('switch',{name:'Disponibilidad de Trial_fuera_del_total',exact:true}).count(),0);
    assert.equal(await f.page.getByRole('button',{name:'Añadir prueba desde Plantilla',exact:true}).count(),0);
    assert.equal(await f.page.getByText('Respuestas no disponibles.',{exact:true}).count(),0);
  } finally { await f.close(); }
});

test('dashboard home keeps roster green and guest availability separate in orange, updates remotely',async()=>{
 const f=await fixture({role:'admin',expandPanels:false});
 try {
  await f.page.getByText('Inicio',{exact:true}).click();
  await f.page.getByText('Jugadores: 6/24',{exact:true}).waitFor();
  const trials=f.page.getByTestId('home-guest-trials'),aids=f.page.getByTestId('home-guest-aids');
  await f.page.getByText('Pruebas: 0/1',{exact:true}).waitFor();
  await f.page.getByText('Ayudas: 0/1',{exact:true}).waitFor();
  assert.equal(await trials.evaluate(node=>getComputedStyle(node).color),'rgb(255, 179, 107)');
  assert.equal(await aids.evaluate(node=>getComputedStyle(node).color),'rgb(255, 179, 107)');
  f.emitGuestVote('trial','trial',true);f.emitGuestVote('aid','aid',true);
  await f.page.getByText('Pruebas: 1/1',{exact:true}).waitFor();
  await f.page.getByText('Ayudas: 1/1',{exact:true}).waitFor();
  assert.equal(await f.page.getByText('Jugadores: 6/24',{exact:true}).count(),1);
  f.emitGuestVote('trial','trial',false);
  await f.page.getByText('Pruebas: 0/1',{exact:true}).waitFor();
  assert.equal(await f.page.getByText('Jugadores: 6/24',{exact:true}).count(),1);
 } finally {await f.close();}
});
