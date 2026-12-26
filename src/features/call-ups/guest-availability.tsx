import { useRef, useState } from 'react';
import { StyleSheet, Switch, Text, View } from 'react-native';
import { Message } from '@/components/ui';
import { t, useLanguage } from '@/features/i18n/runtime';
import { colors } from '@/theme';
import { setGuestAvailability } from './service';

export type GuestVoteMode = 'editable' | 'read-only';

export function GuestAvailability({ callUpId, localDate, kind, entryId, name, available, mode, disabled, onSaved }: {
  callUpId: string; localDate: string; kind: 'trial' | 'aid'; entryId: string; name: string; available: boolean;
  mode: GuestVoteMode; disabled: boolean; onSaved: () => void;
}) {
  useLanguage();
  const lock = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  async function change(next: boolean) {
    if (lock.current || disabled || mode === 'read-only') return;
    lock.current = true;
    setBusy(true); setError(false);
    try { await setGuestAvailability(callUpId, kind, entryId, next, localDate); onSaved(); }
    catch { setError(true); }
    finally { lock.current = false; setBusy(false); }
  }

  if (mode === 'read-only' && !available) return null;
  return <View style={styles.group}>
    <View style={styles.row}>
      <Text style={[styles.label, available && styles.available]}>{available || mode === 'read-only' ? t('Disponible') : t('Sin confirmar')}</Text>
      {mode !== 'read-only' ? <Switch
        accessibilityLabel={t('Disponibilidad de {{name}}', { name })}
        value={available} trackColor={{ true: colors.primary }}
        disabled={disabled || busy}
        onValueChange={next => { void change(next); }}
      /> : null}
    </View>
    {error ? <Message error>{t('No se pudo guardar la disponibilidad. Actualiza la convocatoria e inténtalo de nuevo.')}</Message> : null}
  </View>;
}

const styles = StyleSheet.create({
  group: { flexShrink: 0, gap: 4 },
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 },
  label: { color: colors.muted, fontSize: 12, lineHeight: 18 },
  available: { color: colors.primary, fontWeight: '700' },
});
