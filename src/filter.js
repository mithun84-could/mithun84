// শব্দের তালিকা: নিজের প্রয়োজনমতো যোগ বা বাদ দিন (ছোট হাতের অক্ষরে)।
export const BLOCKED_WORDS = [
  'fuck', 'fucker', 'fucking', 'motherfucker', 'bitch', 'whore', 'slut', 'pussy', 'dick',
  'nude', 'nudes', 'magi', 'khanki', 'chudi', 'chudbo', 'bokachoda', 'madarchod', 'bainchod',
  'মাগি', 'মাগী', 'খানকি', 'চুদি', 'চুদব', 'চুদবো', 'বোকাচোদা', 'মাদারচোদ', 'বাইনচোদ', 'বেশ্যা'
];

const blocked = new Set(BLOCKED_WORDS.map((w) => w.normalize('NFC')));

export function hasBlockedWord(text) {
  // শব্দ ভাঙার সময় বাংলা কার-চিহ্ন (\p{M}) শব্দের সাথেই থাকে
  const words = text.normalize('NFC').toLowerCase().split(/[^\p{L}\p{M}\p{N}]+/u);
  return words.some((w) => blocked.has(w));
}

export function hideContacts(text) {
  return text
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, '***')
    .replace(/(?:https?:\/\/|www\.)\S+/gi, '***')
    .replace(/\b[\w-]+\.(?:com|net|org|bd|me|io|xyz|info|app|ly|gg)\b(?:\/\S*)?/gi, '***')
    .replace(/(^|\s)@[\w.]{3,}/g, '$1***')
    .replace(/\+?(?:[0-9০-৯][\s\-.()]{0,2}){9,}[0-9০-৯]/g, '***');
}

// কেউ নিজেকে ১৮ বছরের কম বলছে কিনা (আনুমানিক যাচাই, বয়স প্রমাণ নয়)
export function seemsUnderage(text) {
  const t = text
    .toLowerCase()
    .replace(/[০-৯]/g, (d) => String('০১২৩৪৫৬৭৮৯'.indexOf(d)));
  const age = '(?:[5-9]|1[0-7])';
  const end = '(?![\\d:.]|\\s*(?:taka|tk|টাকা|min|hour|ta\\b|টা|km|din|দিন|bar|বার))';
  return [
    new RegExp(`\\b(?:i am|i'm|im|my age is|amar age|amar boyos|amar boyosh)\\s*(?:is\\s*)?${age}\\b${end}`),
    new RegExp(`আমার বয়স\\s*${age}${end}`),
    new RegExp(`(?:\\bami|আমি|\\bage)\\s*:?\\s*${age}\\s*(?:years?|yrs?|bochor|bosor|বছর)`),
    /(?:\bclass|ক্লাস)\s*(?:[1-9]|10)\s*(?:e|এ)\s*(?:pori|পড়ি)/
  ].some((re) => re.test(t.normalize('NFC')) || re.test(t));
}
