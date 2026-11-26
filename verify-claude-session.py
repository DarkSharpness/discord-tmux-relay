import importlib.util,json,os,pathlib,tempfile
s=importlib.util.spec_from_file_location('current_session',pathlib.Path(__file__).with_name('current-session.py'));m=importlib.util.module_from_spec(s);s.loader.exec_module(m)
with tempfile.TemporaryDirectory() as tmp:
    base=pathlib.Path(tmp);proj=base/'projects'/'-p';proj.mkdir(parents=True)
    old=proj/'3b709f4b-8003-4393-8c3c-2862963e7039.jsonl';job=proj/'264dc059-6987-4bec-9c82-d1886237b58a.jsonl'
    old.write_text(json.dumps({'type':'custom-title','customTitle':'super agent'})+'\n')
    job.write_text(json.dumps({'type':'custom-title','customTitle':'SASS verify'})+'\n')
    os.utime(old,(1,1))
    assert m.parked_transcript(base,'264dc059')==job
    assert m.parked_transcript(base,None) is None and m.parked_transcript(base,'../x') is None
    # Pane title picks the transcript even if the other one was written later.
    os.utime(job,(1,1));os.utime(old,(2,2))
    assert m.pick_parked(job,old,'✳ SASS verify') is True
    assert m.pick_parked(job,old,'✳ super agent') is False
    # No title match: the transcript written last wins.
    assert m.pick_parked(job,old,'✳ something else') is False
    os.utime(job,(3,3))
    assert m.pick_parked(job,old,'✳ something else') is True
    (proj/'264dc059-0000-0000-0000-000000000000.jsonl').write_text('')
    try:m.parked_transcript(base,'264dc059')
    except ValueError:pass
    else:raise AssertionError('Ambiguous parked job must fail closed')
print('PASS: Claude follows a parked job by pane title or recency, falls back to sessionId, refuses ambiguous jobs.')
