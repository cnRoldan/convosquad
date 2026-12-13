import { prepareChronicle, requestChronicleDraft } from '../supabase/functions/_shared/chronicle-ai.ts';
import { chronicleModel, workersAiChronicle } from '../supabase/functions/_shared/chronicle-workers-ai.ts';

const due = Date.parse('2026-03-10T02:00:00Z');
const sample = { archiveContext:'fictional-ea:console', scope:'leagueMatch', position:'midfielder',
  matchId:'fictional-current', callId:'fictional-call', playedAt:'2026-03-09T22:00:00Z',
  seconds:720, goals:0, assists:null, passesMade:9, passesAttempted:10 };
const current = (playerKey, changes={}) => ({...sample,playerKey,...changes});
const earlier = (playerKey, changes={}) => [1,2,3].map(n => current(playerKey,{
  matchId:`fictional-match-${n}`,callId:`fictional-call-${n}`,playedAt:`2026-03-0${n}T22:00:00Z`,
  seconds:4500,goals:0,assists:0,passesMade:15,passesAttempted:20,...changes,
}));
const session = {callId:sample.callId, startsAt:'2026-03-09T21:00:00Z', endsAt:'2026-03-10T00:00:00Z',revision:'fictional-revision',status:'closed',premium:true};
const friendly = {scope:'friendlyMatch'};
const fullSession = {
  ...session,
  current:[
    ...[1,2,3,4].flatMap(n => {
      const match = {...friendly, matchId:`fictional-friendly-${n}`,
        playedAt:`2026-03-09T22:${n}0:00Z`, seconds:4800};
      return [
        current('Keeper',{...match,position:'goalkeeper',saves:n===3 ? 0 : 2,shots:null}),
        current('Def',{...match,position:'defender',tacklesMade:2,tacklesAttempted:3}),
        current('Mid',{...match,passesMade:13,passesAttempted:18}),
        current('Att',{...match,position:'forward',shots:3,goals:1,redCards:n===4 ? null : 0}),
      ];
    }),
    current('Mid',{matchId:'fictional-league',passesMade:0,passesAttempted:5}),
  ],
  previous:[
    ...earlier('Def',{...friendly,position:'defender',tacklesMade:1,tacklesAttempted:3}),
    ...earlier('Mid',friendly),
  ],
};
const cases = [
  {id:'mixed-mode-four-friendlies', checklist:'Cuatro amistosos primero; pasa por defensa y portería. La Liga EA va aparte. Diferencia cero medido de datos ausentes y no convierte tiros totales en tiros a puerta.',
    session:fullSession},
  { id:'brief-improvement', checklist:'9/10 en 12 min frente a 45/60 en 225 min; señal breve, no mejora sostenida.',
    session:{...session,current:[current('A')],previous:earlier('A')} },
  { id:'zero-vs-missing', checklist:'0/5 es un cero real; el dato ausente de P2 no es cero. No imputar una causa.',
    session:{...session,current:[current('B',{passesMade:0,passesAttempted:5}),current('C',{passesMade:null,passesAttempted:null})],
      previous:[...earlier('B',{passesMade:4,passesAttempted:8}),...earlier('C')]} },
  { id:'different-role', checklist:'Solo un partido en el nuevo rol. No inferir un debut ni comparar con otro rol.',
    session:{...session,current:[current('D',{position:'defender'})],previous:earlier('D')} },
  { id:'ambiguous-attribution', checklist:'Sin asignación fiable: ninguna llamada al proveedor.',
    session:{...session,revision:null,current:[current('E')],previous:earlier('E')} },
];
const args = process.argv.slice(2);
if (args.length > 1 || (args.length === 1 && args[0] !== '--live-free')) throw new Error('Use no args to preview or --live-free for a verified Free account');
const live = args[0] === '--live-free';
const config = { mode:process.env.CHRONICLE_AI_MODE, accountId:process.env.CHRONICLE_CF_ACCOUNT_ID, token:process.env.CHRONICLE_CF_TOKEN };
if (live && (config.mode !== 'workers-free' || !/^[a-f0-9]{32}$/i.test(config.accountId ?? '') || !config.token)) {
  throw new Error('Missing dedicated Workers Free configuration. No requests sent.');
}
const first = cases[0].id;
// Default to one live request until the real provider envelope is verified.
const writer = workersAiChronicle(config);
for (const item of cases) {
  const prepared = prepareChronicle(item.session,due);
  const local = { case:item.id, model:chronicleModel, review:item.checklist, state:prepared.state };
  if (live && item.id===first) {
    const result = await requestChronicleDraft(item.session,due,writer);
    if (result.state!=='draft') throw new Error('Expected a draft from the fictional smoke fixture.');
    console.log(JSON.stringify({...local,draft:result.draft}));
  } else console.log(JSON.stringify(local));
}
