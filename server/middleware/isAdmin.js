import jwt from 'jsonwebtoken';

const isAdmin = (req, res, next) => {
  try {
    const token = req.cookies?.adminToken; // ✅ Only check cookies

    if (!token) {
      return res.status(401).json({
        success: false,
        message: 'Not authorized - Admin login required',
      });
    }

    const decoded = jwt.verify(token, process.env.JWT_SECRET);

    if (decoded.role !== 'admin') {
      return res.status(403).json({
        success: false,
        message: 'Access denied - Admin privileges required',
      });
    }

    req.admin = decoded;
    next();
  } catch (error) {
    console.error('Admin Auth Error:', error.message);
    return res.status(401).json({
      success: false,
      message: 'Invalid or expired admin session',
    });
  }
};

export default isAdmin;
