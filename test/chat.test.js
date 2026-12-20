import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import worker from '../src/index.js';
import { createSystemPrompt } from '../src/prompts/buddy.js';
import { LLMService } from '../src/services/llm.js';

const origin = 'capacitor://localhost';
const mock = {
  OPENAI_API_KEY: 'MOCK_KEY_FOR_TESTING',
  CLAUDE_API_KEY: 'MOCK_KEY_FOR_TESTING',
};

function chat(body, env = mock, suffix = '', method = 'POST') {
  return worker.fetch(new Request(`https://example.org/api/chat${suffix}`, {
    method,
    headers: { origin },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  }), env);
}

const offlineDatabase = {
  prepare() {
    throw Error('offline');
  },
};

function database(rows) {
  return {
    prepare(sql) {
      return {
        bind(...values) {
          return { run: async () => rows.push({ sql, values }) };
        },
      };
    },
  };
}

const insert = 'INSERT INTO llm_history (id, request_id, timestamp, system_prompt, user_message, response_content, response_length, conversation_length, practice_info, error_message) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)';

test('session read, D1 insert, then KV append preserve formats', async () => {
  const rows = [];
  const writes = [];
  const reads = [];
  const previous = [{ role: 'user', content: 'old' }];
  const practice = { title: 'walk' };
  const response = await chat({ message: 'hi', sessionId: 's', practice, emotion: 'happy' }, {
    ...mock,
    DB: database(rows),
    CHAT_HISTORY: {
      get(key) {
        reads.push(key);
        return JSON.stringify(previous);
      },
      put(...args) {
        writes.push([rows.length, ...args]);
      },
    },
  });
  assert.equal(response.status, 200);
  const result = await response.json();
  const { message, timestamp } = result.data;
  assert.equal(new Date(timestamp).toISOString(), timestamp);
  assert.deepEqual(result, { success: true, data: {
    message, timestamp, sessionId: 's', service: 'general', emotion: 'happy', isMockMode: true,
  } });
  const [id, , time] = rows[0].values;
  assert.match(id, /^req_\d+_[a-z0-9]+$/);
  assert.equal(new Date(time).toISOString(), time);
  assert.deepEqual(rows, [{ sql: insert, values: [
    id, id, time, createSystemPrompt({ service: 'general', userEmotion: 'happy', practice, userProfile: null }),
    'hi', message, message.length, 1, JSON.stringify(practice), null,
  ] }]);
  assert.deepEqual(reads, ['chat:s']);
  assert.deepEqual(writes, [[1, 'chat:s', JSON.stringify([
    ...previous, { role: 'user', content: 'hi' }, { role: 'assistant', content: message },
  ])]]);
});

test('provider failure records an error row and returns 503 even if D1 fails', async () => {
  const rows = [];
  const body = { message: 'hi', practice: { day: 1 } };
  for (const DB of [database(rows), offlineDatabase]) {
    const response = await chat(body, { DB, LLM_PROVIDER: 'claude' });
    assert.equal(response.status, 503);
    assert.deepEqual(await response.json(), { success: false, error: {
      status: 503, message: 'AI 서비스에 일시적인 문제가 발생했습니다. 잠시 후 다시 시도해주세요.',
    } });
  }
  const [id, , time] = rows[0].values;
  assert.deepEqual(rows, [{ sql: insert, values: [
    id, id, time, null, 'hi', null, 0, 0, '{"day":1}',
    'LLM_PROVIDER=claude로 설정돼 있지만 해당 API 키가 없습니다',
  ] }]);
});

test('invalid session JSON, failed D1 and failed KV writes are nonfatal', async () => {
  let saved;
  const response = await chat({ message: 'hi', sessionId: 's' }, {
    ...mock,
    DB: offlineDatabase,
    CHAT_HISTORY: {
      get: () => '{',
      put(key, value) {
        saved = JSON.parse(value);
        throw Error('offline');
      },
    },
  });
  assert.equal(response.status, 200);
  assert.equal(saved.length, 2);
});

test('method and malformed JSON handling differ between general and service routes', async () => {
  assert.equal((await chat({}, mock, '', 'PUT')).status, 405);
  assert.equal((await chat('invalid JSON')).status, 400);
  assert.equal((await chat('invalid JSON', mock, '/tteut')).status, 500);
  assert.equal((await chat({ message: ' ' })).status, 400);
});

const prompts = {
  general: '5000e78ce8a99e3833bbb530107303d696ac0d7c5782fe98671eedc894fb8872',
  dandani: '67cb92d2fd6f882661fb2626d06d784849ce3d59e5b86d602d32da16ca8a1f19',
  timefold: '812a4e5897268a2c6ea31d7c347c55fbfebb4b84174750d33d72dc58d2d8bd1a',
  tteut: '255dcee56fb3e05ff1196373712592af2970839794137c999f6eb77ba9d1e501',
};

for (const [service, digest] of Object.entries(prompts)) {
  test(`${service} route preserves CORS, service selection and prompt bytes`, async () => {
    const rows = [];
    const env = { ...mock, DB: database(rows) };
    const response = service === 'general'
      ? await chat({ message: 'hi' }, env)
      : await chat({ message: 'hi', service: 'other' }, env, `/${service}`, 'PUT');
    assert.equal(response.headers.get('access-control-allow-origin'), origin);
    const { data } = await response.json();
    assert.equal(data.service, service);
    assert.equal(data.emotion, null);
    assert.equal(createHash('sha256').update(rows[0].values[3]).digest('hex'), digest);
  });
}

test('provider dispatch forwards arguments without fallback', async () => {
  for (const [provider, method] of Object.entries({
    openai: 'generateOpenAIResponse', nvidia: 'generateNvidiaResponse', claude: 'generateClaudeResponse',
  })) {
    const service = new LLMService(provider);
    service[method] = (...args) => args;
    assert.deepEqual(await service.generateResponse('hi'), ['hi', [], '', {}]);
  }
});
