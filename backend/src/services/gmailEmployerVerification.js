// Runs inside the existing customer's browser context. Never returns email content or tokens.
export async function verifyEmployerEmail(page, { email, jobUrl, startedAt }) {
  const employer = new URL(jobUrl);
  const context = page.context();
  let gmail = context.pages().find((tab) => tab.url().startsWith('https://mail.google.com/'));
  if (!gmail) gmail = await context.newPage();
  try {
    const query = `to:${email} after:${Math.floor(startedAt / 1000)} (verify OR verification OR activate) "${employer.hostname.split('.')[0]}"`;
    await gmail.goto(`https://mail.google.com/mail/u/?authuser=${encodeURIComponent(email)}#search/${encodeURIComponent(query)}`, { waitUntil: 'domcontentloaded', timeout: 12000 });
    if (new URL(gmail.url()).hostname !== 'mail.google.com') return { verified: false, message: 'Sign in to the customer Gmail tab to receive the employer verification.' };
    const account = gmail.locator('[aria-label*="Google Account"], [aria-label*="Google account"]');
    const labels = await account.evaluateAll((nodes) => nodes.map((node) => node.getAttribute('aria-label') || ''));
    if (!labels.some((label) => (label.toLowerCase().match(/[a-z0-9.!#$%&'*+\/=?^_`{|}~-]+@[a-z0-9.-]+\.[a-z]{2,}/g) || []).includes(email.toLowerCase()))) return { verified: false, message: 'Could not verify that the Gmail tab belongs to this customer.' };
    const rows = gmail.locator('tr.zA');
    await rows.first().waitFor({ state: 'visible', timeout: 4000 }).catch(() => {});
    if (!await rows.count()) return { verified: false, missing: true, message: 'Waiting for the employer verification email.' };
    await rows.first().click({ timeout: 3000 });
    const message = gmail.locator('.a3s');
    await message.first().waitFor({ state: 'visible', timeout: 3000 });
    const sender = await gmail.locator('.gD[email]').last().getAttribute('email');
    const senderHost = (sender || '').split('@')[1]?.toLowerCase();
    const tenant = employer.hostname.split('.')[0];
    if (!senderHost || !['myworkday.com', 'workday.com', 'myworkdayjobs.com', 'myworkdaysite.com', `${tenant}.com`].some((host) => senderHost === host || senderHost.endsWith(`.${host}`))) return { verified: false, message: 'Verification sender could not be matched to this employer or Workday.' };
    const links = await message.locator('a[href]').evaluateAll((nodes) => nodes.map((node) => ({ href: node.href, text: node.textContent || '' })));
    const candidates = links.filter(({ href, text }) => {
      try {
        const link = new URL(href);
        return link.origin === employer.origin && /verify|activate|confirm/i.test(link.pathname + link.search + text) && !/unsubscribe|reset.*password/i.test(link.pathname + text);
      } catch { return false; }
    });
    const unique = [...new Set(candidates.map((link) => link.href))];
    if (unique.length !== 1) {
      const text = await message.innerText();
      const codes = [...new Set([...text.matchAll(/(?:verification|security|activation) code(?: is)?[:\s]+([0-9]{4,8})\b/gi)].map((match) => match[1]))];
      const input = page.getByRole('textbox', { name: /verification code|security code|activation code/i }).filter({ visible: true });
      if (unique.length || codes.length !== 1 || await input.count() !== 1) return { verified: false, message: 'No unique matching activation link or verification code; review the email.' };
      await input.fill(codes[0]);
      const verify = page.getByRole('button', { name: /^verify$|^verify account$|^confirm code$/i }).filter({ visible: true });
      if (await verify.count() !== 1) return { verified: false, message: 'Verification code filled; the verification button needs review.' };
      await verify.click({ timeout: 3000 });
      await page.waitForTimeout(800);
      const body = (await page.locator('body').innerText()).toLowerCase();
      return { verified: /successfully.*(activat|verif)|account.*(activated|verified)|email.*verified/.test(body) && !/expired|invalid/.test(body), message: 'Checked the employer code-verification result.' };
    }

    // Stay in the customer's context and leave Gmail in its own tab.
    await page.goto(unique[0], { waitUntil: 'domcontentloaded', timeout: 12000 });
    const body = (await page.locator('body').innerText()).toLowerCase();
    if (!/successfully.*(activat|verif)|account.*(activated|verified)|email.*verified/.test(body) || /expired|invalid|access denied/.test(body)) return { verified: false, message: 'Activation link opened, but completion could not be confirmed.' };
    return { verified: true, message: 'Employer activation link completed; continuing sign-in.' };
  } finally { await page.bringToFront(); }
}
