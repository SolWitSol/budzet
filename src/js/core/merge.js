import { CURRENCIES, sortByOrder } from './model.js';

// Three-way merge of two copies of the budget edited on different devices.
// base = the last version both sides agreed on (null when they never synced), local and remote = current copies.
// Rules: what only one side changed wins; when both changed the same item, the local edit wins;
// an item deleted on one side stays deleted unless the other side edited it meanwhile.

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

function mergeList(baseList, localList, remoteList, key) {
  const index = (list) => new Map((list || []).map((x) => [x[key], x]));
  const B = index(baseList);
  const L = index(localList);
  const R = index(remoteList);
  const order = [...R.keys(), ...[...L.keys()].filter((k) => !R.has(k))];
  const out = [];
  for (const k of order) {
    const b = B.get(k);
    const l = L.get(k);
    const r = R.get(k);
    if (l && r) out.push(!same(b, l) ? l : r);
    else if (l && !r) { if (!b || !same(b, l)) out.push(l); } // added locally, or edited locally while deleted remotely
    else if (!l && r) { if (!b || !same(b, r)) out.push(r); } // added remotely, or edited remotely while deleted locally
  }
  return out;
}

/** Flat set of marks ({key: true}): what only one side changed wins, local wins on a clash. */
function mergeSet(base, local, remote) {
  const out = {};
  for (const k of new Set([...Object.keys(base || {}), ...Object.keys(local || {}), ...Object.keys(remote || {})])) {
    const b = Boolean(base?.[k]);
    const l = Boolean(local?.[k]);
    const r = Boolean(remote?.[k]);
    if (l !== b ? l : r) out[k] = true;
  }
  return out;
}

/** Puts back accounts/categories that a kept entry still needs (e.g. deleted on one device, used on the other). */
function repairReferences(result, ...sources) {
  const need = (list, ids) => {
    const have = new Set(result[list].map((x) => x.id));
    for (const id of ids) {
      if (!id || have.has(id)) continue;
      const found = sources.map((s) => s?.[list]?.find((x) => x.id === id)).find(Boolean);
      if (found) { result[list].push(found); have.add(id); }
    }
  };
  need('accounts', result.transactions.flatMap((t) => [t.accountId, t.toAccountId]));
  need('categories', result.transactions.map((t) => t.categoryId));
}

export function mergeStates(base, local, remote) {
  if (!remote) return local;
  if (!local) return remote;
  const b = base || { accounts: [], categories: [], transactions: [], recurring: [], snapshots: [], fx: {}, settings: {}, paid: {} };
  const result = {
    ...remote,
    accounts: sortByOrder(mergeList(b.accounts, local.accounts, remote.accounts, 'id')),
    categories: sortByOrder(mergeList(b.categories, local.categories, remote.categories, 'id')),
    paid: mergeSet(b.paid, local.paid, remote.paid),
    transactions: mergeList(b.transactions, local.transactions, remote.transactions, 'id'),
    recurring: mergeList(b.recurring, local.recurring, remote.recurring, 'id'),
    snapshots: mergeList(b.snapshots, local.snapshots, remote.snapshots, 'month').sort((x, y) => x.month.localeCompare(y.month)),
    fx: {},
    settings: !same(b.settings, local.settings) ? local.settings : remote.settings,
    savedAt: [local.savedAt, remote.savedAt].filter(Boolean).sort().pop() || null,
  };
  for (const cur of CURRENCIES) {
    result.fx[cur] = !same(b.fx?.[cur], local.fx?.[cur]) ? local.fx[cur] : remote.fx[cur];
  }
  repairReferences(result, local, remote, base);
  return result;
}
