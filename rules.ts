import type { Role } from "@prisma/client";
export const roles = [
  "SACHBEARBEITER",
  "REFERATSLEITUNG",
  "REGISTRATUR",
  "ADMIN",
] as const;
export function rights(role: Role) {
  const admin = role === "ADMIN",
    registry = admin || role === "REGISTRATUR",
    edit = admin || role === "SACHBEARBEITER";
  return {
    admin,
    registry,
    edit,
    act: (target: string) => admin || role === target,
  };
}
