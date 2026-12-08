# Automatable, data-driven chess short-form formats and programmatic video for app growth

Research date: 2026-12-05. Note: several primary pages (postiz.com, socialmediatoday.com, ai.engineer) could not be fetched from this session (network allowlist), so some findings rely on search-result summaries of those pages; these are marked "(summary)". Vendor/promotional numbers are marked UNVERIFIED.

## 1. Accounts posting automated or semi-automated chess content, and how they perform

### Takeaway
I found no documented, high-performing *fully automated* chess account (engine battles, Maia-vs-Maia, stats animations). The chess formats with a proven track record are human-hosted and built on an **Elo/rating hook** ("Guess the Elo", "2800 elo vs 400 elo") or a **big-data curiosity** ("rarest move in 5 billion games"); both are reproducible from PatternChess's data, but the evidence that they work comes from personality-driven channels, not faceless ones.

### Cited Findings
- GothamChess's "Guess the Elo" (viewers submit games, Levy guesses the rating) is described by a fan writer as "by far the most popular and successful series on his youtube channel" (opinion, not measured) — [Chess.com blog](https://www.chess.com/blog/Kevon-Hazard/guess-the-elo-is-pure-chess-chaos-and-were-obsessed)
- vidIQ (third-party estimate, late Nov 2026): GothamChess median ~1.08M views across 48 recent uploads; "GUESS THE ELO IS RUINING MY LIFE" ~1.71M (1.9x outlier); a Short titled "2800 elo vs 400 elo" ~2.0M views; a "BLINDFOLD BATTLE" Short ~5.17M — [vidIQ GothamChess](https://vidiq.com/youtube-stats/channel/@gothamchess/videos/index.md) (summary)
- The Elo-guessing format spawned fan clones (a Lichess user built a guessing website; a dedicated "elo-guessr" site with a history-of-the-format blog) — [Lichess forum](https://lichess.org/forum/off-topic-discussion/guess-the-elo-website); [elo-guessr history](https://elo-guessr.pages.dev/blog/history-of-guess-the-elo.html)
- Big-data chess curiosity: YouTuber Paralogical analyzed 5+ billion Lichess games to find "the rarest move in chess", published code/data on GitHub, and was picked up by Kottke (mainstream blog) — [Kottke](https://kottke.org/24/06/whats-the-rarest-move-in-chess). View count not found.
- A 2026 AI Engineer Europe talk covers "running a chess YouTube channel entirely by AI"; per the search summary it had not yet reached YouTube monetization — i.e., not a proven success — [AI Engineer talk](https://ai.engineer/talks/BqZrTdgBaPw-running-chess-youtube-channel-entirely-by-ai) (summary; page not fetchable)
- No automated Stockfish-vs-Leela Shorts channel with verifiable view counts was found; aggregator pages with titles like "Stockfish DESTROYS 3634 Elo Leela" have no verifiable channel data — [search summary / findachannel](https://www.findachannel.net/Channels/chess-engine-battle/)
- Engine-vs-AI spectacle does draw: the 2025 "Chatbot Chess Championship" (Stockfish vs seven generative-AI chatbots) streamed on GothamChess — [GoTranscript summary](https://gotranscript.com/public/stockfish-triumphs-in-2025-chatbot-chess-championship)
- Maia caveat: Maia models cover 1100–1900; informal Lichess forum tests found the 1100 and 1900 bots' performance ratings within ~200 points of each other, because each model plays like "a committee" of players at that rating (averages out individual mistakes) — [Lichess Maia blog](https://lichess.org/blog/X9PUixUAANCqFRSh/introducing-maia-a-human-like-neural-network-chess-engine); [Maia site](https://maiachess.com/blog/introducing_maia)
- No TikTok/YouTube "Maia 1100 vs Maia 1900" videos were found in search.
- Lichess move-frequency data is public and rating-segmentable (e.g. e4 ~58.7%, d4 ~25.3% of first moves; Na3/Nh3 <0.1%); forum users note stats differ sharply by rating pool — [Lichess forum](https://lichess.org/forum/general-chess-discussion/popularity-of-initial-moves)

### Inferences
- The Elo gap is the strongest proven chess hook. Automatable versions from PatternChess data: "How each Elo plays this position" (opening book move frequencies by rating band, then Maia's move at 1100/1500/1900, then Stockfish's), "Guess the Elo" using real anonymized user games with the reveal at the end (rewards completion), and "Same position, 800 vs 2200: who blundered?".
- Maia 1100 vs Maia 1900 full games are a weak format: the strength gap is small (forum tests), games are long, and the result is predictable. Better: single-position clips where the *distribution* of human moves differs dramatically by rating (opening book data is more dramatic than Maia here).
- Aggregate "N players fell for this" stats (PatternChess's existing "fall" format) resemble the "rarest move" big-data hook, but the current execution (narrated puzzle) competes with countless puzzle accounts. Leading with the statistic ("2,400 players made this exact move. Only 3% of 2000+ players do.") is a sharper, more original-data hook.
- Engine battles appear commoditized and unoriginal (they also risk YouTube's "repetitive/template" category, see §3).

### Gaps
- No view/follower data for any faceless/automated chess account on TikTok or Instagram; searching TikTok directly was not possible with available tools.
- Paralogical's "rarest move" view count not found.
- No data on stats-animation / bar-chart-race chess accounts.

## 2. Apps that grew via faceless or programmatic short-form; what worked; numbers

### Takeaway
The best-documented short-form app growth (Duolingo) is personality/mascot-driven, not programmatic. Faceless/programmatic case studies exist (TikTok photo slideshows run by AI agents, high-volume faceless accounts) but are almost all self-reported or vendor-promoted, with modest verified revenue.

### Cited Findings
- Duolingo TikTok: first viral video was its 39th post (Sept 2021), poking fun at the owl mascot; following grew from ~100k to 1.7M, ~8M (2023), ~16.3M (Jan 2026 report). Team mantra: "the comment section is our social brief." — [Sprout Social](https://sproutsocial.com/insights/duolingo-tiktok-success/); [Adweek](https://www.adweek.com/brand-marketing/duolingo-duo-owl-marketing-strategy/); [Brand24](https://brand24.com/blog/duolingo-social-media-strategy/?so=1)
- Duolingo's marketing director: "A significant amount of our user growth comes from people seeing us on TikTok"; Adweek cites MAU growing from 40.5M (2021) to 116.7M, not attributed to TikTok alone — [Adweek](https://www.adweek.com/brand-marketing/duolingo-duo-owl-marketing-strategy/)
- "Larry" (Oliver Henry's OpenClaw agent on an old gaming PC): generates 6-slide TikTok photo slideshows (hook text on slide 1, story-style caption mentioning the app naturally), uploads them as TikTok **drafts** via the Postiz API; claims 500K views in ~5 days / "millions" in a week, ~$588 MRR across two iOS apps in a week, later cited as 1M+ views / $670 MRR. Self-reported, promotional sourcing — [Postiz blog](https://postiz.com/blog/ai-agent-tiktok-views-postiz-api) (summary); [Stack Junkie](https://www.stack-junkie.com/blog/how-to-automate-tiktok-marketing-with-openclaw-larry-skill-deep-dive) — UNVERIFIED
- Postiz also published "why draft mode saves your accounts" for automated slideshows (i.e., automation posting directly risks account flags) — [Postiz](https://postiz.com/blog/automate-tiktok-slideshow-ai-agents-postiz) (title only)
- Small automated example: a developer's automated slideshows brought an iOS app 100+ downloads and 1,000+ likes (Apr 2026) — [Postiz](https://postiz.com/blog/automate-tiktok-slideshow-marketing-ai-agents-postiz) (summary) — UNVERIFIED
- Other claims: Couple Joy faceless slideshows 2M+ views/60K likes over 200+ videos (~10K views/video average) — [Playkit Report](https://playkit.substack.com/p/couple-joy-faceless-slideshow-growth); Rayz AI "$80K MRR in 75 days" via faceless TikTok and Humans Anonymous "136M views in 260 days, #1 App Store" — [Shortimize](https://www.shortimize.com/blog/from-zero-to-80k-mrr-in-75-days-how-rayz-ai-mastered-tiktok-marketing), [Shortimize](https://shortimize.com/blog/136m-views-in-260-days-on-tiktok-to-reach-1-on-the-appstore); DBLI "40,000 downloads" via high-volume faceless — [Stormy.ai](https://stormy.ai/blog/scaling-social-growth-faceless-ugc-ai-influencers). All vendor case studies — UNVERIFIED.
- One guide cautions that TikTok's claim that carousels outperform video comes from TikTok's own format marketing, not an independent study — [The Solo Creators](https://thesolocreators.com/learn/faceless-tiktok-slideshows-free-traffic/)
- Chessly (GothamChess's course app): no reliable public user/revenue numbers; marketing blogs claim 1.2M users (UNVERIFIED); it is distributed by a personality with 7–8M YouTube subs — [Built by Foundry](https://www.builtbyfoundry.io/blog/levy-rozman-gothamchess-chessly-app); [Sherwood](https://sherwood.news/culture/how-the-chess-com-empire-makes-more-than-usd100m-a-year/)

### Inferences
- The faceless-slideshow playbook that indie apps report working is *relatable story + app as a natural mention*, posted at volume, not a branded daily product demo. For PatternChess this suggests carousels like "I blundered the same fork 40 times until…" built from real (anonymized) data, with the app mentioned in the caption.
- Duolingo shows a persistent character drives brand recall; PatternChess's original villain bots / Bishopman story could serve as a mascot layer over automated data clips (character reacts to the stat), which also strengthens "originality" signals (§3).
- Average views per faceless video in credible-ish cases are low (thousands to ~10K); success comes from a few outliers, which argues for volume + rapid format iteration.

### Gaps
- No Chess.com/Lichess/Aimchess data on short-form-driven installs found.
- No independent audited numbers for faceless/programmatic app growth.

## 3. AI voice/TTS, "AI slop" perception, and platform labeling/demotion (2025–2026)

### Takeaway
No platform bans AI-assisted video, but all three now penalize *unoriginal, template, mass-produced* content in reach or monetization, and TikTok lets users dial AI content down. Template-identical daily videos with TTS sit close to these lines; adding original data, commentary and variation is the defense. Viewer research suggests AI labels lower perceived effort/authenticity.

### Cited Findings
- YouTube, July 15, 2025: YPP guidelines updated to "better identify mass-produced and repetitious content"; "repetitious" renamed "inauthentic"; categories include generic, repetitive or template-based content. Monetization only, not a removal policy; YouTube called it a clarification — [TechCrunch](https://techcrunch.com/2025/07/09/youtube-prepares-crackdown-on-mass-produced-and-repetitive-videos-as-concern-over-ai-slop-grows); [Search Engine Journal](https://www.searchenginejournal.com/youtube-targets-mass-produced-content-in-monetization-update/550337/); [Plagiarism Today](https://www.plagiarismtoday.com/2025/07/08/youtube-targets-inauthentic-content/)
- TikTok, Nov 2025: testing an AIGC slider in "Manage Topics" letting users see less AI-generated content (no full off switch); testing invisible watermarking; labels applied to content with C2PA Content Credentials / TikTok AI tools; 1.3B+ videos labeled to date — [TechCrunch](https://techcrunch.com/2025/11/18/tiktok-now-lets-you-choose-how-much-ai-generated-content-you-want-to-see/); [TikTok Newsroom](https://newsroom.tiktok.com/more-ways-to-spot-shape-and-understand-ai-content?lang=en)
- Instagram: 2024 change replaced copies with originals in recommendations and made aggregators ineligible for recommendations; Apr 30, 2026 extension to photos and carousels with a rolling 30-day window — an account posting mostly others' content loses recommendation eligibility; "material edits" = new narration, graphics or commentary — [Engadget](https://www.engadget.com/instagrams-algorithm-overhaul-will-reward-original-content-and-penalize-aggregators-130018977.html); [Tubefilter 2026](https://tubefilter.com/2026/04/30/instagram-removes-algorithm-recommendations-repost-content-aggregator); [PetaPixel](https://petapixel.com/2026/04/30/new-instagram-policies-target-reposted-content/)
- MediaPost reports 75% of US recommendations come from posts Instagram considers original (date unclear) — [MediaPost](https://www.mediapost.com/publications/article/414773/instagram-algorithm-update-deprioritizes-unorigina.html)
- Perception: an AI label leads viewers to think the creator put in less effort, reducing perceived authenticity — [SSIR](https://ssir.org/articles/entry/ai-disclosures-social-media-disengagement); Gartner (via CMSWire): half of consumers prefer brands that avoid AI in customer-facing content, 78% say clear AI labeling is essential to trust — [CMSWire](https://www.cmswire.com/digital-marketing/is-your-brands-ai-content-ready-for-tiktoks-new-labeling-system/)
- UBC Sauder (2024): TikTok creators using AI voice were more productive but their content was more negative — [UBC News](https://news.ubc.ca/2024/05/tiktok-users-more-productive-and-negative-when-they-use-ai-voice/)
- Human voiceovers reduced cognitive load and raised purchase intent vs AI voiceovers in an ad study cited by a 2025 Tilburg thesis — [Tilburg thesis](https://arno.uvt.nl/show.cgi?fid=183349); a 2025 Gothenburg thesis found no direct effect of AI disclosure on ad attitudes — [GUPEA](https://gupea.ub.gu.se/server/api/core/bitstreams/2207117d-b5ac-4be2-b0c3-98071825c5b4/content) (mixed evidence)

### Inferences
- PatternChess's pipeline is original data (own game DB, own stats) with own narration, so it is not "aggregator" content, but identical daily templates + stock TTS voice may read as low-effort/"slop" to viewers and the TikTok AIGC slider could shrink reach if labeled. Mitigations: vary templates, put the unique statistic up front, consider text-only + music (no TTS) variants or a human voice for top performers, and avoid C2PA-tagged AI assets if not needed (synthesized board renders aren't generative AI; TTS may or may not be labeled — unknown).
- YouTube Shorts monetization risk is irrelevant if the goal is installs, but the "template-based" signal likely correlates with recommendation quality scoring too (inference, not documented).

### Gaps
- Whether TikTok auto-labels videos containing third-party TTS (e.g. Kokoro) is undocumented.
- No experiment found measuring reach of TTS vs human voice vs no voice on TikTok/Reels.

## 4. User-generated / personalized shareable recaps

### Takeaway
Personalized recaps are the strongest evidence of shareability at scale (Spotify Wrapped: ~500M shares in ~24h in 2025), and Chess.com already ships a "Year in Chess" share feature, but no share/virality numbers exist for chess recaps.

### Cited Findings
- Spotify Wrapped 2025: 200M+ engaged users in 24h (+19% YoY; 2024 took 62 hours to reach 200M); ~500M shares (in-app shares, screenshots, downloads) in ~a day, +41% YoY (Spotify's own figures) — [Music Business Worldwide](https://www.musicbusinessworldwide.com/spotify-wrapped-campaign-hit-200m-engaged-users-in-24-hours-a-19-yoy-increase); [IBTimes](https://www.ibtimes.com/record-breaking-spotify-wrapped-2025-sees-200m-engage-500m-shares-day-3792059)
- But Meltwater found social *mentions* flat: ~3.46M in launch week 2024 vs ~3.4M in 2025 — [Meltwater](https://www.meltwater.com/en/blog/spotify-wrapped-listening-age-analysis)
- 2025's breakout element was a novel, slightly provocative metric ("listening age") that people compared — [Fast Company](https://www.fastcompany.com/91454685/spotify-wrapped-2025-eagerly-checking-your-listening-age-everyone-else-is-too)
- Chess.com announced "Year in Chess", packaging a user's last 365 days (streaks, international play, bot games) for sharing on social media; a forum user asked for a more playful Wrapped-style summary — [Chess.com announcement](https://www.chess.com/news/view/announcing-year-in-chess?page=4); [Chess.com forum](https://www.chess.com/clubs/forum/view/chess-wrapped-1?lc=1)
- Chess.com's top Instagram reel of 2024 (Gukesh hugging his father) had 4.6M likes — human emotional moments, not data — [Chess.com 2024 Year in Review](https://www.chess.com/article/view/year-in-review-2024?page=3)

### Inferences
- PatternChess holds unique personal data (worst blunder, most repeated mistake, "your blunder twin: 1,200 others made it", opening you leave theory in, "chess age"/"your rating at blunders"). A Wrapped-style vertical video/GIF per user — rendered by the existing pipeline and share code — turns users into distributors; one comparable, slightly provocative headline metric (like "listening age") matters more than many stats. Timing: late December window is weeks away (today 2026-12-05).
- Share counts can be measured with the existing `recordShare`/referral-code machinery.

### Gaps
- No share or install figures for Chess.com Year in Chess or any chess recap.

## 5. Practical: cadence, volume testing, hook A/B tests, multiple accounts, metrics

### Takeaway
Platforms now provide native A/B and non-follower testing (Instagram Trial Reels); public benchmarks for completion/hold are vendor estimates. Volume + format iteration with retention metrics (2s/3s hold, average % watched, shares) is the consensus practice, but evidence quality is low.

### Cited Findings
- Instagram Trial Reels (Dec 2024; later for all public creators with 1,000+ followers): shown to non-followers first, not on the grid; creators used it as a growth hack by feeding old videos for fresh reach — [Meta](https://about.fb.com/news/2024/12/trial-reels-try-content-non-followers/); [Tubefilter](https://www.tubefilter.com/2025/01/23/instagram-trial-reels-growth-hacking-creator-economy/); Kapwing notes non-followers convert less — [Kapwing](https://www.kapwing.com/resources/instagram-trial-reels-study-what-we-learned-after-a-trial-reel-hit-1-million-views/)
- Dash Social H1 2025 (970 brand accounts): on average only ~10% of viewers watch a full TikTok; typical viewer consumes ~30% — [Dash Social PDF](https://pages.dashsocial.com/hubfs/social-media-benchmark/2025/H2/tiktok.pdf)
- Completion benchmarks conflict: WebFX 40–60% for well-optimized content; Dataslayer recommends 70%+ without data — [WebFX](https://www.webfx.com/blog/social-media/tiktok-benchmarks/); [Dataslayer](https://www.dataslayer.ai/blog/tiktok-algorithm-2025-complete-guide-for-marketers)
- TikTok hold rate is often computed as 6-second views ÷ 2-second views; TikTok's 2-second threshold makes hook rates non-comparable with Meta's 3-second — [Billo](https://billo.app/blog/hook-rate-to-hold-rate)
- Automated slideshow operators upload as drafts to reduce account risk ("Draft Mode Saves Your Accounts") — [Postiz](https://postiz.com/blog/automate-tiktok-slideshow-ai-agents-postiz) (title/summary)
- Duolingo's practice: mine comments as the brief — [Adweek](https://www.adweek.com/brand-marketing/duolingo-duo-owl-marketing-strategy/)

### Inferences
- PatternChess posts 1 video/day to one account per platform with one format family: too few shots to find an outlier. Suggest 2–4/day across 3–5 distinct formats for 2–3 weeks, kill bottom formats, and use Trial Reels on Instagram to test hooks on non-followers; on TikTok, test hook variants by posting the same data with different first-frame text.
- Track per video: 2s/3s hook rate, 6s hold, average % watched, completion, shares and saves per 1k views, profile visits and link clicks (attribute installs with `utm_source=tiktok|instagram` — already supported by `signupChannel`).
- Multiple accounts (per format/language) is a common indie tactic, but I found no primary evidence or policy statement for it in this pass; automation that posts directly risks flags (draft mode advice).

### Gaps
- No primary TikTok documentation of ranking weights (shares vs completion).
- No reliable data on optimal posting frequency for new accounts.
- No evidence found on multi-account policy enforcement.
