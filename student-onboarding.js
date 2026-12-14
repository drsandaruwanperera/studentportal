import { resolveStudentCohort } from "./student-cohort.js?v=al-routing-20261214";

export function isStudentOnboardingComplete(data = {}) {
  if (data?.mustChangePassword === true) return false;

  return data?.registrationCompleted === true ||
    data?.profileCompleted === true ||
    data?.onboardingCompleted === true ||
    data?.firstLoginCompleted === true;
}

export function getStudentCohort(data = {}, studentId = "") {
  return resolveStudentCohort(studentId, data);
}

export function getStudentOnboardingType(data = {}, studentId = "") {
  const cohort = getStudentCohort(data, studentId);
  return cohort.dashboardPath ? cohort.type : "";
}
