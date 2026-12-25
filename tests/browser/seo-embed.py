import asyncio, os, xml.etree.ElementTree as ET
from pathlib import Path
from playwright.async_api import async_playwright, expect
BASE=os.environ.get('APP_URL','http://127.0.0.1:5199')
S=Path('/tmp/browser/seo-embed/screenshots'); S.mkdir(parents=True,exist_ok=True)
expect.set_options(timeout=20_000)
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(headless=True)
        c=await b.new_context(viewport={'width':1280,'height':1800},java_script_enabled=False)
        page=await c.new_page()
        try:
            # SEO is read-only: valid XML, expected public calendars, no unlisted/private events.
            response=await c.request.get(BASE+'/sitemap.xml'); assert response.ok
            root=ET.fromstring(await response.text())
            urls=[e.text for e in root.iter('{http://www.sitemaps.org/schemas/sitemap/0.9}loc')]
            assert 'https://events.example/c/county-today' in urls,urls
            assert 'https://events.example/c/riverside' in urls,urls
            assert not any('bbbbbbbb-2222-4222-8222-222222222222' in u for u in urls),'unlisted sitemap leak'
            assert not any('/coordinator/' in u or '/submissions' in u for u in urls),'private tooling in sitemap'
            assert not root.findall('.//{http://www.sitemaps.org/schemas/sitemap/0.9}lastmod'),'fabricated lastmod'
            robots=await (await c.request.get(BASE+'/robots.txt')).text()
            assert 'Disallow: /admin' in robots and 'Sitemap: https://events.example/sitemap.xml' in robots,robots
            print('PASS SEO: sitemap parses, public tenants present, unlisted/private tooling absent; no invented lastmod; robots links sitemap')
            # Embed has no scripts and keeps tenant event scoping in all supported views.
            for view in ['feed','month','week','list','agenda']:
                r=await c.request.get(BASE+'/api/embed/county-today?view='+view); assert r.ok
                html=await r.text()
                assert '<script' not in html.lower() and '<iframe' not in html.lower()
                assert 'Harvest Festival' not in html and 'Farmers Market' not in html,view
                assert 'County Today calendar' in html and 'powered by EventHawk' in html,view
            print('PASS embeds: all 5 views are script-free, tenant-scoped and retain EventHawk credit')
            # No JS allowed in the host: hostile global CSS cannot wash out the fragment.
            html=await (await c.request.get(BASE+'/api/embed/county-today?view=feed')).text()
            await page.set_content('<html><body><style>a,div,span,p {color:red!important;font-size:48px!important} body {margin:0}</style>'+html+'</body></html>',wait_until='domcontentloaded')
            await expect(page.get_by_role('navigation',name='Calendar views',exact=True)).to_be_visible()
            await expect(page.get_by_role('link',name='Courthouse Square Concert',exact=False)).to_be_visible()
            assert await page.get_by_role('link',name='Week',exact=True).get_attribute('href')=='https://events.example/api/embed/county-today?view=week'
            # A real link still works with JavaScript off; do not follow it to the fixture's fictitious public address.
            print('PASS embed host: JavaScript off, events and real view links present despite hostile global CSS')
            await page.set_viewport_size({'width':390,'height':844})
            assert await page.evaluate('document.documentElement.scrollWidth <= innerWidth+1'),'embed overflows phone'
            await page.screenshot(path=str(S/'embed-phone.png'))
            print('PASS embed host: 390px no sideways scroll')
        except Exception:
            print('FAILED at',page.url); print(await page.locator('body').aria_snapshot()); raise
        await b.close()
asyncio.run(main())
