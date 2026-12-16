export type DoctorInsightsResponse = {
  asOf: string;
  totals: {
    totalAppointments: number;
    booked: number;
    completed: number;
    claimed: number;
    cancelled: number;
    disputed: number;
    openSlots: number;
    uniquePatients: number;
    settledWei: string;
    feeWei: string | null;
    completionRate: number;
  };
  monthlyTrend: {
    month: string;
    total: number;
    completed: number;
    booked: number;
    cancelled: number;
  }[];
  statusBreakdown: {
    completed: number;
    booked: number;
    cancelled: number;
    disputed: number;
  };
  topPatients: {
    wallet: string;
    name: string | null;
    appointments: number;
    completed: number;
    lastVisitStart: string | null;
  }[];
  weeklySchedule: {
    day: string;
    slotsCount: number;
    nextSlotStart: string | null;
  }[];
};
