/**
 * Calculate the number of working days between two dates (excluding weekends)
 * @param startDate - Start date of leave
 * @param endDate - End date of leave
 * @returns Number of working days
 */
export function calculateWorkingDays(startDate: string | Date, endDate: string | Date): number {
  const start = typeof startDate === 'string' ? new Date(startDate) : startDate;
  const end = typeof endDate === 'string' ? new Date(endDate) : endDate;

  let workingDays = 0;
  const currentDate = new Date(start);

  // Include both start and end dates
  while (currentDate <= end) {
    const dayOfWeek = currentDate.getDay();
    // 0 = Sunday, 6 = Saturday
    if (dayOfWeek !== 0 && dayOfWeek !== 6) {
      workingDays++;
    }
    currentDate.setDate(currentDate.getDate() + 1);
  }

  return workingDays;
}

export function calculateLeaveDays(startDate: string | Date, endDate: string | Date, period?: string | null): number {
  const start = new Date(startDate);
  const end = new Date(endDate);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || start > end) {
    return 0;
  }
  const startDay = start.toISOString().slice(0, 10);
  const endDay = end.toISOString().slice(0, 10);
  const isHalfDay = period === 'half_day_morning' || period === 'half_day_afternoon';
  if (isHalfDay && startDay !== endDay) {
    return 0;
  }
  let days = 0;
  const current = new Date(`${startDay}T00:00:00Z`);
  const last = new Date(`${endDay}T00:00:00Z`);
  while (current <= last) {
    const weekday = current.getUTCDay();
    if (weekday !== 0 && weekday !== 6) {
      days += 1;
    }
    current.setUTCDate(current.getUTCDate() + 1);
  }
  return isHalfDay ? days * 0.5 : days;
}

/**
 * Validate leave request dates
 * @param startDate - Start date
 * @param endDate - End date
 * @returns Error message if invalid, null if valid
 */
export function validateLeaveDates(startDate: string | Date, endDate: string | Date, now = new Date()): string | null {
  const start = typeof startDate === 'string' ? new Date(startDate) : startDate;
  const end = typeof endDate === 'string' ? new Date(endDate) : endDate;

  if (start > end) {
    return 'End date must be after start date';
  }

  const today = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Lagos',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
  const startDay = start.toISOString().slice(0, 10);
  if (startDay.slice(0, 4) !== today.slice(0, 4)) {
    return 'Leave start date must be in the current year';
  }

  if (startDay < today) {
    return 'Leave start date cannot be in the past';
  }

  return null;
}
