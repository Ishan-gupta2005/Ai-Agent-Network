// Terminal output shared by the demo and attack commands.

import { styleText } from 'node:util';
import { getAgent } from '../src/registry.js';

export const bold = (text) => styleText('bold', String(text));

export function heading(text) {
  console.log(`\n${styleText(['bold', 'cyan'], `=== ${text} ===`)}\n`);
}

function colorFor({ type, detail }) {
  if (type === 'gate.accepted') return 'gray';
  if (/rejected|halted|failed|status_changed|attack/.test(type)) return 'red';
  if (type === 'trust.changed') return detail.after < detail.before ? 'red' : 'yellow';
  if (type === 'discovery.ranked') return 'magenta';
  return 'green';
}

/** One audit event per line. Accepted messages are routine, so they are kept short. */
export function printEvent(db, event) {
  const { seq, type, actor, reasoning, detail } = event;
  const text =
    type === 'gate.accepted'
      ? `${getAgent(db, actor).name} → ${getAgent(db, detail.to ?? '')?.name ?? 'network'}: ${detail.messageType}, all checks passed`
      : reasoning;
  console.log(`${String(seq).padStart(3)}  ${styleText(colorFor(event), type.padEnd(20))} ${text}`);
}
