import { useState } from 'react';
import { Image, StyleSheet, Text, View } from 'react-native';
import { Body } from '@/components/ui';
import { t } from '@/features/i18n/runtime';
import { colors } from '@/theme';

export type EaMetadata = { crestUrl?: string | null; stadium?: string | null; regionCode?: string | null; regionId?: string | null };
// Only exact region codes in EA's published translations get a human-readable label.
// New server codes such as SEU3 remain explicit rather than guessing their meaning.
const regionNames: Record<string, string> = {
  EUS: 'Costa este de Estados Unidos', WUS: 'Costa oeste de Estados Unidos', WEU: 'Europa occidental',
  EEU: 'Europa oriental', NEU: 'Norte de Europa', SEU: 'Sur de Europa', BIS: 'Islas británicas',
  SAM: 'Sudamérica', CAM: 'Centroamérica', ASA: 'Asia', AUS: 'Australia y Nueva Zelanda',
};
export function EaIdentity({ name, id, metadata }: { name: string; id: string; metadata?: EaMetadata | undefined }) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const crest = metadata?.crestUrl;
  const trustedCrest = crest && /^https:\/\/eafc24\.content\.easports\.com\/fifa\/fltOnlineAssets\/[^?#]+\/fcweb\/crests\/256x256\/l[1-9][0-9]{0,19}\.png$/.test(crest);
  const code = metadata?.regionCode;
  const region = code ? (regionNames[code] ? `${t(regionNames[code])} (${code})` : code) : metadata?.regionId;
  return <View style={{ gap: 10 }}>
    <View style={styles.row}>
      {trustedCrest && crest !== failedUrl ? <Image accessibilityLabel={t('Escudo de {{name}} en EA', { name })} source={{ uri: crest }} style={styles.crest} resizeMode="contain" onError={() => setFailedUrl(crest)} /> : <View accessibilityLabel={t('Escudo de EA no disponible')} style={styles.placeholder}><Text style={{ color: colors.muted }}>—</Text></View>}
      <View style={{ flex: 1, gap: 4 }}><Text style={styles.name}>{name}</Text><Body>ID {id}</Body></View>
    </View>
    {!trustedCrest || crest === failedUrl ? <Text style={styles.muted}>{t('Escudo de EA no disponible')}</Text> : null}
    <Body>{region ? t('Región de EA: {{region}}', { region }) : t('Región de EA no disponible')}</Body>
    {metadata?.stadium ? <Body>{t('Estadio: {{name}}', { name: metadata.stadium })}</Body> : null}
  </View>;
}
const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 14 }, crest: { width: 64, height: 64 },
  placeholder: { width: 64, height: 64, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: colors.border, borderRadius: 14 },
  name: { color: colors.text, fontSize: 20, fontWeight: '800' }, muted: { color: colors.muted, fontSize: 12 },
});
