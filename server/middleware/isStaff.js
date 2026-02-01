// middleware/isStaff.js
import jwt from 'jsonwebtoken';
import Staff from '../models/Staff.js';

const isStaff = async (req, res, next) => {
  try {
    let token;

    // Check cookie first
    if (req.cookies?.staffToken) {
      token = req.cookies.staffToken;
    }
    // Fallback: Authorization header
    else if (req.headers.authorization?.startsWith('Bearer')) {
      token = req.headers.authorization.split(' ')[1];
    }

    if (!token) {
      return res.status(401).json({
        success: false,
        message: 'Not authorized - Please log in as staff',
      });
    }

    // Verify token
    const decoded = jwt.verify(token, process.env.JWT_SECRET);

    // Confirm staff exists in DB
    const staff = await Staff.findById(decoded.id).select('-password');
    if (!staff) {
      return res
        .status(404)
        .json({ success: false, message: 'Staff not found' });
    }

    req.staff = decoded; // attach decoded payload

    next();
  } catch (error) {
    console.error('Staff Auth Error:', error.message);
    return res.status(401).json({
      success: false,
      message: 'Invalid or expired staff session',
    });
  }
};

export default isStaff;
