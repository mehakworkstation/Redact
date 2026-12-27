"""Build a synthetic screen recording from fictional contacts. Run from the project root.
Optional test dependency: Inkscape and installed Inter font."""
from pathlib import Path
import tempfile,subprocess as sp
NAMES=['Nora Ellis','Owen Clark','Maya Park','James Turner','Ellie Lawson','Riley Hayes']
MAIL=['nora@example.com','owen@example.net','maya@example.org','james@example.com','ellie@example.net','riley@example.org']
def create(dest,private=True):
    with tempfile.TemporaryDirectory() as folder:
        root=Path(folder)
        items=[]
        def rect(x,y,w,h,c='f4f4f6',r=0):
            items.append(f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="{r}" fill="#{c}"/>')
        def text(s,x,y,px=22,color='14151a',weight=400):
            items.append(f'<text x="{x}" y="{y}" fill="#{color}" font-family="Inter,DejaVu Sans" font-size="{px}" font-weight="{weight}">{s}</text>')
        def save(name,w,h):
            src=root/(name+'.svg')
            src.write_text(f'<svg xmlns="http://www.w3.org/2000/svg" width="{w}" height="{h}">'+''.join(items)+'</svg>')
            sp.run(['inkscape',str(src),'-o',str(src.with_suffix('.png'))],check=True)
            items.clear()
        rect(0,0,1280,720,'ffffff')
        rect(0,0,224,720,'fafafc')
        rect(223,0,1,720,'dcdde2')
        for i in range(3):rect(24+7*i,41-5*i,20,18,'18181e',3)
        text('Studio CRM',72,54,21,weight=700)
        for i,n in enumerate(['Home','Customers','Deals','Reports','Settings']):
            y=142+61*i
            if i==1: rect(14,y-35,194,52,'e8e9ec',9)
            rect(30,y-17,18,18,'33353c',5);rect(33,y-14,12,12,'ffffff',2)
            text(n,66,y,20,weight=700 if i==1 else 400)
        save('base',1280,720)
        rect(0,0,1056,852,'ffffff')
        text('Customers',48,80,44,weight=700)
        text('6 customers',50,118,20,'65676e')
        rect(510,41,286,55,'f4f5f7',9);text('Search customers...',536,76,19,'71717a')
        rect(816,41,186,55,'17171b',9);text('Add customer',844,76,19,'ffffff')
        for s,x in [('Name',51),('Email',378),('Plan',745)]:text(s,x,191,20,'62656e')
        for i,n in enumerate(NAMES):
            y=267+74*i
            rect(48,y-43,960,1,'dadde2')
            rect(50,y-27,42,42,['e2e6fc','d4f4e4','fde6d0','dfe9fd','fbe2f3','d5f4f7'][i],21)
            text(n[0]+n.split()[1][0],58,y,16,'414354',700)
            text(n,108,y+2,22)
            if private:text(MAIL[i],378,y+2,22)
            text(['Pro','Pro','Team','Basic','Team','Pro'][i],745,y+2,22)
            text('...',967,y-2,22)
        rect(48,668,960,1,'dadde2')
        text('Support',50,742,20,'616169')
        if private:
            text('202-555-0131',378,742,23)
            text('202-555-0147',378,814,23)
        text('Sales',50,814,20,'616169')
        save('list',1056,852)
        sp.run(['ffmpeg','-loglevel','error','-y','-loop','1','-framerate','24','-i',str(root/'base.png'),'-loop','1','-framerate','24','-i',str(root/'list.png'),'-filter_complex',"[1:v]crop=1056:720:0:'132*clip((n-24)/48,0,1)'[table];[0:v][table]overlay=224:0:format=auto,format=yuv420p",'-t','5','-c:v','libx264','-crf','12','-preset','veryfast','-movflags','+faststart',str(dest)],check=True)
if __name__=='__main__': create('samples/Customers.mp4')
