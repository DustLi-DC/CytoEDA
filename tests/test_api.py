import asyncio
import shutil
import time
import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient
from backend import main


def wait(client, key):
    deadline = time.monotonic()+15
    while time.monotonic() < deadline:
        result = client.get('/api/v1/audits/'+key).json()
        if result['state'] not in main.ACTIVE:
            return result
        time.sleep(.04)
    raise AssertionError('timed out')


def test_release_and_real_worker():
    with TestClient(main.app) as c:
        health = c.get('/api/v1/health').json()
        assert health['sqlite'] and health['ready'] and len(health['db']) == 64
        job = c.post('/api/v1/audits')
        assert job.status_code == 202
        result = wait(c, job.json()['id'])
        assert result['state']=='completed' and result['functions']==272 and result['input_rows']==2112
        assert health['dataset'].startswith('logic-')
        data=c.get('/api/v1/logic/0111').json()
        assert data['depth']==2 and data['graph']['target']=='0111'
        assert c.get('/api/v1/logic/00000001').status_code==200
        assert c.get('/api/v1/logic/abc').status_code==422
        assert c.get('/api/v1/audits/missing').status_code==404


def test_bounded_admission_and_cancel(tmp_path):
    async def check():
        q = main.Queue(None, tmp_path)
        jobs = [q.submit() for _ in range(main.CAPACITY)]
        with pytest.raises(HTTPException) as error:
            q.submit()
        assert error.value.status_code == 429
        for job in jobs:
            assert q.cancel(job['id'])['state']=='cancelling'
        await asyncio.gather(*q.tasks)
        assert q.cancelled==len(jobs)
        assert all(job['state']=='cancelled' for job in jobs)
    asyncio.run(check())


def test_assets_database_and_cancellation(tmp_path, monkeypatch):
    for path in ('dist','backend/data'):
        shutil.copytree(main.ROOT/path,tmp_path/path)
    shutil.copyfile(main.ROOT/'package.json',tmp_path/'package.json')
    stop = tmp_path/'stop'
    stop.touch()
    assert main.verify(tmp_path,stop)['state']=='cancelled'
    stop.unlink()
    (tmp_path/'dist/index.html').write_bytes(b'bad')
    assert main.verify(tmp_path,stop)['code']=='ASSET_MISMATCH'
    (tmp_path/'backend/data/logic.db').write_bytes(b'bad')
    monkeypatch.setattr(main,'ROOT',tmp_path)
    with TestClient(main.app) as c:
        assert c.get('/api/v1/health').status_code==503

