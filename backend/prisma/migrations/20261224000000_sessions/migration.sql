BEGIN;
CREATE TABLE refresh_grants (
    digest TEXT PRIMARY KEY, family UUID NOT NULL,
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE ON UPDATE CASCADE,
    expires TIMESTAMPTZ(3) NOT NULL, used BOOLEAN NOT NULL DEFAULT false
);
CREATE INDEX refresh_grants_family_idx ON refresh_grants(family);
CREATE INDEX refresh_grants_user_id_idx ON refresh_grants(user_id);
CREATE INDEX refresh_grants_expires_idx ON refresh_grants(expires);
CREATE TABLE password_resets (
    user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE ON UPDATE CASCADE,
    digest TEXT NOT NULL UNIQUE, expires TIMESTAMPTZ(3) NOT NULL
);
CREATE TABLE request_windows (key TEXT PRIMARY KEY, hits INTEGER NOT NULL, expires TIMESTAMPTZ(3) NOT NULL);
CREATE INDEX request_windows_expires_idx ON request_windows(expires);
COMMIT;
