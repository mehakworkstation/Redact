"""Loopback-only, single user Redact workspace. No remote services."""
import sys, argparse, atexit, json, mimetypes, os, re, secrets, shutil, tempfile, threading, time, webbrowser
from http.server import BaseHTTPRequestHandler,ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit
import engine

ROOT=Path(__file__).resolve().parent
WORK=Path(tempfile.mkdtemp(prefix='redact-'))
atexit.register(shutil.rmtree,WORK,ignore_errors=True)
MAX_UPLOAD=200*1024*1024
SESSION=secrets.token_hex(24)
projects={}
lock=threading.RLock()
slot=threading.Semaphore(1)

class Cancelled(Exception): pass

class Project:
    def __init__(self,name):
        self.id=secrets.token_hex(16)
        self.folder=WORK/self.id
        self.folder.mkdir(mode=0o700)
        self.last=time.monotonic()
        self.cancel=threading.Event()
        self.info=dict(id=self.id,name=name[:130],status='idle',progress=0,tracks=[],terms=[],meta=None,report=None)
    def update(self,**kw):
        with lock:
            self.info.update(kw)
            self.last=time.monotonic()
    def progress(self,n,msg):
        if self.cancel.is_set(): raise Cancelled
        self.update(progress=n,message=msg)
    def start(self,op,data):
        with lock:
            if self.info['status']=='working': raise ValueError('This clip is busy.')
            m=self.info['meta']
            if op!='import' and not m: raise ValueError('Import a video first.')
            terms=data.get('terms',self.info['terms'])
            if not isinstance(terms,list) or len(terms)>25 or not all(isinstance(t,str) and 1<=len(t.strip())<=80 for t in terms): raise ValueError('Enter up to 25 phrases of 1–80 characters.')
            terms=list(dict.fromkeys(t.strip() for t in terms))
            if op in ('save','export','track','scan'): tracks=engine.validate(data.get('tracks',[]),m)
            if op=='save':
                self.update(tracks=tracks,terms=terms,status='ready',report=None)
                return
            if op=='track':
                track=next((t for t in tracks if t['id']==data.get('id')),None)
                frame=data.get('frame')
                if not track or type(frame)!=int or not track['start']<=frame<=track['end']: raise ValueError('Move to the selected mask first.')
            if op not in ('import','scan','export','track'): raise ValueError('Unknown operation.')
            self.cancel.clear()
            self.update(status='working',progress=0,message='Queued locally',report=None,op=op)
        def work():
            try:
                with slot:
                    self.progress(1,'Starting')
                    if op=='import':
                        meta=engine.prepare(self.folder,self.progress)
                        self.update(meta=meta)
                    meta=self.info['meta']
                    if op in ('import','scan'):
                        step=1 if data.get('everyFrame') is True else 3 if data.get('detail') else 6
                        result=engine.scan(self.folder/'clip.mp4',meta,terms,step,self.progress)
                        if op=='scan': result+=[t for t in tracks if t['kind']=='Manual']
                        self.update(tracks=engine.validate(result,meta),terms=terms)
                    elif op=='track':
                        changed=engine.follow(self.folder/'clip.mp4',meta,track,frame,self.progress)
                        self.update(tracks=[changed if t is track else t for t in tracks],terms=terms)
                    else:
                        self.update(tracks=tracks,terms=terms)
                        report=engine.export(self.folder,meta,tracks,terms,data.get('audio') is True,'all' if data.get('verify')=='all' else data.get('verify') is True,self.progress)
                        self.update(report=report)
                    self.update(status='ready',message='Ready',progress=100)
            except Cancelled:
                self.update(status='error',message='Cancelled')
            except Exception as e:
                self.update(status='error',message=str(e) if isinstance(e,ValueError) else 'Processing failed. Check media tools or try a smaller clip.')
            finally:
                if op=='import': (self.folder/'upload').unlink(missing_ok=True)
                if self.cancel.is_set(): (self.folder/'render.mp4').unlink(missing_ok=True)
        threading.Thread(target=work,daemon=True).start()

def expire():
    while True:
        time.sleep(60)
        with lock:
            stale=[v for v in projects.values() if v.info['status']!='working' and time.monotonic()-v.last>7200]
            for p in stale: projects.pop(p.id,None)
        for p in stale: shutil.rmtree(p.folder,ignore_errors=True)

class Handler(BaseHTTPRequestHandler):
    def log_message(self,*a): pass
    def end_headers(self):
        for k,v in {'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','X-Frame-Options':'DENY',
          'Referrer-Policy':'no-referrer','Cross-Origin-Resource-Policy':'same-origin',
          'Content-Security-Policy':"default-src 'self'; img-src 'self' data: blob:; media-src 'self' blob:; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; frame-ancestors 'none' "}.items(): self.send_header(k,v)
        super().end_headers()
    def answer(self,obj,code=200):
        raw=json.dumps(obj,allow_nan=False).encode()
        self.send_response(code);self.send_header('Content-Type','application/json');self.send_header('Content-Length',str(len(raw)));self.end_headers()
        self.wfile.write(raw)
    def send_file(self,path):
        if not path.is_file(): return self.answer({'error':'File unavailable'},404)
        length=path.stat().st_size;start=0;end=length-1
        r=self.headers.get('Range')
        if r:
            match=re.fullmatch(r'bytes=(\d{0,15})-(\d{0,15})',r)
            if not match or not any(match.groups()): return self.answer({},416)
            a,b=match.groups()
            if a:
                start=int(a)
                if b: end=min(end,int(b))
            else: start=max(0,length-int(b))
            if start>end:
                self.send_response(416); self.send_header('Content-Range',f'bytes */{length}');self.end_headers();return
        self.send_response(206 if r else 200)
        self.send_header('Content-Type',mimetypes.guess_type(str(path))[0] or 'application/octet-stream')
        self.send_header('Accept-Ranges','bytes')
        if r:self.send_header('Content-Range',f'bytes {start}-{end}/{length}')
        self.send_header('Content-Length',str(end-start+1))
        self.end_headers()
        if self.command=='HEAD':return
        with path.open('rb') as f:
            f.seek(start); left=end-start+1
            while left:
                chunk=f.read(min(left,256*1024))
                if not chunk: break
                self.wfile.write(chunk);left-=len(chunk)
    def payload(self):
        n=int(self.headers.get('Content-Length',0))
        if n<0 or n>6*1024*1024: raise ValueError('Edit data is too large.')
        data=json.loads(self.rfile.read(n) or b'{}')
        if not isinstance(data,dict):raise ValueError('Invalid request')
        return data
    def route(self):
        host=self.headers.get('Host','')
        if host not in ('127.0.0.1:'+str(self.server.server_port),'localhost:'+str(self.server.server_port)): return self.answer({},403)
        if self.headers.get('Origin','http://'+host)!='http://'+host or self.headers.get('Sec-Fetch-Site')=='cross-site': return self.answer({},403)
        path=urlsplit(self.path).path
        post=self.command=='POST'
        if post and self.headers.get('X-Redact')!=SESSION: return self.answer({},403)
        if not post:
            if path in ('/demo/Compare.mp4','/demo/Checks.json','/demo/Motion.json'):return self.send_file(ROOT/'samples'/path.split('/')[-1])
            if path in ('/','/editor'): return self.send_file(ROOT/'web'/('index.html' if path=='/' else 'editor.html'))
            if re.fullmatch(r'/[\w-]+\.(js|css|ttf|svg|ico)',path):return self.send_file(ROOT/'web'/path[1:])
            if path=='/api/session':return self.answer(dict(key=SESSION))
        if post and path in ('/api/upload','/api/example'):
            with lock:
                if len(projects)>=12: raise ValueError('Close older clips or restart Redact.')
            n=int(self.headers.get('Content-Length',0))
            if path.endswith('upload') and not 0<n<=MAX_UPLOAD: return self.answer({'error':'Video must be under 200 MB.'},413)
            from urllib.parse import unquote
            p=Project('Client walkthrough.mp4' if path.endswith('example') else unquote(self.headers.get('X-Name','Video')))
            try:
                if path.endswith('example'): shutil.copyfile(ROOT/'samples'/'Customers.mp4',p.folder/'upload')
                else:
                    self.connection.settimeout(60)
                    with (p.folder/'upload').open('wb') as out:
                        while n:
                            chunk=self.rfile.read(min(n,262144))
                            if not chunk: raise ValueError('Interrupted import.')
                            out.write(chunk);n-=len(chunk)
                with lock: projects[p.id]=p
                p.start('import',{})
                return self.answer(dict(id=p.id))
            except Exception:
                if p.id not in projects: shutil.rmtree(p.folder,ignore_errors=True)
                raise
        match=re.fullmatch('/api/([a-f0-9]{32})/([a-z.0-9]+)',path)
        if not match: return self.answer({},404)
        key,op=match.groups()
        with lock:
            p=projects.get(key)
            if not p:return self.answer({'error':'This workspace expired. Import your clip again.'},404)
            p.last=time.monotonic()
        if post:
            if op=='cancel':p.cancel.set()
            elif op=='delete':
                with lock:
                    if p.info['status']=='working': raise ValueError('Cancel processing before deleting.')
                    projects.pop(key,None)
                shutil.rmtree(p.folder,ignore_errors=True)
            else:p.start(op,self.payload())
            return self.answer({'ok':True})
        if op=='status':
            with lock:
                data=p.info.copy()
                if data['status']=='working': data.pop('tracks');data.pop('terms')
            return self.answer(data)
        if op in ('clip.mp4','strip.jpg') or (op=='export.mp4' and p.info['report']):return self.send_file(p.folder/op)
        return self.answer({},404)
    def service(self):
        try: self.route()
        except (ConnectionError,TimeoutError): pass
        except (ValueError,TypeError,KeyError,IndexError) as e:self.answer({'error':str(e)[:180]},400)
        except Exception:self.answer({'error':'Local service error. Check free disk space.'},500)
    do_GET=do_POST=do_HEAD=service

if __name__=='__main__':
    import signal
    signal.signal(signal.SIGTERM,lambda *_:sys.exit(0))
    args=argparse.ArgumentParser()
    args.add_argument('--port',type=int,default=8765)
    args.add_argument('--open',action='store_true')
    opts=args.parse_args()
    if not all(shutil.which(tool) for tool in ['ffmpeg','ffprobe','tesseract']): raise SystemExit('Install FFmpeg and Tesseract first. See README.md.')
    try: http=ThreadingHTTPServer(('127.0.0.1',opts.port),Handler)
    except OSError:
        raise SystemExit(f'Cannot start on port {opts.port}. Close any other Redact window or use --port 8770.')
    threading.Thread(target=expire,daemon=True).start()
    url=f'http://127.0.0.1:{opts.port}/'
    print('Redact is running at '+url+'  |  Ctrl+C to quit',flush=True)
    if opts.open:
        if os.environ.get('WSL_DISTRO_NAME') and shutil.which('cmd.exe'):
            import subprocess
            subprocess.Popen(['cmd.exe','/C','start','',url])
        else: webbrowser.open(url)
    try:http.serve_forever()
    except KeyboardInterrupt: pass
    finally:http.server_close()
