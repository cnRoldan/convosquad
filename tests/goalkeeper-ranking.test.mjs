import test from 'node:test';
import assert from 'node:assert/strict';
import {rankGoalkeepers,savesPerMatch} from '../src/features/competitions/goalkeeper-ranking.ts';

test('keepers are sorted by saves per keeper appearance, not total saves or clean sheets',()=>{
 const rows = [
  {name:'Alex',keeper_matches:39,saves:125,clean_sheets:13},
  {name:'Obsidian',keeper_matches:23,saves:48,clean_sheets:10},
  {name:'Lechuga',keeper_matches:11,saves:18,clean_sheets:2},
  {name:'Francis',keeper_matches:5,saves:16,clean_sheets:1},
  {name:'Selu',keeper_matches:2,saves:5,clean_sheets:0},
  {name:'Juanma',keeper_matches:1,saves:1,clean_sheets:0},
 ];
 const ranked=rankGoalkeepers(rows);
 assert.deepEqual(ranked.map(r=>r.name),['Alex','Francis','Selu','Obsidian','Lechuga','Juanma']);
 assert.deepEqual(ranked.map(r=>r.savesPerMatch.toFixed(2)),['3.21','3.20','2.50','2.09','1.64','1.00']);
 assert.equal(rows[1].name,'Obsidian');
});

test('missing saves or zero matches remain unknown and sort below a genuine zero',()=>{
 assert.equal(savesPerMatch({keeper_matches:0,saves:10}),null);
 assert.equal(savesPerMatch({keeper_matches:3,saves:null}),null);
 assert.equal(savesPerMatch({keeper_matches:3,saves:0}),0);
 const rows=rankGoalkeepers([{name:'Unknown',keeper_matches:3,saves:null},{name:'Zero',keeper_matches:3,saves:0}]);
 assert.equal(rows[0].name,'Zero');
});

test('equal average sorts the higher appearance count first',()=>{
 const rows=rankGoalkeepers([{name:'Short',keeper_matches:1,saves:2},{name:'Long',keeper_matches:10,saves:20}]);
 assert.equal(rows[0].name,'Long');
});