import { requireSupabase } from '@/lib/supabase';
import { unwrap } from '@/lib/backend-result';
import { latestRatingCalls } from './window';

export type RatingChoice = '' | 'not_selected' | `${number}`;
export type RatingLineup = { published: boolean; entryIds: string[] };
export async function readRatingLineup(callId: string): Promise<RatingLineup> {
  return unwrap(await requireSupabase().rpc('read_rating_lineup', { p_call_id: callId })) as unknown as RatingLineup;
}
export type RatingChange = { entry_id: string; score?: number; not_selected?: boolean; clear?: boolean; expected_updated_at: string | null };
export async function listRatings(callId: string) {
  return unwrap(await requireSupabase().rpc('read_my_player_ratings', { p_call_up_id: callId }));
}
export async function listRatingAverages(callId: string) {
  return unwrap(await requireSupabase().rpc('read_call_up_rating_averages', { p_call_up_id: callId }));
}
export async function saveRatings(callId: string, changes: RatingChange[]) {
  return unwrap(await requireSupabase().rpc('save_my_player_ratings', { p_call_up_id: callId, p_ratings: changes }));
}
export async function listRatingCalls(clubId: string) {
  const calls = unwrap(await requireSupabase().rpc('list_rating_call_ups', { p_club_id: clubId }));
  const eligible = latestRatingCalls(calls, Date.now());
  const candidate = eligible[0];
  if (!candidate) return eligible;
  // Also protect the preview and clients while the server migration is pending.
  const lineup = await readRatingLineup(candidate.id);
  return lineup.published ? eligible : [];
}
export async function getPerformance(clubId: string, period: '7d' | '1m' | '3m') {
  return unwrap(await requireSupabase().rpc('get_player_performance', { p_club_id: clubId, p_period: period }));
}
export async function getRatingHistory(clubId: string, playerId: string) {
  return unwrap(await requireSupabase().rpc('get_player_rating_history', { p_club_id: clubId, p_player_id: playerId }));
}
export async function getCallUpPlayerTotals(clubId: string) {
  return unwrap(await requireSupabase().rpc('get_call_up_player_totals', { p_club_id: clubId }));
}
export function ratingError(error: unknown) {
  const code = typeof error === 'object' && error !== null && 'code' in error ? error.code : null;
  if (code === 'P0041') return 'Solo puedes valorar la última convocatoria finalizada durante las 24 horas siguientes a su finalización.';
  if (code === '40001') return 'Tu valoración ha cambiado en otra sesión. Recarga antes de guardar.';
  if (code === '42501') return 'Solo los capitanes de este club pueden gestionar las valoraciones.';
  return 'No se pudieron guardar las valoraciones. Revisa los datos y vuelve a intentarlo.';
}
