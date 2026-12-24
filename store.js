'use strict';
/**
 * store.js: one small data layer used by the whole SaaS.
 * - With Supabase configured it stores everything in your Supabase tables (run schema.sql once).
 * - Without Supabase it falls back to memory (data is lost on restart) so the site never crashes.
 */
const crypto = require('crypto');

function memoryStore() {
  const tables = {};
  const usage = new Map();
  const T = name => (tables[name] = tables[name] || []);
  const matches = (row, m) => Object.keys(m || {}).every(k => row[k] === m[k]);
  return {
    kind: 'memory',
    async insert(table, row) {
      const r = { id: crypto.randomUUID(), created_at: new Date().toISOString(), ...row };
      T(table).push(r);
      return { ...r };
    },
    async get(table, m) { const r = T(table).find(x => matches(x, m)); return r ? { ...r } : null; },
    async list(table, m, o = {}) {
      let rows = T(table).filter(x => matches(x, m)).map(x => ({ ...x }));
      const col = o.order || 'created_at';
      rows.sort((a, b) => (a[col] > b[col] ? 1 : a[col] < b[col] ? -1 : 0));
      if (o.desc !== false) rows.reverse();
      return rows.slice(0, o.limit || 1000);
    },
    async update(table, m, patch) {
      let n = 0;
      T(table).forEach(x => { if (matches(x, m)) { Object.assign(x, patch); n++; } });
      return n;
    },
    async del(table, m) {
      const before = T(table).length;
      tables[table] = T(table).filter(x => !matches(x, m));
      return before - tables[table].length;
    },
    async incUsage(accountId, kind, period, n = 1) {
      const k = [accountId, kind, period].join('|');
      usage.set(k, (usage.get(k) || 0) + n);
      return usage.get(k);
    },
    async getUsage(accountId, kind, period) { return usage.get([accountId, kind, period].join('|')) || 0; },
    async ready() { return true; }
  };
}

function supabaseStore(sb0) {
  // every SaaS table in Supabase is called zp_<name>; orders/contacts are used directly by server.js
  const sb = { from: n => sb0.from('zp_' + n), rpc: (fn, args) => sb0.rpc('zp_' + fn, args) };
  const fail = (e, what) => { throw new Error(`Database error (${what}): ${e.message}`); };
  return {
    kind: 'supabase',
    async insert(table, row) {
      const r = { id: crypto.randomUUID(), created_at: new Date().toISOString(), ...row };
      const { data, error } = await sb.from(table).insert([r]).select().single();
      if (error) fail(error, 'insert ' + table);
      return data;
    },
    async get(table, m) {
      let q = sb.from(table).select('*');
      for (const k of Object.keys(m || {})) q = q.eq(k, m[k]);
      const { data, error } = await q.limit(1);
      if (error) fail(error, 'get ' + table);
      return (data && data[0]) || null;
    },
    async list(table, m, o = {}) {
      let q = sb.from(table).select('*');
      for (const k of Object.keys(m || {})) q = q.eq(k, m[k]);
      q = q.order(o.order || 'created_at', { ascending: o.desc === false }).limit(o.limit || 1000);
      const { data, error } = await q;
      if (error) fail(error, 'list ' + table);
      return data || [];
    },
    async update(table, m, patch) {
      let q = sb.from(table).update(patch);
      for (const k of Object.keys(m || {})) q = q.eq(k, m[k]);
      const { data, error } = await q.select();
      if (error) fail(error, 'update ' + table);
      return (data || []).length;
    },
    async del(table, m) {
      let q = sb.from(table).delete();
      for (const k of Object.keys(m || {})) q = q.eq(k, m[k]);
      const { data, error } = await q.select();
      if (error) fail(error, 'delete ' + table);
      return (data || []).length;
    },
    async incUsage(accountId, kind, period, n = 1) {
      const { data, error } = await sb.rpc('increment_usage', { p_account: accountId, p_kind: kind, p_period: period, p_n: n });
      if (error) fail(error, 'increment_usage');
      return Number(data) || 0;
    },
    async getUsage(accountId, kind, period) {
      const { data, error } = await sb.from('usage').select('count').eq('account_id', accountId).eq('kind', kind).eq('period_key', period).limit(1);
      if (error) fail(error, 'usage');
      return (data && data[0] && Number(data[0].count)) || 0;
    },
    async ready() {
      const { error } = await sb.from('accounts').select('id').limit(1);
      return !error;
    }
  };
}

module.exports = { createStore: sb => (sb ? supabaseStore(sb) : memoryStore()), memoryStore };
