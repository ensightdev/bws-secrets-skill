# Bitwarden Secrets Manager (BWS) skill for OpenCode

A reusable OpenCode skill that authenticates to Bitwarden Secrets Manager with a machine-account access token, decrypts accessible secrets, and injects them into commands without printing them.

## Contents

```text
bws-secrets-skill/
├── .gitignore
├── README.md
└── skills/
    └── bws-secrets/
        ├── SKILL.md
        └── scripts/
            └── bws-secrets.mjs
```

## Requirements

- OpenCode with skill support
- Node.js 18 or newer
- A Bitwarden Secrets Manager machine-account access token with access to the required project/secrets

## Install

### Option A: Copy into your global OpenCode skills directory

```bash
git clone <repo-url> ~/src/bws-secrets-skill
mkdir -p ~/.config/opencode/skills
cp -R ~/src/bws-secrets-skill/skills/bws-secrets ~/.config/opencode/skills/
```

Or link the skill directory instead of copying:

```bash
ln -s ~/src/bws-secrets-skill/skills/bws-secrets ~/.config/opencode/skills/bws-secrets
```

For a single project, copy `skills/bws-secrets` into `.opencode/skills/bws-secrets` instead.

### Option B: Zip install

If you have a zip of this repository:

```bash
unzip bws-secrets-skill.zip -d /tmp/bws-skill
mkdir -p ~/.config/opencode/skills
cp -R /tmp/bws-skill/bws-secrets-skill/skills/bws-secrets ~/.config/opencode/skills/
```

### Option C: Point OpenCode at the skills directory

Add the repository's `skills` directory to `~/.config/opencode/opencode.jsonc`:

```jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "skills": ["~/src/bws-secrets-skill/skills"]
}
```

OpenCode reloads skills automatically after config changes; `/reload` forces a full reload.

## Configure your access token

Store your own BWS access token in a protected local file — never commit it or paste it into chat:

```bash
mkdir -p ~/.config/bws
printf '%s' '<YOUR_BWS_ACCESS_TOKEN>' > ~/.config/bws/access-token
chmod 600 ~/.config/bws/access-token
```

Alternatively set the `BWS_ACCESS_TOKEN` environment variable; the script checks that first.

The default server is `https://vault.bitwarden.com`. For a self-hosted Bitwarden/Vaultwarden instance, set:

```bash
export BWS_SERVER_URL="https://vault.example.com"
# or set BWS_API_URL / BWS_IDENTITY_URL separately
```

## Usage

List secret names only (values are not printed):

```bash
node ~/.config/opencode/skills/bws-secrets/scripts/bws-secrets.mjs names
```

Run a command with secrets injected as environment variables named after each secret key:

```bash
node ~/.config/opencode/skills/bws-secrets/scripts/bws-secrets.mjs run -- <command> [args...]
```

For example, if the secrets are named `example_username` and `example_password`, the child command sees `$example_username` and `$example_password`. Use a child script that consumes them and prints only the intended non-secret result.

Print one decrypted secret value:

```bash
node ~/.config/opencode/skills/bws-secrets/scripts/bws-secrets.mjs get <secret-name>
```

Note: `get` writes the plaintext value to stdout, which may be captured in terminal scrollback or logs. Prefer `run --` when possible.

## Security

- Never commit the access token, secret values, or `.env` files.
- Keep `~/.config/bws/access-token` at mode `600`.
- The script reads the token from disk/environment and never prints it; only `get` prints a decrypted value.
- Do not paste secrets into chat, tool arguments, browser form-fill calls, or source files.
- Use a dedicated machine account with least-privilege project access.
- If a token or secret is ever exposed, rotate/revoke it in Bitwarden.
- Add a `LICENSE` file if you plan to publish this repository publicly.

## Publish with Git

```bash
cd bws-secrets-skill
git init
git add .
git status   # verify no tokens or secret values are staged
git commit -m "Add bws-secrets OpenCode skill"
git branch -M main
git remote add origin <repo-url>
git push -u origin main
```

For updates, commit the changes and recipients can `git pull`. For organization-wide distribution, consider hosting the `skills` directory as an OpenCode HTTP skill catalog and incrementing its `version` on changes.
