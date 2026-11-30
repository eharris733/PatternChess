-- First-touch sign-up attribution (2026-11-29): the external referrer (no
-- query string) and the path of the page a new account first landed on,
-- recorded on any page (src/lib/signupSource.ts) and claimed once after
-- sign-in by profile.claimSignupSource. Read by admin.signupChannels.
ALTER TABLE profiles ADD COLUMN signup_referrer TEXT;
ALTER TABLE profiles ADD COLUMN signup_landing_path TEXT;
