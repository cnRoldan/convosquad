# ConvoSquad 1.1.2 — cambios acumulados

Versión en preparación para TestFlight por solicitud del usuario del 29/11/2026.
La 1.1.1 pública se mantiene independiente. Esta carga de prueba no solicita
la publicación de 1.1.2 en App Store ni cambia la versión de Google Play.

- Corrección del ID de acceso con contraseña actual, conservando la cuenta y
  su historial. Ya disponible en la web y el servidor. Detalles y validación en
  [account-id-correction.md](account-id-correction.md).
- Italiano y portugués de Portugal: app, preferencias, notificaciones,
  privacidad y página de descarga. Web y servidor actualizados; las apps
  instaladas incorporarán los idiomas con una nueva compilación.
- Eliminación del aviso «Expo Head: Add the handoff origin…» al abrir una
  invitación en iOS. La 1.1.1 montaba `expo-router/head` también en nativo, lo que
  activaba Handoff sin un origen configurado. Los metadatos de la invitación se
  limitan ahora a web, como los de privacidad. No se configura Handoff ni se
  altera la aceptación de invitaciones.
- Corrección del parpadeo del acceso a valorar jugadores en Inicio. Las recargas
  periódicas conservan los datos del club, pero se mostraba el estado de carga y
  se retiraba el botón durante cada petición. Inicio distingue ahora la primera
  carga de una actualización con datos disponibles y mantiene estables el botón,
  el recuento de jugadores y el aviso de crear ficha. Los indicadores de recarga
  de la pantalla de plantilla se conservan y los cambios de cuenta o club siguen
  utilizando claves de datos independientes.

La regresión de invitaciones renderiza la pantalla para iOS y Android con sesión
en carga, enlace válido e inválido y comprueba que nunca monta Head ni canjea el
enlace automáticamente. En web conserva los metadatos genéricos, la vista previa
y `no-referrer` sin incluir el token. Pasan ocho pruebas de metadatos y enlaces,
TypeScript y lint. No constituye una prueba física de iPhone.

La regresión de Inicio retrasa una petición del sondeo de 30 segundos: comprueba
que el botón conserva su nodo y posición, que no aparece el indicador de primera
carga, que se mantienen los datos visibles y que el nuevo recuento llega al
completar la petición. Después abre el formulario de valoraciones. Otra prueba
conserva el indicador durante la primera carga; las regresiones de navegación y
de elegibilidad de convocatorias también pasan. Cuatro pruebas de navegador,
exportación web, TypeScript y lint correctos.

## Vista previa de Competiciones (web)

Cuarta pestaña con trofeo, jornada por fecha local, calendario, ligas descubiertas desde VPG (incluida VPG Zero), clasificación completa y ficha del rival. Vista pública `/competitions-preview` con datos guardados claramente identificados y opción de consultar un equipo de VPG en vivo mediante su enlace. Selección local por usuario/club; todavía no es una vinculación compartida ni una recogida histórica en servidor. Detalles y límites en `docs/competitions-preview.md`. Sin nuevos binarios de tienda.

### Vinculación inicial con EA

La pestaña Competiciones comienza con búsqueda de clubes en EA y confirmación del capitán. Vinculación compartida guardada en servidor, con permisos para miembros/capitanes y protección contra cambios concurrentes. Localización automática de VPG por identificador EA confirmado; el ejemplo deja de abrirse por defecto. La vista pública permite probarlo sin modificar un club real. Migración `20261128000300_club_ea_link.sql`.

### Desvincular y reconocer el club EA

Los capitanes pueden desvincular con confirmación sin eliminar el club local, plantilla ni convocatorias. Se protege el ID del equipo confirmado frente a cambios concurrentes. Búsqueda y confirmación muestran escudo del juego, estadio y código/región cuando EA los publica; los campos ausentes y los fallos de imagen se identifican expresamente. No se sustituye el escudo EA por el de VPG. Migración `20261128000400_unlink_club_ea.sql`.

### Regiones de EA numeradas

Las familias de región conocidas conservan el número y el código original en los seis idiomas: por ejemplo «Sur de Europa 3 (SEU3)». Los códigos sin equivalencia verificada se muestran literalmente. La muestra consultada y sus límites están en `docs/ea-club-regions.md`.

### Compatibilidad de la búsqueda EA con la petición del navegador

Petición al servicio público EA con cabeceras compatibles verificadas a partir del curl del usuario. Resultados con escudos y metadatos de EA; se añaden partidos, victorias y mejor división disponibles en su clasificación histórica, conservando la alternativa VPG identificada para fallos posteriores.

### Ubicación de la vinculación y estado vacío de Convocatoria

La gestión EA se integra en Menú → Editar información, solo para capitanes. Competiciones ofrece el buscador cuando no hay vínculo y presenta el club vinculado en modo de consulta; la desvinculación y su modal se muestran exclusivamente en Editar información. El botón Crear convocatoria del estado vacío pasa a ocupar una posición centrada en el espacio disponible, con mayor tamaño, manteniendo la cabecera y los permisos existentes.

## Histórico EA

Histórico independiente de VPG desde la vinculación del club: partidos de liga EA, playoffs y amistosos (incluidos Relámpagos), clasificaciones de goles, asistencias, participaciones, MVP y valoración; convocatorias publicadas contabilizadas aparte. Recogida programada en servidor y conservación de archivos al desvincular. Ver `ea-history.md` para límites y operación. No se han generado binarios nuevos.

## Preparación de TestFlight

Incluye los cambios acumulados de EA/Competiciones, confirmación visible y actualización del vínculo entre pantallas, además de las mejoras de gestión de cuentas de jugadores. Perfil EAS `production`, destino iOS/App Store Connect (TestFlight), incremento remoto del número de compilación.
