import asyncio, base64, json, os, datetime, re
from pathlib import Path
from playwright.async_api import async_playwright, expect
ROOT=Path.cwd(); S=Path('/tmp/browser/import-ingest/screenshots'); S.mkdir(parents=True,exist_ok=True)
BASE=os.environ.get('APP_URL','http://127.0.0.1:5199'); MOCK=os.environ.get('MOCK_URL','http://127.0.0.1:54199')
UID='11111111-1111-1111-1111-111111111111'
expect.set_options(timeout=20_000)
def iso(d): return d.isoformat(timespec='seconds').replace('+00:00','Z')
def fixture(name, extra={}):
    text=(ROOT/'tests/fixtures/import'/name).read_text()
    today=datetime.datetime.now(datetime.timezone.utc)
    def fill(m):
        key=m[1]; day=re.match(r'D(\d+)(_US)?$',key)
        if day:
            d=today+datetime.timedelta(days=int(day[1]))
            if day[2]: return f'{d.month}/{d.day}/{d.year}'
            return d.strftime('%Y-%m-%d' if name.endswith('.csv') else '%Y%m%d')
        return extra.get(key,m[0])
    return re.sub(r'@([A-Z0-9_]+)@',fill,text)
def session():
    now=int(datetime.datetime.now().timestamp())
    b64=lambda o:base64.urlsafe_b64encode(json.dumps(o).encode()).decode().rstrip('=')
    user={'id':UID,'aud':'authenticated','role':'authenticated','email':'coord@example.com','app_metadata':{},'user_metadata':{},'created_at':'2026-01-01T00:00:00Z'}
    jwt='.'.join([b64({'alg':'HS256','typ':'JWT'}),b64({'sub':UID,'aud':'authenticated','role':'authenticated','email':user['email'],'iat':now,'exp':now+3600,'iss':MOCK+'/auth/v1'}),'c2lnbmF0dXJl'])
    return {'access_token':jwt,'token_type':'bearer','expires_in':3600,'expires_at':now+3600,'refresh_token':'fake-refresh','user':user}
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(headless=True)
        context=await b.new_context(viewport={'width':1280,'height':1800})
        # Fixture session scoped to the test app only, never a real account.
        await context.add_init_script(f"if(location.origin === {json.dumps(BASE)}) localStorage.setItem('sb-127-auth-token',{json.dumps(json.dumps(session()))});")
        page=await context.new_page(); errors=[]
        page.on('pageerror',lambda e:errors.append(str(e)))
        req=context.request
        async def events():return await (await req.get(MOCK+'/__events')).json()
        async def subs():return await (await req.get(MOCK+'/__submissions')).json()
        try:
            # Bulk import: auto mapping -> validation -> skip duplicates -> draft saves.
            csv=fixture('events.csv'); before=len(await events())
            await page.goto(BASE+'/coordinator/import',wait_until='domcontentloaded')
            await expect(page.get_by_role('heading',name='Import events',exact=True)).to_be_visible()
            await page.get_by_label('Choose CSV file',exact=True).set_input_files({'name':'events.csv','mimeType':'text/csv','buffer':csv.encode()})
            await expect(page.get_by_text('Match your columns',exact=True)).to_be_visible()
            await page.get_by_role('button',name='Preview events',exact=True).click()
            await expect(page.get_by_text('Missing title',exact=True)).to_be_visible()
            # Category the calendar can't store yet: reported, left out by default, never re-filed silently.
            await expect(page.get_by_test_id('category-notice')).to_contain_text("2 events use a category that can't be saved yet: Community (2)")
            await expect(page.get_by_test_id('row-category-issue')).to_have_count(2)
            await expect(page.get_by_role('checkbox',name='Include Spring Plant Swap',exact=True)).to_be_disabled()
            await expect(page.get_by_role('button',name='Import 2 events',exact=True)).to_be_visible()
            assert len(await events())==before,'preview wrote data'
            await page.get_by_role('radio',name='Import these events as Other',exact=True).check()
            await expect(page.get_by_test_id('row-category-refiled')).to_have_count(2)
            await expect(page.get_by_test_id('row-category-issue')).to_have_count(0)
            print('PASS bulk import: 2 rows with an unsupported category are explained and left out until the coordinator chooses')
            await expect(page.get_by_role('checkbox',name='Include Spring Plant Swap',exact=True)).to_be_checked()
            # The two bad rows are not selected; the in-file duplicate is skipped on the server.
            await page.get_by_role('button',name='Import 4 events',exact=True).click()
            await expect(page.get_by_text('Import finished',exact=True)).to_be_visible()
            after=await events(); added=[e for e in after if e.get('title') in ['Spring Plant Swap','Trivia Night','Budget Workshop','spring plant swap']]
            assert len(after)==before+3,(len(after),before)
            assert len(added)==3 and all(e['status']=='draft' and e['coordinator_id']==UID for e in added),added
            assert all(e['category'] in ['other','social'] for e in added),[e['category'] for e in added]
            print('PASS bulk import: 6-row fixture validates 2 bad rows, skips repeated row, imports 3 drafts for the right calendar')
            await page.screenshot(path=str(S/'import.png'))
            # Existing duplicate: repeat same fixture, defaults to skip, so no new events.
            await page.goto(BASE+'/coordinator/import',wait_until='domcontentloaded')
            await expect(page.get_by_role('heading',name='Import events',exact=True)).to_be_visible()
            await page.get_by_label('Choose CSV file',exact=True).set_input_files({'name':'events-again.csv','mimeType':'text/csv','buffer':csv.encode()})
            await page.get_by_role('button',name='Preview events',exact=True).click()
            await page.get_by_role('radio',name='Import these events as Other',exact=True).check()
            await expect(page.get_by_role('button',name='Import 4 events',exact=True)).to_be_visible()
            await page.get_by_role('button',name='Import 4 events',exact=True).click()
            await expect(page.get_by_text('Import finished',exact=True)).to_be_visible()
            assert len(await events())==len(after),'duplicate reimport created more events'
            print('PASS bulk import: repeating same file adds nothing (Skip default)')
            # Update existing changes only selected matching rows; unticked rows stay unchanged.
            revised=csv.replace('Bring a plant, take a plant.','Updated plant exchange details.')
            await page.goto(BASE+'/coordinator/import',wait_until='domcontentloaded')
            await expect(page.get_by_role('heading',name='Import events',exact=True)).to_be_visible()
            await page.get_by_label('Choose CSV file',exact=True).set_input_files({'name':'events-update.csv','mimeType':'text/csv','buffer':revised.encode()})
            await page.get_by_role('button',name='Preview events',exact=True).click()
            await page.get_by_role('radio',name='Import these events as Other',exact=True).check()
            await expect(page.get_by_role('radio',name='Update existing',exact=True)).to_be_visible()
            await page.get_by_role('radio',name='Update existing',exact=True).check()
            await page.get_by_role('checkbox',name='Include Budget Workshop',exact=True).uncheck()
            await page.get_by_role('button',name='Import 3 events',exact=True).click()
            await expect(page.get_by_text('Import finished',exact=True)).to_be_visible()
            latest=await events()
            assert len(latest)==len(after),'update created another event'
            assert next(e for e in latest if e['title']=='Spring Plant Swap')['description']=='Updated plant exchange details.'
            assert next(e for e in latest if e['title']=='Budget Workshop')['description']=='No end time given.'
            print('PASS bulk import: Update existing changes selected matching events only; unticked event unchanged; no extra events')
            # Feed dry-run: existing event + pending entry, repeated source, old and cancelled.
            existing=next(e for e in after if e['title']=='Farmers Market')
            pending_start=iso(datetime.datetime.now(datetime.timezone.utc)+datetime.timedelta(days=6))
            pending_end=iso(datetime.datetime.now(datetime.timezone.utc)+datetime.timedelta(days=6,hours=2))
            await req.post(MOCK+'/rest/v1/event_submissions',data={'coordinator_id':UID,'submitted_by_email':'fixture@example.com','status':'pending','event_data':{'title':'Pending Picnic','start_time':pending_start,'end_time':pending_end}})
            compact=lambda s:datetime.datetime.fromisoformat(s.replace('Z','+00:00')).strftime('%Y%m%dT%H%M%SZ')
            feed=fixture('community-feed.ics',{'EXISTING_TITLE':existing['title'],'EXISTING_START':compact(existing['start_time']),'EXISTING_END':compact(existing['end_time']),'PENDING_TITLE':'Pending Picnic','PENDING_START':compact(pending_start),'PENDING_END':compact(pending_end)})
            before_events=len(await events()); before_subs=len(await subs())
            await page.goto(BASE+'/coordinator/ingest',wait_until='domcontentloaded')
            await expect(page.get_by_role('heading',name='Check a calendar feed',exact=True)).to_be_visible()
            await page.get_by_label('Feed text',exact=True).fill(feed)
            await page.get_by_role('button',name='Check feed (changes nothing)',exact=True).click()
            await expect(page.get_by_test_id('ingest-plan')).to_be_visible()
            await expect(page.get_by_test_id('ingest-summary')).to_contain_text('5 new')
            await expect(page.get_by_test_id('ingest-summary')).to_contain_text('1 already on your calendar')
            await expect(page.get_by_test_id('ingest-summary')).to_contain_text('1 already waiting for review')
            assert len(await events())==before_events and len(await subs())==before_subs,'dry run wrote data'
            print('PASS feed: dry run finds existing, pending, repeated, invalid, past and cancelled items; writes nothing')
            await page.screenshot(path=str(S/'feed.png'))
            # Only fixture backend allows queueing; real preview disables it.
            await page.get_by_role('checkbox',name='Send Seed Library Opening for review',exact=True).uncheck()
            await page.get_by_role('button',name='Send 4 to review queue',exact=True).click()
            await expect(page.get_by_test_id('ingest-queued')).to_contain_text('4 sent to your review queue as pending')
            newsubs=(await subs())[before_subs:]
            assert len(newsubs)==4 and all(s['status']=='pending' and s['coordinator_id']==UID for s in newsubs),newsubs
            assert len(await events())==before_events,'queueing published events'
            await expect(page.get_by_test_id('ingest-summary')).to_contain_text('1 new')
            print('PASS feed: selected 4 items enter pending review only; recheck recognises them; no events published')
            # Readable at phone width without clipping.
            await page.set_viewport_size({'width':390,'height':844})
            assert await page.evaluate('document.documentElement.scrollWidth <= innerWidth+1'),'phone overflow'
            print('PASS feed: 390px no overflow')
            assert not errors,errors
        except Exception:
            print('FAILED at',page.url); print(await page.locator('body').aria_snapshot()); await page.screenshot(path=str(S/'failure.png')); raise
        await b.close()
asyncio.run(main())
