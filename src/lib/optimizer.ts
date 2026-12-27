import { eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  beds,
  departments,
  equipment,
  inventoryItems,
  resourceAllocations,
  staff,
} from '../db/schema.ts';

/**
 * Generates actionable, database-grounded resource allocation recommendations.
 * Preserves already Accepted / Rejected / Completed decisions and refreshes Pending ones.
 */
export async function generateAllocationRecommendations(): Promise<number> {
  const [deptRows, bedRows, staffRows, eqRows, invRows, existingRecs] = await Promise.all([
    db.select().from(departments),
    db.select().from(beds),
    db.select().from(staff),
    db.select().from(equipment),
    db.select().from(inventoryItems),
    db.select().from(resourceAllocations),
  ]);

  if (deptRows.length === 0) return 0;

  // Delete only Pending recommendations before regenerating to preserve audit history
  await db.delete(resourceAllocations).where(eq(resourceAllocations.status, 'Pending'));

  const handledTitles = new Set(
    existingRecs
      .filter((r) => r.status !== 'Pending')
      .map((r) => `${r.category}:${r.title}`),
  );

  const recommendations: Array<typeof resourceAllocations.$inferInsert> = [];

  // Identify donor departments with low occupancy for bed rebalancing
  const deptStats = deptRows.map((d) => {
    const dBeds = bedRows.filter((b) => b.departmentId === d.id);
    const occupied = dBeds.filter((b) => b.status === 'Occupied').length;
    const available = dBeds.filter((b) => b.status === 'Available').length;
    const rate = dBeds.length > 0 ? Math.round((occupied / dBeds.length) * 100) : 0;
    const activeStaff = staffRows.filter((s) => s.departmentId === d.id && s.availability !== 'On Leave');
    const avgWorkload =
      activeStaff.length > 0
        ? Math.round(activeStaff.reduce((acc, s) => acc + s.workloadPct, 0) / activeStaff.length)
        : 0;
    return { dept: d, totalBeds: dBeds.length, occupied, available, rate, activeStaff, avgWorkload };
  });

  const donorDept = [...deptStats]
    .filter((s) => s.available >= 2 && s.rate < 65)
    .sort((a, b) => a.rate - b.rate)[0];

  // 1. Bed rebalancing recommendations
  for (const s of deptStats) {
    if (s.rate >= s.dept.occupancyAlertPct && s.totalBeds > 0) {
      const title = `Expand surge bed buffer for ${s.dept.name}`;
      if (!handledTitles.has(`Bed:${title}`)) {
        recommendations.push({
          title,
          category: 'Bed',
          departmentId: s.dept.id,
          currentDistribution: `${s.occupied}/${s.totalBeds} beds occupied (${s.rate}%), ${s.available} available`,
          recommendedAllocation: donorDept && donorDept.dept.id !== s.dept.id
            ? `Designate 2 overflow beds from ${donorDept.dept.name} (${donorDept.available} open, ${donorDept.rate}% used)`
            : `Reclassify 2 reserved/non-critical beds as surge capacity in ${s.dept.name}`,
          reason: `Department occupancy (${s.rate}%) has reached or exceeded the configured alert threshold of ${s.dept.occupancyAlertPct}%.`,
          priority: s.rate >= 92 ? 'Critical' : 'High',
          status: 'Pending',
        });
      }
    }
  }

  // 2. Staffing threshold and workload recommendations
  for (const s of deptStats) {
    const deficit = s.dept.minStaffThreshold - s.activeStaff.length;
    if (deficit > 0 || s.avgWorkload >= 82) {
      const title = deficit > 0
        ? `Address staffing deficit in ${s.dept.name}`
        : `Rebalance high clinician workload in ${s.dept.name}`;
      if (!handledTitles.has(`Staff:${title}`)) {
        recommendations.push({
          title,
          category: 'Staff',
          departmentId: s.dept.id,
          currentDistribution: `${s.activeStaff.length} active staff (min threshold ${s.dept.minStaffThreshold}), avg workload ${s.avgWorkload}%`,
          recommendedAllocation:
            deficit > 0
              ? `Assign ${deficit} float nurse(s) or cross-coverage doctor(s) to ${s.dept.name} next shift`
              : `Redistribute 2–3 non-critical patients or add 1 evening shift nurse to lower workload below 75%`,
          reason:
            deficit > 0
              ? `Active staffing count is ${deficit} below the department's minimum safe operating level.`
              : `Mean team workload (${s.avgWorkload}%) indicates elevated burnout risk during peak rounds.`,
          priority: deficit >= 2 || s.avgWorkload >= 90 ? 'Critical' : 'High',
          status: 'Pending',
        });
      }
    }
  }

  // 3. Inventory replenishment recommendations
  for (const item of invRows) {
    if (item.quantity <= item.minThreshold) {
      const title = `Replenish ${item.name}`;
      if (!handledTitles.has(`Inventory:${title}`)) {
        const daysLeft = item.dailyUsageAvg > 0 ? Math.floor(item.quantity / item.dailyUsageAvg) : 0;
        const orderQty = Math.max(item.minThreshold * 2, Math.ceil(item.dailyUsageAvg * 21) - item.quantity);
        recommendations.push({
          title,
          category: 'Inventory',
          departmentId: item.departmentId,
          currentDistribution: `${item.quantity} ${item.unit} on hand (minimum ${item.minThreshold} ${item.unit})`,
          recommendedAllocation: `Purchase order for ${orderQty} ${item.unit} from ${item.supplier}`,
          reason: `Stock is ${item.quantity === 0 ? 'depleted' : `below threshold (~${daysLeft} days remaining at ${item.dailyUsageAvg}/day)`}.`,
          priority: item.quantity < item.minThreshold * 0.45 ? 'Critical' : 'High',
          status: 'Pending',
        });
      }
    }
  }

  // 4. Equipment maintenance / underutilization recommendations
  for (const eqItem of eqRows) {
    if (eqItem.status === 'Maintenance') {
      const title = `Clear maintenance backlog for ${eqItem.name}`;
      if (!handledTitles.has(`Equipment:${title}`)) {
        recommendations.push({
          title,
          category: 'Equipment',
          departmentId: eqItem.departmentId,
          currentDistribution: `${eqItem.availableQty}/${eqItem.quantity} units available (Status: Maintenance)`,
          recommendedAllocation: `Prioritize biomedical inspection and assign temporary loaner unit if needed`,
          reason: `Equipment unit (${eqItem.equipmentCode}) is offline for maintenance, reducing department readiness.`,
          priority: eqItem.category === 'Life Support' ? 'Critical' : 'Medium',
          status: 'Pending',
        });
      }
    } else if (eqItem.utilizationPct < 35 && eqItem.quantity >= 2) {
      const title = `Reallocate underutilized ${eqItem.name}`;
      if (!handledTitles.has(`Equipment:${title}`)) {
        recommendations.push({
          title,
          category: 'Equipment',
          departmentId: eqItem.departmentId,
          currentDistribution: `${eqItem.availableQty}/${eqItem.quantity} units idle (${eqItem.utilizationPct}% utilization)`,
          recommendedAllocation: `Stage 1 standby unit in shared equipment pool for high-demand departments`,
          reason: `Sustained low utilization (${eqItem.utilizationPct}%) represents idle capital that can relieve peak demand elsewhere.`,
          priority: 'Low',
          status: 'Pending',
        });
      }
    }
  }

  if (recommendations.length > 0) {
    await db.insert(resourceAllocations).values(recommendations);
  }

  return recommendations.length;
}
