// Salsa20/20 stream cipher (Bernstein), as used by TACT/BLTE for encrypted chunks ('E' mode, type 'S').
// Keys are 16 or 32 bytes, the nonce 8 bytes; encrypting and decrypting are the same XOR.

const SIGMA = [0x61707865, 0x3320646e, 0x79622d32, 0x6b206574]; // "expand 32-byte k"
const TAU = [0x61707865, 0x3120646e, 0x79622d36, 0x6b206574]; // "expand 16-byte k"

function rotl(v, c) {
    return ((v << c) | (v >>> (32 - c))) >>> 0;
}

/** One 64-byte keystream block for the 16-word input `state`, written to `out`. */
function block(state, out) {
    const x = Uint32Array.from(state);
    for (let i = 0; i < 10; i++) {
        // column round
        x[4] ^= rotl((x[0] + x[12]) >>> 0, 7); x[8] ^= rotl((x[4] + x[0]) >>> 0, 9);
        x[12] ^= rotl((x[8] + x[4]) >>> 0, 13); x[0] ^= rotl((x[12] + x[8]) >>> 0, 18);
        x[9] ^= rotl((x[5] + x[1]) >>> 0, 7); x[13] ^= rotl((x[9] + x[5]) >>> 0, 9);
        x[1] ^= rotl((x[13] + x[9]) >>> 0, 13); x[5] ^= rotl((x[1] + x[13]) >>> 0, 18);
        x[14] ^= rotl((x[10] + x[6]) >>> 0, 7); x[2] ^= rotl((x[14] + x[10]) >>> 0, 9);
        x[6] ^= rotl((x[2] + x[14]) >>> 0, 13); x[10] ^= rotl((x[6] + x[2]) >>> 0, 18);
        x[3] ^= rotl((x[15] + x[11]) >>> 0, 7); x[7] ^= rotl((x[3] + x[15]) >>> 0, 9);
        x[11] ^= rotl((x[7] + x[3]) >>> 0, 13); x[15] ^= rotl((x[11] + x[7]) >>> 0, 18);
        // row round
        x[1] ^= rotl((x[0] + x[3]) >>> 0, 7); x[2] ^= rotl((x[1] + x[0]) >>> 0, 9);
        x[3] ^= rotl((x[2] + x[1]) >>> 0, 13); x[0] ^= rotl((x[3] + x[2]) >>> 0, 18);
        x[6] ^= rotl((x[5] + x[4]) >>> 0, 7); x[7] ^= rotl((x[6] + x[5]) >>> 0, 9);
        x[4] ^= rotl((x[7] + x[6]) >>> 0, 13); x[5] ^= rotl((x[4] + x[7]) >>> 0, 18);
        x[11] ^= rotl((x[10] + x[9]) >>> 0, 7); x[8] ^= rotl((x[11] + x[10]) >>> 0, 9);
        x[9] ^= rotl((x[8] + x[11]) >>> 0, 13); x[10] ^= rotl((x[9] + x[8]) >>> 0, 18);
        x[12] ^= rotl((x[15] + x[14]) >>> 0, 7); x[13] ^= rotl((x[12] + x[15]) >>> 0, 9);
        x[14] ^= rotl((x[13] + x[12]) >>> 0, 13); x[15] ^= rotl((x[14] + x[13]) >>> 0, 18);
    }
    for (let i = 0; i < 16; i++) out.writeUInt32LE((x[i] + state[i]) >>> 0, i * 4);
}

/** XORs `data` with the Salsa20 keystream of `key` (16/32 bytes) and `nonce` (8 bytes); returns a new Buffer. */
function salsa20(key, nonce, data) {
    if (key.length !== 16 && key.length !== 32) throw new Error(`Salsa20: Schlüssel hat ${key.length} statt 16/32 Byte.`);
    if (nonce.length !== 8) throw new Error(`Salsa20: Nonce hat ${nonce.length} statt 8 Byte.`);
    const k2 = key.length === 32 ? key.subarray(16) : key;
    const c = key.length === 32 ? SIGMA : TAU;
    const state = new Uint32Array(16);
    state[0] = c[0];
    for (let i = 0; i < 4; i++) state[1 + i] = key.readUInt32LE(i * 4);
    state[5] = c[1];
    state[6] = nonce.readUInt32LE(0);
    state[7] = nonce.readUInt32LE(4);
    state[10] = c[2];
    for (let i = 0; i < 4; i++) state[11 + i] = k2.readUInt32LE(i * 4);
    state[15] = c[3];
    const out = Buffer.alloc(data.length);
    const stream = Buffer.alloc(64);
    for (let pos = 0; pos < data.length; pos += 64) {
        block(state, stream);
        const n = Math.min(64, data.length - pos);
        for (let i = 0; i < n; i++) out[pos + i] = data[pos + i] ^ stream[i];
        state[8] = (state[8] + 1) >>> 0;
        if (state[8] === 0) state[9] = (state[9] + 1) >>> 0;
    }
    return out;
}

module.exports = { salsa20 };
