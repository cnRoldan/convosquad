import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rankingAvatarAccounts } from '../src/features/competitions/ranking-avatars.ts';

const row = (id, eaId, userId, clubId='club') => ({ id, clubId, eaId, userId });
const ea = (player_id, name) => ({ player_id, name });

test('rankings resolve only unique exact EA names against current linked roster, never numeric or local IDs', () => {
  const roster = [row('local-A','EA-A','user-A'), row('local-B','EA_B','user-B'), row('local-C','Guest',null), row('local-D','Foreign','other-user','other')];
  const result = rankingAvatarAccounts('club', roster, [
    ea('1',' ea-a '), ea('2','EA_B'), ea('3','Guest'), ea('4','Foreign'), ea('5','EA B'), ea('local-B','Other'), ea('user-A','-'),
  ], ['local-B','local-D','local-C']);
  assert.deepEqual([...result.ea], [['1','user-A'],['2','user-B']]);
  assert.deepEqual([...result.local], [['local-B','user-B']]);
  assert.deepEqual(result.userIds, ['user-A','user-B']);
});

test('rejects duplicate EA names, conflicting names for an EA ID and ambiguous roster names', () => {
  const roster = [row('A','A','a'),row('B','B','b'),row('B2',' b ',null),row('C','C','c'),row('D','D','d')];
  const result = rankingAvatarAccounts('club', roster, [
    ea('1','A'), ea('2','a'), ea('3','B'), ea('4','C'), ea('4','D'), ea('5','-'),
  ], []);
  assert.equal(result.ea.size,0);
  assert.deepEqual(result.userIds, []);
});

test('allows repeated identical identity in general and goalkeeper tables but fetches one thumbnail per user',()=>{
  const roster = [row('keeper-card','Keeper','keeper')];
  const result = rankingAvatarAccounts('club',roster,[ea('ea-keeper','Keeper'),ea('ea-keeper','keeper')],['keeper-card']);
  assert.equal(result.ea.get('ea-keeper'),'keeper');
  assert.equal(result.local.get('keeper-card'),'keeper');
  assert.deepEqual(result.userIds,['keeper']);
  assert.deepEqual(rankingAvatarAccounts(undefined,roster,[ea('ea-keeper','Keeper')],['keeper-card']).userIds,[]);
});
