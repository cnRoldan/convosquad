# Regiones de EA Clubs — comprobación del 28/11/2026

## Fuentes y alcance

- Clasificación histórica: https://proclubs.ea.com/api/fc/allTimeLeaderboard?platform=common-gen5
- Clasificación de temporada: https://proclubs.ea.com/api/fc/currentSeasonLeaderboard?platform=common-gen5
- Familias y nombres: atributo `translations.region` de https://www.ea.com/games/ea-sports-fc/clubs/overview

Se consultaron dos respuestas de 100 entradas cada una. Pueden compartir clubes. Es una muestra, no un catálogo exhaustivo de servidores. El endpoint settings consultado devuelve divisiones, no una lista de regiones.

`clubInfo.regionId` contiene identificadores numéricos que pueden decodificarse como ASCII (por ejemplo 1397052723 → SEU3). Se observaron 22 códigos distintos:

| Código | Apariciones en la muestra |
|---|---:|
| ASA | 91 |
| BIS | 16 |
| BIS2 | 11 |
| CAM | 1 |
| CAM3 | 2 |
| EEU | 4 |
| EUS | 11 |
| EUS2 | 2 |
| IND | 2 |
| MEA2 | 21 |
| NAS | 1 |
| NEU | 1 |
| SAF2 | 1 |
| SAM | 1 |
| SAM2 | 2 |
| SAS | 2 |
| SEU | 22 |
| SEU2 | 1 |
| SEU3 | 2 |
| WEU | 2 |
| WUS | 1 |
| WUS2 | 3 |

## Presentación en ConvoSquad

Las familias publicadas en las traducciones de EA son EUS, WUS, WEU, EEU, NEU, SEU, BIS, SAM, CAM, ASA y AUS. La app traduce esos nombres con los seis catálogos existentes. También conserva el sufijo numérico: SEU3 → Sur de Europa 3 (SEU3), BIS2 → Islas británicas 2 (BIS2), etc. La interpretación de SEU3 como Sur de Europa 3 fue confirmada por el usuario.

Los códigos sin familia verificada (en esta muestra: NAS, SAS, MEA2, IND y SAF2) permanecen literales. No se inventan ubicaciones, centros de datos ni medidas de conexión. Nuevos códigos se siguen mostrando aunque no tengan traducción.

Estas mejoras no resuelven la indisponibilidad de la consulta directa EA desde producción: cuando la alternativa VPG no proporciona región, se sigue mostrando como no disponible.
