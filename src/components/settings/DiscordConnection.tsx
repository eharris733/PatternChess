import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { DISCORD_URL } from '../../lib/discord';
import { disconnectDiscord, getDiscordStatus, setDiscordAnnounce, type DiscordStatus } from '../../services/db/discord';
import { useT } from '../../i18n/useT';

const KEY = ['discord', 'status'];
/** `?discord=` from functions/api/discord/callback.ts ("cancelled" needs no message). */
const RESULT = { connected: 'discord.connected', taken: 'discord.taken', failed: 'discord.failed' } as const;

/**
 * /profile → Accounts: connect Discord, so the server shows the player's rank,
 * rating band, flair and Baron role (workers/notifier/src/discordLink.ts).
 * Connecting leaves for Discord's approval screen and comes back here.
 */
export function DiscordConnection() {
  const t = useT();
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const { data, isPending } = useQuery({ queryKey: KEY, queryFn: getDiscordStatus, staleTime: 60_000 });

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const result = params.get('discord');
    if (!result) return;
    if (result in RESULT) setMessage({ ok: result === 'connected', text: t(RESULT[result as keyof typeof RESULT]) });
    params.delete('discord');
    const qs = params.toString();
    window.history.replaceState(null, '', `${window.location.pathname}${qs ? `?${qs}` : ''}${window.location.hash}`);
  }, [t]);

  const connect = () => {
    setBusy(true);
    window.location.assign('/api/discord/connect');
  };

  const disconnect = async () => {
    setBusy(true);
    setMessage(null);
    try {
      await disconnectDiscord();
      queryClient.setQueryData(KEY, null);
    } catch {
      setMessage({ ok: false, text: t('discord.unavailable') });
    }
    setBusy(false);
  };

  const setAnnounce = async (announce: boolean) => {
    const before = data!;
    setMessage(null);
    queryClient.setQueryData<DiscordStatus>(KEY, { ...before, announce });
    try {
      await setDiscordAnnounce(announce);
    } catch {
      queryClient.setQueryData(KEY, before);
      setMessage({ ok: false, text: t('discord.saveFailed') });
    }
  };

  return (
    <div className="flex scroll-mt-6 flex-col gap-2" id="discord" data-testid="discord-connection">
      <h3 className="heading-md">Discord</h3>
      {!data && <p className="text-sm text-text-primary">{t('discord.help')}</p>}
      <div className="flex items-center gap-3 border-2 border-text-primary/15 px-3 py-2">
        <div className="flex min-w-0 flex-1 flex-col">
          <span className="truncate text-sm font-semibold text-text-primary">{data ? `@${data.username}` : 'Discord'}</span>
          {data?.inServer && data.roles.length > 0 && (
            <span className="text-sm text-text-primary">{t('discord.roles', { roles: data.roles.join(', ') })}</span>
          )}
          {data && !data.inServer && (
            <span className="text-sm text-text-primary">
              {t('discord.notInServer')}{' '}
              <a href={DISCORD_URL} target="_blank" rel="noreferrer" className="underline">
                {t('discord.join')}
              </a>
            </span>
          )}
        </div>
        {isPending ? null : data ? (
          <button type="button" className="btn-ghost h-8 px-2 text-xs underline" disabled={busy} onClick={() => void disconnect()}>
            {t('accounts.disconnect')}
          </button>
        ) : (
          <button type="button" className="btn-outline h-8 px-3 text-xs" disabled={busy} onClick={connect}>
            {busy ? t('accounts.connecting') : t('accounts.connect')}
          </button>
        )}
      </div>
      {data && (
        <label className="flex items-center gap-2 text-sm text-text-primary">
          <input type="checkbox" checked={data.announce} onChange={(e) => void setAnnounce(e.target.checked)} />
          {t('discord.announce')}
        </label>
      )}
      {message && (
        <p className={`text-sm ${message.ok ? 'text-correct' : 'text-incorrect'}`} role={message.ok ? 'status' : 'alert'}>
          {message.text}
        </p>
      )}
    </div>
  );
}
