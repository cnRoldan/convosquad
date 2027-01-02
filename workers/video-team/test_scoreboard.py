from unittest import TestCase
from scoreboard import stable_scoreboards,minute_list,score_pair
import copy
class Scoreboards(TestCase):
    def test_two_frames_and_no_incomplete_timeline(self):
        f={'kind':'final_scoreboard','second':1901,'left':'bld','right':'ws','score':[4,2],
           'minutesLeft':[14,29,59,85],'minutesRight':[54,87]}
        d=dict(f,second=1902)
        self.assertEqual(stable_scoreboards([f]),[])
        r=stable_scoreboards([f,d])[0]
        self.assertEqual(r['minutesRight'],[54,87])
        self.assertNotIn('minutesRight',stable_scoreboards([f,dict(d,minutesRight=[54])])[0])
        self.assertNotIn('minutesRight',stable_scoreboards([f,dict(d,minutesRight=[54,88])])[0])
        self.assertEqual(stable_scoreboards([f,dict(f,second=1921)]),[])
    def test_minute_reading_requires_marks_and_full_count(self):
        self.assertEqual(minute_list("85' 14'   59' 29'",4),[14,29,59,85])
        self.assertIsNone(minute_list("85 14 59 29",4))
        self.assertIsNone(minute_list("85' 14' 29'",4))
        self.assertIsNone(minute_list("150'",1))
        self.assertEqual(score_pair('2 - 0'),(2,0))

    def test_compressed_synthetic_video_through_worker(self):
        import shutil, subprocess, tempfile
        from pathlib import Path
        from PIL import Image,ImageDraw,ImageFont
        from extract import analyze_all
        from resolve_candidates import resolve,WABI
        font='/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf'
        if not Path(font).is_file() or not all(shutil.which(x) for x in ('ffmpeg','ffprobe','tesseract')):
            self.skipTest('OCR/FFmpeg fixture tools not installed')
        def draw(d,xy,string,size,color):
            d.text(xy,string,font=ImageFont.truetype(font,size),fill=color,anchor='mm')
        with tempfile.TemporaryDirectory() as temp:
            path=Path(temp)
            im=Image.new('RGB',(1280,720),(43,53,67));d=ImageDraw.Draw(im)
            draw(d,(184,124),'CONTINUAR',23,'white')
            d.rectangle((760,39,1214,84),fill=(27,38,53))
            for loc,s,size in [((804,60),'45:00',16),((916,60),'RIVAL CLUB',13),((1057,60),'2-0',16),((1160,60),'WABI SABI',14)]:
                draw(d,loc,s,size,'white')
            im.save(path/'half.png')
            im=Image.new('RGB',(1280,720),(54,109,66));d=ImageDraw.Draw(im)
            d.rectangle((515,531,765,579),fill='black');draw(d,(640,554),'FINAL',19,'white')
            d.rectangle((384,593,892,650),fill='white')
            for loc,s,size in [((444,620),'RVL',22),((585,620),'4',33),((696,620),'2',33),((841,620),'WS',22)]:
                draw(d,loc,s,size,'black')
            d.rectangle((33,650,384,688),fill=(43,195,103));draw(d,(208,668),"85' 14'   59' 29'",19,'black')
            d.rectangle((894,650,1245,688),fill=(43,195,103));draw(d,(1068,668),"54' 87'",19,'black')
            im.save(path/'final.png')
            video=path/'test.mp4'
            subprocess.run(['ffmpeg','-v','error','-loop','1','-i',str(path/'half.png'),'-loop','1','-i',str(path/'final.png'),
                '-filter_complex','[0:v]trim=duration=4,setpts=PTS-STARTPTS[a];[1:v]trim=duration=4,setpts=PTS-STARTPTS[b];[a][b]concat=n=2:v=1:a=0',
                '-c:v','libx264','-pix_fmt','yuv420p','-t','8',str(video)],check=True,timeout=30)
            manifest={'clubId':WABI,'provider':'twitch','videoId':'999','createdAt':'2026-01-01T22:00:00Z','clubName':'Wabi Sabi',
              'fixtures':[{'clubId':WABI,'matchRowId':'40000000-0000-0000-0000-000000000001','matchId':'1','type':'friendlyMatch',
               'rival':'Rival Club','playedAt':'2026-01-01T22:00:05Z','score':[2,4],'verifiedScoreboardAliases':{'club':'WS','rival':'RVL'}}]}
            data=resolve(manifest,analyze_all(video))
            self.assertEqual(len(data['reviewRows']),2,data['pending'])
            h,f=data['reviewRows']
            self.assertEqual(h['score'],[0,2]);self.assertEqual(f['score'],[2,4])
            self.assertEqual(f['videoTimeline']['minutesFor'],[54,87])
            self.assertEqual(f['videoTimeline']['minutesAgainst'],[14,29,59,85])
            self.assertEqual(h['team'],{});self.assertEqual(f['team'],{})
