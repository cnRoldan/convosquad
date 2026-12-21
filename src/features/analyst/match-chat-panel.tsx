import { useState } from 'react';
import { Linking, Text, View } from 'react-native';
import { Body, Button, Card, Field, Options } from '@/components/ui';
import { t } from '@/features/i18n/runtime';
import { colors } from '@/theme';
import { answerMatchChat, type Answer, type ChatDataset, type Focus } from './match-chat';

const examples = ['¿Cómo quedó el último partido?','¿Quién hizo más intercepciones en la vuelta?','¿Qué dice la crónica?'];

export function MatchChatPanel({data}:{data:ChatDataset}) {
  const [selected,setSelected]=useState('auto');
  const [question,setQuestion]=useState('');
  const [instruction,setInstruction]=useState('');
  const [preferences,setPreferences]=useState(false);
  const [turns,setTurns]=useState<{question:string;answer:Answer}[]>([]);
  const [focus,setFocus]=useState<Focus>();
  const ask=(value:string)=>{
    const q=value.trim();
    if (!q || q.length>400) return;
    const answer=answerMatchChat(data,q,{...(selected==='auto'?{}:{selectedId:selected}),...(focus?{previous:focus}:{}),instruction});
    setTurns(older=>[...older.slice(-7),{question:q,answer}]);
    setFocus(answer.focus);
    setQuestion('');
  };
  return <>
    <Card title={t('Pregunta sobre tu equipo')}>
      <Body>{t(data.demo?'Piloto con partidos ficticios, sin vincular cuentas.':'Piloto de solo lectura con el archivo de EA, las estadísticas de vídeo revisadas y las crónicas publicadas de tu club.')}</Body>
      <Body>{t('Por ahora responde con datos comprobados y escucha preguntas de seguimiento. El modelo de conversación aún no está activado.')}</Body>
      {data.matches.length>0?<Options value={selected} onChange={(v:string)=>{setSelected(v);setFocus(undefined);}} options={[
        {value:'auto',label:t('Según la pregunta')},...data.matches.slice(-4).map(m=>({value:m.id,label:m.name})),
      ]}/>:null}
      <View style={{gap:8}}>
        {turns.length===0?examples.map(q=><Button key={q} label={t(q)} secondary onPress={()=>ask(q)}/>):null}
        <Button label={t(preferences?'Ocultar instrucciones del chat':'Instrucciones del chat')} secondary onPress={()=>setPreferences(v=>!v)}/>
        {preferences?<><Field label={t('Cómo quieres que responda')} placeholder={t('Por ejemplo: sé breve')} value={instruction} onChangeText={setInstruction} maxLength={200} />
          <Body>{t('Las instrucciones se guardan solo en esta conversación. En el piloto puedes pedir respuestas breves; no cambian los datos.')}</Body></>:null}
      </View>
    </Card>
    {turns.map((turn,i)=><Card key={i} title={turn.question}>
      <View accessibilityLiveRegion="polite"><Body>{turn.answer.text}</Body></View>
      {turn.answer.sources.length?<Text style={{color:colors.muted,fontWeight:'700'}}>{t('Fuentes')}</Text>:null}
      {turn.answer.sources.map((s,j)=>s.url?<Button key={j} secondary label={s.label} onPress={()=>{if(s.url)void Linking.openURL(s.url).catch(()=>{});}}/>:<Body key={j}>{s.label}</Body>)}
    </Card>)}
    <Card>
      <Field label={t('Tu pregunta')} value={question} onChangeText={setQuestion} maxLength={400} multiline />
      <Button label={t('Preguntar')} disabled={!question.trim()} onPress={()=>ask(question)}/>
      {turns.length?<Button label={t('Limpiar conversación')} secondary onPress={()=>{setTurns([]);setFocus(undefined);setQuestion('');setInstruction('');}}/>:null}
    </Card>
  </>;
}
