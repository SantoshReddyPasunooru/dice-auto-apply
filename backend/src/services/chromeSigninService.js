// Verify a live Google web session in the automation browser, not copied metadata.
export function verifyCustomerSignin(runCli, session, customerEmail) {
  const expected = String(customerEmail || '').trim().toLowerCase();
  if (!expected) throw new Error('Customer email is required to verify Chrome sign-in.');
  const code = `async page => {
    await page.goto('https://myaccount.google.com/', { waitUntil: 'domcontentloaded', timeout: 15000 });
    const url = new URL(page.url());
    if (url.origin !== 'https://myaccount.google.com') throw new Error('Google sign-in required');
    const labels = await page.locator('a[aria-label], button[aria-label]').evaluateAll(nodes => nodes.map(n => n.getAttribute('aria-label') || ''));
    const expected = ${JSON.stringify(expected)};
    const verified = labels.some(label => /google account/i.test(label) && (label.toLowerCase().match(/[a-z0-9.!#$%&'*+\\/=?^_\x60{|}~-]+@[a-z0-9.-]+\\.[a-z]{2,}/g) || []).includes(expected));
    if (!verified) throw new Error('Google account identity could not be verified');
    return { verified: true, email: expected };
  }`;
  const result = runCli([`-s=${session}`, 'run-code', code]);
  // Inspect only the result section; echoed JavaScript is not verification.
  const section = (result.stdout || '').match(/### Result\s*\n([\s\S]*?)(?=\n###|$)/)?.[1] || '';
  let identity;
  try { identity = JSON.parse(section.trim()); } catch { /* fail closed */ }
  if (result.status !== 0 || /### Error|Error:/.test(result.stdout || '') || identity?.verified !== true || identity?.email !== expected) {
    throw new Error(`Sign-in required: in this customer automation Chrome window, sign in to Google as ${expected}. Then close that automation window and retry. No job fields were filled.`);
  }
}
