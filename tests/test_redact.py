"""Integration tests use a disposable loopback server and synthetic content."""
import json, hashlib, tempfile, threading, unittest, time, shutil, sys, re
from pathlib import Path
from urllib import request,error
import numpy as np
ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT))
import server
import engine as e
SAMPLE=ROOT/'samples/Customers.mp4'
def noop(*a): pass
def mask(**updates):
    return dict({'id':'a','points':[[0,20,10,90,40],[10,80,30,80,30]],'kind':'Manual','start':0,'end':11,'color':'#080808','style':'solid','pad':4,'enabled':True},**updates)

class Core(unittest.TestCase):
    m=dict(frames=12,w=240,h=120)
    def test_interpolation_and_clipping(self):
        self.assertEqual(e.bounds(mask(),5,self.m),(46,16,139,59))
        self.assertEqual(e.bounds(mask(),11,self.m),(76,26,164,64))
        self.assertEqual(e.bounds(mask(points=[[1,0,0,240,120]]),0,self.m),(0,0,240,120))
    def test_invalid_edits(self):
        for bad in [mask(start=-1),mask(end=12),mask(points=[]),mask(points=[[0,1,1,99,99],[0,2,2,3,4]]),mask(style='remove'),mask(color='#ffee'),mask(pad=-5)]:
            with self.assertRaises(ValueError):e.validate([bad],self.m)
        with self.assertRaises(ValueError):e.validate([mask(),mask()],self.m)
    def test_blur_and_mask_timing(self):
        arr=np.random.default_rng(0).integers(0,255,(120,240,3),dtype=np.uint8)
        t=mask(style='blur',start=3,end=6)
        for n in [0,7]: self.assertTrue(np.array_equal(arr,e.render_pixels(arr,[t],n,self.m)))
        pic=e.render_pixels(arr,[t],5,self.m)
        self.assertTrue(np.array_equal(arr[:10],pic[:10]))
        self.assertLess(pic[20:56,54:130].std(),arr[20:56,54:130].std()/3)
    def test_split_email_tokens(self):
        parts=['<','nora','.','ellis','@','example','.','org','>']
        line=[(t,10*i,10,10*i+9,19,90) for i,t in enumerate(parts)]
        hits=list(e._matches([line],[],200,100))
        self.assertEqual(len(hits),1)
        self.assertEqual(hits[0][1],'nora.ellis@example.org')
        self.assertEqual(hits[0][2],[10,10,69,9])
        self.assertLess(hits[0][-1],65)
        line[5:]=[(t,x+90,y,r+90,b,c) for t,x,y,r,b,c in line[5:]]
        self.assertFalse(list(e._matches([line],[],200,100)))
        self.assertFalse(list(e._matches([[('www.example.com',1,1,110,15,90)]],[],200,100)))

    def test_compact_sender_headers(self):
        for tag,dark in [(14,False),(12,True)]:
            with self.subTest(tag=tag),tempfile.TemporaryDirectory() as tmp:
                d=Path(tmp)
                shutil.copy(ROOT/f'tests/header{tag}.mp4',d/'upload')
                m=e.prepare(d,noop)
                tracks=e.scan(d/'clip.mp4',m,[],6,noop)
                self.assertTrue(any(t['kind']=='Email' for t in tracks))
                e.validate(tracks,m)
                report=e.export(d,m,tracks,[],False,True,noop)
                self.assertFalse(report['flaggedFrames'])
                self.assertFalse(report['ocrFindings'])
                # Independent of what OCR found, check the actual source glyphs.
                for (i,source),(_,dest) in zip(e.frames(d/'clip.mp4',m),e.frames(d/'export.mp4',m)):
                    roi=np.s_[262:278,398:566]
                    ink=source[roi]>100 if dark else source[roi]<190
                    self.assertGreater(ink.sum(),150)
                    self.assertFalse((dest[roi][ink]>52).any(),f'Exposed text in header {tag}, frame {i}')

    def test_dark_mode_and_phrases(self):
        first=next(e.frames(SAMPLE,dict(frames=120,w=1280,h=720)))[1]
        for f in [first,255-first]:
            hits=e.recognize(f,['maya park'])
            self.assertIn(('Custom','maya park'),[p[:2] for p in hits])
            self.assertTrue(any(k=='Email' for k,*_ in hits))
    def test_follow_and_loss(self):
        m=dict(frames=120,w=1280,h=720)
        p=mask(points=[[0,319,235,132,46]],end=119)
        tr=e.follow(SAMPLE,m,p,0,noop)
        self.assertGreater(len(tr['points']),25)
        self.assertLess(abs(e.bounds(tr,119,m)[1]-(235-132-4)),8)
        with self.assertRaises(ValueError): e.follow(SAMPLE,m,mask(points=[[0,0,620,80,40]],end=119),0,noop)
    def test_malformed_and_long_inputs(self):
        with tempfile.TemporaryDirectory() as tmp:
            folder=Path(tmp);path=folder/'upload'
            path.write_bytes(b'Invalid')
            with self.assertRaises(ValueError): e.prepare(folder,noop)
            e.run(e.FF+['-f','lavfi','-i','color=c=black:size=100x100:duration=121:rate=1','-c:v','libx264','-f','mp4',path])
            with self.assertRaises(ValueError):e.prepare(folder,noop)
    def test_varying_formats(self):
        for fmt,codec in [('webm','libvpx-vp9'),('mov','libx264'),('matroska','libx264'),('avi','mpeg4')]:
            with self.subTest(fmt),tempfile.TemporaryDirectory() as tmp:
                folder=Path(tmp)
                e.run(e.FF+['-f','lavfi','-i','testsrc2=size=192x320:duration=0.5:rate=30','-c:v',codec,'-f',fmt,folder/'upload'])
                m=e.prepare(folder,noop)
                self.assertEqual((m['w'],m['h'],m['frames']),(192,320,12))
    def test_every_frame_finds_uncovered_sample(self):
        # A deliberately misplaced manual mask leaves the emails visible.
        with tempfile.TemporaryDirectory() as tmp:
            folder=Path(tmp)
            e.run(e.FF+['-i',SAMPLE,'-frames:v','6','-c:v','libx264','-f','mp4',folder/'upload'])
            m=e.prepare(folder,noop)
            tr=mask(end=5,points=[[0,20,20,60,40]])
            r=e.export(folder,m,[tr],['Nora Ellis'],False,'all',noop)
            self.assertEqual(r['ocrSampleFrames'],6)
            self.assertTrue(any(i['type']=='Email' for i in r['ocrFindings']))
            self.assertNotIn('Nora',json.dumps(r))
            self.assertNotIn('example.com',json.dumps(r))

    def test_audit_rejects_missing_mask(self):
        self.assertTrue(e.audit(SAMPLE,dict(w=1280,h=720,frames=120),[mask()],noop)['flaggedFrames'])
    def test_audio_and_metadata(self):
        with tempfile.TemporaryDirectory() as tmp:
            folder=Path(tmp)
            e.run(e.FF+['-f','lavfi','-i','testsrc2=size=240x120:duration=0.5:rate=24','-f','lavfi','-i','anullsrc=sample_rate=44100:duration=0.5','-c:v','libx264','-metadata','title=PRIVATE-TEST','-c:a','aac','-f','mp4',folder/'upload'])
            m=e.prepare(folder,noop)
            self.assertTrue(m['audio'])
            for keep in [True,False]:
                report=e.export(folder,m,[mask(),mask(id='b',style='blur')],[],keep,False,noop)
                self.assertEqual(report['audioIncluded'],keep)
                self.assertEqual(report['blurTracks'],1)
                self.assertEqual(len(e.probe(folder/'export.mp4')['streams']),1+keep)
                raw=e.run(['ffprobe','-v','error','-show_format',folder/'export.mp4'])
                self.assertNotIn(b'PRIVATE-TEST',raw)

class Service(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.http=server.ThreadingHTTPServer(('127.0.0.1',0),server.Handler)
        cls.url='http://127.0.0.1:'+str(cls.http.server_port)
        threading.Thread(target=cls.http.serve_forever,daemon=True).start()
        cls.token=json.load(request.urlopen(cls.url+'/api/session'))['key']
    @classmethod
    def tearDownClass(cls):cls.http.shutdown();cls.http.server_close()
    def call(self,p,data=None,headers=None):
        if isinstance(data,dict):data=json.dumps(data).encode()
        req=request.Request(self.url+'/api/'+p,data,headers={'X-Redact':self.token,**(headers or {})})
        with request.urlopen(req,timeout=15) as f:return json.load(f)
    def wait(self,key):
        for i in range(1800):
            state=self.call(key+'/status')
            if state['status']!='working':return state
            time.sleep(.12)
        self.fail('Job timed out')
    def test_routes_and_controls(self):
        for path in ['/','/editor']:
            html=request.urlopen(self.url+path).read().decode()
            for asset in re.findall(r'(?:href|src)="(/[^"]+\.(?:css|js|svg))"',html):self.assertEqual(request.urlopen(self.url+asset).status,200)
        html=(ROOT/'web/editor.html').read_text()
        ids=re.findall(' id="(.*?)"',html)
        self.assertEqual(len(ids),len(set(ids)))
        js=(ROOT/'web/editor.js').read_text()
        for id in re.findall(r'<button [^>]*?id="(.*?)"',html):
            self.assertIn("'"+id+"'",js)
    def test_showcase_files(self):
        demo=self.url+'/demo/'
        for name in ['Compare.mp4','Checks.json','Motion.json']:
            with request.urlopen(demo+name) as f:
                self.assertEqual(f.read(),(ROOT/'samples'/name).read_bytes())
        req=request.Request(demo+'Compare.mp4',headers={'Range':'bytes=8-17'})
        with request.urlopen(req) as f:
            self.assertEqual(f.status,206)
            self.assertEqual(len(f.read()),10)
        with self.assertRaises(error.HTTPError) as caught:request.urlopen(demo+'Customers.mp4')
        self.assertEqual(caught.exception.code,404)
        report=json.loads((ROOT/'samples/Checks.json').read_text())
        self.assertEqual(hashlib.sha256((ROOT/'samples/Redacted.mp4').read_bytes()).hexdigest(),report['sha256'])
        motion=json.loads((ROOT/'samples/Motion.json').read_text())
        self.assertEqual(len(motion),report['framesDecoded'])
        self.assertGreater(motion[0][1]-motion[-1][1],100)

    def test_studio_pages(self):
        home=(ROOT/'web/index.html').read_text()
        self.assertEqual(home.count('<section '),8)
        for anchor in re.findall('href="#(.*?)"',home):
            self.assertIn('id="'+anchor+'"',home)
        for page,script in [('index','home'),('editor','editor')]:
            html=(ROOT/'web'/(page+'.html')).read_text()
            js=(ROOT/'web'/(script+'.js')).read_text()
            ids=re.findall(' id="(.*?)"',html)
            self.assertEqual(len(ids),len(set(ids)))
            for b in re.findall(r'<button [^>]*?id="(.*?)"',html):
                self.assertIn("'"+b+"'",js)
        css=(ROOT/'web/common.css').read_text()
        for font in re.findall(r'url[(](.*?ttf)[)]',css):
            with request.urlopen(self.url+'/'+font) as f:self.assertEqual(f.status,200)

    def test_requests_and_cancel(self):
        for headers in [{'Origin':'https://invalid.example'},{'X-Redact':'bad'},{'Host':'example.org'}]:
            with self.assertRaises(error.HTTPError) as caught:self.call('example',{},headers)
            self.assertEqual(caught.exception.code,403)
        key=self.call('upload',b'invalid')['id']
        self.assertEqual(self.wait(key)['status'],'error')
        self.call(key+'/delete',{})
        key=self.call('example',{})['id']
        self.call(key+'/cancel',{})
        self.assertEqual(self.wait(key)['message'],'Cancelled')
        self.call(key+'/delete',{})
    def test_short_lived_address(self):
        key=self.call('upload',(ROOT/'tests/header15.mp4').read_bytes())['id']
        d=self.wait(key)
        self.assertEqual(d['status'],'ready')
        self.call(key+'/scan',dict(terms=[],tracks=d['tracks'],everyFrame=True))
        d=self.wait(key)
        self.assertEqual(d['status'],'ready',d.get('message'))
        self.assertNotIn('alex@',json.dumps(d))
        for n in [2,3,4]:
            self.assertTrue(any(t['kind']=='Email' and t['start']<=n<=t['end'] and
                e.bounds(t,n,d['meta'])[0]<417 and e.bounds(t,n,d['meta'])[2]>528
                for t in d['tracks']))
        self.call(key+'/delete',{})

    def test_rescan_follow_and_delete(self):
        key=self.call('example',{})['id']
        d=self.wait(key)
        manual=mask(points=[[0,319,235,132,46]],end=119)
        self.call(key+'/scan',dict(terms=['Maya Park'],tracks=d['tracks']+[manual],detail=True))
        d=self.wait(key)
        self.assertEqual(d['status'],'ready')
        self.assertTrue(any(t['kind']=='Custom' for t in d['tracks']))
        self.assertIn(manual,d['tracks'])
        self.call(key+'/track',dict(tracks=d['tracks'],frame=0,id=manual['id']))
        d=self.wait(key)
        self.assertEqual(d['status'],'ready')
        self.assertGreater(len(d['tracks'][-1]['points']),25)
        self.call(key+'/delete',{})

    def test_whole_workflow(self):
        key=self.call('upload',SAMPLE.read_bytes(),{'X-Name':'clip%20name.mp4'})['id']
        d=self.wait(key)
        self.assertEqual(d['status'],'ready',d.get('message'))
        self.assertEqual(d['name'],'clip name.mp4')
        self.assertNotIn('@example',json.dumps(d))
        tracks=d['tracks']
        self.assertEqual([sum(t['kind']==k for t in tracks) for k in ['Email','Phone']],[6,2])
        file=server.projects[key].folder
        self.assertFalse((file/'upload').exists())
        req=request.Request(self.url+'/api/'+key+'/clip.mp4',headers={'Range':'bytes=3-23'})
        with request.urlopen(req) as f:
            self.assertEqual(f.status,206)
            self.assertEqual(f.read(),(file/'clip.mp4').read_bytes()[3:24])
        self.call(key+'/save',dict(tracks=tracks))
        self.assertEqual(self.call(key+'/status')['tracks'],tracks)
        self.call(key+'/export',dict(tracks=tracks,verify=True))
        final=self.wait(key)
        self.assertEqual(final['status'],'ready',final.get('message'))
        r=final['report']
        self.assertEqual(r['framesDecoded'],120)
        self.assertFalse(r['flaggedFrames'])
        self.assertFalse(r['ocrFindings'])
        raw=request.urlopen(self.url+'/api/'+key+'/export.mp4').read()
        self.assertEqual(hashlib.sha256(raw).hexdigest(),r['sha256'])
        with tempfile.TemporaryDirectory() as tmp:
            base=Path(tmp);shutil.copy(ROOT/'tests/blank.mp4',base/'upload');e.prepare(base,noop)
            # Compare with a second fixture that omits just the email and phone text.
            total=0
            for (i,source),(_,blank),(_,dest) in zip(*(e.frames(p,d['meta']) for p in [file/'clip.mp4',base/'clip.mp4',file/'export.mp4'])):
                text=(blank.astype('i2')-source)>80
                text[:,:580]=False;text[:,850:]=False
                self.assertGreater(text.sum(),1500)
                self.assertFalse((text&(dest>55)).any(),f'Exposed foreground at frame {i}')
                total+=1
            self.assertEqual(total,120)
        print('Sample export:',r,flush=True)
        self.call(key+'/delete',{})
        self.assertFalse(file.exists())
        with self.assertRaises(error.HTTPError): self.call(key+'/status')

if __name__=='__main__':unittest.main(verbosity=2)
