# Crónica del club: revisión de partidos de EA

Primera fase. En el historial, el capitán abre una convocatoria finalizada y pulsa **Revisar partidos de EA**. La app sugiere los partidos archivados para ese club dentro del intervalo de la convocatoria. También permite marcar partidos de hasta una hora antes o después. Las horas se muestran en la zona de la convocatoria y se comparan como instantes: no se corta la sesión a medianoche.

La selección inicial no guarda nada. Un capitán puede incluir, excluir y confirmar; una revisión vacía es distinta de una convocatoria aún no revisada. La siguiente visita muestra lo guardado. Un mismo partido archivado no puede pertenecer a dos convocatorias del mismo club; si dos capitanes editan a la vez, se pide revisar antes de volver a guardar. Las convocatorias en curso, canceladas o en borrador no se pueden revisar. Si no hay datos publicados por EA, no se rellenan ni se inventan resultados.

Las dos funciones de base de datos verifican el rol y el club. Sólo exponen el ID de la fila archivada, el horario, el tipo, el rival y el marcador disponible, no el JSON original ni los registros de jugadores. El emparejamiento no cambia la recogida ni las convocatorias. Se conservan los vínculos de revisiones archivadas cuando se desvincula el club de EA; las bajas de convocatoria o club limpian sus asociaciones.

Esta fase no redacta, no llama a servicios de IA ni envía mensajes. La siguiente fase puede calcular métricas de partidos confirmados, separar los modos y comparar con convocatorias anteriores sin mezclar convocados con quienes realmente jugaron.

## Segunda fase: borrador y comparativas

La tarjeta Crónica aparece tras guardar una selección no vacía. Resume marcadores y goles, separa por equipo de EA, plataforma y modo y compara la media por partido con hasta cinco convocatorias anteriores confirmadas. Se requieren al menos tres convocatorias comparables con marcador. Un marcador ausente no se cuenta como derrota, empate ni cero goles; EA puede registrar resultados administrativos.

Los pases completados se suman solo cuando EA devuelve ese campo para jugadores con evidencia de participación. El texto indica cuántos registros y partidos aportaron el dato; no se presenta como posesión ni como el total real del equipo. Los destacados se basan en goles y asistencias registrados, sin atribuir el resultado a un fichaje, ayuda o prueba ni cruzar nombres de EA con cuentas locales por similitud. No se calculan posesión ni pases fallados sin datos verificables.

El botón «Compartir resumen postconvocatoria» abre un borrador editable. No sale de ConvoSquad hasta que el capitán pulsa «Abrir en WhatsApp». WhatsApp abre la composición; la plataforma nunca envía el mensaje por su cuenta. El borrador no incluye notas internas ni llamadas a un servicio de IA de pago. Validar el contenido de EA con partidos reales antes de ofrecer conclusiones más detalladas.

El diagnóstico interno de pases registra el número de participaciones y partidos con `passattempts` y `passesmade` enteros, no negativos y coherentes en **la misma fila**, incluidos ceros explícitos de participantes reales. No confunde datos ausentes o inconsistentes con ceros ni combina numeradores y denominadores de distintas muestras. No se publica aún una cifra de pases fallados ni un porcentaje de posesión. La [observación comunitaria de los campos de EA](https://1erkandogan.github.io/fc27-clubs-api/match-events/#events-vs-eas-named-fields) detectó que el contador nominal de pases completados puede incluir fueras de juego y que el desglose por eventos no siempre cubre todo el partido; falta cotejar partidos archivados con el juego. El agregado del proveedor tampoco acredita cobertura de la IA del juego.

### Contraste de WABI SABI (29/11/2026)

El vínculo de ConvoSquad apunta al ID EA 16306, plataforma `common-gen5`, desde 29/11/2026 a las 01:47 UTC. La producción había sincronizado correctamente a las 03:30 UTC y no tenía filas archivadas. La consulta directa a EA devolvió 21 partidos (10 de liga de EA, 10 amistosos y 1 playoff), todos anteriores al vínculo. Esto explica el archivo vacío sin indicar fallo ni justificar cambiar la fecha del vínculo o volver a cargar datos sin autorización.

Los 147 registros de participación en esos 21 partidos tenían ambos contadores de pases válidos. El agregado de EA coincidía en ambos contadores con la suma de esos participantes en los 21 partidos; eso no acredita que incluya la IA del juego. No apareció un campo de posesión en la ficha del equipo, los agregados, los registros de jugadores ni la raíz de los partidos. Cuando hay pareja válida, el borrador muestra solo los pases registrados y los intentos de la misma muestra, con su cobertura. No interpreta su diferencia como fallos.

La [ficha de TransferPlay del cruce contra Pijadores FC](https://transferplay.app/en/matches/190d711c-5322-4231-bd59-186a86a3e76e) coincide con el 3–1 de EA por fecha, nombres y marcador, pero muestra 63 pases y 0 % mientras que el origen EA para ese cruce devuelve 167 pases contabilizados sobre 185 intentos de sus participantes. Tampoco coincide el resumen de goles de TransferPlay con su propio marcador. No usar esas cifras para rellenar o validar las de EA ni interpretar un 0 % de otra fuente como un cero real.
