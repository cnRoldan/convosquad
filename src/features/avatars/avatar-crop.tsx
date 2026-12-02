import { Image } from 'expo-image';
import { useMemo, useRef, useState } from 'react';
import { PanResponder, Platform, View, useWindowDimensions, type ViewStyle } from 'react-native';
import { Body, Button, Card, Message } from '@/components/ui';
import { t } from '@/features/i18n/runtime';
import { colors } from '@/theme';
import { centeredCrop, constrainCrop, dragCrop, frameCrop, maxAvatarZoom, type AvatarSource, type CropPose } from './crop-geometry';

const webGesture = Platform.OS === 'web' ? { touchAction: 'none', cursor: 'grab', userSelect: 'none' } as unknown as ViewStyle : undefined;

export function AvatarCrop({ source, busy, error, cancel, accept }: {
  source: AvatarSource; busy: boolean; error: string;
  cancel: () => void; accept: (pose: CropPose) => void;
}) {
  const { width } = useWindowDimensions();
  const viewport = Math.max(128, Math.min(256, width - 94));
  const [pose, setPose] = useState(centeredCrop);
  const current = useRef(centeredCrop);
  const start = useRef(centeredCrop);
  // PanResponder stores these callbacks; it only reads their refs during a gesture.
  // eslint-disable-next-line react-hooks/refs
  const responder = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: () => !busy,
    onMoveShouldSetPanResponder: () => !busy,
    onPanResponderGrant: () => { start.current = current.current; },
    onPanResponderMove: (_, gesture) => {
      if (busy || gesture.numberActiveTouches > 1) return;
      const next = dragCrop(source, start.current, viewport, gesture.dx, gesture.dy);
      current.current = next;
      setPose(next);
    },
    onPanResponderTerminationRequest: () => false,
  }), [busy, source, viewport]);
  const box = frameCrop(source, pose);
  const scale = viewport / box.width;
  function adjustZoom(amount: number) {
    const next = constrainCrop(source, { ...current.current, zoom: current.current.zoom + amount });
    current.current = next; setPose(next);
  }
  return <Card title={t('Recortar foto')}>
    <Body>{t('Arrastra la imagen para encuadrar tu foto y ajusta el zoom.')}</Body>
    <View {...responder.panHandlers} testID="avatar-crop-frame" style={[{
      alignSelf: 'center', width: viewport, height: viewport, borderRadius: viewport / 2,
      overflow: 'hidden', backgroundColor: colors.background,
    }, webGesture]}>
      <View pointerEvents="none" style={{ position: 'absolute', width: source.width * scale, height: source.height * scale,
        left: -box.originX * scale, top: -box.originY * scale }}>
        <Image source={{ uri: source.uri }} contentFit="fill" cachePolicy="none" style={{ width: '100%', height: '100%' }} />
      </View>
      <View pointerEvents="none" style={{ position: 'absolute', inset: 0, borderRadius: viewport / 2, borderWidth: 2, borderColor: colors.primary }} />
    </View>
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 8 }}>
      <Button secondary label={t('Alejar')} disabled={busy || pose.zoom <= 1} onPress={() => adjustZoom(-0.25)} />
      <Button secondary label={t('Acercar')} disabled={busy || pose.zoom >= maxAvatarZoom} onPress={() => adjustZoom(0.25)} />
    </View>
    {error ? <Message error>{error}</Message> : null}
    <Button label={t(busy ? 'Un momento…' : 'Usar recorte')} disabled={busy} onPress={() => accept(pose)} />
    <Button secondary label={t('Cancelar')} disabled={busy} onPress={cancel} />
  </Card>;
}
