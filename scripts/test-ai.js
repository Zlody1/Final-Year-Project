const apiKey = process.env.CEREBRAS_API_KEY;
const model = process.env.CEREBRAS_MODEL || 'qwen-3.8-27b';

if (!apiKey) {
  console.error('CEREBRAS_API_KEY is not set. Set it in your environment, then run npm run test:ai.');
  process.exit(1);
}

async function testConnection() {
  const response = await fetch('https://api.cerebras.ai/v1/chat/completions', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model,
      messages: [{ role: 'user', content: 'Write 2 ingredients that could be in a pie.' }],
      max_completion_tokens: 64,
      temperature: 0,
      stream: false,
    }),
    signal: AbortSignal.timeout(30000),
  });

  const responseBody = await response.text();
  let result;
  try {
    result = JSON.parse(responseBody);
  } catch {
    throw new Error(`Cerebras returned an invalid response (HTTP ${response.status}).`);
  }

  if (!response.ok) {
    const message = result.error?.message || result.message || responseBody.slice(0, 500) || `HTTP ${response.status}`;
    throw new Error(`Cerebras request failed: ${message}`);
  }

  const reply = result.choices?.[0]?.message?.content;
  if (typeof reply !== 'string' || !reply.trim()) {
    throw new Error('Cerebras returned a successful response without a completion.');
  }

  console.log(`Cerebras connection succeeded using ${model}.`);
  console.log(`Model reply: ${reply.trim()}`);
}

testConnection().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
