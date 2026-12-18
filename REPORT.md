# Solwyn: Version 1 report

## What I built
A story-mode roleplay site where you play a god and an AI narrator runs a city in Solwyn. It's plain HTML/CSS/JS with no backend and no build step.

- **Home**: the title, where you are in the story, the people's faith in you, and which narrator is set up.
- **World** (world bible editor): region, city, the wider planet, "you, the god", tone, rules, values, a **Never allowed** list, and entries for gods, factions, places and key characters (with "also called" names). Filled with a full starting world: Solwyn, a modern northern nation above the clouds, ruled by the Sovereign and her Nine Hands of the Pale Crown, under you, the One Above.
- **Story** (story map editor): acts → chapters → beats, hints toward the finale (each with a private note on how it leads there), side stories that unlock after a chosen chapter, a secret finale card, and a "Threads to the finale" overview. Filled with a sample of 2 acts, 4 chapters and 2 side stories.
- **Play**:
  - God actions: Speak, Answer a prayer, Bless, Punish, Weather (with quick picks), and Free text.
  - **Continue** lets the story move on without you.
  - Story text fades in smoothly as it streams.
  - Undo and Retry for the last turn.
  - A small faith meter, the weather, and beat-progress dots.
- **Chronicle** (book icon on the Play screen) has six tabs:
  - **Path**: beats, side stories you can follow, revealed clues, and the editable summaries.
  - **People**: characters met and the dead.
  - **Promises**: open, kept or broken.
  - **City**: lasting changes and the weather.
  - **Faith**: score, mood and recent changes.
  - **Memory**: exactly what was sent to the AI, section by section.
- **Memory system**:
  - The world bible is sent with every reply.
  - Only the current chapter's beats and hints are sent, plus clues already revealed. Later chapters and the finale are never sent.
  - The narrator marks each finished beat itself. When a chapter's last beat is done, it writes a chapter summary automatically and moves to the next chapter.
  - Long chapters are also folded into a running summary, so nothing falls out of memory.
  - A tracker records characters met, promises, deaths, city changes, and faith/mood. The AI adds hidden tags to each reply, and the site also adds any known character it names to "met" automatically.
  - Lore lookup: when a name or alias comes up, that entry's full details are added to the prompt.
  - Each prompt is built from these pieces in priority order and trimmed to a size limit you can set (default 24,000 characters, about 6,000 tokens).
- **Saving**: everything is saved in the browser (IndexedDB, with a localStorage fallback). In Settings you can export and import a backup. On phones, export uses the share sheet, like your current site.
- **Look**: a soft winter-dawn sky (slate blue, misty blue, lilac, pale gold, snow white, icy blue) with slowly drifting glows, gently falling snow, frosted-glass panels, soft rounded shapes, screens that fade and glide into each other, a chronicle panel that slides up, and buttons that respond gently when tapped. Fonts are Outfit, Inter and Literata (for the story text). A "Light" motion setting turns the effects down.

## How to open it and try it
1. Open `index.html` in the `solwyn` folder (in Downloads) in a browser. Double-clicking works because there's no build step.
2. With no key: go to **Settings → Provider → Demo (offline, no key)**, then **Play → Begin the story**. The demo writes simple canned scenes. It's only for clicking around.
3. For a real story: in **Settings**, pick DeepSeek (or OpenRouter, Groq or Google), paste your key, and play.
4. Test: `node tests/smoke.mjs` runs headless Edge at phone size (390×844). Result: **22/22 checks passed**. It covered:
   - the site loads with no layout overflow
   - world edits survive a reload
   - the play screen sends a prompt containing the world bible, only chapter 1, and no finale notes
   - god actions are sent, lore lookup and the tracker work, and the prompt stays under the limit
   - the chapter summary is written automatically and chapter 2 starts
   - a side story unlocks, Undo works, and there are no page errors

## GitHub
https://github.com/alyssio/solwyn (private). It's completely separate from roleplay-app, which I only read and didn't change.

## Decisions I made on my own
1. **Folder**: `Downloads\Solwyn` already existed (empty). Windows treats it as the same folder as `solwyn`, so I used it.
2. **Title in one place**: `js/config.js` (`title`, `shortTitle`, `tagline`). The page title, home screen and footer all read from it.
3. **Plain script files, not ES modules**, so the site works when you double-click `index.html` with no server.
4. **Providers copied from roleplay-app**: DeepSeek (the default), OpenRouter, Groq and Google, using the same endpoints and per-provider keys. The model box accepts any model name and suggests common ones.
5. **Added a "Demo" provider** that needs no key. It makes trying the site possible and served as the fake AI for the test.
6. **API keys are never put in backups**, and importing a backup keeps your current keys. This is safer than roleplay-app, which includes settings in its backups.
7. **Storage**: IndexedDB like roleplay-app, because long stories can outgrow the 5 MB localStorage limit.
8. **How the AI updates memory**: it adds hidden tags such as `[[BEAT]]`, `[[MET: …]]`, `[[PROMISE: …]]` and `[[FAITH: +3 | reason]]` at the end of each reply. The site reads them and strips them from the text. This needs one AI call per turn instead of two, which saves money.
9. **What's always sent**: the core world bible (overview, rules, values, gods, never-allowed list) plus a one-line index of every character, place and faction. Their *full* details are sent only when their name comes up (lore lookup). Without this, the world bible would overflow the limit as your lore grows.
10. **Spoiler protection**: hint "how it leads to the finale" notes and the finale card are only for you and are never sent. The narrator gets the current chapter's beats (later beats in the same chapter are labelled "do not start yet") and must finish them in order, one per reply at most.
11. **Faith** is a score from −100 to 100 plus a short mood line. Each reply can change it by at most ±15, so it moves gradually.
12. **Undo/Retry** restore a saved snapshot of the whole chronicle, so undoing a turn also undoes its tracker changes and any chapter change.
13. **Side stories**: you choose to follow one from the Chronicle. The main chapter pauses and resumes after the side story ends or when you pause it.
14. **Chapters with no beats** never end on their own; use "Finish this chapter now" in the Chronicle.
15. **Sample lore**: real-world names (the Sovereign, the Nine Hands, the City Council, the Chapel, the Works Guild) in a modern winter nation. You are only ever "the One Above". The story is open-ended: Arc 1 (The Festival of the Oath) is written in detail, later arcs are loose ideas, and the finale slot is empty.
16. **Fonts load from Google Fonts** (free). If they fail to load, the browser's built-in fonts are used.
17. **Dark theme only**. It suits the dusk look and phone reading at night.
18. **Mobile performance**: animations only move or fade things (no animated blur), snow is 14 tiny flakes on phones (22 on bigger screens) that only move, never blur, glass blur is limited to the header, dock, nav and panels, and the story feed shows the last 80 entries with a "Show earlier" button.

## Not done yet / what I'd build next
- Not done: hosting (left for you), app-install support (PWA), a light theme, images, and multiple saved campaigns.
- Next, in this order:
  1. Play a few real chapters with DeepSeek and tune the narrator instructions based on what goes wrong.
  2. Add a "lore pack" export/import (world and story map only), so you can swap lore without touching progress.
  3. Support several campaigns or save slots.
  4. Let the narrator suggest new world entries for you to approve when it invents a new shop or person.
  5. Add an "Add to Home Screen" app mode for Opera GX.
  6. Track a calendar or day counter for the city.

## What needs you
- **An AI key**: paste your DeepSeek (or other) key in Settings. It's stored only in your browser.
- **Hosting**: whenever you're ready (GitHub Pages works on a private repo only with a paid plan; Cloudflare Pages or Netlify are free).
- **Your lore**: replace the sample in World and Story. Settings → Reset brings the sample back if you need it.
- **Name**: if "Solwyn" changes, edit `js/config.js`.
