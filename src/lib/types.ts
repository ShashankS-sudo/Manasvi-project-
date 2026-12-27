export type RoleName = 'admin' | 'manager' | 'staff';

export interface AuthUser {
  id: number;
  uid: string;
  email: string;
  fullName: string;
  role: RoleName;
  roleLabel: string;
  departmentId: number | null;
  departmentName: string | null;
  avatarUrl: string | null;
  authProvider: string;
  permissions: string[];
}

export interface Department {
  id: number;
  code: string;
  name: string;
  floor: string;
  headName: string;
  minStaffThreshold: number;
  occupancyAlertPct: number;
  createdAt?: string;
}

export interface Bed {
  id: number;
  bedCode: string;
  ward: 'General Ward' | 'ICU' | 'Emergency' | 'Private Ward';
  departmentId: number;
  departmentName?: string;
  status: 'Available' | 'Occupied' | 'Reserved' | 'Maintenance';
  dailyRate: number;
  notes: string | null;
  patientId?: number | null;
  patientName?: string | null;
  patientCode?: string | null;
  updatedAt: string;
}

export interface Patient {
  id: number;
  patientCode: string;
  fullName: string;
  age: number;
  gender: 'Female' | 'Male' | 'Other';
  contactPhone: string;
  contactEmail: string | null;
  diagnosis: string;
  departmentId: number;
  departmentName?: string;
  bedId: number | null;
  bedCode?: string | null;
  ward?: string | null;
  admissionDate: string;
  dischargeDate: string | null;
  status: 'Admitted' | 'Discharged' | 'Under Observation' | 'Critical';
  updatedAt: string;
}

export interface StaffMember {
  id: number;
  staffCode: string;
  fullName: string;
  designation: 'Doctor' | 'Nurse' | 'Technician' | 'Administrative';
  specialty: string;
  departmentId: number;
  departmentName?: string;
  phone: string;
  email: string;
  shift: 'Morning' | 'Evening' | 'Night';
  availability: 'Available' | 'On Duty' | 'On Leave';
  workloadPct: number;
  patientsAssigned: number;
  updatedAt: string;
}

export interface EquipmentItem {
  id: number;
  equipmentCode: string;
  name: string;
  category: string;
  departmentId: number;
  departmentName?: string;
  quantity: number;
  availableQty: number;
  status: 'Available' | 'In Use' | 'Maintenance';
  utilizationPct: number;
  lastMaintenanceDate: string;
  nextMaintenanceDate: string;
  notes: string | null;
  updatedAt: string;
}

export interface InventoryItem {
  id: number;
  itemCode: string;
  name: string;
  category: string;
  departmentId: number;
  departmentName?: string;
  unit: string;
  quantity: number;
  minThreshold: number;
  unitCost: number;
  supplier: string;
  dailyUsageAvg: number;
  isLowStock?: boolean;
  daysRemaining?: number;
  updatedAt: string;
}

export interface InventoryTransaction {
  id: number;
  itemId: number;
  itemName?: string;
  itemCode?: string;
  transactionType: 'IN' | 'OUT' | 'ADJUSTMENT';
  quantity: number;
  balanceAfter: number;
  reason: string;
  performedBy: string;
  createdAt: string;
}

export interface ForecastPoint {
  date: string;
  actual: number | null;
  predicted: number | null;
  lower: number | null;
  upper: number | null;
}

export interface PredictionRecord {
  id: number;
  category: 'bed' | 'staff' | 'inventory' | 'equipment';
  departmentId: number | null;
  departmentName?: string | null;
  targetEntity: string;
  horizonDays: number;
  modelName: string;
  currentValue: number;
  predictedValue: number;
  lowerBound: number;
  upperBound: number;
  confidencePct: number;
  shortageWarning: boolean;
  recommendedAction: string;
  series: ForecastPoint[];
  generatedAt: string;
}

export interface ResourceAllocationRec {
  id: number;
  title: string;
  category: 'Bed' | 'Staff' | 'Inventory' | 'Equipment';
  departmentId: number;
  departmentName?: string;
  currentDistribution: string;
  recommendedAllocation: string;
  reason: string;
  priority: 'Critical' | 'High' | 'Medium' | 'Low';
  status: 'Pending' | 'Accepted' | 'Rejected' | 'Completed';
  reviewedBy: string | null;
  reviewedAt: string | null;
  createdAt: string;
}

export interface HospitalNotification {
  id: number;
  title: string;
  message: string;
  category: 'Occupancy' | 'Staffing' | 'Inventory' | 'Equipment' | 'Forecast';
  severity: 'Critical' | 'Warning' | 'Info';
  isRead: boolean;
  departmentId: number | null;
  departmentName?: string | null;
  createdAt: string;
}

export interface ActivityLog {
  id: number;
  actorName: string;
  actorRole: string;
  action: string;
  entityType: string;
  entityRef: string;
  details: string;
  createdAt: string;
}

export interface DashboardData {
  stats: {
    totalPatients: number;
    admittedPatients: number;
    availableBeds: number;
    occupiedBeds: number;
    totalBeds: number;
    occupancyRate: number;
    totalStaff: number;
    onDutyStaff: number;
    availableEquipment: number;
    totalEquipment: number;
    pendingAlerts: number;
    lowStockCount: number;
    pendingRecommendations: number;
  };
  occupancyTrend: Array<{
    date: string;
    occupiedBeds: number;
    totalBeds: number;
    occupancyRate: number;
    admissions: number;
    discharges: number;
  }>;
  monthlyAdmissions: Array<{
    month: string;
    admissions: number;
    discharges: number;
  }>;
  departmentDistribution: Array<{
    departmentId: number;
    departmentName: string;
    code: string;
    totalBeds: number;
    occupiedBeds: number;
    availableBeds: number;
    occupancyRate: number;
    staffCount: number;
    minStaffThreshold: number;
    equipmentQty: number;
    activePatients: number;
    lowStockItems: number;
  }>;
  resourceUtilization: Array<{
    resource: string;
    utilizationPct: number;
    detail: string;
  }>;
  recentActivities: ActivityLog[];
  criticalAlerts: HospitalNotification[];
}

export interface ManagedUser {
  id: number;
  email: string;
  fullName: string;
  role: RoleName;
  roleLabel: string;
  departmentId: number | null;
  departmentName: string | null;
  authProvider: string;
  isActive: boolean;
  lastLoginAt: string | null;
  createdAt: string;
}

export type NavSection =
  | 'dashboard'
  | 'patients'
  | 'beds'
  | 'staff'
  | 'equipment'
  | 'inventory'
  | 'predictions'
  | 'allocations'
  | 'reports'
  | 'settings';
