/// <reference types="node" />
import { test } from "node:test";
import assert from "node:assert/strict";
import sodium from "libsodium-wrappers";
import { associatedDataArg } from "./aead";

test("associated data is always a string, as react-native-libsodium requires", () => {
  assert.equal(associatedDataArg(undefined), "");
  assert.equal(associatedDataArg(null), "");
  assert.equal(associatedDataArg("ctx"), "ctx");
});

test("empty-string associated data is compatible with null (existing data stays readable)", async () => {
  await sodium.ready;
  const key = sodium.crypto_aead_xchacha20poly1305_ietf_keygen();
  const nonce = sodium.randombytes_buf(sodium.crypto_aead_xchacha20poly1305_ietf_NPUBBYTES);

  // Written before the fix (web passed null) ...
  const legacy = sodium.crypto_aead_xchacha20poly1305_ietf_encrypt("Müll rausbringen", null, null, nonce, key);
  // ... is read after the fix (native passes "").
  const read = sodium.crypto_aead_xchacha20poly1305_ietf_decrypt(null, legacy, associatedDataArg(undefined), nonce, key);
  assert.equal(sodium.to_string(read), "Müll rausbringen");

  // And the reverse: new native ciphertext decrypts where null is still used.
  const fresh = sodium.crypto_aead_xchacha20poly1305_ietf_encrypt("Käse", associatedDataArg(undefined), null, nonce, key);
  assert.equal(sodium.to_string(sodium.crypto_aead_xchacha20poly1305_ietf_decrypt(null, fresh, null, nonce, key)), "Käse");
});
