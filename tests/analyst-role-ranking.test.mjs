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

test('seguir con solo amistosos cambia el conjunto, no reutiliza la clasificación mixta de 50 encuentros',()=>{
 const mixed=Array.from({length:81},(_,i)=>{
   const friendly=i<31||i>=62;
   return {id:String(i+1),name:(friendly?'Amistoso':'Liga EA')+' · Rival '+i,matchType:friendly?'friendlyMatch':'leagueMatch',
     at:new Date(Date.UTC(2026,8,1+i,20)).toISOString(),final:{players:[
       {name:'Alvaro',position:'midfielder',archived:true,stats:{rating:friendly?9:6}},
       {name:'Bruno',position:'midfielder',archived:true,stats:{rating:friendly?7:10}},
       {name:'Selu',position:'defender',archived:true,stats:{rating:8}},
     ]}};
 });
 // A reviewed tournament changes the display name but retains the EA match type.
 const reviewed=mergeReviewedVideo(mixed,[{id:'81',at:mixed[80].at,stage:'full_time',provider:'youtube',video_id:'notPrivate1',evidence:{rival:'Rival 80',competition:'Winter Cup',players:[{player:'Alvaro',posicion:'MC',basic:{valoracion_ea:10}}]}}]);
 assert.equal(reviewed.find(m=>m.id==='81').matchType,'friendlyMatch');
 assert.match(reviewed.find(m=>m.id==='81').name,/Winter Cup/);
 const dataset={timezone:'Europe/Madrid',matches:reviewed};
 const first=answerMatchChat(dataset,'¿Quién es el centrocampista con mejor rendimiento?');
 assert.match(first.text,/Bruno tiene la mayor/);
 assert.equal(first.focus.matchIds.length,50);
 const filtered=answerMatchChat(dataset,'Y contando solo amistosos?',{previous:first.focus});
 assert.equal(filtered.direct,true);assert.match(filtered.text,/Alvaro tiene la mayor/);
 assert.match(filtered.text,/50 encuentros disponibles · solo amistosos/);
 assert.match(filtered.sources[0].label,/50 partidos.*solo amistosos/);
 assert.deepEqual(filtered.focus.matchIds,mixed.filter(m=>m.matchType==='friendlyMatch').map(m=>m.id));
 assert.notDeepEqual(first.focus.matchIds,filtered.focus.matchIds);
 const scoped=answerMatchChat(dataset,'Y contando solo amistosos?',{previous:first.focus,scopeOnly:true});
 assert.deepEqual(scoped.focus.matchIds,filtered.focus.matchIds);
 const general=answerMatchChat(dataset,'¿Quién es el jugador con mejor rendimiento?');
 assert.match(general.text,/Bruno tiene la mayor/);
 const generalFriendly=answerMatchChat(dataset,'Y contando solo amistosos?',{previous:general.focus});
 assert.match(generalFriendly.text,/Alvaro tiene la mayor/);
 assert.equal(generalFriendly.focus.performance,'all');
 assert.deepEqual(generalFriendly.focus.matchIds,filtered.focus.matchIds);
 // Subsequent shorthand questions retain the actual restricted match IDs.
 const next=answerMatchChat(dataset,'¿Y el mejor defensor?',{previous:filtered.focus});
 assert.match(next.text,/Selu tiene la mayor.*defensas/);
 assert.deepEqual(next.focus.matchIds,filtered.focus.matchIds);
 const switched=answerMatchChat(dataset,'Y contando solo Liga EA?',{previous:filtered.focus});
 assert.match(switched.text,/Bruno tiene la mayor/);
 assert.match(switched.text,/31 encuentros disponibles · solo Liga EA/);
 assert.deepEqual(switched.focus.matchIds,mixed.filter(m=>m.matchType==='leagueMatch').map(m=>m.id));
 const why=answerMatchChat(dataset,'¿Y por qué?',{previous:filtered.focus});
 assert.notEqual(why.direct,true);
 assert.notEqual(why.text,filtered.text);
});

test('el filtro de tipo preserva la fecha explícita y permite cambiar de tipo dentro de ese día',()=>{
 const dataset={timezone:'Europe/Madrid',matches:[
   {id:'1',at:'2026-12-18T20:00:00Z',name:'Amistoso · Anterior',matchType:'friendlyMatch',final:{players:[{name:'Alvaro',position:'midfielder',stats:{rating:9}}]}},
   {id:'2',at:'2026-12-20T20:00:00Z',name:'Amistoso · Día',matchType:'friendlyMatch',final:{players:[{name:'Alvaro',position:'midfielder',stats:{rating:8}}]}},
   {id:'3',at:'2026-12-20T21:00:00Z',name:'Liga EA · Día',matchType:'leagueMatch',final:{players:[{name:'Bruno',position:'midfielder',stats:{rating:10}}]}},
   {id:'4',at:'2026-12-20T22:00:00Z',name:'Partido revisado · Sin tipo confirmado',final:{players:[{name:'Bruno',position:'midfielder',stats:{rating:10}}]}},
 ]};
 const first=answerMatchChat(dataset,'¿Quién es el centrocampista con mejor rendimiento el 2026-12-20?');
 assert.deepEqual(first.focus.matchIds,['2','3','4']);
 const friendly=answerMatchChat(dataset,'Y contando solo amistosos?',{previous:first.focus});
 assert.deepEqual(friendly.focus.matchIds,['2']);
 assert.match(friendly.text,/Alvaro tiene la mayor/);
 assert.match(friendly.sources[0].label,/1 partido.*solo amistosos/);
 const league=answerMatchChat(dataset,'Y contando solo Liga EA?',{previous:friendly.focus});
 assert.deepEqual(league.focus.matchIds,['3']);
 assert.match(league.text,/Bruno tiene la mayor/);
});

test('comparativa de delanteros nombrados en amistosos respeta rol, ventana y seguimiento sin IA',()=>{
 const make=(i,type,players)=>({id:String(i),name:'Rival '+i,matchType:type,at:new Date(Date.UTC(2026,9,1+i,20)).toISOString(),final:{players}});
 const mazo=(position='forward',goals=0)=>({name:'MAZO NEGRO31',position,archived:true,stats:{goals,assists:1,shots:2,rating:6}});
 const sals=(position='forward',goals=2)=>({name:'Salsinhes',position,archived:true,stats:{goals,assists:1,shots:3,rating:9}});
 const matches=Array.from({length:53},(_,i)=>make(i,'friendlyMatch',i===0?[mazo('forward',99)]:i<47?[]:i===47?[mazo('defender',99),sals('defender',99)]:i===48?[mazo()]:[mazo(),sals()]));
 matches.push(make(54,'leagueMatch',[mazo('forward',99),sals('forward',99)]));
 const data={timezone:'Europe/Madrid',matches};
 const first=answerMatchChat(data,'Contando solo partidos amistosos, ¿quién es mejor delantero, Mazo Negro o Salsinhes?');
 assert.equal(first.direct,true);
 assert.match(first.text,/últimos 50 partidos disponibles/);
 assert.match(first.text,/MAZO NEGRO31: 5 partidos.*goles: 0/);
 assert.match(first.text,/Salsinhes: 4 partidos.*goles: 8/);
 assert.match(first.text,/Salsinhes destaca en esta muestra/);
 assert.equal(first.focus.performance,'forward');
 assert.equal(first.focus.matchType,'friendlyMatch');
 assert.equal(first.focus.matchIds.length,50);
 const next=answerMatchChat(data,'¿Y en goles?',{previous:first.focus});
 assert.equal(next.direct,true);
 assert.match(next.text,/MAZO NEGRO31: 5 partidos.*goles: 0/);
 assert.match(next.text,/Salsinhes: 4 partidos.*goles: 8/);
 assert.deepEqual(next.focus.matchIds,first.focus.matchIds);
 assert.equal(next.focus.performance,'forward');
 const missing=answerMatchChat(data,'Contando solo amistosos, ¿quién es mejor delantero, Mazo Negro o Desconocido?');
 assert.equal(missing.direct,true);assert.match(missing.text,/No encuentro los dos jugadores/);
 const incomplete={...data,matches:matches.map(m=>m.id==='49'?{...m,final:{players:m.final.players.map(p=>p.name==='Salsinhes'?{...p,stats:{...p.stats,goals:undefined}}:p)}}:m)};
 const partial=answerMatchChat(incomplete,'¿Quién es mejor delantero, Mazo Negro o Salsinhes, solo amistosos?');
 assert.match(partial.text,/3\/4 con dato/);assert.match(partial.text,/No saco un ganador global/);
});
