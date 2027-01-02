import { requireSupabase } from '@/lib/supabase';
import { unwrap } from '@/lib/backend-result';
import type { RosterCategory } from '@/features/players/categories';
export async function listTrials(clubId: string, all = false, includePrivateNotes = false) {
  let query = requireSupabase().from('club_trials').select('*').eq('club_id', clubId).order('sort_order').order('id');
  if (!all) query = query.eq('status', 'active');
  const trials = unwrap(await query);
  if (!includePrivateNotes) return trials;
  const notes = unwrap(await requireSupabase().from('club_trial_notes').select('trial_id,notes').eq('club_id', clubId));
  return trials.map(trial => ({ ...trial, notes: notes.find(note => note.trial_id === trial.id)?.notes ?? null }));
}
export async function saveTrial(clubId: string, input: { name: string; notes: string | null; phone: string | null; scheduledOn: string | null }, id?: string) {
  return unwrap(await requireSupabase().rpc('save_scheduled_club_trial', {
    p_club_id: clubId, p_name: input.name,
    ...(input.notes ? { p_notes: input.notes } : {}),
    ...(input.phone ? { p_phone: input.phone } : {}),
    ...(id ? { p_trial_id: id } : {}),
    ...(input.scheduledOn ? { p_scheduled_on: input.scheduledOn } : {}),
  }).single());
}
export async function withdrawTrial(id: string) { return unwrap(await requireSupabase().rpc('withdraw_trial', { p_trial_id: id }).single()); }
export async function promoteTrial(id: string, category: RosterCategory, existingId?: string) {
  return unwrap(await requireSupabase().rpc('promote_trial', { p_trial_id: id, p_category: category, ...(existingId ? { p_existing_player_id: existingId } : {}) }).single());
}
export async function reorderTrials(clubId: string, ids: string[]) {
  const { error } = await requireSupabase().rpc('reorder_trials', { p_club_id: clubId, p_ids: ids }); if (error) throw error;
}

export async function listTrialContacts(clubId: string) {
  return unwrap(await requireSupabase().from('club_trial_contacts').select('trial_id,phone').eq('club_id', clubId));
}

export type TrialHistory = { premium: boolean; total: number; entries: (import('@/types/database').Tables<'club_trials'> & { notes: string | null })[]; hasMore: boolean };
export async function listTrialHistory(clubId: string, offset = 0): Promise<TrialHistory> {
  return unwrap(await requireSupabase().rpc('read_trial_history', { p_club_id: clubId, p_offset: offset })) as unknown as TrialHistory;
}

export async function deleteTrialHistory(id: string) {
  const { error } = await requireSupabase().rpc('delete_trial_history', { p_trial_id: id });
  if (error) throw error;
}

export async function syncTrialToCallUp(callUpId: string, trialId: string) {
  return unwrap(await requireSupabase().rpc('sync_call_up_trial_from_roster', { p_call_up_id: callUpId, p_trial_id: trialId }).single());
}

export function trialErrorMessage(error: unknown) {
  const code = typeof error === 'object' && error !== null && 'code' in error ? error.code : null;
  if (code === 'P0043') return 'El historial gratuito ya contiene 6 pruebas. Elimina una para archivar esta prueba.';
  return backendMessage(error);
}

function backendMessage(error: unknown) {
  if (error instanceof Error && error.message) return error.message;
  return 'No se pudo completar la operación con la prueba.';
}

export async function addCallUpTrial(callUpId: string, name: string, notes: string | null) {
  return unwrap(await requireSupabase().rpc('add_call_up_trial', { p_call_up_id: callUpId, p_name: name, ...(notes ? { p_notes: notes } : {}) }));
}

export async function addCallUpTrialWithContact(callUpId: string, name: string, phone: string | null) {
  return unwrap(await requireSupabase().rpc('add_call_up_trial_with_contact', { p_call_up_id: callUpId, p_name: name, ...(phone ? { p_phone: phone } : {}) }));
}
export async function removeCallUpTrial(trialId: string) {
  const { error } = await requireSupabase().rpc('remove_call_up_trial', { p_trial_id: trialId });
  if (error) throw error;
}

export async function includeRosterTrial(callUpId: string, trialId: string) {
  const { error } = await requireSupabase().rpc('include_roster_trial_in_call_up', { p_call_up_id: callUpId, p_trial_id: trialId });
  if (error) throw error;
}
