# Palmarés y récords

El menú del escudo abre **Palmarés y récords** como vista distinta de **Estadísticas**. Incluye reconocimientos individuales de VPG, palmarés de equipo y récords del club. El resumen de Inicio se conserva. Las dos opciones quedan fuera de las pestañas inferiores. Los enlaces antiguos al Histórico siguen funcionando.

El primer reconocimiento verificado es el Once de la Temporada de Quinta División D, temporada 11. El [cartel de VPG España](https://pbs.twimg.com/media/HVVNVnXW4AEntZZ.jpg) muestra a MANOLIKO91, K1MBOWX, JD1EGOO y LADEUNQUERA con el escudo de Wabi Sabi; se guardan los alias tal como aparecen en él. No se infiere un vínculo a una cuenta, una posición concreta ni participación EA. El premio no se suma como título del equipo y se conserva aunque cambie su vínculo EA.

Primero aplica la migración del esquema. La importación revisada del cartel está en `supabase/maintenance/wabi-sabi-vpg-season-xi.sql`. Exige una coincidencia única del título verificado y la vinculación EA; es repetible y no selecciona clubes por nombre. Para otros clubes, guarda solo reconocimientos respaldados por una publicación oficial y una identidad de equipo verificada. Los rankings no constituyen premios.
