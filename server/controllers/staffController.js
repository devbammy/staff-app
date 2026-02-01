// controllers/staffController.js
import Staff from '../models/Staff.js';
import generateToken from '../utils/generateToken.js';

// Staff login
export const staffLogin = async (req, res) => {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      return res
        .status(400)
        .json({ success: false, message: 'Email and password required' });
    }

    const staff = await Staff.findOne({ email });
    if (!staff || !(await staff.matchPassword(password))) {
      return res
        .status(401)
        .json({ success: false, message: 'Invalid credentials' });
    }

    // 1. Use your Utility
    const staffToken = generateToken(staff._id, staff.role);

    // 2. Set cookie
    res.cookie('staffToken', staffToken, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: process.env.NODE_ENV === 'production' ? 'None' : 'Lax',
      maxAge: 1 * 60 * 60 * 1000,
    });

    // 3. Sanitize Response (Hide the password!)
    const staffData = staff.toObject();
    delete staffData.password;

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
export const getStaffProfile = async (req, res) => {
  try {
    const staff = await Staff.findById(req.staff.id).select('-password');
    if (!staff) return res.status(404).json({ message: 'Staff not found' });

    res.status(200).json({ success: true, staff });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Server error' });
  }
};

// Update staff profile
export const updateStaffProfile = async (req, res) => {
  try {
    const staff = await Staff.findById(req.staff.id);

    if (!staff) return res.status(404).json({ message: 'Staff not found' });

    staff.name = req.body.name || staff.name;
    staff.department = req.body.department || staff.department;

    if (req.body.password) {
      staff.password = req.body.password;
    }

    await staff.save();
    // Return clean data
    const updatedData = staff.toObject();
    delete updatedData.password;

    res.status(200).json({
      success: true,
      message: 'Profile updated',
      staff: updatedData,
    });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Server error' });
  }
};

// Staff logout
export const staffLogout = (req, res) => {
  res.clearCookie('staffToken');
  res.status(200).json({ success: true, message: 'Logged out successfully' });
};
