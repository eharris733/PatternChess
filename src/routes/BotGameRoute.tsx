import { useRef } from 'react';
import { Navigate, useParams } from 'react-router-dom';
import { useSupporter } from '../hooks/useSupporter';
import { useAuth } from '../auth/useAuth';
import { GUEST_STORY_BOTS, isStoryBotUnlocked, storyBotById, storyIndex, type StoryBot } from '../bots/pathways';
import { CAMPAIGN_PATH } from '../bots/campaign';
import { useStoryState } from '../hooks/useStoryState';
import { useCampaignStops } from '../hooks/useCampaignStops';
import { StoryGame } from './StoryGame';

/**
 * /play/:botId — a campaign duel (The Lord of the Board, StoryGame). Since
 * 2027-01-01 Play is that one campaign: a Checkham City villain's old link
 * (src/bots/roster.json, still bundled by iOS and recorded by the server)
 * lands on /play.
 */
export function BotGameRoute() {
  const { botId = '' } = useParams();
  const { user } = useAuth();
  const storyBot = storyBotById(botId);
  if (!storyBot) return <Navigate to="/play" replace />;
  return <StoryGameGate key={storyBot.id} bot={storyBot} guest={!user} />;
}

/**
 * A duel opens only in order (Chapter 2 for supporters), once the player's
 * rating is known, and after its tactics stop (src/bots/campaign.ts): a stop
 * still to do sends the player back to the campaign, where it starts.
 */
function StoryGameGate({ bot, guest }: { bot: StoryBot; guest: boolean }) {
  const story = useStoryState();
  const supporter = useSupporter();
  const stops = useCampaignStops();
  // Once the duel is open it stays open: a refetch mid-game must never unmount the board.
  const opened = useRef(false);
  if (opened.current) return <StoryGame key={bot.id} bot={bot} rating={story.rating ?? 0} beatenBefore={story.beaten.has(bot.id)} guest={guest} />;
  if (!story.ready || (!guest && (supporter.isPending || !stops.ready))) return <div className="mx-auto max-w-4xl" aria-busy="true" />;
  const open = guest ? storyIndex(bot.id) < GUEST_STORY_BOTS : isStoryBotUnlocked(bot.id, story.beaten, supporter.isSupporter);
  if (!open || story.rating == null) return <Navigate to={CAMPAIGN_PATH} replace />;
  if (!guest && stops.statusOf(bot.id) === 'todo') return <Navigate to={CAMPAIGN_PATH} replace />;
  opened.current = true;
  return <StoryGame key={bot.id} bot={bot} rating={story.rating} beatenBefore={story.beaten.has(bot.id)} guest={guest} />;
}
