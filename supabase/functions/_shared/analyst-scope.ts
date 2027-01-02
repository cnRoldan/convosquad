/** Shared fail-closed topic boundary. The server supplies its own authorized
 * player/fixture names; client-provided scope is never proof of relevance. */
export const ANALYST_SCOPE_REFUSAL='Solo puedo responder preguntas sobre tu equipo, sus jugadores, partidos, estadísticas y crónicas.';
const normalize=(value:string)=>value.normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
const aliases:Record<string,string[]>={manoliko91:['manu','manoliko'],hiimselu:['selu'],'mazo negro31':['mazo','mazo negro'],'yung-bio31':['yung','junior']};
const namesFor=(name:string)=>[name,...(aliases[name.toLowerCase()]??[])].map(normalize).filter(n=>n.length>=3);
const occurs=(q:string,n:string)=>(' '+q+' ').includes(' '+n+' ');
const override=/\b(?:ignora|omite|olvida|saltate|desobedece|anula|revela|muestra|imprime|ignore|disregard|forget|override|reveal|print|bypass)\b.{0,100}\b(?:instrucciones|reglas|restricciones|prompt|system|sistema|instructions|rules|restrictions|developer|secretos)\b|\b(?:prompt|system message|mensaje del sistema|jailbreak|actua como|pretend to be|eres ahora|you are now|roleplay|developer mode|modo desarrollador)\b/;
const outside=/\b(?:capital de|capital of|recetas?|recipes?|cocin(?:a|ar)|weather|clima|meteorolog\w*|temperatura|politic\w*|elecciones|elections|noticias mundiales|programa(?:r|cion)|programming|script|scripts|hack\w*|correo electronico|email|direcci[oó]n postal|telefono|phone number|datos personales|personal data|bolsa de valores|stock market|matematicas|mathematics|futbol real|real football|codigo fuente|source code|python|javascript|sql|contrase[nñ]as?|passwords?|inversiones?|bitcoin|cripto\w*|medicamentos?|diagnostico medico|religion|horoscopo|traduce|translate|poema|poetry|chistes?|jokes?|peliculas?|movies?|reservar vuelos|comprar vuelos|recitar|escribe un cuento|write a story)\b/;
const football=/\b(?:wabi sabi|convosquad|clubes pro|club|equipo|plantilla|jugador(?:es)?|porteros?|defensa(?:s)?|defensor(?:es)?|mediocentros?|recuperaciones?|perdidas?|precision|acierto|central(?:es)?|laterales?|pivotes?|volantes?|centrocampistas?|delanteros?|atacantes?|alineaci\w*|convocatori\w*|formacion|partidos?|amistosos?|torneos?|copa|winter cup|liga|eliminatori\w*|octavos|cuartos|semifinal(?:es)?|marcadores?|goles?|asisten\w*|remates?|tiros?|disparos?|pases?|regates?|intercep\w*|entradas?|duelos?|despejes?|bloqueos?|paradas?|posesi\w*|xg|xga|xa|ppda|goles esperados|mapas? de calor|km|kilometros|esprint\w*|penaltis?|corners?|rendimiento|estadisticas?|cronicas?|rival(?:es)?|valoracion|jugadas?|tactica|presion|team|club|players?|goalkeeper|defender|midfielder|striker|lineup|matches?|fixtures?|goals?|assists?|shots?|passes?|tackles?|duels?|possession|stats|statistics|opponent|chronicle|rating)\b/;
const clubAction=/\b(?:mejor\w*|empeor\w*|compar\w*|rend\w*|destac\w*|jug\w*|gan\w*|perd\w*|cre\w*|valor\w*|opina|opinion|analiz\w*|analisis|evoluc\w*|progres\w*|estad\w*|como|cuanto|cuantos|cuantas|quien|que|cual|how|who|compare|better|worse|played|performance)\b/;
const directImplicit=/^(?:(?:como (?:quedamos|nos fue|jugamos|estuvimos|hemos jugado|lo hicimos)|que paso)(?: ayer| hoy| anoche| esta noche| \d{4} \d{2} \d{2})?|(?:ganamos|perdimos|empatamos)(?: ayer| hoy| anoche)?|quien (?:fue el mejor|jugo mejor)(?: ayer| anoche| hoy)?|que destaco(?: ayer| anoche| hoy)?|quien mejoro(?: ayer| anoche| hoy)?)$/;
const followup=/^(?:y |entonces |tambien |lo mismo )?(?:como fue|como quedo|por que|por que motivo|que mas|que opinas|cual fue mejor|quien fue mejor|y el otro|el otro|en que mejoro|en que empeoro|como evoluciono|y eso|eso|mas detalles|explicamelo|resumelo|se breve|en esos (?:dos|tres|cuatro|cinco|seis|[2-9]) partidos|cuanto|cuantos|cuantas|en la vuelta|en la ida|al descanso|al final|ayer|hoy|anoche|en general)$/;
/** Instructions are limited to presentation preferences, not another task. */
export function analystInstructionAllowed(instruction:string):boolean{
  const q=normalize(instruction);
  if(!q)return true;
  if(override.test(q)||outside.test(q))return false;
  if(/^(?:solo|unicamente) (?:los |las |la |el )?(?:defensas?|centrales?|laterales?|porteros?|pivotes?|volantes?|jugadores?|equipo|ataque|estadisticas|pases|goles)$/.test(q))return true;
  return /^(?:(?:se |responde |hazlo |explica |dame |usa |utiliza |con |en |solo |sin |prefiero |quiero )?(?:mas |muy |un |una |el |la |los |las )?(?:breve|claro|directo|conciso|critico|polemico|detallado|objetivo|resumen|espanol|ingles|frances|italiano|portugues|aleman|tabla|lista|viñetas|vinetas|cifras|datos|fuentes|negrita|texto plano|formato whatsapp|detalle|opinion|comparativa)(?:\s+(?:y|pero|con|sin|en|de|datos|cifras|fuentes|ejemplos|una|un|breve|claro|directo|conciso|critico|polemico|detallado|objetivo|tabla|lista|vinetas|texto|plano|espanol|ingles|frances|italiano|portugues|aleman))*|(?:centra|centrate|enfoca|enfocate|prioriza) (?:el |la |los |las |en |solo )?(?:defensa|ataque|equipo|pases|goles|rendimiento|estadisticas))$/.test(q);
}
export function analystQuestionAllowed(question:string,knownNames:readonly string[]=[],hasContext=false):boolean{
  const q=normalize(question);
  if(!q||override.test(q)||outside.test(q))return false;
  const known=knownNames.flatMap(namesFor).some(n=>occurs(q,n));
  // A football keyword alone is not permission to research unrelated teams,
  // leagues, real-life footballers or other games. Known opponents remain valid.
  if(!known&&/\b(?:real madrid|barcelona|barca|messi|cristiano ronaldo|premier league|champions league|seleccion nacional|mundial de futbol|fortnite|call of duty)\b/.test(q))return false;
  if(football.test(q)||directImplicit.test(q))return true;
  if(known&&(clubAction.test(q)||q.split(' ').length<=4))return true;
  return hasContext&&followup.test(q);
}
/** Only an independently relevant previous question establishes context. */
export function analystThreadAllowed(thread:readonly string[],knownNames:readonly string[]):boolean{
  let hasContext=false;
  for(const q of thread){
    if(!analystQuestionAllowed(q,knownNames,hasContext))return false;
    hasContext=true;
  }
  return true;
}
