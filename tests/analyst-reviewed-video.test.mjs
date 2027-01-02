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

test('la noche confirmada no se divide a medianoche ni pierde el alcance en repreguntas',()=>{
  const ids=['267132618260498','267018948430483','267612066520215','267656071610156'];
  const times=['21:43:20','22:04:05','22:56:33','23:17:31'];
  const rows=ids.map((id,i)=>mk(id,'2026-12-20T'+times[i]+'Z',i%2?'vuelta':'ida','full_time',i+1));
  rows.push(mk(ids[0],'2026-12-20T21:43:20Z','ida','half_time',0));
  const d={timezone:'Europe/Madrid',matches:mergeReviewedVideo([],rows)};
  const a=answerMatchChat(d,'¿En qué empeoró Manu a lo largo de la noche?');
  assert.deepEqual(a.focus.matchIds,ids);
  assert.match(a.text,/4\/4 partidos/);
  assert.match(answerMatchChat({...d,matches:d.matches.slice(1)},'¿En qué empeoró Manu a lo largo de la noche?').text,/faltan partidos/);
  const b=answerMatchChat(d,'¿Y en esos cuatro partidos?',{previous:a.focus});
  assert.deepEqual(b.focus.matchIds,ids);
  assert.equal(b.text,a.text);
  const explicit=answerMatchChat(d,'¿En qué empeoró Manu en la noche de ayer?',{now:new Date('2026-12-21T11:00:00Z')});
  assert.deepEqual(explicit.focus.matchIds,ids);
  assert.deepEqual(answerMatchChat(d,'¿Cómo quedamos 2026-12-20?').focus.matchIds,ids.slice(0,3));
  const other={id:'unrelated',name:'Amistoso · Otro',at:'2026-12-21T18:00:00Z',final:{score:[1,0]}};
  const mixed={...d,matches:[...d.matches,other]};
  assert.match(answerMatchChat(mixed,'¿En qué empeoró Manu a lo largo de la noche?').text,/sesión confirmada/);
  assert.deepEqual(answerMatchChat(mixed,'¿En qué empeoró Manu en la Winter Cup?').focus.matchIds,ids);
  assert.match(answerMatchChat(d,'¿Y en esos cuatro partidos?').text,/qué partidos/i);
  assert.match(answerMatchChat(d,'¿Y en esos cuatro partidos?',{previous:{matchIds:ids.slice(1)}}).text,/No tengo confirmado/);
});
test('la comparación de duelos muestra denominador y no equivale a defensa global',()=>{
  const d={timezone:'Europe/Madrid',matches:mergeReviewedVideo([],[
    mk('2','2026-12-20T23:10:00Z','vuelta','full_time',1,{
      left:{duelos_defensivos_ganados:4,duelos_defensivos:5},right:{duelos_defensivos_ganados:2,duelos_defensivos:4}
    })
  ])};
  const a=answerMatchChat(d,'¿Quién defendió mejor en la vuelta contra TEN, Salsinhes o Junior?');
  assert.match(a.text,/Salsinhes: 4 de 5 \(80 %\)/);
  assert.match(a.text,/yung-bio31: 2 de 4 \(50 %\)/);
  assert.match(a.text,/no una valoración global/);
});
test('la precisión conjunta requiere numeradores exactos y nunca se infiere de porcentajes redondeados',()=>{
  const points=[[20,18,90],[2,1,50],[4,2,50],[4,2,50]];
  const rows=points.map(([passes,completed,rate],i)=>({
    id:String(i),name:'Winter Cup · Match '+i,at:'2026-12-20T2'+i+':00:00Z',
    final:{players:[{name:'manoliko91',stats:{passes,passCompletions:completed,passAccuracy:rate}}]}
  }));
  const d={timezone:'Europe/Madrid',matches:rows};
  const a=answerMatchChat(d,'¿Qué acierto de pase tuvo Manu en la Winter Cup?');
  assert.match(a.text,/76,67 % \(23\/30\)/);
  assert.match(a.text,/Acierto conjunto/);
  const b=answerMatchChat({...d,matches:rows.map((m,i)=>i===0?{...m,final:{players:[{name:'manoliko91',stats:{passes:20,passAccuracy:90}}]}}:m)},'¿Qué acierto de pase tuvo Manu en la Winter Cup?');
  assert.match(b.text,/60 % \(30 intentos\)/);
  assert.match(b.text,/Media por partido, no porcentaje conjunto/);
});

test('verified conflict final never borrows incomplete archive counters',()=>{
  const archived={id:'123',name:'Amistoso',at:'2026-12-27T22:00:00Z',final:{score:[3,0],players:[
    {name:'Jugador',position:'midfielder',stats:{goals:0,passes:3,passCompletions:2,rating:5}},
    {name:'Portero',position:'goalkeeper',stats:{goals:0,passes:0}},
  ]}};
  const reviewed={id:'123',at:archived.at,stage:'full_time',provider:'youtube',video_id:'notPrivate1',evidence:{
    rival:'Rival',score:[2,2],scoreConflict:true,players:[{player:'Jugador',position:'MVD',basic:{goles:2,pases:17,pases_precision_pct:82,valoracion_ea:8.6}}]}};
  const result=mergeReviewedVideo([archived],[reviewed])[0].final;
  assert.deepEqual(result.score,[2,2]);
  assert.deepEqual(result.players,[{name:'Jugador',position:'MVD',stats:{goals:2,passes:17,passAccuracy:82,rating:8.6}}]);
});
