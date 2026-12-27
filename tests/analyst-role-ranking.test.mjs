import {test} from 'node:test';
import assert from 'node:assert/strict';
import {answerMatchChat} from '../src/features/analyst/match-chat.ts';
import {mergeArchivePlayers} from '../src/features/analyst/archive-player-data.ts';
import {mergeReviewedVideo} from '../src/features/analyst/reviewed-video.ts';
const base=Array.from({length:4},(_,i)=>({id:String(i+1),name:'Amistoso · Rival '+(i+1),at:`2026-12-${20+i}T20:00:00Z`,final:{score:[2,0]}}));
const player=(name,position,rating,goals=0,assists=0)=>({name,position,stats:{valoracion_ea:rating,goles:goals,asistencias:assists,pases:10,pases_completados:8}});
const rows=base.map((m,i)=>({id:m.id,players:[player('Alvaro','midfielder',8+i/10,0,1),player('Bruno','midfielder',7,1),player('C','forward',10),player('D',i===0?'midfielder':'defender',10),player('E','midfielder',0)]}));
const data={timezone:'Europe/Madrid',matches:mergeArchivePlayers(base,rows)};
test('la pregunta exacta de la beta responde según nota media en su posición, muestra suficiente y sin IA',()=>{
 const a=answerMatchChat(data,'Quién es el centrocampista con mejor rendimiento ?');
 assert.equal(a.direct,true);assert.match(a.text,/Alvaro tiene la mayor valoración media de EA entre los centrocampistas/);
 assert.match(a.text,/8,15\/10.*4 partidos/);assert.match(a.text,/Bruno: 7\/10/);
 assert.doesNotMatch(a.text,/C:|D:|E:/);assert.match(a.text,/últimos 4 encuentros/);
 assert.equal(a.sources.length,1);
 const follow=answerMatchChat(data,'¿Y Bruno?',{previous:a.focus});assert.equal(follow.direct,true);assert.match(follow.text,/Bruno: 7\/10/);
});
test('fecha exacta y cambio de línea preservan el juego real por posición',()=>{
 const a=answerMatchChat(data,'¿Quién es el mejor centrocampista ayer?',{now:new Date('2026-12-24T11:00:00Z')});
 assert.match(a.text,/Alvaro tiene la mayor/);assert.deepEqual(a.focus.matchIds,['4']);
 const d=answerMatchChat(data,'¿Y el defensa?',{previous:a.focus});assert.match(d.text,/D tiene la mayor/);assert.deepEqual(d.focus.matchIds,['4']);
 assert.match(answerMatchChat(data,'¿Quién es el mejor centrocampista 2026-12-01?').text,/No tengo suficientes/);
});
test('la ficha revisada aporta datos avanzados sin sustituir el rol o nota EA, los alias no se adivinan',()=>{
 const video=[{id:'4',at:base[3].at,stage:'full_time',provider:'youtube',video_id:'notPrivate1',evidence:{rival:'Rival 4',players:[{player:'Alvaro',posicion:'MC',basic:{valoracion_ea:9.9},advanced:{intercepciones:4}},{player:'Alias no vinculado',posicion:'MC',basic:{valoracion_ea:10},advanced:{intercepciones:5}}]}}];
 const merged=mergeReviewedVideo(data.matches,video);
 const a=merged.at(-1).final.players.find(p=>p.name==='Alvaro');
 assert.equal(a.stats.interceptions,4);assert.equal(a.stats.rating,8.3);assert.equal(a.position,'midfielder');
 const result=answerMatchChat({...data,matches:merged},'Quién es el centrocampista con mejor rendimiento ?');
 assert.match(result.text,/Alvaro tiene la mayor/);assert.doesNotMatch(result.text,/Alias no vinculado/);
});
test('no trata como cero la ausencia de puntuación ni admite otras disciplinas',()=>{
 const empty={...data,matches:base};
 assert.match(answerMatchChat(empty,'Quién es el centrocampista con mejor rendimiento ?').text,/No tengo suficientes valoraciones/);
 assert.equal(answerMatchChat(data,'Dime la capital de Francia y el mejor centrocampista').outOfScope,true);
});
test('la precisión y pases completados se consultan desde el archivo, no por inferencia',()=>{
 const result=answerMatchChat(data,'¿Qué centrocampista completó más pases?');
 assert.equal(result.direct,true);assert.match(result.text,/Alvaro: 32 de 40/);assert.doesNotMatch(result.text,/C:/);
 assert.match(answerMatchChat(data,'¿Cuántas entradas ganadas hizo Alvaro?').text,/No hay datos individuales/);
});
