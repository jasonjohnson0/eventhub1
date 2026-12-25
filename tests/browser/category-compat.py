# SIMULATED: runs against the local stand-in backend, which accepts any
# category. These checks prove the app refuses an unsupported category
# itself, before the database is asked. Which categories the real database
# accepts is taken from the migration files (tests/unit/category-support.mjs),
# not from a live check.
import asyncio, base64, json, os, datetime
from pathlib import Path
from playwright.async_api import async_playwright, expect
S=Path('/tmp/browser/category-compat/screenshots'); S.mkdir(parents=True,exist_ok=True)
BASE=os.environ.get('APP_URL','http://127.0.0.1:5199'); MOCK=os.environ.get('MOCK_URL','http://127.0.0.1:54199')
COORD='11111111-1111-1111-1111-111111111111'
expect.set_options(timeout=20_000)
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
        page=await context.new_page(); errors=[]
        page.on('pageerror',lambda e:errors.append(str(e)))
        req=context.request
        async def events(): return await (await req.get(MOCK+'/__events')).json()
        async def subs(): return await (await req.get(MOCK+'/__submissions')).json()
        try:
            # ---- public submission form ------------------------------------------------
            await page.goto(BASE+'/submit-event?c=riverside',wait_until='domcontentloaded')
            await expect(page.get_by_text('Submitting to',exact=False)).to_be_visible()
            await expect(page.get_by_test_id('category-availability')).to_be_visible()
            await page.get_by_role('combobox',name='Category',exact=True).click()
            await expect(page.get_by_role('option',name='Music — not available yet',exact=True)).to_be_disabled()
            await expect(page.get_by_role('option',name='Food & Drink — not available yet',exact=True)).to_be_disabled()
            assert await page.get_by_role('option').filter(has_text='not available yet').count()==10
            await page.get_by_role('option',name='Workshop',exact=True).click()
            await expect(page.get_by_role('combobox',name='Category',exact=True)).to_have_text('Workshop')
            print('PASS (simulated) submit form: the 10 categories that cannot be saved yet are shown but cannot be picked; the 7 others can')
            await page.screenshot(path=str(S/'submit.png'))
            # ---- an older submission that already carries such a category ---------------
            await req.post(MOCK+'/rest/v1/event_submissions',data={'coordinator_id':COORD,'submitted_by_email':'band@example.com','status':'pending','event_data':{'title':'Porch Concert','start_time':'2027-06-05T23:00:00Z','end_time':'2027-06-06T01:00:00Z','category':'music'}})
            await page.evaluate("s=>localStorage.setItem('sb-127-auth-token',s)",session(COORD,'coord@example.com'))
            before=len(await events())
            await page.goto(BASE+'/submissions',wait_until='domcontentloaded')
            issue=page.get_by_test_id('submission-category-issue')
            await expect(issue).to_contain_text("The category “Music” can't be saved yet")
            await expect(issue).to_contain_text('It will not be changed for you')
            approve=page.get_by_role('button',name='Approve & publish')
            await expect(approve).to_be_disabled()
            assert len(await events())==before
            await page.screenshot(path=str(S/'review.png'))
            await page.get_by_role('combobox',name='Category for Porch Concert',exact=True).click()
            await expect(page.get_by_role('option',name='Arts — not available yet',exact=True)).to_be_disabled()
            await page.get_by_role('option',name='Social',exact=True).click()
            await expect(approve).to_be_enabled()
            await approve.click()
            await expect(page.get_by_text('Published to the calendar',exact=True)).to_be_visible()
            made=[e for e in await events() if e.get('title')=='Porch Concert']
            assert len(made)==1 and made[0]['category']=='social',made
            kept=[s for s in await subs() if s['event_data']['title']=='Porch Concert'][0]
            assert kept['event_data']['category']=='music',"the submitter's own words were rewritten"
            print("PASS (simulated) review: an unsupported category blocks approval with the reason; the reviewer's own choice is used; the submission keeps what was sent")
            # ---- the event form a coordinator uses ----------------------------------------
            await page.set_viewport_size({'width':390,'height':900})
            await page.goto(BASE+'/submit-event?c=riverside',wait_until='domcontentloaded')
            await expect(page.get_by_test_id('category-availability')).to_be_visible()
            wide=await page.evaluate('document.documentElement.scrollWidth-document.documentElement.clientWidth')
            assert wide<=1,wide
            assert not errors,errors
            print('PASS (simulated) category note fits 390px; no page errors')
        except Exception:
            print((await page.locator('body').aria_snapshot())[:6000]); raise
        finally:
            await b.close()
asyncio.run(main())
