// Speaker detection tests for character voices: node tests/voices.test.mjs
// Each case lists who must be heard for every quoted line, in order. "narrator" means the line
// could not be confirmed and must fall back to the narrator voice (never a guessed character).
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ctx = { window: {}, console };
vm.createContext(ctx);
for (const f of ['js/config.js', 'js/sample.js', 'js/voices.js', 'js/memory.js']) vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), ctx, { filename: f });
const V = ctx.window.Voices, M = ctx.window.Memory || ctx.window.M, world = ctx.window.SOLWYN_SAMPLE.world;
const cast = V.castFor(world);
const strand = cast.people.find(p => p.name === 'Helena Strand');
const strandVoice = strand.g === 'f' ? 'female' : 'male';

const cases = [
  // Tagged dialogue
  ['tagged back-and-forth', '[[V: orlova]]"You are late."\n\n[[V: brandt]]"I am exactly on time."\n\n[[V: orlova]]"For you, perhaps."', ['orlova', 'brandt', 'orlova']],
  ['tagged, no "said", two Hands', 'The car rocked on its cable.\n\n[[V: weiss]]"It always does that."\n\n[[V: hale]]"It never used to."', ['weiss', 'hale']],
  ['tagged Sovereign (no personal name)', 'The Sovereign looked up from the letter.\n\n[[V: sovereign]]"Then we will go ourselves."', ['sovereign']],
  ['tag with a space before the quote', '[[V: voss]] "Keep the crowd moving."', ['voss']],
  ['tag just inside the quote mark', '"[[V: novak]]Nobody saw me."', ['novak']],
  ['tag written as a full name', '[[V: Nadia Orlova]]"Charming."', ['orlova']],
  ['tag written as a title', '[[V: the Second Hand]]"Charming."', ['orlova']],
  ['split line, both halves tagged', '[[V: voss]]"Wait," Voss said, [[V: voss]]"listen to the cables."', ['voss', 'voss']],
  ['NPC tags', '[[V: female]]"Fresh bread!"\n\n[[V: male]]"Two, please."', ['female', 'male']],
  ['sign tagged as narrator', 'The note said [[V: narrator]]"Meet me at the Spire."', ['narrator']],
  ['curly quotes', '[[V: brandt]]“We leave at dawn.”', ['brandt']],
  // Tag checks: wrong or broken tags never pick a voice on their own
  ['tag contradicts "Brandt said"', '[[V: orlova]]"Enough," Brandt said.', ['narrator']],
  ['tag contradicts "he said"', '[[V: orlova]]"Enough," he said.', ['narrator']],
  ['unknown tag id', '[[V: bob]]"Hello there."', ['narrator']],
  ['loose tag confirmed by the actor', '[[V: dahl]]Dahl sighed. "Fine."', ['dahl']],
  ['loose tag on the wrong person', '[[V: dahl]]Orlova smiled. "Fine."', ['narrator']],
  ['narrator tag on a line with "she said"', '[[V: narrator]]"Go," she said.', ['narrator']],
  // Untagged lines: attribution
  ['name said', '"We need more time," Orlova said.', ['orlova']],
  ['said name', '"Not today," said Brandt.', ['brandt']],
  ['asked name', '"Is it true?" asked Orlova.', ['orlova']],
  ['title instead of name', '"The cables will hold," the Seventh Hand said.', ['weiss']],
  ['Sovereign by title', '"Let them come," the Sovereign said.', ['sovereign']],
  ['Her Majesty', '"Sit," Her Majesty said.', ['sovereign']],
  ['Throne by title', '"Trade is trade," the Throne of the Coastlands said.', ['vega']],
  ['Throne by first name', '"Good," Greta said.', ['hoffmann']],
  ['nickname / first name', '"Theo, wait," Mara said.', ['ellis']],
  ['adverb before verb', '"Fine," Dahl finally said.', ['dahl']],
  ['said to someone', '"Sit down," Voss said to Hale.', ['voss']],
  ['began after a broken-off line', '"The cable—" Weiss began.', ['weiss']],
  ['split line untagged', '"Wait," Voss said, "listen to the cables."', ['voss', 'voss']],
  ['addressing the Sovereign', '"Your Majesty," Novak said, "the envoy is here."', ['novak', 'novak']],
  ['two speakers in one paragraph', '"Now," Brandt said. "Not yet," Orlova answered.', ['brandt', 'orlova']],
  ['said before the quote', 'Orlova leaned in and said, "Not here."', ['orlova']],
  ['she said with one woman just named', 'Novak closed the file. "Someone has been here," she said.', ['novak']],
  ['named minor character', '"The Council agrees," Strand said.', [strandVoice]],
  ['old woman', '"Over here," the old woman said.', ['female']],
  ['young boy', '"Look!" the boy said.', ['male']],
  // Names mentioned but not speaking
  ['name only inside the quote', '"Brandt will hate this," Ellis said.', ['ellis']],
  ['possessive is not the speaker', 'Brandt\'s aide stepped forward. "Sir, the car is ready."', ['narrator']],
  ['he said, only a woman named', '"Orlova is lying," he said.', ['narrator']],
  ['she, but Brandt is the object', 'She glanced at Brandt. "He is late again."', ['narrator']],
  ['she asked, only Brandt named', 'Brandt waited. "Well?" she asked.', ['narrator']],
  // Action beats
  ['action beat names one person', 'Dahl folded his hands. "The numbers are wrong."', ['dahl']],
  ['actor looks at someone', 'Marsh looked at Weiss. "You signed it."', ['marsh']],
  ['Her Majesty as the actor', 'Her Majesty set down her pen. "Go on."', ['sovereign']],
  ['The Third Hand as the actor', 'The Third Hand cleared his throat. "The budget is closed."', ['dahl']],
  ['actor with two lines', 'Ellis checked her list. "Bells. Lanterns." She frowned. "Where are the ribbons?"', ['ellis', 'ellis']],
  ['actor plus an unnamed person', 'Hale and a mechanic bent over the engine. "Hand me the wrench," he said.', ['narrator']],
  // Quotes inside narration
  ['banner text', 'The banner over the station read "Welcome Home" in gold letters.', ['narrator']],
  ['nickname in narration', 'People still call it "the old road" up here.', ['narrator']],
  // Unclear speakers
  ['two women, she said', 'Orlova and Voss stood by the window. "It is cold," she said.', ['narrator']],
  ['unnamed voice', '"Who goes there?" a voice called from the dark.', ['narrator']],
  ['conductor, gender unknown', '"Tickets," the conductor said.', ['narrator']],
  ['back-and-forth with no "said" after two lines', '"Did you sign it?" Marsh asked.\n\n"I signed what I was given," Weiss said.\n\n"That is not an answer."\n\n"It is the only one you will get."', ['marsh', 'weiss', 'narrator', 'narrator']],
  ['line carried over two paragraphs', '"First," Ellis said, "the bells.\n\n"Then the lanterns."', ['ellis', 'ellis', 'ellis']],
];

// Cases that need the small AI check: [name, text, answers from the check, expected after it]
const checked = [
  ['AI check settles a two-woman scene', 'Orlova and Voss stood by the window. "It is cold," she said.', { Q1: 'voss' }, ['voss']],
  ['AI check settles a back-and-forth', '"Did you sign it?" Marsh asked.\n\n"I signed what I was given," Weiss said.\n\n"That is not an answer."\n\n"It is the only one you will get."', { Q3: 'marsh', Q4: 'weiss' }, ['marsh', 'weiss', 'marsh', 'weiss']],
  ['AI check settles a wrong tag', '[[V: orlova]]"Enough," Brandt said.', { Q1: 'brandt' }, ['brandt']],
  ['AI answer against "he said" is refused', '"Orlova is lying," he said.', { Q1: 'orlova' }, ['narrator']],
  ['AI answer with an unknown id is refused', '"Tickets," the conductor said.', { Q1: 'conductor' }, ['narrator']],
  ['AI says male for an unnamed man', '"Tickets," the conductor said.', { Q1: 'male' }, ['male']],
  ['AI says narrator', '"Who goes there?" a voice called from the dark.', { Q1: 'narrator' }, ['narrator']],
  ['AI answers only what was asked', '"Now," Brandt said. "Hm." She turned to Novak and Voss. "Yes?"', { Q1: 'orlova', Q2: 'novak', Q3: 'voss' }, null],
];

const heard = res => res.quotes.map(q => q.sure ? V.voiceRole(q.s, cast) : 'narrator');
let pass = 0, fail = 0;
const report = (ok, name, got, want) => { if (ok) pass++; else { fail++; console.log('FAIL ', name, '\n   got ', JSON.stringify(got), '\n   want', JSON.stringify(want)); } };

for (const [name, text, want] of cases) {
  const got = heard(V.resolve(text, world, cast));
  report(JSON.stringify(got) === JSON.stringify(want), name, got, want);
}
for (const [name, text, answers, want] of checked) {
  const res = V.resolve(text, world, cast);
  const before = res.quotes.filter(q => q.sure).map(q => [q.n, q.s]);
  V.applyCheck(res, answers, world, cast);
  if (want) report(JSON.stringify(heard(res)) === JSON.stringify(want), name, heard(res), want);
  else report(before.every(([n, s]) => res.quotes[n - 1].s === s), name, res.quotes.map(q => q.s), 'confirmed lines unchanged');
}

// The check is only asked about unclear lines, and lists every speaker id.
{
  const res = V.resolve('"Now," Brandt said.\n\n"Who is there?" a voice called.', world, cast);
  const msgs = V.checkMessages(res, world, cast);
  const ok = res.unsure.join() === '2' && /Who speaks Q2\?/.test(msgs[1].content) && /\[Q1=brandt\]/.test(msgs[1].content) && V.ROLES.filter(r => r !== 'narrator').every(r => msgs[1].content.includes(r + ':') || r === 'male' || r === 'female');
  report(ok, 'AI check asks only about unclear lines', res.unsure, [2]);
  report(V.resolve('"Now," Brandt said.', world, cast).unsure.length === 0, 'no AI check when every line is confirmed', '', '');
}

// Reading plan: narration in the narrator voice, each speaker in their own.
{
  const plan = V.readingPlan(V.resolve('Snow drifts past the Summit Chamber.\n\n[[V: orlova]]"You are late," Orlova said.\n\n[[V: brandt]]"I am never late."\n\nThe Sovereign says nothing.', world, cast), world, cast);
  const want = [['narrator', 'Snow drifts past the Summit Chamber.'], ['orlova', 'You are late,'], ['narrator', 'Orlova said.'], ['brandt', 'I am never late.'], ['narrator', 'The Sovereign says nothing.']];
  report(JSON.stringify(plan.map(p => [p.role, p.text])) === JSON.stringify(want), 'reading plan: narration plus two speakers', plan, want);
}

// Exact handoffs: characters read only inside their quote marks; the narrator reads the rest.
const splits = [
  ['split line', '[[V: orlova]]"I don\'t know," Orlova says, [[V: orlova]]"if that\'s wise."',
    [['orlova', "I don't know,"], ['narrator', 'Orlova says,'], ['orlova', "if that's wise."]]],
  ['split line, untagged', '"I don\'t know," Orlova says, "if that\'s wise."',
    [['orlova', "I don't know,"], ['narrator', 'Orlova says,'], ['orlova', "if that's wise."]]],
  ['interrupted dialogue', '[[V: weiss]]"The cable—"\n\n[[V: orlova]]"Is fine," Orlova cuts in. She sets down her cup. [[V: orlova]]"Say it is fine, Anton."',
    [['weiss', 'The cable...'], ['orlova', 'Is fine,'], ['narrator', 'Orlova cuts in. She sets down her cup.'], ['orlova', 'Say it is fine, Anton.']]],
  ['interrupted mid-line in one paragraph', '[[V: weiss]]"The reports say—" [[V: novak]]"The reports lie," Novak said.',
    [['weiss', 'The reports say...'], ['novak', 'The reports lie,'], ['narrator', 'Novak said.']]],
  ['back-and-forth with actions', '[[V: brandt]]"Wise?" Brandt laughs. [[V: brandt]]"Nothing about this is wise."\n\n[[V: orlova]]"Then why are you smiling?" she asks.\n\n[[V: brandt]]"Habit."',
    [['brandt', 'Wise?'], ['narrator', 'Brandt laughs.'], ['brandt', 'Nothing about this is wise.'], ['orlova', 'Then why are you smiling?'], ['narrator', 'she asks.'], ['brandt', 'Habit.']]],
  ['action mid-line', '"Fine." Dahl straightens his papers. "Then we wait."',
    [['dahl', 'Fine.'], ['narrator', 'Dahl straightens his papers.'], ['dahl', 'Then we wait.']]],
  ['curly quotes and a pause', 'The Sovereign waits. [[V: sovereign]]“Go on.” Snow ticks against the glass.',
    [['narrator', 'The Sovereign waits.'], ['sovereign', 'Go on.'], ['narrator', 'Snow ticks against the glass.']]],
  ['unconfirmed line stays with the narrator', 'Orlova and Voss stood by the window. "It is cold," she said.',
    [['narrator', 'Orlova and Voss stood by the window.'], ['narrator', 'It is cold,'], ['narrator', 'she said.']]],
];
for (const [name, text, want] of splits) {
  const got = V.readingPlan(V.resolve(text, world, cast), world, cast).map(p => [p.role, p.text]);
  report(JSON.stringify(got) === JSON.stringify(want), 'handoff: ' + name, got, want);
}

// Tags never reach the screen or Copy.
if (M && M.visibleText) {
  const shown = M.visibleText('[[V: orlova]]"You are late."\n\n"[[V: novak]]Quiet."\n\n[[V: brandt]]"I am');
  report(!/\[\[|V:/.test(shown) && shown.includes('"You are late."') && shown.includes('"Quiet."'), 'speaker tags hidden from the story text', shown, 'no tags');
}

// No em dashes on screen or in read-aloud text (backup for the narrator rule).
const dashes = [
  ['"That is — no, don\'t swing it," Ellis says.', '"That is... no, don\'t swing it," Ellis says.'],
  ['"That is—no, don\'t swing it."', '"That is... no, don\'t swing it."'],
  ['Brandt — always first — takes his seat.', 'Brandt, always first, takes his seat.'],
  ['"The cable—"', '"The cable..."'],
  ['“—and then it broke.”', '“and then it broke.”'],
  ['She stops — "Wait."', 'She stops, "Wait."'],
  ['"Go." — He leaves.', '"Go." He leaves.'],
  ['He paused -- then went on.', 'He paused, then went on.'],
  ['Pages 12–14 and a well-known face.', 'Pages 12–14 and a well-known face.'],
];
for (const [a, b] of dashes) report(V.undash(a) === b, 'no dash: ' + a, V.undash(a), b);
{
  const raw = '[[V: ellis]]"That is — no, don\'t swing it," Ellis says — and the rope goes slack.\n\n[[FAITH: +1 | calm]]';
  const shown = M.visibleText(raw), plan = V.readingPlan(V.resolve(raw, world, cast), world, cast);
  report(!/[—]/.test(shown) && plan.every(p => !/—/.test(p.text)) && plan[0].role === 'ellis' && plan[0].text === "That is... no, don't swing it,", 'no em dash shown or read, voices intact', [shown, plan], '');
}

// Act glows only when a character directly addresses the One Above and waits for an answer.
const glow = text => { const st = { world, campaign: { awaiting: true, tracker: { met: [], promises: [], deaths: [], changes: [] }, revealed: [], turn: 3 } }; M.applyTags(st, text, null); return st.campaign.awaiting; };
const rehearsal = 'Mara Ellis claps twice and the rehearsal stops.\n\n[[V: ellis]]"From the top. The choir sings the blessing of the One Above, then the lanterns go up."\n\nA stagehand mutters a prayer as the rigging creaks. [[V: male]]"May the One Above keep this rope in one piece."\n\n[[V: ellis]]"The festival opens in two days. Again, please."';
const glowCases = [
  ['festival rehearsal, One Above only mentioned, no tag', rehearsal, false],
  ['old bare [[AWAIT]] tag no longer counts', rehearsal + '\n\n[[AWAIT]]', false],
  ['tag with nobody speaking', 'The Spire is quiet. Snow settles on the Crown Hall roof, and the city prays.\n\n[[AWAIT: ellis]]', false],
  ['tag naming someone who never speaks', '[[V: brandt]]"The patrols are set for the festival."\n\n[[AWAIT: orlova]]', false],
  ['characters discuss the One Above among themselves', '[[V: orlova]]"Do you think the One Above is watching?"\n\n[[V: brandt]]"I think the One Above has better things to do than watch you read letters."', false],
  ['a prayer addressed to the One Above, waiting', 'Ellis kneels alone in the empty hall.\n\n[[V: ellis]]"One Above, if you can hear me, tell me what to do."\n\n[[AWAIT: ellis | prayer]]', true],
  ['a report to the One Above', '[[V: brandt]]"One Above. The eastern cable has failed. What are your orders?"\n\n[[AWAIT: brandt | speak]]', true],
  ['a plea from an unnamed woman', 'A woman steps out of the crowd. [[V: female]]"Please, One Above. My son is still on the bridge."\n\n[[AWAIT: female | bless]]', true],
  ['Mara rehearsal, old-style [[AWAIT: ellis]] with no actions', rehearsal + '\n\n[[AWAIT: ellis]]', false],
  ['old-style tag on a real prayer still needs actions', 'Ellis kneels.\n\n[[V: ellis]]"One Above, tell me what to do."\n\n[[AWAIT: ellis]]', false],
  ['tag with unknown actions only', '[[V: brandt]]"One Above, what now?"\n\n[[AWAIT: brandt | dance]]', false],
];
for (const [name, text, want] of glowCases) report(glow(text) === want, 'Act glow: ' + name, glow(text), want);
// The chips that fit the moment ride on the same tag.
const fitsOf = text => { const st = { world, campaign: { awaiting: false, awaitFit: ['speak'], tracker: { met: [], promises: [], deaths: [], changes: [] }, revealed: [], turn: 3 } }; M.applyTags(st, text, null); return st.campaign.awaitFit.join(); };
const fitCases = [
  ['prayer scene -> Answer a prayer', 'Ellis kneels alone in the empty hall.\n\n[[V: ellis]]"One Above, if you can hear me, tell me what to do."\n\n[[AWAIT: ellis | prayer]]', 'prayer'],
  ['report scene -> Speak', 'The Sovereign sets down the ledger.\n\n[[V: sovereign]]"One Above. The eastern cable has failed and the station is full. I await your word."\n\n[[AWAIT: sovereign | speak]]', 'speak'],
  ['plea for protection -> Bless, Answer a prayer', 'A woman steps out of the crowd. [[V: female]]"Please, One Above, keep my son safe on the bridge."\n\n[[AWAIT: female | Bless, Answer a prayer]]', 'bless,prayer'],
  ['long names are understood', '[[V: brandt]]"One Above, the storm is coming. What are your orders?"\n\n[[AWAIT: brandt | Change the weather and free text]]', 'weather,free'],
  ['never more than two chips', '[[V: brandt]]"One Above, what do you want done?"\n\n[[AWAIT: brandt | punish, speak, bless]]', 'punish,speak'],
  ['no one addressing the One Above -> no chips', rehearsal, ''],
  ['fits named for someone who never speaks -> no chips', '[[V: brandt]]"The patrols are set for the festival."\n\n[[AWAIT: orlova | speak]]', ''],
  ['passing mention with a stray fits tag -> no chips', 'The city prays to the One Above before the festival.\n\n[[AWAIT: ellis | prayer]]', ''],
];
for (const [name, text, want] of fitCases) report(fitsOf(text) === want, 'Act chips: ' + name, fitsOf(text), want);
report(M.awaitOf(rehearsal, world).awaiting === false && M.awaitOf(rehearsal + '\n\n[[AWAIT]]', world).awaiting === false, 'glow is read from the reply text alone', '', '');
report(glow('[[V: sovereign]]"One Above. I await your word."\n\n[[AWAIT: sovereign | speak]]') === true, 'Act glow still works with fits in the tag', '', '');

report(/\[\[AWAIT: id \| fits\]\]\s+ONLY when/.test(M.narratorRules ? M.narratorRules({ world, settings: {} }) : fs.readFileSync(path.join(ROOT, 'js/memory.js'), 'utf8')), 'narrator rule asks for [[AWAIT: id]] only on direct address', '', '');
report(/Never use em dashes/.test(fs.readFileSync(path.join(ROOT, 'js/memory.js'), 'utf8')), 'narrator rule forbids em dashes, including dialogue', '', '');

// A doubled quote mark (“[[V: id]]"...) is cleaned before showing and reading, and never flips the voices.
{
  const raw = 'Ilse leans back. “[[V: novak]]"You want the truth?” she asks. “Then sit down.”\n\nA stray “quote, and [[V: brandt]]"Fine," Brandt says.';
  const shown = M.visibleText(raw), plan = V.readingPlan(V.resolve(raw, world, cast), world, cast).map(p => p.role + ': ' + p.text);
  const want = ['narrator: Ilse leans back.', 'novak: You want the truth?', 'narrator: she asks.', 'novak: Then sit down.', 'narrator: A stray “quote, and "Fine," Brandt says.'];
  report(!/[“”"]{2}/.test(shown) && JSON.stringify(plan) === JSON.stringify(want), 'doubled quote cleaned; a stray quote leaves the paragraph to the narrator', plan, want);
}

// The narrator's private cast record decides the voices of minor and unnamed speakers, and stays hidden.
{
  const raw = '[[CAST: calder = Ruth Calder, woman | clerk = the young clerk, man | ellis = Mara Ellis, woman]]\nThe clerk looks up from the ledger. [[V: clerk]]"The forms are late again."\n\n[[V: calder]]"Then we wait," she says, and Mara Ellis laughs.\n\n[[V: ellis]]"We always wait."\n\n[[V: stranger]]"Who is that?"';
  const plan = V.readingPlan(V.resolve(raw, world, cast), world, cast).map(p => p.role + ': ' + p.text);
  const want = ['narrator: The clerk looks up from the ledger.', 'male: The forms are late again.', 'female: Then we wait,', 'narrator: she says, and Mara Ellis laughs.', 'ellis: We always wait.', 'narrator: Who is that?'];
  report(JSON.stringify(plan) === JSON.stringify(want), 'cast record: Ruth Calder and the clerk get default voices by gender, majors their own, unmatched the narrator', plan, want);
  report(!/CAST|calder =|clerk =/.test(M.visibleText(raw)) && !plan.join(' ').includes('CAST'), 'cast record never shown or read aloud', M.visibleText(raw).slice(0, 80), '');
  report(V.narratorRule().includes('[[CAST:') && /Always write in present tense/.test(fs.readFileSync(path.join(ROOT, 'js/memory.js'), 'utf8')), 'narrator asked for a cast record and present tense', '', '');
}

// Words spelled the same but said two ways: fixed from context for the audio only.
{
  const P = V.pronounce;
  const cases = [['Live at six, June Park opens the show.', 'Lyve at six'], ['I live here now.', 'I live here now.'], ['She had read the report.', 'She had red the report.'],
    ['Her legs feel like lead.', 'Her legs feel like led.'], ['Mara will lead the choir.', 'Mara will lead the choir.'], ['The road winds down the mountain.', 'The road wynds down the mountain.'],
    ['The wind howls.', 'The wind howls.'], ['She tears open the envelope.', 'She tairs open the envelope.'], ['A tear slides down her cheek.', 'A tear slides down her cheek.'],
    ['He straightens his bow tie.', 'He straightens his boe tie.'], ['Stay close to me.', 'Stay clohss to me.'], ['Close the door.', 'Close the door.'],
    ['The road wound through the pines.', 'The road wownd through the pines.'], ['A minute crack runs along the beam.', 'A my-noot crack runs along the beam.'], ['Wait a minute.', 'Wait a minute.'],
    ['We record every reading.', 'We ri-cord every reading.'], ['They set a new record.', 'They set a new record.']];
  const bad = cases.filter(([t, w]) => !P(t, false).startsWith(w));
  report(!bad.length && P('Live at six.', true) === '/laɪv/ at six.', 'two-way words fixed from context (respelling on Flash, IPA on v4)', bad.map(([t]) => P(t, false)), '');
  report(/exclamation mark for excitement, anger, shouting or surprise/.test(fs.readFileSync(path.join(ROOT, 'js/memory.js'), 'utf8')), 'narrator told to punctuate dialogue like real speech', '', '');
}

// The narrator's planning never reaches the story; a scene written twice keeps only the final draft.
{
  const leak = '[[CAST: ellis = Mara Ellis, woman]]\nThe Crown Hall is quiet this morning, the folding chairs still stacked along the wall. [[V: ellis]]"Again," Mara says.\n\n[[FAITH: +1 | calm]]\n\nWait, no AWAIT. Faith: maybe small shift... Let me add [[AWAIT: ellis | speak]]. Good.\n\nThe Crown Hall hums with work by midmorning, stagehands dragging cables across the floor. [[V: ellis]]"From the top," Mara says.\n\n[[FAITH: +1 | calm]]';
  const story = 'Theo Hale climbs the last stair. *I should not be here,* he thinks.\n\n[[V: hale]]"Let me help with that," he says. "I\'ll carry the crate."\n\nBrandt laughs. [[V: brandt]]"Good. Wait for me at the gate."';
  const shown = M.visibleText(leak), plan = V.readingPlan(V.resolve(leak, world, cast), world, cast).map(p => p.text).join(' ');
  report(!/Let me|AWAIT|Faith:|Again/.test(shown) && shown.startsWith('The Crown Hall hums') && !/Let me|Again/.test(plan) && V.cleanReply(leak).startsWith('[[CAST:') && V.cleanReply(story) === story && V.cleanReply('<think>plan</think>\nSnow falls.') === 'Snow falls.',
    'self-talk and the first draft removed (shown, read, saved); real story and dialogue untouched', shown, '');
}

// Fresh descriptions: repeated phrases and openings from recent replies are collected.
{
  const a = 'The Crown Hall smells of coffee and wet wool. Mara Ellis paces between the folding chairs.\n\n[[V: ellis]]"Ten days," she says. "We have ten days."\n\nOutside, the city is breathing easily for the first time in a week.';
  const b = 'The rehearsal room smells of coffee and wet wool. Theo Hale leans in the doorway.\n\n[[V: theo]]"Ten days," he says.\n\nThe city is breathing easily tonight.';
  const r = M.stalePhrases([a, b]), all = r.phrases.join(' | ');
  report(['coffee and wet wool', 'ten days', 'city is breathing easily'].every(x => all.includes(x)), 'repeated phrases are caught', r.phrases, '');
  report(r.openings.some(o => o.startsWith('The rehearsal room smells of')), 'recent openings are caught', r.openings, '');
  report(!r.phrases.some(p => /\[\[|wool theo|ten days the/i.test(p)), 'no tags and no phrases across sentence breaks', r.phrases, '');
  const rules = M.narratorRules ? '' : fs.readFileSync(path.join(ROOT, 'js/memory.js'), 'utf8');
  report(/Never reuse descriptive phrases, images, comparisons or sentence openings/.test(rules) && /Avoid stock openings like "The room smells of/.test(rules), 'narrator rules ask for fresh descriptions and no stock openings', '', '');
}

// The narrator is told about the tags.
report(V.narratorRule().includes('[[V: id]]') && V.CAST.every(c => V.narratorRule().includes(c.id + ' = ')), 'narrator instructions list every id', '', '');

console.log(`\n${pass}/${pass + fail} speaker tests passed`);
process.exit(fail ? 1 : 0);
