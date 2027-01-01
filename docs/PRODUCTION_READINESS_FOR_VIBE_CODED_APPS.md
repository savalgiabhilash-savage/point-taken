# Production readiness for vibe-coded apps

Compiled from my knowledge base (saved Instagram, LinkedIn, YouTube and Raindrop posts) on 1 Jan 2027. It draws on the 41 most relevant posts about vibe coding, AI-built apps and shipping to production, out of about 160 related matches. Each point cites its source post, marked [S1], [S2] and so on; the list is at the end.

---

## How to use this (instructions for Claude Code)

You are working on one of my apps. Treat this document as a production-readiness standard. It was compiled from practitioners' posts about apps built with AI that broke, leaked data or drew legal risk after launch.

1. **Audit first, change nothing yet.** Go through every section below against this codebase. For each item, record **Pass / Fail / Partial / Not applicable**, with the file and line or config that proves it. "Not applicable" needs a one-line reason: for example, the app has no file uploads.
2. **Write the report** to `docs/PRODUCTION_AUDIT.md` as a table: item, status, evidence, severity (Critical / High / Medium / Low), and the proposed fix.
3. **Show me the Critical and High items** and wait for my go-ahead before fixing them. Fix in severity order, one commit per area.
4. **Verify every fix.** Prove it works: run the build, the tests or the request that used to fail. Posts in this collection are explicit that an AI saying "done" or "secure" is not proof [S9][S13][S15].
5. **Don't add scope.** If an item needs a new paid service or a big refactor, propose it; don't just do it.
6. Legal items are **not legal advice**. Draft them, then flag them for me to check with a lawyer [S16][S19].

---

## 1. Security (Critical: do this before anything else)

> "I vibe-coded an app and shipped it. Six hours later someone was downloading every user." The cause was an `/api/users` endpoint with `// TODO: auth` [S15]. Another builder was hacked because **users could edit their own usage limits**, even after asking AI to check security [S9].

### 1.1 Check for the 18 common holes [S25]
For each one, find where it could occur in this app and show that it's handled:

| # | Hole | What to check here |
|---|---|---|
| 1 | SQL injection | No string-built SQL. Use parameterised queries, the ORM or Supabase client filters, and `rpc` with typed arguments. |
| 2 | Cross-site scripting | No `dangerouslySetInnerHTML` or unescaped user or AI content. Sanitise any markdown rendering. |
| 3 | Cross-site request forgery | State-changing routes need a POST plus auth, not GET. Check cookie `SameSite` settings. |
| 4 | Server-side request forgery | Any "fetch this URL" feature must block internal and metadata addresses. |
| 5 | Misconfigured CORS | No `Access-Control-Allow-Origin: *` on authenticated endpoints. |
| 6 | Remote code execution | No `eval` or `new Function`, and no shell calls built from user input. |
| 7 | Prompt injection | User text and fetched content must not be able to override system instructions or trigger tool actions (see 8.2). |
| 8 | Session hijacking | Secure, httpOnly cookies; tokens never in URLs or localStorage where avoidable; set session expiry. |
| 9 | Exposed API keys | No secret in client bundles. `NEXT_PUBLIC_*` must never hold a secret. Check git history too. |
| 10 | Unauthenticated endpoints | Every API route and server action checks the session **and** that the caller owns the resource [S15][S27]. |
| 11 | Mass assignment | Never pass request bodies straight to insert or update. Whitelist fields, so users can't send `role: "admin"` or `plan`, `credits` or `limit` [S9][S25]. |
| 12 | Unverified webhooks | Verify Stripe, Razorpay and other webhook signatures, and reject anything unsigned. |
| 13 | Public storage buckets | Storage buckets are private by default, with signed URLs for user files. |
| 14 | No input validation | Validate every input on the server (zod or similar), not only in the form. |
| 15 | No file-upload validation | Check type and size limits, re-check server-side, and never serve uploads as HTML. |
| 16 | Excessive AI agent permissions | AI tools get only the minimum access, with no unreviewed writes or deletes (see 8.2). |
| 17 | Privilege escalation | Role and plan checks happen on the server. Users can't change their own role, plan, usage limits or credits [S9]. |
| 18 | Authentication bypass | There is no route that skips middleware, and no debug or backdoor route in production. |

### 1.2 Check the database and backend rules (for Supabase-style apps)
- **Row-level security is on for every table**, with policies that restrict rows to their owner. Supabase is chosen for "row-level security and one source of truth", so use it [S21].
- The service-role key lives only on the server. The anon key plus RLS must be safe even if someone calls the database directly from the browser.
- Usage, quota and billing columns can't be written by the user, either through RLS or by doing those writes only in server code or trusted functions [S9].

### 1.3 Secrets
- Passwords and keys are "kept in a locked vault, never in the code" [S23]. Hard-coded strings like `password: "admin123"` or `const SECRET = "hunter2"` are exactly what these posts show failing [S23][S27].
- `.env*` files are gitignored, a `.env.example` holds only blank values, and production secrets live in the host's environment settings.

### 1.4 Abuse protection
- **Add rate limits** on login, signup, password reset, AI endpoints and any costly route. The recommended stacks use Upstash Redis for "caching and rate limits" [S1][S21]. Return HTTP 429 when the limit is hit [S11].
- Lock an account after 5 wrong passwords, use HTTPS on every page, and update dependencies monthly [S23].
- Put Cloudflare in front for DNS, bot and DDoS protection: "blocks bad traffic before it reaches the app" [S21].

### 1.5 Keep business logic off the client
- Anything shipped to the browser can be read. One builder's app was cloned overnight by an AI agent that read the build, pricing rules included [S42]. Keep pricing, limits and the valuable logic on the server. Obfuscation is at best a speed bump [S42].

### 1.6 Review security with more than one AI
- The AI that wrote the code is bad at checking it: "I'm not great at checking my own homework" [S15].
- Run an **adversarial review**: ask models to *find holes*, not to confirm the code is secure, and do another round after the fixes [S9].
- Cloudflare has open-sourced a security-audit skill (MIT licence) for coding agents. It maps the app, sends agents after every input, then has a separate agent try to disprove each finding [S15][S27]. **A single run finds about half of what repeated runs find**, so run it more than once and before every launch [S15]. Strix, which tries to exploit the app like an attacker, is another option [S12]. *Check each repo yourself before installing.*
- Add a PR reviewer for a final pass. One builder estimated this whole routine catches about 90% of common issues, and still didn't treat a clean review as proof [S9].

### 1.7 Write the five security documents before real users arrive [S23]
Create `docs/security/` with:
1. **Security rules**: what the app accepts from input, and how secrets are stored.
2. **Login rules**: who signs in, the roles, how long sessions last, and what each role can see.
3. **Data rules**: what personal data is kept, how it's processed, when it's deleted, and the rules for each country.
4. **Threat map**: where an attacker could get in, plus a penetration test plan.
5. **Launch checklist**: proof that each protection above was actually built.

---

## 2. Legal and compliance (High)

> "Your vibe-coded app can get sued for $100K before it makes a single sale." The fines are counted **per** visitor, session or email [S19]. *None of this is legal advice; draft it, then get a lawyer to review [S16][S19].*

### 2.1 Six hidden traps [S19]
1. **No age check at signup.** That can breach COPPA, which protects children under 13. Add an age gate.
2. **Google Fonts loaded from Google's servers.** This leaks visitor IP addresses, which is a GDPR issue (a Munich court awarded €100 to one visitor). **Self-host the fonts**, for example with `next/font`.
3. **Session replay on by default.** Recording keystrokes can count as wiretapping under California's CIPA. Turn replay off, or add consent and mask inputs.
4. **Marketing emails without an unsubscribe link and postal address.** This breaches CAN-SPAM.
5. **Subscription checkout without renewal terms next to the button.** Show the renewal price and timing right beside the subscribe button.
6. **No registered DMCA agent when users can upload.** Without one you lose safe-harbour protection.

### 2.2 The full compliance list [S28][S16]
- [ ] Privacy policy, terms of service, refund policy and cookie policy
- [ ] A cookie consent banner, with non-essential cookies off until the user accepts
- [ ] Consent text on every form that collects personal data
- [ ] Collect only the data you need, and audit third-party SDKs for what they collect
- [ ] No dark patterns, hidden fees, fake reviews or claims you can't back up (including "trusted by" logos that aren't real)
- [ ] Accessibility: alt text, colour contrast, keyboard navigation, labelled form fields. Accessibility lawsuits are common [S16].
- [ ] Business details and real contact information shown on the site
- [ ] Age consent where children's data could be involved
- [ ] An unsubscribe link in every marketing email
- [ ] Licences for every stock image, and copyright checked on all images
- [ ] A way for users to request deletion of their data

---

## 3. Pre-launch quality: what AI usually forgets (High)

> "The homepage looks clean. The animations work." Then someone opens a broken URL, submits a half-filled form or visits on a phone [S13].

**Pages and SEO basics** [S13][S38]
- [ ] A custom 404 page, plus a custom error page
- [ ] A unique meta title and meta description on every page
- [ ] An Open Graph image for shared links, and a favicon set
- [ ] `robots.txt` and `sitemap.xml`, with the sitemap submitted to Google Search Console [S14]
- [ ] Alt text on every image and correct use of H1/H2 headings
- [ ] HTTPS everywhere, with no duplicate or "lorem ipsum", test or demo pages left indexed [S38]
- [ ] Structured data (schema markup) where it applies [S38]
- [ ] Fast page loads: check PageSpeed before and after big changes [S30]

**UX states** [S13]
- [ ] A clear call to action above the fold, and a sticky call to action on mobile
- [ ] Mobile breakpoints tested on a real phone
- [ ] Loading states on every async action
- [ ] Clear form error messages, tested with empty required fields and badly formatted emails
- [ ] A thank-you or confirmation page after forms and purchases
- [ ] Analytics installed
- [ ] Real contact details

**Test it by hand.** Go through the whole journey on your phone: read the headline, click the call to action, fill in the form, and check the enquiry actually arrives. Try to break things on purpose [S13].

---

## 4. Domain, email and DNS (Medium) [S14]
- [ ] The marketing site runs on `yourdomain.com` and the app on `app.yourdomain.com`, via a CNAME, so marketing changes never touch the app code.
- [ ] Separate subdomains for **transactional email** (sign-ups, billing) and **marketing email**, so spam flags on marketing mail can't hurt login and billing mail.
- [ ] SPF, DKIM and DMARC set up for each sending domain.
- [ ] www/non-www and http/https redirects work and are consistent [S30].

---

## 5. Reliability and scale (Medium, High if a launch spike is expected)

> "You vibe coded an app in 30 minutes. What happens when 1,000 people open it at once?" [S11]

1. **Caching**: cache expensive repeated queries, such as leaderboards and dashboards, in Redis or the framework's cache [S11].
2. **Background jobs**: send AI replies, emails, PDF and document parsing to a queue, so users aren't blocked [S11]. One production stack uses Trigger.dev for this [S21].
3. **Database indexes**: index the columns you filter and sort on (for example `user_id` plus `created_at`), and stop fetching whole tables [S11].
4. **Load testing**: try 10, then 100, then 1,000 simulated users (for example with Locust) and watch what slows down or fails first [S11].
5. **Horizontal scaling**: run several backend instances behind a load balancer if one server can't keep up [S11]. Serverless hosting mostly covers this; check the database connection limits instead.
6. **Idempotent payments and webhooks**: a retried request must not charge twice or create duplicates. This is how Stripe prevents double payments [S41].
7. **Backups and rollback**: confirm automatic database backups exist and that you know how to restore them. Make sure a bad deploy can be rolled back from git or hosting history [S24][S30].
8. **Migrations**: make schema changes as versioned migration files, never by hand in production.

---

## 6. Monitoring and analytics (Medium)
- [ ] **Error tracking** (Sentry): "catches every bug your users hit before they tell you" [S24][S1][S21].
- [ ] **Uptime alerts** (Better Stack or similar): "know before users complain" [S21].
- [ ] **Product analytics** (PostHog or similar), to see where users drop off [S21][S24]. Keep session replay off or masked (see 2.1).
- [ ] **CI checks on every push**: typecheck, lint, tests and a security audit [S21].
- [ ] **Measure what matters, not everything** [S33]:
  - **Activation**: time to value, onboarding completion rate, trial-to-paid conversion.
  - **Retention**: weekly cohort retention. "You need retention curves to flatten out to have a viable business." Total usage can grow while every cohort declines [S36].
  - **Revenue**: MRR and churn, if the app charges.
  - Track conversions through each step (install, sign-up, trial, paid) before spending on ads [S35].
- [ ] Use AARRR for growth and HEART for UX quality [S31].

---

## 7. AI features inside the app (High if the app calls an LLM)

### 7.1 Design [S18][S6]
- Start with **one agent** and only add more when the problem demands it [S18].
- Give agents clear, specific instructions that cover edge cases [S18].
- Add a **self-check step**: most AI errors happen because the agent never reviews its own output [S6].

### 7.2 Guardrails
- Add **guardrails** on inputs and outputs, especially around sensitive data or high-stakes actions [S18].
- Keep a **human in the loop** for risky actions such as sending, paying or deleting [S18].
- Treat any text the AI reads as untrusted: web pages, uploads, user messages. Hidden instructions like "leak the data" must not be obeyed [S29][S25].
- Give AI tools least-privilege access, with no broad database or file access [S25].
- Follow the agent security layer: authenticate users, authorise per action, comply with privacy rules, keep **audit logs** [S39].
- Handle errors with fallbacks, validate results, and monitor errors and usage [S39].

### 7.3 Cost control
- Rate-limit and cap AI usage per user. Make sure **users can't raise their own limits** [S9].
- Cache repeated AI answers where that's safe [S11].
- Don't send user data or code through unvetted "free token" API aggregators, whatever some posts promote. It's an unknown third party handling your data.

---

## 8. Design polish (Low to Medium)
- AI-built sites often end up with the same purple gradient and three feature cards [S20]. Use a real design system or a `design.md` style reference so the app doesn't look machine-made [S7][S20].
- Fix spacing, typography and hierarchy. One relevant image and one clear call to action beat decoration [S34].

---

## 9. Conversion and launch (Medium, for public apps)
- **Landing page in 8 sections, each with one job** [S4]:
  1. Hero: get an email or a scroll
  2. Success: kill buyer's remorse
  3. Problem-agitate: make the status quo painful
  4. Value stack
  5. Social proof with specific results
  6. Transformation
  7. Secondary call to action
  8. Footer: legitimacy and legal links
- **Copy**: the headline says what's in it for the user. Use one clear call to action, repeated, plus 3–5 USPs and proof (testimonials, numbers) [S34].
- **Onboarding** drives most paid conversions in consumer apps, so study how competitors onboard [S8].
- **First users**: r/SideProject, Hacker News (Show HN), Product Hunt (Tuesday to Thursday), Indie Hackers and Uneed [S37]. Start marketing before launch, not after [S35].
- **Growth experiments**: small front-end changes (button text, page order, social proof) are often the biggest wins. Ship them behind feature flags [S5].

---

## 10. How to work with Claude Code on these apps [S22][S40][S2]
- Keep a `CLAUDE.md` with:
  - **Plan before executing**, and replan when something goes wrong.
  - **Use subagents** for research, to keep the main context clean.
  - A **lessons file** updated after each correction.
  - **Verification before "done"**: run it, check the logs, and ask "would a senior engineer approve this PR?" [S22].
- Ask for senior-engineer work, not "write the code": architecture first, then file structure, then a codebase audit, then a security-risk check and deployment prep [S40].
- Debug like a production outage: find the root cause, list the edge cases, no guessing [S40].
- "Vibe coding is the new product management": know the right problem, frame the prompt, and **evaluate whether the output actually solves it** [S3].

---

## Reference stack these posts converge on [S1][S10][S21][S24][S43]

| Layer | Tool (free tier to start) |
|---|---|
| Code | Claude Code, Next.js + TypeScript, GitHub + Actions (CI) |
| Host | Vercel |
| Database, auth, storage | Supabase (with RLS), or Clerk for auth |
| Payments | Stripe (Razorpay for India) |
| Edge and DNS | Cloudflare (DNS, bot and DDoS protection) |
| Cache and rate limits | Upstash Redis |
| Errors | Sentry |
| Uptime | Better Stack |
| Analytics | PostHog (replay off or masked) |
| Email | Resend (separate transactional and marketing subdomains) |
| Background jobs | Trigger.dev, or a queue |

"Nothing past the second layer matters until the thing is live and taking money." Prioritise accordingly, but **security (section 1) is not optional at any stage** [S21].

---

## What the posts don't cover (check these yourself)
- **Indian law.** The legal posts are US/EU-focused (COPPA, CIPA, CAN-SPAM, GDPR). My apps serve India, so the DPDP Act 2023 (consent, data principal rights, breach notice) needs separate review. For finance apps like Stockwala, so do SEBI rules on investment advice.
- **Mobile app-store rules** (Apple and Google review, in-app purchase rules). Only touched on indirectly [S8][S32].
- **Automated test suites.** The posts stress verification but give no testing strategy. At minimum, add tests around auth, payments and permission checks.
- **Incident response**: who gets alerted and how to rotate a leaked key. Add this to the threat map.

---

## Sources
[S1] Modern tech stack for rapid product shipping: https://www.instagram.com/reel/DXh5eZVjUuR/
[S2] Mastering Claude Code with its creator: https://www.linkedin.com/posts/linasbeliunas_this-is-boris-cherny-the-creator-of-claude-ugcPost-7456676506979713025-OWB7
[S3] Vibe coding as the new product management: https://www.linkedin.com/posts/aagupta_naval-just-told-995k-people-that-pms-who-share-7424933548970754048-yTCK
[S4] High-converting landing page architecture: https://www.linkedin.com/posts/jadickerson_ive-sold-443k-in-digital-products-using-activity-7419450898147438593-2IxN
[S5] Scaling growth experiments with AI and vibe coding: https://www.linkedin.com/posts/aagupta_you-should-be-running-2x-more-experiments-share-7367691536089653249-6XC6
[S6] Six core agentic design patterns: https://www.linkedin.com/posts/that-aum_%F0%9D%97%AC%F0%9D%97%BC%F0%9D%98%82-%F0%9D%97%B0%F0%9D%97%AE%F0%9D%97%BB%F0%9D%97%BB%F0%9D%97%BC%F0%9D%98%81-%F0%9D%97%AF%F0%9D%98%82%F0%9D%97%B6%F0%9D%97%B9%F0%9D%97%B1-%F0%9D%97%94%F0%9D%97%9C-%F0%9D%97%94%F0%9D%97%B4%F0%9D%97%B2%F0%9D%97%BB%F0%9D%98%81%F0%9D%98%80-activity-7326212339916062722-h6sq
[S7] Build professional websites using AI design files: https://www.instagram.com/reel/DZWeCF3zQJb/
[S8] How to build a profitable B2C app: https://x.com/ErnestoSOFTWARE/status/2014110519913857122
[S9] Using AI agents for app security audits (hacked via editable usage limits): https://www.instagram.com/reel/De2FyoCCfqk/
[S10] Build a startup for free using modern infrastructure: https://www.instagram.com/reel/DW_Zw5XCBBm/
[S11] Five technical steps to scale an AI-generated app: https://www.instagram.com/reel/DhbPlXOKQZe/
[S12] Five free plugins for Claude Code (Strix): https://www.instagram.com/reel/DhUvwbTPIGv/
[S13] Pre-launch checklist for AI-generated websites: https://www.instagram.com/reel/DecVyjtMYa9/
[S14] Setup steps after buying a domain: https://www.instagram.com/reel/DezDKtehnGW/
[S15] Cloudflare security audit skill (users endpoint leak): https://www.instagram.com/reel/De9bqWtoARc/
[S16] Preventing legal liability when building websites with AI: https://www.instagram.com/reel/Dgu7mIGTgrQ/
[S18] OpenAI guide to building AI agents: https://www.linkedin.com/posts/andreashorn1_openai-a-practical-guide-to-building-agents-ugcPost-7318661830107627520-I-8z
[S19] Hidden legal traps for AI-built apps: https://www.instagram.com/reel/DdyqycEINNe/
[S20] Five tools to fix generic AI website designs: https://www.instagram.com/reel/DhAOY2ytk6H/
[S21] The five layers of a production app: https://www.instagram.com/p/DbhvmUJDXrv/
[S22] Optimising workflows with CLAUDE.md: https://www.instagram.com/reel/DVRnpZsj21m/
[S23] Five security documents before launching an AI-built app: https://www.instagram.com/reel/DgyH-vUpukz/
[S24] A free-tier AI tech stack for building apps: https://www.instagram.com/reel/DWjy_UlDep-/
[S25] 18 security holes in vibe-coded apps: https://www.instagram.com/reel/DhCNTeaS4_g/
[S27] Cloudflare security audit skill for AI apps: https://www.instagram.com/reel/DgG4xTdBXUJ/
[S28] Legal and compliance checklist for app developers (20 items): https://www.instagram.com/reel/DfKQKhfIXcB/
[S29] Essential AI concepts (prompt injection): https://www.instagram.com/reel/DaIWmLfoHs3/
[S30] SEO website migration checklist: https://www.linkedin.com/posts/lmckenzie16_migrating-your-website-and-dont-want-to-activity-7209171048578084864-kTj-
[S31] Two frameworks for product analytics (AARRR, HEART): https://www.linkedin.com/posts/vishal-bagla_productmanagers-productmanagement-frameworks-activity-7190944658628210688-gCOF
[S32] A portfolio of small apps: https://www.instagram.com/reel/DXTTZEtkyBw/
[S33] Essential startup metrics: https://www.linkedin.com/posts/allchance_product-metrics-activity-7292878178816000001-BUz1
[S34] Creating high-conversion landing pages: https://www.linkedin.com/posts/audrey-chia_how-to-build-landing-pages-that-convert-ugcPost-7178671488793763840-2H1p
[S35] Eight mistakes when launching an app: https://www.instagram.com/reel/DgnoK-PtRcY/
[S36] Why cohort retention matters: https://www.instagram.com/reel/C5Ds4yuy6do/
[S37] Five platforms to find first users: https://www.instagram.com/reel/Deyxc-WscUu/
[S38] Seventeen common SEO issues: https://www.linkedin.com/posts/rob-hoffman-ceo_in-seo-the-devils-in-the-details-and-activity-7150471889071554560-3ZvI
[S39] Core architecture of AI agents (security layer): https://www.linkedin.com/posts/manthanpatell_how-do-ai-agents-work-the-diagram-below-activity-7286619276130611201-qjTh
[S40] Advanced prompting for Claude Code: https://www.instagram.com/p/DZzzH4Cje60/
[S41] System design case studies (Stripe idempotency): https://www.linkedin.com/posts/nk-systemdesign-one_how-to-ace-the-system-design-interview-without-activity-7277311955546124288-2Neh
[S42] Protecting indie apps from AI copycats: https://www.instagram.com/reel/DfaTZHlh-k0/
[S43] Run a startup for $20 a month: https://www.instagram.com/reel/DWjnFBJlFGf/
