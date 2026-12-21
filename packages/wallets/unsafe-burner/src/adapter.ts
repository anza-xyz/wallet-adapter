import { generateKeyPairSigner, signBytes, type KeyPairSigner } from '@solana/kit';
import type { WalletName } from '@solana/wallet-adapter-base';
import {
    BaseSignInMessageSignerWalletAdapter,
    isVersionedTransaction,
    WalletConnectionError,
    WalletNotConnectedError,
    WalletSignInError,
    WalletSignTransactionError,
    WalletReadyState,
} from '@solana/wallet-adapter-base';
import { type SolanaSignInInput, type SolanaSignInOutput } from '@solana/wallet-standard-features';
import { createSignInMessage } from '@solana/wallet-standard-util';
import type { Transaction, TransactionVersion, VersionedTransaction } from '@solana/web3.js';
import { PublicKey } from '@solana/web3.js';
import { Buffer } from 'buffer';

export const UnsafeBurnerWalletName = 'Burner Wallet' as WalletName<'Burner Wallet'>;

/**
 * This burner wallet adapter is unsafe to use and is only included to provide an easy way for applications to test
 * Wallet Adapter without using a third-party wallet.
 */
export class UnsafeBurnerWalletAdapter extends BaseSignInMessageSignerWalletAdapter {
    name = UnsafeBurnerWalletName;
    url = 'https://github.com/anza-xyz/wallet-adapter#usage';
    icon =
        'data:image/svg+xml;base64,PHN2ZyB3aWR0aD0iMzQiIGhlaWdodD0iMzAiIGZpbGw9Im5vbmUiIHhtbG5zPSJodHRwOi8vd3d3LnczLm9yZy8yMDAwL3N2ZyI+PHBhdGggZmlsbC1ydWxlPSJldmVub2RkIiBjbGlwLXJ1bGU9ImV2ZW5vZGQiIGQ9Ik0zNCAxMC42djIuN2wtOS41IDE2LjVoLTQuNmw2LTEwLjVhMi4xIDIuMSAwIDEgMCAyLTMuNGw0LjgtOC4zYTQgNCAwIDAgMSAxLjMgM1ptLTQuMyAxOS4xaC0uNmw0LjktOC40djQuMmMwIDIuMy0yIDQuMy00LjMgNC4zWm0yLTI4LjRjLS4zLS44LTEtMS4zLTItMS4zaC0xLjlsLTIuNCA0LjNIMzBsMS43LTNabS0zIDVoLTQuNkwxMC42IDI5LjhoNC43TDI4LjggNi40Wk0xOC43IDBoNC42bC0yLjUgNC4zaC00LjZMMTguNiAwWk0xNSA2LjRoNC42TDYgMjkuOEg0LjJjLS44IDAtMS43LS4zLTIuNC0uOEwxNSA2LjRaTTE0IDBIOS40TDcgNC4zaDQuNkwxNCAwWm0tMy42IDYuNEg1LjdMMCAxNi4ydjhMMTAuMyA2LjRaTTQuMyAwaC40TDAgOC4ydi00QzAgMiAxLjkgMCA0LjMgMFoiIGZpbGw9IiM5OTQ1RkYiLz48L3N2Zz4=';
    supportedTransactionVersions: ReadonlySet<TransactionVersion> = new Set(['legacy', 0]);

    private _account: { signer: KeyPairSigner; publicKey: PublicKey } | null = null;
    private _connecting: Promise<void> | null = null;

    constructor() {
        super();
        console.warn(
            'Your application is presently configured to use the `UnsafeBurnerWalletAdapter`. ' +
                'Find and remove it, then replace it with a list of adapters for ' +
                'wallets you would like your application to support. See ' +
                'https://github.com/anza-xyz/wallet-adapter#usage for an example.'
        );
    }

    get connecting() {
        return this._connecting !== null;
    }

    get publicKey() {
        return this._account?.publicKey ?? null;
    }

    get readyState() {
        return globalThis.crypto?.subtle ? WalletReadyState.Loadable : WalletReadyState.Unsupported;
    }

    async connect(): Promise<void> {
        if (this._account) return;
        if (this._connecting) return this._connecting;

        const pending = generateKeyPairSigner()
            .catch((error: unknown) => {
                throw new WalletConnectionError('Burner wallet requires Web Crypto with Ed25519 support', error);
            })
            .then((signer) => {
                if (this._connecting !== pending) throw new WalletNotConnectedError();
                const publicKey = new PublicKey(signer.address);
                this._account = { signer, publicKey };
                this._connecting = null;
                this.emit('connect', publicKey);
            })
            .finally(() => {
                if (this._connecting === pending) this._connecting = null;
            });
        this._connecting = pending;
        return pending;
    }

    async disconnect(): Promise<void> {
        this._connecting = null;
        this._account = null;
        this.emit('disconnect');
    }

    async signTransaction<T extends Transaction | VersionedTransaction>(transaction: T): Promise<T> {
        const account = this._account;
        if (!account) throw new WalletNotConnectedError();

        const serialize = () =>
            isVersionedTransaction(transaction) ? transaction.message.serialize() : transaction.serializeMessage();
        const message = Buffer.from(serialize());
        const signature = await this.signMessage(message);
        if (this._account !== account) throw new WalletNotConnectedError();
        if (!message.equals(Buffer.from(serialize())))
            throw new WalletSignTransactionError('Transaction changed during signing');
        transaction.addSignature(account.publicKey, Buffer.from(signature));
        return transaction;
    }

    async signMessage(message: Uint8Array): Promise<Uint8Array> {
        const account = this._account;
        if (!account) throw new WalletNotConnectedError();
        // The input can be a view into a larger buffer. Give Kit exactly the requested bytes.
        const signature = await signBytes(account.signer.keyPair.privateKey, new Uint8Array(message));
        if (this._account !== account) throw new WalletNotConnectedError();
        return signature;
    }

    async signIn(input: SolanaSignInInput = {}): Promise<SolanaSignInOutput> {
        if (input.address && input.address !== this._account?.signer.address) {
            throw new WalletSignInError('The requested address does not match the burner wallet');
        }
        if (!this._account) await this.connect();
        const account = this._account;
        if (!account) throw new WalletNotConnectedError();
        const address = account.signer.address;
        const signedMessage = createSignInMessage({ ...input, domain: input.domain || window.location.host, address });
        const signature = await this.signMessage(signedMessage);
        if (this._account !== account) throw new WalletNotConnectedError();

        return {
            account: {
                address,
                publicKey: account.publicKey.toBytes(),
                chains: [],
                features: [],
            },
            signedMessage,
            signature,
        };
    }
}
