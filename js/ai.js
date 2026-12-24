// Calls Claude straight from the browser with the visitor's own API key.
// The SDK (js/vendor/anthropic-sdk.js) is loaded only when someone runs an analysis.
import { systemPrompt } from './prompts.js';

export const MODELS = [
  { id: 'claude-opus-5-5', name: 'Claude Opus 5.5', note: 'Best analysis (default)' },
  { id: 'claude-sonnet-5-5', name: 'Claude Sonnet 5.5', note: 'Faster, about half the cost' },
  { id: 'claude-haiku-5-5', name: 'Claude Haiku 5.5', note: 'Fastest and cheapest' },
];
export const EFFORTS = ['low', 'medium', 'high'];

// Server-side refusal fallbacks exist for these models; Haiku 5.5 has none.
const FALLBACK_MODELS = new Set(['claude-opus-5-5', 'claude-sonnet-5-5']);

let sdkPromise = null;
const loadSdk = () => (sdkPromise ??= import('./vendor/anthropic-sdk.js'));

/**
 * Streams Claude's answer for `prompt` (text, or content blocks such as PDFs and images).
 * `system` replaces the app's own system prompt. Calls onText(fullTextSoFar) as text arrives.
 * Resolves to { text, model, stopReason, usage }; throws an Error with a user-facing message.
 */
export async function ask({ apiKey, model = 'claude-opus-5-5', effort = 'medium', prompt, system, onText, signal }) {
  if (!apiKey) throw new Error('Add your Anthropic API key in Settings to run this here.');
  const sdk = await loadSdk();
  const client = new sdk.default({ apiKey, dangerouslyAllowBrowser: true, maxRetries: 2 });

  const params = {
    model,
    max_tokens: 32000,
    system: system || systemPrompt(),
    messages: [{ role: 'user', content: prompt }],
    thinking: { type: 'adaptive' },
    output_config: { effort },
  };
  if (FALLBACK_MODELS.has(model)) {
    params.betas = ['server-side-fallback-2026-07-01'];
    params.fallbacks = 'default';
  }

  let text = '';
  try {
    const stream = client.beta.messages.stream(params, { signal });
    stream.on('text', (_delta, snapshot) => {
      text = snapshot;
      onText?.(text);
    });
    const message = await stream.finalMessage();
    // A fallback model may have continued after a refusal: rebuild the text from the final content.
    const finalText = message.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
    if (finalText) text = finalText;
    if (message.stop_reason === 'refusal') {
      throw new Error('Claude declined this request. Try rephrasing the details you entered.');
    }
    return { text, model: message.model, stopReason: message.stop_reason, usage: message.usage };
  } catch (err) {
    throw friendly(err, sdk);
  }
}

function friendly(err, sdk) {
  if (err instanceof sdk.APIUserAbortError || err?.name === 'AbortError') return Object.assign(new Error('Stopped.'), { aborted: true });
  if (err instanceof sdk.AuthenticationError) return new Error('Your API key was rejected. Check it in Settings.');
  if (err instanceof sdk.PermissionDeniedError) return new Error('This key cannot use that model. Pick another model in Settings or check your Console workspace.');
  if (err instanceof sdk.NotFoundError) return new Error('That model is not available to your key. Pick another model in Settings.');
  if (err instanceof sdk.RateLimitError) return new Error('Rate limit reached. Wait a minute and try again.');
  if (err instanceof sdk.BadRequestError) {
    const msg = err.error?.error?.message || err.message;
    if (/credit balance/i.test(msg)) return new Error('Your Anthropic account is out of credits. Add credits in the Console and try again.');
    return new Error(`The request was rejected: ${msg}`);
  }
  if (err instanceof sdk.APIConnectionError) return new Error('Could not reach the Anthropic API. Check your connection and try again.');
  if (err instanceof sdk.APIError) return new Error(`Claude returned an error (${err.status ?? 'unknown'}). Try again in a moment.`);
  return err instanceof Error ? err : new Error(String(err));
}
