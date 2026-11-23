import { openHeaded } from './playwrightCli.js';
import { runCli } from './playbookFill.js';
import { verifyCustomerSignin } from './chromeSigninService.js';
process.once('message', ({ action, flags, email, session }) => {
  try {
    if (action === 'open') openHeaded('https://accounts.google.com/', { session, ...flags });
    else {
      verifyCustomerSignin(runCli, session, email);
      const result = runCli([`-s=${session}`, 'close']);
      if (result.status !== 0) throw new Error('Sign-in verified, but please close the setup Chrome window and verify again.');
    }
    process.send({ ok: true });
  } catch (error) { process.send({ error: error.message }); }
  finally { process.disconnect(); }
});
