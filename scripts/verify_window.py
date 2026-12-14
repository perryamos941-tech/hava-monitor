"""Read-only evidence check. Never dispatch, merge, or deploy from here."""
import datetime as dt
import json
import pathlib
import sys

def check(data, now, since):
    start=now-dt.timedelta(hours=24)
    if since>start:
        raise ValueError('尚未觀察滿 24 小時')
    events={}
    for row in data['history']:
        at=dt.datetime.fromisoformat(row['at'])
        if start<=at<=now and row['event'] in ('schedule','watchdog') and row.get('checked',0)>0:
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
    if len(sys.argv)!=3:sys.exit('Usage: python scripts/verify_window.py current.json observation_start_ISO8601')
    check(json.loads(pathlib.Path(sys.argv[1]).read_text()),dt.datetime.now(dt.timezone.utc),dt.datetime.fromisoformat(sys.argv[2]))
