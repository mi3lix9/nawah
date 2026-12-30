// The reporting screens, after the first load. Always from here: what Settings, a Group's settings, the sheets and signing
// in each import by themselves, the build puts into the first load.
import { later } from "../../app/later.tsx"

const screens = () => import("./screens.ts")

export const Banned = later(() => screens().then((m) => m.Banned))
export const CasePage = later(() => screens().then((m) => m.CasePage))
export const DecideSheet = later(() => screens().then((m) => m.DecideSheet))
export const ItemCard = later(() => screens().then((m) => m.ItemCard))
export const MinePage = later(() => screens().then((m) => m.MinePage))
export const PersonSafety = later(() => screens().then((m) => m.PersonSafety))
export const ReportSheet = later(() => screens().then((m) => m.ReportSheet))
export const ReportsPage = later(() => screens().then((m) => m.ReportsPage))
