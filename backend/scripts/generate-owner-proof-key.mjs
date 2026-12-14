import { createHash, generateKeyPairSync } from 'node:crypto';

const { privateKey, publicKey } = generateKeyPairSync('ed25519');
const privateDer = privateKey.export({ format: 'der', type: 'pkcs8' });
const publicDer = publicKey.export({ format: 'der', type: 'spki' });
const fingerprint = createHash('sha256').update(publicDer).digest('hex');

console.log('OWNER_PROOF_PRIVATE_KEY_B64=' + privateDer.toString('base64'));
console.log('Public key SHA-256 fingerprint=' + fingerprint);
console.error('Copy the private value directly into Render private environment settings. Do not commit it, paste it into chat, or save it in a handover.');
