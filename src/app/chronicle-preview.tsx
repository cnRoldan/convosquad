import { Redirect } from 'expo-router';
import { useState } from 'react';
import { Body, Heading, Options, Screen } from '@/components/ui';
import { ChroniclePreferences } from '@/features/call-ups/chronicle-preferences';
import { ChronicleHistory } from '@/features/call-ups/chronicle-history';
import { t, useLanguage } from '@/features/i18n/runtime';

export default function ChroniclePreview() {
  useLanguage();
  const [tab,setTab]=useState<'settings'|'history'>('settings');
  if (process.env.EXPO_PUBLIC_CHRONICLE_PREVIEW !== '1') return <Redirect href="/home" />;
  const nav=<Options asTabs value={tab} onChange={setTab}
    options={[{value:'settings',label:t('Configuración de la IA')},{value:'history',label:t('Analista · Crónicas')}]} />;
  return tab==='settings' ? <ChroniclePreferences demo clubName={t('Club de ejemplo')} navigation={nav} /> : <Screen>
    <Heading title={t('Analista')} subtitle={t('Club de ejemplo')} />
    {nav}
    <Body>{t('Demo con crónicas ficticias.')}</Body>
    <ChronicleHistory demo />
  </Screen>;
}
