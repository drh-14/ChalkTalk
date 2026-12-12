#!/usr/bin/env python3
"""Disposable application-phase benchmark, NOT the complete smoke suite.
Runs canonical launcher through a Docker shim that restricts final app startup to
non-host-monitoring services. Does not edit application/Compose/test sources.
Only removes resources with this invocation's exact project label.
"""
import datetime, hashlib, json, os, pathlib, re, shutil, signal, socket, subprocess, sys, tempfile, time, uuid
ROOT = pathlib.Path(subprocess.check_output(['git','rev-parse','--show-toplevel'], cwd=pathlib.Path(__file__).resolve().parent, text=True).strip())
UNCACHED = os.environ.get('CT_TIMING_UNCACHED_FIRST_BUILD') == '1'
LABEL = os.environ.get('CT_TIMING_LABEL', '')
if LABEL not in ['', 'before-seeding-', 'after-seeding-']: raise SystemExit('Unsupported diagnostic label')
OUT = pathlib.Path(__file__).resolve().parent / (LABEL + ('local-uncached-phase-results.json' if UNCACHED else 'local-phase-results.json'))
DOCKER = shutil.which('docker')
HOST = os.environ.get('CT_TIMING_DOCKER_HOST')
if not HOST: raise SystemExit('Set CT_TIMING_DOCKER_HOST explicitly for the approved disposable benchmark backend')
PROJECT = 'ct-modular-timing-' + uuid.uuid4().hex[:12]
TMPDIR = ROOT/'test-results'
TMPDIR.mkdir(parents=True, exist_ok=True)
PRIVATE = pathlib.Path(tempfile.mkdtemp(prefix=PROJECT+'-', dir=TMPDIR))
EVENTS = PRIVATE/'phases.jsonl'
CYCLE = PRIVATE/'cycle'
RESULT = {'project':PROJECT, 'source_head':subprocess.check_output(['git','rev-parse','HEAD'],cwd=ROOT,text=True).strip(), 'working_tree_patch_sha256':hashlib.sha256(subprocess.check_output(['git','diff','--binary'],cwd=ROOT)).hexdigest(), 'platform':'Colima linux/aarch64; existing shared image/layer cache, fresh owned volumes', 'uncached_first_build':UNCACHED, 'resources':{'memory_gib':8,'cpus':2,'data_disk_gib':50}, 'scope':'application-only diagnostic; no monitoring/host mounts; not smoke-suite pass', 'cycles':[], 'cleanup':[]}

def docker(*args, check=True):
    p=subprocess.run([DOCKER,'--host',HOST,*args],capture_output=True,text=True)
    if check and p.returncode: raise RuntimeError('Owned Docker operation failed: '+args[0])
    return p

def free_port():
    s=socket.socket();s.bind(('127.0.0.1',0));p=s.getsockname()[1];s.close();return p

# Constants are embedded because the launcher deliberately clears inherited env.
shim = '''#!PYTHON
import datetime,json,os,pathlib,re,subprocess,sys,time
D=DOCKER;H=HOST;P=PROJECT;E=EVENTS;C=CYCLE;U=UNCACHED;
args=sys.argv[1:]
if not args or args[0]!='compose' or '--project-name' not in args or args[args.index('--project-name')+1]!=P:
 raise SystemExit('Refusing operation outside exact owned Compose project')
ops=['config','stop','build','up','run'];i=next((i for i,a in enumerate(args) if a in ops),None)
if i is None:raise SystemExit('Unexpected operation')
op=args[i];tail=args[i+1:];phase=op
if op=='build' and U and pathlib.Path(C).read_text().strip()=='fresh-volumes':args.append('--no-cache')
if op=='up':
 phase='app-readiness' if 'api' in tail else 'database-readiness' if 'postgres' in tail else 'store-readiness'
 if 'api' in tail:
  # Diagnostic slice only: never create host-PID/root-mounted exporters.
  args=args[:i+1]+['-d','--wait','--wait-timeout','240','api','worker','collaboration','web','gateway']
if op=='run':phase='runtime-'+('check' if 'check' in tail else 'prepare')
if op=='stop':phase='gate-stop'
t=time.monotonic();started=datetime.datetime.now(datetime.timezone.utc).isoformat();signals=[];install=None;installs=[]
p=subprocess.Popen([D,'--host',H,*args],stdout=subprocess.PIPE,stderr=subprocess.STDOUT,text=True,env={**os.environ,'BUILDKIT_PROGRESS':'plain'})
for line in p.stdout:
 now=time.monotonic()
 if 'Installing container dependencies for the current Node runtime and lockfile' in line:install=now
 if re.search(r'added \\d+ packages.* in ',line):
  signals.append(line.strip())
  if install is not None:installs.append(round(now-install,3));install=None
 if op=='build' and re.search(r'#[0-9]+.*(RUN npm ci|RUN apt-get|DONE [0-9]|CACHED|load metadata|pulling|exporting|unpacking|naming to|load build context|transferring context)',line):signals.append(line.strip())
 if op=='build' and re.search(r'ERROR|failed to|no space|npm error|ENOSPC',line,re.I):signals.append(re.sub(r'https?://[^ \\s]+','<url>',line.strip()))
p.wait()
row={'cycle':pathlib.Path(C).read_text().strip(),'phase':phase,'started':started,'seconds':round(time.monotonic()-t,3),'status':p.returncode,'dependency_install_seconds':installs,'signals':signals}
with open(E,'a') as f:f.write(json.dumps(row)+'\\n')
# Preserve canonical sanitized output only; no raw runtime errors/credential text.
if op=='config':pass
else:print('[TIMING] '+phase+' '+str(row['seconds'])+'s',flush=True)
raise SystemExit(p.returncode)
'''.replace('PYTHON',sys.executable)
for key,value in [('DOCKER',DOCKER),('HOST',HOST),('PROJECT',PROJECT),('EVENTS',str(EVENTS)),('CYCLE',str(CYCLE)),('UNCACHED',UNCACHED)]:
    shim=shim.replace('='+key+';', '='+repr(value)+';')
(PRIVATE/'docker').write_text(shim);(PRIVATE/'docker').chmod(0o700)
envfile=PRIVATE/'fixture.env'
envfile.write_text('\n'.join(['LOCAL_DATABASE_ENABLED=true','LOCAL_OBJECT_STORE_ENABLED=true','AUTH_TOKEN_SECRET=synthetic-authentication-secret-32-characters','METRICS_TOKEN=synthetic-monitoring-secret-at-least-32-characters','GRAFANA_ADMIN_PASSWORD=synthetic-grafana-password','DOMAIN=localhost','WEB_PORT='+str(free_port()),'GRAFANA_PORT='+str(free_port()),'EMAIL_PROVIDER=resend','EMAIL_FROM=ChalkTalk <mail@example.test>','RESEND_API_KEY=synthetic'])+'\n');envfile.chmod(0o600)
try:
    for cycle in ['fresh-volumes','retained-volumes']:
        CYCLE.write_text(cycle);start=datetime.datetime.now(datetime.timezone.utc);t=time.monotonic()
        child=subprocess.Popen(['/bin/sh',str(ROOT/'deployment/local/start.sh'),'--env-file',str(envfile),'--project-name',PROJECT],cwd=ROOT,env={**os.environ,'PATH':str(PRIVATE)+os.pathsep+os.environ['PATH'],'TMPDIR':str(TMPDIR)},stdout=subprocess.PIPE,stderr=subprocess.PIPE,text=True,start_new_session=True)
        try:
            child.communicate(timeout=1200)
        except subprocess.TimeoutExpired:
            os.killpg(child.pid,signal.SIGTERM)
            try: child.communicate(timeout=10)
            except subprocess.TimeoutExpired:
                os.killpg(child.pid,signal.SIGKILL);child.communicate()
            raise RuntimeError('Bounded fixture timed out; owned child process group terminated')
        p=child
        entry={'name':cycle,'seconds':round(time.monotonic()-t,3),'status':p.returncode,'services':[]}
        ids=docker('ps','-aq','--filter','label=com.docker.compose.project='+PROJECT).stdout.split()
        for id in ids:
            info=json.loads(docker('inspect',id).stdout)[0];service=info['Config']['Labels'].get('com.docker.compose.service')
            assert service not in ['node-exporter','node-exporter-network','prometheus','grafana','loki','alloy']
            logs=docker('logs','--since',start.isoformat(),'--timestamps',id,check=False);lines=(logs.stdout+'\n'+logs.stderr).splitlines();install=None;deps=[]
            for line in lines:
                if 'Installing container dependencies for the current Node runtime and lockfile' in line:install=line.split(' ',1)[0]
                if re.search(r'added \d+ packages.* in ',line):deps.append({'start':install,'end':line.split(' ',1)[0], 'summary':line.split(' ',1)[-1]})
            entry['services'].append({'service':service,'created':info['Created'],'started':info['State'].get('StartedAt'),'health':info['State'].get('Health',{}).get('Status'),'dependency_installs':deps})
        end=datetime.datetime.now(datetime.timezone.utc)
        events=docker('events','--since',start.isoformat(),'--until',end.isoformat(),'--filter','label=com.docker.compose.project='+PROJECT,'--format','{{json .}}').stdout
        entry['health_events']=[{'service':e['Actor']['Attributes'].get('com.docker.compose.service'),'action':e['Action'],'timeNano':e['timeNano']} for e in map(json.loads,events.splitlines()) if e.get('Action','').startswith('health_status')]
        RESULT['cycles'].append(entry)
        print(json.dumps({'cycle':cycle,'seconds':entry['seconds'],'status':p.returncode}),flush=True)
        if p.returncode:raise RuntimeError('Phase fixture launcher failed; no full-suite claim')
except Exception as e:
    RESULT['error']=str(e)
finally:
    # Exact project label and exact captured IDs only, never global prune/default project.
    for kind,listing,remove in [('containers',['ps','-aq'],['rm','-f']),('volumes',['volume','ls','-q'],['volume','rm']),('networks',['network','ls','-q'],['network','rm'])]:
        t=time.monotonic();ids=docker(*listing,'--filter','label=com.docker.compose.project='+PROJECT,check=False).stdout.split()
        statuses=[]
        for id in ids:statuses.append(docker(*remove,id,check=False).returncode)
        RESULT['cleanup'].append({'kind':kind,'count':len(ids),'seconds':round(time.monotonic()-t,3),'statuses':statuses})
    # Remove only build tags created in this exact namespace, never shared image IDs.
    tags=docker('image','ls','--format','{{.Repository}}:{{.Tag}}',check=False).stdout.splitlines()
    for tag in tags:
        if tag.startswith(PROJECT+'-'):docker('image','rm',tag,check=False)
    RESULT['phases']=[json.loads(x) for x in EVENTS.read_text().splitlines()] if EVENTS.exists() else []
    OUT.write_text(json.dumps(RESULT,indent=2)+'\n')
    shutil.rmtree(PRIVATE)
    print('Evidence: '+str(OUT),flush=True)
if 'error' in RESULT:raise SystemExit(1)
