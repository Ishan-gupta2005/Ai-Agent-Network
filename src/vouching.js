// Vouching with skin in the game.
//
// Our Sybil defense gives newcomers no voice and no access to student data, which also
// traps honest newcomers. So a trusted agent may vouch for one: the newcomer gets a
// bounded trust boost and one trial job. If it misbehaves, the voucher loses trust too
// (see chargeVoucher in trust.js).

import { config } from './config.js';
import { getAgent } from './registry.js';
import { getTrust } from './trust.js';

/** Why this vouch is not allowed, as a sentence. Null if it is allowed. */
export function whyNotVouch(db, voucher, newcomer) {
  const { minVoucherTrust, maxOpenVouches } = config.vouch;
  const trust = getTrust(db, voucher.id);
  if (voucher.owner.id === newcomer.owner.id) {
    return `${voucher.name} and ${newcomer.name} have the same owner.`;
  }
  if (trust < minVoucherTrust) {
    return `${voucher.name}'s trust is ${trust}, and vouching needs ${minVoucherTrust}.`;
  }
  // A blank record means no second vouch, and no wiping away of past misconduct.
  if (db.prepare('SELECT 1 FROM evidence WHERE subject_id = ?').get(newcomer.id)) {
    return `${newcomer.name} is not a newcomer. It already has a record.`;
  }
  const open = listVouches(db).filter((v) => v.voucher.id === voucher.id && v.status === 'on trial').length;
  if (open >= maxOpenVouches) {
    return `${voucher.name} already backs ${open} untested newcomers, which is the limit.`;
  }
  return null;
}

/** Every vouch ever given: { voucher, newcomer, status }, newest first. */
export function listVouches(db) {
  return db
    .prepare("SELECT subject_id AS newcomerId, source_id AS voucherId FROM evidence WHERE kind = 'vouch' ORDER BY id DESC")
    .all()
    .map(({ newcomerId, voucherId }) => ({
      voucher: named(db, voucherId),
      newcomer: named(db, newcomerId),
      status: statusOf(db, newcomerId, voucherId),
    }));
}

function statusOf(db, newcomerId, voucherId) {
  const has = (kind, subjectId, sourceId) =>
    db
      .prepare('SELECT 1 FROM evidence WHERE kind = ? AND subject_id = ? AND source_id = COALESCE(?, source_id)')
      .get(kind, subjectId, sourceId) !== undefined;
  if (has('vouch_penalty', voucherId, newcomerId)) return 'betrayed';
  return has('verified_work', newcomerId, null) ? 'proved itself' : 'on trial';
}

/** Who vouched for this agent, while it has yet to finish a first job. Otherwise null. */
export function trialVoucher(db, agentId) {
  const vouch = listVouches(db).find(({ newcomer }) => newcomer.id === agentId);
  return vouch?.status === 'on trial' ? vouch.voucher : null;
}

function named(db, id) {
  return { id, name: getAgent(db, id).name };
}
