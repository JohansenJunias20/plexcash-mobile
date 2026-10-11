/**
 * Tipe bonus karyawan. Harus sama dengan website:
 * Server/view/Components/core/Master/Karyawan/Jadwal/bonusTypeConfig.ts
 */
export interface BonusTypeConfig {
  value: string;
  label: string;
  description: string;
}

export const BONUS_TYPES: BonusTypeConfig[] = [
  {
    value: 'weekly_full_late_ok',
    label: 'Bonus Mingguan Full (Terlambat Boleh)',
    description: 'Karyawan harus hadir setiap hari dalam seminggu. Terlambat diperbolehkan.',
  },
  {
    value: 'weekly_perfect_no_late',
    label: 'Bonus Mingguan Full (Terlambat Tidak Boleh)',
    description: 'Karyawan harus hadir tepat waktu setiap hari dalam seminggu. Tidak boleh terlambat.',
  },
  {
    value: 'monthly_full_late_ok',
    label: 'Bonus Bulanan Full (Terlambat Boleh)',
    description: 'Karyawan harus hadir setiap hari dalam sebulan. Terlambat diperbolehkan.',
  },
  {
    value: 'monthly_perfect_no_late',
    label: 'Bonus Bulanan Full (Terlambat Tidak Boleh)',
    description: 'Karyawan harus hadir tepat waktu setiap hari dalam sebulan. Tidak boleh terlambat.',
  },
];

export const getBonusTypeLabel = (value: string): string =>
  BONUS_TYPES.find((b) => b.value === value)?.label ?? value;

export const getBonusTypeDescription = (value: string): string =>
  BONUS_TYPES.find((b) => b.value === value)?.description ?? '';
