// confirm copy, English. Functional: one link that turns reminders on for a
// typed-in contact address (rules/confirm.ts). Two variants for subject and
// preheader, fixed body. confirm opts out of Reply-To (templates/kinds/confirm.ts).

import { v, type VariantPool } from '../variants';

const subject: VariantPool = [
  v('s1', () => 'Confirm your email for PatternChess'),
  v('s2', () => 'One click to turn on your PatternChess reminders'),
];

const preheader: VariantPool = [
  v('p1', () => 'One click and your training reminders are on.'),
  v('p2', () => 'Confirm this address and your daily plan starts arriving here.'),
];

export const confirmEn = {
  slots: { subject, preheader },
  label: 'Confirm your email',
  body: 'Confirm this address and PatternChess will remind you when positions from your games are due, plus a weekly progress report.',
  ignore: "If you didn't ask for this, ignore this email and nothing more will be sent.",
  cta: 'Confirm my email',
};

export type ConfirmCopy = typeof confirmEn;
