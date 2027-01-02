import { t, useLanguage } from '@/features/i18n/runtime';
import { PrivatePhoneField } from '@/features/call-ups/private-phone-field';
import { useFocusEffect } from 'expo-router';
import { useCallback, useState, type ReactNode } from 'react';
import { Body, Button, Field, Message } from '@/components/ui';
import { IconButton } from '@/components/icon-button';
import { Text, View } from 'react-native';
import { ReorderButtons } from '@/components/reorder-buttons';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { useAuth } from '@/features/auth/auth-context';
import { useClub } from '@/features/clubs/club-context';
import { moveItem } from '@/features/players/categories';
import { backendErrorMessage } from '@/lib/backend-result';
import { saveAidWithContact, deleteAid, reorderAids } from './service';
import { PhoneContact } from './phone-contact';
import { normalizePhone } from './phone';
import { CompactPanel } from './compact-panel';
import { colors } from '@/theme';
import type { Tables } from '@/types/database';
import { IncludeRosterGuest } from './include-roster-guest';
import { GuestAvailability, type GuestVoteMode } from './guest-availability';
export function AidsSection({ callUpId, localDate, aids, contacts, loading, refreshing, votesLoading, contactDisabled, editable, voteMode, votes, availableOnly, onSaved }: {
  callUpId: string; localDate: string; aids: Tables<'call_up_aids'>[]; contacts: { aid_id: string | null; phone: string }[];
  loading: boolean; refreshing: boolean; votesLoading: boolean; contactDisabled: boolean; editable: boolean; voteMode: GuestVoteMode; votes: ReadonlySet<string>;
  availableOnly: boolean; onSaved: () => void;
}) {
  useLanguage();
  const { isDemo } = useAuth(); const { activeClub, currentMembership } = useClub(); const clubId = activeClub?.id;
  const admin = currentMembership?.role === 'admin';
  const visibleAids = availableOnly ? aids.filter(aid => votes.has(aid.id)) : aids;
  const [text, setText] = useState(''); const [busy, setBusy] = useState(false); const [message, setMessage] = useState('');
  const [phone, setPhone] = useState('');
  const [expanded, setExpanded] = useState(false);
  useFocusEffect(useCallback(() => { setExpanded(false); }, []));
  const [deleting, setDeleting] = useState<string | null>(null);
  async function mutate(action: () => Promise<unknown>) {
    if (!editable || !clubId || isDemo || busy) return false;
    setBusy(true); setMessage('');
    try { await action(); onSaved(); setDeleting(null); return true; }
    catch (error) { setMessage(backendErrorMessage(error)); return false; }
    finally { setBusy(false); }
  }
  function save(body: string, phoneValue: string, id?: string) {
    if (!clubId) return;
    if (!body.trim() || body.trim().length > 500) return setMessage("Introduce una anotación de hasta 500 caracteres.");
    let normalized: string | null;
    try { normalized = normalizePhone(phoneValue); } catch (error) { setMessage((error as Error).message); return; }
    void mutate(() => saveAidWithContact(callUpId, body.trim(), normalized, id)).then(saved => { if (saved && !id) { setText(''); setPhone(''); } });
  }
  function move(id: string, direction: -1 | 1) {
    const ids = moveItem(aids.map(row => row.id), id, direction);
    if (ids) void mutate(() => reorderAids(callUpId, ids));
  }
  return <CompactPanel title={t("AYUDAS ({{v0}})", { v0: visibleAids.length })} expanded={expanded} onToggle={() => setExpanded(value => !value)} subtle>
    {loading ? <Body>{t("Cargando ayudas…")}</Body> : null}
    {message ? <Message error>{message}</Message> : null}
    {visibleAids.map(aid => {
      const index = aids.indexOf(aid);
      const phone = contacts.find(contact => contact.aid_id === aid.id)?.phone ?? '';
      return <AidRow key={`${aid.id}:${aid.body}:${phone}`} aid={aid} phone={phone} captain={admin}
        ordinal={index + 1} editable={editable} disabled={busy || isDemo || refreshing || contactDisabled}
        first={index === 0} last={index === aids.length - 1} save={(body, phoneValue) => save(body, phoneValue, aid.id)}
        remove={() => setDeleting(aid.id)} move={direction => move(aid.id, direction)}
        availability={<GuestAvailability callUpId={callUpId} localDate={localDate} kind="aid" entryId={aid.id}
          name={t('ayuda {{v0}}', { v0: index + 1 })} available={votes.has(aid.id)} mode={voteMode} disabled={refreshing || votesLoading || busy} onSaved={onSaved} />} />;
    })}
    {!loading && !visibleAids.length ? <Body>{t("Esta convocatoria no tiene ayudas.")}</Body> : null}
    {voteMode === 'editable' && !availableOnly && clubId ? <IncludeRosterGuest clubId={clubId} callUpId={callUpId} kind="aid"
      includedIds={aids.map(aid => aid.lineup_guest_id)} onSaved={onSaved} /> : null}
    {editable && !availableOnly ? <View style={{ gap: 12 }}><Field label={t("Nueva ayuda")} value={text} onChangeText={setText} maxLength={500} multiline editable={!busy} /><PrivatePhoneField label={t("Teléfono de la ayuda (solo capitanes, opcional)")} value={phone} onChangeText={setPhone} keyboardType="phone-pad" maxLength={30} editable={!busy} /><Button label={t("Añadir ayuda")} disabled={busy || isDemo || refreshing} onPress={() => save(text, phone)} /></View> : null}
    <ConfirmDialog visible={Boolean(deleting)} title={t("Eliminar anotación")} description={t("Se eliminará únicamente esta ayuda de la convocatoria seleccionada.")} busy={busy} onCancel={() => setDeleting(null)} onConfirm={() => { if (deleting) void mutate(() => deleteAid(deleting, callUpId)); }} />
  </CompactPanel>;
}
function AidRow({ aid, phone, captain, ordinal, editable, disabled, first, last, save, remove, move, availability }: { aid: Tables<'call_up_aids'>; phone: string; captain: boolean; ordinal: number; editable: boolean; disabled: boolean; first: boolean; last: boolean; save: (body: string, phone: string) => void; remove: () => void; move: (direction: -1 | 1) => void; availability: ReactNode }) {
  useLanguage();
  const [body, setBody] = useState(aid.body);
  const [phoneValue, setPhoneValue] = useState(phone);
  return <View style={{ paddingVertical: 8, gap: 6, borderTopWidth: 1, borderColor: colors.border }}>
    {editable ? <><Field label={t("Texto de ayuda {{v0}}", { v0: ordinal })} value={body} onChangeText={setBody} maxLength={500} multiline editable={!disabled} /><View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 4 }}><ReorderButtons label={t("ayuda {{v0}}", { v0: ordinal })} first={first} last={last} disabled={disabled} move={move} /><IconButton icon="save" label={t("Guardar ayuda {{v0}}", { v0: ordinal })} disabled={disabled} onPress={() => save(body, phoneValue)} /><IconButton icon="trash" label={t("Eliminar ayuda {{v0}}", { v0: ordinal })} danger disabled={disabled} onPress={remove} />{availability}</View></> : <Text style={{ color: colors.muted, fontSize: 13, lineHeight: 20 }}>{ordinal}. {aid.body}</Text>}
    {!editable ? availability : null}
    {captain ? <PhoneContact phone={phoneValue} label={t("ayuda {{v0}}", { v0: ordinal })} editable={editable && !disabled} onChange={setPhoneValue} /> : null}
  </View>;
}
