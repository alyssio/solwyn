/* A small starter world and story. Replace it with your own lore in the
   World and Story screens (or Settings → reset to sample to get it back). */
window.SOLWYN_SAMPLE = {
  world: {
    region: 'Solwyn',
    planet: 'A large world with many lands. Solwyn is one quiet region of it, held between green mountains and a calm sea.',
    regionDesc: 'A coastal valley where sakura trees bloom almost all year. Petals drift through the streets, float on the river and gather in small roadside shrines.',
    city: 'Blossom Harbor',
    cityDesc: 'A friendly harbor city of tiled roofs, trams, cafés and lantern-lit streets, built around a giant, ancient sakura called the Old Tree.',
    playerGod: 'You are the Afterglow, the god of dusk, warmth and second chances. Long ago the whole region prayed to you; now only a few people still do. You have no body. You act through signs: light, wind, weather, dreams and small miracles.',
    tone: 'Gentle, warm and a little bittersweet, with moments of real danger. Everyday city life mixed with a slowly growing mystery.',
    rules: [
      'Gods cannot be seen. People only notice signs: light, wind, weather, dreams, coincidences.',
      'Divine power grows with faith. The more the people trust the Afterglow, the stronger its blessings become.',
      'The dead do not come back. Not even a god can undo death.',
      'The Old Tree blooms all year. If it stops blooming, something is deeply wrong.',
      'Technology is simple: trams, radios, bicycles, oil lamps and electric lights. No computers or phones.',
    ],
    values: [
      'Kindness to strangers and travelers.',
      'Keeping your word matters more than winning.',
      'The whole city gathers for the Lantern Festival every spring.',
      'People respect the gods, but they are free to doubt them.',
    ],
    never: [
      "Never speak, think or decide for the god (the player). Only describe how the world responds.",
      'Never bring the dead back to life.',
      'Never reveal or resolve the finale before its chapter.',
      'No graphic gore or cruelty for its own sake.',
      'Never add new gods, countries or magic systems that are not in this world bible.',
    ],
    entries: [
      { id: 'e_afterglow', type: 'god', name: 'The Afterglow', aliases: 'Afterglow, god of dusk',
        summary: 'The player. God of dusk, warmth and second chances.',
        details: 'Its signs are golden-pink light at sunset, warm wind and petals that move against the breeze. Its old shrines are small and mostly forgotten.' },
      { id: 'e_longnight', type: 'god', name: 'The Long Night', aliases: 'Long Night',
        summary: 'An old god of rest and endings, known only from lullabies.',
        details: 'Old songs say it was sung to sleep long ago so the world could keep moving. Most people think it is just a bedtime story.' },
      { id: 'e_circle', type: 'faction', name: 'The Shrine Circle', aliases: 'Shrine Circle, shrine keepers',
        summary: 'The few shrine keepers who still tend the old gods\u2019 shrines.',
        details: 'Mostly elderly volunteers. Mina Hart is their youngest member. They are short on money and hope.' },
      { id: 'e_council', type: 'faction', name: 'The City Council', aliases: 'Council',
        summary: 'Runs Blossom Harbor. Practical, busy, a little tired.',
        details: 'Led by Mayor Daniel Reyes. Cares about trade, the harbor and keeping people calm.' },
      { id: 'e_society', type: 'faction', name: 'The Bloom Society', aliases: 'Bloom Society',
        summary: 'A club of botanists and curious citizens who study the city\u2019s sakura.',
        details: 'They believe in science first and are skeptical of the gods, but they are honest people.' },
      { id: 'e_tree', type: 'place', name: 'The Old Tree', aliases: 'Old Tree',
        summary: 'A giant ancient sakura at the center of the city. It blooms all year.',
        details: 'Its roots break through the cobblestones of the central square. Couples, kids and tram drivers all touch its bark for luck.' },
      { id: 'e_market', type: 'place', name: 'Lantern Market', aliases: 'the market',
        summary: 'A busy evening market of food stalls and paper lanterns.',
        details: 'The best place in the city for gossip, noodles and cheap charms.' },
      { id: 'e_shrine', type: 'place', name: 'Riverside Shrine', aliases: 'the shrine',
        summary: 'A small, half-forgotten shrine to the Afterglow beside the river.',
        details: 'Moss on the steps, a cracked bell, a box for offerings that is usually empty.' },
      { id: 'e_harbor', type: 'place', name: 'The Harbor', aliases: 'docks, harbor',
        summary: 'Fishing boats, cargo ships and warehouses on the city\u2019s edge.',
        details: 'Busy by day, quiet and a bit rough at night.' },
      { id: 'e_mina', type: 'character', name: 'Mina Hart', aliases: 'Mina',
        summary: 'A 19-year-old shrine keeper. Kind, stubborn, secretly lonely.',
        details: 'Tends the Riverside Shrine alone. Her late grandmother taught her the old prayers. She wants to believe the Afterglow is still listening.' },
      { id: 'e_reyes', type: 'character', name: 'Mayor Daniel Reyes', aliases: 'Mayor Reyes, Reyes, the mayor',
        summary: 'The city\u2019s mayor. Calm in public, worried in private.',
        details: 'A former harbor worker who became mayor. Respects tradition but trusts what he can see.' },
      { id: 'e_kai', type: 'character', name: 'Kai', aliases: '',
        summary: 'A 15-year-old bicycle courier. Quick, cheeky, doubts the gods.',
        details: 'Knows every alley in the city. Owes money to the wrong people at the harbor.' },
      { id: 'e_hana', type: 'character', name: 'Dr. Hana Lee', aliases: 'Hana, Dr. Lee',
        summary: 'A botanist from the Bloom Society. Sharp and patient.',
        details: 'Has studied the Old Tree for ten years. She will believe in a god when she sees proof.' },
    ],
  },

  story: {
    finale: {
      title: 'The Long Dusk',
      notes: 'Author only, never sent to the AI. The Long Night wakes beneath the Old Tree during the Lantern Festival and tries to pull the city into an endless, peaceful sleep. The people\u2019s faith decides how strong the Afterglow is in the final moment.',
    },
    acts: [
      {
        id: 'a1', title: 'Grey Petals',
        summary: 'Something is wrong with the Old Tree, and someone has started praying again.',
        chapters: [
          {
            id: 'c1', title: 'First Prayer',
            goal: 'Introduce the city at dusk and Mina, who prays to the Afterglow for the first time in years.',
            beats: [
              'Evening in Blossom Harbor: trams, the market opening, petals in the air.',
              'Mina tends the Riverside Shrine alone and prays to the Afterglow for a sign.',
              'The god has a chance to answer. The city notices something small and strange.',
              'A single grey petal falls from the Old Tree. Only Mina sees it.',
            ],
            hints: [
              { id: 'h1', text: 'A grey, lifeless petal falls from the Old Tree.', finale: 'First sign that the Long Night is stirring under the roots.' },
            ],
          },
          {
            id: 'c2', title: 'Market Rumors',
            goal: 'The city starts talking. Different groups react to the grey petals and to the new signs from the god.',
            beats: [
              'More grey petals appear and the Lantern Market buzzes with rumors.',
              'Dr. Hana Lee collects petals and says it is a tree disease.',
              'The City Council argues about cancelling the Lantern Festival.',
              'Kai admits he has been dreaming of a quiet, humming dark.',
            ],
            hints: [
              { id: 'h2', text: 'Several people dream of a calm, humming darkness.', finale: 'The Long Night reaches into sleeping minds first.' },
            ],
          },
        ],
      },
      {
        id: 'a2', title: 'The Long Dusk',
        summary: 'The secret under the Old Tree comes to light as the festival draws near.',
        chapters: [
          {
            id: 'c3', title: 'Beneath the Roots',
            goal: 'A hidden, sealed shrine is found beneath the Old Tree.',
            beats: [
              'A storm or an accident opens a gap between the roots, revealing stone steps.',
              'Mina and Kai find an old sealed shrine with a worn carving.',
              'The carving shows two gods sharing one sky, and one of them is asleep.',
            ],
            hints: [
              { id: 'h3', text: 'The carving shows two gods; one of them is sleeping.', finale: 'The sleeping god is the Long Night, put to sleep by the Afterglow long ago.' },
            ],
          },
          {
            id: 'c4', title: 'Festival of Lanterns',
            goal: 'The finale. The festival is held, the Long Night wakes, and the city must stand with its god or fall asleep.',
            beats: [
              'The Lantern Festival begins despite the fear.',
              'The Old Tree turns fully grey and the whole city grows drowsy.',
              'The Long Night speaks through the sleepers.',
              'The people\u2019s faith and the god\u2019s choices decide how the night ends.',
            ],
            hints: [],
          },
        ],
      },
    ],
    sideStories: [
      {
        id: 's1', title: 'The Courier\u2019s Debt', unlockAfter: 'c1',
        summary: 'Kai owes money to a harbor smuggler and might do something reckless to pay it back.',
        beats: [
          'Kai is threatened at the harbor over his debt.',
          'Kai is tempted to take the offerings from the Riverside Shrine.',
          'Kai makes his choice, and the god may step in.',
        ],
        hints: [
          { id: 'h4', text: 'The smuggler\u2019s crates hold grey petals from the hills.', finale: 'The greying began outside the city: the Long Night is spreading.' },
        ],
      },
      {
        id: 's2', title: 'The Mayor\u2019s Old Letter', unlockAfter: 'c2',
        summary: 'Mayor Reyes finds a letter from his late grandmother about "the night the tree went grey".',
        beats: [
          'Reyes finds the letter while clearing his office.',
          'He quietly asks Mina what the letter means.',
          'Together they learn that lanterns and shared prayer ended that grey night fifty years ago.',
        ],
        hints: [
          { id: 'h5', text: 'Fifty years ago the tree went grey for one night, and a festival of lanterns ended it.', finale: 'Light and gathered faith weaken the Long Night: the key to the finale.' },
        ],
      },
    ],
  },
};
