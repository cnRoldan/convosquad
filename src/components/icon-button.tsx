import { Platform, Pressable, StyleSheet, type ColorValue } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { colors } from '@/theme';

const paths = {
  // Star icons: Lucide, ISC license in licenses/lucide.txt.
  'star-check': "M0 0 m19.06 12.501 2.78-2.707a.53.53 0 0 0-.294-.905l-5.166-.755a2.1 2.1 0 0 1-1.595-1.16l-2.31-4.68a.53.53 0 0 0-.95.001L9.216 6.974a2.1 2.1 0 0 1-1.597 1.16l-5.165.755a.53.53 0 0 0-.294.906l3.736 3.637a2.1 2.1 0 0 1 .611 1.879l-.88 5.139a.53.53 0 0 0 .769.56l4.617-2.428.027-.014 M0 0 m15 18 2 2 4-4",
  'star-x': "M0 0 m15.5 15.5 5 5 M0 0 m20.063 11.525 1.777-1.731a.53.53 0 0 0-.294-.905l-5.166-.755a2.1 2.1 0 0 1-1.595-1.16l-2.31-4.68a.53.53 0 0 0-.95.001L9.216 6.974a2.1 2.1 0 0 1-1.597 1.16l-5.165.755a.53.53 0 0 0-.294.906l3.736 3.637a2.1 2.1 0 0 1 .611 1.879l-.88 5.139a.53.53 0 0 0 .769.56l4.617-2.428a2.1 2.1 0 0 1 .987-.243 2 2 0 0 1 .132.004 M0 0 m20.5 15.5-5 5",

  whatsapp: 'M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413Z',
  restart: 'M3 4v7h7M3 11a9 9 0 119 10M12 7v5l3 2',
  'bell-off': 'M9 18h8l-2-3V9a6 6 0 0 0-7-6M5 7v8l-2 3h2M10 21h4M2 2l20 20',
  'bell-unknown': 'M18 8a6 6 0 0 0-12 0v7l-3 3h13M10 21h4M19 11h.01M18 14h2v2h-2z',
  back: 'M19 12H5M12 19l-7-7 7-7',
  forward: 'M5 12h14m-7-7 7 7-7 7',
  up: 'M12 19V5M5 12l7-7 7 7',
  down: 'M12 5v14M5 12l7 7 7-7',
  profile: 'M20 21a8 8 0 0 0-16 0M16 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z',
  logout: 'M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9',
  biometric: 'M3 8V5a2 2 0 0 1 2-2h3m8 0h3a2 2 0 0 1 2 2v3m0 8v3a2 2 0 0 1-2 2h-3m-8 0H5a2 2 0 0 1-2-2v-3m5-7h.01M16 9h.01M12 9v4m-3 3a5 5 0 0 0 6 0',
  edit: 'M16 3l5 5M4 16L16 4a2.1 2.1 0 013 3L7 19l-4 1 1-4z',
  play: 'M8 5l11 7-11 7V5z',
  lock: 'M6 10h12v11H6V10zM8 10V6a4 4 0 018 0v4',
  cancel: 'M6 6l12 12M6 18L18 6',
  history: 'M3 11a9 9 0 119 10M3 4v7h7M12 7v5l3 2',
  info: 'M12 17v-6M12 7h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z',
  refresh: 'M3 11a9 9 0 0115-6l3 3M21 3v5h-5M21 13a9 9 0 01-15 6l-3-3M3 21v-5h5',
  save: 'M4 3h13l4 4v14H3V3h1zM7 3v6h10V3M7 21v-8h10v8',
  eraser: 'm7 21-4-4a2 2 0 0 1 0-3l9-9a2 2 0 0 1 3 0l6 6a2 2 0 0 1 0 3l-7 7H7zm1-6 4 4m-4-4 5-5 4 4-5 5',
  undo: 'M9 14l-4-4 4-4M5 10h8a6 6 0 0 1 6 6v1',
  search: 'm21 21-4.35-4.35M19 11a8 8 0 1 1-16 0 8 8 0 0 1 16 0z',
  unlock: 'M7 10h11v11H6V10h1zm1 0V6a4 4 0 0 1 7-2',
  trash: 'M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7M14 10v7',
} as const;

export function IconGlyph({ icon, color }: { icon: keyof typeof paths; color: ColorValue }) {
  const whatsapp = icon === 'whatsapp';
  return <Svg width={whatsapp ? 24 : 20} height={whatsapp ? 24 : 20} viewBox="0 0 24 24" fill={whatsapp ? color : 'none'} stroke={whatsapp ? 'none' : color}
    strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" {...(Platform.OS === 'web' ? { 'aria-hidden': true } : { accessible: false, accessibilityElementsHidden: true })}>
    <Path d={paths[icon]} />
  </Svg>;
}

export function IconButton({ icon, label, onPress, disabled = false, danger = false, muted = false, variant = 'outlined', size = 44 }: {
  icon: keyof typeof paths;
  label: string;
  onPress: () => void;
  disabled?: boolean;
  danger?: boolean;
  muted?: boolean;
  variant?: 'outlined' | 'plain';
  size?: number;
}) {
  const whatsapp = icon === 'whatsapp';
  const color = disabled || muted ? colors.muted : whatsapp ? '#25D366' : danger ? colors.danger : colors.primary;
  return <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled }}
    disabled={disabled} onPress={onPress}
    style={({ pressed }) => [styles.button, { width: size, height: size, borderRadius: Math.round(size * 0.27) }, whatsapp && styles.whatsapp, variant === 'plain' && styles.plain, (pressed || disabled) && styles.dimmed]}>
    <IconGlyph icon={icon} color={color} />
  </Pressable>;
}

const styles = StyleSheet.create({
  button: { width: 44, height: 44, borderRadius: 12, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
  whatsapp: { borderColor: '#28583b', backgroundColor: '#10291c' },
  plain: { borderWidth: 0, backgroundColor: 'transparent' },
  dimmed: { opacity: 0.45 },
});
