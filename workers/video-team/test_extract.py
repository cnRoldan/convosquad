from unittest import TestCase
from extract import consensus, key_for, number, panel_for

class TeamExtraction(TestCase):
    def test_decimals_and_missing(self):
        self.assertEqual(number('2,13','xg'), 2.13)
        self.assertIsNone(number('213','xg'))
        self.assertIsNone(number('','interceptions'))
        self.assertEqual(number('0','interceptions'), 0)
        self.assertIsNone(number('105','possession_pct'))

    def test_panels_do_not_require_a_sequence(self):
        self.assertEqual(panel_for({'pases totales','total de pases'}),'passing')
        self.assertEqual(panel_for({'defensa general','entradas normales'}),'defense')
        self.assertIsNone(panel_for({'inicializando estadisticas'}))
        self.assertEqual(key_for('tiros','summary'),'shots')
        self.assertNotEqual(key_for('entradas con exito','summary'),key_for('entradas normales ganadas','defense'))

    def test_consensus_with_missing_or_conflicting_frames(self):
        p={'metric':'xg','left':2.13,'right':.20,'second':9,'panel':'summary'}
        q=dict(p,second=10)
        self.assertEqual(consensus([p])[0],[])
        self.assertEqual(consensus([q,p])[0][0]['left'],2.13)
        self.assertEqual(consensus([p,q,dict(p,second=12,right=.22)]),([],['xg']))

    def test_candidate_clocks_and_disjoint_same_scores(self):
        from extract import group_screen_runs, stage_for_clock
        self.assertEqual(stage_for_clock('46:05'), 'half_time_candidate')
        self.assertEqual(stage_for_clock('91:37'), 'full_time_candidate')
        self.assertIsNone(stage_for_clock('23:20'))
        readings = [(5,'46:05','0:0'),(6,'46:05','0:0'),
                    (43,'46:05','0:0'),(44,'46:05','0:0'),
                    (45,'91:37','1:0'),(46,'91:37','1:0')]
        self.assertEqual([len(g) for g in group_screen_runs(readings)],[2,2,2])
