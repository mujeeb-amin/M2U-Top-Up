# Email OTP setup and account migration

This patch uses the existing Email OTP implementation and hardens its account binding, email changes, migration, SMTP validation and session revocation. It does not introduce another normal authentication method.

## Environment configuration

Keep the existing root `.env`. Add the following keys privately (do not replace DATABASE_URL or paste real secrets into chat):

```dotenv
SMTP_HOST=smtp.gmail.com
SMTP_PORT=465
SMTP_SECURE=true
SMTP_USER=YOUR_SENDER_EMAIL
SMTP_PASSWORD=YOUR_APP_PASSWORD
SMTP_FROM="M2U & Top-Up <YOUR_SENDER_EMAIL>"
EMAIL_OTP_HMAC_KEY=YOUR_64_HEX_CHARACTER_RANDOM_KEY
```

Use a dedicated sender mailbox. For Gmail, enable Google account two-step verification and create an App Password if your account supports it. Use the App Password, not your normal Google password. Other SMTP providers can use port 587 with SMTP_SECURE=false (STARTTLS is required). Do not disable certificate verification. Generate the HMAC key privately:

```powershell
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

Keep this key stable across server instances; rotating it invalidates pending codes. No real email delivery was tested in this environment. A successful SMTP acceptance is not a guarantee of inbox delivery.

## Before applying migrations

1. Stop the application and Codex editing. Take a verified private backup of the database and source.
2. Confirm that the intended administrator's email is a real mailbox they control. Existing demo/test addresses are not suitable for real OTP.
3. Test on a disposable database first. The supplied archive contains migration `20261209100000_email_otp_only`; this patch adds `20261209110000_revoke_pre_hardening_auth`. There are 31 migration directories in the patched tree. The new migration deletes only sessions and login challenges. It does not alter financial records. Do not edit previously applied migration files.
4. Only after approval and successful isolated tests, apply pending migrations to the intended database. All existing users will have to sign in again.

## Legacy authenticator accounts and recovery

Accounts with active legacy TOTP secrets or recovery hashes are deliberately blocked from normal login until an independently authorized offline migration. This prevents a silent downgrade based on password possession. A trusted database operator must verify the user's identity and control of the intended mailbox independently (for example, in person with a previously verified identity and a mailbox verification). The CLI flag is an attestation by the operator, not automatic identity verification.

After the migration, run the appropriate command only against the intended database:

```powershell
node backend/scripts/admin-provisioning.mjs --migrate-legacy USER_EMAIL --confirm-target DATABASE_NAME --confirm-identity-and-mailbox
```

For an existing administrator who has an unusable mailbox, after independent identity and new-mailbox verification:

```powershell
node backend/scripts/admin-provisioning.mjs --recover OLD_EMAIL --new-email NEW_EMAIL --confirm-target DATABASE_NAME --confirm-identity-and-mailbox
```

For a genuinely new database with no administrator:

```powershell
node backend/scripts/admin-provisioning.mjs --provision ADMIN_EMAIL "Administrator" --confirm-target DATABASE_NAME
```

These commands write to the selected database. Do not run them against a live database without authorization. The generated temporary password is displayed once; do not capture it in shared logs, screenshots or chat. Transfer it securely, sign in with Email OTP, and change the password immediately. The recovery/migration command revokes existing sessions and clears old factor material only after operator attestation. The next login must verify email. For normal email changes, the user must enter their password, verify the current mailbox, then verify the new mailbox from the same authenticated session. Direct administrator editing of existing email addresses is disabled.

## Security limitations

Email OTP is not phishing resistant and is weaker than a separate authenticator for privileged financial users. Protect the mailbox with its own strong authentication. Administrator OTP is mandatory; other users must verify ownership at first login, with subsequent OTP governed by the existing policy. Real deployment, rate-limit behavior, recovery and delivery must be verified before customer use.
