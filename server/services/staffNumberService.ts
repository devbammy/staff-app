import Staff from '../models/Staff.js';
import {
  formatStaffNumber,
  raiseStaffNumberCounter,
  staffNumberValue,
} from '../lib/staffNumber.js';

/**
 * Give staff numbers to people who were added before numbers existed, in
 * order of start date (then when the account was made). Safe to run again:
 * people who already have a number keep it. Returns how many were numbered.
 */
export const numberExistingStaff = async () => {
  const numbered = await Staff.find({ staffNumber: { $type: 'string' } })
    .select('staffNumber')
    .lean();
  let next = numbered.reduce((m, s) => Math.max(m, staffNumberValue(s.staffNumber)), 0);

  const missing = await Staff.find({
    role: { $ne: 'admin' },
    $or: [{ staffNumber: { $exists: false } }, { staffNumber: null }],
  })
    .select('_id startDate createdAt')
    .lean();
  missing.sort(
    (a, b) =>
      (a.startDate?.getTime() ?? a.createdAt?.getTime() ?? 0) -
        (b.startDate?.getTime() ?? b.createdAt?.getTime() ?? 0) ||
      String(a._id).localeCompare(String(b._id)),
  );
  for (const s of missing) {
    next += 1;
    await Staff.updateOne(
      { _id: s._id },
      { $set: { staffNumber: formatStaffNumber(next) } },
    );
  }
  await raiseStaffNumberCounter(next);
  return missing.length;
};
