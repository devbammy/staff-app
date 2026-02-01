import multer from 'multer';

const storage = multer.diskStorage({});

const allowedTypes = ['image/', 'application/pdf'];

const upload = multer({
  storage,
  limits: { fileSize: 2 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const isAllowed = allowedTypes.some((type) =>
      file.mimetype.startsWith(type)
    );

    if (isAllowed) {
      cb(null, true);
    } else {
      cb(new Error('Unsupported file type'), false);
    }
  },
});

export default upload;
