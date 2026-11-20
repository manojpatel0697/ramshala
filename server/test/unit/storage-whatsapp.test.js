import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rm } from 'node:fs/promises';

process.env.STORAGE = 'local'; process.env.LOCAL_UPLOAD_DIR = '/tmp/ramshala-unit-uploads';
const { putFile, getFile, deleteFile } = await import('../../src/services/storage.js');
const { sendText } = await import('../../src/services/whatsapp.js');
const { encrypt } = await import('../../src/services/crypto.js');
const { config } = await import('../../src/config.js');

test('local storage: put, get, delete; path traversal refused', async () => {
  await putFile('c1/logo.png', Buffer.from('abc'), 'image/png');
  assert.equal((await getFile('c1/logo.png')).body.toString(), 'abc');
  await deleteFile('c1/logo.png'); await assert.rejects(getFile('c1/logo.png'));
  await assert.rejects(putFile('../../etc/passwd', Buffer.from('x')), /bad key/);
  await rm('/tmp/ramshala-unit-uploads', { recursive: true, force: true });
});

test('WhatsApp send: skipped when not connected, correct Graph API call, errors surfaced', async () => {
  assert.deepEqual(await sendText({}, '9876543210', 'hi'), { skipped: 'not_connected' });
  const centre = { wa_phone_number_id: '123', wa_token_enc: encrypt('tok') };
  const orig = globalThis.fetch; config.waDryRun = false; let seen;
  try {
    globalThis.fetch = async (url, init) => { seen = { url, init }; return new Response(JSON.stringify({ messages: [{ id: 'wamid.X' }] }), { status: 200 }); };
    assert.deepEqual(await sendText(centre, '9876543210', 'Hello'), { id: 'wamid.X' });
    assert.match(seen.url, /graph\.facebook\.com\/v\d+\.\d+\/123\/messages$/);
    assert.equal(seen.init.headers.Authorization, 'Bearer tok');
    assert.equal(JSON.parse(seen.init.body).to, '919876543210');
    globalThis.fetch = async () => new Response(JSON.stringify({ error: { message: 'Re-engagement message' } }), { status: 400 });
    await assert.rejects(sendText(centre, '9876543210', 'Hello'), /Re-engagement/);
  } finally { globalThis.fetch = orig; config.waDryRun = true; }
});
