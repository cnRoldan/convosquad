import { useCallback, useEffect, useRef, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import { useIsFocused } from 'expo-router/react-navigation';
import { ActivityIndicator, AppState, Linking, Platform, Pressable, ScrollView, Share, StyleSheet, Text, TextInput, View } from 'react-native';
import Svg, {Path} from 'react-native-svg';
import { Body } from '@/components/ui';
import { useClubSwipeExclusion } from '@/components/club-swipe-exclusion';
import { t } from '@/features/i18n/runtime';
import { colors } from '@/theme';
import { answerMatchChat, ANALYST_SCOPE_REFUSAL, type Answer, type ChatDataset, type Focus } from './match-chat';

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
  const [question,setQuestion]=useState('');
  const [pendingQuestion,setPendingQuestion]=useState('');
  const cancelSwipe=useClubSwipeExclusion();
  const [turns,setTurns]=useState<{question:string;answer:Answer}[]>([]);
  const [focus,setFocus]=useState<Focus>();
  const [modelScope,setModelScope]=useState<ModelRequest['scope']>();
  const [busy,setBusy]=useState(false);
  const inFlight=useRef(false);
  const pendingRequest=useRef<AbortController|null>(null);
  const [copied,setCopied]=useState<number|null>(null);
  const [copyError,setCopyError]=useState<number|null>(null);
  const [expandedSources,setExpandedSources]=useState<number|null>(null);
  const history=useRef<ScrollView>(null);
  const followTail=useRef(true);
  const scrollToTail=()=>{if(followTail.current)history.current?.scrollToEnd({animated:false});};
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
    followTail.current=true;
    inFlight.current=true;setBusy(true);setPendingQuestion(q);setQuestion('');setCopied(null);setCopyError(null);setExpandedSources(null);
    const controller=new AbortController();pendingRequest.current=controller;
    const instruction='';
    const options={...(focus?{previous:focus}:{}),instruction};
    let answer=answerMatchChat(data,q,options);
    const scoped=answerMatchChat(data,q,{...options,scopeOnly:true});
    const follow=/^(?:¿?y\b|entonces\b|tambi[eé]n\b|lo mismo\b)/i.test(q);
    const historical=(/hist[oó]ric[oa]|desde que|toda la temporada/i.test(q)||(follow&&modelScope?.historical===true));
    const story=/^(?:(?:qu[eé] (?:dice|cuenta) |(?:dame|muestra|lee) )?(?:la |el )?(?:[uú]ltima |[uú]ltimo )?(?:cr[oó]nica|art[ií]culo)(?: publicad[ao])?)\??$/i.test(q.replace(/^¿/,'').trim());
    if(model&&!('direct' in answer&&answer.direct===true)&&!answer.outOfScope&&!scoped.outOfScope&&(!scoped.text||historical||story)){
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
          if(!answer.sources.length)answer={...answer,text:t(note)};
          }
        }
      } catch {
        if(!answer.sources.length)answer={...answer,text:t('La respuesta conversacional no está disponible en este momento.')};
      }
    }
    if(controller.signal.aborted)return;
    pendingRequest.current=null;inFlight.current=false;setBusy(false);setPendingQuestion('');
    setTurns(older=>[...older.slice(-7),{question:q,answer}]);
    if(!answer.outOfScope)setFocus(answer.focus);
    setQuestion('');
  };
  const copyLabel=t(Platform.OS==='web'?'Copiar respuesta':'Copiar o compartir respuesta');
  const bubble=(value:string)=><View style={styles.userBubble}><Text selectable style={styles.userText}>{value}</Text></View>;
  return <View style={styles.chat}>
    <ScrollView ref={history} testID="analyst-history" style={styles.history} contentContainerStyle={styles.messages}
      keyboardShouldPersistTaps="handled" keyboardDismissMode={Platform.OS==='ios'?'interactive':'on-drag'}
      automaticallyAdjustKeyboardInsets={false} onScrollBeginDrag={()=>{followTail.current=false;}} onLayout={scrollToTail} onContentSizeChange={scrollToTail}>
    <Body>{t('Pregunta a la IA cuestiones sobre el club o el rendimiento individual de los jugadores')}</Body>
    {turns.map((turn,i)=><View key={i} style={styles.turn}>
      {bubble(turn.question)}
      <View accessibilityLiveRegion="polite"><Text selectable style={styles.answerText}>{turn.answer.outOfScope?t(ANALYST_SCOPE_REFUSAL):turn.answer.text}</Text></View>
      <View style={styles.actions}>
        <Pressable accessibilityRole="button" accessibilityLabel={copyLabel} onPress={()=>{void copyAnswer(turn.answer.outOfScope?t(ANALYST_SCOPE_REFUSAL):turn.answer.text,i);}} style={styles.action}><Text style={styles.actionText}>{copyLabel}</Text></Pressable>
        {turn.answer.sources.length?<Pressable accessibilityRole="button" accessibilityLabel={t('Fuentes')} accessibilityState={{expanded:expandedSources===i}} onPress={()=>{followTail.current=false;setExpandedSources(value=>value===i?null:i);}} style={styles.action}><Text style={styles.actionText}>{t('Fuentes')}</Text></Pressable>:null}
      </View>
      {copied===i?<Body>{t('Respuesta copiada.')}</Body>:null}
      {copyError===i?<Body>{t('No se pudo copiar. Puedes seleccionar el texto de la respuesta.')}</Body>:null}
      {expandedSources===i?turn.answer.sources.map((s,j)=>s.url?<Pressable key={j} accessibilityRole="link" onPress={()=>{if(s.url)void Linking.openURL(s.url).catch(()=>{});}}><Text style={styles.actionText}>{s.label}</Text></Pressable>:<Body key={j}>{s.label}</Body>):null}
    </View>)}
    {pendingQuestion?<View style={styles.turn}>{bubble(pendingQuestion)}<ActivityIndicator color={colors.primary} accessibilityLabel={t('Enviando…')} style={{alignSelf:'flex-start'}}/></View>:null}
    </ScrollView>
    <View testID="analyst-composer" onTouchStart={cancelSwipe??undefined} style={styles.composer}>
      <TextInput accessibilityLabel={t('Tu pregunta')} placeholder={t('Tu pregunta')} placeholderTextColor={colors.muted} selectionColor={colors.primary} value={question} onChangeText={setQuestion} maxLength={400} multiline editable={!busy} style={styles.input}/>
      <Pressable accessibilityRole="button" accessibilityLabel={t(busy?'Enviando…':'Enviar')} accessibilityState={{disabled:busy||!question.trim()}} disabled={busy||!question.trim()} onPress={()=>{void ask(question);}}
        style={({pressed})=>[styles.send,(pressed||busy||!question.trim())&&styles.disabled]}>
        {busy?<ActivityIndicator color={colors.background} size="small"/>:<Svg width={23} height={23} viewBox="0 0 24 24" accessible={false}><Path d="M12 19V5m-6 6 6-6 6 6" stroke={colors.background} strokeWidth={2.6} strokeLinecap="round" strokeLinejoin="round" fill="none"/></Svg>}
      </Pressable>
    </View>
  </View>;
}
const styles=StyleSheet.create({
  chat:{flex:1,minHeight:0,gap:8},history:{flex:1,minHeight:0},messages:{gap:16,paddingBottom:4},turn:{gap:10},userBubble:{alignSelf:'flex-end',maxWidth:'90%',backgroundColor:colors.surface,borderRadius:18,paddingHorizontal:14,paddingVertical:10},
  userText:{color:colors.text,fontSize:16,lineHeight:22},answerText:{color:colors.text,fontSize:16,lineHeight:24},
  actions:{flexDirection:'row',flexWrap:'wrap',gap:12},action:{minHeight:36,justifyContent:'center'},actionText:{fontSize:13,color:colors.muted,fontWeight:'600'},
  composer:{flexShrink:0,borderWidth:1,borderColor:colors.border,backgroundColor:colors.surface,borderRadius:23,padding:7,flexDirection:'row',alignItems:'flex-end',gap:8},
  input:{flex:1,color:colors.text,fontSize:16,lineHeight:22,minHeight:44,maxHeight:132,paddingHorizontal:10,paddingVertical:10},
  send:{width:44,height:44,borderRadius:22,alignItems:'center',justifyContent:'center',backgroundColor:colors.primary},disabled:{opacity:0.4},
});
