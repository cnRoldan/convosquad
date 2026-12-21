# Analítica colectiva desde retransmisiones: piloto

El propósito es medir al equipo y dar una sola fuente a la crónica, el chat del
Analista y el panel. No hay reconocimiento de jugadores ni alias. Este piloto
no modifica el generador activo, el chat actual ni la versión publicada.

## Entrada y lectura

El worker toma un archivo obtenido por una vía autorizada. En esta fase lee
una ventana de hasta tres minutos, horizontal 16:9, con interfaz española.
No pide un minuto de la pantalla ni presupone el orden de las pestañas. Busca
el reloj y marcador, y reconoce las tablas por sus rótulos. No utiliza el verde
como requisito: también hay verde en los mapas de calor. Acepta una pareja de
cifras cuando coincide en dos segundos distintos dentro de la ventana.
Lecturas en conflicto, pantallas que no aparecen y celdas que no se leen no se
rellenan. Un cero leído es distinto de un dato ausente.

```sh
cd workers/video-team
OMP_THREAD_LIMIT=1 python -m unittest -v test_extract.py
OMP_THREAD_LIMIT=1 python extract.py /ruta/clip-propio.mp4
```

Requiere FFmpeg, FFprobe, Tesseract y Pillow. El worker usa almacenamiento
temporal y no sube ni registra automáticamente los vídeos. Su salida dice
`half_time_candidate`, no «descanso verificado». La asociación con el partido
de EA y el lado del club debe comprobarse antes de entrar en la base. No se
deben mezclar descansos, finales ni tramos de partidas diferentes. No se estima
PPDA ni se convierten los mapas de calor en porcentajes. La extracción de un
directo entero y la validación en Clubes Pro quedan fuera de esta prueba.

Para probar el mismo registro en los tres consumidores, revisar visualmente
el club a izquierda/derecha y las métricas y ejecutar el CLI de simulación.
No escribe en Supabase ni en el historial:

```sh
node review.mjs candidates.json --side left --match demo --date 2026-12-18T21:30:00Z \
  --type friendlyMatch --source demo:video --accept xg,key_passes,shots_on_target
```

La migración privada añade observaciones revisadas por partido y periodo; solo
el servidor puede escribirlas. Un capitán solo puede leer su club y el alcance
pedido. El piloto solo acepta una toma revisada por partido y periodo. Un reintento
idéntico no duplica; otra toma no sobrescribe la existente. Antes de admitir
varios fragmentos habrá que consolidar las lecturas con procedencia por métrica
y resolver desacuerdos. El marcador detectado sigue siendo un candidato, no se
usa como un dato revisado. Hasta verificar marcador y periodo, no se mezclan
xG del descanso con el resultado final para explicar el partido completo. Los consumidores pueden
usar `buildTeamVideoEvidence` para tendencias, con fecha e ID del partido por
cada última observación. Solo se indica el total de partidos elegibles cuando
el consumidor proporciona un inventario completo del archivo, incluidos los
partidos sin vídeo. La base actual de evidencias no aporta ese inventario.
La crónica y las consultas sobre un partido usan `teamVideoAiFacts` con
`targetMatchId`: si el encuentro no tiene xG, no toma el de otro encuentro.
La referencia histórica solo incluye partidos previos del mismo tipo y tramo;
con menos de tres observaciones comparables no se calcula la diferencia. La vista de pruebas no activa ninguna de esas integraciones en vivo.

## Canales y vídeo

1. **Vinculación por club, permiso por canal.** Un capitán aprueba qué canales
   aportan vídeo. Cada capitán o jugador que retransmite autoriza su propio
   canal de Twitch directamente. No comparten contraseñas ni claves de emisión.
   Un club puede tener varios emisores y elegir una fuente preferida; si dos
   cubren el mismo partido, se usa la toma legible, no se cuentan dos partidos.
2. **Flujo normal.** El jugador emite como siempre, abre las pantallas que
   pueda y no señala minutos, ni recorta, ni vuelve a subir a Drive. El servidor
   busca ventanas del partido, reconoce qué pantallas existen y prepara la
   evidencia. Las ventanas de convocatoria sirven para acotar, no para
   inventar un minuto de descanso. Se reconoce cobertura parcial incluso si
   el juego echa al jugador al final.
3. **La conexión OAuth no equivale a acceso al vídeo entero.** Twitch
   documenta la descarga autorizada de clips; crear un clip desde un VOD
   requiere un offset y puede crear contenido en Twitch. No crear clips en el
   canal ni asumir que la API entrega fotogramas de la repetición completa.
   Primero probar con un clip ya autorizado; para quitar el minuto manual en
   un directo largo, validar acceso al material completo o una copia de la
   señal que el emisor autorice. Si no hay acceso, el análisis queda pendiente
   sin añadir una tarea al capitán. El prototipo de YouTube Studio solo usa la
   descarga oficial del clip propio, no trata enlaces públicos como archivos.
4. **Distribución.** Se guarda la referencia a la emisión o repetición
   original con las estadísticas, no se republica el vídeo. El club decide si
   comparte la crónica; el canal decide la visibilidad del directo o VOD.
   Los permisos para analizar no autorizan publicar, y desconectar el canal
   debe detener nuevas importaciones.

Referencia: [Twitch: clips y permisos](https://dev.twitch.tv/docs/api/reference/clips).


## Detección pública de subidas de YouTube
El piloto puede leer los metadatos del feed público de un canal ya identificado:
`python workers/video-team/youtube_uploads.py --channel UC… --since 2026-12-20T00:00:00Z --state /ruta/yt.sqlite`.
Filtra por fecha de publicación y temática del título, y evita reprocesar un ID
por cambios de título. Son candidatos, no partidos confirmados. Los títulos
atípicos pueden requerir otro filtro. No inicia sesión, no detecta de forma
fiable subidas no visibles en ese feed, no accede al vídeo y no activa ninguna
escritura en la aplicación. La vinculación de identidad y el acceso autorizado
a fotogramas son requisitos distintos.

## Crónica editorial de copa (piloto local)

El redactor de copa recibe dos exportaciones ya revisadas: colectivo (CSV con
los campos de la prueba de vídeo) e individual (JSON con partidos, jugadores y
corte). El tercer archivo indica club, torneo y, opcionalmente, hechos
confirmados por alguien que vio las jugadas. Por ejemplo:

```json
{"club":"Club demo","competition":"Copa demo","corrections":[
  {"matchId":"partido-demo","type":"opponent_own_goal","player":"Central demo"},
  {"matchId":"partido-demo","type":"opponent_set_piece_goals","count":1}
]}
```

```sh
node --test tests/cup-chronicle.test.mjs tests/team-video-analytics.test.mjs
node workers/video-team/chronicle.mjs equipo.csv individuales.json contexto.json --prepare
node workers/video-team/chronicle.mjs equipo.csv individuales.json contexto.json --generate
```

`--prepare` no usa la red. Solo acepta cortes con ronda, ida/vuelta, rival y
marcador coincidentes entre las dos exportaciones, y comprueba que descanso y
final pertenezcan al mismo partido. No cuenta el descanso dos veces. La muestra
de la Winter Cup, almacenada fuera del repositorio, dio cuatro partidos
finales, tres descansos, 11 jugadores y un balance de 13–4, 55–9 tiros y
22,11–2,62 xG. El detalle individual avanzado conserva el partido de origen.

`--generate` requiere la configuración de Workers Free ya usada por la
crónica: las variables de servidor `CHRONICLE_AI_MODE=workers-free`,
`CHRONICLE_CF_ACCOUNT_ID` y `CHRONICLE_CF_TOKEN`, nunca en el cliente ni en el
chat. El modelo recibe alias, métricas y referencias, sin nombres visibles,
IDs de EA ni enlaces de origen. Devuelve prosa de cada eliminatoria, veredicto
y una valoración por jugador. El render inserta las cifras y nombres,
rechaza referencias que no correspondan al partido/jugador y no entrega un
artículo incompleto. La validación no prueba todas las afirmaciones cualitativas:
el capitán debe revisar el borrador.

El ejecutable solo imprime la crónica. No cambia la cola de Supabase, el
flujo de publicación ni Netlify. No confundir generación desde datos revisados
con la extracción automática ni con la detección de vídeos nuevos. Para
conectarlo a la cola faltan almacenamiento/lectura de pruebas aprobadas por
partido, resolver el alcance por club y verificar generación real con la cuenta
gratuita antes de activarlo. No se publica automáticamente.
