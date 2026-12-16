---
name: Bitwarden Secrets Manager (BWS)
description: Use when a task needs secrets from the user's Bitwarden Secrets Manager machine account (BWS). Reads the access token from a protected local file without exposing it, decrypts secrets, and injects them into commands without printing them.
---

# Bitwarden Secrets Manager (BWS)

The BWS access token is stored outside chat at:

`~/.config/bws/access-token` (mode `600`)

Use the bundled Node script to authenticate and read secrets without ever printing the token.

## Commands

Run from the skill directory, or use the absolute path shown below:

```bash
node ~/.config/opencode/skills/bws-secrets/scripts/bws-secrets.mjs names
node ~/.config/opencode/skills/bws-secrets/scripts/bws-secrets.mjs run -- <command> [args...]
node ~/.config/opencode/skills/bws-secrets/scripts/bws-secrets.mjs get <secret-name>
```

- `names` — list decrypted secret names only (no values). Safe to inspect.
- `run -- <command> [args...]` — decrypt all accessible secrets and inject them into the child process environment, then run the command. **Preferred way to use secrets.** The values are not printed by the script. Example:
  ```bash
  node ~/.config/opencode/skills/bws-secrets/scripts/bws-secrets.mjs run -- node ./login-helper.mjs
  ```
  Inside the child process, secrets are available as environment variables named after each secret (for example `$example_username` and `$example_password`). Check the secret names first with `names`.
- `get <secret-name>` — decrypt and print one value to stdout. This exposes the value in the tool output, so use it only when the user explicitly asks for the value or for controlled piping (`... | ...`), never casually.

The script exchanges the token at the Bitwarden identity endpoint, derives the organization key from the token seed and `encrypted_payload`, and decrypts type-2 EncStrings. If `BWS_ACCESS_TOKEN` is set in the environment, the script uses it; otherwise it reads `~/.config/bws/access-token`. It defaults to `https://vault.bitwarden.com`; override with `BWS_SERVER_URL`, or separately with `BWS_API_URL` / `BWS_IDENTITY_URL`.

## Security rules

1. **Never** `cat`, `echo`, `printenv`, `env`, or otherwise print the access token or decrypted secret values into the conversation.
2. **Never** pass the token or secret values as literal arguments to tools that log arguments (for example browser `fill`, `write`, or `edit`). Use `run --` with a child script that reads environment variables instead.
3. Only read secrets that the task needs. Do not create, update, or delete secrets unless the user explicitly asks.
4. Keep `~/.config/bws/access-token` at mode `600`. Verify with:
   ```bash
   stat -f '%Sp %N' ~/.config/bws/access-token
   ```
5. If a secret or token is ever printed or exposed, tell the user and recommend rotating it in Bitwarden.
6. Do not write the token or decrypted values into files, logs, or the chat.

## Typical workflow

1. List available secret names:
   ```bash
   node ~/.config/opencode/skills/bws-secrets/scripts/bws-secrets.mjs names
   ```
2. Identify the needed secret(s) from the names without printing values.
3. Use them through `run --` with a script/command that consumes the environment variables and prints only the intended non-secret result (for example, a login confirmation or decrypted task output the user asked for).
