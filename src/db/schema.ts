import {
  boolean,
  doublePrecision,
  integer,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

export const roles = pgTable('roles', {
  id: serial('id').primaryKey(),
  name: text('name').notNull().unique(), // 'admin' | 'manager' | 'staff'
  label: text('label').notNull(),
  description: text('description').notNull(),
  permissions: text('permissions').notNull(), // comma-separated capability list
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const departments = pgTable('departments', {
  id: serial('id').primaryKey(),
  code: text('code').notNull().unique(),
  name: text('name').notNull().unique(),
  floor: text('floor').notNull(),
  headName: text('head_name').notNull(),
  minStaffThreshold: integer('min_staff_threshold').notNull().default(4),
  occupancyAlertPct: integer('occupancy_alert_pct').notNull().default(85),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull().unique(),
  fullName: text('full_name').notNull(),
  passwordHash: text('password_hash'),
  roleId: integer('role_id')
    .references(() => roles.id)
    .notNull(),
  departmentId: integer('department_id').references(() => departments.id),
  avatarUrl: text('avatar_url'),
  authProvider: text('auth_provider').notNull().default('google'), // 'google' | 'password'
  isActive: boolean('is_active').notNull().default(true),
  lastLoginAt: timestamp('last_login_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const beds = pgTable('beds', {
  id: serial('id').primaryKey(),
  bedCode: text('bed_code').notNull().unique(),
  ward: text('ward').notNull(), // 'General Ward' | 'ICU' | 'Emergency' | 'Private Ward'
  departmentId: integer('department_id')
    .references(() => departments.id)
    .notNull(),
  status: text('status').notNull().default('Available'), // 'Available' | 'Occupied' | 'Reserved' | 'Maintenance'
  dailyRate: doublePrecision('daily_rate').notNull().default(350),
  notes: text('notes'),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const patients = pgTable('patients', {
  id: serial('id').primaryKey(),
  patientCode: text('patient_code').notNull().unique(),
  fullName: text('full_name').notNull(),
  age: integer('age').notNull(),
  gender: text('gender').notNull(), // 'Female' | 'Male' | 'Other'
  contactPhone: text('contact_phone').notNull(),
  contactEmail: text('contact_email'),
  diagnosis: text('diagnosis').notNull(),
  departmentId: integer('department_id')
    .references(() => departments.id)
    .notNull(),
  bedId: integer('bed_id').references(() => beds.id, { onDelete: 'set null' }),
  admissionDate: text('admission_date').notNull(), // YYYY-MM-DD
  dischargeDate: text('discharge_date'),
  status: text('status').notNull().default('Admitted'), // 'Admitted' | 'Discharged' | 'Under Observation' | 'Critical'
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const staff = pgTable('staff', {
  id: serial('id').primaryKey(),
  staffCode: text('staff_code').notNull().unique(),
  fullName: text('full_name').notNull(),
  designation: text('designation').notNull(), // 'Doctor' | 'Nurse' | 'Technician' | 'Administrative'
  specialty: text('specialty').notNull(),
  departmentId: integer('department_id')
    .references(() => departments.id)
    .notNull(),
  phone: text('phone').notNull(),
  email: text('email').notNull(),
  shift: text('shift').notNull(), // 'Morning' | 'Evening' | 'Night'
  availability: text('availability').notNull().default('On Duty'), // 'Available' | 'On Duty' | 'On Leave'
  workloadPct: integer('workload_pct').notNull().default(65),
  patientsAssigned: integer('patients_assigned').notNull().default(4),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const equipment = pgTable('equipment', {
  id: serial('id').primaryKey(),
  equipmentCode: text('equipment_code').notNull().unique(),
  name: text('name').notNull(),
  category: text('category').notNull(), // 'Life Support' | 'Diagnostic' | 'Monitoring' | 'Surgical' | 'Mobility'
  departmentId: integer('department_id')
    .references(() => departments.id)
    .notNull(),
  quantity: integer('quantity').notNull().default(1),
  availableQty: integer('available_qty').notNull().default(1),
  status: text('status').notNull().default('Available'), // 'Available' | 'In Use' | 'Maintenance'
  utilizationPct: integer('utilization_pct').notNull().default(50),
  lastMaintenanceDate: text('last_maintenance_date').notNull(),
  nextMaintenanceDate: text('next_maintenance_date').notNull(),
  notes: text('notes'),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const inventoryItems = pgTable('inventory_items', {
  id: serial('id').primaryKey(),
  itemCode: text('item_code').notNull().unique(),
  name: text('name').notNull(),
  category: text('category').notNull(), // 'Medical Supplies' | 'PPE' | 'Surgical Supplies' | 'Consumables' | 'General Inventory'
  departmentId: integer('department_id')
    .references(() => departments.id)
    .notNull(),
  unit: text('unit').notNull().default('units'),
  quantity: integer('quantity').notNull().default(0),
  minThreshold: integer('min_threshold').notNull().default(50),
  unitCost: doublePrecision('unit_cost').notNull().default(10),
  supplier: text('supplier').notNull(),
  dailyUsageAvg: doublePrecision('daily_usage_avg').notNull().default(5),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const inventoryTransactions = pgTable('inventory_transactions', {
  id: serial('id').primaryKey(),
  itemId: integer('item_id')
    .references(() => inventoryItems.id, { onDelete: 'cascade' })
    .notNull(),
  transactionType: text('transaction_type').notNull(), // 'IN' | 'OUT' | 'ADJUSTMENT'
  quantity: integer('quantity').notNull(),
  balanceAfter: integer('balance_after').notNull(),
  reason: text('reason').notNull(),
  performedBy: text('performed_by').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const historicalMetrics = pgTable(
  'historical_metrics',
  {
    id: serial('id').primaryKey(),
    metricDate: text('metric_date').notNull(), // YYYY-MM-DD
    departmentId: integer('department_id')
      .references(() => departments.id, { onDelete: 'cascade' })
      .notNull(),
    admissions: integer('admissions').notNull().default(0),
    discharges: integer('discharges').notNull().default(0),
    occupiedBeds: integer('occupied_beds').notNull().default(0),
    totalBeds: integer('total_beds').notNull().default(0),
    staffOnDuty: integer('staff_on_duty').notNull().default(0),
    equipmentInUse: integer('equipment_in_use').notNull().default(0),
    inventoryConsumed: integer('inventory_consumed').notNull().default(0),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [uniqueIndex('hist_metric_date_dept_idx').on(table.metricDate, table.departmentId)],
);

export const predictions = pgTable('predictions', {
  id: serial('id').primaryKey(),
  category: text('category').notNull(), // 'bed' | 'staff' | 'inventory' | 'equipment'
  departmentId: integer('department_id').references(() => departments.id, { onDelete: 'set null' }),
  targetEntity: text('target_entity').notNull(),
  horizonDays: integer('horizon_days').notNull().default(14),
  modelName: text('model_name').notNull(),
  currentValue: doublePrecision('current_value').notNull(),
  predictedValue: doublePrecision('predicted_value').notNull(),
  lowerBound: doublePrecision('lower_bound').notNull(),
  upperBound: doublePrecision('upper_bound').notNull(),
  confidencePct: doublePrecision('confidence_pct').notNull(),
  shortageWarning: boolean('shortage_warning').notNull().default(false),
  recommendedAction: text('recommended_action').notNull(),
  seriesJson: text('series_json').notNull(), // JSON array of { date, actual, predicted, lower, upper }
  generatedAt: timestamp('generated_at').defaultNow().notNull(),
});

export const resourceAllocations = pgTable('resource_allocations', {
  id: serial('id').primaryKey(),
  title: text('title').notNull(),
  category: text('category').notNull(), // 'Bed' | 'Staff' | 'Inventory' | 'Equipment'
  departmentId: integer('department_id')
    .references(() => departments.id, { onDelete: 'cascade' })
    .notNull(),
  currentDistribution: text('current_distribution').notNull(),
  recommendedAllocation: text('recommended_allocation').notNull(),
  reason: text('reason').notNull(),
  priority: text('priority').notNull().default('Medium'), // 'Critical' | 'High' | 'Medium' | 'Low'
  status: text('status').notNull().default('Pending'), // 'Pending' | 'Accepted' | 'Rejected' | 'Completed'
  reviewedBy: text('reviewed_by'),
  reviewedAt: timestamp('reviewed_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const notifications = pgTable('notifications', {
  id: serial('id').primaryKey(),
  title: text('title').notNull(),
  message: text('message').notNull(),
  category: text('category').notNull(), // 'Occupancy' | 'Staffing' | 'Inventory' | 'Equipment' | 'Forecast'
  severity: text('severity').notNull().default('Warning'), // 'Critical' | 'Warning' | 'Info'
  isRead: boolean('is_read').notNull().default(false),
  departmentId: integer('department_id').references(() => departments.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const activityLogs = pgTable('activity_logs', {
  id: serial('id').primaryKey(),
  actorName: text('actor_name').notNull(),
  actorRole: text('actor_role').notNull(),
  action: text('action').notNull(),
  entityType: text('entity_type').notNull(),
  entityRef: text('entity_ref').notNull(),
  details: text('details').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});
