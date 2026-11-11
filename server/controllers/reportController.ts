import type { RequestHandler } from 'express';
import { respondWithError } from '../lib/errors.js';
import { v2 as cloudinary } from 'cloudinary';
import Report from '../models/Report.js';
import fs from 'fs';

export const createReport: RequestHandler = async (req, res) => {
  try {
    const { title, department, message } = req.body;
    const file = req.file;
    const staffId = req.staff!.id;

    if (!file) {
      return res
        .status(400)
        .json({ success: false, message: 'Report file is required' });
    }

    // Upload the report file directly to Cloudinary
    const uploadedFile = await cloudinary.uploader.upload(file.path, {
      folder: 'staff-reports',
      resource_type: 'auto',
    });

    // 2. ✅ CRITICAL: Delete the file from your local server after upload
    if (fs.existsSync(file.path)) {
      fs.unlinkSync(file.path);
    }

    // 3. Create record
    const newReport = new Report({
      title,
      department,
      message,
      fileUrl: uploadedFile.secure_url,
      filePublicId: uploadedFile.public_id,
      createdBy: staffId,
    });

    await newReport.save();

    res.status(201).json({
      success: true,
      message: 'Report uploaded successfully',
      report: newReport,
    });
  } catch (err) {
    // Also try to clean up local file if upload fails
    if (req.file && fs.existsSync(req.file.path)) {
      fs.unlinkSync(req.file.path);
    }

    console.error('❌ Report Upload Error:', err);
    res.status(500).json({ success: false, message: 'Error uploading report' });
  }
};

// Admin – view all reports
export const getAllReports: RequestHandler = async (req, res) => {
  try {
    const reports = await Report.find()
      .populate('createdBy', 'name email role')
      .sort({ createdAt: -1 });

    res.status(200).json({ success: true, reports });
  } catch (err) {
    res.status(500).json({
      success: false,
      message: 'Error fetching reports',
      error: err.message,
    });
  }
};

// Staff – view own reports
export const getMyReports: RequestHandler = async (req, res) => {
  try {
    const staffId = req.staff!.id;

    const reports = await Report.find({ createdBy: staffId }).sort({
      createdAt: -1,
    });

    res.status(200).json({ success: true, reports });
  } catch (err) {
    respondWithError(res, err, 'Get my reports');
  }
};
