// Grup bakiyeleri ve borç sadeleştirme.
// Pozitif bakiye: alacaklı. Negatif bakiye: borçlu.

function netBalances(memberIds, expenses, payments) {
  const bal = new Map(memberIds.map((id) => [id, 0]));
  const add = (id, v) => bal.set(id, (bal.get(id) || 0) + v);
  for (const e of expenses) {
    add(e.payerId, e.amount);
    for (const s of e.shares) add(s.userId, -s.amount);
  }
  for (const p of payments) {
    add(p.fromId, p.amount);
    add(p.toId, -p.amount);
  }
  return bal;
}

// En az sayıda ödemeyle bütün borçları kapatan liste (açgözlü eşleştirme).
function simplifyDebts(bal) {
  const creditors = [];
  const debtors = [];
  for (const [id, v] of bal) {
    if (v > 0) creditors.push({ id, v });
    else if (v < 0) debtors.push({ id, v: -v });
  }
  const out = [];
  while (creditors.length && debtors.length) {
    creditors.sort((a, b) => b.v - a.v || a.id - b.id);
    debtors.sort((a, b) => b.v - a.v || a.id - b.id);
    const c = creditors[0];
    const d = debtors[0];
    const amt = Math.min(c.v, d.v);
    out.push({ fromId: d.id, toId: c.id, amount: amt });
    c.v -= amt;
    d.v -= amt;
    if (c.v === 0) creditors.shift();
    if (d.v === 0) debtors.shift();
  }
  return out;
}

module.exports = { netBalances, simplifyDebts };
