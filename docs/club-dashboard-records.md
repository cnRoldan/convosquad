# Inicio: vinculación y récords

Inicio conserva la próxima convocatoria, el vestuario y la creación de convocatorias cuando procede. El resumen de la vinculación muestra el nombre e identificador EA en Inicio. Los capitanes pueden gestionarla en la misma pantalla de información del club de siempre; los miembros solo la consultan. Competiciones conserva la búsqueda para clubes aún no vinculados y su vista previa pública.

Los récords EA se calculan con todo el archivo guardado del ID y la plataforma de la vinculación actual (o la última vinculación archivada), no con la página de 50 partidos de la interfaz. Goles y asistencias válidos son contadores enteros no negativos. Si hay empate, no se elige un único ganador. Para las porterías a cero se exige un registro identificado por EA como portero con tiempo jugado y `cleansheetsgk=1`; el marcador, la ausencia del campo y el número de paradas no sustituyen la atribución de EA. Estadísticas → Jugadores muestra el número de partidos de portero con un valor verificable.

El récord de convocatorias incluye a cada jugador de plantilla una sola vez por convocatoria finalizada, abierta o cerrada, con once publicado. Cuenta titulares y suplentes; no cuenta borradores, canceladas ni invitaciones sin alineación. Se calcula aunque no haya una vinculación EA. Puede verificarse en Estadísticas → Convocatorias.

Inicio solo muestra hechos disponibles. El título de VPG que se muestra procede del palmarés verificado del club. Los rankings de VPG no sirven para deducir puestos en un once de la semana, del mes o de la temporada; los premios individuales requieren una publicación oficial y una identidad corroborada.

Aplicar primero la migración incremental `20261129162007_club_dashboard_records.sql`. Solo añade una lectura agregada para miembros activos y no modifica archivos históricos, vinculaciones ni alineaciones. No requiere variables nuevas.
