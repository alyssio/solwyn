/* ============================================================
   Solwyn — app configuration
   Change the site's name here. It is the ONLY place it is set:
   the page title, header and home screen all read from it.
   ============================================================ */
window.SOLWYN_CONFIG = {
  title: 'Solwyn: The Afterglow of the Sakura',
  shortTitle: 'Solwyn',
  tagline: 'Watch over a city of blossoms. Answer its prayers. Shape its fate.',

  // Browser storage name. Changing it starts with empty data.
  dbName: 'solwyn',

  // AI providers (OpenAI-compatible chat endpoints, same as roleplay-app).
  providers: {
    deepseek:   { name: 'DeepSeek',   keyHint: 'sk-…',     endpoint: 'https://api.deepseek.com/v1/chat/completions',
                  models: ['deepseek-chat', 'deepseek-reasoner', 'deepseek-flash'] },
    openrouter: { name: 'OpenRouter', keyHint: 'sk-or-…',  endpoint: 'https://openrouter.ai/api/v1/chat/completions',
                  models: ['deepseek/deepseek-chat-v3-0324', 'google/gemini-2.0-flash-001', 'anthropic/claude-3.5-haiku', 'openai/gpt-4o-mini'] },
    groq:       { name: 'Groq',       keyHint: 'gsk_…',    endpoint: 'https://api.groq.com/openai/v1/chat/completions',
                  models: ['llama-3.3-70b-versatile', 'llama-3.1-8b-instant'] },
    google:     { name: 'Google AI Studio', keyHint: 'AIza…', endpoint: 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions',
                  models: ['gemini-2.0-flash', 'gemini-2.5-flash', 'gemini-2.0-flash-lite'] },
    demo:       { name: 'Demo (offline, no key)', keyHint: '', endpoint: '', models: ['demo'] },
  },

  defaults: {
    provider: 'deepseek',
    temperature: 0.8,
    replyLength: 'medium',      // short | medium | long
    contextChars: 24000,        // prompt size limit in characters (~4 chars per token)
    motion: 'full',             // full | light
  },

  // Timeouts for AI replies (ms)
  firstTokenTimeout: 60000,
  idleTimeout: 45000,
};
