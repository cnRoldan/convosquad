import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { asUser, createTestDatabase } from '../../scripts/database-test-utils.mjs';

const [owner, teammate, outsider] = [1,2,3].map(n => `ac000000-0000-4000-8000-${String(n).padStart(12,'0')}`);
const jpeg = '/9j/2Q==';
const replacement = '/9j/AAD/2Q==';
let db, club;
const query = (user, sql, args = []) => asUser(db, user, tx => tx.query(sql, args));
const write = (viewer, user, photo) => query(viewer, 'insert into public.profile_avatars(user_id,jpeg_base64) values($1,$2) on conflict(user_id) do update set jpeg_base64=excluded.jpeg_base64 returning *', [user,photo]);
const read = async (viewer, user) => (await query(viewer, 'select jpeg_base64 from public.profile_avatars where user_id=$1', [user])).rows.map(row => row.jpeg_base64);
before(async () => {
  db = await createTestDatabase();
  for (const [i,id] of [owner,teammate,outsider].entries()) await db.query('insert into auth.users(id,raw_user_meta_data) values($1,$2)', [id, { username: `AvatarFixture_${i}` }]);
  club = (await query(teammate, "select id from public.create_club('Profile avatar fixture')")).rows[0].id;
  await db.query("insert into public.club_members(club_id,user_id,role) values($1,$2,'player')",[club,owner]);
});
after(async () => await db?.close());

test('profile avatars are private to the owner and active teammates, even for guessed user IDs', async () => {
  await write(owner, owner, jpeg);
  assert.deepEqual(await read(owner,owner), [jpeg]);
  assert.deepEqual(await read(teammate,owner), [jpeg]);
  assert.deepEqual(await read(outsider,owner), []);
  await assert.rejects(asUser(db,null,tx=>tx.query('select * from public.profile_avatars'),'anon'), { code:'42501' });
  await db.query('update public.club_members set is_active=false where user_id=$1 and club_id=$2',[owner,club]);
  assert.deepEqual(await read(teammate,owner), []);
  assert.deepEqual(await read(owner,owner), [jpeg]);
  await db.query('update public.club_members set is_active=true where user_id=$1 and club_id=$2',[owner,club]);
});

test('only the owner can insert, replace or remove the bounded JPEG', async () => {
  await assert.rejects(write(teammate,owner,replacement), { code:'42501' });
  await assert.rejects(query(owner,'update public.profile_avatars set user_id=$1 where user_id=$2',[outsider,owner]), {code:'42501'});
  assert.equal((await query(teammate,'update public.profile_avatars set jpeg_base64=$1 where user_id=$2 returning *',[replacement,owner])).rows.length,0);
  assert.equal((await query(teammate,'delete from public.profile_avatars where user_id=$1 returning *',[owner])).rows.length,0);
  await assert.rejects(write(owner,owner,'data:image/svg+xml,something'), {code:'23514'});
  await assert.rejects(write(owner,owner,'/9j/'+'A'.repeat(32768)), {code:'23514'});
  await write(owner,owner,replacement);
  assert.deepEqual(await read(teammate,owner),[replacement]);
  await query(owner,'delete from public.profile_avatars where user_id=$1',[owner]);
  assert.deepEqual(await read(teammate,owner),[]);
});

test('detail is bounded, visible only to shared-club users and invalidated by legacy thumbnail writes', async()=>{
  const detail='/9j/AAAAAA==';
  const saveDetail=(viewer,user,thumb,large)=>query(viewer,'insert into public.profile_avatars(user_id,jpeg_base64,detail_jpeg_base64) values($1,$2,$3) on conflict(user_id) do update set jpeg_base64=excluded.jpeg_base64,detail_jpeg_base64=excluded.detail_jpeg_base64',[user,thumb,large]);
  const readDetail=async(viewer)=>(await query(viewer,'select detail_jpeg_base64 from public.profile_avatars where user_id=$1',[owner])).rows.map(row=>row.detail_jpeg_base64);
  await saveDetail(owner,owner,jpeg,detail);
  assert.deepEqual(await readDetail(teammate),[detail]);
  assert.deepEqual(await readDetail(outsider),[]);
  await assert.rejects(saveDetail(teammate,owner,jpeg,detail),{code:'42501'});
  await assert.rejects(saveDetail(owner,owner,jpeg,'data:image/svg+xml,test'),{code:'23514'});
  await assert.rejects(saveDetail(owner,owner,jpeg,'/9j/'+'A'.repeat(393216)),{code:'23514'});
  await write(owner,owner,replacement);
  assert.deepEqual(await readDetail(teammate),[null]);
  await saveDetail(owner,owner,replacement,detail);
  assert.deepEqual(await readDetail(teammate),[detail]);
  await db.query('update public.club_members set is_active=false where user_id=$1 and club_id=$2',[owner,club]);
  assert.deepEqual(await readDetail(teammate),[]);
  await db.query('update public.club_members set is_active=true where user_id=$1 and club_id=$2',[owner,club]);
  await query(owner,'delete from public.profile_avatars where user_id=$1',[owner]);
  assert.deepEqual(await readDetail(teammate),[]);
});

test('existing account deletion deletes its avatar without touching other accounts', async () => {
  await write(owner,owner,jpeg);
  await write(teammate,teammate,jpeg);
  await asUser(db,owner,async tx => {
    await tx.query("select set_config('request.jwt.claims',$1,true)",[JSON.stringify({sub:owner,amr:[{method:'password',timestamp:Math.floor(Date.now()/1000)}]})]);
    await tx.query("select public.delete_my_account('AvatarFixture_0')");
  });
  assert.deepEqual((await db.query('select user_id from public.profile_avatars')).rows,[{user_id:teammate}]);
});
