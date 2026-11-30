# Palmarés y resultados oficiales

Primera fase: Histórico del club → Palmarés. Se muestran las participaciones verificadas, los títulos, los resultados oficiales y su fuente. No hay scraping, carga desde el cliente ni importación en producción. El cambio no modifica partidos ni estadísticas individuales de EA.

## Piloto de revisión (FC 27)

Los siguientes registros son candidatos para una primera carga revisada, no datos precargados. Verificar que los participantes correspondan a Wabi Sabi, EA 16306 y plataforma common-gen5, antes de asociar los torneos al club de ConvoSquad. No se usa septiembre de 2026 ni períodos anteriores para este piloto. Los cinco torneos figuran en el [perfil FC 27 de WABI SABI en TransferPlay](https://transferplay.app/en/clubs/wabi-sabi-1). El perfil muestra los mismos resultados ligueros que devuelve EA para 16306 contra CaboVerdeFc (5–3) y Desviados FC (5–1) el 28 de noviembre, pero no publica el ID numérico. Es evidencia para revisar la vinculación, no una clave común de los dos sistemas.

| Fecha | Organizador | Torneo | Resultado publicado |
|---|---|---|---|
| 2026-11-26 | DAEMON LEGENDS | [Relámpago 1 (26/11)](https://transferplay.app/en/organizations/daemon-legends-1/leagues/relampagos-daemon/relampago-1-2611) | 1.º: 0–1 Le Cuajta Madle, 1–0 GOLLDAMM FC, [3–1 PIJADORES FC](https://transferplay.app/en/matches/190d711c-5322-4231-bd59-186a86a3e76e). |
| 2026-11-12 | DAEMON LEGENDS | [Relámpago 1 (12/11)](https://transferplay.app/en/organizations/daemon-legends-1/leagues/relampagos-daemon/relampago-1-1211) | 2.º: 1–0 Los Intocables, 3–0 M0D0 DIABL0 FC, 2–1 ROVELLA ESPORTS, 1–0 GOLLDAMM FC, 0–1 Ball Owners en la final. |
| 2026-10-16 | TORNEITOS NIVEL80 | [Torneo de 16/10](https://transferplay.app/en/organizations/torneitos-nivel80/leagues/competiciones-nivel80/torneo-de-1610) | 1.º: 1–1 Motilones FCD, 1–1 Rex Taurus, 4–0 Nivel80, 2–1 M0D0 DIABL0 FC, [6–2 Rex Taurus FC, final](https://transferplay.app/en/matches/f01eb26c-e4b0-4c11-bac7-268c3da5a550). |
| 2026-10-12 | Comunidad AST | [Relámpago 12/10](https://transferplay.app/en/organizations/comunidad-ast-relampago-y-liga/leagues/relampago-fc27/relampago-1210) | 1.º: 2–1 A un toque, 3–2 Golden Titans, 4–1 South Warriors, 1–0 Águilas Doradas, [3–1 R10 eSports, final](https://transferplay.app/en/matches/7b776fb4-067f-42a3-afda-604d4cfaa48c). |
| 2026-10-07 | Comunidad AST | [Relámpago 7/10](https://transferplay.app/en/organizations/comunidad-ast-relampago-y-liga/leagues/relampago-fc27/relampago-710) | Participación: 1–0 United Shadows, 2–0 Motilones, 2–3 Atl Tempestad. |

Control para este conjunto limitado: 5 torneos, 3 títulos, 1 subcampeonato y 21 resultados (16 V, 2 E, 3 D; 43–17). No representa el historial completo.

## Reglas de carga y conciliación

- Revisar identidad, edición, organizador, torneo y resultado oficial. Registrar una URL canónica pública en inglés (/en/) para evitar duplicados por idioma. Una aparición del nombre en el ranking de un jugador no prueba participación. No guardar jugadores ni copiar crónicas proporcionadas por un tercero.
- Para el puesto final manda el cuadro cerrado del organizador. El perfil del club ayuda a descubrir torneos, pero su posición puede ser la de grupos. Así, lista a WABI SABI 3.º en Nivel80 16/10 pese a ganar la final, y 1.º en AST [1/10](https://transferplay.app/en/organizations/comunidad-ast-relampago-y-liga/leagues/relampago-fc27/relampago-110) y [11/10](https://transferplay.app/en/organizations/comunidad-ast-relampago-y-liga/leagues/relampago-fc27/relampago-1110), que ganaron Farmers city y Principality. Ni la tabla de grupo ni un texto de noticias cuentan como prueba de un título.
- Crear o actualizar el torneo por club y URL, y el resultado por torneo y clave estable del partido. Si dos partidos tienen el mismo rival o incluso marcador, conservar claves distintas. Usar enlace de ficha cuando exista. Las correcciones actualizan la fila, no crean otra. Solo una posición oficial 1 cuenta como título.
- Dejar sin enlace con EA hasta identificar el partido exacto con una referencia de EA más la identidad de ambos equipos, la edición y la plataforma. No asociar por nombre, fecha o marcador solamente; la sede y el marcador pueden discrepar. Un EA archivado pertenece a un solo resultado oficial dentro del club en esta fase.
- Caso negativo de conciliación: el 26/11, [la ficha DAEMON](https://transferplay.app/en/matches/1cb1e2a7-dea2-412e-a2f4-af2c346a32e0) refleja una derrota por 0–1 contra Le Cuajta Madle, y [el histórico SpotXI](https://spotxi.app/en/stats/clubs/src-ea-fc27-16306/wabi-sabi) una victoria por 3–2 frente al mismo rival y el mismo día. No fusionarlos ni sustituir el resultado oficial sin identificar el partido exacto.
- Las cifras **Resultados oficiales** y **Archivo EA con marcadores oficiales** son vistas separadas y no se suman. El archivo cuenta un partido confirmado una sola vez con su marcador oficial cuando está enlazado; mantiene el registro original de EA sin cambios y no añade oficiales pendientes. El total de competiciones se basa en los resultados revisados, no en notas narrativas ni una cobertura completa supuesta.
- Pendiente: flujo de carga revisada, publicación de datos reales y estadísticas globales por identidad EA verificada del jugador. No atribuir asistencia, título o estadística individual por pertenecer a una plantilla. No importar porcentajes de pase o posesión cuando faltan datos.

## Ensayo de carga y cobertura de jugadores

El piloto está estructurado en `supabase/tests/fixtures/wabi-sabi-fc27-tournaments.json`. Contiene las 21 referencias verificadas en los cuadros del organizador, no nombres de jugadores ni datos personales. `scripts/stage-official-tournaments.mjs` recibe una conexión explícita; no abre una conexión por su cuenta. Por defecto, hace la prueba y revierte la transacción. Solo guarda si se habilita explícitamente la aplicación, se confirma la URL revisada y la vinculación activa del club sigue coincidiendo con ID y plataforma. Repetir la carga con las mismas claves no añade otra copia ni altera enlaces con EA ya revisados.

La sección **Jugadores en torneos** agrega goles y asistencias únicamente de los partidos oficialmente enlazados al archivo de EA. Requiere participación observada y agrupa por ID numérico, plataforma y edición, no por nombre visible. Distingue métricas ausentes de ceros y muestra cuántos resultados tienen cobertura de jugadores. Es un desglose del club, no el global de carrera ni una cifra adicional que deba sumarse a la clasificación histórica. Unir jugadores entre clubes y conservar su carrera exige una identidad EA verificada; no se deduce a partir de apariciones en TransferPlay.

Prueba local: `node --test supabase/tests/official-tournament-pilot.test.mjs supabase/tests/club-tournament-record.test.mjs`. El piloto no se aplica con las migraciones. No hay carga real hasta que se confirme explícitamente la asociación del perfil, ni enlaces de partido inferidos a partir del calendario. Wabi Sabi vinculó EA el 29/11, por lo que los torneos del piloto son anteriores al inicio del archivo. No se simula una cobertura que no existe.

## Publicación del piloto confirmado

El propietario confirmó el 29/11/2026 que el perfil público `wabi-sabi-1` corresponde al club actual de FC 27. Se verificó de solo lectura que hay una única vinculación activa de EA 16306 / common-gen5 y que pertenece a Wabi Sabi. Esto confirma la identidad del club para el piloto, no la correspondencia individual entre los partidos antiguos y el archivo de EA.

Cuando se autorice publicar la web:

1. Verificar el estado de `main` y aplicar primero la migración de Palmarés en Supabase. No incluir migraciones de Crónica. La base de datos no contiene datos del piloto al aplicar la migración.
2. Generar el SQL con `node scripts/render-wabi-sabi-pilot.mjs`. Revisar y ejecutar la salida en modo de solo ensayo (termina en `ROLLBACK`). Debe localizar una sola vinculación activa y devolver 5 torneos, 3 títulos, 21 partidos y 43–17 en goles. El ensayo no deja filas.
3. Solo después del ensayo satisfactorio, generar y ejecutar la salida con `node scripts/render-wabi-sabi-pilot.mjs --apply-confirmed-wabi-sabi-16306`. Guarda únicamente el lote de Wabi Sabi. Si el vínculo de EA ha cambiado o es ambiguo, rechaza la carga. Al repetirlo no duplica partidos ni borra enlaces revisados.
4. Desplegar la web y verificar con una cuenta miembro el Palmarés y los marcadores, el acceso denegado fuera del club y que los partidos antiguos no han alterado el histórico ni las estadísticas individuales de EA. Este despliegue no cambia la beta iOS programada.

## Título histórico de VPG España

El [equipo oficial de VPG](https://api.virtualprogaming.com/public/teams/wabisabi-eclub/) registra Wabi Sabi como club 36786, slug `wabisabi-eclub` y EA 16306. La [clasificación final oficial de Quinta División D, temporada 11](https://api.virtualprogaming.com/public/leagues/quinta-division-d/table/?season=11) lo muestra primero con 66 puntos (30 partidos, 21 victorias, 3 empates y 6 derrotas). Los 16 equipos tienen los 30 partidos disputados. El mismo lote carga ese título bajo la identidad histórica de VPG, no bajo la edición actual de EA. Los partidos de esa liga no se suman a los 21 resultados revisados de FC 27 ni a las cifras de jugadores. Tras la carga: 4 títulos verificados en total, 6 registros de competiciones contando la liga histórica y 21 resultados del piloto.

## Sincronización automática de relámpagos

El worker programado del servidor recoge, además del archivo EA, los marcadores
oficiales publicados por TransferPlay de perfiles vinculados y verificados.
El bloque **Estadísticas → Partidos → Resultados oficiales de TransferPlay**
muestra ese acumulado por separado del archivo EA; las mismas filas alimentan
**Competiciones → Relámpagos**. No se genera una suma entre proveedores ni se
atribuyen estadísticas a jugadores sin un enlace EA comprobado.

- Solo se procesan enlaces públicos de competiciones accesibles desde el perfil
  verificado o un calendario confirmado previamente. El proveedor debe marcar
  el torneo como terminado y ofrecer resultados completos y validados. Se
  comprueba el UUID del club de TransferPlay, el perfil, la vinculación activa
  EA y la ventana explícita de la edición. Si faltan partidos del calendario,
  el lote se rechaza. Si el proveedor cambia el formato o limita el acceso,
  no se infieren resultados ni se intenta saltar esa limitación.
- El primer perfil configurado es el FC27 de Wabi Sabi, con retrospectiva
  desde el 1 de octubre de 2026. Otros clubes usan la misma ruta cuando se
  verifica y configura su propia vinculación. No se deduce la identidad a
  partir del nombre visible ni se amplía automáticamente a otras ediciones.
- Los partidos se guardan por URL canónica y UUID, sin recargar torneos ya
  registrados ni cambiar podios revisados. El cierre confirmado retira los
  horarios condicionales de eliminatorias. Los puestos y premios nuevos,
  estadísticas individuales y fuentes sin resultados completos quedan fuera
  del cálculo automático.
- La revisión histórica avanza por lotes, con un máximo de tres torneos por
  ejecución y espera adicional ante errores o limitación del proveedor.
  No garantiza recuperar torneos que ya no aparecen en el perfil ni páginas
  con resultados incompletos. No hay pasos manuales de carga de marcadores.

Pruebas: `node --test tests/transferplay-relays.test.mjs supabase/tests/transferplay-relay-sync.test.mjs`.
