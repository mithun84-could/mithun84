# Mithun84 — অনলাইনে তোলার নিয়ম

## মোবাইল থেকে (টার্মিনাল লাগবে না)
1. https://dash.cloudflare.com এ ফ্রি অ্যাকাউন্ট খুলে ইমেইল যাচাই করুন।
2. Workers & Pages → Create → Import a repository → GitHub যুক্ত করে `mithun84` বেছে নিন → Deploy।
3. Worker-এর Settings → Variables and Secrets → Add → Type: Secret, নাম `ADMIN_KEY`, মান কমপক্ষে ১২ অক্ষরের পাসওয়ার্ড → Deploy।
4. Turnstile widget তৈরি করে `public/index.html`-এর `data-sitekey` বসান। Worker-এর Settings → Variables and Secrets-এ `TURNSTILE_SECRET_KEY` নামে Secret যোগ করুন। তারপর Deploy করুন।
5. সাইটের `/admin` পেজে রিপোর্ট দেখুন।

পাসওয়ার্ড কখনো GitHub-এ লিখবেন না।

## কম্পিউটার থেকে

একটি কম্পিউটার লাগবে (Windows, Mac বা Linux)।

## ১. প্রস্তুতি
1. https://nodejs.org থেকে Node.js (LTS) ইনস্টল করুন।
2. https://dash.cloudflare.com এ ফ্রি অ্যাকাউন্ট খুলে ইমেইল যাচাই করুন।
3. zip ফাইলটি খুলুন (Extract)।

## ২. অনলাইনে তোলা
`mithun84` ফোল্ডারে টার্মিনাল খুলুন (Windows-এ ফোল্ডারের ঠিকানার ঘরে `cmd` লিখে Enter)। তারপর একটি একটি করে লিখুন:

    npm install
    npx wrangler login
    npx wrangler deploy
    npx wrangler secret put ADMIN_KEY
    npx wrangler secret put TURNSTILE_SECRET_KEY

- `login` দিলে ব্রাউজার খুলবে, Allow চাপুন।
- প্রথমবার workers.dev সাবডোমেইন চাইলে একটি নাম দিন।
- `deploy` শেষে সাইটের ঠিকানা দেখাবে, যেমন `https://mithun84.yourname.workers.dev`
- `ADMIN_KEY`-তে কমপক্ষে ১২ অক্ষরের একটি কঠিন পাসওয়ার্ড দিন।
- Cloudflare Dashboard-এর Turnstile থেকে ফ্রি widget তৈরি করুন; আপনার workers.dev ও custom domain hostname যোগ করুন।
- widget-এর Site Key-টি `public/index.html`-এর `data-sitekey`-তে বসান। Secret Key চাইলে `npx wrangler secret put TURNSTILE_SECRET_KEY`-এ দিন; secret কখনো source code-এ লিখবেন না।
- Site Key বসানোর পর আবার `npx wrangler deploy` চালান।
- দুইটি key ঠিকমতো সেট না থাকলে সাইট নিরাপত্তার জন্য নতুন chat শুরু করতে দেবে না।

## ৩. পরীক্ষা
দুটি আলাদা ব্রাউজারে (বা ফোন ও কম্পিউটারে) সাইট খুলে চ্যাট শুরু করুন।
একই ব্রাউজারের দুটি ট্যাব একে অপরের সাথে মিলবে না।

## ৪. mithun84.com যুক্ত করা
1. ডোমেইনটি কেনা না থাকলে আগে কিনুন (টাকা লাগবে)।
2. Cloudflare ড্যাশবোর্ডে ডোমেইনটি Add করুন (Free প্ল্যান)।
3. যেখান থেকে ডোমেইন কিনেছেন, সেখানে Cloudflare-এর দেওয়া দুটি nameserver বসান।
4. ডোমেইন Active হলে: Workers & Pages → mithun84 → Settings → Domains & Routes → Add → Custom Domain → `mithun84.com`

## ৫. রিপোর্ট দেখা
`আপনার-সাইট/admin` খুলে ADMIN_KEY দিন। রিপোর্ট প্রতিদিন দেখুন।

## নিজের মতো বদলানো
- গালিগালাজ ও অশ্লীল শব্দের তালিকা: `src/filter.js`
- লেখা: `public/index.html`, `public/rules.html`, `public/privacy.html`
- রং: `public/style.css`
- প্রতি ১০ সেকেন্ডে ৫টির বেশি message পাঠানো যাবে না। লিংক, ছবি ও ভিডিও সমর্থিত নয়।
- ২৪ ঘণ্টায় ৩টি আলাদা IP hash থেকে রিপোর্ট এলে device ও IP hash ২৪ ঘণ্টার জন্য auto-ban হয়। বয়সের কথায় ১৮-এর কম ধরা পড়লে device এক বছরের জন্য ban হয়; এটি স্বয়ংক্রিয় ভাষা-ভিত্তিক শনাক্তকরণ, পরিচয় যাচাই নয়।
- যেকোনো বদলের পর আবার `npx wrangler deploy` দিন।

## কম্পিউটারে চালিয়ে দেখা
`.dev.vars` নামে ফাইলে `ADMIN_KEY=আপনার-পাসওয়ার্ড` এবং `TURNSTILE_SECRET_KEY=আপনার-turnstile-secret` লিখে `npm run dev` দিন। local-এর জন্য Cloudflare-এর Turnstile test keys ব্যবহার করুন; live secret কখনো local file-এ commit করবেন না।
