/* A small starter world and story. Replace it with your own lore in the
   World and Story screens (or Settings → reset to sample to get it back). */
window.SOLWYN_SAMPLE = {
  world: {
    region: 'Solwyn',
    planet: 'A large world with many lands. Solwyn is one high mountain region of it, where the peaks rise above a quiet sea of clouds.',
    regionDesc: 'A snowy highland of tall peaks, pine slopes and long winters. Most days the clouds lie below the plateau like a calm white ocean, and the nights are clear and full of stars.',
    city: 'Highcrest',
    cityDesc: 'A modern city on a high plateau above the clouds. Cable cars glide between the peaks, cafés and warm lit windows line the streets, and an old observatory watches the sky from the highest ridge.',
    playerGod: 'You are the Dawnlight, the god of morning, warmth and new beginnings. Long ago the whole region prayed to you; now only a few people still do. You have no body. You act through signs: light, wind, weather, dreams and small miracles.',
    tone: 'Calm, cozy and a little bittersweet, with moments of real danger. Everyday modern city life mixed with a slowly growing mystery.',
    rules: [
      'Gods cannot be seen. People only notice signs: light, wind, weather, dreams, coincidences.',
      'Divine power grows with faith. The more the people trust the Dawnlight, the stronger its blessings become.',
      'The dead do not come back. Not even a god can undo death.',
      'The sea of clouds always stays below the city. If it ever rises over the plateau, something is deeply wrong.',
      'Technology is modern: phones, cable cars, trains, cafés and city lights. There is no magic technology.',
    ],
    values: [
      'Neighbors look after each other through the long winters.',
      'Keeping your word matters more than winning.',
      'The whole city gathers for the Starlight Festival on the longest night of the year.',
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
      { id: 'e_dawnlight', type: 'god', name: 'The Dawnlight', aliases: 'Dawnlight, god of morning',
        summary: 'The player. God of morning, warmth and new beginnings.',
        details: 'Its signs are the first gold light over the clouds, a sudden warm breeze and mist that clears at just the right moment. Its old shrines are small and mostly forgotten.' },
      { id: 'e_longnight', type: 'god', name: 'The Long Night', aliases: 'Long Night',
        summary: 'An old god of rest and endings, known only from lullabies.',
        details: 'Old songs say it was sung to sleep long ago so the world could keep moving. Most people think it is just a bedtime story.' },
      { id: 'e_keepers', type: 'faction', name: 'The Shrine Keepers', aliases: 'Shrine Keepers, keepers',
        summary: 'The few people who still tend the old gods\u2019 shrines.',
        details: 'Mostly elderly volunteers. Mina Hart is their youngest member. They are short on money and hope.' },
      { id: 'e_council', type: 'faction', name: 'The City Council', aliases: 'Council',
        summary: 'Runs Highcrest. Practical, busy, a little tired.',
        details: 'Led by Mayor Daniel Reyes. Cares about the cable lines, visitors and keeping people calm.' },
      { id: 'e_institute', type: 'faction', name: 'The Sky Institute', aliases: 'Institute',
        summary: 'Astronomers and weather scientists who work at the observatory.',
        details: 'They believe in science first and are skeptical of the gods, but they are honest people.' },
      { id: 'e_observatory', type: 'place', name: 'Ridge Observatory', aliases: 'the observatory',
        summary: 'An old domed observatory on the highest ridge above the city.',
        details: 'Its telescope is a century old. The tunnels beneath it were sealed long before anyone can remember.' },
      { id: 'e_lantern', type: 'place', name: 'Lantern Street', aliases: 'the street',
        summary: 'A cozy street of cafés, bookshops and an evening market.',
        details: 'The best place in the city for gossip, hot drinks and cheap charms.' },
      { id: 'e_shrine', type: 'place', name: 'Cliffside Shrine', aliases: 'the shrine',
        summary: 'A small, half-forgotten shrine to the Dawnlight at the edge of the plateau.',
        details: 'It looks out over the sea of clouds. Worn steps, a cracked bell, a box for offerings that is usually empty.' },
      { id: 'e_cable', type: 'place', name: 'The Cable Line', aliases: 'cable cars, cable station',
        summary: 'Cable cars linking the city to the peaks and to the valley far below.',
        details: 'Busy by day. At night only a few cars run, and not all of them carry passengers.' },
      { id: 'e_mina', type: 'character', name: 'Mina Hart', aliases: 'Mina',
        summary: 'A 19-year-old café worker and the youngest shrine keeper. Kind, stubborn, secretly lonely.',
        details: 'Tends the Cliffside Shrine alone. Her late grandmother taught her the old prayers. She wants to believe the Dawnlight is still listening.' },
      { id: 'e_reyes', type: 'character', name: 'Mayor Daniel Reyes', aliases: 'Mayor Reyes, Reyes, the mayor',
        summary: 'The city\u2019s mayor. Calm in public, worried in private.',
        details: 'A former cable line engineer who became mayor. Respects tradition but trusts what he can see.' },
      { id: 'e_kai', type: 'character', name: 'Kai', aliases: '',
        summary: 'A cheerful young cable car mechanic and Mina\u2019s oldest friend. Doubts the gods.',
        details: 'Knows every station and service tunnel in the city. Owes money to the wrong people.' },
      { id: 'e_hana', type: 'character', name: 'Dr. Hana Lee', aliases: 'Hana, Dr. Lee',
        summary: 'An astronomer at the Sky Institute. Sharp and patient.',
        details: 'Has watched the sky over Highcrest for ten years. She will believe in a god when she sees proof.' },
    ],
  },

  story: {
    finale: {
      title: 'The Longest Night',
      notes: 'Author only, never sent to the AI. On the night of the Starlight Festival the Long Night wakes beneath the observatory, and the sea of clouds rises to pull the city into an endless, peaceful sleep. The people\u2019s faith decides how strong the Dawnlight is in the final moment.',
    },
    acts: [
      {
        id: 'a1', title: 'Rising Mist',
        summary: 'The sea of clouds is creeping higher, and someone has started praying again.',
        chapters: [
          {
            id: 'c1', title: 'First Prayer',
            goal: 'Introduce the city at evening and Mina, who prays to the Dawnlight for the first time in years.',
            beats: [
              'Evening in Highcrest: cable cars gliding home, warm windows, the first stars over the clouds.',
              'Mina tends the Cliffside Shrine alone and prays to the Dawnlight for a sign.',
              'The god has a chance to answer. The city notices something small and strange.',
              'A thin finger of mist climbs over the edge of the plateau. Only Mina sees it.',
            ],
            hints: [
              { id: 'h1', text: 'Mist climbs over the edge of the plateau, where it never reaches.', finale: 'First sign that the Long Night is stirring.' },
            ],
          },
          {
            id: 'c2', title: 'Talk of the Town',
            goal: 'The city starts talking. Different groups react to the rising mist and to the new signs from the god.',
            beats: [
              'The mist returns each night and Lantern Street buzzes with rumors.',
              'Dr. Hana Lee says it is just an unusual weather pattern.',
              'The City Council argues about cancelling the Starlight Festival.',
              'Kai admits he has been dreaming of a quiet, humming dark.',
            ],
            hints: [
              { id: 'h2', text: 'Several people dream of a calm, humming darkness.', finale: 'The Long Night reaches into sleeping minds first.' },
            ],
          },
        ],
      },
      {
        id: 'a2', title: 'The Longest Night',
        summary: 'The secret under the observatory comes to light as the festival draws near.',
        chapters: [
          {
            id: 'c3', title: 'Under the Observatory',
            goal: 'A hidden, sealed shrine is found beneath Ridge Observatory.',
            beats: [
              'A small rockslide opens one of the old tunnels under the observatory.',
              'Mina and Kai find an old sealed shrine with a worn carving.',
              'The carving shows two gods sharing one sky, and one of them is asleep.',
            ],
            hints: [
              { id: 'h3', text: 'The carving shows two gods; one of them is sleeping.', finale: 'The sleeping god is the Long Night, put to sleep by the Dawnlight long ago.' },
            ],
          },
          {
            id: 'c4', title: 'Starlight Festival',
            goal: 'The finale. The festival is held, the Long Night wakes, and the city must stand with its god or fall asleep.',
            beats: [
              'The Starlight Festival begins despite the fear.',
              'The clouds rise over the plateau and the whole city grows drowsy.',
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
        id: 's1', title: 'Kai\u2019s Debt', unlockAfter: 'c1',
        summary: 'Kai owes money to a smuggler who uses the night cable cars, and might do something reckless to pay it back.',
        beats: [
          'Kai is threatened at the cable station over his debt.',
          'Kai is tempted to take the offerings from the Cliffside Shrine.',
          'Kai makes his choice, and the god may step in.',
        ],
        hints: [
          { id: 'h4', text: 'The smuggler\u2019s crates come up from the valley covered in a cold mist that never dries.', finale: 'The Long Night is spreading up from below the clouds.' },
        ],
      },
      {
        id: 's2', title: 'The Mayor\u2019s Old Letter', unlockAfter: 'c2',
        summary: 'Mayor Reyes finds a letter from his late grandmother about "the night the clouds rose".',
        beats: [
          'Reyes finds the letter while clearing his office.',
          'He quietly asks Mina what the letter means.',
          'Together they learn that lanterns and shared prayer drove the clouds back fifty years ago.',
        ],
        hints: [
          { id: 'h5', text: 'Fifty years ago the clouds rose for one night, and a festival of lights drove them back.', finale: 'Light and gathered faith weaken the Long Night: the key to the finale.' },
        ],
      },
    ],
  },
};
