import type { RequestHandler } from 'express';
import { respondWithError } from '../lib/errors.js';
// controllers/staffController.js
import Staff, { toPublicStaff } from '../models/Staff.js';
import generateToken from '../utils/generateToken.js';
import {
  getClearCookieOptions,
  getCookieOptions,
} from '../utils/cookieUtils.js';

// Staff login
export const staffLogin: RequestHandler = async (req, res) => {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      return res
        .status(400)
        .json({ success: false, message: 'Email and password required' });
    }

    // Reject operator objects like { "$gt": "" } (NoSQL injection)
    if (typeof email !== 'string' || typeof password !== 'string') {
      return res
        .status(400)
        .json({ success: false, message: 'Email and password required' });
    }

    const staff = await Staff.findOne({ email: email.trim() });
    if (!staff || !(await staff.matchPassword(password))) {
      return res
        .status(401)
        .json({ success: false, message: 'Invalid credentials' });
    }

    // Deactivated accounts can't sign in [BUG-16]
    if (staff.status === 'terminated') {
      return res.status(403).json({
        success: false,
        message: 'This account has been deactivated. Contact HR.',
      });
    }

    // 1. Use your Utility
    const staffToken = generateToken(staff._id, staff.role);

    // 2. Set cookie
    // 2. Set cookie
    res.cookie('staffToken', staffToken, getCookieOptions());

    // 3. Sanitize Response (Hide the password!)
    const staffData = toPublicStaff(staff);

    return res.status(200).json({
      success: true,
      message: `Welcome, ${staff.name}`,
      staff: staffData,
      staffToken,
    });
  } catch (error) {
    console.error('Login Error:', error);
    res.status(500).json({ success: false, message: 'Server error' });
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
