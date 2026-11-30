# Histórico de EA

## Alcance

El vínculo del club inicia un período de recogida. El servidor consulta aproximadamente cada cinco minutos las ventanas recientes de `leagueMatch`, `friendlyMatch` y `playoffMatch`, sin exigir presencia en VPG. Incluye amistosos de Relámpagos. No existe garantía de recuperar encuentros anteriores que EA ya haya retirado de su ventana. Las vinculaciones anteriores al despliegue conservan su fecha inicial y muestran aviso de cobertura potencialmente incompleta.

Se guarda el JSON completo de cada encuentro (excepto `timeAgo`, relativo), identificando equipo, plataforma y partido para evitar duplicados. También se conservan instantáneas cuando cambian información del club, acumulados, miembros, carrera y logros de playoffs. Estos acumulados previos a la vinculación no se suman a las clasificaciones calculadas por partidos. Los valores ausentes permanecen desconocidos.

Competiciones → Histórico del club presenta goles, asistencias, participaciones con evidencia de juego, MVP, valoración media y partidos guardados, con filtros por tipo y paginación. Los registros de EA usan su ID estable de jugador; no se asocian con cuentas locales por parecido de nombre. Las convocatorias locales se cuentan aparte: titulares/suplentes de alineaciones publicadas y convocatorias finalizadas durante los períodos vinculados. No representan necesariamente partidos jugados.

Estadísticas → Jugadores incluye pases completados con el acierto en la misma fila, entradas intentadas con las de éxito en cada fila, y expulsiones registradas. Los totales se calculan a partir de las estadísticas individuales archivadas para el equipo EA y el tipo de partido seleccionados. El acierto es la suma de pases completados dividida por la suma de intentados en los registros con ambos campos válidos y al menos un intento. Un dato ausente no es cero, y un registro sin intentos no genera un porcentaje.

En Goleadores y Asistentes, el ritmo se expresa como minutos jugados por gol o asistencia. No se calcula sin eventos o si falta tiempo o el contador relevante en alguna participación observada. El diálogo «Porterías a cero y paradas» respeta los filtros y solo cuenta lo que EA atribuye a un jugador que disputó minutos como portero.

Un abandono puede producir un marcador administrativo de EA distinto del resultado real. Se conserva su dato original y se advierte en pantalla; los goles del ranking proceden del registro individual. La clasificación y resultados oficiales de VPG siguen siendo una fuente independiente. La asociación de ambos encuentros y su reconciliación todavía no están implementadas.

## Seguridad y conservación

Migración `20261128000500_ea_club_history.sql`. Tablas privadas sin acceso directo de clientes; RPC de lectura solo para miembros activos del club. RPC de trabajo exclusivas de `service_role`. La función Edge exige un secreto de trabajo propio; no acepta sesiones de jugadores ni capitanes. No se requieren credenciales EA.

Cambiar o desvincular cierra el período y cancela su lease; una respuesta tardía no puede escribir en un período cerrado. El histórico permanece archivado. Vincular otro equipo no mezcla sus estadísticas: la pantalla permite seleccionar archivos por ID EA. La eliminación del club local elimina sus registros mediante cascada.

## Operación

`collect-ea-history` se invoca mediante `pg_cron` cada minuto, con el secreto guardado en Vault y en las variables de la función. Nunca se incluye el valor en el repositorio ni en la definición del cron. Cada ejecución reclama hasta cuatro clubes, con leases de dos minutos y bloqueo `SKIP LOCKED`; cada club programa su próxima consulta a cinco minutos. Las consultas de un mismo equipo se reutilizan dentro de una ejecución. Si crece la cola, revisar su demora antes de ampliar concurrencia.

Ocho consultas EA por lote, con límite de 15 segundos y resultados parciales conservados. Los fallos reintentan a partir de diez minutos; HTTP 429 respeta `Retry-After` y pausa globalmente la cola, hasta un máximo de un día. No hay promesa de disponibilidad del proveedor. La interfaz marca huecos posibles tras fallos o una interrupción prolongada.

Monitorizar períodos activos, `next_sync_at`, `last_success_at`, `last_errors`, `error_count`, leases vencidos y estado del cron. No imprimir secretos de Vault ni cuerpos completos de jugadores en los diagnósticos. Para detener la recogida: desactivar exclusivamente el cron `convosquad-ea-history`; para reanudar, activarlo. No borrar datos históricos.

## Validación

Pruebas SQL: autorización, leases, duplicados, campos originales, tres tipos de partido, exclusión de encuentros anteriores al vínculo, archivos tras desvincular/cambiar, convocatorias separadas y borrado en cascada. Pruebas del colector: cabeceras, endpoints, fallo parcial y 429. Navegador: rankings, filtros, archivo, separación de convocatorias y ancho de 320 px. Comprobación real de EA: tres tipos y cinco instantáneas sin errores.

El despliegue web no genera ni envía binarios nativos. Los cambios de la app siguen acumulados para 1.1.2.
