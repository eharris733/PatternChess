import { BOTS } from '../../bots/roster';
import type { EndgameOpponent } from '../../services/endgameBot';
import { useT } from '../../i18n/useT';

/**
 * The bot across the board: every villain on the /play roster with its Elo,
 * the default marked "you + 200". Shown only before the first move, as one
 * compact select inside the panel width (no heading; the goal line names the
 * bot). The pick applies from the bot's next reply.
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
    <select
      aria-label={t('eg.opponent')}
      className="h-9 w-full min-w-0 max-w-full truncate border-2 border-text-primary/30 bg-surface px-2 text-sm text-text-primary hover:border-text-primary"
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
  );
}
