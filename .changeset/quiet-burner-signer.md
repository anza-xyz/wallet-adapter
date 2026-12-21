---
"@solana/wallet-adapter-unsafe-burner": minor
---

Use an ephemeral Solana Kit signer for messages, sign-in and transactions. The development adapter now requires Web Crypto with Ed25519 support. Repeated connections keep the current account until disconnect, and sign-in rejects a different requested address.
