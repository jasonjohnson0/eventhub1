// Sign-up / sign-in form rules from src/lib/auth-form.ts.
import { validateAuth, validateEmailOnly, passwordStrength, initialIntent, postAuthDestination, authHeading, authTitle, MIN_PASSWORD } from '../../src/lib/auth-form.ts';

let failures = 0;
const check = (name, cond, extra = '') => {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${cond ? '' : '  <-- ' + extra}`);
  if (!cond) failures++;
};

check('the minimum stays at 12 characters', MIN_PASSWORD === 12);
const empty = validateAuth('signup', { fullName: '', email: '', password: '' });
check('an empty sign-up reports every field at once', Object.keys(empty).sort().join() === 'email,fullName,password', JSON.stringify(empty));
check('sign-in does not ask for a name', !('fullName' in validateAuth('signin', { fullName: '', email: '', password: '' })));
check('a malformed email is explained', /name@example.com/.test(validateAuth('signin', { fullName: '', email: 'nope', password: 'x' }).email ?? ''));
check('an 11-character password is refused at sign-up', !!validateAuth('signup', { fullName: 'A', email: 'a@b.co', password: 'a'.repeat(11) }).password);
check('a 12-character password is accepted at sign-up', Object.keys(validateAuth('signup', { fullName: 'A', email: 'a@b.co', password: 'correct horse' })).length === 0);
check('sign-in never enforces a length (older passwords still work)', Object.keys(validateAuth('signin', { fullName: '', email: 'a@b.co', password: 'short' })).length === 0);
check('fixing a field removes only its message', !validateAuth('signup', { fullName: 'Ann', email: '', password: '' }).fullName);
check('email-only check', validateEmailOnly('') !== null && validateEmailOnly('a@b.co') === null);

check('short is "Too short"', passwordStrength('abc').label === 'Too short');
check('12 lowercase letters is Fair', passwordStrength('abcdefghijkl').label === 'Fair');
check('mixed 12 is Good', passwordStrength('Abcdefghijk1').label === 'Good');
check('long and varied is Strong', passwordStrength('Correct-Horse-Battery-9').label === 'Strong');
check('a repeated character is never better than Fair', passwordStrength('aaaaaaaaaaaaaaaaaaaa').label === 'Fair');

check('an organizer link preselects Run a calendar', initialIntent('organizer', undefined) === 'organizer');
check('an event link preselects Find events', initialIntent('attendee', '/onboarding') === 'attendee');
check('heading to onboarding implies organizer', initialIntent(undefined, '/onboarding') === 'organizer');
check('no hint means Find events', initialIntent(undefined, '/events/abc') === 'attendee' && initialIntent(undefined, undefined) === 'attendee');

check('a new organizer goes to onboarding', postAuthDestination(undefined, 'organizer', 'signup') === '/onboarding');
check('an explicit destination always wins', postAuthDestination('/events/1', 'organizer', 'signup') === '/events/1');
check('a new attendee goes to the dashboard', postAuthDestination(undefined, 'attendee', 'signup') === '/dashboard');

check('organizer sign-up heading', authHeading('signup', 'organizer') === 'Create your calendar account');
check('sign-in heading', authHeading('signin', 'organizer') === 'Sign in');
check('sign-up title', authTitle('signup') === 'Create your account — EventHawk');
check('sign-in title', authTitle('signin') === 'Sign in — EventHawk');

if (failures) { console.log(`\n${failures} CHECK(S) FAILED`); process.exit(1); }
console.log('\nALL PASSED');
