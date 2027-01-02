import { Link } from 'react-router-dom';
import { LegalPage, LegalSection } from '../components/legal/LegalPage';
import { useHead } from '../seo/useHead';

const EFFECTIVE_DATE = 'December 7, 2026';
const CONTACT_EMAIL = 'elliot@patternchess.com';

export function PrivacyRoute() {
  useHead({
    title: 'Privacy Policy',
    description: 'What data PatternChess collects, why, and how it is handled.',
    canonical: '/privacy',
  });
  return (
    <LegalPage title="Privacy Policy" effectiveDate={EFFECTIVE_DATE}>
      <p>
        This Privacy Policy explains what data PatternChess (operated by EH Solutions LLC) collects on
        the website and in the iOS app, why, and how it is handled. We aim to collect only what the Service needs to work.
      </p>

      <LegalSection heading="1. Information we collect">
        <p>We collect the following, all tied to your account:</p>
        <ul className="list-disc pl-6 space-y-2">
          <li>
            <strong>Account details:</strong> with Google, your email address, display name and
            profile photo; with Apple, your email address (or the private relay address you choose)
            and an Apple user ID; with Lichess, your Lichess username, plus an email address if you
            add one; with email sign-in, your email address and a hashed password.
          </li>
          <li>
            <strong>Chess platform usernames:</strong> the Chess.com and/or Lichess usernames you
            choose to connect.
          </li>
          <li>
            <strong>Discord, if you connect it:</strong> your Discord user ID and username, and which
            roles we gave you on our server.
          </li>
          <li>
            <strong>Usage data:</strong> which pages you visit and what you click, your browser and
            device type, approximate location from your IP address, and, before you sign up and
            during your first two weeks, recordings of how you use the pages (with everything you
            type masked). The iOS app sends usage events and device type, and never records your
            screen. We use it to find what's confusing or broken and improve the Service.
          </li>
          <li>
            <strong>Game and training data:</strong> games imported from those platforms, engine
            analysis of those games, detected mistakes ("blunders"), your training sessions and
            results, spaced-repetition progress, streaks, annotations you write, and your
            preferences (time controls, rated-only, timezone). If you start training before signing
            up, we keep this under a temporary guest account and move it to your account when you
            make one.
          </li>
          <li>
            <strong>Supporter purchases:</strong> which plan you bought, its status and renewal date,
            and the Stripe or App Store ID that identifies it.
          </li>
        </ul>
        <p>
          We never see or store your card number, we do not run advertising, and we do not track you
          across other companies' apps or websites. Chess engine analysis (Stockfish) runs locally in
          your browser or on your phone.
        </p>
      </LegalSection>

      <LegalSection heading="2. How we use your information">
        <p>We use your information solely to operate the Service: to</p>
        <ul className="list-disc pl-6 space-y-2">
          <li>authenticate you and maintain your account;</li>
          <li>import and analyze your games to identify trainable mistakes;</li>
          <li>track your training progress and spaced-repetition schedule;</li>
          <li>
            send you training reminders and progress updates by email. These are on by default for
            accounts with an email address; switch them off in your profile or with the unsubscribe
            link in any email;
          </li>
          <li>and respond to support requests.</li>
        </ul>
        <p>We do not sell your personal information.</p>
      </LegalSection>

      <LegalSection heading="3. Third-party services">
        <p>The Service relies on the following providers:</p>
        <ul className="list-disc pl-6 space-y-2">
          <li>
            <strong>Cloudflare</strong> — hosts the website, our database and sign-in, and delivers
            our emails. Your account and game data are stored there.
          </li>
          <li>
            <strong>Supabase</strong> — our previous database host. It holds a copy of account and game
            data from before November 22, 2026, until we shut it down.
          </li>
          <li>
            <strong>Google, Apple and Lichess</strong> — provide sign-in. We receive the account details
            described above.
          </li>
          <li>
            <strong>Chess.com and Lichess</strong> — your browser or the iOS app fetches your public
            game history from their APIs when you sync.
          </li>
          <li>
            <strong>Discord</strong> — if you connect your account, we add you to our server and give you
            roles there for your rating band, rank, flair and Baron status, which other members can see.
            Members can also see your knight, streak and training totals with the /knight command, and we post
            your new ranks and weekly leaderboard places there. Disconnect it in your profile to remove the roles.
          </li>
          <li>
            <strong>Stripe</strong> — processes supporter payments on the website. If you pay there, Stripe
            receives your email address and payment details; we store only your Stripe customer ID and
            subscription status, never your card number.
          </li>
          <li>
            <strong>Apple</strong> — processes supporter payments in the iOS app. Apple tells us which
            plan you bought and when it renews or ends, never your payment details.
          </li>
          <li>
            <strong>PostHog</strong> — product analytics and session recordings (the usage data
            described above), stored in the United States. Signed-in usage is tied to your account
            id, never your email address.
          </li>
        </ul>
        <p>Each provider processes data under its own privacy policy.</p>
      </LegalSection>

      <LegalSection heading="4. Data retention">
        <p>
          We retain your data for as long as your account is active. You can delete your account in
          the iOS app (Account → Delete account) or in your profile on the website. If you do, or
          ask us to remove your data, we delete your profile, imported games, blunders, and training
          history.
        </p>
      </LegalSection>

      <LegalSection heading="5. Your rights">
        <p>
          You can access, correct, export, or delete your personal data. Depending on where you live
          (for example, under GDPR or CCPA), you may have additional rights regarding your data. To
          exercise any of these, email us at{' '}
          <a className="underline hover:text-gold-dark" href={`mailto:${CONTACT_EMAIL}`}>
            {CONTACT_EMAIL}
          </a>
          .
        </p>
      </LegalSection>

      <LegalSection heading="6. Security">
        <p>
          Data travels over encrypted connections, and our servers check that each user can only
          access their own data. No system is perfectly secure, but we take reasonable measures to
          protect your information.
        </p>
      </LegalSection>

      <LegalSection heading="7. Children">
        <p>
          The Service is not directed to children under 13, and we do not knowingly collect data from
          them.
        </p>
      </LegalSection>

      <LegalSection heading="8. Changes to this Policy">
        <p>
          We may update this Policy from time to time. Material changes will be reflected in the
          effective date above.
        </p>
      </LegalSection>

      <LegalSection heading="9. Contact">
        <p>
          Questions or requests about your privacy? Email{' '}
          <a className="underline hover:text-gold-dark" href={`mailto:${CONTACT_EMAIL}`}>
            {CONTACT_EMAIL}
          </a>
          .
        </p>
        <p className="text-sm text-text-primary/60">
          See also our{' '}
          <Link className="underline hover:text-gold-dark" to="/terms">
            Terms of Service
          </Link>
          .
        </p>
      </LegalSection>

      <p className="text-sm text-text-primary/60">
        This document is a good-faith plain-language summary provided for transparency and is not
        legal advice.
      </p>
    </LegalPage>
  );
}
