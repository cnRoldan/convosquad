import { useState } from 'react';
import { Linking, Platform } from 'react-native';
import { Body, Button, Card, Field, Message } from '@/components/ui';

const playground='https://playground.ai.cloudflare.com/models?model=%40cf%2Fgoogle%2Fgemma-4-26b-a4b-it';
const fixtures=[
  'Dani, mediocentro: 26/30 pases en 60 minutos hoy; 58/80 en 210 minutos repartidos en 3 convocatorias anteriores como mediocentro.',
  'Marcos, mediocentro a prueba: 9/10 pases en 12 minutos, sin historial comparable.',
  'Álex, central: 4/11 pases en 70 minutos hoy; 29/41 en 205 minutos repartidos en 3 convocatorias anteriores como central.',
];
const prompt=[
  'Escribe UNA crónica de Clubes Pro en español, con un titular corto y dos párrafos para capitanes. Usa solo estos datos ficticios. Nombra a los jugadores pertinentes, compara la precisión (aciertos sobre intentos, no los totales brutos) con su propia referencia y aclara dónde faltan minutos para concluir. Termina con una comprobación concreta para la próxima jornada. No inventes causas, rivales, marcadores, tipos de pase o zonas del campo. Si el volumen de intentos cambia, no lo presentes como explicación de la precisión.',
  ...fixtures,
].join('\n\n');

export function ChronicleModelDemo() {
  const [copied,setCopied]=useState(false);
  const [visible,setVisible]=useState(false);
  const [openError,setOpenError]=useState(false);
  async function copyTest() {
    try {
      if(Platform.OS!=='web' || !navigator.clipboard) throw new Error('Clipboard unavailable');
      await navigator.clipboard.writeText(prompt);
      setCopied(true);
    } catch {setVisible(true);}
  }
  return <>
    <Card title="Crónica generada por Gemma" subtitle="Prueba con jugadores y partidos ficticios">
      <Body>Disparidad de precisión en los registros actuales</Body>
      <Body>Dani registró una precisión del 87% (26/30) durante un bloque de 60 minutos, superando el 73% (58/80) obtenido en sus tres convocatorias previas como mediocentro. En la misma línea, Marcos aportó un 90% (9/10) en sus 12 minutos de participación, si bien no dispone de un historial previo que permita establecer una comparativa estadística directa.</Body>
      <Body>En la zona defensiva, Álex completó solo 4 de 11 intentos (36%) en 70 minutos, una cifra inferior al 71% (29/41) de sus tres convocatorias anteriores como central. Ante este dato, la próxima convocatoria deberá monitorizar su volumen de intentos por minuto para interpretar si este descenso en la efectividad responde a una falta de precisión o a una menor frecuencia de acciones de juego.</Body>
      <Body>Nota de la prueba: las comparaciones numéricas cuadran. La última frase sugiere una explicación que los datos no permiten confirmar. Esta prueba no valida la publicación automática.</Body>
    </Card>
    <Card title="Genera otra en directo">
      <Body>Copia los datos de prueba, abre Gemma y pégalos en el chat. Puedes añadir una instrucción como «empieza por los defensas» y comparar el resultado. No pegues datos de tu club.</Body>
      <Button secondary label="Copiar prueba" onPress={() => {void copyTest();}} />
      {copied ? <Message>Prueba copiada.</Message> : null}
      <Button secondary label={visible ? 'Ocultar texto de prueba' : 'Ver texto de prueba'} onPress={() => setVisible(!visible)} />
      {visible ? <Field label="Texto de prueba" value={prompt} editable={false} multiline style={{minHeight:180,textAlignVertical:'top'}} /> : null}
      <Button label="Abrir Gemma en Cloudflare" onPress={() => {
        setOpenError(false);
        void Linking.openURL(playground).catch(() => setOpenError(true));
      }} />
      {openError ? <Message error>No se pudo abrir la página de Gemma.</Message> : null}
      <Body>La nueva generación ocurre en Cloudflare, no en ConvoSquad. Esta vista no publica nada en tu club.</Body>
    </Card>
  </>;
}
