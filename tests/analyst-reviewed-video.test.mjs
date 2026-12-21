import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mergeReviewedVideo} from '../src/features/analyst/reviewed-video.ts';
import {answerMatchChat} from '../src/features/analyst/match-chat.ts';
const mk=(id,at,leg,stage,goles,stats={})=>({id,at,stage,provider:'youtube',video_id:'notPrivate1',evidence:{
  competition:'Winter Cup',round:'cuartos',leg,rival:'TEN eSports',score:[2,0],
  team:{xg:{team:2,rival:1}},players:[
    {player:'manoliko91',basic:{goles,posesion_perdida:leg==='ida'?2:5},advanced:{}},
    {player:'Salsinhes',basic:{},advanced:stats.left??{}},{player:'yung-bio31',basic:{},advanced:stats.right??{}},
  ],
}});
test('history and video: scoped comparison, aliases, coverage and follow-up',()=>{
  const rows=[
    mk('1','2026-12-20T22:00:00Z','ida','half_time',1),
    mk('1','2026-12-20T22:00:00Z','ida','full_time',3),
    mk('2','2026-12-20T23:10:00Z','vuelta','full_time',1,{
      left:{duelos_defensivos_ganados:4,pases_completados_bajo_presion:2,intercepciones:2},
      right:{duelos_defensivos_ganados:2,pases_completados_bajo_presion:3,intercepciones:2},
    }),
  ];
  const d={timezone:'Europe/Madrid',matches:mergeReviewedVideo([],rows)};
  assert.match(answerMatchChat(d,'¿En qué empeoró Manu en la Winter Cup?').text,/goles: 3 → 1/);
  const a=answerMatchChat(d,'¿Quién defendió mejor en la vuelta contra TEN, Salsinhes o Junior?');
  assert.match(a.text,/Salsinhes: 4/);
  assert.match(a.text,/yung-bio31: 2/);
  const f=answerMatchChat(d,'¿Y bajo presión?',{previous:a.focus});
  assert.match(f.text,/yung-bio31: 3/);
  const explicit=answerMatchChat(d,'¿Y quién completó más pases bajo presión?',{previous:a.focus});
  assert.deepEqual(explicit,f);
  assert.match(answerMatchChat(d,'¿Intercepciones de Junior en la ida contra TEN?').text,/No equivale a cero/);
});
