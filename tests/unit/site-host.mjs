// Which calendar a web address belongs to, and where eventhawk.com/<slug>
// sends a visitor. Pure functions from src/lib/site-host.ts.
import { classifyHost, calendarOrigin, slugPathRedirect, hostIsDomain } from '../../src/lib/site-host.ts';
import { isPlatformHost, parseCustomDomain } from '../../src/lib/custom-domain.ts';

let failures = 0;
const check = (name, cond, extra = '') => {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${cond ? '' : '  <-- ' + extra}`);
  if (!cond) failures++;
};
const kind = (h) => JSON.stringify(classifyHost(h));

check('eventhawk.com is the platform', kind('eventhawk.com') === '{"kind":"platform"}', kind('eventhawk.com'));
check('www.eventhawk.com is the platform', kind('www.eventhawk.com') === '{"kind":"platform"}', kind('www.eventhawk.com'));
check('localhost is the platform', kind('localhost:8080') === '{"kind":"platform"}');
check('a preview host is the platform', kind('id-preview--abc.lovable.app') === '{"kind":"platform"}');
check('the published hosting address is the platform', kind('sparkle-calendar-co.lovable.app') === '{"kind":"platform"}');
check('dothantoday.eventhawk.com is the dothantoday subdomain', kind('dothantoday.eventhawk.com') === '{"kind":"subdomain","slug":"dothantoday"}', kind('dothantoday.eventhawk.com'));
check('reserved labels are not calendars', kind('api.eventhawk.com') === '{"kind":"platform"}' && kind('admin.eventhawk.com') === '{"kind":"platform"}');
check('a nested subdomain is not a calendar', kind('a.b.eventhawk.com') === '{"kind":"platform"}', kind('a.b.eventhawk.com'));
check('dothantoday.com is a calendar\'s own domain', kind('dothantoday.com') === '{"kind":"custom","host":"dothantoday.com"}');
check('www is ignored on a calendar\'s own domain', kind('WWW.DothanToday.com:443') === '{"kind":"custom","host":"dothantoday.com"}', kind('WWW.DothanToday.com:443'));
check('a lookalike is not the platform', classifyHost('eventhawk.com.evil.example').kind === 'custom' && classifyHost('noteventhawk.com').kind === 'custom');

check('hostIsDomain matches with and without www', hostIsDomain('www.dothantoday.com', 'dothantoday.com') && hostIsDomain('dothantoday.com', 'www.dothantoday.com'));
check('hostIsDomain is false without a domain', !hostIsDomain('dothantoday.com', null));

// B: eventhawk.com/dothantoday redirects to dothantoday.com
check('eventhawk.com/<slug> redirects to the calendar\'s own domain',
  slugPathRedirect({ customDomain: 'dothantoday.com', host: 'eventhawk.com' }) === 'https://dothantoday.com/');
check('www.eventhawk.com/<slug> redirects too',
  slugPathRedirect({ customDomain: 'dothantoday.com', host: 'www.eventhawk.com' }) === 'https://dothantoday.com/');
check('the published hosting address redirects too',
  slugPathRedirect({ customDomain: 'dothantoday.com', host: 'sparkle-calendar-co.lovable.app' }) === 'https://dothantoday.com/');
check('no redirect when the calendar has no domain', slugPathRedirect({ customDomain: null, host: 'eventhawk.com' }) === null);
check('no redirect when already on that domain', slugPathRedirect({ customDomain: 'dothantoday.com', host: 'www.dothantoday.com' }) === null);
check('a preview stays in place so unpublished work can be checked',
  slugPathRedirect({ customDomain: 'dothantoday.com', host: 'id-preview--abc.lovable.app' }) === null &&
  slugPathRedirect({ customDomain: 'dothantoday.com', host: 'localhost:8080' }) === null);
check('another calendar\'s domain does not bounce visitors around',
  slugPathRedirect({ customDomain: 'dothantoday.com', host: 'othertown.org' }) === null);

// Canonical addresses live on the calendar's own domain when it has one.
check('canonical origin is the custom domain', calendarOrigin({ customDomain: 'dothantoday.com', host: 'eventhawk.com', platformOrigin: 'https://eventhawk.com' }) === 'https://dothantoday.com');
check('canonical origin keeps the www the visitor is on', calendarOrigin({ customDomain: 'dothantoday.com', host: 'www.dothantoday.com', platformOrigin: 'https://eventhawk.com' }) === 'https://www.dothantoday.com');
check('canonical origin is the platform without a custom domain', calendarOrigin({ customDomain: null, host: 'eventhawk.com', platformOrigin: 'https://eventhawk.com' }) === 'https://eventhawk.com');

// The platform's address can never be claimed by a calendar.
check('eventhawk.com cannot be claimed', isPlatformHost('eventhawk.com', null) && isPlatformHost('town.eventhawk.com', null));
let threw = false;
try { parseCustomDomain('eventhawk.com', null); } catch { threw = true; }
check('typing eventhawk.com as a calendar domain is refused', threw);

if (failures) { console.log(`\n${failures} CHECK(S) FAILED`); process.exit(1); }
console.log('\nALL PASSED');
