// Public Submit an event form rules from src/lib/submission-form.ts.
import { validateSubmission, composeLocation } from '../../src/lib/submission-form.ts';

let failures = 0;
const check = (name, cond, extra = '') => {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${cond ? '' : '  <-- ' + extra}`);
  if (!cond) failures++;
};
const good = { submitted_by_email: 'a@b.co', title: 'Fish Fry', category: 'social', date: '2027-05-01', start: '18:00', end: '', venue: 'Dock', address: '', city: 'Sneads', zip: '' };

check('a complete form has no errors', Object.keys(validateSubmission(good, true)).length === 0, JSON.stringify(validateSubmission(good, true)));
const blank = validateSubmission({ submitted_by_email: '', title: '', category: '', date: '', start: '', end: '', venue: '', address: '', city: '', zip: '' }, false);
check('an empty form reports every required field at once',
  ['calendar', 'submitted_by_email', 'title', 'category', 'date', 'start', 'venue', 'city'].every((k) => k in blank), Object.keys(blank).join());
check('optional fields are not reported when empty', !('address' in blank) && !('zip' in blank) && !('end' in blank));
check('no category is never treated as Other', validateSubmission({ ...good, category: '' }, true).category === 'Choose a category.');
check('end before start is refused', !!validateSubmission({ ...good, end: '17:00' }, true).end);
check('a bad ZIP is refused, a good one accepted', !!validateSubmission({ ...good, zip: '12' }, true).zip && !validateSubmission({ ...good, zip: '32446' }, true).zip);
check('the calendar must be chosen', !!validateSubmission(good, false).calendar);

check('location is composed from its parts', composeLocation({ venue: 'Citizens Lodge', address: '4574 Lodge Dr', city: 'Marianna', zip: '32446' }) === 'Citizens Lodge, 4574 Lodge Dr, Marianna 32446');
check('missing parts leave no stray commas', composeLocation({ venue: 'Dock', address: '', city: 'Sneads', zip: '' }) === 'Dock, Sneads');

if (failures) { console.log(`\n${failures} CHECK(S) FAILED`); process.exit(1); }
console.log('\nALL PASSED');
