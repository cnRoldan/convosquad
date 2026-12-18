import { useRef, useState } from 'react';
import { Body, Button, Card, Message } from '@/components/ui';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { t } from '@/features/i18n/runtime';
import { unwrap } from '@/lib/backend-result';
import { requireSupabase } from '@/lib/supabase';
import type { AiChronicleDraft } from './ea-chronicle';

export function AiChroniclePublication({ report, clubId, callId, published, refresh, onPublished }: {
  report: AiChronicleDraft; clubId: string; callId: string; published: boolean; refresh: () => void; onPublished?: () => void;
}) {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<string>();
  const pending = useRef(false);
  const done = published || result === 'published' || result === 'already_published';
  async function publish() {
    if (pending.current || done || !report.evidenceKey || result === 'source_changed') return;
    pending.current = true;
    setBusy(true);
    try {
      const status = unwrap(await requireSupabase().rpc('publish_club_chronicle', {
        p_club_id: clubId, p_call_id: callId, p_evidence_key: report.evidenceKey,
      }));
      setResult(status);
      if (status === 'published' || status === 'already_published') onPublished?.();
      setConfirming(false);
    } catch { setResult('error'); setConfirming(false); }
    finally { pending.current = false; setBusy(false); }
  }
  return <Card title={t('Crónica con IA')}>
    <Body>{t(done ? 'Publicada en el club' : 'Solo visible para capitanes')}</Body>
    <Body>{report.headline}</Body>
    {report.observations.map((observation, index) => <Body key={index}>{observation.text}</Body>)}
    {result === 'already_published' ? <Message>{t('Otro capitán ya publicó esta crónica.')}</Message> : null}
    {result === 'error' ? <Message error>{t('No se pudo confirmar la publicación. Vuelve a abrir esta convocatoria para comprobarlo.')}</Message> : null}
    {result === 'source_changed' ? <>
      <Message error>{t('Los datos cambiaron. Vuelve a cargar la crónica antes de publicar.')}</Message>
      <Button secondary label={t('Actualizar')} onPress={() => { setResult(undefined); refresh(); }} />
    </> : null}
    {!done && result !== 'source_changed' && report.evidenceKey ? <Button label={t('Publicar en el club')} disabled={busy} onPress={() => setConfirming(true)} /> : null}
    <ConfirmDialog visible={confirming} title={t('¿Publicar esta crónica?')} dialogName={t('¿Publicar esta crónica?')}
      description={t('Se publicará el texto sin cambios. En Analista solo se muestran las crónicas de las 20 convocatorias más recientes que tienen una crónica publicada.')}
      confirmLabel={t('Publicar en el club')} busy={busy} onCancel={() => setConfirming(false)}
      onConfirm={() => { void publish(); }} />
  </Card>;
}
