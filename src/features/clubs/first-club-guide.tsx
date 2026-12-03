import { BlurView } from 'expo-blur';
import { router, useFocusEffect } from 'expo-router';
import { useIsFocused } from 'expo-router/react-navigation';
import { useCallback, useEffect, useState, type RefObject } from 'react';
import { Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button } from '@/components/ui';
import { t, useLanguage } from '@/features/i18n/runtime';
import { colors } from '@/theme';
import { useClub } from './club-context';
import { completeFirstClubGuideStep, dismissFirstClubGuide, readFirstClubGuide } from './first-club-guide-storage';
import { firstClubGuideStepNumbers, nextFirstClubGuideStep, placeCoachMark, type FirstClubGuideProgress, type FirstClubGuideStep, type GuideAnchor, type OwnPlayerGuideState } from './first-club-guide-state';

type GuideScope = { userId: string; clubId: string };

export function useFirstClubGuide(scope: GuideScope | null, hasCurrentCallUp: boolean) {
  const { userId, clubId } = scope ?? {};
  const { activeClub, hasRosterData, roster, rosterError } = useClub();
  const focused = useIsFocused();
  const [snapshot, setSnapshot] = useState<{ userId: string; clubId: string; progress: FirstClubGuideProgress } | null>(null);
  useFocusEffect(useCallback(() => {
    if (!userId || !clubId) return;
    let active = true;
    void readFirstClubGuide(userId, clubId).then(progress => {
      if (active) setSnapshot(progress && { userId, clubId, progress });
    }).catch(() => undefined);
    return () => { active = false; };
  }, [userId, clubId]));

  const progress = focused && snapshot?.userId === userId && snapshot?.clubId === clubId ? snapshot?.progress : null;
  const ownPlayer: OwnPlayerGuideState = !userId || !clubId || activeClub?.id !== clubId || !hasRosterData || rosterError
    ? 'unknown' : roster.some(player => player.clubId === clubId && player.userId === userId) ? 'linked' : 'missing';
  const step = nextFirstClubGuideStep(progress, hasCurrentCallUp, ownPlayer);
  async function refreshedProgress() {
    if (!userId || !clubId) return;
    const next = await readFirstClubGuide(userId, clubId).catch(() => null);
    setSnapshot(next && { userId, clubId, progress: next });
  }
  function skip() {
    setSnapshot(null);
    if (userId && clubId) void dismissFirstClubGuide(userId, clubId).catch(() => undefined);
  }
  function follow() {
    if (!step) return;
    setSnapshot(null);
    if (step === 'profile') router.push({ pathname: '/players/new', params: { self: '1', guide: 'first-club' } });
    else if (step === 'invite' || step === 'share') router.push({ pathname: '/invitations', params: { guide: 'first-club' } });
    else if (step === 'call-up') router.push({ pathname: '/create-call-up', params: { guide: 'first-club' } });
    else router.navigate({ pathname: '/roster', params: { guide: 'first-club' } });
  }
  function finish() {
    if (step !== 'roster' || !userId || !clubId) return;
    setSnapshot(null);
    void completeFirstClubGuideStep(userId, clubId, 'roster').catch(() => undefined);
  }
  return { step, skip, follow, finish, refresh: refreshedProgress };
}

type CoachProps = {
  step: FirstClubGuideStep;
  target: RefObject<View | null>;
  targetLayout: number;
  onFollow: () => void;
  onSkip: () => void;
  actionLabel?: string;
  body?: string;
  note?: string;
  busy?: boolean;
  alternative?: { label: string; onPress: () => void };
};

export function clubGuideLabel(step: FirstClubGuideStep) {
  switch (step) {
    case 'profile': return t('Crear mi ficha');
    case 'invite': return t('Invitar jugadores');
    case 'share': return t('Volver a invitaciones');
    case 'call-up': return t('Crear mi primera convocatoria');
    case 'roster': return t('Ir a Plantilla');
  }
}

function clubGuideDescription(step: FirstClubGuideStep) {
  switch (step) {
    case 'profile': return t('Crea tu ficha para aparecer como jugador y poder votar en las convocatorias de este club.');
    case 'invite': return t('Indica cuántos jugadores podrán usar el enlace y genera la invitación.');
    case 'share': return t('Si ya no tienes el enlace, vuelve a Invitaciones y genera otro para compartirlo.');
    case 'call-up': return t('Elige la fecha, la hora y los avisos. Revisa los datos antes de publicar la convocatoria.');
    case 'roster': return t('Abre Plantilla para aprender a añadir y editar jugadores.');
  }
}

export function FirstClubCoachMark({ step, target, targetLayout, onFollow, onSkip, actionLabel, body, note, busy, alternative }: CoachProps) {
  useLanguage();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const [anchor, setAnchor] = useState<GuideAnchor | null>(null);
  const [measured, setMeasured] = useState(false);
  useEffect(() => {
    let active = true;
    const frame = requestAnimationFrame(() => {
      if (!active) return;
      if (!target.current) { setMeasured(true); return; }
      target.current.measureInWindow((x, y, w, h) => {
        if (!active) return;
        setAnchor({ x, y, width: w, height: h });
        setMeasured(true);
      });
    });
    // Provide the docked position if a native layout measurement never arrives.
    const fallback = setTimeout(() => { if (active) setMeasured(true); }, 100);
    return () => { active = false; cancelAnimationFrame(frame); clearTimeout(fallback); };
  }, [target, targetLayout, width, height]);

  const { x, y, width: targetWidth, height: targetHeight, tooltipAbove, tooltipHeight } = placeCoachMark(anchor, width, height, insets);
  const blurAvailable = Platform.OS !== 'android';
  const number = firstClubGuideStepNumbers[step];
  const label = actionLabel ?? clubGuideLabel(step);
  const description = body ?? clubGuideDescription(step);
  if (!measured) return null;
  return <Modal visible transparent presentationStyle="overFullScreen" statusBarTranslucent navigationBarTranslucent animationType="none" onRequestClose={onSkip}>
    <View role="dialog" aria-modal accessibilityViewIsModal accessibilityLabel={t('Primeros pasos en tu club')} onAccessibilityEscape={onSkip}
      style={styles.overlay} testID="first-club-coach">
      {/* Android React Native modals use a separate window; native blur would need its target within this window. */}
      {blurAvailable ? <BlurView tint="dark" intensity={44} pointerEvents="none" style={StyleSheet.absoluteFill} testID="first-club-coach-blur" /> : null}
      <View pointerEvents="none" style={[StyleSheet.absoluteFill, blurAvailable ? styles.shade : styles.androidShade]} />
      <View style={[styles.spotlight, { left: x, top: y, width: targetWidth }]}>
        <View style={[styles.callout, tooltipAbove ? { bottom: targetHeight + 14 } : { top: targetHeight + 14 }]}>
          <View pointerEvents="none" style={[styles.pointer, tooltipAbove ? { bottom: -5 } : { top: -5 }]} />
          <ScrollView style={{ maxHeight: tooltipHeight }} contentContainerStyle={styles.calloutContent} keyboardShouldPersistTaps="handled">
            <View style={styles.stepHeader}>
              <Text aria-hidden style={styles.number}>{number}</Text>
              <Text accessibilityRole="header" style={styles.progress}>{t('Paso {{v0}} de {{v1}}', { v0: number, v1: Object.keys(firstClubGuideStepNumbers).length })}</Text>
            </View>
            <Text style={styles.instructions}>{description}</Text>
            {note ? <Text accessibilityLiveRegion="polite" style={styles.note}>{note}</Text> : null}
            {alternative ? <Pressable accessibilityRole="button" disabled={busy ?? false} onPress={alternative.onPress} style={styles.alternative}>
              <Text style={styles.alternativeLabel}>{alternative.label}</Text>
            </Pressable> : null}
          </ScrollView>
        </View>
        <View style={[styles.highlight, { minHeight: targetHeight }]} testID="first-club-coach-spotlight">
          <Button label={label} onPress={onFollow} disabled={busy ?? false} />
        </View>
      </View>
      <Pressable accessibilityRole="button" onPress={onSkip} hitSlop={6}
        style={[styles.skip, { top: insets.top + 10, right: insets.right + 16 }]}>
        <Text style={styles.skipLabel}>{t('Saltar guía')}</Text>
      </Pressable>
    </View>
  </Modal>;
}

const styles = StyleSheet.create({
  overlay: { flex: 1 },
  shade: { backgroundColor: 'rgba(2, 8, 5, 0.40)' },
  androidShade: { backgroundColor: 'rgba(2, 8, 5, 0.62)' },
  spotlight: { position: 'absolute' },
  highlight: { borderWidth: 2, borderColor: colors.primary, borderRadius: 18, padding: 2, backgroundColor: colors.background },
  callout: { position: 'absolute', left: 0, right: 0, borderColor: colors.border, borderWidth: 1, borderRadius: 16, backgroundColor: colors.surface },
  calloutContent: { padding: 14, gap: 8 },
  pointer: { position: 'absolute', left: 28, height: 10, width: 10, transform: [{ rotate: '45deg' }], backgroundColor: colors.surface },
  stepHeader: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  number: { borderRadius: 15, width: 30, height: 30, textAlign: 'center', lineHeight: 30, fontWeight: '800', color: colors.background, backgroundColor: colors.primary },
  progress: { flex: 1, color: colors.primary, fontSize: 14, fontWeight: '800' },
  instructions: { color: colors.text, fontSize: 15, lineHeight: 22 },
  note: { color: colors.danger, fontSize: 14, lineHeight: 20 },
  alternative: { minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' },
  alternativeLabel: { color: colors.primary, fontSize: 14, fontWeight: '700' },
  skip: { position: 'absolute', backgroundColor: colors.background, borderWidth: 1, borderColor: colors.border, borderRadius: 14, minHeight: 44, paddingHorizontal: 12, justifyContent: 'center' },
  skipLabel: { color: colors.text, fontSize: 14, fontWeight: '600' },
});
