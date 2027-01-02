import { chronicleScopeLabels, type requestChronicleDraft } from './chronicle-ai.ts';

type Writer = Parameters<typeof requestChronicleDraft>[2];
type Evidence = Parameters<Writer>[0]['evidence'][number];
type Summary = Evidence['current'];

const maxRequestBytes = 24_576;
const columns = {
  evidence: ['id','player','scope','position','current','baseline','historicalOnly','comparisonWith'],
  sample: ['sessions','matches','seconds','goals','assists','passing','shots','saves','redCards','tackling'],
  goalsAndAssists: ['total','observed','secondsObserved','measuredSessions'],
  passing: ['observed','made','attempts','secondsObserved','measuredSessions'],
};
function compactSummary(s: Summary | null) {
  if (!s) return null;
  const count = (metric: Summary['goals']) => [metric.total, metric.observed, metric.secondsObserved, metric.measuredSessions];
  return [s.sessions, s.matches, s.seconds, count(s.goals), count(s.assists),
    s.passing && [s.passing.observed, s.passing.made, s.passing.attempts, s.passing.secondsObserved, s.passing.measuredSessions], count(s.shots), count(s.saves), count(s.redCards),
    s.tackling && [s.tackling.observed, s.tackling.made, s.tackling.attempts, s.tackling.secondsObserved, s.tackling.measuredSessions]];
}
function compactEvidence(evidence: Evidence[]) {
  return {
    format: 'chronicle-table-v1',
    columns,
    legend: 'Cada fila sigue las columnas evidence. current y baseline siguen sample; goals, assists, shots, saves y redCards siguen goalsAndAssists; passing y tackling siguen passing. null indica dato ausente, no cero. Para citar, usa el id de la fila evidence.',
    evidence: evidence.map(e => [e.id, e.player, e.scope, e.position, compactSummary(e.current), compactSummary(e.baseline),e.historicalOnly ?? null,e.comparisonWith ?? null]),
  };
}
export const chronicleModel = '@cf/meta/llama-3.3-70b-instruct-fp8-fast';
export class ChronicleProviderError extends Error {
  readonly kind: 'paused' | 'quota' | 'capacity' | 'model_unavailable' | 'unavailable' | 'invalid' | 'input_too_large';
  constructor(kind: ChronicleProviderError['kind']) {
    super(`Chronicle model: ${kind}`);
    this.kind = kind;
  }
}
const schema = {
  type: 'object', additionalProperties: false,
  properties: {
    headline: { type: 'string', minLength: 1, maxLength: 140 },
    alternateHeadline: { type: ['string','null'], minLength: 1, maxLength: 140 },
    observations: { type: 'array', minItems: 1, maxItems: 8, items: { type: 'object', additionalProperties: false,
      properties: {
        scope: { type: 'string', enum: Object.keys(chronicleScopeLabels) },
        text: { type: 'string', minLength: 1, maxLength: 650 },
        alternateText: { type: ['string','null'], minLength: 1, maxLength: 220 },
        evidenceIds: { type: 'array', minItems: 1, maxItems: 8, items: { type: 'string', pattern: '^E[1-9][0-9]*$' } },
        goalEvidenceId: { type: ['string','null'], pattern: '^E[1-9][0-9]*$' },
        historyRef: { type: ['string','null'], pattern: '^E[1-9][0-9]*$' }, currentRef: { type: ['string','null'], pattern: '^E[1-9][0-9]*$' },
        comparisonMetric: { enum: ['passing','tackling',null] },
      },
      required: ['scope', 'text', 'evidenceIds'],
    } },
  },
  required: ['headline', 'observations'],
} as const;

export function workersAiChronicle(
  config: { accountId?: string; token?: string; mode?: string },
  fetcher: typeof fetch = fetch,
): Writer {
  return async ({editorBrief, evidence, editorialNotes, teamProgress, opponentContext,reviewedVideoFacts,reviewedPlayerFacts}) => {
    const {accountId, token, mode} = config;
    // Explicit opt-in; the deployment must use a dedicated Workers Free account.
    // The string is a local switch, not verification of the account's plan.
    if (mode !== 'workers-free' || !accountId || !/^[a-f0-9]{32}$/i.test(accountId) || !token) {
      throw new ChronicleProviderError('paused');
    }
    const responseSchema = reviewedVideoFacts?.length ? {...schema,properties:{...schema.properties,observations:{...schema.properties.observations,
      items:{...schema.properties.observations.items,properties:{...schema.properties.observations.items.properties,
        videoEvidenceId:{type:['string','null'],pattern:'^V[1-9][0-9]*$'}}}}}} : schema;
    const notes = editorialNotes ? { editorialPreferences: editorialNotes } : {};
    const serialize = (data: object, includeOpponents = true, playerFacts = reviewedPlayerFacts) => JSON.stringify({
      model: chronicleModel,
      messages: [
        { role: 'system', content: editorBrief },
        { role: 'user', content: JSON.stringify({ ...data, ...notes,...(reviewedVideoFacts?.length?{reviewedVideoFacts}:{}), ...(playerFacts?.length?{reviewedPlayerFacts:playerFacts}:{}), ...(teamProgress ? {teamProgress} : {}), ...(includeOpponents && opponentContext ? {opponentContext} : {}) }) },
      ],
      response_format: { type: 'json_schema', json_schema: { name: 'chronicle', schema:responseSchema } },
      temperature: 0.3, max_completion_tokens: 1600, stream: false, store: false,
      options: { rejectIfBusy: true },
    });
    const size = (body: string) => new TextEncoder().encode(body).length;
    let body = serialize({ evidence });
    // Preserve the familiar object form for small requests. Larger requests
    // use a lossless table, so validation still uses exactly the supplied IDs.
    if (size(body) > maxRequestBytes) body = serialize(compactEvidence(evidence));
    if (size(body) > maxRequestBytes && opponentContext) body = serialize(compactEvidence(evidence), false);
    if(size(body)>maxRequestBytes&&reviewedPlayerFacts?.length) body=serialize(compactEvidence(evidence),false,reviewedPlayerFacts.slice(0,12));
    if (size(body) > maxRequestBytes) throw new ChronicleProviderError('input_too_large');
    let response: Response;
    try {
      response = await fetcher(`https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/v1/chat/completions`, {
        method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
        body, signal: AbortSignal.timeout(20000), redirect: 'error',
      });
    } catch { throw new ChronicleProviderError('unavailable'); }
    const data = await response.json().catch(() => null);
    const codes = (Array.isArray(data?.errors) ? data.errors : [data?.error])
      .map((x: {code?: unknown} | null | undefined) => String(x?.code ?? ''));
    if (codes.includes('3036')) throw new ChronicleProviderError('quota');
    if (codes.includes('3040')) throw new ChronicleProviderError('capacity');
    if ([404,410].includes(response.status) || codes.includes('3042') || codes.includes('5028')) {
      throw new ChronicleProviderError('model_unavailable');
    }
    if (!response.ok || data?.success === false) throw new ChronicleProviderError('unavailable');
    const choices = data?.choices ?? data?.result?.choices;
    const choice = Array.isArray(choices) && choices.length === 1 ? choices[0] : null;
    const result = choice?.message?.content;
    if (choice?.finish_reason !== 'stop' || typeof result !== 'string' || result.length > 8000) {
      throw new ChronicleProviderError('invalid');
    }
    try { return JSON.parse(result); } catch { throw new ChronicleProviderError('invalid'); }
  };
}
