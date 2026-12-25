import type { ChatDataset } from './match-chat';

// This dataset is invented. Never bundle a real club's player data in a public preview.
export const analystDemoData:ChatDataset = {
  demo:true,timezone:'Europe/Madrid',matches:[
    { id:'demo-1',name:'Ida · Club Arena',at:'2026-12-20T20:00:00Z',
      half:{score:[2,0],team:{xg:1.55,shots:6,possession:61}},
      final:{score:[3,1],team:{xg:2.9,shots:11,possession:59},rival:{xg:0.6},players:[
        {name:'Nico',stats:{goals:2,assists:0,rating:8.6}},{name:'Dani',stats:{goals:0,assists:1,rating:7.8}},
        {name:'Álex',stats:{goals:1,assists:0,rating:8.5}},
      ]}},
    { id:'demo-2',name:'Vuelta · Club Arena',at:'2026-12-20T22:00:00Z',
      half:{score:[0,0],team:{xg:0.9,shots:4,possession:63}},
      final:{score:[2,0],team:{xg:2.3,shots:9,possession:60,interceptions:14},rival:{xg:0.4},players:[
        {name:'Nico',stats:{goals:1,assists:0,xg:1.4,keyPasses:0,interceptions:0,rating:8.1}},
        {name:'Dani',stats:{goals:0,assists:1,xg:0.5,keyPasses:3,interceptions:2,rating:7.9}},
        {name:'Álex',stats:{goals:1,assists:0,xg:0.4,keyPasses:1,interceptions:5,rating:9}},
      ]}},
  ],stories:[{title:'La reacción tras el descanso',at:'2026-12-20T22:00:00Z',matchIds:['demo-2'],
    text:'El club mantuvo la iniciativa con el global a favor. Álex destacó atrás por sus cinco intercepciones y cerró el partido en el área rival.'}],
};
