import { Router } from "express";

/**
 * Public web pages served by the API:
 *   /privacy         privacy policy (Google Play and Apple need a public link)
 *   /delete-account  how to delete an account (Google Play needs a public link)
 *   /join/:code      a tappable invite link that opens the app with the code filled in
 *
 * Set CONTACT_EMAIL (and optionally COMPANY_NAME, INFORMATION_OFFICER, APP_DOWNLOAD_URL)
 * in the server environment so the pages show your real details.
 */
const router = Router();

const company = () => process.env.COMPANY_NAME || "Infinity Cybertech";
const contact = () => process.env.CONTACT_EMAIL || "";
const officer = () => process.env.INFORMATION_OFFICER || "";
const download = () => process.env.APP_DOWNLOAD_URL || "";

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function contactLine() {
  const email = contact();
  return email ? `<a href="mailto:${esc(email)}">${esc(email)}</a>` : "the contact email in the CareConnect app store listing";
}

function page(title: string, body: string) {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)} · CareConnect</title>
<style>
  :root { --purple:#5B2B90; --ink:#1F1A24; --muted:#5E5768; --line:#E6E0EC; --soft:#F3EEF8; }
  * { box-sizing:border-box; }
  body { margin:0; font:16px/1.6 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif; color:var(--ink); background:#FBFAFC; }
  header { background:var(--purple); color:#fff; padding:20px; }
  header a { color:#fff; text-decoration:none; font-weight:700; font-size:18px; display:inline-flex; gap:10px; align-items:center; }
  .mark { width:32px; height:32px; border-radius:10px; background:#fff; color:var(--purple); display:inline-flex; align-items:center; justify-content:center; font-size:18px; }
  main { max-width:720px; margin:0 auto; padding:28px 20px 64px; }
  h1 { font-size:30px; line-height:1.2; margin:0 0 6px; }
  h2 { font-size:20px; margin:32px 0 8px; }
  p, li { color:var(--ink); }
  .meta { color:var(--muted); font-size:14px; }
  .card { background:#fff; border:1px solid var(--line); border-radius:16px; padding:18px 20px; margin:16px 0; }
  .steps li { margin:6px 0; }
  .code { font:800 32px/1.2 ui-monospace,Menlo,monospace; letter-spacing:4px; color:var(--purple); background:var(--soft); border:1.5px dashed var(--purple); border-radius:14px; padding:14px; text-align:center; margin:16px 0; }
  .btn { display:block; text-align:center; background:var(--purple); color:#fff; text-decoration:none; font-weight:700; padding:15px; border-radius:999px; margin:12px 0; }
  .btn.secondary { background:#fff; color:var(--purple); border:1.5px solid var(--purple); }
  a { color:var(--purple); }
  table { border-collapse:collapse; width:100%; font-size:15px; }
  td, th { text-align:left; vertical-align:top; padding:8px 10px; border-bottom:1px solid var(--line); }
  th { color:var(--muted); font-weight:600; }
</style>
</head>
<body>
<header><a href="/privacy"><span class="mark">♥</span>CareConnect</a></header>
<main>${body}</main>
</body>
</html>`;
}

router.get("/privacy", (_req, res) => {
  const io = officer();
  res.type("html").send(
    page(
      "Privacy policy",
      `
<h1>Privacy policy</h1>
<p class="meta">Effective 8 December 2026 · CareConnect is run by ${esc(company())}, South Africa</p>

<p>CareConnect helps a family share the care of someone they love: who visits, who collects medicine, who takes them to appointments, and how they are doing. This policy explains what we collect, why, who can see it and how to delete it. We follow South Africa's Protection of Personal Information Act (POPIA).</p>

<h2>What we collect</h2>
<table>
<tr><th>Information</th><th>Why</th></tr>
<tr><td>Your name, email address and password (stored only as a secure hash)</td><td>To create your account and sign you in</td></tr>
<tr><td>Your phone number, if you add it</td><td>So family in your circle can call or WhatsApp you</td></tr>
<tr><td>About the person being cared for: their name, preferences, home address and how to find the house, and what they agreed to share</td><td>So the family can plan care, find the house and tell an ambulance where to go</td></tr>
<tr><td>Tasks, notes, care updates (including how the person is doing), emergency contacts and invites</td><td>This is the shared plan the circle uses</td></tr>
<tr><td>Documents you upload, such as clinic letters or ID copies. Stored encrypted; only the people chosen can open them</td><td>So the right family members can find them when needed</td></tr>
<tr><td>A notification token for your phone, if you turn notifications on, and your quiet hours and notification choices</td><td>To tell you when someone needs you, at times that suit you</td></tr>
<tr><td>Crash reports, without your name, email or the content you entered</td><td>To find and fix problems</td></tr>
</table>
<p>We do not collect your location, contacts, photos or advertising identifiers. We do not sell personal information or use it for advertising.</p>

<h2>Health information</h2>
<p>Care updates and notes can include health information about the person being cared for. POPIA treats this as special personal information. The circle coordinator should get that person's agreement (or that of someone legally able to give it) before adding it, and can record what they agreed to share in the app. Only people in that circle can see it.</p>

<h2>Who can see it</h2>
<ul>
<li><strong>People in the same care circle.</strong> Everyone you invite can see the circle's plan, updates, home address and emergency contacts. View-only members can see but not change anything.</li>
<li><strong>Service providers who run the app for us</strong>, only to provide their service: Render (servers, Germany), Neon (database), Expo and Google Firebase (notifications), Resend (password reset emails) and Sentry (crash reports). Some are outside South Africa; they are bound by data-protection agreements and laws (such as the EU's GDPR) that give protection comparable to POPIA.</li>
<li><strong>Authorities</strong>, only if the law requires it.</li>
</ul>
<p>Notification text on your lock screen is kept general and never includes names or health details.</p>

<h2>How we protect it</h2>
<p>All connections are encrypted (HTTPS). Passwords are hashed. Sign-in tokens are stored in your phone's secure storage. You can sign out of every device at once from Your account.</p>

<h2>How long we keep it</h2>
<p>We keep your information while you have an account. When you delete your account, your details are removed straight away and from backups within 30 days. A circle's shared plan stays with the rest of the family, without you as a member; if you were the only member, the circle is deleted too.</p>

<h2>Your rights</h2>
<p>You can see and correct your details in the app at any time, download a copy of your data (Your account → Download my data), and <a href="/delete-account">delete your account</a>. You can also ask us what we hold about you, object to how we use it, or complain to the Information Regulator of South Africa (<a href="https://inforegulator.org.za">inforegulator.org.za</a>).</p>

<h2>Children</h2>
<p>CareConnect is for adults. Accounts are not meant for anyone under 18.</p>

<h2 id="contact">Contact</h2>
<p>${io ? `Information Officer: ${esc(io)}<br>` : ""}Email: ${contactLine()}</p>
<p class="meta">If we change this policy, we will update the date above and tell you in the app.</p>
`
    )
  );
});

router.get("/delete-account", (_req, res) => {
  res.type("html").send(
    page(
      "Delete your account",
      `
<h1>Delete your CareConnect account</h1>
<p class="meta">CareConnect by ${esc(company())}</p>

<div class="card">
<h2 style="margin-top:0">In the app (fastest)</h2>
<ol class="steps">
<li>Open CareConnect and sign in.</li>
<li>Tap <strong>More</strong>, then <strong>Your account</strong>.</li>
<li>Scroll to <strong>Delete account</strong>, enter your password and confirm.</li>
</ol>
<p>Your account is deleted immediately.</p>
</div>

<div class="card">
<h2 style="margin-top:0">Can't open the app?</h2>
<p>Email ${contactLine()} from the email address on your account, with the subject “Delete my CareConnect account”. We will confirm it's you and delete it within 7 days.</p>
</div>

<h2>What is deleted</h2>
<ul>
<li>Your name, email, phone number and password</li>
<li>Your membership of every care circle, your care updates and your task history</li>
<li>Your notification tokens, so this phone stops getting alerts</li>
<li>Any circle where you were the only member, with everything in it</li>
</ul>

<h2>What stays with the family</h2>
<ul>
<li>Tasks you created in a shared circle stay in that circle's plan. Tasks you had accepted go back to “nobody yet” so someone else can take them.</li>
<li>If you were the only coordinator, another member becomes coordinator.</li>
</ul>
<p>Deleted information is removed from backups within 30 days. See the <a href="/privacy">privacy policy</a>.</p>
`
    )
  );
});

router.get("/join/:code", (req, res) => {
  const code = String(req.params.code || "")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .slice(0, 12);
  const pretty = code.length === 8 ? `${code.slice(0, 4)} ${code.slice(4)}` : code;
  const app = `careconnect://join?code=${encodeURIComponent(code)}`;
  const dl = download();
  res.type("html").send(
    page(
      "Join a care circle",
      `
<h1>You've been invited to a care circle</h1>
<p>Someone in your family wants you to help with care on CareConnect.</p>
<a class="btn" href="${app}">Open in CareConnect</a>
${dl ? `<a class="btn secondary" href="${esc(dl)}">Get the app</a>` : ""}
<p class="meta">Or open CareConnect, choose <strong>I have an invite code</strong> and enter:</p>
<div class="code">${esc(pretty) || "—"}</div>
<p class="meta">Invite codes work once and expire after 48 hours. The family code from the Circle tab keeps working.</p>
`
    )
  );
});

export default router;
