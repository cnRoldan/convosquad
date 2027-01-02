# Candidato de beta 1.1.3: Analista, crónicas y Twitch

Este documento es una lista de activación, no una confirmación de despliegue. El
piloto real queda limitado a Wabi Sabi, con el proveedor gratuito y las crónicas
como borradores hasta que un capitán decida publicarlas.

## Orden

1. Validar código, pruebas de unidad, esquema en una base desechable y
   exportación iOS. Los indicadores del piloto no se activan en el perfil normal
   de producción. En EAS existe el perfil `testflight` con los indicadores de
   interfaz del club piloto; no crea una compilación por sí mismo.
2. En un entorno autorizado, comprobar antes qué migraciones existen. Aplicar
   `20261218225000_team_video_evidence_pilot.sql` si falta, antes de
   `20261224091200_analyst_ai_pilot_quota.sql`. El archivo de vídeo revisado y
   su lector del Analista deben existir. Aplicar las migraciones de la crónica,
   identidad Twitch y descubrimiento de archivos en orden.
3. Desplegar `club-analyst` y verificar que una petición sin sesión o de un
   miembro sin rol de capitán no obtiene datos; activar
   `ANALYST_AI_MODE=workers-free` únicamente con las credenciales de servidor
   de Workers AI ya autorizadas, en plan gratuito. La reserva común limita
   solicitudes conversacionales a 8 por día, 5 por capitán y 120 por mes;
   no hay reintento con otro proveedor. Comprobar preguntas de Manu y Junior
   usando datos de la Winter Cup, fuentes, repreguntas y ausencia de datos.
4. La corrección del fallo de tiros a puerta del generador en vivo es
   independiente del lector de vídeo; se puede probar con una respuesta
   simulada del proveedor, sin otra llamada. Al activar el lector nuevo
   (`CHRONICLE_VIDEO_MODE=reviewed-pilot`), comprobar que la crónica privada
   utiliza solo partidas/cortes revisados del conjunto actual, sin mezclar
   estadísticas de descanso y final. Aún falta enviar los hechos avanzados al
   modelo con referencias tipadas para que los interprete, no solo añadirlos al
   texto. No publicar durante la prueba.
5. Registrar la aplicación confidencial oficial de Twitch; configurar
   `TWITCH_CLIENT_ID`, `TWITCH_CLIENT_SECRET`, `TWITCH_PILOT_CLUB_ID`. El
   propietario de cada canal autoriza su identidad. Comprobar vínculo y
   desvínculo en el cliente real. Consentir la identidad no da acceso al vídeo.
6. Desplegar `discover-twitch-archives`. Con una clave de worker independiente
   y `TWITCH_DISCOVERY_MODE=metadata-pilot`, habilitar únicamente el club de
   prueba y el cron opcional tras validar su funcionamiento. La selección de
   candidatos exige convocatorias terminadas hace dos horas y un capitán ya
   vinculado que figure en el once oficial. Los títulos genéricos no impiden
   encontrar candidatos; verificar el contenido antes de importarlo.
7. Validar una fuente de vídeo íntegro autorizada por su propietario y
   proporcionada por una vía permitida, sin descargar el VOD por medios no
   documentados por Twitch. El OCR actual trabaja sobre archivos de esa
   procedencia y detecta pantallas de equipo; la extracción individual y mapas
   de calor aún requieren completar/validar el catálogo. Un candidato localizado
   no es una extracción, ni una estadística confirmada. Para automatizar un
   borrador enriquecido tras la convocatoria hace falta conectar el extractor,
   la importación verificada y una espera limitada antes del cronista.
8. Una vez comprobadas las tres piezas desde la interfaz, compilar y distribuir
   la beta con `testflight`, sin fusionar main ni habilitar funcionalidades
   para otros clubes. No contar la exportación local como build nativa firmada.

En el caso de prueba de 23 de diciembre, la página pública Twitch muestra un
VOD genérico de 37 minutos de Manoliko en EA FC. El nombre del directo no
identifica al club; el once oficial, el horario y la imagen sí aportan
evidencia. El vídeo de antes de la vinculación no se retroimporta automáticamente.
