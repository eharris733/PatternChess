// supporter_thanks copy, English. Sent once, right after someone becomes a
// Supporter (Stripe or the App Store; supporterThanks.ts): a personal thank
// you from Elliot in the plain layout, and an open invitation to reply with
// anything they'd add or change. Keeps Reply-To, so a reply reaches a person.
//
// Transactional (CLAUDE.md "Email"): it confirms what they bought and how to
// manage it. Never pitch anything here. No variants: one email, one version.
//
// Plain text throughout: the template escapes it.

export const supporterThanksEn = {
  subject: 'Thank you for supporting PatternChess',
  preheader: "It means a lot. And if there's anything you'd change, just reply.",
  thanks:
    'Thank you for becoming a PatternChess Supporter. PatternChess is a small, independent project, and every Supporter makes a real difference: you help pay for the servers and the engine analysis, and for the time it takes to keep making it better. I\'m truly grateful.',
  unlocked:
    'Everything is unlocked on your account now: unlimited training every day, every theme, piece set and flair, and the Supporter articles along your Path.',
  reply:
    'If there\'s a feature you\'d love to see, something that bugs you, or anything you\'d change, just reply to this email. We read everything, and what you tell us shapes what we build next.',
  /** Stripe subscribers; followed by the manageCta link to /profile#supporter. */
  manageStripe: 'You can change or cancel your plan anytime from your profile.',
  manageCta: 'Your Supporter settings',
  manageApple: 'You can manage your subscription anytime in your App Store settings.',
  footerWhy: "You're getting this because you became a PatternChess Supporter.",
};

export type SupporterThanksCopy = typeof supporterThanksEn;
