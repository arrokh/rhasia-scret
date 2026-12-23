# Custom Vault Passphrases: 4–128 characters

This supersedes ADR-0060 for new or changed user-authored Vault Unlock Secrets, including passkey-assisted recovery. The client counts Unicode code points after trimming surrounding whitespace and rejects values outside 4–128 before deriving the new key. Never truncate input. Confirmation must match the chosen secret.

The lower minimum prioritizes user choice over resistance to offline guessing. Four characters can be easy to guess even with Argon2id. Anyone with copied encrypted material can try guesses without server rate limits. Continue recommending a randomly generated multi-word passphrase. The upper bound allows long phrases while catching accidental large pastes; it is a product limit, not a cryptographic limit.

Existing unlocks retain their previous rules, including three-character and over-128-character secrets. Generated phrases, Local Vault policy, encrypted formats and the client/server boundary are unchanged. No migration is required.
