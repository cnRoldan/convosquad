import AsyncStorage from '@react-native-async-storage/async-storage';
import { useCallback, useRef, useState, type ReactNode } from 'react';
import { Body, Button, Card, Field, Heading, Message, Options, Screen } from '@/components/ui';
import { t, useLanguage } from '@/features/i18n/runtime';
import { useResource } from '@/hooks/use-resource';
import { unwrap } from '@/lib/backend-result';
import { requireSupabase } from '@/lib/supabase';

type Preferences = { publication: 'manual' | 'automatic'; notes: string; version: number };
const defaults: Preferences = { publication: 'manual', notes: '', version: 0 };
const limit = 600;
const looksPrivate = /https?:\/\/|www\.|[^\s@]+@[^\s@]+\.[^\s@]+|[0-9]{7,}/i;
const demoStorageKey = 'convosquad:chronicle-preferences-example:v1';

function parse(value: unknown): Preferences {
  if (!value || typeof value !== 'object') return defaults;
  const {publication, notes, version} = value as Partial<Preferences>;
  return (publication === 'manual' || publication === 'automatic') && typeof notes === 'string'
    && Number.isSafeInteger(version) && version! >= 0 ? {publication, notes, version: version!} : defaults;
}

export function ChroniclePreferences({ clubId, clubName, demo = false, navigation }: { clubId?: string; clubName: string; demo?: boolean; navigation?: ReactNode }) {
  useLanguage();
  const load = useCallback(async () => {
    if (demo) {
      const fixture = await AsyncStorage.getItem(demoStorageKey);
      return fixture ? parse(JSON.parse(fixture)) : defaults;
    }
    if (!clubId) return defaults;
    return parse(unwrap(await requireSupabase().rpc('read_club_chronicle_preferences', {p_club_id:clubId})));
  }, [clubId, demo]);
  const resource = useResource(`chronicle-preferences:${demo ? 'demo' : clubId}`, load);
  const [stored, setStored] = useState<Preferences>();
  const [form, setForm] = useState<Preferences>();
  const [saving,setSaving] = useState(false);
  const [notice,setNotice] = useState<'saved'|'conflict'|'failed'>();
  const busy = useRef(false);
  const base = stored && stored.version > (resource.data?.version ?? -1) ? stored : resource.data;
  const visible = form ?? base;
  const invalid = Boolean(visible && looksPrivate.test(visible.notes));
  const changed = Boolean(visible && base && (visible.publication !== base.publication || visible.notes.trim() !== base.notes));
  const edit = (value: Partial<Preferences>) => {
    if (visible && !busy.current) { setForm({...visible, ...value}); setNotice(undefined); }
  };
  async function save() {
    if (!visible || !base || invalid || !changed || busy.current) return;
    busy.current = true;
    setSaving(true);
    setNotice(undefined);
    try {
      const next = {...visible, notes: visible.notes.trim(), version: visible.version + 1};
      if (demo) await AsyncStorage.setItem(demoStorageKey,JSON.stringify(next));
      else if (clubId) setStored(parse(unwrap(await requireSupabase().rpc('save_club_chronicle_preferences',{
        p_club_id:clubId, p_publication:visible.publication, p_notes:next.notes, p_version:visible.version,
      }))));
      if (demo) setStored(next);
      setForm(undefined);
      setNotice('saved');
    } catch (error) {
      if (typeof error === 'object' && error && 'code' in error && error.code === 'P0062') {
        setNotice('conflict');
        setStored(undefined);
        setForm(undefined);
        resource.reload();
      } else setNotice('failed');
    } finally { busy.current = false; setSaving(false); }
  }
  return <Screen>
    <Heading title={t('Configuración de la IA')} subtitle={clubName} />
    {navigation}
    {demo ? <Message>{t('Vista de prueba: los cambios se guardan en este navegador. No se genera ni se publica ninguna crónica real.')}</Message> : null}
    {resource.error ? <Message error>{t('No se pudo cargar la configuración de la IA.')}</Message> : null}
    {resource.error ? <Button secondary label={t('Reintentar')} onPress={resource.reload} /> : null}
    {resource.isLoading && !visible ? <Body>{t('Cargando…')}</Body> : null}
    {visible ? <>
      <Card title={t('Publicación de la crónica')}>
        <Options value={visible.publication} disabled={saving} onChange={publication=>edit({publication})}
          options={[{value:'manual',label:t('Manual')},{value:'automatic',label:t('Automática')}]} />
        <Body>{t(visible.publication === 'manual' ? 'Solo los capitanes la ven hasta que uno decida publicarla.'
          : 'La próxima crónica aparecerá en Inicio para todo el club, sin revisión previa, si los partidos están confirmados.')}</Body>
      </Card>
      <Card title={t('Enfoque de la crónica')}>
        <Field label={t('Instrucciones para la IA')} value={visible.notes} multiline maxLength={limit} editable={!saving}
          onChangeText={notes=>edit({notes})} placeholder={t('Ejemplo: sé directo con las pérdidas de los defensas y valora a los delanteros según sus minutos.')}
          style={{ minHeight: 116, textAlignVertical: 'top' }} />
        <Body>{t('Orienta el tono y qué destacar, sin cambiar los datos. No incluyas nombres, enlaces ni datos personales.')}</Body>
        <Body>{visible.notes.length}/{limit}</Body>
        {invalid ? <Message error>{t('Quita los enlaces o datos de contacto antes de guardar.')}</Message> : null}
      </Card>
      <Body>{t('Se aplica a las próximas crónicas. El texto generado no se puede editar.')}</Body>
      <Button label={t('Guardar configuración')} disabled={saving || invalid || !changed || resource.isLoading} onPress={() => { void save(); }} />
    </> : null}
    {notice === 'saved' ? <Message>{t('Configuración guardada.')}</Message> : null}
    {notice === 'conflict' ? <Message>{t('Otro capitán cambió la configuración. Revisa los ajustes actualizados.')}</Message> : null}
    {notice === 'failed' ? <Message error>{t('No se pudo guardar la configuración de la IA.')}</Message> : null}
  </Screen>;
}
