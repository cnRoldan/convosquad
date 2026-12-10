import { useCallback, useState } from 'react';
import { router, useFocusEffect } from 'expo-router';
import { Linking } from 'react-native';
import { Body, Button, Card, Message } from '@/components/ui';
import { t, useLanguage } from '@/features/i18n/runtime';
import { useResource } from '@/hooks/use-resource';
import { requireSupabase } from '@/lib/supabase';

type ChroniclePreview = { callId: string; startsAt: string; timezone: string; headline: string; excerpt: string };

export function LatestChronicleCard({ clubId }: { clubId: string }) {
  const language = useLanguage();
  const load = useCallback(async () => {
    const { data, error } = await requireSupabase().rpc('read_latest_club_chronicle', { p_club_id: clubId });
    if (error) throw error;
    return data as ChroniclePreview | null;
  }, [clubId]);
  const { data: report, error, reload } = useResource(`latest-chronicle:${clubId}`, load);
  useFocusEffect(useCallback(() => {
    reload();
    const timer = setInterval(reload, 5 * 60_000);
    return () => clearInterval(timer);
  }, [reload]));
  if (!report || error) return null;
  const date = new Intl.DateTimeFormat(language, { timeZone: report.timezone, dateStyle: 'medium' }).format(new Date(report.startsAt));
  return <Card title={t('Crónica para capitanes')} subtitle={date}>
    <Body>{report.headline}</Body>
    <Body>{report.excerpt}</Body>
    <Button label={t('Leer crónica')} secondary onPress={() => router.push({
      pathname: '/historical-call-up', params: { id: report.callId, chronicle: '1' },
    })} />
  </Card>;
}

type PublishedChronicle = { callId: string; startsAt: string; timezone: string; body: string };

export function LatestPublishedChronicleCard({ clubId, captain }: { clubId: string; captain: boolean }) {
  const language = useLanguage();
  const [shareError, setShareError] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);
  const load = useCallback(async () => {
    const { data, error } = await requireSupabase().rpc('read_latest_published_club_chronicle', { p_club_id: clubId });
    if (error) throw error;
    return data as PublishedChronicle | null;
  }, [clubId]);
  const { data: report, error, reload } = useResource(`published-chronicle:${clubId}`, load);
  useFocusEffect(useCallback(() => {
    reload();
    const timer = setInterval(reload, 5 * 60_000);
    return () => clearInterval(timer);
  }, [reload]));
  if (!report || error) return null;
  const date = new Intl.DateTimeFormat(language, { timeZone: report.timezone, dateStyle: 'medium' }).format(new Date(report.startsAt));
  const open = expanded === report.callId;
  return <Card title={t('Última crónica')} subtitle={date}>
    <Body>{open ? report.body : report.body.split('\n\n')[0]}</Body>
    {open && captain ? <Button label={t('Abrir en WhatsApp')} secondary onPress={() => {
      setShareError(null);
      void Linking.openURL(`https://wa.me/?text=${encodeURIComponent(report.body)}`).catch(() => setShareError(report.callId));
    }} /> : null}
    {open && captain && shareError === report.callId ? <Message error>{t('No se pudo abrir WhatsApp.')}</Message> : null}
    <Button label={t(open ? 'Cerrar crónica' : 'Leer crónica')} secondary onPress={() => setExpanded(open ? null : report.callId)} />
  </Card>;
}
