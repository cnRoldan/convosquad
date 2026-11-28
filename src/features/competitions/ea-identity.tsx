import { useState } from 'react';
import { Image, StyleSheet, Text, View } from 'react-native';
import { Body } from '@/components/ui';
import { t } from '@/features/i18n/runtime';
import { colors } from '@/theme';
import { formatEaRegion } from './regions';

export type EaMetadata = { crestUrl?: string | null; stadium?: string | null; regionCode?: string | null; regionId?: string | null; gamesPlayed?: number | null; wins?: number | null; highestDivision?: number | null };
export function EaIdentity({ name, id, metadata }: { name: string; id: string; metadata?: EaMetadata | undefined }) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const crest = metadata?.crestUrl;
  const trustedCrest = crest && /^https:\/\/eafc24\.content\.easports\.com\/fifa\/fltOnlineAssets\/[^?#]+\/fcweb\/crests\/256x256\/l[1-9][0-9]{0,19}\.png$/.test(crest);
  const code = metadata?.regionCode;
  const region = code ? formatEaRegion(code, t) : metadata?.regionId;
  return <View style={{ gap: 10 }}>
    <View style={styles.row}>
      {trustedCrest && crest !== failedUrl ? <Image accessibilityLabel={t('Escudo de {{name}} en EA', { name })} source={{ uri: crest }} style={styles.crest} resizeMode="contain" onError={() => setFailedUrl(crest)} /> : <View accessibilityLabel={t('Escudo de EA no disponible')} style={styles.placeholder}><Text style={{ color: colors.muted }}>—</Text></View>}
      <View style={{ flex: 1, gap: 4 }}><Text style={styles.name}>{name}</Text><Body>ID {id}</Body></View>
    </View>
    {!trustedCrest || crest === failedUrl ? <Text style={styles.muted}>{t('Escudo de EA no disponible')}</Text> : null}
    <Body>{region ? t('Región de EA: {{region}}', { region }) : t('Región de EA no disponible')}</Body>
    {metadata?.gamesPlayed != null && metadata?.wins != null ? <Body>{t('Histórico de EA: {{games}} partidos · {{wins}} victorias', { games: metadata.gamesPlayed, wins: metadata.wins })}</Body> : null}
    {metadata?.highestDivision != null && metadata.highestDivision > 0 ? <Body>{t('Mejor división en EA: {{division}}', { division: metadata.highestDivision })}</Body> : null}
    {metadata?.stadium ? <Body>{t('Estadio: {{name}}', { name: metadata.stadium })}</Body> : null}
  </View>;
}
const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 14 }, crest: { width: 64, height: 64 },
  placeholder: { width: 64, height: 64, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: colors.border, borderRadius: 14 },
  name: { color: colors.text, fontSize: 20, fontWeight: '800' }, muted: { color: colors.muted, fontSize: 12 },
});
