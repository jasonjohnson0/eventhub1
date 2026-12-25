# SIMULATED: runs against the local stand-in backend and a browser tab's own
# storage. It proves the practice review queue never writes anywhere; it does
# not prove anything about a real review queue or real storage.
import asyncio, base64, json, os, datetime, re
from pathlib import Path
from playwright.async_api import async_playwright, expect
ROOT=Path.cwd(); S=Path('/tmp/browser/feed-practice/screenshots'); S.mkdir(parents=True,exist_ok=True)
BASE=os.environ.get('APP_URL','http://127.0.0.1:5199'); MOCK=os.environ.get('MOCK_URL','http://127.0.0.1:54199')
COORD='11111111-1111-1111-1111-111111111111'; TENANT='b2000000-0000-4000-8000-000000000001'
KEY='eventhub.feed-practice.v1'
expect.set_options(timeout=20_000)
def fixture(name):
    text=(ROOT/'tests/fixtures/import'/name).read_text()
    today=datetime.datetime.now(datetime.timezone.utc)
    def fill(m):
        day=re.match(r'D(\d+)$',m[1])
        if day: return (today+datetime.timedelta(days=int(day[1]))).strftime('%Y%m%d')
        return {'EXISTING_TITLE':'Nowhere Fair','PENDING_TITLE':'Nobody Picnic','EXISTING_START':'20400101T150000Z','EXISTING_END':'20400101T160000Z','PENDING_START':'20400102T150000Z','PENDING_END':'20400102T160000Z'}.get(m[1],m[0])
    return re.sub(r'@([A-Z0-9_]+)@',fill,text)
def session(uid,email):
    now=int(datetime.datetime.now().timestamp())
    b64=lambda o:base64.urlsafe_b64encode(json.dumps(o).encode()).decode().rstrip('=')
    user={'id':uid,'aud':'authenticated','role':'authenticated','email':email,'app_metadata':{},'user_metadata':{},'created_at':'2026-01-01T00:00:00Z'}
    jwt='.'.join([b64({'alg':'HS256','typ':'JWT'}),b64({'sub':uid,'aud':'authenticated','role':'authenticated','email':email,'iat':now,'exp':now+3600,'iss':MOCK+'/auth/v1'}),'c2lnbmF0dXJl'])
    return json.dumps({'access_token':jwt,'token_type':'bearer','expires_in':3600,'expires_at':now+3600,'refresh_token':'fake-refresh','user':user})
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(headless=True)
        context=await b.new_context(viewport={'width':1280,'height':1800})
        # Fixture session for the test app only; set once so a test can switch calendars.
        await context.add_init_script(f"if(location.origin==={json.dumps(BASE)} && !localStorage.getItem('sb-127-auth-token')) localStorage.setItem('sb-127-auth-token',{json.dumps(session(COORD,'coord@example.com'))});")
        page=await context.new_page(); errors=[]; writes=[]
        page.on('request',lambda r:writes.append(r.method+' '+r.url) if r.method!='GET' and ('/rest/v1/event' in r.url or '/storage/' in r.url) else None)
        page.on('pageerror',lambda e:errors.append(str(e)))
        req=context.request; feed=fixture('community-feed.ics')
        async def counts(): return (len(await (await req.get(MOCK+'/__events')).json()), len(await (await req.get(MOCK+'/__submissions')).json()))
        async def check_feed():
            await page.goto(BASE+'/coordinator/ingest',wait_until='domcontentloaded')
            await expect(page.get_by_role('heading',name='Check a calendar feed',exact=True)).to_be_visible()
            await page.get_by_label('Feed text',exact=True).fill(feed)
            await page.get_by_role('button',name='Check feed (changes nothing)',exact=True).click()
            await expect(page.get_by_test_id('ingest-plan')).to_be_visible()
        new_rows=page.locator('[data-testid="ingest-row"][data-verdict="new"]')
        held=page.get_by_test_id('practice-row')
        try:
            before=await counts()
            await check_feed()
            n=await new_rows.count(); assert n>=3,n
            await expect(page.get_by_test_id('practice-queue')).to_have_count(0)
            # Failure: the first chosen item fails, the rest still go in as pending.
            await page.get_by_role('checkbox',name='Make the first one fail, to practise recovering',exact=True).check()
            await page.get_by_role('button',name=f'Practise sending {n}',exact=True).click()
            out=page.get_by_test_id('practice-outcome')
            await expect(out).to_contain_text(f'{n-1} added to your practice queue as pending')
            await expect(out).to_contain_text('1 failed')
            await expect(out).to_contain_text('Simulated failure')
            await expect(held).to_have_count(n-1)
            await expect(new_rows).to_have_count(1)
            await expect(page.get_by_text('Pending (practice)',exact=True)).to_have_count(n-1)
            assert await counts()==before,'practice wrote to the backend'
            print(f'PASS (simulated) practice: {n-1} of {n} become pending practice records; the failed one stays New; backend untouched')
            await page.screenshot(path=str(S/'failed.png'))
            # Recovery: the failed item is still ticked, one click finishes it, no duplicate.
            await page.get_by_role('button',name='Practise sending 1',exact=True).click()
            await expect(out).to_contain_text('1 added to your practice queue as pending')
            await expect(held).to_have_count(n)
            await expect(new_rows).to_have_count(0)
            await expect(page.get_by_test_id('ingest-summary')).to_contain_text('0 new')
            await expect(page.get_by_role('button',name='Practise sending 0',exact=True)).to_be_disabled()
            print('PASS (simulated) practice: retry adds only the failed item; no duplicates')
            # Repeat import after a reload: the same feed has nothing new.
            await check_feed()
            await expect(page.get_by_test_id('ingest-summary')).to_contain_text('0 new')
            await expect(held).to_have_count(n)
            await expect(page.get_by_text('Waiting in your practice queue on this device').first).to_be_visible()
            print('PASS (simulated) practice: repeat check after reload recognises every practised event')
            await page.screenshot(path=str(S/'repeat.png'))
            # Another calendar in the same tab sees none of it.
            await page.evaluate("s=>localStorage.setItem('sb-127-auth-token',s)",session(TENANT,'tenant@example.com'))
            await check_feed()
            await expect(page.get_by_text('Dry run for County Today',exact=True)).to_be_visible()
            await expect(new_rows).to_have_count(n)
            await expect(page.get_by_test_id('practice-queue')).to_have_count(0)
            await page.get_by_role('button',name=f'Practise sending {n}',exact=True).click()
            await expect(held).to_have_count(n)
            await page.get_by_role('button',name='Clear practice queue',exact=True).click()
            await expect(page.get_by_test_id('practice-queue')).to_have_count(0)
            await expect(new_rows).to_have_count(n)
            await page.evaluate("s=>localStorage.setItem('sb-127-auth-token',s)",session(COORD,'coord@example.com'))
            await check_feed()
            await expect(held).to_have_count(n)
            await expect(new_rows).to_have_count(0)
            print("PASS (simulated) practice: calendars are separate; clearing one leaves the other's records")
            # A damaged saved copy is discarded and reported, not trusted.
            await page.evaluate("k=>sessionStorage.setItem(k,'{not json')",KEY)
            await check_feed()
            await expect(page.get_by_test_id('practice-reset')).to_be_visible()
            await expect(new_rows).to_have_count(n)
            await expect(page.get_by_test_id('practice-queue')).to_have_count(0)
            print('PASS (simulated) practice: unreadable saved queue is reset with a notice; the page keeps working')
            # The real Send control is separate; here it is only live against the stand-in backend.
            assert await counts()==before,'practice wrote to the backend'
            assert not writes,writes
            await page.set_viewport_size({'width':390,'height':900})
            await page.get_by_role('button',name=f'Practise sending {n}',exact=True).click()
            await expect(held).to_have_count(n)
            wide=await page.evaluate('document.documentElement.scrollWidth-document.documentElement.clientWidth')
            assert wide<=1,wide
            assert not errors,errors
            print('PASS (simulated) practice: no events or review entries written at any point; 390px no sideways scroll; no page errors')
        except Exception:
            print(await page.locator('body').aria_snapshot()); raise
        finally:
            await b.close()
asyncio.run(main())
