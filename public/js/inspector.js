// The message inspector: the real signed envelope behind an audit event, and whose key signed it.

import { get } from './api.js';
import { el, update } from './dom.js';

const dialog = document.getElementById('inspector');

dialog.addEventListener('click', (event) => {
  if (event.target === dialog) dialog.close(); // a click on the backdrop
});

export async function openInspector(seq) {
  update(dialog, renderMessage(await get(`/events/${seq}/envelope`)));
  if (!dialog.open) dialog.showModal();
}

function renderMessage({ seq, accepted, reasoning, envelope, claimedSender, actualSigner, signatureValid }) {
  return el(
    'div',
    { class: 'window-body' },
    el(
      'header',
      {},
      el('h2', {}, `Signed message, event ${seq}`),
      el('button', { type: 'button', class: 'button small', 'data-key': 'close', onclick: () => dialog.close() }, 'Close'),
    ),
    el(
      'div',
      { class: `verdict ${!signatureValid ? 'critical' : accepted ? 'good' : 'serious'}` },
      el('strong', {}, signatureHeadline(claimedSender, actualSigner, signatureValid, accepted)),
      el('span', {}, `Gate decision. ${reasoning}`),
    ),
    el('h3', {}, 'Whose key is it?'),
    fields([
      ['Claims to be', identity(claimedSender, 'Not a registered agent')],
      ['Really signed by', identity(actualSigner, 'A key the network has never seen')],
    ]),
    el('h3', {}, 'The envelope'),
    fields([
      ['from', code(envelope?.from)],
      ['to', code(envelope?.to ?? 'the network itself')],
      ['type', code(envelope?.type)],
      ['nonce', code(envelope?.nonce)],
      ['ts', [code(envelope?.ts), el('span', { class: 'muted' }, new Date(envelope?.ts).toLocaleString())]],
      ['sig (Ed25519)', code(envelope?.sig)],
    ]),
    el('p', { class: 'muted' }, 'The signature covers every other field, so changing any of them breaks it. It was checked again just now, when you opened this window.'),
    el('details', {}, el('summary', {}, 'Payload'), el('pre', {}, JSON.stringify(envelope?.payload, null, 2) ?? 'none')),
    claimedSender &&
      el('details', {}, el('summary', {}, `${claimedSender.name}'s registered public key`), el('pre', {}, claimedSender.publicKey.trim())),
  );
}

function signatureHeadline(claimed, signer, valid, accepted) {
  if (valid && !accepted) return '✕ The signature is genuine, but the gate refused the message';
  if (valid) return `✓ The signature is genuine: ${claimed.name} signed this`;
  if (!claimed) return '✕ The sender is not a registered agent';
  if (signer) return `✕ Forged: it says ${claimed.name}, but ${signer.name} signed it`;
  return `✕ Forged: it says ${claimed.name}, but ${claimed.name}'s key did not sign it`;
}

function identity(agent, fallback) {
  if (!agent) return fallback;
  return [el('strong', {}, agent.name), el('span', { class: 'muted' }, 'Public key fingerprint ', code(agent.fingerprint))];
}

function code(value) {
  return el('code', {}, String(value ?? 'missing'));
}

function fields(rows) {
  return el(
    'table',
    { class: 'fields' },
    el('tbody', {}, rows.map(([name, value]) => el('tr', {}, el('th', { scope: 'row' }, name), el('td', {}, value)))),
  );
}
