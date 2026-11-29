# Palmarés y resultados oficiales

Primera fase: Histórico del club → Palmarés. Se muestran las participaciones verificadas, los títulos, los resultados oficiales y su fuente. No hay scraping, carga desde el cliente ni importación en producción. El cambio no modifica partidos ni estadísticas individuales de EA.

## Piloto de revisión (FC 27)

Los siguientes registros son candidatos para una primera carga revisada, no datos precargados. Verificar que los participantes correspondan a Wabi Sabi, EA 16306 y plataforma common-gen5, antes de asociar los torneos al club de ConvoSquad. No se usa septiembre de 2026 ni períodos anteriores para este piloto.

| Fecha | Organizador | Torneo | Resultado publicado |
|---|---|---|---|
| 2026-11-26 | DAEMON LEGENDS | [Relámpago 1 (26/11)](https://transferplay.app/en/organizations/daemon-legends-1/leagues/relampagos-daemon/relampago-1-2611) | 1.º: 0–1 Le Cuajta Madle, 1–0 GOLLDAMM FC, [3–1 PIJADORES FC](https://transferplay.app/en/matches/190d711c-5322-4231-bd59-186a86a3e76e). |
| 2026-10-16 | TORNEITOS NIVEL80 | [Torneo de 16/10](https://transferplay.app/en/organizations/torneitos-nivel80/leagues/competiciones-nivel80/torneo-de-1610) | 1.º: 1–1 Motilones FCD, 1–1 Rex Taurus, 4–0 Nivel80, 2–1 M0D0 DIABL0 FC, [6–2 Rex Taurus FC, final](https://transferplay.app/en/matches/f01eb26c-e4b0-4c11-bac7-268c3da5a550). |
| 2026-10-07 | Comunidad AST | [Relámpago 7/10](https://transferplay.app/en/organizations/comunidad-ast-relampago-y-liga/leagues/relampago-fc27/relampago-710) | Participación: 1–0 United Shadows, 2–0 Motilones, 2–3 Atl Tempestad. |

## Reglas de carga y conciliación

- Revisar identidad, edición, organizador, torneo y resultado oficial. Registrar una URL canónica pública en inglés (/en/) para evitar duplicados por idioma. Una aparición del nombre en el ranking de un jugador no prueba participación. No guardar jugadores ni copiar crónicas proporcionadas por un tercero.
- Crear o actualizar el torneo por club y URL, y el resultado por torneo y clave estable del partido. Si dos partidos tienen el mismo rival o incluso marcador, conservar claves distintas. Usar enlace de ficha cuando exista. Las correcciones actualizan la fila, no crean otra. Solo una posición oficial 1 cuenta como título.
- Dejar sin enlace con EA hasta identificar el partido exacto con una referencia de EA más la identidad de ambos equipos, la edición y la plataforma. No asociar por nombre, fecha o marcador solamente; la sede y el marcador pueden discrepar. Un EA archivado pertenece a un solo resultado oficial dentro del club en esta fase.
- Las cifras **Resultados oficiales** y **Archivo EA con marcadores oficiales** son vistas separadas y no se suman. El archivo cuenta un partido confirmado una sola vez con su marcador oficial cuando está enlazado; mantiene el registro original de EA sin cambios y no añade oficiales pendientes. El total de competiciones se basa en los resultados revisados, no en notas narrativas ni una cobertura completa supuesta.
- Pendiente: flujo de carga revisada, publicación de datos reales y estadísticas globales por identidad EA verificada del jugador. No atribuir asistencia, título o estadística individual por pertenecer a una plantilla. No importar porcentajes de pase o posesión cuando faltan datos.
