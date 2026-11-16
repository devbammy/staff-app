import multer from 'multer';

const storage = multer.diskStorage({});

const allowedMimeTypes = [
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
];

const upload = multer({
  storage,
  limits: {
    fileSize: 500 * 1024, // 500KB max
  },
  fileFilter: (req, file, cb) => {
    if (file.mimetype.startsWith('image/') || allowedMimeTypes.includes(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error('Unsupported file type'));
    }
  },
});

export default upload;

/** Document vault uploads: PDF, Word or images up to 5MB. */
export const documentUpload = multer({
  storage,
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    if (file.mimetype.startsWith('image/') || allowedMimeTypes.includes(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error('Unsupported file type'));
    }
  },
});

/** Profile photos: JPG, PNG or WebP up to 5MB [ID cards]. */
export const photoUpload = multer({
  storage,
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    if (['image/jpeg', 'image/png', 'image/webp'].includes(file.mimetype)) cb(null, true);
    else cb(new Error('Upload a JPG, PNG or WebP photo'));
  },
});

/** Staff import: a CSV or XLSX file up to 1MB, kept in memory. */
export const spreadsheetUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const ok =
      /\.(csv|xlsx)$/i.test(file.originalname) ||
      [
        'text/csv',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      ].includes(file.mimetype);
    if (ok) cb(null, true);
    else cb(new Error('Upload a .csv or .xlsx file'));
  },
});
