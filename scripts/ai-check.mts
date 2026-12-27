// Makes ONE real call to the configured LLM provider and reports the outcome. Run: npm run ai:check
// This is the only thing that proves live AI integration; the rest of the project never claims it otherwise.
import { LLMService, configFromEnv } from '@cricflux/ai';

const svc = new LLMService(configFromEnv(process.env as Record<string, string | undefined>));
if (!svc.configured) {
  console.log(`NOT VERIFIED: no key for AI_PROVIDER="${process.env.AI_PROVIDER ?? ''}". Put the matching key (GEMINI_API_KEY, GROQ_API_KEY or OPENROUTER_API_KEY) in .env and run again.`);
  process.exit(2);
}
try {
  const r = await svc.generate({
    system: 'You write one-line cricket commentary using only the facts you are given. Never add facts.',
    user: 'Facts: over 3.2, batter A. Sharma hits a SIX off bowler B. Starc. Score 31/1. Write one short line.',
    maxTokens: 60,
    temperature: 0.2,
  });
  console.log(`VERIFIED: provider=${r.provider} model=${r.model} latency=${r.latencyMs}ms\nreply: ${r.text}`);
} catch (e) {
  console.log(`FAILED: ${(e as Error).message}`);
  process.exit(1);
}
