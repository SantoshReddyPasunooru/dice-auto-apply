"""Secret path metadata only; this module never reads secret values."""

SECRET_PATHS = (
    '.env', 'data/gmail_credentials.json', 'data/gmail_token.json',
    'data/application-secrets', 'data/employer-accounts',
)


def secret_paths():
    return [{'path': path, 'values_read': False} for path in SECRET_PATHS]
