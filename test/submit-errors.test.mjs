/**
 * A form that will not send says why.
 *
 *   node --test test/submit-errors.test.mjs
 *
 * 30 Dec 2026: a parent got "Couldn't send right now, please try again" on the
 * story form. The server had a reason, the page threw it away, and the photo
 * box let through types the server refuses.
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { onRequestPost } from '../functions/api/submit.js';

const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const ctx = { window: {} };
vm.runInNewContext(read('submit-errors.js'), ctx);
const E = ctx.window.BUKMUK_ERRORS;

const LABELS = {
  authorName: ['Your name', 'Test Author'], authorAge: ['How old are you?', '9'],
  authorLocation: ['Which city or town do you live in?', 'Testville'],
  authorBio: ["Tell us about you in a few lines, the way you'd tell a friend", 'A bio.'],
  storyTitle: ["Your story's title", 'The Fixture Story'],
  story: ['Paste or type your whole story here. Write it exactly how you want it, we keep your voice.', 'word '.repeat(40)],
  inspiration: ['What gave you the idea for this story?', 'A thought.'],
  creditAs: ['How should we name you?', 'My full name'], childAssent: ['Do you want your story in the book?', 'Yes'],
  guardianName: ['Parent/guardian full name', 'Test Guardian'], guardianRelation: ['Your relationship', 'Parent'],
  guardianEmail: ["A grown-up's email (so we can reach your parent/guardian)", 'parent@example.in'],
  guardianPhone: ['Phone', '+91 9812345678'],
  consentPublish: ["I allow Bukmuk to lightly edit (keeping the child's voice) and publish this story in a Bukmuk book that may be sold on public platforms including Amazon. I understand I can request withdrawal before publication.", 'yes'],
  guardianSignature: ['Type your full name as a signature', 'Test Guardian'], consentDate: ['Date', '2026-12-30'],
};
async function post({ over = {}, photo, drawing } = {}){
  const saved = [], files = [];
  const env = { INTAKE_SUBMISSIONS: { put: async (k) => saved.push(k) },
                INTAKE_FILES: { put: async (key, _b, opts) => files.push({ key, opts }) } };
  const fields = Object.entries(LABELS).map(([key, [label, v]]) => ({ key, label, value: over[key] ?? v }));
  const fd = new FormData();
  fd.append('payload', JSON.stringify({ data: { fields } }));
  if (photo) fd.append('authorPhoto', new Blob(['x'], { type: photo.type }), photo.name);
  if (drawing) fd.append('authorArtwork', new Blob(['x'], { type: drawing.type }), drawing.name);
  const res = await onRequestPost({ env, waitUntil: () => {},
    request: new Request('https://x.test/api/submit', { method: 'POST', body: fd }) });
  return { status: res.status, body: await res.text(), saved, files };
}

const PHOTOS = [
  [{ name: 'a.jpg', type: 'image/jpeg' }, 'jpg'], [{ name: 'a.jpg', type: 'image/jpg' }, 'jpg'],
  [{ name: 'a.png', type: 'image/png' }, 'png'], [{ name: 'a.webp', type: 'image/webp' }, 'webp'],
  [{ name: 'A.JPEG', type: '' }, 'jpg'], [{ name: 'a.png', type: 'application/octet-stream' }, 'png'],
  [{ name: 'IMG_1.heic', type: 'image/heic' }, ''], [{ name: 'IMG_1.jpg', type: 'image/heic' }, ''],
  [{ name: 'IMG_1', type: '' }, ''], [{ name: 'a.gif', type: 'image/gif' }, ''], [{ name: 'a.pdf', type: 'application/pdf' }, ''],
];

describe('submit errors say why', () => {
  test('the photo box and the server agree on every kind of photo', async () => {
    for (const [photo, ext] of PHOTOS){
      const what = `${photo.name} (${photo.type || 'no type'})`;
      assert.equal(E.imageExtOf(photo), ext, what);
      assert.equal(!!E.imageRejection(photo), !ext, what);
      const r = await post({ photo });
      assert.equal(r.status, ext ? 200 : 400, `${what}: ${r.body}`);
      if (ext){
        assert.ok(r.files[0].key.endsWith('authorPhoto.' + ext), r.files[0].key);
        assert.match(r.files[0].opts.httpMetadata.contentType, /^image\/(jpeg|png|webp)$/);
      } else assert.equal(r.saved.length, 0, 'a refused form must save nothing');
    }
  });

  test('real server refusals become words a parent can act on', async () => {
    const heic = { name: 'IMG.heic', type: 'image/heic' };
    for (const [opts, want] of [
      [{ photo: heic }, /could not open the photo/],
      [{ drawing: heic }, /could not open the drawing/],
      [{ over: { story: 'word '.repeat(10001) } }, /10,000 words.*Word file/],
      [{ over: { guardianEmail: 'nope' } }, /check the email/],
      [{ over: { inspiration: ' ' } }, /what gave you the idea/],
    ]){
      const r = await post(opts);
      assert.equal(r.status, 400);
      const said = E.reasonFrom(r.status, r.body);
      assert.match(said, want);
      assert.doesNotMatch(said, /[{}]|authorPhoto|validation failed|try again in a minute/);
    }
  });

  test('an unknown refusal never tells the parent to retry; a server fault stays a retry', () => {
    assert.match(E.reasonFrom(400, 'garbage'), /WhatsApp us/);
    assert.match(E.reasonFrom(413, ''), /too big/);
    assert.equal(E.reasonFrom(500, '{"error":"persistence failed"}'), '');
    assert.equal(E.reasonFrom(503, ''), '');
    assert.equal(E.reasonFrom(429, ''), '');
    assert.equal(E.reasonFrom(408, ''), '');
    assert.equal(E.reasonFrom(400, '{"error":"invalid multipart"}'), '');
    assert.match(E.reasonFrom(400, '{"details":["childAssent missing"]}'), /say yes/);
  });

  test('a file the phone has let go of is named', async () => {
    ctx.FileReader = class { readAsArrayBuffer(f){ queueMicrotask(() => f.gone ? this.onerror() : this.onload()); } };
    ctx.setTimeout = (fn, ms) => setTimeout(fn, ms).unref();
    const file = (name, gone) => ({ name, slice: () => ({ gone }) });
    assert.deepEqual([...await E.unreadable([null, file('ok.jpg'), file('gone.jpg', true)])], ['gone.jpg']);
    // Deleted after picking: Chrome says size 0 and an empty read succeeds.
    assert.deepEqual([...await E.unreadable([{ ...file('deleted.jpg'), size: 0 }])], ['deleted.jpg']);
    delete ctx.FileReader;
    assert.deepEqual([...await E.unreadable([file('ok.jpg')])], [], 'no FileReader must not throw');
    assert.match(E.unreadableText(['gone.jpg']), /gone\.jpg/);
  });

  test('both pages load the helper before their own script, and use it', () => {
    for (const [page, script] of [['index.html', 'intake.js'], ['consent.html', 'consent.js']]){
      const html = read(page);
      const at = html.indexOf('src="/submit-errors.js');
      assert.ok(at > 0 && at < html.indexOf(`src="/${script}`), page);
      assert.match(read(script), /reasonFrom\(res\.status/, script);
    }
    assert.match(read('intake.js'), /'authorPhoto', \{ reject: ERR\.imageRejection \}/);
  });

  // The page itself, run without the helper. Any DOM call is answered by a
  // stand-in, so what is proved is that start-up reaches the submit handler.
  for (const script of ['intake.js', 'consent.js']){
    test(`${script} still starts, and takes over Send, when submit-errors.js did not load`, () => {
      const listened = [];
      const node = () => new Proxy(function(){}, {
        get: (_t, k) => k === Symbol.toPrimitive ? () => '' : k === Symbol.iterator ? function*(){}
          : k === 'length' ? 0 : k === 'value' ? '' : k === 'addEventListener' ? (ev) => listened.push(ev) : node(),
        apply: () => node(), set: () => true,
      });
      const document = new Proxy({}, { get: (_t, k) => k === 'querySelectorAll' ? () => [] : k === 'addEventListener' ? () => {} : () => node() });
      const clauses = {}; vm.runInNewContext(read('consent-clauses.js'), { window: clauses });
      const window = { BUKMUK_CONSENT: clauses.BUKMUK_CONSENT, location: { search: '' }, addEventListener(){} };
      vm.runInNewContext(read(script), { window, document, URLSearchParams, CSS: { escape: String },
        localStorage: { getItem: () => null, setItem(){} }, console: { log(){}, warn(){}, error(){} },
        setTimeout: () => 0, clearTimeout(){}, setInterval: () => 0, clearInterval(){} });
      assert.ok(listened.includes('submit'), 'the submit handler never attached');
    });
  }

  test('each page has a complete stand-in for the helper, and it never refuses a photo', async () => {
    for (const script of ['intake.js', 'consent.js']){
      const m = read(script).match(/ERR = window\.BUKMUK_ERRORS \|\| (\{[\s\S]*?\n  \});/);
      assert.ok(m, `${script} has no stand-in`);
      const S = vm.runInNewContext(`(${m[1]})`);
      assert.deepEqual(Object.keys(S).sort(), Object.keys(E).sort(), script);
      assert.ok(S.imageExtOf({}));
      assert.equal(S.imageRejection({}), null);
      assert.equal(S.reasonFrom(400, ''), '');
      assert.equal((await S.unreadable([{}])).length, 0);
      assert.equal(S.unreadableText([]), '');
    }
  });

  test('both pages show the reason, check for a lost file, and refuse a bad photo on picking', () => {
    const story = read('intake.js'), consent = read('consent.js');
    assert.match(story, /e\.reason = ERR\.reasonFrom\(res\.status, t\)/);
    assert.match(story, /submitError\.textContent = reason \+/);
    assert.match(consent, /new Error\(ERR\.reasonFrom\(res\.status, t\)/);
    for (const s of [story, consent]) assert.match(s, /await ERR\.unreadable\(\[/);
    assert.match(consent, /ERR\.imageRejection\(f\)/);
    // the button is released only after the lost-file check has its answer
    const c = story.slice(story.indexOf("log('submit failed:'"));
    assert.ok(c.indexOf('await ERR.unreadable') < c.indexOf("removeAttribute('aria-busy')"));
  });

  test('a page whose script never loaded cannot submit natively', () => {
    for (const [page, id] of [['index.html', 'intakeForm'], ['index.html', 'guardianForm'], ['consent.html', 'consentForm']]){
      const tag = read(page).match(new RegExp(`<form id="${id}"[^>]*>`))[0];
      assert.match(tag, /onsubmit="[^"]*return false"/, id);
    }
  });

  test('no long dashes in anything a parent reads', () => {
    assert.doesNotMatch(read('submit-errors.js'), /[\u2013\u2014]/);
  });
});
