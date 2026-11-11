// Any admin role. Prefer authorize('<permission>') on new routes.
import { authorize } from './auth.js';

const isAdmin = authorize();
export default isAdmin;
