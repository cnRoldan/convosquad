import { useRef, useState } from 'react';
import { KeyboardAvoidingView, Modal, Platform, ScrollView, StyleSheet, View } from 'react-native';
import { Body, Button, Card, Message } from '@/components/ui';
import { t, useLanguage } from '@/features/i18n/runtime';
import { ProfileAvatar } from './profile-avatar';
import { pickProfileAvatar, renderProfileAvatar, saveProfileAvatar, type AvatarImages } from './service';
import { AvatarCrop } from './avatar-crop';
import type { AvatarSource, CropPose } from './crop-geometry';

export function AvatarEditor({ userId, name, existing, close }: { userId: string; name: string; existing: string | undefined; close: () => void }) {
  useLanguage();
  const [draft, setDraft] = useState<AvatarImages | null | undefined>(undefined);
  const [source, setSource] = useState<AvatarSource | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const current = draft === undefined ? existing : draft?.thumbnail ?? null;
  function dismiss() { if (!lock.current) { if (source) { setSource(null); setError(''); } else close(); } }

  async function choose() {
    if (lock.current) return;
    lock.current = true; setBusy(true); setError('');
    try {
      const chosen = await pickProfileAvatar();
      if (chosen) setSource(chosen);
    } catch { setError(t('No se pudo leer la imagen. Revisa el acceso a tus fotos o prueba con una imagen PNG o JPG.')); }
    finally { lock.current = false; setBusy(false); }
  }
  async function applyCrop(pose: CropPose) {
    if (lock.current || !source) return;
    lock.current = true; setBusy(true); setError('');
    try { setDraft(await renderProfileAvatar(source, pose)); setSource(null); }
    catch { setError(t('No se pudo recortar la foto. Prueba con otra imagen.')); }
    finally { lock.current = false; setBusy(false); }
  }
  async function save() {
    if (lock.current || draft === undefined) return;
    lock.current = true; setBusy(true); setError('');
    try { await saveProfileAvatar(userId, draft); close(); }
    catch { setError(t('No se pudo actualizar la foto de perfil. Inténtalo de nuevo.')); }
    finally { lock.current = false; setBusy(false); }
  }

  return <Modal visible transparent animationType="fade" onRequestClose={dismiss}>
    <KeyboardAvoidingView style={styles.overlay} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={styles.center}>
        <View accessibilityViewIsModal style={styles.panel}>
          {source ? <AvatarCrop source={source} busy={busy} error={error} cancel={dismiss} accept={pose => { void applyCrop(pose); }} /> : <Card title={t('Foto de perfil')}>
            <View style={styles.avatar}><ProfileAvatar name={name} jpeg={current} size={96} /></View>
            <Body>{t('Solo tú y los miembros de tus clubes pueden ver tu foto. Puedes quitarla en cualquier momento.')}</Body>
            {error ? <Message error>{error}</Message> : null}
            <Button secondary label={t('Elegir foto')} disabled={busy} onPress={() => { void choose(); }} />
            {current ? <Button secondary label={t('Quitar foto')} disabled={busy} onPress={() => { setError(''); setDraft(null); }} /> : null}
            <Button label={t(busy ? 'Un momento…' : 'Guardar')} disabled={busy || draft === undefined} onPress={() => { void save(); }} />
            <Button secondary label={t('Cancelar')} disabled={busy} onPress={dismiss} />
          </Card>}
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  </Modal>;
}

const styles = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.75)' },
  center: { flexGrow: 1, justifyContent: 'center', alignItems: 'center', padding: 20 },
  panel: { width: '100%', maxWidth: 440 },
  avatar: { alignSelf: 'center' },
});
