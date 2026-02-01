# **StafFlo – API Documentation**

Base URL: `http://localhost:5000/api`

Authentication: Cookie-based

- **Admin:** `adminToken`
- **Staff:** `staffToken`

---

## **1️⃣ Authentication**

### **Admin Login**

```
POST /auth/admin/login
```

**Body (JSON):**

```json
{
  "email": "admin@stafflo.com",
  "password": "SecureLink"
}
```

**Response:**

```json
{
  "role": "admin",
  "success": true,
  "message": "Welcome, Admin!",
  "adminToken": "<token>"
}
```

### **Staff Login**

```
POST /auth/staff/login
```

**Body (JSON):**

```json
{
  "email": "staff@example.com",
  "password": "StaffPass"
}
```

**Response:**

```json
{
  "success": true,
  "staffToken": "<token>",
  "staff": {
    "_id": "id",
    "name": "Staff Name",
    "email": "staff@example.com",
    "role": "employee"
  }
}
```

---

## **2️⃣ Staff Management (Admin Only)**

### **Register Staff**

```
POST /staff/register
```

**Body (JSON):**

```json
{
  "name": "Emmanuel Bamidele",
  "email": "bammy@stafflo.com",
  "password": "BammyLink",
  "role": "employee",
  "department": "products",
  "salary": 70000
}
```

### **Update Staff**

```
PUT /staff/:id
```

**Body (JSON or form-data):**

```json
{
  "name": "Updated Name",
  "department": "updated department"
}
```

### **Delete Staff**

```
DELETE /staff/:id
```

### **Get All Staff**

```
GET /staff
```

---

## **3️⃣ Leave Management**

### **Apply Leave (Staff)**

```
POST /leave/:id/apply
```

**Body (JSON):**

```json
{
  "leaveType": "annual",
  "startDate": "2025-10-01",
  "endDate": "2025-10-05",
  "reason": "Vacation"
}
```

### **Admin: Approve / Reject Leave**

```
PUT /leave/:id/status
```

**Body (JSON):**

```json
{
  "status": "approved"
}
```

### **View Leaves**

- Staff: `GET /leave/my-leaves`
- Admin: `GET /leave/all?status=pending`

---

## **4️⃣ Attendance**

### **Clock In / Clock Out (Staff)**

```
POST /attendance/:id/clock-in
POST /attendance/:id/clock-out
```

### **Admin: Approve / View Attendance**

```
GET /attendance/all
```

- Filters: `?status=pending&department=products`

---

## **5️⃣ Payroll (Admin Only)**

### **Generate Payroll**

```
POST /payroll/generate
```

### **Pay Staff**

```
POST /payroll/:id/pay
```

### **View Payroll History**

```
GET /payroll/all
```

---

## **6️⃣ Task Management**

### **Admin: Assign Task**

```
POST /tasks/assign
```

**Body (JSON):**

```json
{
  "title": "Prepare Monthly Report",
  "description": "Compile sales report",
  "assignedTo": "staffId",
  "department": "sales",
  "dueDate": "2025-10-01T17:00:00Z"
}
```

### **Admin: View Tasks**

```
GET /tasks/all?status=pending&department=sales
```

### **Admin: Update / Delete Task**

```
PUT /tasks/:id
DELETE /tasks/:id
```

### **Staff: View My Tasks**

```
GET /tasks/my-tasks
```

### **Staff: Update Task Status**

```
PUT /tasks/:id/update
```

**Body (JSON):**

```json
{
  "status": "in-progress",
  "comment": "Started working on the report"
}
```

---

## **7️⃣ Performance Reviews**

### **Admin: Add Review**

```
POST /performance/add
```

**Body (JSON):**

```json
{
  "staffId": "staffId",
  "rating": 4,
  "comments": "Great work",
  "period": "2025-09"
}
```

### **Admin: View All Reviews**

```
GET /performance/all?staffId=staffId&period=2025-09
```

### **Staff: View My Reviews**

```
GET /performance/my-reviews
```

---
