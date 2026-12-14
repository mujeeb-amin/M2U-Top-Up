-- Invalidate old-format challenges and sessions after the authentication upgrade.
-- Existing accounts and financial records are not changed.
DELETE FROM "LoginChallenge";
DELETE FROM "Session";
