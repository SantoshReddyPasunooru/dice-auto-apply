export async function employerSigninLoop(page, { email, password, hasEmployerAccount, allowSignup, observeOnly = false, signupAuthorized = false, signupSubmitted = false, singleStep = false, preferredAction = null }) {




      const result = (state, message, signup = false) => ({ state, message, signup, attempted });
      let attempted = observeOnly;
      let created = signupSubmitted;
      let unknownCount = 0;
      const safeText = async () => (await page.locator('body').innerText()).toLowerCase();
      for (let step = 0; step < 10; step++) {
        if (typeof page.url === 'function' && new URL(page.url()).hostname === 'accounts.google.com') return result('awaiting_auth', 'Google account selection or security verification is required. Employer credentials will never be entered into Google.');
        const body = await safeText();
        if (/^\s*security check\b/.test(body)) return result('awaiting_auth', 'Workday security check is blocking this job. Review the employer tab in Chrome.');
        if(/the page you are looking for doesn.t exist|job.*(?:no longer available|not found)/i.test(body))return result('awaiting_auth','The selected job is unavailable. Select another saved job; do not retry sign-in or account creation.');
        if (/verify your email|verify your account|verification code|account.*need.*verification|resend account verification|check your email(?! for updates)|activate your account|activation email/.test(body)) return result('needs_email', 'Checking customer Gmail for the employer activation email.', created);
        if (/captcha|verification code|access denied/.test(body)) return result('awaiting_auth', 'Complete the website verification in Chrome, the bot will check again automatically.');
        if (/account already exists|email.*already.*(registered|in use)|already have an account with this email/.test(body)) return result('account_exists', 'Employer account already exists. Switching to sign-in.');
        if (/wrong email|incorrect password|invalid password|account might be locked|account is locked/.test(body)) {
          if (allowSignup && !signupAuthorized) return result('signup_fallback', 'Sign-in rejected; checking the one-time Create Account route because no creation attempt is recorded.');
          return result('awaiting_auth', 'Employer rejected the email/password or locked the account. Account creation was already attempted or is known; duplicate sign-up is blocked. Update employer credentials or finish sign-in manually. No automatic retry will be made.');
        }
        const signedOut = page.getByRole('button', { name: /sign out|log out/i }).or(page.getByRole('link', { name: /sign out|log out/i })).filter({ visible: true });
        const accountEmail = page.getByText(email, { exact: true }).filter({ visible: true });
        if (await signedOut.count() && !await accountEmail.count()) {
          const emails = body.match(/[a-z0-9.!#$%&'*+\/=?^_`{|}~-]+@[a-z0-9.-]+\.[a-z]{2,}/g) || [];
          if (emails.length) return result('error', 'Signed-in employer account does not match the customer. No further actions taken.');
        }
        const candidateHome=page.getByRole('link',{name:/^candidate home$/i}).or(page.getByRole('button',{name:/^candidate home$/i})).filter({visible:true});
        if ((await signedOut.count() || await candidateHome.count()) && await accountEmail.count()) return result('waiting', 'Stage 1 complete — employer sign-in and customer email verified. No application answers filled.', created);
        const pw = page.locator('input[type="password"]:visible');
        if (await pw.count()) {
          const signup = (await pw.count()) > 1;
          if (!signup && created) return result('account_created', 'Account creation finished; continuing with employer sign-in.', true);
          if (signup && (hasEmployerAccount || !allowSignup) && !signupAuthorized) {
            const login = page.getByRole('link', { name: /^sign in$/i })
              .or(page.getByRole('button', { name: /^sign in$/i }))
              .filter({ visible: true })
              .and(page.locator(':not([data-automation-id="click_filter"], [data-automation-id="utilityButtonSignIn"])'));
            if (await login.count() === 1) { await login.click({ timeout: 3000 }); await page.waitForTimeout(800); if(singleStep)return result('awaiting_auth','Opened the existing employer sign-in route.'); continue; }
            return result('awaiting_auth', 'Account already saved for this employer. Open its sign-in page; another account will not be created.');
          }
          if (attempted) { await page.waitForTimeout(700); if(singleStep)return result('awaiting_auth','Waiting for the employer account response.'); continue; }
          if (!signup && !hasEmployerAccount && allowSignup) {
            const createAccount = page.getByRole('button', { name: /^create account$|^sign up$/i }).or(page.getByRole('link', { name: /^create account$|^sign up$/i }));
            if (await createAccount.count() === 1) { await createAccount.click(); await page.waitForTimeout(1200); if(singleStep)return result('awaiting_auth','Opened the employer account creation route.'); continue; }
          }
          const emailBox = page.locator('input[type="email"]:visible');
          const fallback = page.getByRole('textbox', { name: /email|user name|username/i });
          const field = await emailBox.count() === 1 ? emailBox : fallback;
          if (await field.count() !== 1) return result('awaiting_auth', 'Choose the correct sign-in fields in Chrome, the bot will check again automatically.');
          await field.fill(email);
          for (let i = 0; i < await pw.count(); i++) await pw.nth(i).fill(password);
          if (signup) {
            // Only the account-accuracy confirmation requested by the admin is automatic.
            const confirmation = page.getByRole('checkbox', { name: /by activating my account.*(?:acknowledge|agree).*above information is accurate/i }).filter({ visible: true });
            if (await confirmation.count() === 1) await confirmation.check({ timeout: 3000 });
            if (await page.locator('input[type="checkbox"]:visible:not(:checked)').count()) return result('awaiting_auth', 'Another account agreement needs review in Chrome; checking the account confirmation did not accept other terms.', true);
          }
          let action = page.getByRole('button', { name: signup ? /^create account$|^sign up$/i : /^sign in$|^log in$/i }).filter({ visible: true });
          if (!signup) {
            const submit = page.locator('button[type="submit"][data-automation-id="signInSubmitButton"]:visible');
            if (await submit.count() === 1) {
              const control = submit.locator('..').getByRole('button', { name: /^sign in$/i }).filter({ visible: true });
              action = await control.count() === 1 ? control : submit;
            } else {
              action = action.and(page.locator(':not([data-automation-id="click_filter"], [data-automation-id="utilityButtonSignIn"])'));
            }
          }
          if (await action.count() !== 1) return result('awaiting_auth', 'Review the sign-in form in Chrome and finish it manually, the bot will check again automatically.', signup);
          if (signup && !signupAuthorized) return result('ready_signup', 'Saving employer credentials before creating the account.', true);
          attempted = true;
          created = signup;
          await action.click({ timeout: 3000 });
          await page.waitForTimeout(800);
          if(singleStep)return result('awaiting_auth','Submitted one supported employer account transaction; checking its response.',signup);
          continue;

        }
        const signout = page.getByRole('button', { name: /sign out|log out/i }).or(page.getByRole('link', { name: /sign out|log out/i }));
        if (await signout.count() && !attempted) return result('awaiting_auth', 'Account appears signed in, but its email is not visible. Confirm the customer identity in Chrome.');
        if(singleStep && preferredAction){
          if(preferredAction==='observe_auth')return result('awaiting_auth','Waiting for a supported employer account response.');
          const routes={open_application:/^apply$|^apply now$/i,apply_manually:/^apply manually$/i,email:/^sign in with email$|^continue with email$/i,google:/^sign in with google$|^continue with google$/i,open_signin:/^sign in$|^log in$/i};
          const name=routes[preferredAction];
          if(!name)return result('awaiting_auth','The selected account operation is not available.');
          const target=page.getByRole('button',{name}).or(page.getByRole('link',{name})).filter({visible:true}).and(page.locator(':not([data-automation-id="click_filter"])'));
          if(await target.count()!==1)return result('awaiting_auth','The selected account control changed; inspect it again.');
          await target.click({timeout:3000});await page.waitForTimeout(600);
          return result('awaiting_auth',preferredAction==='google'?'Opened Google sign-in automatically. Complete customer account selection or any security verification; the monitor will follow the result.':'Opened the selected employer account route.');
        }
        const google = page.getByRole('button', { name: /^sign in with google$|^continue with google$/i }).or(page.getByRole('link', { name: /^sign in with google$|^continue with google$/i })).filter({ visible: true });
        if (await google.count() === 1) { await google.click({timeout:3000}); return result('awaiting_auth', 'Opened Google sign-in automatically. Complete customer account selection or any security verification; the monitor will follow the result.'); }
        const signin = page.getByRole('button', { name: /^sign in$/i }).or(page.getByRole('link', { name: /^sign in$/i }));
        const create = page.getByRole('button', { name: /^create account$|^sign up$/i }).or(page.getByRole('link', { name: /^create account$|^sign up$/i }));
        const apply = page.getByRole('button', { name: /^apply$|^apply now$/i }).or(page.getByRole('link', { name: /^apply$|^apply now$/i }));
        const visibleSignin = signin.filter({ visible: true });
        const visibleCreate = create.filter({ visible: true });
        const visibleApply = apply.filter({ visible: true });
        const action = await visibleApply.count() === 1 ? visibleApply : await visibleSignin.count() === 1 ? visibleSignin : visibleCreate;
        if (await action.count() !== 1 || attempted) {
          unknownCount++;
          await page.waitForTimeout(700);
          continue;
        }
        await action.click({ timeout: 3000 });
        await page.waitForTimeout(1200);
      }
      return result('awaiting_auth', attempted ? 'Sign-in was attempted once. The site has not provided a verifiable signed-in customer email. Check Chrome for errors or confirm the account manually.' : 'Could not recognize the employer account controls after waiting for the page. Open Chrome to continue.');
    
}
