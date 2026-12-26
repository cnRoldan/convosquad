import { useCallback, useEffect, useRef, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import { useIsFocused } from 'expo-router/react-navigation';
import { AppState, Linking, Platform, Share, Text, View } from 'react-native';
import { Body, Button, Card, Field, Options } from '@/components/ui';
import { t } from '@/features/i18n/runtime';
import { colors } from '@/theme';
import { answerMatchChat, ANALYST_SCOPE_REFUSAL, type Answer, type ChatDataset, type Focus } from './match-chat';

const examples = ['¿Cómo quedó el último partido?','¿Quién hizo más intercepciones en la vuelta?','¿Qué dice la crónica?'];

type ModelRequest={question:string;instruction:string;thread:string[];scope:{matchIds:string[];phase:'half'|'final';names:string[];historical:boolean;story:boolean}};
type ChatProps={data:ChatDataset;model?:(request:ModelRequest,signal?:AbortSignal)=>Promise<{state:string;answer?:Omit<Answer,'focus'>}>};

export function MatchChatPanel(props:ChatProps) {
  const focused=useIsFocused();
  const [epoch,setEpoch]=useState(0);
  const [visible,setVisible]=useState(true);
  useFocusEffect(useCallback(()=>{setEpoch(value=>value+1);},[]));
  useEffect(()=>{
    // Navigation tabs can remain mounted. Backgrounding or returning from a
    // hidden web page must also invalidate the entire in-memory session.
    const hide=()=>{setEpoch(value=>value+1);setVisible(false);};
    const show=()=>setVisible(true);
    const sub=AppState.addEventListener('change',state=>{
      if(state==='background')hide();
      else if(state==='active')show();
    });
    const onVisibility=()=>document.visibilityState==='hidden'?hide():show();
    if(Platform.OS==='web'){
      document.addEventListener('visibilitychange',onVisibility);
      window.addEventListener('pagehide',hide);
      window.addEventListener('pageshow',show);
      onVisibility();
    } else if(AppState.currentState==='background') hide();
    return ()=>{
      sub.remove();
      if(Platform.OS==='web'){
        document.removeEventListener('visibilitychange',onVisibility);
        window.removeEventListener('pagehide',hide);
        window.removeEventListener('pageshow',show);
      }
    };
  },[]);
  return focused&&visible?<MatchChatSession key={epoch} {...props}/>:null;
}

function MatchChatSession({data,model}:ChatProps) {
  const [selected,setSelected]=useState('auto');
  const [question,setQuestion]=useState('');
  const [instruction,setInstruction]=useState('');
  const [preferences,setPreferences]=useState(false);
  const [turns,setTurns]=useState<{question:string;answer:Answer}[]>([]);
  const [focus,setFocus]=useState<Focus>();
  const [modelScope,setModelScope]=useState<ModelRequest['scope']>();
  const [busy,setBusy]=useState(false);
  const inFlight=useRef(false);
  const pendingRequest=useRef<AbortController|null>(null);
  const [copied,setCopied]=useState<number|null>(null);
  const [copyError,setCopyError]=useState<number|null>(null);
  useEffect(()=>()=>{pendingRequest.current?.abort();},[]);
  async function copyAnswer(text:string,index:number){
    setCopyError(null);
    try {
      if(Platform.OS==='web'){await navigator.clipboard.writeText(text);setCopied(index);}
      else await Share.share({message:text});
    } catch {setCopyError(index);}
  }
  const ask=async(value:string)=>{
    const q=value.trim();
    if (!q || q.length>400 || inFlight.current) return;
    inFlight.current=true;setBusy(true);setCopied(null);setCopyError(null);
    const controller=new AbortController();pendingRequest.current=controller;
    const options={...(selected==='auto'?{}:{selectedId:selected}),...(focus?{previous:focus}:{}),instruction};
    let answer=answerMatchChat(data,q,options);
    const scoped=answerMatchChat(data,q,{...options,scopeOnly:true});
    const follow=/^(?:¿?y\b|entonces\b|tambi[eé]n\b|lo mismo\b)/i.test(q);
    const historical=selected==='auto'&&(/hist[oó]ric[oa]|desde que|toda la temporada/i.test(q)||(follow&&modelScope?.historical===true));
    const story=selected==='auto'&&/^(?:(?:qu[eé] (?:dice|cuenta) |(?:dame|muestra|lee) )?(?:la |el )?(?:[uú]ltima |[uú]ltimo )?(?:cr[oó]nica|art[ií]culo)(?: publicad[ao])?)\??$/i.test(q.replace(/^¿/,'').trim());
    if(model&&!answer.outOfScope&&!scoped.outOfScope&&(!scoped.text||historical||story)){
      try {
        const scope:ModelRequest['scope']={
          matchIds:historical||story?[]:[...(scoped.focus.matchIds??[])],phase:scoped.focus.phase??'final',
          names:[...(scoped.focus.names??[])],historical,story,
        };
        const response=await model({question:q,instruction,thread:turns.filter(turn=>!turn.answer.outOfScope).slice(-4).map(t=>t.question),scope},controller.signal);
        if(response.state==='out_of_scope')answer={text:ANALYST_SCOPE_REFUSAL,sources:[],focus:focus??{},outOfScope:true};
        else {
          if(!controller.signal.aborted)setModelScope(scope);
          if(response.state==='answer'&&response.answer)answer={...response.answer,focus:scoped.focus};
          else {
          const note=response.state==='quota'?'La cuota de IA de hoy se ha agotado.':response.state==='narrow'?'Acota la pregunta a un jugador o partido para que la IA pueda consultar las fichas completas.':
            response.state==='partial'?'Faltan fichas revisadas de algunos partidos del conjunto.':response.state==='no_evidence'?'La IA no dispone de evidencia suficiente para esa pregunta.':
            'La respuesta conversacional no está disponible en este momento.';
          answer={...answer,text:t(note)+'\n\n'+answer.text};
          }
        }
      } catch {
        answer={...answer,text:t('La respuesta conversacional no está disponible en este momento.')+'\n\n'+answer.text};
      }
    }
    if(controller.signal.aborted)return;
    pendingRequest.current=null;inFlight.current=false;setBusy(false);
    setTurns(older=>[...older.slice(-7),{question:q,answer}]);
    if(!answer.outOfScope)setFocus(answer.focus);
    setQuestion('');
  };
  return <>
    <Card title={t('Pregunta sobre tu equipo')}>
      <Body>{t('Conversación temporal. Las preguntas y respuestas se borran al salir del chat o cerrar la app.')}</Body>
      <Body>{t(data.demo?'Piloto con partidos ficticios, sin vincular cuentas.':'Piloto de solo lectura con el archivo de EA, las estadísticas de vídeo revisadas y las crónicas publicadas de tu club.')}</Body>
      <Body>{t(model?'Pregunta libremente sobre los datos del club. Si la IA no está disponible, se mostrará una respuesta estadística comprobada.':'Por ahora responde con datos comprobados y escucha preguntas de seguimiento. El modelo de conversación aún no está activado.')}</Body>
      {data.matches.length>0?<Options value={selected} onChange={(v:string)=>{setSelected(v);setFocus(undefined);setModelScope(undefined);}} options={[
        {value:'auto',label:t('Según la pregunta')},...data.matches.slice(-4).map(m=>({value:m.id,label:m.name})),
      ]}/>:null}
      <View style={{gap:8}}>
        {turns.length===0?examples.map(q=><Button key={q} label={t(q)} secondary disabled={busy} onPress={()=>{void ask(q);}}/>):null}
        <Button label={t(preferences?'Ocultar instrucciones del chat':'Instrucciones del chat')} secondary onPress={()=>setPreferences(v=>!v)}/>
        {preferences?<><Field label={t('Cómo quieres que responda')} placeholder={t('Por ejemplo: sé breve')} value={instruction} onChangeText={setInstruction} maxLength={200} />
          <Body>{t('Las instrucciones se guardan solo en esta conversación. En el piloto puedes pedir respuestas breves; no cambian los datos. No incluyas información personal.')}</Body></>:null}
      </View>
    </Card>
    {turns.map((turn,i)=><Card key={i} title={turn.question}>
      <View accessibilityLiveRegion="polite"><Text selectable style={{color:colors.muted,fontSize:16,lineHeight:24}}>{turn.answer.outOfScope?t(ANALYST_SCOPE_REFUSAL):turn.answer.text}</Text></View>
      <Button secondary label={t(Platform.OS==='web'?'Copiar respuesta':'Copiar o compartir respuesta')} onPress={()=>{void copyAnswer(turn.answer.outOfScope?t(ANALYST_SCOPE_REFUSAL):turn.answer.text,i);}}/>
      {copied===i?<Body>{t('Respuesta copiada.')}</Body>:null}
      {copyError===i?<Body>{t('No se pudo copiar. Puedes seleccionar el texto de la respuesta.')}</Body>:null}
      {turn.answer.sources.length?<Text style={{color:colors.muted,fontWeight:'700'}}>{t('Fuentes')}</Text>:null}
      {turn.answer.sources.map((s,j)=>s.url?<Button key={j} secondary label={s.label} onPress={()=>{if(s.url)void Linking.openURL(s.url).catch(()=>{});}}/>:<Body key={j}>{s.label}</Body>)}
    </Card>)}
    <Card>
      <Field label={t('Tu pregunta')} value={question} onChangeText={setQuestion} maxLength={400} multiline />
      <Button label={t(busy?'Consultando datos…':'Preguntar')} disabled={busy||!question.trim()} onPress={()=>{void ask(question);}}/>
      {turns.length?<Button label={t('Limpiar conversación')} secondary disabled={busy} onPress={()=>{setTurns([]);setFocus(undefined);setModelScope(undefined);setQuestion('');setInstruction('');setCopied(null);setCopyError(null);}}/>:null}
    </Card>
  </>;
}
