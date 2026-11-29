import assert from 'node:assert/strict';
import { test } from 'node:test';
import { asUser, createTestDatabase } from '../../scripts/database-test-utils.mjs';

test('a member can read active captains of the current club but cannot read other clubs or change roles', async () => {
  const ids = Array.from({ length: 4 }, (_, i) => `83000000-0000-4000-8000-${String(i + 11).padStart(12, '0')}`);
  const [owner, captain, member, outsider] = ids;
  const db = await createTestDatabase();
  const query = (user, sql, args = []) => asUser(db, user, tx => tx.query(sql, args));
  try {
    for (const [index, id] of ids.entries()) await db.query('insert into auth.users(id,raw_user_meta_data) values ($1,$2)', [id,{ username: `Directory_${index}` }]);
    const create = async (user, name) => (await query(user, 'select * from public.create_club($1)', [name])).rows[0];
    const club = await create(owner, 'Current club');
    const other = await create(outsider, 'Other club');
    await db.query("insert into public.club_members(club_id,user_id,role) values($1,$2,'admin'),($1,$3,'player')", [club.id,captain,member]);
    const sql = `select p.username from public.club_members m
      join public.profiles p on p.id=m.user_id where m.club_id=$1 and m.is_active and m.role='admin' order by p.username`;
    assert.deepEqual((await query(member,sql,[club.id])).rows.map(row=>row.username),['Directory_0','Directory_1']);
    assert.deepEqual((await query(member,sql,[other.id])).rows,[]);
    assert.deepEqual((await query(outsider,sql,[club.id])).rows,[]);
    await assert.rejects(query(member,"select * from public.set_club_member($1,$2,'admin',true)",[club.id,member]),{code:'42501'});
  } finally { await db.close(); }
});
