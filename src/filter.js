export const BLOCKED_WORDS = [
  'fuck', 'fucker', 'fucking', 'motherfucker', 'shit', 'bullshit', 'bitch', 'bastard',
  'asshole', 'whore', 'slut', 'cunt', 'pussy', 'dick', 'cock', 'penis', 'vagina',
  'porn', 'porno', 'nude', 'nudes', 'naked', 'sex', 'sexy', 'sexting', 'horny',
  'boobs', 'tits', 'orgasm', 'masturbate', 'masturbation', 'cum', 'jizz', 'anal',
  'blowjob', 'handjob', 'dickpic',
  'magi', 'maghi', 'magii', 'khanki', 'khankir', 'khankimagi', 'choda', 'chudi', 'chudiya',
  'chudbo', 'chudbi', 'chudna', 'chodna', 'chodbo', 'chodbi', 'bokachoda', 'madarchod',
  'madarchuda', 'maderchod', 'maachoda', 'bainchod', 'baal', 'bal', 'gandu', 'gaand',
  'harami', 'haramjada', 'sala', 'shala', 'nangto', 'nogno', 'jouno',
  'মাগি', 'মাগী', 'খানকি', 'খানকির', 'চোদা', 'চুদি', 'চুদব', 'চুদবো', 'চুদবি',
  'চোদন', 'বোকাচোদা', 'মাদারচোদ', 'মাদারচোদা', 'মাগিচোদা', 'বাইনচোদ', 'বেশ্যা',
  'বাল', 'গান্ডু', 'হারামি', 'হারামজাদা', 'শালা', 'নাংটো', 'নগ্ন', 'নিউড', 'পর্ন',
  'যৌন', 'যৌনতা'
];

const leet = { '0': 'o', '1': 'i', '3': 'e', '4': 'a', '5': 's', '7': 't', '@': 'a', '$': 's' };
const linkPattern = /(?:https?|ftp):\/\/\S+|www\.\S+|(?:^|[\s([{])(?:[\w-]+\.)+[a-z]{2,}(?::\d+)?(?:\/\S*)?(?=$|[\s)\]},!?])/i;

function canonicalize(value) {
  return value.normalize('NFKC').toLowerCase()
    .replace(/[\u200b-\u200f\u2060\ufeff]/g, '')
    .replace(/[013457@$]/g, (character) => leet[character])
    .replace(/[^\p{L}\p{M}\p{N}]/gu, '');
}

function collapseRepeated(value) {
  return [...value].filter((character, index, characters) => character !== characters[index - 1]).join('');
}

const blockedWords = new Set(BLOCKED_WORDS.flatMap((word) => {
  const canonical = canonicalize(word);
  return [canonical, collapseRepeated(canonical)];
}));
const maxBlockedLength = Math.max(...[...blockedWords].map((word) => [...word].length));

export function hasBlockedWord(text) {
  const tokens = text.normalize('NFKC').toLowerCase()
    .replace(/[\u200b-\u200f\u2060\ufeff]/g, '')
    .replace(/[013457@$]/g, (character) => leet[character])
    .split(/[^\p{L}\p{M}\p{N}]+/u)
    .filter(Boolean);

  for (let start = 0; start < tokens.length; start++) {
    let candidate = '';
    for (let end = start; end < tokens.length; end++) {
      candidate += tokens[end];
      if ([...candidate].length > maxBlockedLength) break;
      if (blockedWords.has(candidate) || blockedWords.has(collapseRepeated(candidate))) return true;
    }
  }
  return false;
}

export function hasLink(text) {
  return linkPattern.test(text);
}

export function hideContacts(text) {
  return text
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, '***')
    .replace(/(?:https?:\/\/|www\.)\S+/gi, '***')
    .replace(/\b[\w-]+\.(?:com|net|org|bd|me|io|xyz|info|app|ly|gg)\b(?:\/\S*)?/gi, '***')
    .replace(/(^|\s)@[\w.]{3,}/g, '$1***')
    .replace(/\+?(?:[0-9০-৯][\s\-.()]{0,2}){9,}[0-9০-৯]/g, '***');
}

// This is a moderation signal, not age verification.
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
