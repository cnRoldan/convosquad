import { useCallback,useEffect,useState } from 'react';
import { AppState,Linking } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { Body,Button,Card,Message } from '@/components/ui';
import { useResource } from '@/hooks/use-resource';
import { requireSupabase } from '@/lib/supabase';
import { t } from '@/features/i18n/runtime';

type Link = { twitch_login: string; player_name: string; mine: boolean };
function readLinks(value: unknown): Link[] {
  if(!Array.isArray(value)) throw new Error('Canales no disponibles');
  if(value.some(row=>!row || typeof row.twitch_login!=='string' || !/^[a-z0-9_]{1,25}$/.test(row.twitch_login)
    || typeof row.player_name!=='string' || typeof row.mine!=='boolean')) throw new Error('Canales no disponibles');
  return value;
}
function twitchAuthorizationUrl(value: unknown): string {
  if(typeof value!=='string') throw new Error('Vinculación no disponible');
  const url=new URL(value);
  if(url.origin!=='https://id.twitch.tv' || url.pathname!=='/oauth2/authorize' || url.username || url.password)
    throw new Error('Vinculación no disponible');
  return url.href;
}
async function request(clubId:string,action:'list'|'start'|'unlink') {
  const {data,error}=await requireSupabase().functions.invoke('twitch-link-callback',{body:{clubId,action}});
  if(error || !data) throw new Error('No se pudo completar la vinculación.');
  return data;
}

export function twitchPilotEnabled(clubId: string | undefined) {
  return Boolean(clubId && process.env.EXPO_PUBLIC_TWITCH_PILOT_CLUB_ID===clubId);
}

export function TwitchPilotCard({clubId,userId,canLink}:{clubId:string;userId:string;canLink:boolean}) {
  const load=useCallback(async()=>readLinks((await request(clubId,'list')).links),[clubId]);
  const links=useResource('twitch-links:'+clubId+':'+userId,load);
  const {reload}=links;
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState('');
  const [authorize,setAuthorize]=useState<string|null>(null);
  const [confirmDisconnect,setConfirmDisconnect]=useState(false);
  useFocusEffect(useCallback(()=>{reload();},[reload]));
  useEffect(()=>{
    const sub=AppState.addEventListener('change',state=>{if(state==='active') reload();});
    return ()=>sub.remove();
  },[reload]);
  const own=links.data?.some(row=>row.mine)===true;
  async function begin() {
    setBusy(true);setMessage('');setAuthorize(null);
    try {setAuthorize(twitchAuthorizationUrl((await request(clubId,'start')).url));}
    catch {setMessage(t('No se pudo iniciar Twitch. Comprueba que tienes una ficha vinculada y permisos de capitán.'));}
    finally {setBusy(false);}
  }
  async function launch() {
    if(!authorize) return;
    try {
      await Linking.openURL(authorize);
      setMessage(t('Autoriza tu propia cuenta en Twitch y vuelve a actualizar la lista.'));setAuthorize(null);
    } catch {setMessage(t('No se pudo abrir Twitch.'));}
  }
  async function unlink() {
    setBusy(true);setMessage('');setAuthorize(null);setConfirmDisconnect(false);
    try {await request(clubId,'unlink');reload();}
    catch {setMessage(t('No se pudo desvincular. Inténtalo otra vez.'));}
    finally {setBusy(false);}
  }
  return <Card title={t('¿Quieres ayudar a tu equipo a recopilar estadísticas en los partidos?')}>
    <Body>{t('Vinculación piloto de Twitch. Identifica el canal del jugador que retransmite; no descarga aún los vídeos ni genera crónicas automáticamente.')}</Body>
    {links.isLoading ? <Body>{t('Consultando canales…')}</Body> : null}
    {links.error ? <Message error>{t('El piloto de Twitch no está disponible en este momento.')}</Message> : null}
    {(links.data??[]).map(row=><Body key={row.twitch_login}>{row.player_name} · Twitch: {row.twitch_login}{row.mine?' ('+t('Tu cuenta')+')':''}</Body>)}
    {links.data?.length===0?<Body>{t('Todavía no hay cuentas vinculadas.')}</Body>:null}
    {canLink && links.data!==null && !own && !authorize ? <Button label={t('Vincular cuenta de Twitch')} disabled={busy} onPress={()=>{void begin();}}/>:null}
    {authorize?<Button label={t('Continuar en Twitch')} disabled={busy} onPress={()=>{void launch();}}/>:null}
    {own&&!confirmDisconnect?<Button secondary label={t('Desvincular mi cuenta')} disabled={busy} onPress={()=>setConfirmDisconnect(true)}/>:null}
    {own&&confirmDisconnect?<><Body>{t('¿Dejar de vincular este canal al club?')}</Body>
      <Button label={t('Confirmar desvinculación')} disabled={busy} onPress={()=>{void unlink();}}/>
      <Button secondary label={t('Cancelar')} disabled={busy} onPress={()=>setConfirmDisconnect(false)}/>
    </>:null}
    <Button secondary label={t('Actualizar canales')} disabled={busy} onPress={reload}/>
    {message?<Body>{message}</Body>:null}
  </Card>;
}
