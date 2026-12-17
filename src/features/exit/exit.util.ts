export class ExitUtil {
  static accountDeactivationTime(lastWorkingDate: Date): Date {
    const date = new Date(lastWorkingDate);
    if (Number.isNaN(date.getTime())) {
      throw new Error('Invalid last working date');
    }
    return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate(), 18));
  }
}
