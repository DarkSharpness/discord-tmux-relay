import importlib.util,pathlib,subprocess,sys,tempfile,time
s=importlib.util.spec_from_file_location('current_session',pathlib.Path(__file__).with_name('current-session.py'));m=importlib.util.module_from_spec(s);s.loader.exec_module(m)

A='f6a22225-6e12-4da3-87b9-102c3ce02f1a';B='c0a3f3bc-8799-4139-9b21-1c79b0b1f959'
# A child process stands in for agy: it holds presence/<id>.lock files open, as agy 1.5.20 does
# for the conversation it shows.
HOLD="import sys,time\nfs=[open(p,'a') for p in sys.argv[1:]]\nprint('ready',flush=True)\ntime.sleep(60)"
def holding(paths):
    p=subprocess.Popen([sys.executable,'-c',HOLD,*map(str,paths)],stdout=subprocess.PIPE,text=True);p.stdout.readline();return p

with tempfile.TemporaryDirectory() as tmp:
    home=pathlib.Path(tmp,'antigravity-cli');(home/'presence').mkdir(parents=True)
    t=lambda pid:{'pid':pid,'start':'1','cwd':tmp,'agent':'agy','title':'  agy  test  '}
    p=holding([home/'presence'/(A+'.lock')])
    try:
        r=m.resolve(t(p.pid))
        assert r['id']==A and r['agent']=='agy' and r['title']=='agy test',r
        assert r['log']==str(home/'brain'/A/'.system_generated'/'logs'/'transcript_full.jsonl'),r
    finally:p.kill()
    p=holding([home/'other.lock'])
    try:assert m.resolve(t(p.pid))['pending'] is True,'no presence lock: pending, not guessed'
    finally:p.kill()
    p=holding([home/'presence'/(A+'.lock'),home/'presence'/(B+'.lock')])
    try:
        try:m.resolve(t(p.pid))
        except ValueError:pass
        else:raise AssertionError('Two open conversations must fail closed')
    finally:p.kill()
    p=holding([home/'presence'/'not-a-uuid.lock'])
    try:assert m.resolve(t(p.pid))['pending'] is True,'non-UUID lock names are ignored'
    finally:p.kill()
print('PASS: Antigravity (agy) session comes from the presence lock agy holds open; transcript path from the lock home; none -> pending; two -> refused.')
