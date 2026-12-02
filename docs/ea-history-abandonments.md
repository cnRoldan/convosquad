# Abandonos y reinicios en el histórico de EA

Se comprueban los dos equipos y se excluye el partido si EA señala `winnerByDnf`, aunque el marcador no sea 3–0. En ausencia de esa señal, solo se excluye un 3–0 o 0–3 con evidencia simultánea: duración no nula y no superior a 70 minutos, tiempos coherentes de ambos equipos, cuatro o más registros rivales con métricas completas, como máximo un jugador activo en pases del equipo cuyo marcador es cero, como máximo quince intentos de pase entre todos esos jugadores y ningún tiro ni tentativa de entrada de dicho equipo. Los ceros deben venir de EA; un campo ausente no basta.

La regla es simétrica para victoria y derrota, transversal a Amistosos, Liga y Playoffs, e independiente del capitán o club. Un 3–0 jugado con normalidad se conserva. Los resultados sin evidencia suficiente no se descartan por el marcador ni por tener algún jugador a cero.

El proceso automático no inserta nuevos partidos excluidos. Lo que ya estaba guardado queda privado y marcado para que el histórico, marcadores, estadísticas de jugadores, hitos y cobertura EA de torneos lo ignoren. Si EA vuelve a enviar ese ID con datos válidos, el archivo puede recuperarlo. Los resultados oficiales de VPG o TransferPlay no se eliminan por una señal emitida por EA; solo se omite su aporte de telemetría cuando el enlace corresponde a un partido descartado.

Integración posterior: el piloto de Analista utiliza el RPC de histórico. La Crónica debe seleccionar las filas de `private.ea_countable_matches` tanto para sugerencias como para comparativas, conservando el resto de sus condiciones. Al integrar el acceso Prémium, conservar el filtro de este archivo junto a la verificación de membresía y suscripción en los tres RPC compartidos. Las instantáneas globales publicadas por EA no son el acumulado calculado por ConvoSquad.

## Empates al terminar el tiempo reglamentario

En partidos EA de tipo Amistoso o Liga, un 3–0/0–3 no marcado como abandono puede sustituirse por el empate si ambos equipos tienen entre cuatro y once registros de jugador con el mismo `SCORE` positivo, agregado coherente, actividad de pases y la misma duración de tiempo reglamentario (5.400–5.700 segundos). `SCORE` es un marcador de equipo repetido, no se suman los valores por jugador. Un marcador auténtico, Playoffs, reinicios y datos incompletos no se reclasifican por esta regla.

La vista privada del histórico aplica el marcador resultante también a partidos ya archivados, sin modificar los datos originales de EA. El acumulado combinado mantiene la prioridad del resultado oficial cuando ya hay un vínculo comprobado. Los goles, asistencias y demás estadísticas de jugadores conservan exactamente lo que EA registró; no se imputan goles en propia puerta, asistencias o autores a partir del marcador.
