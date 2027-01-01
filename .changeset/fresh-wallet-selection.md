---
'@solana/wallet-adapter-react': patch
---

Load the saved wallet when `WalletProvider` changes `localStorageKey` without overwriting the new key with the previous selection.
