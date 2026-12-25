import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { z } from "zod";
import { supabase } from "@/integrations/supabase/client";
import { lovable } from "@/integrations/lovable/index";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SiteFooter } from "@/components/site-footer";
import { checkAuthAttempt } from "@/lib/auth-rate-limit.functions";
import { toast } from "sonner";
import { Eye, EyeOff } from "lucide-react";
import { PlatformHeader } from "@/components/platform-header";
import {
  MIN_PASSWORD,
  authHeading,
  authTitle,
  initialIntent,
  passwordStrength,
  postAuthDestination,
  validateAuth,
  validateEmailOnly,
  type AuthErrors,
  type Intent,
} from "@/lib/auth-form";

const searchSchema = z.object({
  next: z.string().optional(),
  // Lets /sign-up (and anything else) land directly on the signup tab
  // instead of defaulting to sign-in and making people click through.
  mode: z.enum(["signin", "signup"]).optional(),
  // How the visitor arrived: an organizer link preselects "Run a calendar",
  // an event-browsing link preselects "Find events".
  intent: z.enum(["attendee", "organizer"]).optional(),
});

// A dropped connection doesn't always fail fast -- a request that goes into
// a network black hole can leave the button reading "Please wait…"
// indefinitely, with nothing telling the visitor anything went wrong. This
// caps how long any single auth call is allowed to hang before we give up
// and say so, rather than leaving that entirely up to the browser's own
// (much longer, and inconsistent across networks) connection timeout.
const AUTH_TIMEOUT_MS = 15_000;
class AuthTimeoutError extends Error {}

function withTimeout<T>(promise: Promise<T>, ms = AUTH_TIMEOUT_MS): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new AuthTimeoutError("Taking longer than expected — check your connection and try again.")),
      ms,
    );
    promise.then(
      (v) => {
        clearTimeout(timer);
        resolve(v);
      },
      (e) => {
        clearTimeout(timer);
        reject(e);
      },
    );
  });
}

function authErrorMessage(err: unknown, fallback: string): string {
  if (err instanceof AuthTimeoutError) return err.message;
  return err instanceof Error ? err.message : fallback;
}

function safeNext(next: string | undefined): string {
  if (!next) return "/dashboard";
  try {
    const url = new URL(next, window.location.origin);
    if (url.origin !== window.location.origin) return "/dashboard";
    return url.pathname + url.search + url.hash;
  } catch {
    return "/dashboard";
  }
}

export const Route = createFileRoute("/auth")({
  validateSearch: (s) => searchSchema.parse(s),
  component: AuthPage,
  head: ({ match }) => {
    const mode = match.search.mode === "signup" ? "signup" : "signin";
    const title = authTitle(mode);
    const description =
      mode === "signup"
        ? "Create your EventHawk account to run a community calendar or follow local events."
        : "Sign in to EventHawk to manage your community calendar or your RSVPs.";
    return {
      meta: [
        { title },
        { name: "description", content: description },
        { property: "og:title", content: title },
        { property: "og:description", content: description },
        { property: "og:type", content: "website" },
        { name: "twitter:card", content: "summary" },
        { name: "robots", content: "noindex" },
      ],
    };
  },
});

function FieldError({ id, message }: { id: string; message: string | undefined }) {
  if (!message) return null;
  return (
    <p id={id} role="alert" className="mt-1 text-sm text-destructive">
      {message}
    </p>
  );
}

function Required() {
  return (
    <span aria-hidden className="text-destructive">
      {" "}
      *
    </span>
  );
}

const STRENGTH_BAR = ["bg-destructive", "bg-amber-500", "bg-emerald-500", "bg-emerald-600"] as const;

function AuthPage() {
  const search = Route.useSearch();
  const { next } = search;
  const navigate = useNavigate();
  const routeNavigate = Route.useNavigate();
  const mode: "signin" | "signup" = search.mode === "signup" ? "signup" : "signin";
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fullName, setFullName] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  // What this account is mainly here to do. Starts from how the visitor
  // arrived and is stored on the user, so /auth/callback can route a new
  // organizer into onboarding.
  const [intent, setIntent] = useState<Intent>(() => initialIntent(search.intent, next));
  const [errors, setErrors] = useState<AuthErrors>({});
  const [loading, setLoading] = useState(false);
  const [pendingEmail, setPendingEmail] = useState<string | null>(null);
  const [resending, setResending] = useState(false);
  const [resendNote, setResendNote] = useState<string | null>(null);
  const [signInFailed, setSignInFailed] = useState<string | null>(null);
  const [forgotPassword, setForgotPassword] = useState(false);
  const [resetSent, setResetSent] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [resetError, setResetError] = useState<string | null>(null);

  const destination = postAuthDestination(next, intent, mode);
  const strength = passwordStrength(password);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      if (data.session) navigate({ to: safeNext(next), replace: true });
    });
  }, [next, navigate]);

  // The mode lives in the address so the page title, the heading and a
  // reload all agree. What has been typed stays in place when it changes.
  function switchMode(to: "signin" | "signup") {
    setErrors({});
    setSignInFailed(null);
    setResendNote(null);
    setPendingEmail(null);
    setForgotPassword(false);
    void routeNavigate({ search: (prev) => ({ ...prev, mode: to }), replace: true });
  }

  function clearError(field: keyof AuthErrors) {
    setErrors((old) => {
      if (!old[field]) return old;
      const rest = { ...old };
      delete rest[field];
      return rest;
    });
  }

  async function handleEmail(e: React.FormEvent) {
    e.preventDefault();
    const found = validateAuth(mode, { fullName, email, password });
    setErrors(found);
    setSignInFailed(null);
    setResendNote(null);
    if (Object.keys(found).length > 0) return;
    setLoading(true);
    try {
      await checkAuthAttempt({ data: { kind: mode } });
      if (mode === "signup") {
        const { data, error } = await withTimeout(
          supabase.auth.signUp({
            email: email.trim(),
            password,
            options: {
              emailRedirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent(destination)}`,
              data: { full_name: fullName.trim(), intent },
            },
          }),
        );
        if (error) throw error;
        if (data.session) {
          // No email confirmation needed: the account is ready now.
          navigate({ to: safeNext(destination), replace: true });
          return;
        }
        setPendingEmail(email.trim());
      } else {
        const { error } = await withTimeout(supabase.auth.signInWithPassword({ email: email.trim(), password }));
        if (error) throw error;
        navigate({ to: safeNext(destination), replace: true });
      }
    } catch (err) {
      const message = authErrorMessage(err, "Authentication failed");
      if (mode === "signin") setSignInFailed(message);
      else toast.error(message);
    } finally {
      setLoading(false);
    }
  }

  // Never says whether the address has an account or still needs confirming.
  async function handleResend(address: string) {
    const problem = validateEmailOnly(address);
    if (problem) {
      setErrors((old) => ({ ...old, email: problem }));
      return;
    }
    setResending(true);
    setResendNote(null);
    try {
      await withTimeout(
        supabase.auth.resend({
          type: "signup",
          email: address.trim(),
          options: { emailRedirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent(destination)}` },
        }),
      );
    } catch {
      // Same message either way.
    } finally {
      setResending(false);
      setResendNote(`If ${address.trim()} still needs confirming, a new link is on its way. Check your spam folder too.`);
    }
  }

  async function handleForgotPassword(e: React.FormEvent) {
    e.preventDefault();
    const problem = validateEmailOnly(email);
    setResetError(problem);
    if (problem) return;
    setResetting(true);
    try {
      await checkAuthAttempt({ data: { kind: "reset" } });
      const { error } = await withTimeout(
        supabase.auth.resetPasswordForEmail(email.trim(), {
          redirectTo: `${window.location.origin}/auth/reset-password`,
        }),
      );
      // A reply about the address itself would reveal whether it has an
      // account, so only a connection or rate-limit problem is reported.
      if (error && (error.status === 429 || !error.status)) throw error;
      setResetSent(true);
    } catch (err) {
      setResetError(authErrorMessage(err, "We couldn't send the request. Try again in a moment."));
    } finally {
      setResetting(false);
    }
  }

  async function handleOAuth(provider: "google" | "apple") {
    setLoading(true);
    try {
      if (next || intent === "organizer") sessionStorage.setItem("eh:post_auth_next", destination);
      const result = await lovable.auth.signInWithOAuth(provider, {
        redirect_uri: `${window.location.origin}/auth/callback`,
      });
      if (result.error) {
        toast.error(result.error.message ?? "Sign-in failed");
        setLoading(false);
        return;
      }
      if (!result.redirected) {
        // popup path (preview) — session already set
        navigate({ to: safeNext(destination), replace: true });
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Sign-in failed");
      setLoading(false);
    }
  }

  const afterText = intent === "organizer" ? "set up your calendar" : "see your events";

  return (
    <div className="flex min-h-screen flex-col bg-background">
      <PlatformHeader intent={intent} />
      <div className="flex flex-1 items-center justify-center p-4">
        <div className="w-full max-w-md rounded-lg border bg-card p-6 shadow-sm sm:p-8">
          {pendingEmail ? (
            <div data-testid="check-email">
              <h1 className="text-2xl font-bold">Check your email</h1>
              <p className="mt-3 text-sm text-muted-foreground">
                We sent a confirmation link to <span className="font-medium text-foreground">{pendingEmail}</span>.
              </p>
              <ol className="mt-4 list-decimal space-y-2 pl-5 text-sm">
                <li>Open the email from EventHawk. It can take a minute, and may be in your spam folder.</li>
                <li>Click the link in it to confirm your address.</li>
                <li>You'll be signed in and taken straight on to {afterText}.</li>
              </ol>
              <div className="mt-6 space-y-2">
                <Button className="w-full" variant="outline" disabled={resending} onClick={() => handleResend(pendingEmail)}>
                  {resending ? "Sending…" : "Send the email again"}
                </Button>
                <Button className="w-full" variant="ghost" onClick={() => setPendingEmail(null)}>
                  Use a different email address
                </Button>
              </div>
              {resendNote ? (
                <p role="status" className="mt-3 text-sm text-muted-foreground">
                  {resendNote}
                </p>
              ) : null}
              <p className="mt-4 text-sm text-muted-foreground">
                Already confirmed?{" "}
                <button type="button" className="font-medium text-foreground underline" onClick={() => switchMode("signin")}>
                  Sign in
                </button>
              </p>
            </div>
          ) : forgotPassword ? (
            <>
              <h1 className="mb-1 text-2xl font-bold">Reset your password</h1>
              {resetSent ? (
                <div role="status" data-testid="reset-sent" className="mt-4 rounded-md border border-border bg-muted/40 p-3 text-sm">
                  <p>
                    Your request was received. If an account exists for{" "}
                    <span className="font-medium text-foreground">{email.trim()}</span>, a password reset link is on its
                    way.
                  </p>
                  <p className="mt-2 text-muted-foreground">
                    Nothing after a few minutes? Check your spam folder and the spelling of the address, or create an
                    account if you haven't yet.
                  </p>
                </div>
              ) : (
                <form onSubmit={handleForgotPassword} noValidate className="mt-4 space-y-4">
                  <p className="text-sm text-muted-foreground">
                    Enter your email and we'll send a link to choose a new password.
                  </p>
                  <div>
                    <Label htmlFor="resetEmail">
                      Email
                      <Required />
                    </Label>
                    <Input
                      id="resetEmail"
                      type="email"
                      autoComplete="email"
                      aria-required="true"
                      aria-invalid={!!resetError}
                      aria-describedby={resetError ? "resetEmail-error" : undefined}
                      value={email}
                      onChange={(e) => {
                        setEmail(e.target.value);
                        setResetError(null);
                      }}
                    />
                    <FieldError id="resetEmail-error" message={resetError ?? undefined} />
                  </div>
                  <Button type="submit" className="w-full" disabled={resetting}>
                    {resetting ? "Sending…" : "Send reset link"}
                  </Button>
                </form>
              )}
              <button
                type="button"
                onClick={() => {
                  setForgotPassword(false);
                  setResetSent(false);
                }}
                className="mt-4 w-full text-center text-sm text-muted-foreground hover:text-foreground"
              >
                Back to sign in
              </button>
            </>
          ) : (
            <>
              <h1 className="mb-1 text-2xl font-bold">{authHeading(mode, intent)}</h1>
              <p className="mb-6 text-sm text-muted-foreground">
                {mode === "signin"
                  ? "Welcome back to EventHawk."
                  : intent === "organizer"
                    ? "Free to start. No credit card required."
                    : "Follow local events and RSVP."}
              </p>

              <div className="space-y-2">
                <Button variant="outline" className="w-full" disabled={loading} onClick={() => handleOAuth("google")}>
                  Continue with Google
                </Button>
                <Button variant="outline" className="w-full" disabled={loading} onClick={() => handleOAuth("apple")}>
                  Continue with Apple
                </Button>
              </div>

              <div className="my-6 flex items-center gap-3 text-xs text-muted-foreground">
                <div className="h-px flex-1 bg-border" /> or <div className="h-px flex-1 bg-border" />
              </div>

              <form onSubmit={handleEmail} noValidate className="space-y-4">
                <p className="text-xs text-muted-foreground">
                  Fields marked <span className="text-destructive">*</span> are required.
                </p>
                {mode === "signup" && (
                  <div>
                    <Label htmlFor="fullName">
                      Name
                      <Required />
                    </Label>
                    <Input
                      id="fullName"
                      type="text"
                      autoComplete="name"
                      aria-required="true"
                      aria-invalid={!!errors.fullName}
                      aria-describedby={errors.fullName ? "fullName-error" : undefined}
                      value={fullName}
                      onChange={(e) => {
                        setFullName(e.target.value);
                        clearError("fullName");
                      }}
                    />
                    <FieldError id="fullName-error" message={errors.fullName} />
                  </div>
                )}
                <div>
                  <Label htmlFor="email">
                    Email
                    <Required />
                  </Label>
                  <Input
                    id="email"
                    type="email"
                    autoComplete="email"
                    aria-required="true"
                    aria-invalid={!!errors.email}
                    aria-describedby={errors.email ? "email-error" : undefined}
                    value={email}
                    onChange={(e) => {
                      setEmail(e.target.value);
                      clearError("email");
                    }}
                  />
                  <FieldError id="email-error" message={errors.email} />
                </div>
                <div>
                  <Label htmlFor="password">
                    Password
                    <Required />
                  </Label>
                  <div className="relative">
                    <Input
                      id="password"
                      type={showPassword ? "text" : "password"}
                      autoComplete={mode === "signup" ? "new-password" : "current-password"}
                      aria-required="true"
                      aria-invalid={!!errors.password}
                      aria-describedby={`${mode === "signup" ? "password-help " : ""}${errors.password ? "password-error" : ""}`.trim() || undefined}
                      className="pr-11"
                      value={password}
                      onChange={(e) => {
                        setPassword(e.target.value);
                        clearError("password");
                      }}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-label={showPassword ? "Hide password" : "Show password"}
                      aria-pressed={showPassword}
                      className="absolute inset-y-0 right-0 flex w-11 items-center justify-center text-muted-foreground hover:text-foreground"
                    >
                      {showPassword ? <EyeOff className="h-4 w-4" aria-hidden /> : <Eye className="h-4 w-4" aria-hidden />}
                    </button>
                  </div>
                  {mode === "signup" && (
                    <>
                      <p id="password-help" className="mt-1 text-xs text-muted-foreground">
                        Use at least {MIN_PASSWORD} characters. A few words together work well.
                      </p>
                      {password ? (
                        <div className="mt-2" data-testid="password-strength">
                          <div className="flex gap-1" aria-hidden>
                            {[0, 1, 2, 3].map((i) => (
                              <span
                                key={i}
                                className={`h-1.5 flex-1 rounded-full ${i <= strength.score ? STRENGTH_BAR[strength.score] : "bg-muted"}`}
                              />
                            ))}
                          </div>
                          <p role="status" className="mt-1 text-xs text-muted-foreground">
                            Password strength: <span className="font-medium text-foreground">{strength.label}</span>
                          </p>
                        </div>
                      ) : null}
                    </>
                  )}
                  <FieldError id="password-error" message={errors.password} />
                  {mode === "signin" && (
                    <button
                      type="button"
                      onClick={() => {
                        setForgotPassword(true);
                        setResetSent(false);
                        setResetError(null);
                      }}
                      className="mt-1 text-xs font-medium text-muted-foreground hover:text-foreground hover:underline"
                    >
                      Forgot password?
                    </button>
                  )}
                </div>
                {mode === "signup" && (
                  <fieldset>
                    <legend className="text-sm font-medium">What are you here to do?</legend>
                    <div className="mt-2 grid grid-cols-2 gap-2">
                      {(
                        [
                          ["attendee", "Find events"],
                          ["organizer", "Run a calendar"],
                        ] as const
                      ).map(([value, label]) => (
                        <button
                          key={value}
                          type="button"
                          aria-pressed={intent === value}
                          onClick={() => setIntent(value)}
                          className={`rounded-md border px-3 py-2 text-sm font-medium transition-colors ${
                            intent === value
                              ? "border-primary bg-primary/10 text-primary"
                              : "border-input text-muted-foreground hover:text-foreground"
                          }`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </fieldset>
                )}

                {mode === "signin" && signInFailed ? (
                  <div role="alert" data-testid="signin-failed" className="rounded-md border border-destructive/30 bg-destructive/5 p-3 text-sm">
                    <p className="font-medium text-destructive">{signInFailed}</p>
                    <ul className="mt-2 list-disc space-y-1 pl-5 text-foreground">
                      <li>Check the email and password for typos.</li>
                      <li>
                        <button
                          type="button"
                          className="font-medium underline"
                          onClick={() => {
                            setForgotPassword(true);
                            setResetSent(false);
                            setResetError(null);
                          }}
                        >
                          Forgot password? Reset it
                        </button>
                      </li>
                      <li>
                        Signed up but never confirmed your email?{" "}
                        <button type="button" className="font-medium underline" disabled={resending} onClick={() => handleResend(email)}>
                          {resending ? "Sending…" : "Resend the verification email"}
                        </button>
                      </li>
                      <li>
                        New here?{" "}
                        <button type="button" className="font-medium underline" onClick={() => switchMode("signup")}>
                          Create an account
                        </button>
                      </li>
                    </ul>
                    {resendNote ? (
                      <p role="status" className="mt-2 text-muted-foreground">
                        {resendNote}
                      </p>
                    ) : null}
                  </div>
                ) : null}

                {mode === "signup" && (
                  <p data-testid="what-happens-next" className="rounded-md border bg-muted/40 p-3 text-sm">
                    <span className="font-medium">What happens next:</span> we'll email you a link to confirm your
                    address. Click it and you'll be signed in and taken on to {afterText}.
                  </p>
                )}
                <Button type="submit" className="w-full" disabled={loading}>
                  {loading ? "Please wait…" : mode === "signin" ? "Sign in" : "Create account"}
                </Button>
                {mode === "signup" && (
                  <p className="text-center text-xs text-muted-foreground">
                    By creating an account you agree to our{" "}
                    <Link to="/terms" target="_blank" rel="noopener" className="underline hover:text-foreground">
                      Terms
                    </Link>{" "}
                    and{" "}
                    <Link to="/privacy" target="_blank" rel="noopener" className="underline hover:text-foreground">
                      Privacy Policy
                    </Link>{" "}
                    (each opens in a new tab).
                  </p>
                )}
              </form>

              <p className="mt-4 text-center text-sm text-muted-foreground">
                {mode === "signin" ? "New here? " : "Already have an account? "}
                <button
                  type="button"
                  onClick={() => switchMode(mode === "signin" ? "signup" : "signin")}
                  className="font-medium text-foreground underline"
                >
                  {mode === "signin" ? "Create an account" : "Sign in"}
                </button>
              </p>
            </>
          )}
        </div>
      </div>
      <SiteFooter />
    </div>
  );
}
