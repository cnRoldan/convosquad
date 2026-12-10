import { useCallback, useState } from 'react';
import { router, useFocusEffect } from 'expo-router';
import { Linking } from 'react-native';
import { Body, Button, Card, Message } from '@/components/ui';
import { t, useLanguage } from '@/features/i18n/runtime';
import { useResource } from '@/hooks/use-resource';
import { requireSupabase } from '@/lib/supabase';

import { selectHomeChronicle, type PrivateChronicle, type PublishedChronicle } from './home-chronicle';

export function LatestChronicleCard({ clubId, captain }: { clubId: string; captain: boolean }) {
  const language = useLanguage();
  const [shareError, setShareError] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);
  const load = useCallback(async () => {
    const supabase = requireSupabase();
    const [published, pending] = await Promise.all([
      supabase.rpc('read_latest_published_club_chronicle', { p_club_id: clubId }),
      captain ? supabase.rpc('read_latest_club_chronicle', { p_club_id: clubId }) : null,
    ]);
    if (published.error) throw published.error;
    return selectHomeChronicle(published.data as PublishedChronicle | null,
      pending && !pending.error ? pending.data as PrivateChronicle | null : null);
  }, [clubId, captain]);
  const { data: selected, error, reload } = useResource(`home-chronicle:${clubId}:${captain}`, load);
  useFocusEffect(useCallback(() => {
    reload();
    const timer = setInterval(reload, 5 * 60_000);
    return () => clearInterval(timer);
  }, [reload]));
  if (!selected || error) return null;
  const { report } = selected;
  const date = new Intl.DateTimeFormat(language, { timeZone: report.timezone, dateStyle: 'medium' }).format(new Date(report.startsAt));
  if (selected.kind === 'private') return <Card title={t('Crónica para capitanes')} subtitle={date}>
    <Body numberOfLines={1}>{selected.report.headline}</Body>
    <Body numberOfLines={2}>{selected.report.excerpt}</Body>
    <Button label={t('Leer crónica')} secondary onPress={() => router.push({
      pathname: '/historical-call-up', params: { id: report.callId, chronicle: '1' },
    })} />
  </Card>;
  const { body } = selected.report;
  const open = expanded === report.callId;
  return <Card title={t('Última crónica')} subtitle={date}>
    <Body numberOfLines={open ? undefined : 2}>{open ? body : body.split('\n\n')[0]}</Body>
    {open && captain ? <Button label={t('Abrir en WhatsApp')} secondary onPress={() => {
      setShareError(null);
      void Linking.openURL(`https://wa.me/?text=${encodeURIComponent(body)}`).catch(() => setShareError(report.callId));
    }} /> : null}
    {open && captain && shareError === report.callId ? <Message error>{t('No se pudo abrir WhatsApp.')}</Message> : null}
    <Button label={t(open ? 'Cerrar crónica' : 'Leer crónica')} secondary onPress={() => setExpanded(open ? null : report.callId)} />
  </Card>;
}
