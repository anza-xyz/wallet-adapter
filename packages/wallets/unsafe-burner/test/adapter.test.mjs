import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createSignInMessage } from '@solana/wallet-standard-util';
import {
    Keypair,
    SystemProgram,
    Transaction,
    TransactionInstruction,
    TransactionMessage,
    VersionedTransaction,
} from '@solana/web3.js';
import { UnsafeBurnerWalletAdapter } from '../lib/esm/index.js';

const BLOCKHASH = Keypair.generate().publicKey.toBase58();

async function verifyEd25519(signature, message, publicKey) {
    const key = await crypto.subtle.importKey('raw', publicKey.toBytes(), { name: 'Ed25519' }, false, ['verify']);
    return crypto.subtle.verify('Ed25519', key, signature, message);
}

function makeSignInInput(address) {
    return {
        address,
        chainId: 'mainnet',
        domain: 'wallet-adapter.test',
        nonce: '0123456789abcdef',
        statement: 'Authorize this offline test request.',
        uri: 'https://wallet-adapter.test/sign-in',
        version: '1',
    };
}

async function connectedAdapter() {
    const adapter = new UnsafeBurnerWalletAdapter();
    await adapter.connect();
    assert.ok(adapter.publicKey);
    return adapter;
}

test('signMessage returns a verifiable Ed25519 signature', async () => {
    const adapter = await connectedAdapter();
    const message = new TextEncoder().encode('offline burner message');
    const signature = await adapter.signMessage(message);

    assert.equal(signature.byteLength, 64);
    assert.equal(await verifyEd25519(signature, message, adapter.publicKey), true);
    assert.equal(await verifyEd25519(signature, new Uint8Array([1, 2, 3]), adapter.publicKey), false);
    await adapter.disconnect();
});

test('signMessage signs only the supplied view of a larger buffer', async () => {
    const adapter = await connectedAdapter();
    const storage = new Uint8Array([1, 2, 3, 4]);
    for (const message of [storage.subarray(0, 3), storage.subarray(1)]) {
        const signature = await adapter.signMessage(message);
        assert.ok(await verifyEd25519(signature, message, adapter.publicKey));
        assert.equal(await verifyEd25519(signature, storage, adapter.publicKey), false);
    }
    await adapter.disconnect();
});

test('signIn signs the requested SIWS message and binds the account address', async () => {
    const adapter = await connectedAdapter();
    const input = makeSignInInput(adapter.publicKey.toBase58());
    const output = await adapter.signIn(input);
    const message = createSignInMessage(input);

    assert.equal(output.account.address, input.address);
    assert.deepEqual(output.account.publicKey, adapter.publicKey.toBytes());
    assert.deepEqual(output.signedMessage, message);
    assert.equal(await verifyEd25519(output.signature, message, adapter.publicKey), true);
    await adapter.disconnect();
});

test('signIn rejects a caller-supplied address that is not the burner account', async () => {
    const adapter = await connectedAdapter();
    const otherAddress = Keypair.generate().publicKey.toBase58();

    await assert.rejects(adapter.signIn(makeSignInInput(otherAddress)));
    await adapter.disconnect();
});

test('disconnect prevents all subsequent signing operations', async () => {
    const adapter = await connectedAdapter();
    await adapter.disconnect();
    const message = new Uint8Array([7, 8, 9]);

    await assert.rejects(adapter.signMessage(message));
    await assert.rejects(
        adapter.signTransaction(
            new Transaction({ feePayer: Keypair.generate().publicKey, recentBlockhash: BLOCKHASH }).add(
                SystemProgram.transfer({
                    fromPubkey: Keypair.generate().publicKey,
                    lamports: 1,
                    toPubkey: Keypair.generate().publicKey,
                })
            )
        )
    );
    await assert.rejects(adapter.signIn(makeSignInInput(Keypair.generate().publicKey.toBase58())));
});

test('concurrent connect calls keep one account and emit one connection', async () => {
    const adapter = new UnsafeBurnerWalletAdapter();
    let connectEvents = 0;
    adapter.on('connect', () => connectEvents++);

    await Promise.all([adapter.connect(), adapter.connect(), adapter.connect()]);

    assert.equal(connectEvents, 1);
    assert.ok(adapter.publicKey);
    const address = adapter.publicKey.toBase58();
    await adapter.connect();
    assert.equal(adapter.publicKey.toBase58(), address);
    assert.equal(connectEvents, 1);
    await adapter.disconnect();
});

test('disconnect during an in-flight connect cancels the stale connection', async () => {
    const adapter = new UnsafeBurnerWalletAdapter();
    let connectEvents = 0;
    adapter.on('connect', () => connectEvents++);
    const connecting = adapter.connect();
    await adapter.disconnect();
    await assert.rejects(connecting);
    assert.equal(adapter.publicKey, null);
    assert.equal(connectEvents, 0);
});

test('disconnect during an in-flight signature cancels the stale signature', async () => {
    const adapter = await connectedAdapter();
    const signing = adapter.signMessage(new Uint8Array([4, 5, 6]));
    await adapter.disconnect();
    await assert.rejects(signing);
});

test('sign-in without an address connects and returns the new account', async () => {
    const adapter = new UnsafeBurnerWalletAdapter();
    const output = await adapter.signIn({ domain: 'wallet-adapter.test' });
    assert.equal(output.account.address, adapter.publicKey.toBase58());
    assert.ok(await verifyEd25519(output.signature, output.signedMessage, adapter.publicKey));
    await adapter.disconnect();
});

test('does not attach a signature if the transaction changed while signing', async () => {
    const adapter = await connectedAdapter();
    const tx = new Transaction({ feePayer: adapter.publicKey, recentBlockhash: BLOCKHASH }).add(
        SystemProgram.transfer({ fromPubkey: adapter.publicKey, lamports: 1, toPubkey: Keypair.generate().publicKey })
    );
    const signing = adapter.signTransaction(tx);
    tx.recentBlockhash = Keypair.generate().publicKey.toBase58();
    await assert.rejects(signing, /Transaction changed/);
    assert.equal(tx.signature, null);
    await adapter.disconnect();
});

test('legacy and V0 transactions preserve co-signatures', async () => {
    const adapter = await connectedAdapter();
    const extra = Keypair.generate();
    const destination = Keypair.generate().publicKey;

    const legacy = new Transaction({ feePayer: adapter.publicKey, recentBlockhash: BLOCKHASH }).add(
        SystemProgram.transfer({ fromPubkey: adapter.publicKey, lamports: 1, toPubkey: destination }),
        new TransactionInstruction({
            keys: [{ pubkey: extra.publicKey, isSigner: true, isWritable: false }],
            programId: SystemProgram.programId,
        })
    );
    legacy.partialSign(extra);
    await adapter.signTransaction(legacy);
    assert.ok(legacy.verifySignatures());

    const v0Message = new TransactionMessage({
        instructions: [
            SystemProgram.transfer({ fromPubkey: adapter.publicKey, lamports: 1, toPubkey: destination }),
            new TransactionInstruction({
                keys: [{ pubkey: extra.publicKey, isSigner: true, isWritable: false }],
                programId: SystemProgram.programId,
            }),
        ],
        payerKey: adapter.publicKey,
        recentBlockhash: BLOCKHASH,
    }).compileToV0Message();
    const v0 = new VersionedTransaction(v0Message);
    v0.sign([extra]);
    await adapter.signTransaction(v0);
    assert.equal(v0.signatures.length, 2);
    const extraIndex = v0Message.staticAccountKeys.findIndex((key) => key.equals(extra.publicKey));
    const adapterIndex = v0Message.staticAccountKeys.findIndex((key) => key.equals(adapter.publicKey));
    assert.notEqual(extraIndex, -1);
    assert.notEqual(adapterIndex, -1);
    assert.ok(await verifyEd25519(v0.signatures[extraIndex], v0.message.serialize(), extra.publicKey));
    assert.ok(await verifyEd25519(v0.signatures[adapterIndex], v0.message.serialize(), adapter.publicKey));
    await adapter.disconnect();
});
