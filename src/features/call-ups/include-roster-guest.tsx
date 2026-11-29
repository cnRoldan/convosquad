import { useCallback, useState } from 'react';
import { View } from 'react-native';
import { Body, Button, Message, Options } from '@/components/ui';
import { t, useLanguage } from '@/features/i18n/runtime';
import { useResource } from '@/hooks/use-resource';
import { includeRosterTrial, listTrials } from '@/features/trials/service';
import { includeRosterAid, listRosterAids } from './service';

export function IncludeRosterGuest({ clubId, callUpId, kind, includedIds, onSaved }: {
  clubId: string; callUpId: string; kind: 'trial' | 'aid'; includedIds: readonly (string | null)[]; onSaved: () => void;
}) {
  useLanguage();
  const [shown, setShown] = useState(false);
  const [selected, setSelected] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const isTrial = kind === 'trial';
  const load = useCallback(async () => isTrial
    ? (await listTrials(clubId)).map(trial => ({ id: trial.id, name: trial.ea_id })) : listRosterAids(clubId), [clubId, isTrial]);
  const roster = useResource(`include-guest:${clubId}:${callUpId}:${kind}`, load, shown);
  const included = new Set(includedIds);
  const options = roster.data?.filter(trial => !included.has(trial.id)).map(trial => ({ value: trial.id, label: trial.name })) ?? [];
  const valid = options.some(option => option.value === selected);

  async function include() {
    if (busy || !valid || roster.isLoading) return;
    setBusy(true); setError(false);
    try { await (isTrial ? includeRosterTrial : includeRosterAid)(callUpId, selected); setSelected(''); setShown(false); onSaved(); }
    catch { setError(true); }
    finally { setBusy(false); }
  }

  return <View style={{ gap: 8 }}>
    {!shown ? <Button secondary label={t(isTrial ? 'Añadir prueba desde Plantilla' : 'Añadir ayuda desde Plantilla')} onPress={() => { setError(false); setShown(true); }} /> : <>
      {roster.isLoading ? <Body>{t('Cargando…')}</Body> : null}
      {roster.error ? <><Message error>{t(isTrial ? 'No se pudieron cargar las pruebas de Plantilla.' : 'No se pudieron cargar las ayudas de Plantilla.')}</Message><Button secondary label={t('Reintentar')} onPress={roster.reload} /></> : null}
      {!roster.isLoading && !roster.error && !options.length ? <Body>{t(isTrial ? 'No hay más pruebas activas en Plantilla.' : 'No hay más ayudas en Plantilla.')}</Body> : null}
      {options.length ? <>
        <Body>{t(isTrial ? 'Selecciona una prueba para esta convocatoria.' : 'Selecciona una ayuda para esta convocatoria.')}</Body>
        <Options options={options} value={selected} onChange={setSelected} disabled={busy || roster.isLoading} />
        <Button label={t('Incluir en esta convocatoria')} disabled={busy || !valid || roster.isLoading} onPress={() => { void include(); }} />
      </> : null}
      {error ? <Message error>{t(isTrial ? 'No se pudo incluir la prueba en esta convocatoria.' : 'No se pudo incluir la ayuda en esta convocatoria.')}</Message> : null}
      <Button secondary label={t('Cancelar')} disabled={busy} onPress={() => { setShown(false); setSelected(''); }} />
    </>}
  </View>;
}
