/** Secret locations are metadata only; values must never be read here. */

export const SECRET_PATHS = Object.freeze([
  '.env',
  'data/gmail_credentials.json',
  'data/gmail_token.json',
  'data/application-secrets',
  'data/employer-accounts',
]);

export function describeSecretPaths() {
  return SECRET_PATHS.map((path) => ({ path, values_read: false }));
}
