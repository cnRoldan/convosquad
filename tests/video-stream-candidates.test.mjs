import { test } from 'node:test';
import assert from 'node:assert/strict';
import {selectCandidates} from '../workers/video-team/select-candidates.mjs';
const stream={provider:'twitch',videoId:'123',channelId:'15',
  actualStartAt:'2026-12-20T20:50Z',actualEndAt:'2026-12-20T22:52Z'};
const upload={provider:'youtube',videoId:'x0DweNo9O1g',channelId:'abc',
  publishedAt:'2026-12-20T23:15Z'};
const context={start:'2026-12-20T21:00Z',end:'2026-12-20T23:00Z',
  now:'2026-12-21T01:00Z',startingXI:['1','2'],
  channels:[{provider:'twitch',channelId:'15',playerId:'1',active:true},
    {provider:'youtube',channelId:'abc',playerId:'2',active:true},
    {provider:'twitch',channelId:'27',playerId:'3',active:true}],
  videos:[stream,upload,{...stream,videoId:'124',channelId:'27'},stream,
    {...stream,videoId:'125',actualEndAt:'2026-12-20T20:59Z'}]};
test('no search before two hours after close',()=>{
  assert.deepEqual(selectCandidates({...context,now:'2026-12-21T00:59Z'}),[]);
});
test('linked XI only, unique source, time overlap, uploads awaiting verification',()=>{
  const results=selectCandidates(context);
  assert.deepEqual(results.map(r=>r.videoId),['123',upload.videoId]);
  assert.ok(results.every(r=>r.status==='awaiting_authorized_media_and_match_confirmation'));
});
