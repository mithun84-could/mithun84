# Mithun84 — অনলাইনে তোলার নিয়ম

## মোবাইল থেকে (টার্মিনাল লাগবে না)
1. https://dash.cloudflare.com এ ফ্রি অ্যাকাউন্ট খুলে ইমেইল যাচাই করুন।
2. Workers & Pages → Create → Import a repository → GitHub যুক্ত করে `mithun84` বেছে নিন → Deploy।
3. Worker-এর Settings → Variables and Secrets → Add → Type: Secret, নাম `ADMIN_KEY`, মান কমপক্ষে ১২ অক্ষরের পাসওয়ার্ড → Deploy।
4. সাইটের `/admin` পেজে রিপোর্ট দেখুন।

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

- `login` দিলে ব্রাউজার খুলবে, Allow চাপুন।
- প্রথমবার workers.dev সাবডোমেইন চাইলে একটি নাম দিন।
- `deploy` শেষে সাইটের ঠিকানা দেখাবে, যেমন `https://mithun84.yourname.workers.dev`
- `ADMIN_KEY`-তে কমপক্ষে ১২ অক্ষরের একটি কঠিন পাসওয়ার্ড দিন।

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
- গালির তালিকা: `src/filter.js` (তালিকাটি ছোট, আরও শব্দ যোগ করুন)
- লেখা: `public/index.html`, `public/rules.html`, `public/privacy.html`
- রং: `public/style.css`
- যেকোনো বদলের পর আবার `npx wrangler deploy` দিন।

## কম্পিউটারে চালিয়ে দেখা
`.dev.vars` নামে ফাইলে `ADMIN_KEY=আপনার-পাসওয়ার্ড` লিখে `npm run dev` দিন।
