# SIMULATED: the stand-in backend keeps "uploaded" paths in memory and applies
# the same signed-in-only rule as the real bucket. No file is stored anywhere
# and no real storage or access rule is exercised.
import asyncio, base64, json, os, datetime
from urllib.parse import unquote
from pathlib import Path
from playwright.async_api import async_playwright, expect
S=Path('/tmp/browser/guest-submission-photos/screenshots'); S.mkdir(parents=True,exist_ok=True)
BASE=os.environ.get('APP_URL','http://127.0.0.1:5199'); MOCK=os.environ.get('MOCK_URL','http://127.0.0.1:54199')
COORD='11111111-1111-1111-1111-111111111111'; TENANT='b2000000-0000-4000-8000-000000000001'; OTHER='99999999-9999-9999-9999-999999999999'
PNG=base64.b64decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==')
expect.set_options(timeout=20_000)
def token(uid,email):
    now=int(datetime.datetime.now().timestamp())
    b64=lambda o:base64.urlsafe_b64encode(json.dumps(o).encode()).decode().rstrip('=')
    return '.'.join([b64({'alg':'HS256','typ':'JWT'}),b64({'sub':uid,'aud':'authenticated','role':'authenticated','email':email,'iat':now,'exp':now+3600,'iss':MOCK+'/auth/v1'}),'c2lnbmF0dXJl'])
def session(uid,email):
    now=int(datetime.datetime.now().timestamp())
    user={'id':uid,'aud':'authenticated','role':'authenticated','email':email,'app_metadata':{},'user_metadata':{},'created_at':'2026-01-01T00:00:00Z'}
    return json.dumps({'access_token':token(uid,email),'token_type':'bearer','expires_in':3600,'expires_at':now+3600,'refresh_token':'fake-refresh','user':user})
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(headless=True)
        context=await b.new_context(viewport={'width':1280,'height':1800})
        page=await context.new_page(); errors=[]
        page.on('pageerror',lambda e:errors.append(str(e)))
        req=context.request
        async def subs(): return await (await req.get(MOCK+'/__submissions')).json()
        async def uploads(): return await (await req.get(MOCK+'/__uploads')).json()
        field=lambda label: page.locator(f'xpath=//label[normalize-space(text())="{label}"]/following-sibling::*[self::input or self::textarea][1]')
        async def open_form():
            await page.goto(BASE+'/submit-event?c=riverside',wait_until='domcontentloaded')
            await expect(page.get_by_text('Submitting to',exact=False)).to_be_visible()
        async def fill(title):
            await field('Your email').fill('visitor@example.com')
            await field('Event title').fill(title)
            await field('Description').fill('Bring a chair.\nFree to attend.')
            await page.get_by_label('Date',exact=True).fill('2027-05-01')
            await page.get_by_label('Start time',exact=True).fill('18:00')
        async def photo(path,headers=None):
            return await req.get(f'{BASE}/api/public/event-photo/{path}',max_redirects=0,headers=headers or {})
        try:
            # ---- guest: guidance instead of a control that can only fail ------------
            await open_form()
            note=page.get_by_test_id('guest-photo-note')
            await expect(note).to_contain_text('You can send this event without a photo')
            await expect(page.get_by_role('link',name='Sign in to add a photo',exact=True)).to_be_visible()
            await expect(page.locator('#event-image')).to_have_count(0)
            await fill('Guest Fish Fry')
            await page.screenshot(path=str(S/'guest.png'))
            # ---- typed text survives a reload and a trip to sign in --------------------
            await open_form()
            await expect(page.get_by_test_id('draft-restored')).to_be_visible()
            await expect(field('Event title')).to_have_value('Guest Fish Fry')
            await expect(field('Description')).to_have_value('Bring a chair.\nFree to attend.')
            await expect(page.get_by_label('Start time',exact=True)).to_have_value('18:00')
            await page.get_by_role('link',name='Sign in to add a photo',exact=True).click()
            await page.wait_for_url('**/auth?next=**')
            assert '/submit-event?c=riverside' in unquote(page.url), page.url
            await open_form()
            await expect(field('Event title')).to_have_value('Guest Fish Fry')
            print('PASS (simulated) guest: clear photo guidance, no upload control; typed text survives reload and the sign-in detour')
            # ---- guest sends a text-only event: no upload tried, nothing lost -----------
            before=len(await subs())
            await page.get_by_role('button',name='Submit for review',exact=True).click()
            await expect(page.get_by_role('heading',name='Thanks — we got it! 🎉',exact=True)).to_be_visible()
            rows=await subs(); assert len(rows)==before+1
            row=rows[-1]['event_data']
            assert row['title']=='Guest Fish Fry' and row['image_url'] is None and rows[-1]['status']=='pending',row
            assert await uploads()==[],'a guest submission attempted an upload'
            await open_form()
            await expect(page.get_by_test_id('draft-restored')).to_have_count(0)
            await expect(field('Event title')).to_have_value('')
            print('PASS (simulated) guest: text-only submission is pending with no image and no upload attempt; the kept text is cleared after sending')
            # The stand-in applies the signed-in-only rule the real bucket has.
            r=await req.post(MOCK+'/storage/v1/object/event-photos/submissions/anon.png',headers={'authorization':'Bearer test','apikey':'test'},data=PNG)
            assert r.status==403,r.status
            assert (await photo('submissions/anon.png')).status==404
            print('PASS (simulated) upload rule: an anonymous upload is refused, and nothing becomes loadable')
            # ---- signed in: a failed upload keeps the form; retry works -------------------
            await page.evaluate("s=>localStorage.setItem('sb-127-auth-token',s)",session(COORD,'coord@example.com'))
            await open_form()
            await expect(page.locator('#event-image')).to_be_enabled()
            await expect(page.get_by_test_id('guest-photo-note')).to_have_count(0)
            await fill('Member Fish Fry')
            await page.locator('#event-image').set_input_files({'name':'notes.txt','mimeType':'text/plain','buffer':b'hello'})
            await expect(page.get_by_test_id('photo-error')).to_contain_text("isn't a picture")
            n_before=len(await uploads())
            await req.get(MOCK+'/__uploads/fail-next')
            await page.locator('#event-image').set_input_files({'name':'fry.png','mimeType':'image/png','buffer':PNG})
            err=page.get_by_test_id('photo-error')
            await expect(err).to_contain_text("couldn't be attached")
            await expect(err).to_contain_text('Everything you typed is still here')
            await expect(field('Event title')).to_have_value('Member Fish Fry')
            await expect(page.get_by_role('button',name='Submit for review',exact=True)).to_be_enabled()
            log=await uploads(); assert [u['outcome'] for u in log[n_before:]]==['failed'],log
            await page.screenshot(path=str(S/'failed-upload.png'))
            await page.locator('#event-image').set_input_files({'name':'fry.png','mimeType':'image/png','buffer':PNG})
            await expect(page.get_by_alt_text('Preview of the image you attached',exact=True)).to_be_visible()
            await expect(page.get_by_test_id('photo-error')).to_have_count(0)
            await page.get_by_role('button',name='Submit for review',exact=True).click()
            await expect(page.get_by_role('heading',name='Thanks — we got it! 🎉',exact=True)).to_be_visible()
            sub=(await subs())[-1]; url=sub['event_data']['image_url']
            assert url and '/storage/v1/object/public/event-photos/submissions/' in url,url
            path=url.split('/event-photos/')[1]
            print('PASS (simulated) signed in: wrong file type and a failed upload are explained, the form is kept, and a retry attaches the photo')
            # ---- pending photo: nobody outside the review can load it ---------------------
            assert (await photo(path)).status==404,'pending photo served to a guest'
            assert (await photo(path,{'authorization':'Bearer '+token(OTHER,'other@example.com')})).status==404,'pending photo served to an unrelated signed-in user'
            assert (await req.get(url)).status>=400,'the public-style storage address served a file'
            await page.evaluate("s=>localStorage.setItem('sb-127-auth-token',s)",session(TENANT,'tenant@example.com'))
            await page.goto(BASE+'/submissions',wait_until='domcontentloaded')
            await expect(page.get_by_text('Nothing here right now.',exact=True)).to_be_visible()
            await expect(page.get_by_text('Member Fish Fry',exact=True)).to_have_count(0)
            print("PASS (simulated) pending photo: 404 for a guest and for an unrelated signed-in user; another calendar's reviewer cannot see the submission")
            # ---- the calendar's own reviewer previews it; approval makes it public ---------
            await page.evaluate("s=>localStorage.setItem('sb-127-auth-token',s)",session(COORD,'coord@example.com'))
            await page.goto(BASE+'/submissions',wait_until='domcontentloaded')
            card=page.locator('div').filter(has_text='Member Fish Fry').filter(has=page.get_by_role('button',name='Approve & publish')).last
            img=card.get_by_alt_text('Submitted image for Member Fish Fry',exact=True)
            await expect(img).to_be_visible()
            await page.wait_for_function("()=>{const i=document.querySelector('img[alt=\"Submitted image for Member Fish Fry\"]');return i&&i.complete&&i.naturalWidth>0}")
            assert 'token=' in (await img.get_attribute('src') or ''),'reviewer preview is not a signed address'
            await card.get_by_role('button',name='Approve & publish').click()
            await expect(page.get_by_text('Published to the calendar',exact=True)).to_be_visible()
            r=await photo(path)
            assert r.status==302 and '/object/sign/event-photos/'+path in r.headers.get('location',''),(r.status,r.headers.get('location'))
            print('PASS (simulated) review: the reviewer sees a signed preview; once approved in fixtures the same photo is served to visitors')
            # ---- fallback: a reference whose file is gone shows the note, not a broken image
            await req.post(MOCK+'/rest/v1/event_submissions',data={'coordinator_id':COORD,'submitted_by_email':'x@example.com','status':'pending','event_data':{'title':'Lost Photo Picnic','start_time':'2027-06-01T15:00:00Z','end_time':'2027-06-01T17:00:00Z','image_url':f'{MOCK}/storage/v1/object/public/event-photos/submissions/gone.png','category':'other'}})
            await page.goto(BASE+'/submissions',wait_until='domcontentloaded')
            await expect(page.get_by_text('The submitted image could not be loaded.',exact=True)).to_be_visible()
            assert (await photo('submissions/gone.png')).status==404
            await page.set_viewport_size({'width':390,'height':900})
            await page.evaluate("()=>localStorage.removeItem('sb-127-auth-token')")
            await open_form()
            await expect(page.get_by_test_id('guest-photo-note')).to_be_visible()
            wide=await page.evaluate('document.documentElement.scrollWidth-document.documentElement.clientWidth')
            assert wide<=1,wide
            assert not errors,errors
            print('PASS (simulated) fallback: a missing file shows a plain note; guest form fits 390px; no page errors')
        except Exception:
            print((await page.locator('body').aria_snapshot())[:6000]); raise
        finally:
            await b.close()
asyncio.run(main())
