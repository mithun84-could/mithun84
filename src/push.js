// Web Push (VAPID) - বার্তায় কোনো তথ্য পাঠানো হয় না, শুধু ফোনকে জাগানো হয়
const enc = new TextEncoder();
const b64url = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const ALG = { name: 'ECDSA', namedCurve: 'P-256' };

export async function createVapidKeys() {
  const pair = await crypto.subtle.generateKey(ALG, true, ['sign', 'verify']);
  return {
    publicKey: b64url(await crypto.subtle.exportKey('raw', pair.publicKey)),
    privateJwk: await crypto.subtle.exportKey('jwk', pair.privateKey)
  };
}

// শুধু পরিচিত পুশ সার্ভিসের ঠিকানা গ্রহণ করা হয়
export function validEndpoint(value) {
  try {
    const u = new URL(value);
    return value.length < 600 && u.protocol === 'https:' && !u.port &&
      /^(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|([\w-]+\.)*push\.apple\.com|([\w-]+\.)*notify\.windows\.com)$/.test(u.hostname);
  } catch {
    return false;
  }
}

export async function pushRequest(endpoint, keys, subject) {
  const key = await crypto.subtle.importKey('jwk', keys.privateJwk, ALG, false, ['sign']);
  const part = (o) => b64url(enc.encode(JSON.stringify(o)));
  const unsigned = part({ typ: 'JWT', alg: 'ES256' }) + '.' +
    part({ aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: subject });
  const signature = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, enc.encode(unsigned));
  return {
    method: 'POST',
    headers: { Authorization: `vapid t=${unsigned}.${b64url(signature)}, k=${keys.publicKey}`, TTL: '60', Urgency: 'high' }
  };
}
