#!/bin/zsh
# Asks for the Groq key (hidden), saves it to .dev.vars (git-ignored), and starts the Lumi server on http://localhost:8787
cd "$(dirname "$0")"
if ! grep -q '^GROQ_API_KEY=gsk_' .dev.vars 2>/dev/null; then
  echo -n "Paste your Groq API key (it stays hidden): "
  read -s KEY; echo
  [[ "$KEY" == gsk_* ]] || { echo "That doesn't look like a Groq key (it should start with gsk_)."; exit 1; }
  echo "GROQ_API_KEY=$KEY" > .dev.vars
  chmod 600 .dev.vars
  echo "Saved. Next time it starts straight away."
fi
npx wrangler dev --port 8787
