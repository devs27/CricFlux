import { LLMService, configFromEnv } from '@cricflux/ai';
import { config } from '../../core/config';

let svc: LLMService | null = null;
let override: LLMService | null = null;

export function llm(): LLMService {
  if (override) return override;
  return (svc ??= new LLMService(configFromEnv(config() as unknown as Record<string, string | undefined>)));
}
/** Tests inject deterministic mocks through this hook. */
export function setLLMForTests(s: LLMService | null) {
  override = s;
}

export function aiStatus() {
  const s = llm();
  return { ...s.getStats(), configured: s.configured, note: s.configured ? 'LLM provider configured' : 'No API key configured: deterministic fallbacks are active' };
}

/** All integers/decimals that appear in a string (used for numeric-claim validation). */
export function numbersIn(text: string): number[] {
  return (text.match(/\d+(?:\.\d+)?/g) ?? []).map(Number);
}

export function numbersAllowed(text: string, allowed: Set<number>): boolean {
  const near = (n: number) => [...allowed].some((a) => Math.abs(a - n) < 0.051);
  return numbersIn(text).every((n) => allowed.has(n) || near(n));
}
