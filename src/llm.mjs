/**
 * Pluggable LLM JSON Client
 * Auto-detects Gemini (GEMINI_API_KEY) or OpenAI-compatible API (OPENAI_API_KEY).
 * Returns null if no API key is configured so the caller can fall back cleanly.
 */

function stripMarkdownJson(rawText) {
  const trimmed = rawText.trim();
  const fenceMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenceMatch) return fenceMatch[1].trim();
  return trimmed;
}

export function getConfiguredLLMInfo() {
  if (process.env.GEMINI_API_KEY) {
    const model = process.env.GEMINI_MODEL || 'gemini-2.5-flash';
    return { provider: 'gemini', model, label: `Gemini (${model})` };
  }
  if (process.env.OPENAI_API_KEY) {
    const model = process.env.OPENAI_MODEL || 'gpt-4o-mini';
    const baseUrl = process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1';
    return { provider: 'openai', model, baseUrl, label: `OpenAI-Compat (${model})` };
  }
  return null;
}

/**
 * Call configured LLM and return parsed JSON object.
 * @param {{ systemPrompt: string, userPrompt: string, temperature?: number }} params
 */
export async function callLLMJson({ systemPrompt, userPrompt, temperature = 0.3 }) {
  const info = getConfiguredLLMInfo();
  if (!info) return null;

  if (info.provider === 'gemini') {
    const apiKey = process.env.GEMINI_API_KEY;
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      info.model
    )}:generateContent?key=${encodeURIComponent(apiKey)}`;

    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemPrompt }] },
        contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
        generationConfig: {
          responseMimeType: 'application/json',
          temperature
        }
      }),
      signal: AbortSignal.timeout(45000)
    });

    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`Gemini API HTTP ${res.status}: ${errText.slice(0, 200)}`);
    }

    const data = await res.json();
    const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!text) throw new Error('Gemini returned empty response');
    return JSON.parse(stripMarkdownJson(text));
  }

  // OpenAI-compatible (OpenAI, DeepSeek, OpenRouter, etc.)
  const baseUrl = info.baseUrl.replace(/\/+$/, '');
  const res = await fetch(`${baseUrl}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${process.env.OPENAI_API_KEY}`
    },
    body: JSON.stringify({
      model: info.model,
      temperature,
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt }
      ]
    }),
    signal: AbortSignal.timeout(45000)
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`OpenAI-Compat API HTTP ${res.status}: ${errText.slice(0, 200)}`);
  }

  const data = await res.json();
  const text = data?.choices?.[0]?.message?.content;
  if (!text) throw new Error('OpenAI-Compat returned empty response');
  return JSON.parse(stripMarkdownJson(text));
}
