import type { RequestHandler } from 'express';
import { respondWithError } from '../lib/errors.js';
// controllers/staffController.js
import Staff, { toPublicStaff } from '../models/Staff.js';
import generateToken from '../utils/generateToken.js';
import { auditLogin, verifyCredentials } from '../services/authService.js';
import { getClearCookieOptions, getCookieOptions } from '../utils/cookieUtils.js';

// Staff login
// Legacy staff login (current UI). New clients use POST /api/auth/login.
// Shares credential checks + lockout with the new endpoint.
export const staffLogin: RequestHandler = async (req, res) => {
  try {
    const { email, password } = req.body ?? {};
    const staff = await verifyCredentials(email, password).catch(async (error) => {
      await auditLogin(req, email, { error });
      throw error;
    });
    await auditLogin(req, email, { staff });

    const staffToken = generateToken(staff._id, staff.role);
    res.cookie('staffToken', staffToken, getCookieOptions());

    return res.status(200).json({
      success: true,
      message: 'Welcome, ' + staff.name,
      staff: toPublicStaff(staff),
      // Still returned for the current UI; removed with the legacy endpoints (SEC-07)
      staffToken,
    });
  } catch (error) {
    respondWithError(res, error, 'Staff login');
  }
};

// Get staff profile
export const getStaffProfile: RequestHandler = async (req, res) => {
  try {
    const staff = await Staff.findById(req.staff!.id)
      .select('-password')
      .populate('department', 'name');
    if (!staff) return res.status(404).json({ message: 'Staff not found' });

    res.status(200).json({ success: true, staff });
  } catch (error) {
    respondWithError(res, error, 'Get profile');
  }
};

// Update staff profile
export const updateStaffProfile: RequestHandler = async (req, res) => {
  try {
    const staff = await Staff.findById(req.staff!.id);

    if (!staff) return res.status(404).json({ message: 'Staff not found' });

    // Body whitelisted by updateProfileSchema: name, phone, password change.
    // Department is admin-managed and can't be self-assigned. [SEC-11]
    const { name, phone, currentPassword, newPassword } = req.body;

    if (name !== undefined) staff.name = name;
    if (phone !== undefined) staff.phone = phone;

    if (newPassword) {
      if (!(await staff.matchPassword(currentPassword))) {
        return res
          .status(400)
          .json({ success: false, message: 'Current password is incorrect' });
      }
      staff.password = newPassword; // hashed by the pre-save hook
    }

    await staff.save();
    // Return clean data
    const updatedData = toPublicStaff(staff);

    res.status(200).json({
      success: true,
      message: 'Profile updated',
      staff: updatedData,
    });
  } catch (error) {
    respondWithError(res, error, 'Update profile');
  }
};

// Staff logout
// No auth required: an expired session must still be able to log out
export const staffLogout: RequestHandler = (req, res) => {
  res.clearCookie('staffToken', getClearCookieOptions()); // [SEC-09]
  res.status(200).json({ success: true, message: 'Logged out successfully' });
};
