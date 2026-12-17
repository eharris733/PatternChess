import { BOTS } from '../../bots/roster';
import type { EndgameOpponent } from '../../services/endgameBot';
import { useT } from '../../i18n/useT';

/**
 * "Opponent": every villain on the /play roster with its Elo, the default
 * marked "you + 200". The pick applies from the bot's next reply.
 */
export function OpponentSelect({
  opponent,
  defaultOpponent,
  onChange,
}: {
  opponent: EndgameOpponent;
  defaultOpponent: EndgameOpponent;
  onChange: (botId: string) => void;
}) {
  const t = useT();
  return (
    <label className="flex flex-wrap items-center gap-2 text-sm text-text-primary">
      <span className="label">{t('eg.opponent')}</span>
      <select
        aria-label={t('eg.opponent')}
        className="min-h-10 border-2 border-text-primary bg-surface px-2 font-semibold text-text-primary"
        value={opponent.bot.id}
        onChange={(e) => onChange(e.target.value)}
        data-testid="endgame-opponent"
      >
        {BOTS.map((b) => (
          <option key={b.id} value={b.id}>
            {b.id === defaultOpponent.bot.id
              ? t('eg.opponentDefault', { name: b.name, elo: String(b.elo) })
              : t('eg.opponentOption', { name: b.name, elo: String(b.elo) })}
          </option>
        ))}
      </select>
    </label>
  );
}
