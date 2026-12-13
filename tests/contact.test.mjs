import test from 'node:test'
import assert from 'node:assert/strict'
import { onRequestGet, onRequestPost as protectedPost } from '../functions/api/contact.ts'
import { protectedContactEnv, contactPost } from './contact-protection-fixture.mjs'
const onRequestPost = contactPost(protectedPost)

const mailEnv = { RESEND_API_KEY: 'test-key-never-live', CONTACT_TO_EMAIL: 'operations@example.com', CONTACT_FROM_EMAIL: 'website@example.com' }
const env = protectedContactEnv(mailEnv)
const lead = { name: 'Test visitor', contact: 'visitor@example.com', message: 'A mirror in Queens.' }
const previewUrl = 'https://preview.metroglasspro-website-v8.pages.dev/api/contact'
const request = (body) => new Request(previewUrl, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })

test('reported Katie email is discarded before any mail or background work in every supported format', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => { throw new Error('Must not send') })
  const tasks = []
  for (const email of ['katieODola4668@gmail.com', 'KATIEODOLA4668@GMAIL.COM', ' \tKatieODola4668@Gmail.com\n ']) {
    for (const body of [
      { ...lead, name: 'KatyOa1492', contact: email, service: 'Custom Mirror' },
      { name: 'Different name', email, service: 'Custom Mirror', message: 'Legacy form' },
      { email }, // The block also precedes normal validation and mail configuration.
    ]) {
      for (const format of ['json', 'multipart', 'urlencoded']) {
        let req = request(body)
        if (format !== 'json') {
          const form = format === 'multipart' ? new FormData() : new URLSearchParams()
          Object.entries(body).forEach(([key, value]) => form.set(key, value))
          req = new Request(previewUrl, { method: 'POST', body: form })
        }
        for (const settings of [env, {}]) {
          const response = await onRequestPost({ request: req.clone(), env: settings, waitUntil: (task) => tasks.push(task) })
          assert.equal(response.status, 200)
          assert.deepEqual(await response.json(), { ok: true })
        }
      }
    }
  }
  assert.equal(fetch.mock.callCount(), 0)
  assert.equal(tasks.length, 0)
})

test('other Gmail customers, nearby addresses and the reported name with a different email still send', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => new Response('{"id":"accepted-customer"}'))
  for (const contact of ['customer@gmail.com', 'katieodola4669@gmail.com', 'katieodola4668+project@gmail.com', 'katieodola4668@example.com']) {
    const response = await onRequestPost({ request: request({ ...lead, name: 'KatyOa1492', contact, service: 'Custom Mirror' }), env })
    assert.equal(response.status, 200)
    assert.ok((await response.json()).requestId)
  }
  assert.equal(fetch.mock.callCount(), 4)
})

test('reported spam names and blocked email addresses never send notifications or confirmations', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => { throw new Error('Must not send') })
  const settings = { ...env, CONTACT_BLOCKED_EMAILS: ' spam@example.com, SECOND@example.com ' }
  const bodies = [
    ...['RobertPhory', ' ROBERT PHORY ', 'Robert-Phory', 'ＲｏｂｅｒｔＰｈｏｒｙ'].map((name) => ({ ...lead, name })),
    { ...lead, contact: 'SPAM@example.com' },
    { name: 'Different name', email: 'second@example.com', message: 'Legacy form' },
  ]
  for (const body of bodies) {
    for (const format of ['json', 'multipart', 'urlencoded']) {
      let req = request(body)
      if (format !== 'json') {
        const form = format === 'multipart' ? new FormData() : new URLSearchParams()
        Object.entries(body).forEach(([key, value]) => form.set(key, value))
        req = new Request(previewUrl, { method: 'POST', body: form })
      }
      const response = await onRequestPost({ request: req, env: settings })
      assert.equal(response.status, 200)
      assert.deepEqual(await response.json(), { ok: true })
    }
  }
  assert.equal(fetch.mock.callCount(), 0)
})

test('the targeted block preserves unrelated customers including similar names', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => new Response('{"id":"accepted-customer"}'))
  for (const name of ['Robert', 'Robert Smith', 'Phory', 'RobertPhoryson']) {
    const response = await onRequestPost({ request: request({ ...lead, name }), env: { ...env, CONTACT_BLOCKED_EMAILS: 'spam@example.com' } })
    assert.ok((await response.json()).requestId)
  }
  assert.equal(fetch.mock.callCount(), 4)
})

test('minimal email and phone requests succeed without requiring both contacts or a service', async (t) => {
  const sent = []
  t.mock.method(globalThis, 'fetch', async (_url, options) => {
    sent.push(JSON.parse(options.body))
    return new Response('{"id":"provider-test"}', { status: 200 })
  })
  for (const contact of ['first-time@example.com', '(212) 555-0100']) {
    const before = sent.length
    const response = await onRequestPost({ request: request({ ...lead, contact }), env })
    assert.equal(response.status, 200)
    assert.equal((await response.json()).ok, true)
    assert.equal(sent.length - before, 1)
    if (contact.includes('@')) {
      assert.equal(sent[before].reply_to, contact)
      assert.ok(!('replyTo' in sent[before]))
    } else assert.ok(!('reply_to' in sent[before]))
    assert.match(sent[before].text, /Service: Not sure yet/)
  }
})

test('invalid contacts, absent project notes and malformed payloads cannot send', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => { throw new Error('Must not send') })
  for (const body of [null, [], { ...lead, contact: '' }, { ...lead, contact: 'not-an-email' }, { ...lead, contact: '123' }, { ...lead, message: '' }, { ...lead, name: '' }]) {
    assert.equal((await onRequestPost({ request: request(body), env })).status, 400)
  }
  assert.equal(fetch.mock.callCount(), 0)
})

test('missing mail configuration exposes only availability and offers a usable fallback error', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => { throw new Error('Must not send') })
  for (const missing of ['RESEND_API_KEY', 'CONTACT_TO_EMAIL', 'CONTACT_FROM_EMAIL']) {
    const settings = { ...env, [missing]: '' }
    const status = await onRequestGet({ env: settings })
    assert.deepEqual(await status.json(), { formAvailable: false })
    const response = await onRequestPost({ request: request(lead), env: settings })
    assert.equal(response.status, 503)
    const body = await response.json()
    assert.equal(body.code, 'CONTACT_UNAVAILABLE')
    assert.match(body.error, /email or text/)
    assert.ok(!JSON.stringify(body).includes(missing))
  }
  assert.deepEqual(await (await onRequestGet({ env })).json(), { formAvailable: true, turnstileSiteKey: 'fixture-site-key' })
  assert.deepEqual(await (await onRequestGet({ env: { ...env, CONTACT_FROM_EMAIL: 'onboarding@resend.dev' } })).json(), { formAvailable: false })
  assert.equal(fetch.mock.callCount(), 0)
})

test('provider errors, network failures and missing acceptance IDs preserve inquiries without claiming delivery or leaking raw errors', async (t) => {
  const failures = [() => new Response('{"message":"private-recipient@example.com"}', { status: 403 }), () => { throw new Error('private-token') }, () => new Response('{}', { status: 200 })]
  const fetch = t.mock.method(globalThis, 'fetch', async () => failures.shift()())
  const logs = []
  t.mock.method(console, 'info', (message) => logs.push(message))
  t.mock.method(console, 'error', (message) => logs.push(message))
  for (let i = 0; i < 3; i++) {
    const settings = protectedContactEnv(mailEnv)
    const response = await onRequestPost({ request: request(lead), env: settings })
    assert.equal(response.status, 200)
    const body = await response.json()
    assert.ok(body.requestId)
    assert.equal(body.ok, true)
    const record = await settings.CONTACT_DB.prepare('SELECT notification_status FROM contact_inquiries WHERE id = ?').bind(body.requestId).first()
    assert.equal(record.notification_status, 'unconfirmed')
    assert.ok(!JSON.stringify(body).includes('private-'))
  }
  assert.equal(fetch.mock.callCount(), 3)
  assert.ok(!logs.join('').includes('@'))
  assert.ok(!logs.join('').includes('private-'))
})

test('a failed customer confirmation never invalidates an accepted operations email', async (t) => {
  let count = 0
  t.mock.method(globalThis, 'fetch', async () => {
    if (++count === 1) return new Response('{"id":"accepted-lead"}', { status: 200 })
    throw new Error('Confirmation network failure')
  })
  const tasks = []
  const response = await onRequestPost({ request: request(lead), env: { ...protectedContactEnv(mailEnv), CONTACT_CUSTOMER_CONFIRMATIONS: 'true' }, waitUntil: (promise) => tasks.push(promise) })
  assert.equal(response.status, 200)
  assert.equal((await response.json()).ok, true)
  await Promise.all(tasks)
  assert.equal(count, 2)
})

test('multipart phone-only requests retain optional photos and service scope', async (t) => {
  const sent = []
  t.mock.method(globalThis, 'fetch', async (_url, options) => { sent.push(JSON.parse(options.body)); return new Response('{"id":"multipart-test"}') })
  const form = new FormData()
  Object.entries({ ...lead, contact: '212-555-0100', service: 'Glass Partition' }).forEach(([key, value]) => form.set(key, value))
  form.append('attachments', new File(['test-photo-bytes'], 'test.jpg', { type: 'image/jpeg' }))
  const response = await onRequestPost({ request: new Request(previewUrl, { method: 'POST', body: form }), env })
  assert.equal(response.status, 200)
  assert.equal(sent.length, 1)
  assert.match(sent[0].text, /Glass Partition/)
  assert.equal(sent[0].attachments[0].filename, 'test.jpg')
  assert.equal(sent[0].attachments[0].content, btoa('test-photo-bytes'))
})

const live = (body) => new Request('https://metroglasspro.com/api/contact', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })

test('an accepted production request sends only the operations email', async (t) => {
  const send = t.mock.method(globalThis, 'fetch', async () => new Response('{"id":"accepted"}'))
  const tasks = []
  const response = await onRequestPost({ request: live(lead), env: protectedContactEnv(mailEnv), waitUntil: (task) => tasks.push(task) })
  assert.equal(response.status, 200)
  assert.equal((await response.json()).ok, true)
  assert.deepEqual(send.mock.calls.map(({ arguments: [url] }) => url), ['https://api.resend.com/emails'])
  assert.deepEqual(tasks, [])
})

test('a link in the name never sends an email', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => { throw new Error('Must not send') })
  const response = await onRequestPost({ request: live({ ...lead, name: 'Payment claim https://example.invalid' }), env })
  assert.deepEqual(await response.json(), { ok: true })
  assert.equal(fetch.mock.callCount(), 0)
})

test('an absent or invalid verification cannot save an inquiry or trigger a notification', async (t) => {
  const settings = protectedContactEnv(mailEnv)
  let verification = {}
  const fetch = t.mock.method(globalThis, 'fetch', async (url) => {
    assert.equal(url, 'https://challenges.cloudflare.com/turnstile/v0/siteverify')
    return Response.json(verification)
  })
  assert.equal((await protectedPost({ request: request(lead), env: settings })).status, 400)
  assert.equal(fetch.mock.callCount(), 0)
  for (const verdict of [
    { success: false },
    { success: true, hostname: 'example.invalid', action: 'estimate_request' },
    { success: true, hostname: new URL(previewUrl).hostname, action: 'different_action' },
  ]) {
    verification = verdict
    const response = await protectedPost({ request: request({ ...lead, turnstileToken: 'test-token' }), env: settings })
    assert.equal(response.status, 400)
  }
  assert.equal(fetch.mock.callCount(), 3)
  assert.equal((await settings.CONTACT_DB.prepare('SELECT COUNT(*) AS count FROM contact_inquiries').first()).count, 0)
})

test('repeat attempts are throttled and duplicate inquiries get the original reference with one notification', async (t) => {
  const settings = protectedContactEnv(mailEnv)
  const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json({ id: 'accepted' }))
  const submit = () => {
    const req = request(lead)
    req.headers.set('CF-Connecting-IP', '192.0.2.10')
    return onRequestPost({ request: req, env: settings })
  }
  const original = await (await submit()).json()
  for (let attempt = 0; attempt < 11; attempt++) {
    const response = await submit()
    assert.deepEqual(await response.json(), { ok: true, requestId: original.requestId, duplicate: true })
  }
  assert.equal((await submit()).status, 429)
  assert.equal(fetch.mock.callCount(), 1)
  assert.equal((await onRequestGet({ env: settings })).status, 200)
})

test('a verified token is consumed even when its submission duplicates a previous request', async (t) => {
  const settings = protectedContactEnv(mailEnv)
  let notifications = 0
  t.mock.method(globalThis, 'fetch', async (url) => {
    if (String(url).endsWith('/siteverify')) {
      return Response.json({ success: true, hostname: new URL(previewUrl).hostname, action: 'estimate_request' })
    }
    notifications++
    return Response.json({ id: 'accepted' })
  })
  const submit = (payload) => protectedPost({ request: request(payload), env: settings })
  assert.equal((await submit({ ...lead, turnstileToken: 'first' })).status, 200)
  assert.equal((await (await submit({ ...lead, turnstileToken: 'second' })).json()).duplicate, true)
  assert.equal((await submit({ ...lead, message: 'Another project.', turnstileToken: 'second' })).status, 400)
  assert.equal(notifications, 1)
})
