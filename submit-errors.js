/* Bukmuk , say what actually went wrong when a form will not send.
 *
 * Shared by both forms (index.html and consent.html), loaded before their own
 * script. Written 2026-12-30: a parent pressed Send on the story form and got
 * "Couldn't send right now, please try again in a minute". Every refusal except
 * a wrong workshop code produced that same line, although the server had
 * answered with the exact reason. The photo box also accepted types the server
 * refuses (HEIC, or a file the phone gave no type for), so a parent could fill
 * in nine sections and then retry for ever something that could never work.
 *
 * So:
 *   , a photo we cannot use is refused when it is picked, with the way round it
 *   , a refusal from the server is shown in words a parent can act on
 *   , "try again" is only said when trying again can help
 *
 * imageExtOf is mirrored in functions/api/submit.js; a test keeps them equal.
 *
 * House rule: zero em-dashes and en-dashes in anything here.
 */
(function (global) {
  'use strict';

  var HELP = 'WhatsApp us on +91 81302 86286';
  var IMAGE_MIME = { 'image/jpeg': 'jpg', 'image/jpg': 'jpg', 'image/pjpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
  var IMAGE_NAME = { jpg: 'jpg', jpeg: 'jpg', png: 'png', webp: 'webp' };

  // 'jpg' | 'png' | 'webp', or '' when we cannot use it. A real type wins. The
  // file name is read only when the phone gave no type, which some Android
  // file pickers do for an ordinary JPG.
  function imageExtOf(file){
    var type = String((file && file.type) || '').toLowerCase().split(';')[0].trim();
    if (type && type !== 'application/octet-stream') return IMAGE_MIME[type] || '';
    var m = /\.([a-z0-9]+)$/i.exec(String((file && file.name) || '').trim());
    return (m && IMAGE_NAME[m[1].toLowerCase()]) || '';
  }

  function imageRejection(file){
    if (imageExtOf(file)) return null;
    var heic = /hei[cf]/i.test(String((file && file.type) || '') + ' ' + String((file && file.name) || ''));
    return (heic ? 'That photo is in HEIC format, which we cannot open here. ' : 'We cannot open that kind of picture here. ')
      + 'Please choose a JPG or PNG. If you are not sure how, leave it out, send the form, and ' + HELP + ' with the photo.';
  }

  var FIELD_NAMES = {
    authorName: "the author's name", authorLocation: 'the city or town', authorBio: 'the lines about the author',
    storyTitle: "the story's title", inspiration: 'what gave you the idea', guardianName: "the parent or guardian's name",
    guardianRelation: 'your relationship', guardianEmail: 'the email', guardianPhone: 'the phone number',
    guardianSignature: 'the signature', consentDate: 'the date', story: 'the story',
  };

  // One server validation detail, in a parent's words. '' when we have none.
  function detailText(d){
    d = String(d || '');
    var m = /^missing: (\w+)/.exec(d);
    if (m && FIELD_NAMES[m[1]]) return 'Please fill in ' + FIELD_NAMES[m[1]] + '.';
    if (/^story too long/.test(d)) return 'The story box holds up to 10,000 words and this is longer. Please attach the story as a Word file and clear the box.';
    if (/^story too short/.test(d)) return 'The story needs at least 30 words, or attach it as a file.';
    if (/^guardianEmail/.test(d)) return 'Please check the email address.';
    if (/^authorAge/.test(d)) return "Please check the author's age.";
    if (/^creditAs/.test(d)) return 'Please choose how we should name the author.';
    if (/^pen name/.test(d)) return 'Please type the pen name.';
    if (/^consentPublish/.test(d)) return 'Please tick the permission to publish.';
    if (/agreement/i.test(d)) return 'Please tick the box to accept the Young Author Agreement. If you cannot see it, reload the page.';
    if (/assent/i.test(d)) return 'The author needs to say yes to publishing the story.';
    return '';
  }

  // The sentence for a refusal (not a 403, which each page words itself), or
  // '' when it is a fault of ours and trying again may help.
  function reasonFrom(status, body){
    if (status === 413) return 'The photo and files are too big to send together. Please remove one, send the form, and ' + HELP + ' with it.';
    // 408 and 429 are a slow line or a busy server: trying again can work.
    if (status < 400 || status >= 500 || status === 408 || status === 429) return '';
    var j = {};
    try { j = JSON.parse(body) || {}; } catch (e) {}
    var error = String(j.error || '');
    if (error === 'invalid multipart') return '';   // cut off on the way: retry
    if (/must be JPEG/.test(error)){
      var drawing = /^authorArtwork/.test(error);
      return 'We could not open the ' + (drawing ? 'drawing' : 'photo') + ' you attached. Please remove it, or choose a JPG or PNG, and send again. You can also ' + HELP + ' with it.';
    }
    if (/larger than 15 MB/.test(error)) return 'One of the files is over 15 MB. Please choose a smaller one, or remove it and ' + HELP + ' with it.';
    if (/^Too many drawings/.test(error)) return 'Please keep to 8 drawings, and ' + HELP + ' with the rest.';
    if (/^(We cannot read that story file|The story file)/.test(error)) return error;
    var said = [];
    (Array.isArray(j.details) ? j.details : []).forEach(function (d) {
      var t = detailText(d);
      if (t && said.indexOf(t) === -1) said.push(t);
    });
    if (said.length) return said.join(' ');
    return 'We could not accept the form as it is, and sending it again will not help. Please ' + HELP + ' and we will sort it out.';
  }

  // Names of attached files the browser can no longer read. A phone can drop
  // its hold on a picked file (moved, edited, or still in the cloud), and the
  // send then fails exactly like a lost connection.
  function unreadable(files){
    // One byte is enough for a file that changed: the browser checks it is still
    // the one picked before reading any of it. A file that is gone altogether
    // can report size 0, and reading nothing from it succeeds, so size 0 counts
    // as unreadable by itself. FileReader, because older iPhones lack
    // file.arrayBuffer. A slow read counts as readable, so the parent is never
    // left waiting for the message.
    return Promise.all((files || []).filter(Boolean).map(function (f) {
      if (f.size === 0) return f.name || 'a file';
      return new Promise(function (resolve) {
        setTimeout(function () { resolve(null); }, 3000);
        try {
          var r = new FileReader();
          r.onload = function () { resolve(null); };
          r.onerror = function () { resolve(f.name || 'a file'); };
          r.readAsArrayBuffer(f.slice(0, 1));
        } catch (e) { resolve(null); }
      });
    })).then(function (names) { return names.filter(Boolean); });
  }
  function unreadableText(names){
    return 'Your phone can no longer open ' + names.join(', ') + '. Please remove it, choose it again, and send.';
  }

  global.BUKMUK_ERRORS = {
    imageExtOf: imageExtOf, imageRejection: imageRejection,
    reasonFrom: reasonFrom, unreadable: unreadable, unreadableText: unreadableText,
  };
})(typeof window !== 'undefined' ? window : this);
