import {test} from 'node:test';
import assert from 'node:assert/strict';
import {answerMatchChat} from '../src/features/analyst/match-chat.ts';
const d={timezone:'Europe/Madrid',matches:[
 {id:'m1',name:'Ida · Rival',at:'2026-12-20T20:00:00Z',half:{score:[2,0],team:{xg:2}},final:{score:[3,1]}},
 {id:'m2',name:'Vuelta · Rival',at:'2026-12-20T22:00:00Z',final:{score:[2,0],team:{xg:3},players:[
   {name:'Central',stats:{interceptions:5,keyPasses:0}},{name:'Medio',stats:{interceptions:0,keyPasses:3}},
 ]}},
 {id:'m3',name:'Ida · Otro',at:'2026-12-19T23:10:00Z',final:{score:[1,0]}},
],stories:[{title:'La reacción',text:'El equipo aumentó su peligro en la vuelta.',at:'2026-12-20T22:00:00Z',matchIds:['m2']}]};
test('métricas, nombres y preguntas de seguimiento conservan encuentro y periodo',()=>{
 const a=answerMatchChat(d,'¿Quién hizo más intercepciones en la vuelta?');
 assert.match(a.text,/Central: 5/);assert.match(a.text,/Medio: 0/);
 const b=answerMatchChat(d,'¿Y Medio?',{previous:a.focus});
 assert.match(b.text,/Medio: 0/);assert.doesNotMatch(b.text,/Central/);
 assert.equal(b.sources[0].label,'Vuelta · Rival · Final');
});
test('un cero medido se muestra; no se copia xG de otro partido o tramo',()=>{
 assert.match(answerMatchChat(d,'¿Cuánto xG hicimos al descanso del último partido?').text,/No tengo xG verificado/);
 assert.match(answerMatchChat(d,'¿Cuánto xG hicimos al descanso?',{selectedId:'m1'}).text,/2 xG/);
 assert.match(answerMatchChat(d,'¿Cuánto xG hicimos?',{selectedId:'m1'}).text,/No tengo xG verificado/);
});
test('crónica publicada se usa como texto, nunca como sustituto de estadísticas',()=>{
 const a=answerMatchChat(d,'¿Qué dice la crónica de la vuelta?');
 assert.match(a.text,/La reacción/);assert.match(a.text,/aumentó su peligro/);
 assert.match(answerMatchChat(d,'¿Qué dice la crónica?',{selectedId:'m1'}).text,/No hay una crónica/);
 assert.match(answerMatchChat(d,'¿Cuál fue el PPDA?').text,/no puedo consultar/);
});
test('ayer usa la fecha del club, no el último encuentro',()=>{
 assert.match(answerMatchChat(d,'¿Cómo quedamos ayer?',{now:new Date('2026-12-21T11:00:00Z')}).text,/3–1/);
 assert.match(answerMatchChat(d,'¿Cómo quedamos ayer?',{now:new Date('2026-12-23T11:00:00Z')}).text,/No encuentro partidos/);
});
test('no mezcla estadísticas intentadas y completadas; acepta instrucciones simples',()=>{
 assert.match(answerMatchChat(d,'¿Quién completó más pases?').text,/No hay datos individuales de pases completados/);
 const a=answerMatchChat(d,'¿Quién hizo más intercepciones?',{instruction:'Sé breve'});
 assert.match(a.text,/Central/);assert.doesNotMatch(a.text,/Medio/);
});

test('el contrato del modelo no mezcla borradores ni añade cifras fuera de las referencias',async()=>{
 const {redraftAnalystAnswer}=await import('../workers/video-team/analyst-answer.mjs');
 const evidence=[{kind:'measured',scope:'Vuelta / Final',value:'Selu: 5 intercepciones',label:'Vuelta · Defensa'},
   {kind:'published_chronicle',scope:'Vuelta / Crónica',value:'Wabi mantuvo la iniciativa',label:'Crónica publicada'}];
 const input={question:'¿Qué destacó?',instruction:'Breve',thread:['¿Cómo quedamos?'],evidence};
 const out=await redraftAnalystAnswer(input,async req=>{
  assert.equal(req.context.instruction,'Breve');
  assert.equal(req.context.evidence[1].kind,'published_chronicle');
  return {paragraphs:[{text:'Mi destacado: {{E1}}.',refs:['E1']}]};
 });
 assert.match(out.text,/Selu: 5/);assert.deepEqual(out.sources,['Vuelta · Defensa']);
 await assert.rejects(redraftAnalystAnswer(input,async()=>({paragraphs:[{text:'Fueron 7.',refs:['E1']}]})),/sin respaldo/);
 await assert.rejects(redraftAnalystAnswer({...input,evidence:[{...evidence[1],kind:'draft'}]},async()=>null),/no autorizada/);
});

test('una crónica sin IDs de partido nunca se usa como sustituto de la solicitada',()=>{
 const unrelated={title:'Amistosos del jueves',text:'Resumen sin relación con el torneo.',at:'2026-12-20T23:00:00Z'};
 const scope={...d,matches:d.matches.map(m=>({...m,name:'Winter Cup · '+m.name})),stories:[unrelated]};
 for (const q of [
   '¿Qué dice la crónica de la Winter Cup?', '¿Qué dice la crónica contra Rival?',
   '¿Qué dice la crónica de la vuelta?', '¿Qué dice la crónica de otra copa?',
   '¿Qué dice la crónica de la Winter Cup de ayer?',
 ]) {
   const a=answerMatchChat(scope,q,{now:new Date('2026-12-22T11:00:00Z')});
   assert.match(a.text,/No hay una crónica/,q);
   assert.deepEqual(a.sources,[]);
 }
 assert.match(answerMatchChat(scope,'Muéstrame la última crónica').text,/Amistosos del jueves/);
 assert.match(answerMatchChat({...scope,stories:[unrelated,...d.stories]},'¿Qué dice la crónica de la Winter Cup?').text,/La reacción/);
});

test('mismo número de fichas de partidos distintos no entra en un ranking',()=>{
 const m=(id,day,name,count)=>({id,name:'Winter Cup · '+id,at:'2026-12-'+day+'T20:00:00Z',
  final:{players:[{name,stats:{interceptions:count}}]}});
 const scope={timezone:d.timezone,matches:[m('ida','19','Central',1),m('vuelta','20','Medio',7)]};
 const result=answerMatchChat(scope,'¿Quién hizo más intercepciones en la Winter Cup, Central o Medio?');
 assert.match(result.text,/Central: 1 \(1\/2/);
 assert.match(result.text,/Medio: 7 \(1\/2/);
 assert.match(result.text,/no saco un ganador/);
});
