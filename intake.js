/* ─── Bukmuk Authors' Intake , client-side form behaviour ──────────────────
   Lives on Cloudflare Pages alongside index.html. No build step, no deps.
   Posts a Tally-compatible payload to /api/submit so the existing
   scripts/import-submissions.js can ingest it losslessly.
   ─────────────────────────────────────────────────────────────────────── */

(() => {
  'use strict';

  // ─── Field contract ────────────────────────────────────────────────────
  // EXACT Tally question labels the importer matches on. Keep in sync with
  // scripts/import-submissions.js FIELD_MAP[*][0]. If you rename a label
  // here, rename the alias there in the same commit, otherwise import will
  // silently drop the field.
  const LABELS = {
    authorName:        'Your name',
    authorAge:         'How old are you?',
    authorLocation:    'Which city or town do you live in?',
    authorBio:         "Tell us about you in a few lines, the way you'd tell a friend",
    storyTitle:        "Your story's title",
    story:             'Paste or type your whole story here. Write it exactly how you want it, we keep your voice.',
    storyFile:         'Or upload your story as a file',
    hasChapters:       'Does your story have chapters?',
    languageNote:      'Did you use words from Hindi, Tamil, or any other language? List them so we keep them.',
    inspiration:       'What gave you the idea for this story?',
    behindTheStory:    "What's the story behind writing it, how did it go?",

    qa_early_1: 'What is your story about, in your own words?',
    qa_early_2: 'Which part was the most fun to write?',
    qa_early_3: 'What do you want a reader to feel?',
    qa_mid_1:   'Where did the idea come from?',
    qa_mid_2:   'What was the trickiest bit to get right?',
    qa_mid_3:   'What would you tell another kid who wants to write?',
    qa_mid_4:   'A favourite line of yours, and why',
    qa_up_1:    'What were you trying to explore with this piece?',
    qa_up_2:    'What changed between your first idea and the final story?',
    qa_up_3:    'What are you proudest of, what would you still change?',
    qa_up_4:    'Advice for a younger writer?',

    funFavouriteWord:  'A word you love',
    funHobby:          'Something you do for fun',
    funAdvice:         'Your advice to other young writers',
    funFavouriteBook:  'A book you love',
    funThemeSong:      'A song that fits your story',
    funRandomFact:     'One random fact about you',

    artworkCaption:    'What is the drawing of?',
    dedication:        'Who do you dedicate your story to?',
    acknowledgements:  'Anyone you want to thank?',

    creditAs:          'How should we name you?',
    penName:           'Your pen name',

    guardianName:      'Parent/guardian full name',
    guardianRelation:  'Your relationship',
    guardianEmail:     "A grown-up's email (so we can reach your parent/guardian)",
    guardianPhone:     'Phone',
    consentPublish:    "I allow Bukmuk to lightly edit (keeping the child's voice) and publish this story in a Bukmuk book that may be sold on public platforms including Amazon. I understand I can request withdrawal before publication.",
    // consentVoice retired 2026-05-22: its "I understand light edits are made"
    // is redundant with consentPublish's "(keeping the child's voice)" and the
    // §IX marginalia. Importer accepts payloads with or without it.
    consentPhoto:      "I allow the author's photo to be printed.",
    consentLocation:   "I allow the author's city to be printed.",
    // Printing a child's photo in their own book and putting that child on our
    // website, on social media and on a shop listing are different decisions,
    // and we do the second. Added 2026-08-31 to BOTH forms at once; the text
    // comes from consent-clauses.js, the single source of truth.
    consentPromo:      (window.BUKMUK_CONSENT && window.BUKMUK_CONSENT.LABELS.consentPromo)
                       || "I allow the author's photo and name to be used to promote the book, on our website, on social media and on the shop listing.",
    // The Young Author Agreement, asked here too since 2026-09-11 so a family
    // signs ONE form and is never sent a second. Same keys and labels as
    // consent.js; the accept text comes from consent-clauses.js.
    agreementAccepted: (window.BUKMUK_CONSENT && window.BUKMUK_CONSENT.LABELS.agreementAccepted)
                       || 'I am the parent or lawful guardian of the author named above. I have read the short version above, and I accept the Bukmuk Young Author Agreement in full.',
    agreementVersion:  'Agreement version',
    agreementSummary:  'Agreement summary as shown',
    agreementUrl:      'Full agreement URL',
    guardianSignature: 'Type your full name as a signature',
    consentDate:       'Date',

    childAssent:       'Do you want your story in the book?',
    editorNote:        'Anything you want the editor to know?',

    book:        'book',
    channel:     'channel',
    cohort:      'cohort',
    facilitator: 'facilitator',
  };

  // Map creditAs radio value → the long-form text Tally export uses, so the
  // importer's normaliseCreditAs() matches (it looks for substrings: "full",
  // "only", "age" / "city", "pen").
  const CREDIT_AS_LABEL = {
    full:            'My full name',
    'first-only':    'Just my first name (only)',
    'first-age-city':'First name, age, city',
    pen:             'A pen name',
  };

  const MIN_STORY_WORDS = 30;  // mirrors scripts/import-submissions.js
  const STORAGE_KEY = 'bukmuk-intake-v1';
  const SAVE_DEBOUNCE_MS = 300;

  // ─── Em-dash sanitiser (mirror of lib/sanitise) ────────────────────────
  // The repo-wide rule is "no em-dashes anywhere". The server applies the
  // same sanitisation on submit, but doing it client-side keeps the UI
  // honest as you type (paste a doc with em-dashes, see them replaced).
  function sanitiseEmDashes(s){
    if (s == null) return s;
    return String(s)
      .replace(/—/g, ', ')   // em-dash
      .replace(/–/g, ' to ') // en-dash
      .replace(/ {2,}/g, ' ');
  }

  // ─── DOM helpers ───────────────────────────────────────────────────────
  const $  = (sel, root) => (root || document).querySelector(sel);
  const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));

  function wordCount(s){
    return String(s || '').trim().split(/\s+/).filter(Boolean).length;
  }
  function ageGroup(age){
    const n = parseInt(age, 10);
    // Every age the form accepts must land in a bracket: a null here hides
    // every Q&A set, so the child sees no questions and says nothing.
    if (n >= 5  && n <= 9)  return 'early';
    if (n >= 10 && n <= 12) return 'mid';
    if (n >= 13 && n <= 17) return 'upper';
    return null;
  }

  // ─── State ─────────────────────────────────────────────────────────────
  const form = $('#intakeForm');
  const guardianForm = $('#guardianForm');
  if (!form || !guardianForm) return;

  // authorPhoto is a single File (one back-of-book portrait); authorArtwork is
  // an array , a child may share several drawings / illustrations for one story.
  const fileBlobs = { authorPhoto: null, authorArtwork: [], storyFile: null };
  const MAX_ARTWORK = 8;
  const MAX_FILE_BYTES = 15 * 1024 * 1024;
  // Which documents ingest.js can actually parse, mirrored from the editor
  // repo's lib/story-file-types.js and functions/api/submit.js. Match on the
  // EXTENSION first and the MIME type only as a fallback, never MIME alone:
  // Windows sends application/octet-stream for a .docx and .md usually
  // arrives with an empty type, so a MIME-only gate refuses real manuscripts.
  const STORY_FILE_EXTS = ['docx', 'pdf', 'txt', 'md'];
  const STORY_FILE_MIME = {
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
    'application/pdf': 'pdf',
    'text/plain': 'txt',
    'text/markdown': 'md',
    'text/x-markdown': 'md',
  };
  // The near-misses a family will actually attach. Each names the fix: a
  // refusal a parent cannot act on is a story we never receive.
  const UNSUPPORTED_STORY_FORMATS = {
    doc:   "that is Word's old .doc format. Open it and choose File, then Save As, then Word Document (.docx)",
    pages: 'that is an Apple Pages file. Open it and choose File, then Export To, then Word (.docx)',
    odt:   'that is an OpenDocument file. Open it and choose File, then Save As, then Word Document (.docx)',
    rtf:   'that is a Rich Text file. Open it and choose File, then Save As, then Word Document (.docx)',
    gdoc:  'that is a Google Docs shortcut, not the document. In Google Docs choose File, then Download, then Microsoft Word (.docx)',
  };
  function storyExtOf(file){
    const m = /\.([a-z0-9]+)$/i.exec(String((file && file.name) || '').trim());
    const byName = m ? m[1].toLowerCase() : '';
    if (STORY_FILE_EXTS.indexOf(byName) !== -1) return byName;
    return STORY_FILE_MIME[String((file && file.type) || '').toLowerCase().split(';')[0].trim()] || '';
  }
  function storyFileRejection(file){
    if (storyExtOf(file)) return null;
    const m = /\.([a-z0-9]+)$/i.exec(String((file && file.name) || '').trim());
    const known = UNSUPPORTED_STORY_FORMATS[m ? m[1].toLowerCase() : ''];
    return known
      ? 'We cannot read that story file: ' + known + ', then attach it again.'
      : 'The story file needs to be a .docx, .pdf, .txt or .md document.';
  }
  // submit-errors.js, loaded before this file. It only improves messages, so
  // the form must work without it: on a weak connection one script can fail
  // alone. The stand-in accepts any photo and leaves the judging to the server.
  const ERR = window.BUKMUK_ERRORS || {
    imageExtOf: () => 'jpg', imageRejection: () => null,
    reasonFrom: () => '', unreadable: async () => [], unreadableText: () => '',
  };
  let saveTimer = null;
  let submitted = false;

  // ─── Hidden fields from query string ───────────────────────────────────
  // Bukmuk's intake links are personalised per channel/cohort via query params:
  // ?book=monsoon-2026&channel=tally-twitter&cohort=delhi-school&facilitator=meera
  const params = new URLSearchParams(window.location.search);
  const hidden = {
    book:        params.get('book')        || '',
    channel:     params.get('channel')     || 'cf-pages',
    cohort:      params.get('cohort')      || '',
    facilitator: params.get('facilitator') || '',
  };

  // Workshop access code , pre-fill the visible field from a ?code= link so a
  // parent who clicks the facilitator's link never has to type it. They can
  // also type it by hand. Validated server-side against WORKSHOP_CODES.
  const codeParam = params.get('code') || params.get('workshopCode') || '';
  if (codeParam) {
    const codeEl = form.elements['workshopCode'];
    if (codeEl) codeEl.value = codeParam;
  }

  // ─── Autosave (text only, never file blobs) ────────────────────────────
  function snapshot(){
    const data = {};
    for (const el of $$('input, textarea', form)){
      if (el.type === 'file') continue;
      if (el.name === 'website') continue; // honeypot
      if (el.type === 'radio' || el.type === 'checkbox'){
        if (el.checked) data[el.name] = el.value || true;
      } else {
        if (el.value) data[el.name] = el.value;
      }
    }
    for (const el of $$('input, textarea', guardianForm)){
      if (el.name === 'website') continue;
      if (el.type === 'radio' || el.type === 'checkbox'){
        if (el.checked) data[el.name] = el.value || true;
      } else {
        if (el.value) data[el.name] = el.value;
      }
    }
    return data;
  }

  function restore(){
    let saved = null;
    try { saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null'); }
    catch { return; }
    if (!saved) return;
    for (const [name, value] of Object.entries(saved)){
      const els = $$(`[name="${CSS.escape(name)}"]`);
      if (!els.length) continue;
      if (els[0].type === 'radio'){
        for (const r of els) r.checked = (r.value === value);
      } else if (els[0].type === 'checkbox'){
        for (const c of els) c.checked = Boolean(value);
      } else {
        els[0].value = value;
      }
    }
    onAgeChange();
    onCreditAsChange();
    onStoryChange();
    updateProgress();
    syncRadioCards();
  }

  function persist(){
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(snapshot())); }
    catch {}
  }

  function scheduleSave(){
    if (submitted) return;
    setSaveTag('saving', 'Saving…');
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      persist();
      setSaveTag('saved', 'Saved , you can close and come back');
      updateProgress();
    }, SAVE_DEBOUNCE_MS);
  }

  function setSaveTag(state, text){
    for (const el of $$('.save-tag')){
      el.classList.remove('saving', 'error');
      if (state === 'saving') el.classList.add('saving');
      if (state === 'error')  el.classList.add('error');
      el.textContent = text;
      // re-add the colour dot via ::before (textContent doesn't kill it)
    }
  }

  // ─── Em-dash live sanitisation on text fields ──────────────────────────
  for (const el of $$('input[type=text], input[type=email], input[type=tel], textarea')){
    el.addEventListener('input', () => {
      const cleaned = sanitiseEmDashes(el.value);
      if (cleaned !== el.value){
        const pos = el.selectionStart;
        el.value = cleaned;
        try { el.setSelectionRange(pos, pos); } catch {}
      }
    });
  }

  // ─── Age → Q&A bracket switching ───────────────────────────────────────
  const qaSets = $$('.qa-set');
  const qaPlaceholder = $('#qaPlaceholder');
  function onAgeChange(){
    const age = (form.elements['authorAge'] || []).value
      || ($$('input[name=authorAge]:checked')[0] && $$('input[name=authorAge]:checked')[0].value);
    const bracket = ageGroup(age);
    for (const set of qaSets){
      set.hidden = (set.dataset.bracket !== bracket);
    }
    if (qaPlaceholder) qaPlaceholder.hidden = Boolean(bracket);
  }

  // ─── creditAs → conditionally reveal pen name ──────────────────────────
  const penWrap = $('#penNameWrap');
  function onCreditAsChange(){
    const v = ($$('input[name=creditAs]:checked')[0] || {}).value;
    if (!penWrap) return;
    penWrap.classList.toggle('is-open', v === 'pen');
    const pen = $('#penName');
    if (pen) pen.required = (v === 'pen');
  }

  // ─── Story word counter ────────────────────────────────────────────────
  const storyEl = $('#story');
  const storyCounter = $('#storyCounter');
  const storyCount = $('#storyCount');
  function onStoryChange(){
    if (!storyEl) return;
    const n = wordCount(storyEl.value);
    if (storyCount) storyCount.textContent = String(n);
    if (storyCounter) storyCounter.classList.toggle('ok', n >= MIN_STORY_WORDS);
  }

  // ─── Live preview for "How should we name you?" credit options ─────────
  // The radio sub-labels show how the author's name will appear in print
  // for each option. Originally these were hardcoded "Ananya Sharma" etc.,
  // which felt like the form was already filled in with someone else's
  // data. Now they update live from authorName / authorAge / authorLocation.
  function onCreditExamplesChange(){
    const name = (form.elements.authorName?.value || '').trim();
    const ageEl = $$('input[name=authorAge]:checked')[0];
    const age   = ageEl ? ageEl.value : '';
    const loc   = (form.elements.authorLocation?.value || '').trim();
    const first = name.split(/\s+/)[0] || '';

    const set = (key, text) => {
      const el = document.querySelector(`[data-credit-example="${key}"]`);
      if (el) el.textContent = text;
    };
    set('full',           name  || 'e.g. Ananya Sharma');
    set('first-only',     first || 'e.g. Ananya');
    // Comma-join only the parts the user has actually entered yet
    const parts = [first || 'e.g. Ananya', age || '11', loc || 'Delhi'];
    const usingPlaceholders = !first || !age || !loc;
    set('first-age-city', (usingPlaceholders ? 'e.g. ' : '') + [first || 'Ananya', age || '11', loc || 'Delhi'].join(', '));
  }

  // ─── Visually mark the chosen radio card ───────────────────────────────
  function syncRadioCards(){
    for (const group of $$('.radios')){
      for (const lbl of $$('label', group)){
        const inp = $('input[type=radio]', lbl);
        lbl.classList.toggle('is-checked', !!(inp && inp.checked));
      }
    }
  }

  // ─── File dropzones ────────────────────────────────────────────────────
  function attachDropzone(dropEl, inputEl, slot, opts){
    opts = opts || {};
    const copy = $('[data-copy]', dropEl);
    const original = copy ? copy.innerHTML : '';

    function show(file){
      fileBlobs[slot] = file;
      dropEl.classList.add('has-file');
      const kb = Math.round(file.size / 1024);
      copy.innerHTML =
        `<b>${escapeHtml(file.name)}</b>` +
        `<span class="meta">${(kb > 1024 ? (kb/1024).toFixed(1) + ' MB' : kb + ' KB')} &nbsp;·&nbsp; ${escapeHtml(opts.typeLabel ? opts.typeLabel(file) : (file.type || 'image'))}</span>`;
      // Add remove button if not already there
      if (!dropEl.querySelector('.remove')){
        const btn = document.createElement('button');
        btn.type = 'button'; btn.className = 'remove'; btn.textContent = 'Remove';
        btn.addEventListener('click', (e) => { e.preventDefault(); reset(); });
        dropEl.appendChild(btn);
      }
    }
    function reset(){
      fileBlobs[slot] = null;
      inputEl.value = '';
      dropEl.classList.remove('has-file');
      if (copy) copy.innerHTML = original;
      const btn = dropEl.querySelector('.remove');
      if (btn) btn.remove();
    }
    inputEl.addEventListener('change', () => {
      const f = inputEl.files && inputEl.files[0];
      if (!f) return reset();
      if (f.size > MAX_FILE_BYTES){
        alert((opts.label || 'Photo') + ' is over 15 MB. Please pick a smaller file.');
        return reset();
      }
      // A document nothing downstream can read is refused HERE, with the fix
      // named, rather than accepted now and bounced by the server after the
      // family has filled in the rest of the form.
      const bad = opts.reject ? opts.reject(f) : null;
      if (bad){ alert(bad); return reset(); }
      show(f);
    });
    // drag visuals
    ['dragenter','dragover'].forEach(evt =>
      dropEl.addEventListener(evt, e => { e.preventDefault(); dropEl.classList.add('drag-over'); }));
    ['dragleave','drop'].forEach(evt =>
      dropEl.addEventListener(evt, e => { dropEl.classList.remove('drag-over'); }));
  }

  // Multi-file dropzone: accumulates several drawings into fileBlobs[slot]
  // (an array), rendering a removable row per file. Selecting / dropping more
  // files ADDS to the set (native inputs replace, so we merge + reset the input
  // after each change). Enforces per-file size, type whitelist, and a max count.
  function attachMultiDropzone(dropEl, inputEl, listEl, slot){
    const copy = $('[data-copy]', dropEl);
    const original = copy ? copy.innerHTML : '';
    const objectUrls = new Map(); // File -> object URL, so we can revoke on remove

    function sameFile(a, b){
      return a.name === b.name && a.size === b.size && a.lastModified === b.lastModified;
    }

    function render(){
      const files = fileBlobs[slot];
      // Summary line on the dropzone itself.
      if (files.length){
        dropEl.classList.add('has-file');
        const n = files.length;
        copy.innerHTML =
          `<b>${n} drawing${n > 1 ? 's' : ''} added</b>` +
          `<span class="meta">${n < MAX_ARTWORK ? 'Tap to add more' : 'Maximum reached'} &nbsp;·&nbsp; JPG / PNG / WEBP, up to 15 MB each</span>`;
      } else {
        dropEl.classList.remove('has-file');
        if (copy) copy.innerHTML = original;
      }
      // The removable rows.
      listEl.innerHTML = '';
      listEl.hidden = files.length === 0;
      files.forEach((f, i) => {
        const li = document.createElement('li');
        let url = objectUrls.get(f);
        if (!url){ url = URL.createObjectURL(f); objectUrls.set(f, url); }
        const kb = Math.round(f.size / 1024);
        const size = kb > 1024 ? (kb / 1024).toFixed(1) + ' MB' : kb + ' KB';
        const img = document.createElement('img');
        img.className = 'thumb'; img.src = url; img.alt = '';
        const name = document.createElement('div');
        name.className = 'fname';
        name.innerHTML = `${escapeHtml(f.name)}<span class="fsize">${size}</span>`;
        const btn = document.createElement('button');
        btn.type = 'button'; btn.className = 'remove'; btn.textContent = 'Remove';
        btn.addEventListener('click', (e) => { e.preventDefault(); removeAt(i); });
        li.appendChild(img); li.appendChild(name); li.appendChild(btn);
        listEl.appendChild(li);
      });
    }

    function removeAt(i){
      const f = fileBlobs[slot][i];
      if (f && objectUrls.has(f)){ URL.revokeObjectURL(objectUrls.get(f)); objectUrls.delete(f); }
      fileBlobs[slot].splice(i, 1);
      render();
    }

    function addFiles(fileList){
      const incoming = Array.from(fileList || []);
      let rejectedType = 0, rejectedSize = 0, overflow = 0;
      for (const f of incoming){
        if (!ERR.imageExtOf(f)){ rejectedType++; continue; }
        if (f.size > MAX_FILE_BYTES){ rejectedSize++; continue; }
        if (fileBlobs[slot].some(g => sameFile(g, f))) continue; // dedup
        if (fileBlobs[slot].length >= MAX_ARTWORK){ overflow++; continue; }
        fileBlobs[slot].push(f);
      }
      render();
      const msgs = [];
      if (rejectedType) msgs.push(`${rejectedType} skipped (only JPG, PNG, or WEBP)`);
      if (rejectedSize) msgs.push(`${rejectedSize} skipped (over 15 MB)`);
      if (overflow)     msgs.push(`${overflow} skipped (up to ${MAX_ARTWORK} drawings)`);
      if (msgs.length) alert(msgs.join('\n'));
    }

    inputEl.addEventListener('change', () => {
      addFiles(inputEl.files);
      inputEl.value = ''; // let the same file be re-picked, and keep native drop additive
    });
    // drag visuals (the native drop lands on the overlaid file input → change)
    ['dragenter','dragover'].forEach(evt =>
      dropEl.addEventListener(evt, e => { e.preventDefault(); dropEl.classList.add('drag-over'); }));
    ['dragleave','drop'].forEach(evt =>
      dropEl.addEventListener(evt, () => { dropEl.classList.remove('drag-over'); }));
  }

  attachDropzone($('#authorPhotoDrop'), $('#authorPhoto'), 'authorPhoto', { reject: ERR.imageRejection });

  // The story's second carrier. Same dropzone, different accept list, and a
  // refusal that tells the family how to produce a file we can read.
  attachDropzone($('#storyFileDrop'), $('#storyFile'), 'storyFile', {
    label: 'The story file',
    reject: storyFileRejection,
    typeLabel: (f) => (storyExtOf(f) || 'document').toUpperCase(),
  });
  // Attaching the manuscript answers the "paste your story" requirement, so
  // clear its error and let the progress bar move; leaving the field lit red
  // after a successful upload reads as the upload not having worked.
  if ($('#storyFile')) $('#storyFile').addEventListener('change', () => {
    const fieldEl = $('#story') && $('#story').closest('.field');
    if (fieldEl && fileBlobs.storyFile) fieldEl.classList.remove('error');
    updateProgress();
  });
  attachMultiDropzone($('#authorArtworkDrop'), $('#authorArtwork'), $('#authorArtworkList'), 'authorArtwork');

  function escapeHtml(s){
    return String(s).replace(/[&<>"']/g, c => (
      { '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]
    ));
  }

  // ─── Progress bar (% of required fields filled) ────────────────────────
  function updateProgress(){
    const req = $$('[data-required]');
    let filled = 0;
    for (const f of req){
      const inp = $('input, textarea, select', f);
      if (!inp) continue;
      if (inp.type === 'radio'){
        const name = inp.name;
        const any = $$(`input[name="${CSS.escape(name)}"]:checked`).length > 0;
        if (any) filled++;
      } else if (inp.type === 'checkbox'){
        if (inp.checked) filled++;
      } else if (f.getAttribute('data-required-group') === 'story'){
        // One requirement, two carriers: pasted text OR an attached document.
        if (String(inp.value || '').trim() || fileBlobs.storyFile) filled++;
      } else {
        if (String(inp.value || '').trim()) filled++;
      }
    }
    // also count guardian required consents (they're checkboxes, not data-required)
    const consents = ['consentPublish', 'agreementAccepted'];
    const consentReq = consents.length;
    const consentFilled = consents.filter(n => {
      const el = guardianForm.elements[n]; return el && el.checked;
    }).length;
    // story word floor counts as a unit if filled
    const totalReq = req.length + consentReq;
    const totalFilled = filled + consentFilled;
    const pct = totalReq ? Math.round((totalFilled / totalReq) * 100) : 0;
    const fill = $('#progressFill');
    if (fill) fill.style.width = pct + '%';
  }

  // ─── Wire up listeners ────────────────────────────────────────────────
  form.addEventListener('input',  () => { scheduleSave(); onStoryChange(); onCreditExamplesChange(); syncRadioCards(); });
  form.addEventListener('change', () => { scheduleSave(); onAgeChange(); onCreditAsChange(); onCreditExamplesChange(); syncRadioCards(); });
  guardianForm.addEventListener('input',  scheduleSave);
  guardianForm.addEventListener('change', () => { scheduleSave(); syncRadioCards(); });

  // Hide the "scroll the box" hint once the agreement's terms have been read
  // to the end (the same behaviour as consent.js). The list is filled by
  // consent-clauses.js on DOMContentLoaded, after this deferred script runs,
  // so the check is repeated once the terms are in.
  const termsBox = $('.terms', guardianForm);
  const scrollHint = $('#scrollHint');
  if (termsBox && scrollHint){
    const checkScrolled = () => {
      const atEnd = termsBox.scrollTop + termsBox.clientHeight >= termsBox.scrollHeight - 24;
      const noScroll = termsBox.scrollHeight <= termsBox.clientHeight + 4;
      scrollHint.style.visibility = (atEnd || noScroll) ? 'hidden' : 'visible';
    };
    termsBox.addEventListener('scroll', checkScrolled);
    window.addEventListener('resize', checkScrolled);
    document.addEventListener('DOMContentLoaded', checkScrolled);
    window.addEventListener('load', checkScrolled);
    checkScrolled();
  }

  // Restore from localStorage on load
  restore();
  onAgeChange();
  onStoryChange();
  onCreditExamplesChange();
  syncRadioCards();
  updateProgress();

  // Start button on welcome card just scrolls into the form
  const startBtn = $('#startBtn');
  if (startBtn) startBtn.addEventListener('click', () => {
    document.getElementById('start').scrollIntoView({ behavior: 'smooth', block: 'start' });
  });
  const topBtn = $('#topBtn');
  if (topBtn) topBtn.addEventListener('click', () => window.scrollTo({ top: 0, behavior: 'smooth' }));

  // Default consent date to today if empty
  const dateEl = $('#consentDate');
  if (dateEl && !dateEl.value){
    const t = new Date();
    dateEl.value = t.toISOString().slice(0, 10);
  }

  // ─── Validation ────────────────────────────────────────────────────────
  function validate(){
    const errors = [];
    const marked = [];   // what to point the parent at (form-attention.js)
    const notes = [];    // problems with no field to point at, said in words
    let firstBadEl = null;

    function flag(fieldEl, msg){
      if (!fieldEl) return;
      fieldEl.classList.add('error');
      marked.push(fieldEl);
      errors.push(msg);
      if (!firstBadEl){
        const inp = $('input, textarea', fieldEl);
        firstBadEl = inp || fieldEl;
      }
    }
    function ok(fieldEl){ if (fieldEl) fieldEl.classList.remove('error'); }

    // Clear previous errors
    for (const f of $$('.field.error, .consent label.error')) f.classList.remove('error');

    // Required text-ish fields (matches REQUIRED_STR in import-submissions.js)
    // 'story' is checked separately below: it has two carriers and needs one.
    const reqText = ['authorName','authorLocation','authorBio','storyTitle','inspiration'];
    for (const name of reqText){
      const el = form.elements[name];
      const fieldEl = el && el.closest('.field');
      const v = (el && el.value || '').trim();
      if (!v) flag(fieldEl, `${name} required`);
      else ok(fieldEl);
    }

    // Workshop access code (gate token; not an import field, validated here for
    // a clean inline error and again on the server against WORKSHOP_CODES).
    {
      const el = form.elements['workshopCode'];
      const fieldEl = el && el.closest('.field');
      if (el && !el.value.trim()) flag(fieldEl, 'workshop code required');
      else if (fieldEl) ok(fieldEl);
    }

    // Age
    const ageEl = $$('input[name=authorAge]:checked')[0];
    const ageField = $('[data-required] .agewheel') && $('[data-required] .agewheel').closest('.field');
    if (!ageEl){ flag(ageField, 'authorAge required'); }
    else if (parseInt(ageEl.value, 10) < 5 || parseInt(ageEl.value, 10) > 17){
      flag(ageField, 'authorAge must be 5-17');
    } else ok(ageField);

    // Story word count
    // The story arrives pasted OR as a document, and needs exactly one of the
    // two. Requiring the textarea would bounce every family who uploaded.
    {
      const el = form.elements['story'];
      const fieldEl = el && el.closest('.field');
      const typed = (el && el.value || '').trim();
      if (!typed && !fileBlobs.storyFile) flag(fieldEl, 'story required (paste it, or attach a file)');
      else ok(fieldEl);
    }
    // The 30-word floor catches an empty textarea. It says nothing about a
    // document nobody has parsed yet, so an upload is exempt from it.
    if (storyEl && !fileBlobs.storyFile && wordCount(storyEl.value) < MIN_STORY_WORDS){
      flag(storyEl.closest('.field'), `story too short (< ${MIN_STORY_WORDS} words)`);
    }

    // creditAs + penName
    const creditEl = $$('input[name=creditAs]:checked')[0];
    const creditField = $$('input[name=creditAs]')[0] && $$('input[name=creditAs]')[0].closest('.field');
    if (!creditEl){ flag(creditField, 'creditAs required'); }
    else { ok(creditField); }
    if (creditEl && creditEl.value === 'pen'){
      const pen = $('#penName');
      const v = (pen && pen.value || '').trim();
      if (!v) flag(pen.closest('.field'), 'pen name required');
      else ok(pen.closest('.field'));
    }

    // childAssent
    const assentEl = $$('input[name=childAssent]:checked')[0];
    const assentField = $$('input[name=childAssent]')[0] && $$('input[name=childAssent]')[0].closest('.field');
    if (!assentEl){ flag(assentField, 'childAssent required'); }
    else if (assentEl.value === 'No'){
      flag(assentField, 'child did not assent (No)');
    } else ok(assentField);

    // Guardian required text + email
    const reqGuardian = ['guardianName','guardianRelation','guardianEmail','guardianPhone','guardianSignature','consentDate'];
    for (const name of reqGuardian){
      const el = guardianForm.elements[name];
      const fieldEl = el && el.closest('.field');
      const v = (el && el.value || '').trim();
      if (!v) flag(fieldEl, `${name} required`);
      else ok(fieldEl);
    }
    const emailEl = guardianForm.elements['guardianEmail'];
    if (emailEl && emailEl.value && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(emailEl.value)){
      flag(emailEl.closest('.field'), 'email looks invalid');
    }

    // Required consents (only consentPublish; consentVoice retired 2026-05-22).
    // Use a FRESH document.querySelector instead of guardianForm.elements[name]:
    // Cloudflare auto-inserts an obfuscated email link inside §IX's lede
    // paragraph (right above this form), and `email-decode.min.js` runs on
    // every page load. We could not pin down a precise mechanism, but in
    // practice the live closure's `guardianForm.elements['consentPublish']`
    // intermittently returns a stale/falsy reference at validate-time even
    // though `document.querySelector('input[name=consentPublish]')` returns
    // the live checked element. Fresh querySelector is the immune path.
    // (Verified 2026-05-22: same bug observed at every UI submit.)
    // agreementAccepted joined 2026-09-11, same fresh-querySelector path.
    for (const name of ['consentPublish', 'agreementAccepted']){
      const el = document.querySelector(`input[name="${name}"]`);
      if (!el){
        errors.push(`${name} missing from the page`);
        notes.push('Part of this page did not load. Please reload it; your typed answers are kept.');
        continue;
      }
      if (!el.checked){
        // A tickbox row is not a .field, so it is marked by its row. Until
        // 2026-09-11 this looked for a .field, found none, marked nothing, and
        // the parent was told to look for fields "marked above" that were not.
        const row = window.BUKMUK_ATTENTION ? window.BUKMUK_ATTENTION.holderOf(el) : el.closest('label');
        flag(row, `${name} not ticked`);
      }
    }
    // The agreement's terms come from consent-clauses.js. If that file did not
    // load, the guardian was shown a tick with no terms under it, and a tick on
    // terms nobody saw is not an acceptance. Refuse rather than send it.
    if (!window.BUKMUK_CONSENT){
      errors.push('agreement terms did not load; reload the page');
      notes.push('The agreement did not load properly. Please reload the page; your typed answers are kept, but any files will need attaching again.');
    }

    return { ok: errors.length === 0, errors, firstBadEl, marked, notes };
  }

  // ─── Build the Tally-compatible payload ────────────────────────────────
  // Shape: { data: { fields: [{ label, value }, ...] } }
  // import-submissions.js / flattenSubmissions() handles this exact shape.
  function buildPayload(){
    const fields = [];
    function add(key, value){
      if (value == null || value === '') return;
      fields.push({ label: LABELS[key], key, value: sanitiseEmDashes(String(value)) });
    }

    // text + radios from form
    for (const key of [
      'authorName','authorLocation','authorBio','storyTitle','story',
      'languageNote','inspiration','behindTheStory',
      'qa_early_1','qa_early_2','qa_early_3',
      'qa_mid_1','qa_mid_2','qa_mid_3','qa_mid_4',
      'qa_up_1','qa_up_2','qa_up_3','qa_up_4',
      'funFavouriteWord','funHobby','funAdvice','funFavouriteBook','funThemeSong','funRandomFact',
      'artworkCaption','dedication','acknowledgements','editorNote','penName',
    ]){
      const el = form.elements[key];
      if (el && el.value) add(key, el.value);
    }
    // authorAge as integer string
    const ageEl = $$('input[name=authorAge]:checked')[0];
    if (ageEl) add('authorAge', ageEl.value);
    // hasChapters
    const chaptersEl = $$('input[name=hasChapters]:checked')[0];
    if (chaptersEl) add('hasChapters', chaptersEl.value);
    // creditAs , send long-form text so importer's substring match works
    const credit = $$('input[name=creditAs]:checked')[0];
    if (credit) add('creditAs', CREDIT_AS_LABEL[credit.value] || credit.value);
    // childAssent
    const assent = $$('input[name=childAssent]:checked')[0];
    if (assent) add('childAssent', assent.value);

    // guardian
    for (const key of ['guardianName','guardianRelation','guardianEmail','guardianPhone',
                       'guardianSignature','consentDate']){
      const el = guardianForm.elements[key];
      if (el && el.value) add(key, el.value);
    }
    // consent checkboxes , emit the long label text when ticked (mirrors
    // how a real Tally export reads them; the importer's isChecked() does
    // the heavy lifting either way). consentVoice retired 2026-05-22.
    for (const key of ['consentPublish','consentPhoto','consentLocation','consentPromo']){
      const el = guardianForm.elements[key];
      if (el && el.checked) add(key, LABELS[key]);
    }

    // The Young Author Agreement (2026-09-11), the same fields consent.js
    // sends. Fresh querySelector for the tick, for the reason given in
    // validate(). The version and the summary go with every submission from
    // this page, ticked or not: the server reads agreementVersion as "this
    // page showed the agreement" and then requires the tick. The summary is
    // the text the page rendered, stored verbatim, because a pointer to
    // wording we can edit later is not evidence of what was on screen.
    const agreeEl = document.querySelector('input[name="agreementAccepted"]');
    if (agreeEl && agreeEl.checked) add('agreementAccepted', LABELS.agreementAccepted);
    const CLAUSES = window.BUKMUK_CONSENT;
    if (CLAUSES){
      add('agreementVersion', CLAUSES.AGREEMENT_VERSION);
      add('agreementSummary', CLAUSES.summaryText());
      add('agreementUrl', CLAUSES.AGREEMENT_URL);
    }

    // hidden fields (book, channel, cohort, facilitator)
    for (const [k, v] of Object.entries(hidden)) if (v) add(k, v);

    // workshop access code (gate token; not a mapped import field, so push it
    // directly with a literal label rather than via LABELS).
    const codeEl = form.elements['workshopCode'];
    if (codeEl && codeEl.value) {
      fields.push({ label: 'Workshop code', key: 'workshopCode', value: sanitiseEmDashes(String(codeEl.value).trim()) });
    }

    return { data: { fields }, _client: { submittedAt: new Date().toISOString() } };
  }

  // ─── Submit ────────────────────────────────────────────────────────────
  guardianForm.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const submitBtn = $('#submitBtn');
    const submitError = $('#submitError');
    submitError.textContent = '';
    submitError.style.color = '';

    // honeypot trip , silently succeed (bots see "ok", real submission isn't sent)
    const hp = form.elements['website'];
    if (hp && hp.value){
      // pretend success without sending
      showThankyou('hp-' + Math.random().toString(36).slice(2, 8));
      return;
    }

    const v = validate();
    if (!v.ok){
      // Mark, name and scroll to what needs attention (form-attention.js),
      // rather than telling a parent to find "the fields marked above".
      const ATT = window.BUKMUK_ATTENTION;
      if (ATT){
        ATT.report({ holders: v.marked, notes: v.notes, errorEl: submitError });
      } else {
        submitError.textContent = 'Some things need a second look , see the fields marked above.';
        submitError.scrollIntoView({ behavior: 'smooth', block: 'center' });
        if (v.firstBadEl) try { v.firstBadEl.focus({ preventScroll: false }); } catch {}
      }
      return;
    }

    submitBtn.setAttribute('aria-busy', 'true');
    submitBtn.textContent = 'Sending…';

    // Live counter on the button so users on slow networks see "Sending… 4s"
    // rather than a static "Sending…" that looks frozen.
    const startedAt = Date.now();
    const counterTimer = setInterval(() => {
      const secs = Math.floor((Date.now() - startedAt) / 1000);
      submitBtn.textContent = secs > 0 ? `Sending… ${secs}s` : 'Sending…';
    }, 500);

    // Hard timeout (45s) so a network or browser hang doesn't strand the user.
    // 45s is generous , our function responds in 1-3s typically even with
    // a 250KB photo. Anything past 45s is a genuine failure worth surfacing.
    const controller = new AbortController();
    const timeoutTimer = setTimeout(() => controller.abort(), 45_000);

    const log = (...a) => { try { console.log('[bukmuk-intake]', ...a); } catch {} };

    try {
      log('build payload');
      // Rebuild the body per attempt , parents submit from phones on flaky
      // mobile links, so a dropped connection or a brief edge 5xx is common.
      // Retrying a few times with backoff (all INSIDE the 45s budget) swallows
      // those blips silently instead of showing the scary "couldn't send"
      // message for what is almost always transient. We retry ONLY network
      // errors and 5xx , never a success, a 403 (bad workshop code) or a 4xx
      // (validation), and never after the 45s abort fires.
      const buildBody = () => {
        const payload = buildPayload();
        const b = new FormData();
        b.append('payload', JSON.stringify(payload));
        if (fileBlobs.authorPhoto) b.append('authorPhoto', fileBlobs.authorPhoto);
        // The manuscript, when the family uploaded one. The filename is preserved:
        // its extension is what tells the server which parser the story needs.
        if (fileBlobs.storyFile) b.append('storyFile', fileBlobs.storyFile, fileBlobs.storyFile.name);
        // Every drawing goes under the SAME field name; the server reads them
        // with form.getAll('authorArtwork'). Filenames are preserved so the
        // editor keeps provenance.
        for (const art of fileBlobs.authorArtwork) b.append('authorArtwork', art, art.name);
        return { b, fields: payload.data.fields.length };
      };
      const sleep = (ms) => new Promise(r => setTimeout(r, ms));
      const MAX_ATTEMPTS = 3;

      let res;
      for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++){
        const { b, fields } = buildBody();
        log('fetch start, attempt', attempt + '/' + MAX_ATTEMPTS, 'fields=', fields, 'photo=', !!fileBlobs.authorPhoto, 'drawings=', fileBlobs.authorArtwork.length);
        try {
          res = await fetch('/api/submit', { method: 'POST', body: b, signal: controller.signal });
        } catch (netErr){
          // The 45s budget elapsed , don't retry; surface as the timeout case.
          if (netErr && netErr.name === 'AbortError') throw netErr;
          // Network-level failure (dropped connection). Retry if we have budget.
          log('network error on attempt', attempt, netErr && netErr.message);
          if (attempt < MAX_ATTEMPTS && !controller.signal.aborted){
            await sleep(700 * attempt);
            if (controller.signal.aborted) throw netErr;
            continue;
          }
          throw netErr;
        }
        log('fetch resolved, attempt', attempt, 'status=', res.status);
        // 5xx = transient server/edge; retry. 2xx and 4xx (incl. 403) break out
        // and are handled below as the final outcome.
        if (res.status >= 500 && attempt < MAX_ATTEMPTS && !controller.signal.aborted){
          await sleep(700 * attempt);
          if (controller.signal.aborted) break;
          continue;
        }
        break;
      }
      if (!res.ok){
        const t = await res.text().catch(() => '');
        // Workshop-code gate (403): show a clear, friendly reason instead of the
        // generic network error, and send them back to the code field.
        if (res.status === 403){
          let reason = '';
          try { reason = (JSON.parse(t).reason) || ''; } catch {}
          const e = new Error(reason === 'missing'
            ? 'Please enter the workshop code your facilitator gave you.'
            : "That workshop code isn't valid. Please check the code your facilitator gave you (or the link they sent).");
          e.userFacing = true;
          throw e;
        }
        const e = new Error(t || `submission failed (${res.status})`);
        e.reason = ERR.reasonFrom(res.status, t);
        throw e;
      }
      const json = await res.json().catch(() => ({}));
      log('json parsed, reference=', json.reference);
      const ref = json.reference || ('BUK-' + Math.random().toString(36).slice(2, 8).toUpperCase());

      clearInterval(counterTimer);
      clearTimeout(timeoutTimer);

      // Wrap showThankyou in try/catch so if it ever throws, the user still
      // sees the success state via a fallback message instead of being
      // stranded on "Sending…".
      try {
        log('showing thank-you');
        showThankyou(ref);
      } catch (uiErr) {
        log('showThankyou threw:', uiErr && uiErr.message);
        // Fallback: at least tell them their story made it through
        submitBtn.removeAttribute('aria-busy');
        submitBtn.textContent = 'Sent ✓';
        submitError.style.color = 'var(--blue, #3744e2)';
        submitError.textContent = `Sent! Your reference is ${ref}. (UI fallback , the success screen failed to render.)`;
      }
    } catch (err){
      clearInterval(counterTimer);
      clearTimeout(timeoutTimer);
      log('submit failed:', err && err.message);
      // The button stays busy until there is a message to show, so nobody
      // presses it again into a silent page.
      const isTimeout = err && err.name === 'AbortError';
      let reason = (err && err.reason) || '';
      if (!reason && !isTimeout && !(err && err.userFacing)){
        const lost = await ERR.unreadable([fileBlobs.authorPhoto, fileBlobs.storyFile, ...fileBlobs.authorArtwork]);
        if (lost.length) reason = ERR.unreadableText(lost);
      }
      submitBtn.removeAttribute('aria-busy');
      submitBtn.textContent = 'Send to Bukmuk →';
      // A clear, user-facing reason (e.g. wrong workshop code) , show it as-is
      // and take them back to the code field so they can fix it.
      if (err && err.userFacing){
        submitError.textContent = err.message;
        submitError.style.color = 'var(--err)';
        const codeEl = form.elements['workshopCode'];
        if (codeEl){
          const f = codeEl.closest('.field'); if (f) f.classList.add('error');
          try { codeEl.focus(); codeEl.scrollIntoView({ behavior: 'smooth', block: 'center' }); } catch {}
        }
        setSaveTag('error', 'Check your workshop code');
        return;
      }
      // Say the real reason when there is one. "Try again" is only for the
      // failures where trying again can work.
      if (reason){
        submitError.textContent = reason + ' Your typed answers are still saved in this browser.';
        submitError.style.color = 'var(--err)';
        setSaveTag('error', 'Not sent; saved locally');
        return;
      }
      submitError.textContent = isTimeout
        ? "Submission is taking longer than usual. Your story is still saved in this browser. Please check your internet and try again, or email helpdesk@bukmuk.com."
        : "Couldn't send right now. Your story is still saved in this browser. Please try again in a minute, or email helpdesk@bukmuk.com.";
      submitError.style.color = 'var(--err)';
      setSaveTag('error', 'Submit failed; saved locally');
    }
  });

  function showThankyou(ref){
    submitted = true;
    // Detach the beforeunload guard immediately — at this point the data is
    // safely persisted to R2, the localStorage copy is about to be cleared,
    // and we never want to prompt the user after a successful submit.
    window.removeEventListener('beforeunload', beforeUnloadGuard);
    persist();          // last save (no-op after submitted=true, kept for symmetry)
    try { localStorage.removeItem(STORAGE_KEY); } catch {}
    document.querySelectorAll('.form-shell, .form-shell-guardian, .welcome-section').forEach(el => el.classList.add('is-submitted'));
    const ty = $('#thankyou');
    if (ty) ty.classList.add('is-shown');
    const refEl = $('#refCode');
    if (refEl) refEl.textContent = ref;
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  // Warn if leaving with unsaved data , prevents accidental tab-closes during
  // the long story textarea. Detached the instant we accept a submission.
  function beforeUnloadGuard(e){
    if (submitted) return;
    if (Object.keys(snapshot()).length === 0) return;
    e.preventDefault();
    e.returnValue = '';
  }
  window.addEventListener('beforeunload', beforeUnloadGuard);

})();
