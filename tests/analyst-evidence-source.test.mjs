import {test} from 'node:test';
import assert from 'node:assert/strict';
import {answerMatchChat} from '../src/features/analyst/match-chat.ts';
import {mergeReviewedVideo} from '../src/features/analyst/reviewed-video.ts';
import {mergeArchivePlayers} from '../src/features/analyst/archive-player-data.ts';

const id='123456789', at='2026-12-29T22:00:00Z';
const matches=mergeArchivePlayers([{id,at,name:'Amistoso · Legacy',matchType:'friendlyMatch',final:{score:[2,0]}}],[{
  id,players:[{name:'manoliko91',position:'forward',stats:{pases:17,pases_completados:12}}]
}]);
const twitch={id,at,stage:'full_time',provider:'twitch',video_id:'2971569764',evidence:{
  rival:'Legacy',score:[2,0],videoTimeline:{kind:'final_scoreboard',sourceSecond:2928},players:[]
}};
const data={timezone:'Europe/Madrid',matches:mergeReviewedVideo(matches,[twitch])};

test('Twitch scoreboard source is canonical and includes the verified video offset',()=>{
  const a=answerMatchChat(data,'¿Cuál fue el marcador del último partido?');
  assert.match(a.text,/2–0/);
  assert.equal(a.sources[0].url,'https://www.twitch.tv/videos/2971569764');
  assert.match(a.sources[0].label,/vídeo 48:48/);
});
test('archive-only counts cannot be described as video-only, including follow-up',()=>{
  const a=answerMatchChat(data,'¿Cuántos pases dio Manu solo a partir del vídeo, sin los datos de EA?');
  assert.equal(a.direct,true);
  assert.match(a.text,/No hay datos individuales de pases intentados.*vídeo revisado/);
  assert.doesNotMatch(a.text,/17|12/);
  assert.deepEqual(a.sources,[]);
  const follow=answerMatchChat(data,'¿Y pases completados?',{previous:a.focus});
  assert.equal(follow.direct,true);
  assert.match(follow.text,/No hay datos individuales de pases completados.*vídeo revisado/);
  const archive=answerMatchChat(data,'¿Cuántos pases dio Manu según el archivo de EA?');
  assert.equal(archive.direct,true);assert.match(archive.text,/manoliko91: 17/);
  assert.match(archive.sources[0].label,/Archivo EA/);assert.equal(archive.sources[0].url,undefined);
  const mixed=answerMatchChat(data,'¿Cuántos pases dio Manu?');
  assert.match(mixed.text,/manoliko91: 17/);
  const refined=answerMatchChat(data,'¿Y solo con el vídeo?',{previous:mixed.focus});
  assert.match(refined.text,/No hay datos individuales.*vídeo revisado/);
  assert.equal(refined.direct,true);
  assert.match(mixed.sources[0].label,/Archivo EA/);assert.equal(mixed.sources[0].url,undefined);
});
test('a measured video player metric stays distinct from the archive and keeps YouTube links',()=>{
  const scoped={...data,matches:mergeReviewedVideo(matches,[{...twitch,provider:'youtube',video_id:'RGmMhLcOIm0',evidence:{
    ...twitch.evidence,players:[{player:'manoliko91',basic:{pases:19}}]
  }}])};
  const a=answerMatchChat(scoped,'¿Cuántos pases dio Manu solo con el vídeo?');
  assert.equal(a.direct,true);assert.match(a.text,/manoliko91: 19/);
  assert.equal(a.sources[0].url,'https://www.youtube.com/watch?v=RGmMhLcOIm0');
  const b=answerMatchChat(scoped,'¿Y pases completados?',{previous:a.focus});
  assert.match(b.text,/No hay datos individuales/);
  const c=answerMatchChat(scoped,'¿Cuántos pases completó Manu?',{});
  assert.match(c.text,/manoliko91: 12\./);assert.doesNotMatch(c.text,/de 19/);
  assert.ok(c.sources.some(s=>s.label.includes('Archivo EA')&&!s.url));
  assert.equal(c.sources.some(s=>s.url),false);
});
test('arbitrary or lookalike video URLs are not clickable',()=>{
  for(const source of ['https://www.twitch.tv.evil.test/videos/2971569764','https://www.youtube.com/watch?v=RGmMhLcOIm0&redirect=evil','https://www.twitch.tv/videos/123/extra']){
    const a=answerMatchChat({...data,matches:[{id,at,name:'Legacy',final:{score:[2,0],source}}]},'¿Cuál fue el marcador del último partido?');
    assert.equal(a.sources[0].url,undefined);
  }
});
