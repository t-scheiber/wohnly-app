/**
 * Associated data for XChaCha20-Poly1305 calls.
 *
 * react-native-libsodium (iOS and Android) throws "input type not yet
 * implemented" unless associated data is a string, so passing null broke every
 * encrypted write and read on native. An empty string and null both mean "no
 * associated data" to libsodium (adlen 0), so data encrypted on web with null
 * still decrypts on native and the other way round.
 */
export function associatedDataArg(associatedData?: string | null): string {
  return associatedData ?? "";
}
