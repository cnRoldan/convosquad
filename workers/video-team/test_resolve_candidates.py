from unittest import TestCase
from resolve_candidates import resolve,WABI
from extract import stable_identity
import copy

class TwitchResolution(TestCase):
    def setUp(self):
        self.id='40000000-0000-0000-0000-000000000001'
        self.fixture={'clubId':WABI,'matchRowId':self.id,'matchId':'1','type':'friendlyMatch','rival':'Rival FC','playedAt':'2026-12-23T21:40:00Z','score':[1,0]}
        self.metadata={'clubId':WABI,'provider':'twitch','videoId':'123','createdAt':'2026-12-23T21:30:00Z','clubName':'Wabi Sabi','fixtures':[self.fixture]}
        self.cut={'leftTeam':'Rival FC','rightTeam':'Wabi Sabi','score':'0:1','stage':'full_time_candidate','startSecond':605,'endSecond':610,
         'metrics':[{'metric':'xg','left':0.0,'right':1.5,'observations':[{'second':606,'panel':'summary'},{'second':608,'panel':'summary'}]}]}
    def run_cut(self,c=None):
        return resolve(self.metadata,{'observations':[self.cut if c is None else c]})
    def test_exact_fixture_side_and_period(self):
        r=self.run_cut()
        self.assertEqual(r['state'],'review_ready')
        self.assertEqual(r['accepted'][0]['metrics']['xg']['team'],1.5)
        self.assertEqual(r['accepted'][0]['score'],[1,0])
        self.assertEqual(r['reviewRows'][0]['provider'],'twitch')
        self.assertEqual(r['reviewRows'][0]['team']['xg']['opponent'],0.0)
        h=self.run_cut(dict(self.cut,score='0:0',stage='half_time_candidate',startSecond=100,endSecond=110,
                          metrics=[dict(self.cut['metrics'][0],observations=[{'second':101,'panel':'summary'},{'second':102,'panel':'summary'}])]))
        self.assertEqual(h['accepted'][0]['stage'],'half_time')
    def test_reject_score_only_or_mismatched_club_or_score(self):
        for c in [dict(self.cut,leftTeam='Rival'),dict(self.cut,rightTeam='Different'),dict(self.cut,score='0:2')]:
            self.assertEqual(self.run_cut(c)['accepted'],[])
    def test_ambiguous_fixture_and_multiple_cuts(self):
        self.metadata['fixtures'].append(dict(self.fixture,matchRowId='40000000-0000-0000-0000-000000000002',matchId='2'))
        self.assertEqual(self.run_cut()['accepted'],[])
        self.metadata['fixtures'].pop()
        self.assertEqual(resolve(self.metadata,{'observations':[self.cut,self.cut]})['accepted'],[])
    def test_no_single_frame_or_unknown_metric(self):
        cut=copy.deepcopy(self.cut);cut['metrics'][0]['observations'].pop()
        self.assertEqual(self.run_cut(cut)['accepted'],[])
        cut=copy.deepcopy(self.cut);cut['metrics'][0]['metric']='ppda'
        self.assertEqual(self.run_cut(cut)['accepted'],[])
    def test_stable_names_require_two_frames(self):
        self.assertIsNone(stable_identity([('wabi','rival')]))
        self.assertIsNone(stable_identity([('wabi','rival'),('wabi','rival2')]))
        self.assertEqual(stable_identity([('wabi','rival'),('wabi','rival')]),('wabi','rival'))

    def test_scoreboard_only_half_final_and_exact_aliases(self):
        half={'kind':'half_time_scoreboard','leftTeam':'Rival FC','rightTeam':'Wabi Sabi','score':'0:0','stage':'half_time_candidate',
              'startSecond':100,'endSecond':104,'identitySeconds':[100,102],'metrics':[]}
        final={'kind':'final_scoreboard','leftTeam':'RVL','rightTeam':'WS','score':'0:1','stage':'full_time_candidate',
               'startSecond':605,'endSecond':610,'identitySeconds':[606,608],
               'minutesLeft':[],'minutesRight':[90],'minuteSeconds':[606,608],'metrics':[]}
        self.assertEqual(self.run_cut(final)['accepted'],[]) # no guessing abbreviations
        self.fixture['verifiedScoreboardAliases']={'club':'WS','rival':'RVL'}
        result=resolve(self.metadata,{'observations':[half,final]})
        self.assertEqual(len(result['accepted']),2)
        h,f=result['reviewRows']
        self.assertEqual(h['score'],[0,0]);self.assertEqual(h['team'],{})
        self.assertEqual(f['score'],[1,0]);self.assertEqual(f['team'],{})
        self.assertEqual(f['videoTimeline']['minutesFor'],[90])
        self.assertEqual(f['videoTimeline']['minutesAgainst'],[])
        self.assertNotIn('videoTimeline',self.run_cut(dict(final,minuteSeconds=[606]))['reviewRows'][0])
        self.assertNotIn('videoTimeline',self.run_cut(dict(final,minutesRight=[]))['reviewRows'][0])
        for bad in [dict(final,identitySeconds=[606]),dict(final,score='0:2'),dict(final,rightTeam='OTHER')]:
            self.assertEqual(self.run_cut(bad)['accepted'],[])
        merged=resolve(self.metadata,{'observations':[self.cut,final]})['reviewRows']
        self.assertEqual(len(merged),1);self.assertEqual(merged[0]['team']['xg']['team'],1.5)
        self.assertEqual(merged[0]['videoTimeline']['minutesFor'],[90])
