import { Redirect, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Body, Heading, Options, Screen } from '@/components/ui';
import { ChroniclePreferences } from '@/features/call-ups/chronicle-preferences';
import { ChronicleModelDemo } from '@/features/call-ups/chronicle-model-demo';
import { ChronicleHistory } from '@/features/call-ups/chronicle-history';
import { t, useLanguage } from '@/features/i18n/runtime';

export default function ChroniclePreview() {
  useLanguage();
  const { vista } = useLocalSearchParams<{vista?: string}>();
  const [selection,setTab]=useState<'settings'|'history'|'model'>();
  const tab=selection ?? (vista==='ia' ? 'model' : 'settings');
  if (process.env.EXPO_PUBLIC_CHRONICLE_PREVIEW !== '1') return <Redirect href="/home" />;
  const nav=<Options asTabs value={tab} onChange={setTab}
    options={[{value:'settings',label:t('Configuración de la IA')},{value:'history',label:t('Analista · Crónicas')},{value:'model',label:'Prueba con IA'}]} />;
  return tab==='settings' ? <ChroniclePreferences demo clubName={t('Club de ejemplo')} navigation={nav} /> : <Screen>
    <Heading title={tab==='model' ? 'Prueba con IA' : t('Analista')} subtitle={t('Club de ejemplo')} />
    {nav}
    {tab==='model' ? <ChronicleModelDemo /> : <>
      <Body>{t('Demo con crónicas ficticias.')}</Body>
      <ChronicleHistory demo />
    </>}
  </Screen>;
}
