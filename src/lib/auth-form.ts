/** Rules for the sign-up / sign-in forms. Pure, so they can be tested. */

export const MIN_PASSWORD = 12;
export type Intent = "attendee" | "organizer";
export type AuthMode = "signin" | "signup";

export type AuthFields = { fullName: string; email: string; password: string };
export type AuthErrors = Partial<Record<keyof AuthFields, string>>;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/** Every problem at once, keyed by field. Empty when the form can be sent. */
export function validateAuth(mode: AuthMode, f: AuthFields): AuthErrors {
  const errors: AuthErrors = {};
  if (mode === "signup" && !f.fullName.trim()) errors.fullName = "Enter your name.";
  if (!f.email.trim()) errors.email = "Enter your email address.";
  else if (!EMAIL_RE.test(f.email.trim())) errors.email = "Enter an email address like name@example.com.";
  if (!f.password) errors.password = "Enter your password.";
  else if (mode === "signup" && f.password.length < MIN_PASSWORD)
    errors.password = `Use at least ${MIN_PASSWORD} characters. This one has ${f.password.length}.`;
  return errors;
}

export function validateEmailOnly(email: string): string | null {
  if (!email.trim()) return "Enter your email address.";
  return EMAIL_RE.test(email.trim()) ? null : "Enter an email address like name@example.com.";
}

export type Strength = { score: 0 | 1 | 2 | 3; label: "Too short" | "Fair" | "Good" | "Strong" };

/** A simple guide, not a gate: only the 12-character minimum is enforced. */
export function passwordStrength(pw: string): Strength {
  if (pw.length < MIN_PASSWORD) return { score: 0, label: "Too short" };
  let kinds = 0;
  if (/[a-z]/.test(pw)) kinds++;
  if (/[A-Z]/.test(pw)) kinds++;
  if (/\d/.test(pw)) kinds++;
  if (/[^A-Za-z0-9]/.test(pw)) kinds++;
  const repetitive = new Set(pw).size <= 4;
  if (repetitive || kinds <= 1) return { score: 1, label: "Fair" };
  if (pw.length >= 16 && kinds >= 3) return { score: 3, label: "Strong" };
  return { score: 2, label: "Good" };
}

/** Which intent a visitor starts with: what the link asked for, else by destination. */
export function initialIntent(intent: Intent | undefined, next: string | undefined): Intent {
  if (intent) return intent;
  return next && /^\/(onboarding|setup|coordinator)(\/|$|\?)/.test(next) ? "organizer" : "attendee";
}

/** Where a visitor goes once signed in. An explicit destination always wins. */
export function postAuthDestination(next: string | undefined, intent: Intent, mode: AuthMode): string {
  if (next) return next;
  return mode === "signup" && intent === "organizer" ? "/onboarding" : "/dashboard";
}

export function authHeading(mode: AuthMode, intent: Intent): string {
  if (mode === "signin") return "Sign in";
  return intent === "organizer" ? "Create your calendar account" : "Create your account";
}

export function authTitle(mode: AuthMode): string {
  return mode === "signup" ? "Create your account — EventHawk" : "Sign in — EventHawk";
}
