import * as authService from '../services/authService.js';
import * as profileService from '../services/profileService.js';

function publicUser(user) {
  return {
    id: user.id,
    email: user.email,
    role: user.role,
    status: user.status,
    last_login_at: user.last_login_at,
  };
}

export function me(req, res) {
  if (!req.user) {
    res.status(401).json({ ok: false, error: 'unauthorized' });
    return;
  }
  res.json({
    user: publicUser(req.user),
    profile: profileService.getProfile(req.user.email),
    profiles: req.user.role === 'admin' ? profileService.listCustomers() : undefined,
  });
}

export function register(req, res) {
  const body = req.body || {};
  const email = String(body.email || '').trim().toLowerCase();
  const password = String(body.password || '');
  const profile = { ...body };
  delete profile.password;
  delete profile.confirm_password;

  if (profile.email) profile.email = email;
  const savedProfile = profileService.saveProfile(email, profile);
  authService.registerUser({ email, password, profileId: savedProfile?.id || null });
  const { user, token } = authService.authenticateUser({ email, password });
  res.status(201).json({
    token,
    user: publicUser(user),
    profile: savedProfile,
  });
}

export function login(req, res) {
  const body = req.body || {};
  const result = authService.authenticateUser({
    email: body.email,
    password: body.password,
  });
  res.json({
    token: result.token,
    user: publicUser(result.user),
    profile: profileService.getProfile(result.user.email),
    profiles: result.user.role === 'admin' ? profileService.listCustomers() : undefined,
  });
}

export function logout(req, res) {
  authService.logoutByToken(req.authToken);
  res.json({ ok: true });
}
