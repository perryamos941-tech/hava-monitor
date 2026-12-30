"""Read-only evidence check. Never dispatch, merge, or deploy from here."""
import datetime as dt
import json
import pathlib
import sys

def effective(row):
    """Legacy failed lists include carried errors, so use a conservative lower bound."""
    n=row.get('checked')
    if row.get('event') not in ('schedule','watchdog') or type(n) is not int or n<=0:
        return False
    if 'successful' in row:
        k=row['successful']
        return type(k) is int and 0<k<=n
    failures=row.get('failed',[])
    return isinstance(failures,list) and len(failures)<n

def last_effective(data,event):
    key='last_schedule' if event=='schedule' else 'last_backup'
    stamp=data.get(key)
    rows=[r for r in data.get('history',[]) if r.get('event')==event]
    if any(r.get('at')==stamp and not effective(r) for r in rows):
        return max((r['at'] for r in rows if effective(r) and r['at']<stamp),default=None)
    return stamp

def check(data, now, since, evidence=None):
    start=now-dt.timedelta(hours=24)
    if since>start:
        raise ValueError('尚未觀察滿 24 小時')
    events={}
    for row in data['history']:
        at=dt.datetime.fromisoformat(row['at'])
        if evidence is not None:
            proof=evidence.get(row['at'],{})
            if not proof.get('deployed') or proof.get('event')!=row['event']:continue
            if row.get('run_id') and str(proof.get('id'))!=str(row['run_id']):continue
            if 'successful' not in row:row=dict(row,successful=proof.get('ok'))
        if start<=at<=now and effective(row):
            events[at]=row
    times=[start]+sorted(events)+[now]
    gap=max((y-x).total_seconds() for x,y in zip(times,times[1:]))
    failed=[k for k,s in data['sources'].items() if s.get('error')]
    print('24h', {k:sum(r['event']==k for r in events.values()) for k in ('schedule','watchdog')},
          'max gap (min)',round(gap/60,1),'snapshots with errors',sum(bool(r.get('failed')) for r in events.values()),'current errors',failed)
    if not events or gap>=3600 or failed:
        raise ValueError('自動同步空檔達一小時或仍有失敗來源，暫緩發布')
    print('排程時間窗通過。另須核實 Actions 來源、Pages 部署、候選版回歸及授權。')

if __name__=='__main__':
    if len(sys.argv) not in (3,4):sys.exit('Usage: python scripts/verify_window.py current.json observation_start_ISO8601 [verified_runs.json]')
    check(json.loads(pathlib.Path(sys.argv[1]).read_text()),dt.datetime.now(dt.timezone.utc),dt.datetime.fromisoformat(sys.argv[2]),json.loads(pathlib.Path(sys.argv[3]).read_text()) if len(sys.argv)==4 else None)
