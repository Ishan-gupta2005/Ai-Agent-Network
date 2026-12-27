// The profile window: identity, permissions, and the full answer to "why this trust score?"

import { get } from './api.js';
import { statusBadge } from './agents.js';
import { el, update } from './dom.js';

const dialog = document.getElementById('profile');
let openId = null;

dialog.addEventListener('close', () => (openId = null));
dialog.addEventListener('click', (event) => {
  if (event.target === dialog) dialog.close(); // a click on the backdrop
});

export async function openProfile(agentId) {
  openId = agentId;
  await refreshProfile();
  if (!dialog.open) dialog.showModal();
}

/** Keep an open profile current while the network changes. */
export async function refreshProfile() {
  const id = openId;
  if (!id) return;
  const [agent, trust] = await Promise.all([get(`/agents/${id}`), get(`/agents/${id}/trust`)]);
  if (id === openId) update(dialog, renderProfile(agent, trust));
}

function renderProfile(agent, trust) {
  return el(
    'div',
    { class: 'window-body' },
    el(
      'header',
      {},
      el('h2', {}, agent.name),
      statusBadge(agent.status),
      el('button', { type: 'button', class: 'button small', 'data-key': 'close', onclick: () => dialog.close() }, 'Close'),
    ),
    el('p', { class: 'muted' }, `Owned by ${agent.owner.name}`),
    trustSection(trust),
    el('h3', {}, 'Skills'),
    el('ul', {}, Object.entries(agent.capabilities).map(([skill, level]) => el('li', {}, `${skill}, level ${level}`))),
    el('h3', {}, 'Permissions granted by its owner'),
    el(
      'ul',
      { class: 'scopes' },
      agent.scopes.map(({ scope, allows }) => el('li', {}, el('code', {}, scope), ` ${allows}`)),
    ),
    el('h3', {}, 'Cryptographic identity'),
    agent.status === 'killed' && el('p', { class: 'revoked' }, 'This key is revoked for good. The gate refuses every message signed with it.'),
    el('p', {}, 'The id is the fingerprint of this Ed25519 public key. Nobody can act under it without the matching private key.'),
    el('p', {}, el('code', {}, agent.id)),
    el('pre', {}, agent.publicKey.trim()),
  );
}

function trustSection({ name, prior, items, formula, score }) {
  return el(
    'section',
    { class: 'trust' },
    el('h3', {}, `Why is ${name}'s trust ${score}?`),
    el(
      'table',
      { class: 'evidence' },
      el('thead', {}, el('tr', {}, ['Effect', 'Evidence', 'Weight', 'Quality', 'Decay'].map((h) => el('th', { scope: 'col' }, h)))),
      el(
        'tbody',
        {},
        el('tr', {}, el('td', {}, String(prior.score)), el('td', { colspan: 4 }, 'Every newcomer starts here')),
        items.map(({ effect, note, sourceName, weight, quality, decay }) =>
          el(
            'tr',
            {},
            el('td', { class: effect < 0 ? 'down' : 'up' }, `${effect < 0 ? '▼' : '▲'} ${Math.abs(effect)}`),
            el('td', {}, note, el('span', { class: 'muted' }, `From ${sourceName}`)),
            el('td', {}, String(weight)),
            el('td', {}, String(quality)),
            el('td', {}, String(decay)),
          ),
        ),
      ),
    ),
    el('p', { class: 'formula' }, `${formula} = `, el('strong', {}, String(score))),
    el(
      'p',
      { class: 'muted' },
      'Effect is how many points the score would move without that one item. Items share a ceiling of 100, so effects do not add up exactly.',
    ),
  );
}
