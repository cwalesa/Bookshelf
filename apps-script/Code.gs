/**
 * Bookshelf photo reader.
 * The bookshelf app sends a photo here; this script asks Gemini to read the
 * book titles and sends back a list. Your Gemini key stays in this script's
 * settings and is never visible to anyone using the app.
 *
 * Setup: Project Settings (gear) > Script Properties > add
 *   GEMINI_API_KEY = your key from aistudio.google.com/apikey
 */

const MODELS = ['gemini-3.6-flash', 'gemini-flash-latest']; // tried in order
const DAILY_LIMIT = 300; // photos per day, so a leaked link can't run up your key

const GENRES = ['Fiction','Mystery & Thriller','Sci-Fi & Fantasy','Romance','Historical Fiction','Horror',
  'Kids & Young Adult','Graphic Novels','Poetry','Biography & Memoir','History','Politics & Society',
  'Science & Nature','Self-Help','Business & Money','Religion & Spirituality','Cooking & Food',
  'Crafts & Hobbies','Sports & Outdoors','Travel','Art & Music','Reference & Education','Other'];

const PROMPT = `You are cataloging a personal home library from a photo. The photo may show book spines on a shelf, a stack of books, or one or more covers.
List every book whose title you can read. For each book give:
- "title": the book's title in normal title case (main title; add the subtitle only if it is clearly printed and short).
- "author": the author's full name as it is commonly known. If the spine shows only a last name or no name and you are confident which book it is, fill in the full name; otherwise use "".
- "genre": exactly one of: ${GENRES.join(' | ')}.
- "unsure": true if any part of the title was hard to read or you are guessing, otherwise false.
Skip anything that is not a book or that you cannot read at all. Do not list the same book twice.`;

function doPost(e) {
  try {
    if (!underDailyLimit_()) return json_({ error: 'busy' });
    const req = JSON.parse(e.postData.contents);
    if (!req.image) return json_({ error: 'no_image' });
    const key = PropertiesService.getScriptProperties().getProperty('GEMINI_API_KEY');
    if (!key) return json_({ error: 'no_key' });

    const payload = {
      contents: [{ parts: [
        { inline_data: { mime_type: req.mime || 'image/jpeg', data: req.image } },
        { text: PROMPT }
      ]}],
      generationConfig: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: 'OBJECT',
          properties: { books: { type: 'ARRAY', items: { type: 'OBJECT', properties: {
            title: { type: 'STRING' }, author: { type: 'STRING' },
            genre: { type: 'STRING', enum: GENRES }, unsure: { type: 'BOOLEAN' }
          }, required: ['title', 'author', 'genre', 'unsure'] } } },
          required: ['books']
        }
      }
    };

    let last = '';
    for (const model of MODELS) {
      const res = UrlFetchApp.fetch(
        'https://generativelanguage.googleapis.com/v1beta/models/' + model + ':generateContent',
        { method: 'post', contentType: 'application/json', headers: { 'x-goog-api-key': key },
          payload: JSON.stringify(payload), muteHttpExceptions: true });
      const code = res.getResponseCode();
      if (code === 429) return json_({ error: 'busy' });
      if (code === 404) { last = 'model ' + model + ' not found'; continue; }
      if (code !== 200) { last = code + ' ' + res.getContentText().slice(0, 300); continue; }
      const data = JSON.parse(res.getContentText());
      const text = data.candidates?.[0]?.content?.parts?.map(p => p.text || '').join('') || '{"books":[]}';
      const out = JSON.parse(text);
      return json_({ books: Array.isArray(out.books) ? out.books : [] });
    }
    console.error(last);
    return json_({ error: 'failed' });
  } catch (err) {
    console.error(err);
    return json_({ error: 'failed' });
  }
}

// Open the /exec link in a browser to check that the script is running.
function doGet() {
  const hasKey = !!PropertiesService.getScriptProperties().getProperty('GEMINI_API_KEY');
  return json_({ ok: true, keySet: hasKey });
}

function underDailyLimit_() {
  const props = PropertiesService.getScriptProperties();
  const today = Utilities.formatDate(new Date(), 'America/Indiana/Indianapolis', 'yyyy-MM-dd');
  const lock = LockService.getScriptLock();
  lock.waitLock(5000);
  try {
    const raw = props.getProperty('USAGE') || '';
    let [day, count] = raw.split('|');
    count = day === today ? Number(count) || 0 : 0;
    if (count >= DAILY_LIMIT) return false;
    props.setProperty('USAGE', today + '|' + (count + 1));
    return true;
  } finally { lock.releaseLock(); }
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
