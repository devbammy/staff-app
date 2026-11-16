// Give staff numbers (STO-0001 ...) to people added before numbers existed,
// and issue ID cards to anyone without one. Never reads .env.
//
//   TARGET_URI="mongodb+srv://.../startech" npx tsx scripts/number-staff.ts
//
// Safe to run again. Ask the owner before running it against production.
import mongoose from 'mongoose';

const main = async () => {
  const uri = process.env.TARGET_URI;
  if (!uri) throw new Error('Set TARGET_URI (the database to update).');
  await mongoose.connect(uri);
  const { numberExistingStaff } = await import('../services/staffNumberService.js');
  const { issueMissingCards } = await import('../services/idCardService.js');
  const numbered = await numberExistingStaff();
  const cards = await issueMissingCards();
  console.log(`Numbered ${numbered} people; issued ${cards} ID cards.`);
  await mongoose.disconnect();
};

main().catch(async (err) => {
  console.error(err);
  await mongoose.disconnect();
  process.exit(1);
});
