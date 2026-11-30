-- Onboarding answers (2026-11-30): what the player says loses them games and
-- what they're aiming for, one tap each on the multi-step onboarding
-- (src/lib/onboardingQuestions.ts; {"lossCause","goal","v":1}). Written via
-- profile.update, validated by sanitizeOnboardingAnswers. Additive.
ALTER TABLE profiles ADD COLUMN onboarding_answers TEXT
  CHECK (onboarding_answers IS NULL OR json_valid(onboarding_answers));
