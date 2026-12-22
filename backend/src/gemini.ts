// Read an electricity meter photo with a free AI model: Gemini first, then Groq if a key is set.
import type { MeterAiResult } from '../../shared/api';

export const DEFAULT_GEMINI_MODEL = 'gemini-flash-latest';
const FALLBACK_GEMINI_MODEL = 'gemini-3.5-flash-lite';
const DEFAULT_GROQ_MODEL = 'qwen/qwen3.8-27b';

export const METER_PROMPT = `This photo shows an electricity meter (kWh).
Read the cumulative energy reading in kWh shown on the display or counter.
Return ONLY the whole-number part: ignore any decimal digits, which usually come after a decimal point
or are shown in a different colour (often red, or a red box around the last digit).
Ignore serial numbers, meter IDs, voltage, current, dates and other labels.
If you cannot read the reading with reasonable certainty, return value -1 and confidence 0.
confidence is your certainty from 0 to 1.`;

export function buildGeminiRequest(base64Jpeg: string): object {
  return {
    contents: [
      {
        parts: [{ text: METER_PROMPT }, { inline_data: { mime_type: 'image/jpeg', data: base64Jpeg } }],
      },
    ],
    generationConfig: {
      temperature: 0,
      responseMimeType: 'application/json',
      responseSchema: {
        type: 'OBJECT',
        properties: { value: { type: 'INTEGER' }, confidence: { type: 'NUMBER' } },
        required: ['value', 'confidence'],
      },
    },
  };
}

export function buildGroqRequest(base64Jpeg: string, model: string): object {
  return {
    model,
    messages: [
      {
        role: 'user',
        content: [
          { type: 'text', text: `${METER_PROMPT}\nReply with JSON only: {"value": <integer>, "confidence": <number>}` },
          { type: 'image_url', image_url: { url: `data:image/jpeg;base64,${base64Jpeg}` } },
        ],
      },
    ],
    temperature: 0,
    reasoning_effort: 'none',
    response_format: { type: 'json_object' },
  };
}

function responseJson(provider: string, status: number, body: string): any {
  let json: any;
  try {
    json = JSON.parse(body);
  } catch {
    throw new Error(`${provider} returned an unreadable response (HTTP ${status}).`);
  }
  if (status !== 200) {
    const msg = json?.error?.message ?? 'unknown error';
    throw new Error(`${provider} error (HTTP ${status}): ${msg}`);
  }
  return json;
}

/** Turn a raw Gemini HTTP response into a reading. Throws an Error with a readable message on failure. */
export function parseGeminiResponse(status: number, body: string): MeterAiResult {
  const parts: any[] = responseJson('Gemini', status, body)?.candidates?.[0]?.content?.parts ?? [];
  return toReading(parts.map((p) => (typeof p?.text === 'string' ? p.text : '')).join(''));
}

function toReading(raw: unknown): MeterAiResult {
  const text = (typeof raw === 'string' ? raw : '').replace(/```(?:json)?/g, '').trim();
  if (!text) throw new Error('AI could not read the meter.');

  let parsed: any;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error('AI could not read the meter.');
  }
  const value = Number(parsed?.value);
  if (!Number.isFinite(value) || value < 0) throw new Error('AI could not read the meter.');
  let confidence = Number(parsed?.confidence);
  if (!Number.isFinite(confidence)) confidence = 0.5;
  return { value: Math.floor(value), confidence: Math.min(1, Math.max(0, confidence)) };
}

/** Turn a raw Groq (OpenAI-style) HTTP response into a reading. */
export function parseGroqResponse(status: number, body: string): MeterAiResult {
  return toReading(responseJson('Groq', status, body)?.choices?.[0]?.message?.content);
}

interface Attempt {
  url: string;
  headers: Record<string, string>;
  body: object;
  parse: (status: number, body: string) => MeterAiResult;
}

/** Try each free model in turn, moving on only when one is unavailable (quota used up, renamed, down). */
export function readMeter(base64Jpeg: string): MeterAiResult {
  const p = PropertiesService.getScriptProperties();
  const attempts: Attempt[] = [];
  const geminiKey = p.getProperty('GEMINI_API_KEY');
  if (geminiKey) {
    for (const model of new Set([p.getProperty('GEMINI_MODEL') || DEFAULT_GEMINI_MODEL, FALLBACK_GEMINI_MODEL]))
      attempts.push({
        url: `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
        headers: { 'x-goog-api-key': geminiKey },
        body: buildGeminiRequest(base64Jpeg),
        parse: parseGeminiResponse,
      });
  }
  const groqKey = p.getProperty('GROQ_API_KEY');
  if (groqKey)
    attempts.push({
      url: 'https://api.groq.com/openai/v1/chat/completions',
      headers: { Authorization: `Bearer ${groqKey}` },
      body: buildGroqRequest(base64Jpeg, p.getProperty('GROQ_MODEL') || DEFAULT_GROQ_MODEL),
      parse: parseGroqResponse,
    });

  let error: unknown = new Error('No AI key set. Add GEMINI_API_KEY in Script Properties.');
  for (const a of attempts) {
    let status = 0;
    try {
      const res = UrlFetchApp.fetch(a.url, {
        method: 'post',
        contentType: 'application/json',
        headers: a.headers,
        payload: JSON.stringify(a.body),
        muteHttpExceptions: true,
      });
      status = res.getResponseCode();
      return a.parse(status, res.getContentText());
    } catch (e) {
      // The model answered but couldn't read the photo: retake it, don't ask a weaker model to guess.
      if (status === 200) throw e;
      console.warn(e);
      error = e;
    }
  }
  throw error;
}
