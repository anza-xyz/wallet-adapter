# `@solana/wallet-adapter-unsafe-burner`

This is the default wallet adapter used in the starter packs. This adapter implements the Wallet Adapter interface, but uses an unsafe local keypair to sign messages.

See https://github.com/anza-xyz/wallet-adapter#usage for an example of how to configure your app for compatibility with a list of wallets of your choosing.

Use this adapter for local development only. It generates an ephemeral Solana Kit signer with a non-extractable private key. The application can still sign with it, and disconnecting or refreshing the page loses access to the account. Never send real funds to this wallet.

The runtime must support Ed25519 in Web Crypto. In browsers, use a secure context such as HTTPS or localhost. If you need a polyfill, load it before connecting. When calling `signIn`, omit the address to use the current account or pass the connected account's address.
