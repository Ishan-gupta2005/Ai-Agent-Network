import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../src/db.js';
import { fingerprint, generateKeypair } from '../src/identity.js';
import { getAgent, listAgents, registerAgent, registerOwner } from '../src/registry.js';
import { seedNetwork } from '../src/seed.js';

function freshDb() {
  const db = openDb(':memory:');
  registerOwner(db, { id: 'school', name: 'Test School' });
  return db;
}

function profile(overrides = {}) {
  return {
    name: 'Quill',
    ownerId: 'school',
    publicKey: generateKeypair().publicKey,
    capabilities: { grading: 0.9 },
    scopes: ['task:work'],
    ...overrides,
  };
}

test('an agent\'s id is the fingerprint of its public key', () => {
  const db = freshDb();
  const input = profile();
  const agent = registerAgent(db, input);
  assert.equal(agent.id, fingerprint(input.publicKey));
  assert.equal(agent.owner.name, 'Test School');
  assert.equal(agent.status, 'active');
});

test('a taken name cannot be registered again, whatever the letter case', () => {
  const db = freshDb();
  registerAgent(db, profile());
  assert.throws(() => registerAgent(db, profile({ name: 'QUILL' })), /already taken/);
});

test('the same public key cannot be registered twice', () => {
  const db = freshDb();
  const input = profile();
  registerAgent(db, input);
  assert.throws(() => registerAgent(db, { ...input, name: 'Copycat' }), /already registered/);
});

test('unknown owners, scopes, and capabilities are refused', () => {
  const db = freshDb();
  assert.throws(() => registerAgent(db, profile({ ownerId: 'nobody' })), /Unknown owner/);
  assert.throws(() => registerAgent(db, profile({ scopes: ['root:everything'] })), /Unknown scope/);
  assert.throws(() => registerAgent(db, profile({ capabilities: { hacking: 1 } })), /Unknown capability/);
  assert.throws(() => registerAgent(db, profile({ capabilities: { grading: 7 } })), /between 0 and 1/);
});

test('public profiles never contain a private key', () => {
  const db = openDb(':memory:');
  seedNetwork(db);
  const profiles = JSON.stringify(listAgents(db));
  assert.equal(profiles.includes('PRIVATE KEY'), false);
});

test('the seed roster includes a paused agent and one missing a scope', () => {
  const db = openDb(':memory:');
  const agents = seedNetwork(db);
  const byName = Object.fromEntries(agents.map((agent) => [agent.name, agent]));
  assert.equal(agents.length, 7);
  assert.equal(byName.Pico.status, 'paused');
  assert.equal(byName.Rook.scopes.includes('quiz:read'), false);
  assert.deepEqual(getAgent(db, byName.Orion.id), byName.Orion);
});
