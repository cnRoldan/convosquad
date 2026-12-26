import { Image } from 'expo-image';
import { useCallback, useState } from 'react';
import { Modal, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { Body, Button, Message } from '@/components/ui';
import { t, useLanguage } from '@/features/i18n/runtime';
import { useResource } from '@/hooks/use-resource';
import { colors } from '@/theme';
import { avatarDetailUri, avatarUri, readProfileAvatarDetail } from './service';

export function AvatarViewer({ userId, name, close }: { userId: string; name: string; close: () => void }) {
  useLanguage();
  const { width, height } = useWindowDimensions();
  const [failed, setFailed] = useState<string[]>([]);
  const [dimensions, setDimensions] = useState<{uri:string; pixels:number} | null>(null);
  const load = useCallback(() => readProfileAvatarDetail(userId), [userId]);
  const result = useResource(`avatar-detail:${userId}`, load);
  const detail = avatarDetailUri(result.data?.detail);
  const high = detail !== null && !failed.includes(detail);
  const small = avatarUri(result.data?.thumbnail);
  const uri = high ? detail : small;
  const size = Math.max(1, Math.min(high ? 440 : 128, dimensions?.uri === uri ? dimensions.pixels : Infinity, width - 48, height - 220));
  return <Modal visible transparent animationType="fade" onRequestClose={close}>
    <View role="dialog" aria-modal accessibilityViewIsModal accessibilityLabel={t('Foto de perfil')} style={styles.overlay}>
      <View style={styles.panel}>
        <Text style={styles.name}>{name}</Text>
        {result.isLoading ? <Body>{t('Cargando…')}</Body> : result.error ? <>
          <Message error>{t('No se pudo cargar la foto. Inténtalo de nuevo.')}</Message>
          <Button secondary label={t('Reintentar')} onPress={() => { setFailed([]); setDimensions(null); result.reload(); }} />
        </> : uri && !failed.includes(uri) ? <>
          <Image testID="expanded-profile-avatar" accessibilityLabel={t('Foto de perfil')} source={{uri}} style={{width:size,height:size,borderRadius:12}} contentFit="contain" cachePolicy="none" onLoad={event => { const pixels = Math.min(event.source.width, event.source.height); if (Number.isFinite(pixels) && pixels > 0) setDimensions({ uri, pixels }); }} onError={() => setFailed(old => [...old, uri])} />
          {!high ? <Body>{t(detail ? 'No se pudo cargar la foto. Inténtalo de nuevo.' : 'Esta foto solo se guardó como miniatura. Para verla con más detalle, hay que volver a subirla.')}</Body> : null}
        </> : <Body>{t('Foto no disponible.')}</Body>}
        <Button label={t('Cerrar')} onPress={close} />
      </View>
    </View>
  </Modal>;
}
const styles = StyleSheet.create({
  overlay:{flex:1, backgroundColor:'rgba(0,0,0,0.82)', alignItems:'center', justifyContent:'center', padding:16},
  panel:{width:'100%',maxWidth:472,backgroundColor:colors.surface,borderRadius:18,padding:12,alignItems:'center',gap:12},
  name:{fontSize:18,fontWeight:'700',color:colors.text,textAlign:'center'},
});
