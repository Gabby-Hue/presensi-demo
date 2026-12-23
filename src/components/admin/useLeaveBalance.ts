import { useEffect, useState } from 'react';
import { AttendanceService } from '../../services/attendanceService';
import { AttendanceRecord, ShiftSwap, UserProfile, WorkShift } from '../../types/attendance';
import { todayWIB } from '../../utils/dates';
import { leaveBalance, scheduleFor } from '../../utils/payroll';
import { swapOverrides } from '../../utils/shifts';

export type LeaveText = (userId: string, year?: number) => string;

/** Sisa cuti tiap karyawan ("8/12 hari"), kosong selama belum termuat. `reload` berubah berarti hitung ulang. */
export function useLeaveBalance(enabled: boolean, companyId: string | null | undefined, users: UserProfile[], reload: string): LeaveText {
  const [data, setData] = useState<{ records: AttendanceRecord[]; shifts: WorkShift[]; swaps: ShiftSwap[] } | null>(null);
  const thisYear = Number(todayWIB().slice(0, 4));
  useEffect(() => {
    if (!enabled || !companyId) return;
    let live = true;
    Promise.all([
      // Mulai Desember tahun lalu: izin yang melewati tahun baru tersimpan di tanggal mulainya
      AttendanceService.getAllAttendances({ companyId, startDate: `${thisYear - 1}-12-01`, leaveOnly: true, strict: true }),
      AttendanceService.getShifts(companyId),
      AttendanceService.getShiftSwaps({ companyId, fromDate: `${thisYear}-01-01`, status: ['approved'] }),
    ])
      .then(([records, shifts, swaps]) => live && setData({ records, shifts, swaps }))
      .catch(() => {}); // gagal dimuat: angka lama dibiarkan, atau tidak tampil
    return () => {
      live = false;
    };
  }, [enabled, companyId, thisYear, reload]);

  return (userId, year = thisYear) => {
    const user = users.find((u) => u.id === userId);
    if (!data || !user) return '';
    const sched = { ...user, shiftOverrides: swapOverrides(data.swaps, userId) };
    return leaveBalance(user, data.records, year, (d) => !scheduleFor(sched, d, data.shifts).workday) + (year === thisYear ? '' : ` di ${year}`);
  };
}
