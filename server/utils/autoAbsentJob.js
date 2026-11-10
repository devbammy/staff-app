import cron from 'node-cron';
import Attendance from '../models/Attendance.js';
import Staff from '../models/Staff.js';
import Leave from '../models/Leave.js';
import { handleSalaryDeduction } from '../utils/salaryDeduction.js';

// export default function startAutoAbsentJob() {
//   // ⏰ 9:32 AM Lagos is 8:32 AM UTC.
//   // Adjust the cron expression to '32 8 * * *' if your server is UTC.
//   cron.schedule('32 8 * * *', async () => {
//     try {
//       const now = new Date();

//       // 1️⃣ Normalize to UTC Midnight (The Standard)
//       const startOfDay = new Date(now);
//       startOfDay.setUTCHours(0, 0, 0, 0);

//       const endOfDay = new Date(now);
//       endOfDay.setUTCHours(23, 59, 59, 999);

//       // 🚫 Use getUTCDay to stay consistent
//       const day = now.getUTCDay();
//       if (day === 0 || day === 6) return;

//       const allStaff = await Staff.find({}, '_id name');

//       // 2️⃣ Find who already has a record (Clocked-in, Late, or Weekend)
//       const existing = await Attendance.find(
//         {
//           date: { $gte: startOfDay, $lte: endOfDay },
//         },
//         'staff status'
//       );

//       const recordedStaff = new Set(existing.map((a) => a.staff.toString()));

//       for (const staff of allStaff) {
//         const staffId = staff._id.toString();

//         if (recordedStaff.has(staffId)) continue;

//         // 3️⃣ Check Leave (ensure dates in Leave model are also UTC-normalized)
//         const onLeave = await Leave.findOne({
//           staff: staffId,
//           status: 'approved',
//           startDate: { $lte: endOfDay },
//           endDate: { $gte: startOfDay },
//         });

//         if (onLeave) {
//           await Attendance.create({
//             staff: staffId,
//             date: startOfDay,
//             status: 'pending', // Or 'leave' if you have that status
//           });
//           continue;
//         }

//         // 4️⃣ Mark ABSENT and Deduct
//         // Since we are creating a NEW record here, we don't need findOneAndUpdate
//         const absentRecord = await Attendance.create({
//           staff: staffId,
//           date: startOfDay,
//           status: 'absent',
//           salaryDeducted: true, // Mark true immediately since we call handleSalaryDeduction
//         });

//         await handleSalaryDeduction(staffId, startOfDay, 500, 'Absent');

//         console.log(`💸 ${staff.name} marked absent. ₦500 deducted.`);
//       }

//       console.log('✅ Auto-absent job completed.');
//     } catch (err) {
//       console.error('❌ Auto-absent job error:', err);
//     }
//   });
// }

export default function startAutoAbsentJob() {
  // 🕙 10:00 AM Lagos → 09:00 UTC
  cron.schedule('0 9 * * 1-5', async () => {
    try {
      const now = new Date();

      const startOfDay = new Date(now);
      startOfDay.setUTCHours(0, 0, 0, 0);

      const endOfDay = new Date(now);
      endOfDay.setUTCHours(23, 59, 59, 999);

      // 🚫 Skip weekends
      const day = now.getUTCDay();
      if (day === 0 || day === 6) return;

      // 👥 Get all staff
      const allStaff = await Staff.find({}, '_id name');

      // 📊 Get today's attendance records
      const records = await Attendance.find(
        {
          date: { $gte: startOfDay, $lte: endOfDay },
        },
        'staff status clockInTime salaryDeducted',
      );

      // Map for quick lookup
      const recordMap = new Map();
      records.forEach((r) => {
        recordMap.set(r.staff.toString(), r);
      });

      for (const staff of allStaff) {
        // Isolate failures per staff member so one bad record can't abort the run [BUG-03]
        try {
          const staffId = staff._id.toString();
          const record = recordMap.get(staffId);

          // 🏖️ Check leave
          const onLeave = await Leave.findOne({
            staff: staffId,
            status: 'approved',
            startDate: { $lte: endOfDay },
            endDate: { $gte: startOfDay },
          });

          if (onLeave) {
            // Optional: create leave record if none exists
            if (!record) {
              await Attendance.create({
                staff: staffId,
                date: startOfDay,
                status: 'leave',
              });
            }
            continue;
          }

          // ✅ Case 1: No record at all → ABSENT
          if (!record) {
            await Attendance.create({
              staff: staffId,
              date: startOfDay,
              status: 'absent',
              salaryDeducted: true,
            });

            await handleSalaryDeduction(
              staffId,
              startOfDay,
              500,
              'Absent (no clock-in)',
            );

            console.log(`💸 ${staff.name} marked absent (no record).`);
            continue;
          }

          // ✅ Case 2: Record exists but NO clock-in → ABSENT
          if (!record.clockInTime) {
            await Attendance.findOneAndUpdate(
              { staff: staffId, date: startOfDay },
              {
                $set: {
                  status: 'absent',
                  salaryDeducted: true,
                },
              },
            );

            if (!record.salaryDeducted) {
              await handleSalaryDeduction(
                staffId,
                startOfDay,
                500,
                'Absent (no clock-in)',
              );
            }

            console.log(`💸 ${staff.name} updated to absent.`);
            continue;
          }

          // ✅ Case 3: Already clocked in → do nothing
        } catch (staffErr) {
          console.error(
            `❌ Auto-absent failed for staff ${staff._id} (${staff.name}):`,
            staffErr,
          );
        }
      }

      console.log('✅ Auto-absent job completed.');
    } catch (err) {
      console.error('❌ Auto-absent job error:', err);
    }
  });
}
