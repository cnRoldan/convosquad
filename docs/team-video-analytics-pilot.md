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

## Chat del Analista en la app (piloto)

- Reutiliza la vista **Analista → Chat**, junto a **Crónicas**. La demo sin
  sesión está en `/chronicle-preview?vista=chat` cuando
  `EXPO_PUBLIC_CHRONICLE_PREVIEW=1`; contiene solo partidos ficticios.
- Una primera versión responde mediante consultas acotadas: marcador, xG,
  tiros, posesión y métricas individuales observadas cuando el conjunto de
  datos las incluye. Conserva partido, tramo y métrica en seguimientos como
  «¿y el central?», si se indica su nombre. Cada respuesta identifica su
  fuente. Si faltan cifras, explica el hueco; una crónica no rellena una ficha.
- Permite instrucciones de sesión (por ahora, «sé breve»). Preguntas,
  instrucciones y conversación se mantienen en memoria y se pueden limpiar.
  No se llama a un modelo ni se guarda un chat en el servidor.
- La vista de club real solo abre si `EXPO_PUBLIC_ANALYST_ARCHIVE_PILOT=1`,
  hay sesión, club y acceso Prémium. Reutiliza los permisos del histórico y
  el listado de **crónicas publicadas**. En ese flujo, por ahora el histórico
  aporta marcadores, no fichas avanzadas por partido. No se leen borradores,
  no se crean migraciones y ningún indicador activa un proveedor.
- `node workers/video-team/prepare-match-chat.mjs equipo.csv individuales.json contexto.json`
  crea un snapshot **privado** de QA con las mismas fuentes revisadas de la
  crónica de copa. `contexto.json` añade `matchTimes` con ID EA y fecha
  verificada para cada partido. El snapshot no se sube ni se incluye en el
  bundle: la prueba real de consulta se ejecuta localmente.
- Siguiente integración: consulta de datos estructurados del club autorizado
  por partido, jugador y temporada, más extractos de crónicas publicadas como
  contexto. Activar el modelo en backend con presupuesto y límite por club,
  ensayar con un caso de Winter Cup, y solo después probar una compilación
  nativa. No se necesita enlazar canales para trabajar sobre datos guardados.

El adaptador de servidor `workers/video-team/analyst-answer.mjs` deja
preparado el contrato del modelo: pregunta, hasta cuatro turnos anteriores y
preferencias, con hechos comprobados y extractos publicados marcados por
separado. Un resultado sin referencias o con cifras libres se rechaza.
Probado con modelo simulado: no está conectado al piloto web ni a un proveedor.

## Piloto actualizado: grabaciones largas y archivo revisado

- `extract.py VIDEO --all` toma una grabación local autorizada de hasta seis
  horas, sin seleccionar minutos. Separa las secuencias de pantallas y marca
  tanto descansos como finales como **candidatos**. No presupone orden de tabs,
  ni vincula por sí mismo el equipo/rival. Todavía no automatiza OCR individual
  ni lectura de mapas de calor. El modo con una sola observación es compatible.
- `select-candidates.mjs` selecciona metadatos de canales vinculados de miembros
  del once, desde dos horas después del cierre. Una coincidencia de horario o
  de subida no prueba que el vídeo sea de ese partido. La identificación del
  partido y el acceso autorizado a la señal o al original son independientes.
  Los identificadores de YouTube y Twitch nunca se convierten directamente en
  una URL de descarga. Un valor que no se ha leído no se inventa.
- `reviewed-import.mjs` genera una operación transaccional para registros de
  vídeo de YouTube verificados y cruzados por identificador exacto de encuentro
  en el club. Una repetición idéntica no duplica filas y un cambio no sobrescribe
  evidencia. La migración nueva es aditiva; mantiene los datos separados de las
  fichas EA. Solo los administradores del club pueden leerlos por partido con
  el RPC. El mejor tramo es el final; el descanso es contexto o cobertura
  parcial, nunca un sustituto numérico del final.
- Los vídeos de usuario y los datos reales del club no se guardan en Git.
  Los consumidores (Analista, crónica y estadísticas) todavía deben incorporar
  este contrato de lectura; no hay una tarea de ingesta desplegada.

## Detección de VOD de Twitch (adaptador de metadatos)
La API oficial de Twitch permite buscar un canal por su nombre y después
listar grabaciones públicas de sus directos mediante un token de aplicación
o usuario. Para esta búsqueda de metadatos no hace falta el permiso OAuth
individual del emisor. El permiso para obtener y analizar fotogramas sigue
siendo un requisito separado. No almacenar tokens en el cliente:

```sh
# TWITCH_CLIENT_ID y TWITCH_ACCESS_TOKEN: variables privadas del servidor.
python workers/video-team/twitch_archives.py --resolve-login nombre_del_canal
# Solo tras confirmar la vinculación al jugador y que forma parte del XI:
python workers/video-team/twitch_archives.py --channel-id 12345 --confirmed-lineup \
  --start 2026-12-20T21:00:00Z --end 2026-12-21T02:00:00Z
```

El adaptador reconoce archivos solapados con la convocatoria (también si
empiezan antes o atraviesan medianoche), comprueba ID, tipo y visibilidad,
excluye la emisión actualmente en directo y conserva títulos genéricos como
candidatos sin confirmar. Un resultado sin candidatos tras alcanzar el límite
de páginas no garantiza que no existan vídeos: devuelve `truncated`.
La búsqueda es repetible; la futura cola debe deduplicar por proveedor e ID
al confirmar el encolado, nunca antes de procesar. No descarga VOD, confirma
club ni partidos, crea vínculos, modifica la base ni publica crónicas.
Hace falta configurar una aplicación oficial Twitch y vincular cada canal
con consentimiento para acceso autorizado al vídeo. La UI, persistencia,
orquestación ligada al XI y reproducción autorizada de archivos enteros
todavía no forman parte de este adaptador.

Referencias: https://dev.twitch.tv/docs/api/reference/videos y
https://dev.twitch.tv/docs/api/reference/users.

### Vinculación de identidad del capitán (piloto aislado)
El callback de servidor `twitch-link-callback` verifica el JWT de la sesión
ConvoSquad en POST y restringe las operaciones al club indicado por
`TWITCH_PILOT_CLUB_ID`. El propio capitán, con ficha activa vinculada, inicia
su OAuth y autoriza directamente su cuenta Twitch. El servidor usa un nonce de
diez minutos consumible una sola vez, vuelve a comprobar la membresía, reclama
la identidad verificada por Twitch y persiste solo ID/login y relación con la
ficha; nunca guarda tokens del usuario. Desvincular elimina el vínculo y
cancela solicitudes pendientes. La aplicación no solicita contraseñas ni
permisos de emisión. La tarjeta aparece únicamente si se configura
`EXPO_PUBLIC_TWITCH_PILOT_CLUB_ID` en la compilación, valor no secreto que
debe coincidir con el club habilitado en el servidor.

Requisitos previos para una prueba real: registrar aplicación confidencial
Twitch con callback exacto
`https://<proyecto>.supabase.co/functions/v1/twitch-link-callback`;
configurar `TWITCH_CLIENT_ID` y `TWITCH_CLIENT_SECRET` solo en secretos de
servidor; aplicar migración y desplegar función en un entorno autorizado;
habilitar únicamente el club de prueba. Este cambio no vincula cuentas por sí
solo, ni autoriza obtener una grabación. La prueba de OAuth real depende de
que el capitán propietario del canal complete el consentimiento en Twitch.

### Orquestación de descubrimiento (piloto, no desplegado)
La migración de descubrimiento añade una tabla privada de habilitación vacía
por defecto, una cola de trabajos y metadatos de VOD candidatos. El Edge worker
`discover-twitch-archives` requiere un secreto dedicado de servidor,
`TWITCH_DISCOVERY_MODE=metadata-pilot`, el mismo `TWITCH_PILOT_CLUB_ID` y la
aplicación Twitch registrada. Además de habilitar el club de forma explícita,
solo examina convocatorias empezadas desde dicha habilitación, cuando han
pasado al menos dos horas del cierre, dentro de las últimas 36 h. La cuenta
Twitch debe haber sido vinculada antes del inicio, por un capitán con ficha
activa incluido en los titulares de la alineación **publicada**, no en el
banquillo ni un borrador. Nunca analiza retroactivamente por defecto. El corte
de búsqueda es inicio de convocatoria a fin + 2 h.

La cola autoriza una petición en curso por club, vence la reclamación a los
15 min y conserva tres intentos como máximo. Una respuesta vacía o parcial
puede reintentarse una hora después; un error, dos horas después. La petición
a Twitch usa el flujo oficial client_credentials del servidor, sin mantener
tokens del capitán, y consulta hasta tres páginas de 100 registros bajo un
plazo total de 18 s. Las emisiones aún en curso, las páginas no exploradas
y los resultados truncados no se convierten en ausencia confirmada de vídeo.
Ni un título de fútbol ni un horario coincidente demuestran el club. Una VOD
se almacena una vez por club e ID y se asocia a cada ventana candidata,
siempre con estado `needs_club_and_match_verification`. No se graban
estadísticas de jugadores ni se modifica el histórico EA. Desvincular o retirar
al capitán bloquea nuevas reclamaciones y la aceptación del trabajo pendiente.

El cron de ejemplo en `supabase/setup/twitch-archive-discovery-cron.sql`
**no se ejecuta como migración**; la función, configuración y habilitación del
club deben verificarse primero de forma autorizada. Este paso solo descubre
metadatos automáticamente, no obtiene fotogramas ni genera crónicas. Para esos
pasos aún falta un acceso autorizado a la grabación y asociar las estadísticas
al partido, con control de cobertura/revisión.

## Piloto Twitch: enlace del extractor con el cronista

El procesador de una grabación propia/autorizada y su inventario de partidos,
sin marcar minutos ni seguir un orden de pestañas:

```sh
cd workers/video-team
python process_authorized_twitch.py original.mp4 manifest.json --review-output reviewed.json
node reviewed-import.mjs CLUB_UUID reviewed.json
```

El manifiesto debe proceder del servidor, después de comprobar el canal
vinculado, su presencia en el once oficial, la ventana temporal y la fuente de
vídeo permitida. Incluye clubId, clubName, provider (twitch), videoId, createdAt
UTC y fixtures con clubId, matchRowId, matchId, type, rival, playedAt UTC y score
en orden club/rival. El OCR lee tablas con el catálogo fijo, sin convertir
ausencias en ceros. Nombres de ambos equipos corroborados, periodo, marcador y
ventana deben apuntar a exactamente una fila histórica; si hay dos candidatas
o falta un rótulo, queda pendiente y no se escribe. Dos fotogramas deben
confirmar cada cifra. La salida genera una propuesta de importación privada;
todavía requiere revisar la fiabilidad del OCR en Clubes Pro antes de activar
escrituras desatendidas.

Las dos estructuras de evidencias se importan de forma atómica; el lector
privado del cronista usa exclusivamente los partidos de la convocatoria
reclamada. La entrada a Workers AI contiene hechos numéricos anónimos por
partido y corte (xG, posesión, pases, tiros y otros campos del catálogo,
incluido el marcador por fases cuando se verificó). Las referencias se
validan y las cifras se insertan del lado del servidor. Si el modelo propone
una referencia inválida, el worker puede guardar un borrador de respaldo
verificado, sin publicar ni realizar una segunda llamada. El descanso no es
el final ni se suma a él. El chat conserva el histórico básico EA cuando solo
se ha verificado el marcador del vídeo.

**Bloqueo de transporte real:** la API pública Get Videos de Twitch da
metadatos, no un archivo VOD íntegro. No usa endpoints privados, scraping de
medios ni creación de clips públicos. Para operar automáticamente con una
emisión se necesita una fuente audiovisual del creador (por ejemplo, copia
automática de señal propia autorizada) o acceso expresamente autorizado por
Twitch. Una descarga oficial del creador puede servir para validar el OCR de
punta a punta, sin pedir recortes ni minutos. No se debe presentar la
detección de VOD como extracción automatizada. Véanse
[Get Videos](https://dev.twitch.tv/docs/api/videos/) y
[Video Producer](https://help.twitch.tv/s/article/video-on-demand).

### Scoreboard-only recordings (local acceptance)

FC 27 may show the result and minutes but not open its detailed statistical
panels. The Spanish 16:9 adapter identifies the pause menu at 45:00 with both
full club names and the lower-third **FINAL** graphic. It requires two distinct
frames with identical labels, period and score. For the latter, abbreviations
(e.g. WS) are insufficient to establish the club. The trusted per-fixture
manifest may supply independently confirmed `verifiedScoreboardAliases:
{club, rival}`; otherwise the observation remains pending. It is not safe to
infer aliases from a club's name. Matching also requires the exact archived
fixture and time interval, plus the same full-time score. Goal minutes require
two agreeing complete reads whose per-side counts match the final score;
otherwise the score remains useful, but minutes are omitted. No player or
metric is manufactured.

A score-only cut can coexist with a detailed statistics panel for the same
verified fixture and phase, provided score and side agree. The typed
collective facts in the AI draft are team-only; individual claims use
separate verified sources. Tests include a compressed synthetic video in the
two overlay layouts observed during the Manu replay and a de-identified
Winter Cup xG fixture. They do not prove OCR performance on the Twitch
original or provide automatic authorized media access. No video or screenshots
are shipped with the code.
