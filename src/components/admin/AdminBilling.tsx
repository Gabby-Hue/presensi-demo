// Menu superadmin: Ringkasan pelanggan dan Tagihan (semua PT).
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, TouchableOpacity, View } from 'react-native';
import { Text } from '../ui/Text';
import { Card } from '../ui/Card';
import { Button } from '../ui/Button';
import { colors, fontSize, radius, spacing } from '../../theme';
import { BillingCompany, BillingService, Invoice, activeStatus, monthlyAmount, rupiah, tanggal } from '../../services/billingService';
import type { BillingData } from '../../services/billingService';
import { fail, select, succeed } from '../../services/feedbackService';

function useBilling() {
  const [data, setData] = useState<BillingData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = async () => {
    try {
      setData(await BillingService.load());
      setError(null);
    } catch (e: any) {
      setError(e?.message || 'Gagal memuat data tagihan.');
    }
  };
  useEffect(() => { load(); }, []);
  return { data, error, load };
}

const monthly = (c: BillingCompany, d: BillingData) => monthlyAmount(c, d.plans);

const Loading: React.FC<{ error: string | null }> = ({ error }) =>
  error ? <Text style={styles.error}>{error}</Text> : <ActivityIndicator color={colors.primary} style={{ marginTop: spacing.xl }} />;

export const AdminBillingOverview: React.FC<{ onOpen: (tab: 'companies' | 'invoices') => void }> = ({ onOpen }) => {
  const { data, error } = useBilling();
  if (!data) return <Loading error={error} />;

  const paid = data.companies;
  const withStatus = paid.map((c) => ({ c, st: activeStatus(c.activeUntil) }));
  const live = withStatus.filter((x) => x.st.tone !== 'bad');
  const unpaid = data.companies.flatMap((c) => c.invoices.filter((i) => i.status === 'unpaid'));
  const attention = withStatus
    .filter((x) => x.st.tone === 'warn' || x.st.tone === 'bad')
    .sort((a, b) => (a.c.activeUntil || '').localeCompare(b.c.activeUntil || ''));

  const tiles = [
    { label: 'Pendapatan per bulan', value: rupiah(live.reduce((s, x) => s + monthly(x.c, data), 0)), sub: `${live.length} PT berlangganan` },
    { label: 'Karyawan terdaftar', value: String(live.reduce((s, x) => s + x.c.users, 0)), sub: 'di PT berlangganan' },
    { label: 'Belum dibayar', value: rupiah(unpaid.reduce((s, i) => s + i.amount, 0)), sub: `${unpaid.length} tagihan`, tab: 'invoices' as const },
    { label: 'Terkunci', value: String(withStatus.filter((x) => x.st.tone === 'bad').length), sub: 'PT lewat masa tenggang', tab: 'companies' as const },
  ];

  return (
    <View>
      <View style={styles.tiles}>
        {tiles.map((t) => (
          <TouchableOpacity
            key={t.label}
            style={styles.tile}
            disabled={!t.tab}
            onPress={() => t.tab && onOpen(t.tab)}
            accessibilityRole={t.tab ? 'button' : undefined}
          >
            <Text style={styles.tileLabel}>{t.label}</Text>
            <Text style={styles.tileValue}>{t.value}</Text>
            <Text style={styles.muted}>{t.sub}</Text>
          </TouchableOpacity>
        ))}
      </View>

      <Card title="Perlu ditindaklanjuti" subtitle="Masa aktif habis dalam 7 hari, sedang masa tenggang, atau sudah terkunci.">
        {attention.length === 0 && <Text style={styles.muted}>Semua PT aman.</Text>}
        {attention.map(({ c, st }) => (
          <TouchableOpacity key={c.id} style={styles.row} onPress={() => { select(); onOpen('companies'); }} accessibilityRole="button">
            <View style={styles.grow}>
              <Text style={styles.rowTitle}>{c.name}</Text>
              <Text style={[styles.small, st.tone === 'bad' ? styles.bad : styles.warn]}>{st.text}</Text>
            </View>
            <Text style={styles.amount}>{rupiah(monthly(c, data))}/bln</Text>
          </TouchableOpacity>
        ))}
      </Card>

      <Card title="Komposisi paket">
        {data.plans.map((p) => {
          const n = paid.filter((c) => c.planCode === p.code).length;
          return (
            <View key={p.code} style={styles.row}>
              <Text style={[styles.rowTitle, styles.grow]}>{p.name}</Text>
              <Text style={styles.muted}>{n} PT</Text>
            </View>
          );
        })}
        <View style={styles.row}>
          <Text style={[styles.rowTitle, styles.grow]}>Add-on gaji</Text>
          <Text style={styles.muted}>{paid.filter((c) => c.addons.includes('payroll')).length} PT</Text>
        </View>
      </Card>
    </View>
  );
};

type Filter = 'unpaid' | 'paid' | 'all';

export const AdminInvoiceList: React.FC = () => {
  const { data, error, load } = useBilling();
  const [filter, setFilter] = useState<Filter>('unpaid');
  const [busy, setBusy] = useState<number | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  if (!data) return <Loading error={error} />;

  const rows: Array<{ c: BillingCompany; i: Invoice }> = data.companies
    .flatMap((c) => c.invoices.map((i) => ({ c, i })))
    .filter(({ i }) => filter === 'all' || i.status === filter)
    .sort((a, b) => b.i.id - a.i.id);

  const pay = async (i: Invoice) => {
    select();
    setBusy(i.id);
    setMsg(null);
    try {
      await BillingService.markPaid(i.id);
      succeed();
      await load();
    } catch (e: any) {
      fail();
      setMsg(e?.message || 'Gagal.');
    } finally {
      setBusy(null);
    }
  };

  const FILTERS: Array<[Filter, string]> = [['unpaid', 'Belum bayar'], ['paid', 'Lunas'], ['all', 'Semua']];
  return (
    <Card title="Tagihan" subtitle="Tagihan baru dibuat dari menu PT & paket.">
      <View style={styles.filters}>
        {FILTERS.map(([k, label]) => (
          <TouchableOpacity
            key={k}
            style={[styles.chip, filter === k && styles.chipOn]}
            onPress={() => { select(); setFilter(k); }}
            accessibilityRole="button"
            accessibilityState={{ selected: filter === k }}
          >
            <Text style={[styles.chipText, filter === k && styles.chipTextOn]}>{label}</Text>
          </TouchableOpacity>
        ))}
      </View>
      {msg && <Text style={styles.error}>{msg}</Text>}
      {rows.length === 0 && <Text style={styles.muted}>Tidak ada tagihan.</Text>}
      {rows.map(({ c, i }) => (
        <View key={i.id} style={styles.row}>
          <View style={styles.grow}>
            <Text style={styles.rowTitle}>{c.name}</Text>
            <Text style={styles.muted}>
              INV-{String(i.id).padStart(4, '0')} · {i.planName}, {i.users} karyawan · {tanggal(i.periodStart)} - {tanggal(i.periodEnd)}
            </Text>
            <Text style={[styles.small, i.status === 'paid' ? styles.ok : styles.warn]}>{i.status === 'paid' ? 'Lunas' : 'Belum bayar'}</Text>
          </View>
          <Text style={styles.amount}>{rupiah(i.amount)}</Text>
          {i.status === 'unpaid' && (
            <Button title="Tandai lunas" fullWidth={false} loading={busy === i.id} onPress={() => pay(i)} />
          )}
        </View>
      ))}
    </Card>
  );
};

const styles = StyleSheet.create({
  tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md, marginBottom: spacing.lg },
  tile: {
    flexGrow: 1, flexBasis: 200, padding: spacing.lg, borderRadius: radius.lg, backgroundColor: colors.surface,
    borderWidth: 1, borderColor: colors.border, gap: 2,
  },
  tileLabel: { fontSize: fontSize.sm, color: colors.muted, fontWeight: '500' },
  tileValue: { fontSize: 26, fontWeight: '700', color: colors.ink, letterSpacing: -0.5 },
  row: {
    flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.md,
    paddingVertical: spacing.sm, borderTopWidth: 1, borderTopColor: colors.border, minHeight: 44,
  },
  grow: { flexGrow: 1, flexShrink: 1, flexBasis: 200, minWidth: 0, gap: 2 },
  rowTitle: { fontSize: fontSize.md, fontWeight: '600', color: colors.ink },
  amount: { fontSize: fontSize.md, fontWeight: '600', color: colors.ink },
  muted: { fontSize: fontSize.sm, color: colors.muted },
  small: { fontSize: fontSize.xs, fontWeight: '600' },
  ok: { color: colors.successInk },
  warn: { color: colors.warningInk },
  bad: { color: colors.dangerInk },
  error: { fontSize: fontSize.sm, color: colors.dangerInk, marginBottom: spacing.sm },
  filters: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginBottom: spacing.md },
  chip: { minHeight: 36, paddingHorizontal: spacing.md, justifyContent: 'center', borderRadius: 999, borderWidth: 1, borderColor: colors.border },
  chipOn: { backgroundColor: colors.primarySoft, borderColor: colors.primaryBorder },
  chipText: { fontSize: fontSize.sm, color: colors.muted, fontWeight: '500' },
  chipTextOn: { color: colors.primaryDark },
});
