/** Rules for the public Submit an event form. Pure, so they can be tested. */

export type SubmissionFields = {
  submitted_by_email: string;
  title: string;
  category: string;
  date: string;
  start: string;
  end: string;
  venue: string;
  address: string;
  city: string;
  zip: string;
};
export type SubmissionErrorKey = "calendar" | keyof SubmissionFields;
export type SubmissionErrors = Partial<Record<SubmissionErrorKey, string>>;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const ZIP_RE = /^\d{5}(-\d{4})?$/;

/** Every problem at once, keyed by field. Empty when the form can be sent. */
export function validateSubmission(f: SubmissionFields, calendarChosen: boolean): SubmissionErrors {
  const e: SubmissionErrors = {};
  if (!calendarChosen) e.calendar = "Choose which calendar this event is for.";
  if (!f.submitted_by_email.trim()) e.submitted_by_email = "Enter your email so the calendar's admin can reach you.";
  else if (!EMAIL_RE.test(f.submitted_by_email.trim())) e.submitted_by_email = "Enter an email address like name@example.com.";
  if (f.title.trim().length < 3) e.title = "Enter the event's name (at least 3 characters).";
  if (!f.category) e.category = "Choose a category.";
  if (!f.date) e.date = "Choose the date.";
  if (!f.start) e.start = "Choose a start time.";
  if (f.start && f.end && f.end <= f.start) e.end = "The end time must be after the start time.";
  if (!f.venue.trim()) e.venue = "Enter the venue or place name.";
  if (!f.city.trim()) e.city = "Enter the city or town.";
  if (f.zip.trim() && !ZIP_RE.test(f.zip.trim())) e.zip = "Enter a 5-digit ZIP code.";
  return e;
}

/** "Venue, 12 Main St, Marianna 32446" from the separate boxes. */
export function composeLocation(p: Pick<SubmissionFields, "venue" | "address" | "city" | "zip">): string {
  const cityZip = [p.city.trim(), p.zip.trim()].filter(Boolean).join(" ");
  return [p.venue.trim(), p.address.trim(), cityZip].filter(Boolean).join(", ").slice(0, 300);
}
