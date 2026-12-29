import { Link } from 'react-router-dom';
import { LegalPage, LegalSection } from '../components/legal/LegalPage';
import { useHead } from '../seo/useHead';

const EFFECTIVE_DATE = 'December 8, 2026';
const CONTACT_EMAIL = 'elliot@patternchess.com';

export function TermsRoute() {
  useHead({
    title: 'Terms of Service',
    description: 'The terms governing your use of PatternChess, the chess blunder-training app.',
    canonical: '/terms',
  });
  return (
    <LegalPage title="Terms of Service" effectiveDate={EFFECTIVE_DATE}>
      <p>
        These Terms of Service ("Terms") govern your use of PatternChess (the "Service"), a chess
        training website and iOS app operated by EH Solutions LLC ("we", "us", or "our"). By creating an
        account or using the Service, you agree to these Terms. If you do not agree, please do not
        use the Service.
      </p>

      <LegalSection heading="1. The Service">
        <p>
          PatternChess imports your past games from third-party chess platforms (Chess.com and
          Lichess), analyzes them with a chess engine to identify mistakes, and helps you train on
          those positions using a spaced-repetition method. The Service is provided for personal,
          non-commercial use.
        </p>
      </LegalSection>

      <LegalSection heading="2. Accounts">
        <p>
          You sign in using Google, Apple, Lichess or email. You are responsible for activity that occurs under your account
          and for keeping your sign-in credentials secure. You must be at least 13 years old (or the
          minimum age of digital consent in your jurisdiction) to use the Service.
        </p>
      </LegalSection>

      <LegalSection heading="3. Third-party game data">
        <p>
          When you connect a Chess.com or Lichess username, you confirm that you have the right to
          access and import the associated game history. Your use of those platforms remains subject
          to their own terms of service. We are not affiliated with, endorsed by, or responsible for
          Chess.com or Lichess.
        </p>
      </LegalSection>

      <LegalSection heading="4. Acceptable use">
        <p>
          You agree not to misuse the Service, including by attempting to disrupt it, access it
          through automated means beyond normal use, or use it to violate any law or the rights of
          others.
        </p>
      </LegalSection>

      <LegalSection heading="5. Intellectual property">
        <p>
          The Service, including its design, code, and branding, is owned by EH Solutions LLC, except
          for the open-source parts it includes. Your game data and training history remain yours.
        </p>
        <p>
          The website and the iOS app are free software under the{' '}
          <a href="/LICENSE.txt">GNU General Public License, version 3</a>, and come with no warranty.
          They include Stockfish, the Maia chess nets and, on the website, the chessground board, which
          are also under the GPL. The{' '}
          <a href="https://github.com/eharris733/PatternChess">source code</a> is public. Nothing in
          these terms limits your rights under that license. It doesn&apos;t cover the PatternChess name
          and logo, our server, or course and article text.
        </p>
      </LegalSection>

      <LegalSection heading="6. Baron subscription" id="supporter">
        <p>
          PatternChess is free to use, up to a daily training limit. You may choose to become a
          Baron (our supporter subscription) for $12 (USD) a month, billed monthly, or $60 (USD) a
          year, billed annually (shown as $5 a month). Prices are lower in some countries, based on
          where you subscribe from, and checkout may show them in your local currency. Subscribers who
          joined on the original $5 a month plan keep it.
          Payments on the website are processed by Stripe on behalf of EH Solutions LLC; we never see or store your
          card number.
        </p>
        <p>
          Your subscription renews automatically at the end of each billing period (a year or a month)
          until you cancel. You can cancel any time
          from "Manage subscription" in your profile; you keep Baron perks until the end of the
          period you have paid for, and you are not charged again. Payments already made are not
          refunded, except where the law requires it. If you think you were charged in error, email us
          within 30 days and we will look into it.
        </p>
        <p>
          If you subscribe in the iOS app, Apple charges your Apple Account at the price shown in the
          app, which can differ from the website's. It renews automatically unless you cancel at least
          24 hours before the current period ends. Manage or cancel it in your Apple Account's
          subscription settings, and ask Apple for refunds. Deleting your PatternChess account does not
          cancel an App Store subscription.
        </p>
        <p>
          Lifetime Baron is a single payment of $250 (USD), the same everywhere, that gives Baron perks
          for as long as we run PatternChess, with no renewal. Only 25 will be sold. It is not a
          subscription and is not refunded, except where the law requires it. A chargeback or reversed
          payment ends it. If you already subscribe, buying Lifetime Baron stops your subscription at the
          end of the period you have paid for. If we ever shut PatternChess down, Lifetime Baron ends with
          it.
        </p>
        <p>
          The first 100 people to become Barons (on any plan, on the website or in the iOS app) get a
          founder seat: one video call with a founder of PatternChess and a written diagnosis of their own
          games. We email you to book them within 2 days of joining. A founder seat is a one-time offer
          tied to your account, cannot be transferred, and is not exchanged for money; it stays yours if
          your subscription ends before you use it.
        </p>
        <p>
          Baron perks (such as flair, early access to the mobile app beta, and Baron-only content)
          may change over time. The Founding Baron flair stays on your account after your
          subscription ends.
        </p>
      </LegalSection>

      <LegalSection heading="7. Disclaimer of warranties">
        <p>
          The Service is provided "as is" and "as available", without warranties of any kind, whether
          express or implied. We do not warrant that the Service will be uninterrupted, error-free, or
          that engine analysis or training recommendations will be accurate. PatternChess is a
          training aid, not chess instruction or coaching advice.
        </p>
      </LegalSection>

      <LegalSection heading="8. Limitation of liability">
        <p>
          To the maximum extent permitted by law, EH Solutions LLC will not be liable for any
          indirect, incidental, or consequential damages arising from your use of the Service. The
          Service is offered at no cost, and our total liability to you is limited to the amount you paid us in the 12 months before the claim, if any.
        </p>
      </LegalSection>

      <LegalSection heading="9. Termination">
        <p>
          You may stop using the Service and delete your account at any time. We may suspend or
          terminate access if you violate these Terms or if we discontinue the Service.
        </p>
      </LegalSection>

      <LegalSection heading="10. Changes to these Terms">
        <p>
          We may update these Terms from time to time. If we make material changes, we will update the
          effective date above. Continued use of the Service after changes take effect constitutes
          acceptance of the updated Terms.
        </p>
      </LegalSection>

      <LegalSection heading="11. Contact">
        <p>
          Questions about these Terms? Email us at{' '}
          <a className="underline hover:text-gold-dark" href={`mailto:${CONTACT_EMAIL}`}>
            {CONTACT_EMAIL}
          </a>
          .
        </p>
        <p className="text-sm text-text-primary/60">
          See also our{' '}
          <Link className="underline hover:text-gold-dark" to="/privacy">
            Privacy Policy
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
