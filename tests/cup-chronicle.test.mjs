import {test} from 'node:test';
import assert from 'node:assert/strict';
import { buildCupBrief, generateCupChronicle, renderCupDraft, readTeamExport, workersFreeWrite } from '../workers/video-team/chronicle.mjs';

const opts={club:'Club de prueba',competition:'Copa de prueba',corrections:[
  {type:'opponent_own_goal',matchId:'id-one',player:'Central Privado'},
  {type:'opponent_set_piece_goals',matchId:'id-two',count:1},
]};
const player=(jugador,posicion,goals,more={})=>({jugador,posicion,goles:goals,valoracion_ea:8,...more});
const pair=(n,rival,partido,corte,marcador,jugadores)=>({id_ea:n,rival,ronda:'octavos',partido,corte,marcador_wabi_primero:marcador,jugadores});
const row=(rival,partido,tramo,goles_wabi,goles_rival,xG_wabi,xG_rival)=>({rival,ronda:'Octavos',partido,tramo,goles_wabi,goles_rival,xG_wabi,xG_rival});
function fixture() {
  return [
    [row('Rival Privado','Ida','Descanso','1','0','0.8','0'),row('Rival Privado','Ida','Final','2','1','1.4','0'),
      row('Rival Privado','Vuelta','Final','1','1','','')],
    {partidos:[
      pair('id-one','Rival Privado','ida','descanso','1–0',[player('Atacante Privado','DC',1)]),
      pair('id-one','Rival Privado','ida','final','2–1',[player('Atacante Privado','DC',2),player('Central Privado','DCI',0)]),
      pair('id-two','Rival Privado','vuelta','final','1–1',[player('Atacante Privado','DC',1),player('Central Privado','DCI',0,{detalle:{intercepciones:4}})]),
    ]},
  ];
}
const mock={headline:'Una noche de contrastes',lead:'{{club}} cerró la eliminatoria con un {{R1.score}}.',
  ties:[{round:'octavos',text:'Ante {{M1}}, el {{M1F.score}} no explica la diferencia en ocasiones.'}],
  verdict:'El {{M2F.score}} de la vuelta invita a revisar la defensa a balón parado.',
  players:[
    {id:'P1',text:'Sostuvo el ataque con {{P1.goles}} goles.'},
    {id:'P2',text:'En la vuelta sumó {{P2.M2.intercepciones}} intercepciones.'},
  ],
};
test('separa descansos y finales, calcula parciales y deja huecos sin inventar ceros',()=>{
  const b=buildCupBrief(...fixture(),opts);
  assert.equal(b.evidence['T.score'],'3–2');
  assert.equal(b.evidence['R1.score'],'3–2');
  assert.equal(b.evidence['M1S.score'],'1–1');
  assert.equal(b.evidence['M1S.xG'],'0,6–0');
  assert.equal(b.teamTotals.xG,undefined);
  assert.equal(b.evidence['M1F.xG'],'1,4–0');
  assert.equal(b.evidence['P1.goles'],'3');
  assert.equal(b.evidence['P2.M1.intercepciones'],undefined);
  assert.equal(b.evidence['P2.M2.intercepciones'],'4');
  assert.deepEqual(b.matches[0].facts[0],{tipo:'autogol a favor del rival',jugador:'P2'});
  assert.equal(b.evidence[b.matches[1].facts[0].evidencia],'1');
});
test('rechaza otro partido, marcador discordante y cortes duplicados',()=>{
  const a=fixture(); a[1].partidos[0].id_ea='otro';
  assert.throws(()=>buildCupBrief(...a,opts),/tramo no válido/);
  const b=fixture(); b[0][1].goles_rival='0';
  assert.throws(()=>buildCupBrief(...b,opts),/discordante/);
  const c=fixture();c[0].push(c[0][1]);assert.throws(()=>buildCupBrief(...c,opts),/duplicadas/);
  const d=fixture();assert.throws(()=>buildCupBrief(...d,{...opts,corrections:[{matchId:'otro',type:'opponent_own_goal',player:'Central Privado'}]}),/otro partido/);
});
test('generación y render de punta a punta con modelo simulado: no envía nombres ni identificadores originales',async()=>{
  const b=buildCupBrief(...fixture(),opts);
  const text=await generateCupChronicle(b,async ({facts})=>{
    const wire=JSON.stringify(facts);
    assert.doesNotMatch(wire,/Privado|id-one|id-two|Club de prueba/);
    return mock;
  });
  assert.match(text,/Club de prueba cerró la eliminatoria con un 3–2/);
  assert.match(text,/Central Privado \(8 de media EA\): En la vuelta sumó 4 intercepciones/);
  assert.doesNotMatch(text,/\{\{/);
});
test('rechaza cifras inventadas, referencias cruzadas y jugadores omitidos',()=>{
  const b=buildCupBrief(...fixture(),opts);
  assert.throws(()=>renderCupDraft(b,{...mock,lead:'Ganó 7–0.'}),/no respaldada/);
  assert.throws(()=>renderCupDraft(b,{...mock,players:[mock.players[0]]}),/incompleta/);
  assert.throws(()=>renderCupDraft(b,{...mock,players:[mock.players[0],{id:'P2',text:'Ganó con {{P1.goles}} goles.'}]}),/fuera/);
  assert.throws(()=>renderCupDraft(b,{...mock,verdict:'Subió el xG a {{M2F.xG}}.'}),/fuera/);
});
test('transporte explícito sin cobros: no llama al proveedor sin configuración y rechaza respuestas truncadas',async()=>{
  const b=buildCupBrief(...fixture(),opts);
  let called=false;
  await assert.rejects(generateCupChronicle(b,input=>workersFreeWrite(input,{},async()=>{called=true;})),/no está habilitado/);
  assert.equal(called,false);
  const config={mode:'workers-free',accountId:'a'.repeat(32),token:'test-only'};
  await assert.rejects(generateCupChronicle(b,input=>workersFreeWrite(input,config,async (_url, req)=>{
    const wire=JSON.parse(req.body);
    assert.equal(wire.store,false);
    assert.doesNotMatch(req.body,/Privado|id-one|id-two/);
    return Response.json({choices:[{finish_reason:'length',message:{content:'{}'}}]});
  })),/incompleta/);
  const draft=await generateCupChronicle(b,input=>workersFreeWrite(input,config,async()=>Response.json({
    choices:[{finish_reason:'stop',message:{content:JSON.stringify(mock)}}],
  })));
  assert.match(draft,/VEREDICTO/);
});
test('lector rechaza estructura delimitada ambigua',()=>{
  assert.equal(readTeamExport('\uFEFFronda;tramo\r\nOctavos;Final')[0].ronda,'Octavos');
  assert.throws(()=>readTeamExport('ronda;ronda\n0;1'),/duplicadas/);
  assert.throws(()=>readTeamExport('ronda;fase\n0;1;2'),/no válida/);
});
