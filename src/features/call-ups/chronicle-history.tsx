import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Body, Button, Card, Message } from '@/components/ui';
import { t, useLanguage } from '@/features/i18n/runtime';
import { useResource } from '@/hooks/use-resource';
import { unwrap } from '@/lib/backend-result';
import { requireSupabase } from '@/lib/supabase';

type Report = { callId: string; startsAt: string; timezone: string; body: string };
const sample: Report[] = [
  {callId:'demo-1', startsAt:'2026-12-08T21:00:00+01:00', timezone:'Europe/Madrid',
    body:'Mejor circulación por dentro\n\nEl mediocentro completó 26 de 30 pases en 60 minutos. En sus tres convocatorias anteriores llevaba 58 de 80 en el mismo rol. La mejora merece seguimiento contra otro rival.'},
  {callId:'demo-2', startsAt:'2026-12-04T21:00:00+01:00', timezone:'Europe/Madrid',
    body:'Un buen relevo en el medio\n\n9 de 10 pases completados en 12 minutos: una buena primera señal, no una tendencia. Habrá que ver si mantiene la precisión jugando un tramo más largo.'},
];

export function ChronicleHistory({clubId, demo=false}: {clubId?: string; demo?: boolean}) {
  const language = useLanguage();
  const [expanded,setExpanded] = useState<string | null>(null);
  const load=useCallback(async () => {
    if (demo) return sample;
    if (!clubId) return [];
    return unwrap(await requireSupabase().rpc('list_published_club_chronicles',{p_club_id:clubId})) as Report[];
  },[clubId,demo]);
  const {data,error,isLoading,reload}=useResource(`chronicle-history:${clubId ?? 'sample'}`,load);
  useFocusEffect(useCallback(()=>{reload();},[reload]));
  return <>
    <Body>{t('Las últimas 20 crónicas publicadas del club.')}</Body>
    {error ? <><Message error>{t('No se pudo cargar el histórico de crónicas.')}</Message><Button secondary label={t('Reintentar')} onPress={reload} /></> : null}
    {isLoading && !data ? <Body>{t('Cargando…')}</Body> : null}
    {!isLoading && !error && !data?.length ? <Body>{t('Todavía no hay crónicas publicadas.')}</Body> : null}
    {data?.map(report=>{
      const [headline,...paragraphs] = report.body.split('\n\n');
      const open = expanded===report.callId;
      return <Card key={report.callId} title={headline || t('Crónica con IA')} subtitle={new Intl.DateTimeFormat(language,{timeZone:report.timezone,dateStyle:'medium'}).format(new Date(report.startsAt))}>
        {open ? <Body>{paragraphs.join('\n\n')}</Body> : null}
        <Button label={t(open ? 'Cerrar crónica' : 'Leer crónica')} secondary onPress={()=>setExpanded(open ? null : report.callId)} />
      </Card>;
    })}
  </>;
}
