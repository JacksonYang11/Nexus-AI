// Shared by the React personnel view and the native payroll worksheet.
export function openContract(code, employee, job, companyName) {
  window.dispatchEvent(new CustomEvent("nexus:contract", {
    detail: { code, employee, job:job || "", ...(companyName ? {companyName} : {}) },
  }));
}
