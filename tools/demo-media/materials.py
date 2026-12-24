"""Generate course attachments and the shared catalog from the assignment guides."""
from build import ROOT, DOCS, COURSES, output
import json, csv, math, random, zipfile
from docx import Document

PACK = ROOT/'cloud-server/seed_data'
catalog=[]
def register(course, key, name):
    ext=name.rsplit('.',1)[1]
    path=DOCS/(key+'.'+ext)
    catalog.append(dict(id=key,course_id=course,course_name=COURSES[course],name=name,filename=path.name,kind=ext.upper(),updated='本周'))
    return path

for row in json.loads((ROOT/'demo/src/demoLessons.json').read_text('utf8')):
    aid=row['assignmentId']
    path=register(row['courseId'],'lesson_'+aid,row['title']+' · 随堂讲义.md')
    body=[f"# {row['title']}\n\n{COURSES[row['courseId']]} · 砚思随堂讲义\n\n## {row['task']}\n\n{row['description']}"]
    for i,(title,formula,first,second) in enumerate(row['steps']):
        body.append(f"## {title}\n\n{formula}\n\n{first}{second}")
    body.append('## 课后自查\n\n1. 说明「'+row['steps'][0][0]+'」中使用的假设。\n2. 不看板书，重现「'+row['steps'][2][0]+'」的推导或论证。\n3. 改变一个初始条件，检查「'+row['steps'][3][0]+'」的结论是否依然成立。')
    path.write_text('\n\n---\n\n'.join(body)+'\n',encoding='utf8')

if __name__=='__main__':
    import sys
    if '--guides-only' in sys.argv:
        sys.exit(0)

def dataset(course,key,title,columns,rows):
    path=register(course,key,title+'.csv')
    with path.open('w',newline='',encoding='utf8') as f:
        writer=csv.writer(f,lineterminator='\n')
        writer.writerow(columns.split(','))
        writer.writerows(rows)
    (PACK/'datasets'/path.name).write_bytes(path.read_bytes())

rng=random.Random(3310)
dataset('ml','regression_lab','回归与交叉验证 · 合成样本','x,y',[(i,round(1.8*i+7+rng.gauss(0,6),3)) for i in range(1,121)])
dataset('math','sampling_lab','抽样均值实验 · 模拟记录','group,sample,value',[(i,j,round(rng.gauss(72,10),3)) for i in range(1,31) for j in range(1,26)])
def response(z,t):
    w=math.sqrt(1-z*z)
    return round(1-math.exp(-z*4*t)*(math.cos(4*w*t)+z/w*math.sin(4*w*t)),6)
dataset('ctrl','damping_lab','二阶系统 · 单位阶跃响应','time_s,zeta_03,zeta_05,zeta_07',[[i/100]+[response(z,i/100) for z in [.3,.5,.7]] for i in range(601)])
def pid(kd):
    y=v=integral=0
    for i in range(1001):
        error=1-y
        raw=3*error+integral-kd*v
        u=max(0,min(1.4,raw))
        yield [round(y,6),round(u,6)]
        if (raw-u)*error<=0: integral+=2*error*.01
        v+=.01*(4*u-4*y-2.4*v)
        y+=.01*v
dataset('ctrl','pid_lab','PI 与 PID · 限幅仿真','time_s,pi_y,pi_u,pid_y,pid_u',[[i/100]+a+b for i,(a,b) in enumerate(zip(pid(0),pid(.65)))])
register('ctrl','control_lab','控制实验 · 参数与数据字典.md').write_text(
    '# 控制实验数据字典\n\n二阶响应取自然角频率 4 rad/s。三列分别对应阻尼比 0.3、0.5、0.7。时间单位为秒。\n\n'
    'PI 与 PID 均采用单位阶跃、零初始条件、对象 4/(s²+2.4s+4)，步长 0.01 秒。Kp=3，Ki=2，Kd 分别为 0、0.65。微分作用于测量值，执行器限幅 [0,1.4]，超过限幅且误差同向时冻结积分。先更新速度，再用新速度更新位置。后缀 y 表示输出，u 表示执行器输入。\n',encoding='utf8')
with zipfile.ZipFile(register('net','net3','实验资源与示例代码.zip'),'w',zipfile.ZIP_DEFLATED) as z:
    z.writestr('README.md','# 拆帧练习\n\n不需要联网。依次向解析器送入 chunks，检查输出、剩余字节和截断帧。\n')
    z.writestr('frames.py','def encode(payload):\n    return len(payload).to_bytes(4, "big") + payload\n\ndata = encode(b"HELLO") + encode(b"OK")\nchunks = [data[:2], data[2:7], data[7:11], data[11:]]\nassert b"".join(chunks) == data\n')
    z.writestr('cases.csv','hex,expected\n0000000548454c4c4f,HELLO\n000000024f4b,OK\n0000000341,truncated\n')
with zipfile.ZipFile(register('os','os2','实验 1 · Shell 实现.zip'),'w',zipfile.ZIP_DEFLATED) as z:
    z.writestr('README.md','# 管道验收\n\n画出每步读写端的持有者，记录进程回收次序。比较正常结束和父进程忘记关闭写端两种情况。\n')
    z.writestr('cases.csv','input,expected\nprintf abc | wc -c,3\nprintf aaab | tr a x | wc -c,4\nprintf abc | tr b c,acc\n')
    z.writestr('trace.csv','process,read_end,write_end,exit_status\nparent,,,\nproducer,,,\nconsumer,,,\n')
doc=Document()
doc.add_heading('数字特征与分布 · 公式核对单',0)
for title,body in [('期望','离散情形对取值按概率加权求和。连续情形对 x f(x) 在支撑集积分，先检查绝对可积性。'),('方差','Var(X)=E[X²]−E[X]²。常数平移不改变方差，缩放 a 倍则方差乘以 a²。'),('协方差','Cov(X,Y)=E[XY]−E[X]E[Y]。有限二阶矩下独立蕴含不相关，逆命题一般不成立。'),('尾概率','对正数 t，P(|X−μ|≥t)≤Var(X)/t²。若界大于 1，可直接用 1。')]:
    doc.add_heading(title,1)
    doc.add_paragraph(body)
doc.save(register('math','math2','习题 4 · 参考公式.docx'))
output(register('ml','ml2','作业 2 · notebook.ipynb'),dict(nbformat=4,nbformat_minor=5,metadata={},cells=[
    dict(id='intro',cell_type='markdown',metadata={},source=['# 线性回归实验\n','把配套 CSV 与本文件放在同一目录，先运行基线，再补充小批量梯度下降和五折交叉验证。']),
    dict(id='baseline',cell_type='code',metadata={},execution_count=None,outputs=[],source=['import numpy as np\n','from pathlib import Path\n','path = next(p for p in Path(".").glob("*.csv") if p.stem in ("regression_lab", "回归与交叉验证 · 合成样本"))\n','x, y = np.loadtxt(path, delimiter=",", skiprows=1).T\n','X = np.column_stack([x, np.ones_like(x)])\n','print(np.linalg.lstsq(X, y, rcond=None)[0])'])]))
output(PACK/'demo_catalog.json',catalog)
output(ROOT/'demo/src/demoFiles.json',[dict(id=r['id'],courseId=r['course_id'],name=r['name'],size=str(max(1,round((DOCS/r['filename']).stat().st_size/1024)))+' KB',kind=r['kind']) for r in catalog])
print('New documents:',len(catalog))
