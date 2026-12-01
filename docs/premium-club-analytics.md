# Analítica incluida en el Prémium del club

La suscripción existente del club habilita Competiciones (Jornada, VPG y Relámpagos), Palmarés, estadísticas históricas de partidos y jugadores, sus reconocimientos de VPG, los hitos de Inicio y Analista. El derecho es del club: un miembro ordinario no necesita una suscripción individual; la prueba o cupo gratuito de alineaciones no da acceso a estas funciones. Las convocatorias, su operativa básica, la plantilla y la gestión de la vinculación EA no cambian. Que un club sea Prémium no activa por sí solo el piloto de Analista ni modifica tarifas, cobros o las funciones disponibles en ese piloto. La Crónica conserva, además, el requisito de capitanía.

La interfaz espera una respuesta válida antes de montar los datos y se comprueba de nuevo al recuperar el foco. La base de datos verifica membresía y suscripción en las lecturas incluso si no se utiliza la interfaz. El proxy de VPG comprueba el derecho y que el equipo solicitado coincide con la vinculación EA del club; no devuelve respuestas reutilizables por cachés públicas. La vista pública sigue permitiendo explorar los metadatos de búsqueda de EA y el ejemplo estático, no las clasificaciones en vivo de un club. No se restringen los datos que la propia VPG o EA ya ofrezcan públicamente en sus sitios.

Antes de publicar:

1. Verificar que la función Netlify tiene en tiempo de ejecución `EXPO_PUBLIC_SUPABASE_URL` y `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY` (clave publicable, no de servicio).
2. Probar en un entorno de vista previa una sesión de un miembro ordinario Prémium y otra de un club gratuito; comprobar que las consultas directas quedan protegidas, y que un club Prémium puede abrir Competiciones y sus estadísticas sin un falso aviso de bloqueo.
3. Coordinar con la versión móvil. El proxy rechaza las peticiones antiguas que no aportan la sesión o el club. No publicar ese cambio sin comprobar qué versiones activas llaman al proxy y cómo actualizarán.
4. Si se integra el piloto de Analista o Crónica, conservar sus comprobaciones de servidor: sin suscripción no se reserva cuota de IA y solo un capitán del club Prémium puede revisar o guardar una Crónica.
