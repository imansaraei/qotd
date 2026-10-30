export function resolveDyadApiKey(env, dyadId) {
  return env?.[`GEMINI_KEY_DYAD_${dyadId}`] || env?.GEMINI_API_KEY || null;
}

export async function callGemini({ apiKey, model = 'gemini-3.8-flash', systemInstruction, input, schema = null }) {
  const body = {
    model,
    system_instruction: systemInstruction,
    input: typeof input === 'string' ? input : JSON.stringify(input),
    store: false,
    ...(schema
      ? {
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema,
          },
        }
      : {}),
  };

  const response = await fetch('https://generativelanguage.googleapis.com/v1beta/interactions', {
    method: 'POST',
    headers: {
      'x-goog-api-key': apiKey || 'test-api-key',
      'content-type': 'application/json',
    },
    body: JSON.stringify(body),
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    throw new Error(`Gemini API error (${response.status}): ${errText}`);
  }

  const data = await response.json();
  let outputText = '';
  if (Array.isArray(data?.steps)) {
    const modelOutputs = data.steps.filter((s) => s.type === 'model_output');
    const lastStep = modelOutputs[modelOutputs.length - 1];
    if (lastStep && Array.isArray(lastStep.content)) {
      outputText = lastStep.content
        .filter((c) => c.type === 'text')
        .map((c) => c.text)
        .join('');
    }
  } else if (typeof data?.output_text === 'string') {
    outputText = data.output_text;
  }

  if (schema) {
    return JSON.parse(outputText);
  }
  return outputText;
}
