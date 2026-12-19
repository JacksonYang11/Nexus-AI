import { roles, officeIcons, icon, secretary, windowTeam, main, bindMain, byId, deskActors, reduced, safe, money } from "./shared/ui.js";
import { deskTextures, secretaryTexture, secretaryGreeting } from "./shared/portraits.js";
import { Office, show } from "./shared/office.js";
import { PayrollRecords } from "./shared/records.js";
import { RawAData } from "./shared/raw-a-data.js";
import { EmployeeDesk } from "./shared/secretary-desk.js";
import { traceWordmark } from "./shared/masthead.js";
import { Docs } from "./shared/documents.js";
import { IntakeData } from "./shared/intake-data.js";
import { RawRecognition } from "./shared/raw-recognition.js";
import { ProjectFlow } from "./shared/flow.js";
import { Intake } from "./shared/intake.js";
import { RuleDocument } from "./shared/rule-document.js";
import { PayrollSteps } from "./shared/payroll-steps.js";
import { AuditSteps } from "./shared/audit-steps.js";
import { Conversation } from "./shared/conversation.js";

// Keep the same API for interactive diagnostics and independently mounted widgets.
Object.assign(window, {
  Office, ProjectFlow, Docs, PayrollRecords, Intake, IntakeData, RawRecognition, RawAData,
  RuleDocument, PayrollSteps, AuditSteps, Conversation,
});

export {
  roles, officeIcons, icon, secretary, windowTeam, main, bindMain, byId, deskActors, reduced, safe, money,
  deskTextures, secretaryTexture, secretaryGreeting,
  Office, show,
  PayrollRecords,
  RawAData,
  EmployeeDesk,
  traceWordmark,
  Docs,
  IntakeData,
  RawRecognition,
  ProjectFlow,
  Intake,
  RuleDocument,
  PayrollSteps,
  AuditSteps,
  Conversation,
};
