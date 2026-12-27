"""Local media pipeline. All timestamps are integer frame indices in the edit proxy."""
import os, subprocess as sp, json, re, secrets, math, shutil, contextlib, hashlib
from collections import deque
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import numpy as np
from PIL import Image, ImageFilter

RATE=24
LIMIT=120
os.environ['OMP_THREAD_LIMIT']='1'
FF=['ffmpeg','-hide_banner','-nostdin','-v','error','-threads','2','-filter_threads','2','-y']
VIDEO=['-c:v','libx264','-threads','3','-preset','veryfast','-crf','15','-pix_fmt','yuv420p','-movflags','+faststart']
PHONE=re.compile(r'(?<!\w)(?:\+?\d{1,3}[ .-]?)?(?:\(?\d{2,5}\)?[ .-]?)?\d{3,5}[ .-]?\d{4}(?!\w)')
def run(args,timeout=160,**kw):
    try:
        return sp.run([str(a) for a in args],capture_output=True,check=True,timeout=timeout,**kw).stdout
    except sp.TimeoutExpired as e:
        raise ValueError("Processing timed out. Try a shorter clip.") from e
    except sp.CalledProcessError as e:
        raise ValueError("Could not process this file. Check the video format, installed tools and free disk space.") from e

def probe(path):
    return json.loads(run(['ffprobe','-v','error','-protocol_whitelist','file,pipe','-format_whitelist','mov,matroska,webm,avi','-show_entries',
        'format=duration:stream=codec_type,width,height,nb_frames,codec_name,duration','-of','json',path],timeout=20))

def prepare(folder,progress):
    src=folder/'upload'
    with src.open('rb') as f:
        magic=f.read(32)
    if not (magic[4:8] in (b'ftyp',b'wide',b'mdat',b'moov') or magic.startswith(b'\x1aE\xdf\xa3') or magic[:4]==b'RIFF' and magic[8:12]==b'AVI '):
        raise ValueError('Choose an MP4, MOV, MKV, WebM or AVI video.')
    p=probe(src)
    v=next((s for s in p['streams'] if s['codec_type']=='video'),None)
    d=float(p['format'].get('duration',0))
    if not v or d<=0 or not math.isfinite(d) or d>LIMIT+.01 or v['width']*v['height']>9000000:
        raise ValueError('Use a playable video up to 2 minutes long and 4K input size.')
    if shutil.disk_usage(folder).free < 250_000_000: raise ValueError('Free some disk space before importing.')
    progress(4,'Preparing a local editing copy')
    scale="scale=w='min(1920,iw)':h='min(1080,ih)':force_original_aspect_ratio=decrease:force_divisible_by=2,setsar=1,fps=24"
    proxy=folder/'clip.mp4'
    run(FF+['-protocol_whitelist','file,pipe','-format_whitelist','mov,matroska,webm,avi','-i',src,'-map','0:v:0','-map','0:a:0?','-map_metadata','-1','-map_chapters','-1','-vf',scale,'-t',str(LIMIT),*VIDEO,'-c:a','aac','-b:a','160k',proxy],timeout=420)
    src.unlink(missing_ok=True)
    p=probe(proxy)
    v=p['streams'][0]
    meta=dict(w=v['width'],h=v['height'],frames=int(v['nb_frames']),fps=RATE,audio=any(s['codec_type']=='audio' for s in p['streams']))
    if min(meta['h'],meta['w'])<32 or meta['frames']<2: raise ValueError('This video is too small or too short.')
    progress(12,'Building timeline')
    step=max(1,math.ceil(meta['frames']/16))
    run(FF+['-i',proxy,'-vf',f"select='not(mod(n,{step}))',scale=160:90:force_original_aspect_ratio=decrease,pad=160:90:(ow-iw)/2:(oh-ih)/2,tile=16x1:nb_frames={math.ceil(meta['frames']/step)}",'-frames:v','1','-q:v','3',folder/'strip.jpg'])
    meta['thumbs']=math.ceil(meta['frames']/step)
    return meta

@contextlib.contextmanager
def pipe(args,write=False):
    p=sp.Popen([str(a) for a in args],stdin=sp.PIPE if write else sp.DEVNULL, stdout=sp.DEVNULL if write else sp.PIPE,stderr=sp.DEVNULL)
    stream=p.stdin if write else p.stdout
    try:
        yield stream
        stream.close()
        if p.wait(timeout=80): raise ValueError("The media process stopped. Check your free disk space.")
    finally:
        if p.poll() is None: p.kill()
        p.wait()
        if not stream.closed: stream.close()

def frames(path,m,step=1,rgb=False,small=None):
    w,h=small or (m['w'],m['h'])
    vf=f"select='not(mod(n,{step}))+eq(n,{m['frames']-1})',scale={w}:{h}"
    args=FF+['-i',path,'-vf',vf,'-vsync','0','-f','rawvideo','-pix_fmt','rgb24' if rgb else 'gray','pipe:1']
    with pipe(args) as f:
        for n in range(m['frames']):
            if n%step and n!=m['frames']-1: continue
            chunk=f.read(w*h*(3 if rgb else 1))
            if len(chunk)!=w*h*(3 if rgb else 1): raise ValueError('Frame count mismatch. Try re-encoding the original.')
            yield n,np.frombuffer(chunk,dtype=np.uint8).reshape((h,w,3) if rgb else (h,w))

def _ocr(gray,mode):
    data=f'P5\n{gray.shape[1]} {gray.shape[0]}\n255\n'.encode()+gray.tobytes()
    tsv=run(['tesseract','stdin','stdout','-l','eng','--psm',mode,'tsv'],input=data,timeout=35)
    lines={}
    for line in tsv.decode(errors='replace').splitlines():
        fields=line.split('\t',11)
        if len(fields)!=12 or fields[0]!='5' or not fields[-1].strip(): continue
        x,y,a,b=map(int,fields[6:10])
        lines.setdefault(tuple(fields[1:5]),[]).append((fields[-1],x,y,x+a,y+b,float(fields[10])))
    return lines.values()

def _runs(active,gap):
    indices=np.flatnonzero(active)
    if not indices.size:return
    cuts=np.flatnonzero(np.diff(indices)>gap+1)
    for start,end in zip(np.r_[0,cuts+1],np.r_[cuts,len(indices)-1]):
        yield int(indices[start]),int(indices[end])+1

def text_regions(gray):
    """Locate narrow lines even when adjacent columns use different baselines."""
    h,w=gray.shape
    edges=np.abs(np.diff(gray.astype(np.int16),axis=1))>=22
    # A text baseline spans multiple glyphs. Reject uninterrupted vertical borders.
    keep=[]
    for col in range(0,w,224):
        strip=edges[:,max(0,col-32):col+256]
        counts=strip.sum(axis=1)
        for top,bottom in _runs(counts>=6,1):
            height=bottom-top
            if height<5 or height>32:continue
            cols=edges[top:bottom].sum(axis=0)
            for left,right in _runs(cols>=1, max(8,min(15,height))):
                if left>=col+256 or right<=col-32 or right-left<48:continue
                if right-left>min(1100,w*.96):continue
                if any(abs(a-left)<10 and abs(b-top)<5 and abs(c-right)<10 and abs(d-bottom)<5 for a,b,c,d in keep):continue
                keep.append((left,top,right,bottom))
                if len(keep)>=110:return keep
    return keep

def zoom_lines(gray,deep=False):
    """Pack normalized crops onto a white sheet for one OCR process per batch."""
    h,w=gray.shape
    parts=[]
    for x,y,r,b in text_regions(gray):
        if not deep and b-y>18:continue
        left=max(0,x-4);top=max(0,y-4)
        tile=gray[top:min(h,b+4),left:min(w,r+5)]
        if np.median(tile)<128:tile=255-tile
        lo,hi=np.percentile(tile,[3,92])
        if hi-lo<20:continue
        tile=np.clip((tile.astype(np.float32)-lo)*(255/(hi-lo)),0,255).astype('uint8')
        z=max(1.5,min(4,27/(b-y)))
        tw,th=round(tile.shape[1]*z),round(tile.shape[0]*z)
        if tw>2800:continue
        parts.append((tw,th,left,top,z,tile))
    parts.sort(key=lambda p:-p[0])
    for j in range(0,len(parts),24):
        batch=parts[j:j+24]
        sheet=np.full((sum(p[1]+24 for p in batch),batch[0][0]+40),255,np.uint8)
        offset=12
        rows=[]
        for tw,th,left,top,z,tile in batch:
            sheet[offset:offset+th,20:20+tw]=np.array(Image.fromarray(tile).resize((tw,th),getattr(Image,'Resampling',Image).LANCZOS))
            rows.append((offset,offset+th,left,top,z))
            offset+=th+24
        for line in _ocr(sheet,'6'):
            words=[]
            for token,x,y,r,b,conf in line:
                center=(y+b)/2
                loc=next((row for row in rows if row[0]<=center<=row[1]),None)
                if loc is None:continue
                off,_,left,top,z=loc
                words.append((token,left+(x-20)/z,top+(y-off)/z,left+(r-20)/z,top+(b-off)/z,conf))
            if words:yield words

# Keep word coordinates for the complete match, including separate punctuation tokens.
# A broken @ sign is considered only with strong, adjacent domain evidence.
ADDRESS=re.compile(r"[\w+%'-]+(?:\s*\.\s*[\w+%'-]+)*\s*[@＠©®]\s*[\w-]+(?:\s*\.\s*[\w-]+)*?\s*\.\s*[a-zA-Z]{2,}(?!\w|\s*\.\s*[\w-])")
BRACKETED=re.compile(r"<\s*[\w.+%'-]{2,}\s*[Q@©®()＠]\s*[\w-]+(?:\.[\w-]+)*\.(?:com|net|org|edu|gov|io|co|dev|ai)\s*>",re.I)

def _matches(lines,terms,w,h,emails_only=False):
    patterns=[('Email',ADDRESS),('Email',BRACKETED)]
    if not emails_only:
        patterns.extend([('Phone',PHONE)]+[('Custom',re.compile(re.escape(t),re.I)) for t in terms])
    for words in lines:
        text='';spans=[]
        for word in words:
            if text:text+=' '
            spans.append((len(text),len(text)+len(word[0]),word))
            text+=word[0]
        for kind,pattern in patterns:
            for match in pattern.finditer(text):
                key=match.group().lower()
                hit=[item for a,b,item in spans if a<match.end() and b>match.start()]
                conf=round(min(i[5] for i in hit))
                if kind=='Phone':
                    key=re.sub(r'\D','',key)
                    if not 9<=len(key)<=15:continue
                if kind=='Email':
                    if any(right[1]-left[3]>max(12,(left[4]-left[2])*1.3) for left,right in zip(hit,hit[1:])):continue
                    if '@' not in key or ' ' in key:conf=min(conf,60)
                    key=re.sub(r'\s+','',key.strip('<> ')).replace('＠','@')
                x=max(0,math.floor(min(i[1] for i in hit)));y=max(0,math.floor(min(i[2] for i in hit)))
                r=min(w,math.ceil(max(i[3] for i in hit)));b=min(h,math.ceil(max(i[4] for i in hit)))
                if x<r and y<b:yield kind,key,[x,y,r-x,b-y],conf

def _overlap(a,b):
    x,y,w,h=a;u,v,c,d=b
    return max(0,min(x+w,u+c)-max(x,u))*max(0,min(y+h,v+d)-max(y,v))/max(1,min(w*h,c*d))

def recognize(gray,terms,deep=False):
    h,w=gray.shape
    normal=255-gray if gray[::9,::9].mean()<116 else gray
    size=1.5 if w<1250 and h<950 else 1
    if size>1:normal=np.asarray(Image.fromarray(normal).resize((int(w*size),int(h*size)),getattr(Image,'Resampling',Image).BILINEAR))
    lines=[[(t,x/size,y/size,r/size,b/size,c) for t,x,y,r,b,c in words] for words in _ocr(normal,'6')]
    results=[]
    def add(hits):
        for kind,key,box,conf in hits:
            if kind=='Email':
                # Prefer the complete address if the other pass only saw its suffix.
                prior=next((other for k,_,other,_ in results if k==kind and _overlap(box,other)>.52),None)
                if prior is not None:
                    if box[2]>prior[2] and box[2]<prior[2]*2.5:
                        left=min(box[0],prior[0]);right=max(box[0]+box[2],prior[0]+prior[2])
                        prior[0],prior[2]=left,right-left
                    continue
            results.append((kind,key,box,conf))
    add(_matches(lines,terms,w,h))
    if deep or not any(k=='Email' for k,*_ in results) or any(y2-y<17 for line in lines for _,x,y,x2,y2,c in line if x2-x>48):
        add(_matches(zoom_lines(gray,deep),[],w,h,True))
    return results

def samples(path,m,step,terms,progress,deep=False):
    # Keep a bounded queue. Unchanged OCR inputs reuse the same result.
    q=deque()
    recent={}
    with ThreadPoolExecutor(max_workers=2) as pool:
        for n,frame in frames(path,m,step):
            progress(n)
            digest=hashlib.blake2b(frame,digest_size=16).digest()
            if digest not in recent:
                if len(recent)>=12:del recent[next(iter(recent))]
                recent[digest]=pool.submit(recognize,frame,terms,deep)
            q.append((n,recent[digest]))
            if len(q)>=4:
                i,f=q.popleft()
                yield i,f.result()
        for i,f in q: yield i,f.result()

def scan(path,m,terms,step,progress):
    tracks=[]
    status='Checking every frame' if step==1 else 'Finding text and following motion'
    for n,found in samples(path,m,step,terms,lambda i:progress(15+int(83*i/m['frames']),status),deep=step<=3):
        # Match by position too when the OCR spelling fluctuates on a stationary address.
        # Do not link two distinct detections in the same frame.
        for kind,key,box,conf in found:
            choices=[]
            for track in tracks:
                if track['kind']!=kind:continue
                prev=track['points'][-1]
                if track['_key']!=key:
                    if kind!='Email' or _overlap(prev[1:],box)<.72:continue
                    if abs(prev[3]-box[2])>max(14,box[2]*.18):continue
                if 0<n-prev[0]<=step*2:
                    distance=math.hypot(prev[1]-box[0],prev[2]-box[1])
                    if distance<max(80,m['h']*.32): choices.append((distance,track))
            if choices:
                t=min(choices,key=lambda a:a[0])[1]
                if t['_key']!=key:conf=min(conf,60)
                if n-t['points'][-1][0]>step: t['gaps']+=1
            else:
                t=dict(id=secrets.token_hex(6),kind=kind,_key=key,points=[],confidence=100,gaps=0,style='solid',color='#080808',pad=8,enabled=True)
                tracks.append(t)
            t['confidence']=min(t['confidence'],max(0,conf))
            t['points'].append([n,*box])
    if len(tracks)>500: raise ValueError('More than 500 tracks. Try trimming your clip.')
    for t in tracks:
        del t['_key']
        pts=t['points']
        # OCR cannot read a phone number that is still partially outside the frame.
        # Extend endpoint masks to the nearest edge, and always include the observed box.
        for left in (True,False):
            first=pts[0 if left else -1]
            axis=[m['w'],m['h']]
            near=any(min(first[k+1],dim-first[k+1]-first[k+3])<max(48,dim*.09) for k,dim in enumerate(axis))
            length=step*(3 if near else 1)
            edge=max(0,first[0]-length) if left else min(m['frames']-1,first[0]+length)
            t['start' if left else 'end']=edge
            if first[0]==edge or not near: continue
            region=[edge,*first[1:]]
            for k,dim in enumerate(axis):
                lo=first[k+1]; hi=lo+first[k+3]
                if lo<max(48,dim*.09):
                    region[k+1]=0;region[k+3]=min(dim,hi)
                elif dim-hi<max(48,dim*.09):
                    region[k+3]=dim-lo
            # Use a step change for edge padding to cover from the first visible pixel.
            join=first[0]+(-1 if left else 1)
            if left: pts[:0]=[region]+([[join,*region[1:]]] if join!=edge else [])
            else: pts.extend(([[join,*region[1:]]] if join!=edge else [])+[region])
    return tracks

def bounds(t,n,m):
    points=t['points']
    import bisect
    j=bisect.bisect_right(points,[n,math.inf])
    a=points[max(0,j-1)]; b=points[min(j,len(points)-1)]
    r=(n-a[0])/(b[0]-a[0] or 1)
    x,y,w,h=[math.floor(i+(k-i)*r+.5) for i,k in zip(a[1:],b[1:])]
    p=t['pad']
    return max(0,x-p),max(0,y-p),min(m['w'],x+w+p),min(m['h'],y+h+p)

def validate(tracks,m):
    if not isinstance(tracks,list) or len(tracks)>500: raise ValueError('Invalid mask list.')
    seen=set()
    for t in tracks:
        if not isinstance(t,dict) or not isinstance(t.get('id'),str) or not re.fullmatch('[a-zA-Z0-9_-]{1,48}',t['id']) or t['id'] in seen: raise ValueError('Invalid mask ID.')
        seen.add(t['id'])
        if t.get('kind') not in ('Email','Phone','Custom','Manual') or t.get('style') not in ('solid','blur') or not re.fullmatch('#[a-fA-F0-9]{6}',str(t.get('color',''))) or type(t.get('enabled')) is not bool: raise ValueError('Invalid mask style.')
        if any(type(t.get(s)) is not int for s in ['start','end','pad']) or not 0<=t['pad']<=100 or not 0<=t['start']<=t['end']<m['frames']: raise ValueError('Invalid mask timing.')
        points=t.get('points')
        if not isinstance(points,list) or not 1<=len(points)<=m['frames']: raise ValueError('Missing mask coordinates.')
        last=-1
        for p in points:
            if not isinstance(p,list) or len(p)!=5 or any(type(v) is not int for v in p): raise ValueError('Invalid keyframe.')
            n,x,y,w,h=p
            if not(last<n<m['frames'] and 0<=x<m['w'] and 0<=y<m['h'] and 1<=w<=m['w']+1 and 1<=h<=m['h']+1): raise ValueError('Keyframe out of bounds.')
            last=n
    return tracks

def follow(path,m,t,anchor,progress):
    """Match a user patch in both directions. Stop when its appearance is lost."""
    W,H=m['w'],m['h']
    factor=min(1,560/W,360/H)
    w,h=round(W*factor),round(H*factor)
    small={}
    for n,gray in frames(path,m,3,small=(w,h)):
        progress(3+int(33*n/m['frames']),'Measuring motion')
        if t['start']<=n<=t['end']: small[n]=gray
    if not small: raise ValueError('Select a longer time range.')
    n0=min(small,key=lambda k:abs(k-anchor))
    x,y,x2,y2=bounds({**t,'pad':0},anchor,m)
    X,Y=round(x*factor),round(y*factor)
    aw,ah=round((x2-x)*factor),round((y2-y)*factor)
    if min(aw,ah)<5: raise ValueError('Draw a slightly larger box for tracking.')
    X,Y=min(X,w-aw),min(Y,h-ah)
    yy,xx=np.mgrid[0:ah:max(1,ah//14),0:aw:max(1,aw//24)]
    xx,yy=xx.ravel(),yy.ravel()
    ref=small[n0][Y+yy,X+xx].astype(np.float32)
    if ref.std()<9: raise ValueError('Select a region with visible text or distinct edges.')
    ref-=ref.mean()
    norm=np.linalg.norm(ref)
    output={anchor:[anchor,x,y,x2-x,y2-y]}
    gaps=0; count=0
    for sign in [1,-1]:
        cx,cy=X,Y
        for n in sorted((i for i in small if (i-n0)*sign>0),reverse=sign<0):
            count+=1
            progress(36+int(62*count/len(small)),'Tracking selected region')
            best=-1
            for radius,stride in [(20,2),(2,1)]:
                ys,xs=np.mgrid[max(0,cy-radius):min(h-ah,cy+radius)+1:stride,max(0,cx-radius):min(w-aw,cx+radius)+1:stride]
                a,b=xs.ravel(),ys.ravel()
                pix=small[n][b[:,None]+yy,a[:,None]+xx].astype(np.float32)
                pix-=pix.mean(axis=1,keepdims=True)
                score=(pix*ref).sum(axis=1)/(norm*np.linalg.norm(pix,axis=1)+.0001)
                i=int(np.argmax(score-.002*np.hypot(a-cx,b-cy)))
                if score[i]>best: cx,cy,best=int(a[i]),int(b[i]),float(score[i])
            if best<.48:
                gaps+=1
                break
            output[n]=[n,min(W-1,round(cx/factor)),min(H-1,round(cy/factor)),x2-x,y2-y]
    if len(output)<2: raise ValueError('Could not follow this region. Use manual keyframes or select a clearer area.')
    return {**t,'points':sorted(output.values()),'gaps':gaps,'start':min(output),'end':max(output)}

def active(tracks,n):
    return (t for t in tracks if t['start']<=n<=t['end'])

def render_pixels(frame,tracks,n,m):
    buf=frame.copy()
    for t in active(tracks,n):
        x,y,r,b=bounds(t,n,m)
        if t['style']=='solid':
            buf[y:b,x:r]=list(bytes.fromhex(t['color'][1:]))
        else:
            part=Image.fromarray(buf[y:b,x:r])
            buf[y:b,x:r]=np.asarray(part.filter(ImageFilter.GaussianBlur(14)))
    return buf

def audit(path,m,tracks,progress):
    # Check decoded solid interiors against the topmost expected mask colour.
    failures=[]; checks=0; skipped=0; count=0
    for n,arr in frames(path,m,rgb=True):
        progress(n)
        count+=1
        seen=[]
        for t in reversed(list(active(tracks,n))):
            if t['style']!='solid': continue
            x,y,r,b=bounds(t,n,m)
            expected=np.array(list(bytes.fromhex(t['color'][1:])),dtype=int)
            ys,xs=np.mgrid[y+3:b-3:max(1,(b-y)//9),x+3:r-3:max(1,(r-x)//18)]
            ok=np.ones(xs.shape,dtype=bool)
            for a,c,d,e in seen: ok&=~((xs>=a-3)&(xs<d+3)&(ys>=c-3)&(ys<e+3))
            seen.append((x,y,r,b))
            if not ok.any():
                skipped+=1; continue
            checks+=1
            if np.abs(arr[ys[ok],xs[ok]].astype(int)-expected).max()>45:
                failures.append(n)
    return dict(framesDecoded=count,solidFrameChecks=checks,skippedInteriors=skipped,
                flaggedFrames=sorted(set(failures)),blurTracks=sum(t['style']=='blur' for t in tracks))

def export(folder,m,tracks,terms,audio,rescan,progress):
    tracks=sorted([t for t in tracks if t['enabled']],key=lambda t:t['style']=='solid')
    if not tracks: raise ValueError("Enable a mask before exporting.")
    path=folder/'clip.mp4'
    temp=folder/'render.mp4'
    args=FF+['-f','rawvideo','-pix_fmt','rgb24','-s',f"{m['w']}x{m['h']}",'-r',str(RATE),'-i','pipe:0']
    if audio and m['audio']: args+=['-i',path,'-map','0:v:0','-map','1:a:0','-c:a','copy']
    else: args+=['-map','0:v:0','-an']
    args+=['-map_metadata','-1','-map_chapters','-1',*VIDEO,temp]
    progress(1,'Rendering masks')
    with pipe(args,True) as sink:
        for n,frame in frames(path,m,rgb=True):
            progress(2+int(57*n/m['frames']),'Burning masks into video')
            sink.write(render_pixels(frame,tracks,n,m).tobytes())
    check=probe(temp)['streams']
    if int(check[0]['nb_frames'])!=m['frames'] or len(check)!=1+int(audio and m['audio']): raise ValueError('Export stream validation failed.')
    report=audit(temp,m,tracks,lambda n:progress(60+int((19 if rescan else 37)*n/m['frames']),'Checking decoded video'))
    report.update(dict(fps=RATE,audioIncluded=audio and m['audio'],masks=len(tracks),version=1,ocrSampleFrames=0,ocrFindings=[]))
    if rescan:
        for n,hits in samples(temp,m,1 if rescan=="all" else 6,terms,lambda n:progress(80+int(18*n/m['frames']),'Checking output for remaining text')):
            report['ocrSampleFrames']+=1
            for kind,_,_,_ in hits:
                if len(report['ocrFindings'])<10000: report['ocrFindings'].append(dict(frame=n,type=kind))
    digest=hashlib.sha256()
    with temp.open('rb') as f:
        for block in iter(lambda:f.read(1024*1024),b''): digest.update(block)
    report['sha256']=digest.hexdigest()
    progress(99,'Saving MP4')
    temp.replace(folder/'export.mp4')
    return report
