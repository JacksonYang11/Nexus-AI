import secretaryTexture from "../portraits/secretary-work.webp";
import secretaryGreeting from "../portraits/secretary-badge.webp";
import employee1Work from "../portraits/employee1Work.webp";
import employee1Talk from "../portraits/employee1Talk.webp";
import employee1Present from "../portraits/employee1Present.webp";
import employee1Idle from "../portraits/employee1Idle.webp";
import employee3Work from "../portraits/employee3Work.webp";
import employee3Talk from "../portraits/employee3Talk.webp";
import employee3Idle from "../portraits/employee3Idle.webp";
import employee4Work from "../portraits/employee4Work.webp";
import employee4Talk from "../portraits/employee4Talk.webp";
import employee4Idle from "../portraits/employee4Idle.webp";
import employee5Work from "../portraits/employee5Work.webp";
import employee5Talk from "../portraits/employee5Talk.webp";
import employee5Idle from "../portraits/employee5Idle.webp";

// Portrait IDs follow the original employee directory.
const deskTextures = [
  {work: employee1Work, talk: employee1Talk, idle: employee1Idle, present: employee1Present},
  null,
  {work: employee3Work, talk: employee3Talk, idle: employee3Idle},
  {work: employee4Work, talk: employee4Talk, idle: employee4Idle},
  {work: employee5Work, talk: employee5Talk, idle: employee5Idle}
];
export { deskTextures, secretaryTexture, secretaryGreeting };
