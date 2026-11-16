// Draw sample ID card PDFs for checking the design. No database.
//
//   npx tsx scripts/sample-id-card.ts <out-dir> [photo.jpg]
import fs from 'node:fs';
import path from 'node:path';
import { cardPdf, sheetPdf, type CardData } from '../services/idCardPdf.js';
import { DEFAULT_RETURN_ADDRESS } from '../validation/settingsSchemas.js';

const [outDir = '.', photoPath] = process.argv.slice(2);
const photo = photoPath ? fs.readFileSync(photoPath) : null;

const base: CardData = {
  company: 'StarTech One Nigeria Limited',
  name: 'Ngozi Adaeze Eze',
  jobTitle: 'Senior product designer',
  department: 'Design',
  staffNumber: 'STO-0042',
  photo,
  verifyUrl: 'https://staff.example.com/verify/Zx8kQm2P4rT6vW9yB1nD3fH5',
  issuedAt: new Date('2026-11-16T10:00:00Z'),
  returnAddress: DEFAULT_RETURN_ADDRESS,
};

const people: CardData[] = [
  base,
  {
    ...base,
    name: 'Emeka Nwosu',
    jobTitle: 'Engineering lead',
    department: 'Engineering',
    staffNumber: 'STO-0007',
    photo: null,
  },
  {
    ...base,
    name: 'Oluwaseun Abimbola Adekunle-Williams',
    jobTitle: 'Finance and administration officer',
    department: 'Finance',
    staffNumber: 'STO-0113',
  },
  {
    ...base,
    name: 'Kemi Alabi',
    jobTitle: null,
    department: null,
    staffNumber: 'STO-0120',
    photo: null,
  },
];

const main = async () => {
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, 'card.pdf'), await cardPdf(base));
  fs.writeFileSync(path.join(outDir, 'card-long-name.pdf'), await cardPdf(people[2]));
  fs.writeFileSync(path.join(outDir, 'sheet.pdf'), await sheetPdf(people));
  console.log('written to', outDir);
};
void main();
